import {
  UPLOAD_URL_TTL_SECONDS,
  VIEW_URL_TTL_SECONDS,
  getExtensionForMimeType,
  type CollageMusicTrack,
  type MonthlyCollageCategoryStat,
  type MonthlyCollageItem,
  type MonthlyCollageListResponse,
  type MonthlyCollageLockInfo,
  type MonthlyCollagePhoto,
  type RequestUploadUrlInput,
  type RequestUploadUrlResponse,
  type RequestViewUrlResponse,
  type SaveRenderedCollageInput,
  type SaveRenderedCollageResponse,
  type SaveRenderedMonthlyCollageResponse,
  type WeeklyCollageHighlight,
  type WeeklyCollageItem,
  type WeeklyCollageListResponse,
} from '../../../shared'
import type { DbClient } from '../../db'
import type { monthlyCollages, weeklyCollages } from '../../db/schema'
import { computeLogicalDateParts } from '../activities/activities.service'
import { MediaForbiddenError, MediaNotFoundError, MediaValidationError } from './media.errors'
import { MediaRepository, type RevealedWeekActivityRow } from './media.repository'
import type { MediaStorageSigner } from './r2.signer'

interface StoredHighlightEntry {
  activity_id: string
  logical_date: string
  prompt: string
  category: WeeklyCollageHighlight['category']
  response_type: WeeklyCollageHighlight['response_type']
  entries: Array<{
    user_id: string
    name: string
    content: string | null
    media_key: string | null
    music_track?: CollageMusicTrack | null
  }>
}

const MAX_MONTHLY_PHOTOS = 12

/**
 * Calcula el rango de mes (YYYY-MM, YYYY-MM-01, YYYY-MM-DD) al que pertenece una fecha lógica.
 */
export function computeMonthRange(logicalDate: string): {
  monthKey: string
  monthStartDate: string
  monthEndDate: string
  daysInMonth: number
} {
  const [y, m] = logicalDate.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(y!, m!, 0)).getUTCDate()
  const monthKey = logicalDate.slice(0, 7)
  return {
    monthKey,
    monthStartDate: `${monthKey}-01`,
    monthEndDate: `${monthKey}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
  }
}

/**
 * Calcula si el mes de `logicalDate` ya entró en su ventana de desbloqueo
 * (últimos 3 días del mes: day >= daysInMonth - 2).
 */
export function computeMonthlyLockInfo(logicalDate: string): MonthlyCollageLockInfo {
  const [y, m, d] = logicalDate.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(y!, m!, 0)).getUTCDate()
  const unlockDay = daysInMonth - 2
  const currentDay = d!
  const isUnlocked = currentDay >= unlockDay
  const daysRemaining = isUnlocked ? 0 : unlockDay - currentDay
  const monthKey = logicalDate.slice(0, 7)

  return {
    month_key: monthKey,
    is_unlocked: isUnlocked,
    days_remaining: daysRemaining,
    unlocks_on: `${monthKey}-${String(unlockDay).padStart(2, '0')}`,
    current_day: currentDay,
    days_in_month: daysInMonth,
  }
}

export function isMonthUnlocked(monthKey: string, currentLogicalDate: string): boolean {
  const currentMonthKey = currentLogicalDate.slice(0, 7)
  if (monthKey < currentMonthKey) return true
  if (monthKey > currentMonthKey) return false
  return computeMonthlyLockInfo(currentLogicalDate).is_unlocked
}

function extractMusicTrack(
  sub: RevealedWeekActivityRow['submissions'][number]
): CollageMusicTrack | null {
  const payload = sub.payload as Record<string, any> | null
  if (!payload || typeof payload !== 'object' || payload.type !== 'music') return null
  if (!payload.track || typeof payload.track.title !== 'string') return null

  return {
    title: payload.track.title.slice(0, 200),
    artist: typeof payload.track.artist === 'string' ? payload.track.artist.slice(0, 200) : '',
    artwork_url: typeof payload.track.artwork_url === 'string' ? payload.track.artwork_url : null,
  }
}

/**
 * Calcula el rango Lunes–Domingo (YYYY-MM-DD) al que pertenece una fecha lógica.
 */
export function computeIsoWeekRange(logicalDate: string): {
  weekStartDate: string
  weekEndDate: string
} {
  const [y, m, d] = logicalDate.split('-').map(Number)
  const utcDate = new Date(Date.UTC(y!, m! - 1, d!))
  const dayOfWeek = utcDate.getUTCDay() // 0=Dom, 1=Lun, ... 6=Sab
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek

  const monday = new Date(utcDate)
  monday.setUTCDate(utcDate.getUTCDate() + diffToMonday)

  const sunday = new Date(monday)
  sunday.setUTCDate(monday.getUTCDate() + 6)

  const fmt = (dt: Date) => dt.toISOString().slice(0, 10)
  return {
    weekStartDate: fmt(monday),
    weekEndDate: fmt(sunday),
  }
}

function summarizeSubmissionText(sub: RevealedWeekActivityRow['submissions'][number]): string | null {
  if (sub.content && sub.content.trim().length > 0) {
    return sub.content.trim().slice(0, 240)
  }
  const payload = sub.payload as Record<string, any> | null
  if (!payload || typeof payload !== 'object') return null

  switch (payload.type) {
    case 'choice':
      return typeof payload.selected_option === 'string' ? payload.selected_option : null
    case 'scale':
      return payload.note
        ? `${payload.value}/5 — ${String(payload.note).slice(0, 180)}`
        : `Nivel ${payload.value}`
    case 'prediction':
      return typeof payload.my_answer === 'string' ? payload.my_answer.slice(0, 200) : null
    case 'music':
      return payload.track?.title
        ? `🎵 ${payload.track.title} — ${payload.track.artist ?? ''}`.trim()
        : null
    case 'voice':
      return typeof payload.duration_sec === 'number'
        ? `🎙️ Nota de voz (${Math.round(payload.duration_sec)}s)`
        : '🎙️ Nota de voz'
    default:
      return null
  }
}

export class MediaService {
  private readonly repo: MediaRepository

  constructor(
    db: DbClient,
    private readonly signer: MediaStorageSigner,
    private readonly nowProvider: () => Date = () => new Date()
  ) {
    this.repo = new MediaRepository(db)
  }

  private async requireCoupleContext(userId: string) {
    const ctx = await this.repo.findActiveCoupleContextByUserId(userId)
    if (!ctx) {
      throw new MediaForbiddenError('Debes tener una pareja vinculada activa para usar multimedia')
    }
    return ctx
  }

  private assertKeyBelongsToCouple(mediaKey: string, coupleId: string, expectedKind?: string): void {
    if (!mediaKey || mediaKey.includes('..') || mediaKey.startsWith('/')) {
      throw new MediaValidationError('Clave de archivo inválida')
    }
    const prefix = expectedKind
      ? `couples/${coupleId}/${expectedKind}/`
      : `couples/${coupleId}/`
    if (!mediaKey.startsWith(prefix)) {
      throw new MediaForbiddenError('No tienes permiso para acceder a este archivo')
    }
  }

  async requestUploadUrl(
    userId: string,
    input: RequestUploadUrlInput
  ): Promise<RequestUploadUrlResponse> {
    const coupleCtx = await this.requireCoupleContext(userId)
    const ext = getExtensionForMimeType(input.content_type)
    const mediaKey = `couples/${coupleCtx.coupleId}/${input.kind}/${crypto.randomUUID()}.${ext}`

    const signed = await this.signer.createUploadUrl({
      key: mediaKey,
      contentType: input.content_type,
      expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
      now: this.nowProvider(),
    })

    return {
      media_key: mediaKey,
      upload_url: signed.url,
      method: 'PUT',
      headers: signed.headers,
      expires_in: signed.expiresIn,
      expires_at: signed.expiresAt,
    }
  }

  /**
   * Emite una URL firmada GET de corta duración (<= 15 min) aplicando estrictamente
   * aislamiento por pareja e invariante Zero-Leak desde PostgreSQL.
   */
  async requestViewUrl(userId: string, mediaKey: string): Promise<RequestViewUrlResponse> {
    const coupleCtx = await this.requireCoupleContext(userId)
    this.assertKeyBelongsToCouple(mediaKey, coupleCtx.coupleId)

    // Invariante Zero-Leak: verificar en PostgreSQL si el archivo pertenece a una submission
    const ownership = await this.repo.findSubmissionByMediaKey(mediaKey)
    if (ownership) {
      if (ownership.coupleId !== coupleCtx.coupleId) {
        throw new MediaForbiddenError('No tienes permiso para acceder a este archivo')
      }
      if (ownership.submissionUserId !== userId && ownership.activityStatus !== 'revealed') {
        throw new MediaForbiddenError(
          'El archivo de tu pareja está bloqueado hasta que ambos completen la actividad'
        )
      }
    }

    const signed = await this.signer.createViewUrl({
      key: mediaKey,
      expiresInSeconds: VIEW_URL_TTL_SECONDS,
      now: this.nowProvider(),
    })

    return {
      media_key: mediaKey,
      view_url: signed.url,
      expires_in: signed.expiresIn,
      expires_at: signed.expiresAt,
    }
  }

  async compileWeeklyCollageForCouple(
    coupleId: string,
    timezone: string,
    referenceDate?: Date
  ): Promise<typeof weeklyCollages.$inferSelect | null> {
    const now = referenceDate ?? this.nowProvider()
    const { logicalDate } = computeLogicalDateParts(timezone, now)
    const { weekStartDate, weekEndDate } = computeIsoWeekRange(logicalDate)

    const revealedRows = await this.repo.findRevealedActivitiesInDateRange(
      coupleId,
      weekStartDate,
      weekEndDate
    )

    if (revealedRows.length === 0) {
      return null
    }

    // Priorizar actividades con fotografías para el collage visual (hasta 6 momentos)
    const sorted = [...revealedRows].sort((a, b) => {
      const aHasPhoto =
        a.activity.responseType === 'photo_only' || a.activity.responseType === 'both' ? 1 : 0
      const bHasPhoto =
        b.activity.responseType === 'photo_only' || b.activity.responseType === 'both' ? 1 : 0
      if (aHasPhoto !== bHasPhoto) return bHasPhoto - aHasPhoto
      return b.activity.logicalDate.localeCompare(a.activity.logicalDate)
    })

    const storedHighlights: StoredHighlightEntry[] = sorted.slice(0, 6).map((row) => ({
      activity_id: row.activity.id,
      logical_date: row.activity.logicalDate,
      prompt: row.activity.prompt,
      category: row.activity.category,
      response_type: row.activity.responseType,
      entries: row.submissions.map((sub) => ({
        user_id: sub.userId,
        name: sub.displayName,
        content: summarizeSubmissionText(sub),
        media_key: sub.mediaKey,
        music_track: extractMusicTrack(sub),
      })),
    }))

    return await this.repo.upsertWeeklyCollage({
      coupleId,
      weekStartDate,
      weekEndDate,
      highlights: storedHighlights,
      activitiesCount: revealedRows.length,
      now,
    })
  }

  async compileAllCouplesWeeklyCollages(referenceDate?: Date): Promise<{
    couplesChecked: number
    collagesCompiled: number
  }> {
    const activeCouples = await this.repo.listActiveCouples()
    let collagesCompiled = 0

    for (const couple of activeCouples) {
      const compiled = await this.compileWeeklyCollageForCouple(
        couple.id,
        couple.timezone,
        referenceDate
      )
      if (compiled) {
        collagesCompiled++
      }
    }

    return {
      couplesChecked: activeCouples.length,
      collagesCompiled,
    }
  }

  private mapHighlightsForUser(
    rawHighlights: unknown,
    userId: string
  ): WeeklyCollageHighlight[] {
    const list = Array.isArray(rawHighlights) ? (rawHighlights as StoredHighlightEntry[]) : []

    return list.map((h) => {
      const mine = h.entries?.find((e) => e.user_id === userId)
      const partner = h.entries?.find((e) => e.user_id !== userId)
      return {
        activity_id: h.activity_id,
        logical_date: h.logical_date,
        prompt: h.prompt,
        category: h.category,
        response_type: h.response_type,
        my_content: mine?.content ?? null,
        partner_content: partner?.content ?? null,
        my_media_key: mine?.media_key ?? null,
        partner_media_key: partner?.media_key ?? null,
        my_name: mine?.name,
        partner_name: partner?.name,
        my_music_track: mine?.music_track ?? null,
        partner_music_track: partner?.music_track ?? null,
      }
    })
  }

  private mapCollageRowForUser(
    row: typeof weeklyCollages.$inferSelect,
    userId: string
  ): WeeklyCollageItem {
    return {
      id: row.id,
      couple_id: row.coupleId,
      week_start_date: row.weekStartDate,
      week_end_date: row.weekEndDate,
      status: row.status,
      media_key: row.mediaKey ?? null,
      highlights: this.mapHighlightsForUser(row.highlights, userId),
      activities_count: row.activitiesCount,
      rendered_at: row.renderedAt ? row.renderedAt.toISOString() : null,
      created_at: row.createdAt.toISOString(),
    }
  }

  async listWeeklyCollages(userId: string): Promise<WeeklyCollageListResponse> {
    const coupleCtx = await this.requireCoupleContext(userId)

    // Compilación perezosa de la semana activa si ya hay actividades reveladas
    await this.compileWeeklyCollageForCouple(coupleCtx.coupleId, coupleCtx.timezone)

    const rows = await this.repo.listCollagesForCouple(coupleCtx.coupleId)
    return {
      items: rows.map((row) => this.mapCollageRowForUser(row, userId)),
    }
  }

  async saveRenderedCollage(
    userId: string,
    collageId: string,
    input: SaveRenderedCollageInput
  ): Promise<SaveRenderedCollageResponse> {
    const coupleCtx = await this.requireCoupleContext(userId)
    this.assertKeyBelongsToCouple(input.media_key, coupleCtx.coupleId, 'collage')

    const existing = await this.repo.findCollageById(collageId)
    if (!existing) {
      throw new MediaNotFoundError('El collage semanal no existe')
    }
    if (existing.coupleId !== coupleCtx.coupleId) {
      throw new MediaForbiddenError('No tienes permiso para actualizar este collage')
    }

    const updated = await this.repo.markCollageRendered({
      collageId: existing.id,
      coupleId: coupleCtx.coupleId,
      mediaKey: input.media_key,
      now: this.nowProvider(),
    })

    if (!updated) {
      throw new MediaNotFoundError('El collage semanal no existe')
    }

    return {
      status: 'success',
      collage: this.mapCollageRowForUser(updated, userId),
    }
  }

  // --- Collages Mensuales (Yope-style, desbloqueo últimos 3 días del mes) ---

  async compileMonthlyCollageForCouple(
    coupleId: string,
    timezone: string,
    referenceDate?: Date
  ): Promise<typeof monthlyCollages.$inferSelect | null> {
    const now = referenceDate ?? this.nowProvider()
    const { logicalDate } = computeLogicalDateParts(timezone, now)
    const { monthKey, monthStartDate, monthEndDate } = computeMonthRange(logicalDate)

    // Invariante Zero-Leak: findRevealedActivitiesInDateRange solo devuelve status = 'revealed'
    const revealedRows = await this.repo.findRevealedActivitiesInDateRange(
      coupleId,
      monthStartDate,
      monthEndDate
    )

    if (revealedRows.length === 0) {
      return null
    }

    // Recopilar hasta 12 fotos del mes (priorizando más recientes)
    const photos: MonthlyCollagePhoto[] = []
    for (const row of revealedRows) {
      for (const sub of row.submissions) {
        if (!sub.mediaKey) continue
        photos.push({
          activity_id: row.activity.id,
          logical_date: row.activity.logicalDate,
          category: row.activity.category,
          media_key: sub.mediaKey,
          owner_name: sub.displayName,
          caption: summarizeSubmissionText(sub),
        })
        if (photos.length >= MAX_MONTHLY_PHOTOS) break
      }
      if (photos.length >= MAX_MONTHLY_PHOTOS) break
    }

    // Top 3 categorías del mes
    const categoryCounts = new Map<MonthlyCollageCategoryStat['category'], number>()
    for (const row of revealedRows) {
      const cat = row.activity.category
      categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1)
    }
    const topCategories: MonthlyCollageCategoryStat[] = [...categoryCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([category, count]) => ({ category, count }))

    // Highlights destacados del mes (priorizando foto o música, hasta 6)
    const sorted = [...revealedRows].sort((a, b) => {
      const aScore =
        a.activity.responseType === 'photo_only' || a.activity.responseType === 'both'
          ? 2
          : a.activity.responseType === 'music'
            ? 1
            : 0
      const bScore =
        b.activity.responseType === 'photo_only' || b.activity.responseType === 'both'
          ? 2
          : b.activity.responseType === 'music'
            ? 1
            : 0
      if (aScore !== bScore) return bScore - aScore
      return b.activity.logicalDate.localeCompare(a.activity.logicalDate)
    })

    const storedHighlights: StoredHighlightEntry[] = sorted.slice(0, 6).map((row) => ({
      activity_id: row.activity.id,
      logical_date: row.activity.logicalDate,
      prompt: row.activity.prompt,
      category: row.activity.category,
      response_type: row.activity.responseType,
      entries: row.submissions.map((sub) => ({
        user_id: sub.userId,
        name: sub.displayName,
        content: summarizeSubmissionText(sub),
        media_key: sub.mediaKey,
        music_track: extractMusicTrack(sub),
      })),
    }))

    return await this.repo.upsertMonthlyCollage({
      coupleId,
      monthKey,
      monthStartDate,
      monthEndDate,
      highlights: storedHighlights,
      photos,
      activitiesCount: revealedRows.length,
      photosCount: photos.length,
      topCategories,
      now,
    })
  }

  private mapMonthlyCollageRowForUser(
    row: typeof monthlyCollages.$inferSelect,
    userId: string,
    unlocked: boolean
  ): MonthlyCollageItem {
    const photos = Array.isArray(row.photos) ? (row.photos as MonthlyCollagePhoto[]) : []
    const topCategories = Array.isArray(row.topCategories)
      ? (row.topCategories as MonthlyCollageCategoryStat[])
      : []

    return {
      id: row.id,
      couple_id: row.coupleId,
      month_key: row.monthKey,
      month_start_date: row.monthStartDate,
      month_end_date: row.monthEndDate,
      status: row.status,
      media_key: row.mediaKey ?? null,
      highlights: this.mapHighlightsForUser(row.highlights, userId),
      photos,
      activities_count: row.activitiesCount,
      photos_count: row.photosCount,
      top_categories: topCategories,
      is_unlocked: unlocked,
      rendered_at: row.renderedAt ? row.renderedAt.toISOString() : null,
      created_at: row.createdAt.toISOString(),
    }
  }

  async listMonthlyCollages(userId: string): Promise<MonthlyCollageListResponse> {
    const coupleCtx = await this.requireCoupleContext(userId)
    const now = this.nowProvider()
    const { logicalDate } = computeLogicalDateParts(coupleCtx.timezone, now)
    const lockInfo = computeMonthlyLockInfo(logicalDate)

    // Compilación perezosa del mes activo si hay actividades reveladas
    await this.compileMonthlyCollageForCouple(coupleCtx.coupleId, coupleCtx.timezone, now)

    const rows = await this.repo.listMonthlyCollagesForCouple(coupleCtx.coupleId)
    return {
      items: rows.map((row) =>
        this.mapMonthlyCollageRowForUser(row, userId, isMonthUnlocked(row.monthKey, logicalDate))
      ),
      current_month_lock: lockInfo,
    }
  }

  async saveRenderedMonthlyCollage(
    userId: string,
    collageId: string,
    input: SaveRenderedCollageInput
  ): Promise<SaveRenderedMonthlyCollageResponse> {
    const coupleCtx = await this.requireCoupleContext(userId)
    this.assertKeyBelongsToCouple(input.media_key, coupleCtx.coupleId, 'collage')

    const existing = await this.repo.findMonthlyCollageById(collageId)
    if (!existing) {
      throw new MediaNotFoundError('El collage mensual no existe')
    }
    if (existing.coupleId !== coupleCtx.coupleId) {
      throw new MediaForbiddenError('No tienes permiso para actualizar este collage')
    }

    const now = this.nowProvider()
    const { logicalDate } = computeLogicalDateParts(coupleCtx.timezone, now)
    if (!isMonthUnlocked(existing.monthKey, logicalDate)) {
      throw new MediaForbiddenError(
        'El álbum mensual se desbloquea en los últimos 3 días del mes'
      )
    }

    const updated = await this.repo.markMonthlyCollageRendered({
      collageId: existing.id,
      coupleId: coupleCtx.coupleId,
      mediaKey: input.media_key,
      now,
    })

    if (!updated) {
      throw new MediaNotFoundError('El collage mensual no existe')
    }

    return {
      status: 'success',
      collage: this.mapMonthlyCollageRowForUser(updated, userId, true),
    }
  }
}
