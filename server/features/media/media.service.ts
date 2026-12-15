import {
  ALLOWED_COLLAGE_MIME_TYPES,
  ALLOWED_PHOTO_MIME_TYPES,
  MAX_BATCH_VIEW_URLS,
  MAX_COLLAGE_SIZE_BYTES,
  MAX_DAILY_MURAL_PHOTOS_PER_COUPLE,
  MAX_PHOTO_SIZE_BYTES,
  UPLOAD_URL_TTL_SECONDS,
  VIEW_URL_TTL_SECONDS,
  getExtensionForMimeType,
  type CollageMusicTrack,
  type CreateMuralPhotoInput,
  type CreateMuralPhotoResponse,
  type MonthlyCollageCategoryStat,
  type MonthlyCollageItem,
  type MonthlyCollageListResponse,
  type MonthlyCollageLockInfo,
  type MonthlyCollagePhoto,
  type RequestBatchViewUrlsResponse,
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
import { consumeRateLimit } from '../../lib/rate-limit'
import { computeLogicalDateParts } from '../activities/activities.service'
import type { MuralPushNotifier } from '../notifications/notifications.service'
import type { CoupleEventPublisher } from '../realtime/realtime.publisher'
import {
  MediaForbiddenError,
  MediaNotFoundError,
  MediaRateLimitError,
  MediaValidationError,
} from './media.errors'
import { MediaRepository, type RevealedWeekActivityRow } from './media.repository'
import {
  createMediaObjectInspector,
  type MediaObjectInspector,
  type MediaStorageSigner,
} from './r2.signer'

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

export const MIN_PHOTOS_TO_UNLOCK_MONTHLY_COLLAGE = 2
export const UPLOAD_URL_RATE_LIMIT_MAX_ATTEMPTS = 40
export const UPLOAD_URL_RATE_LIMIT_WINDOW_SECONDS = 15 * 60
export const UPLOAD_URL_RATE_LIMIT_LOCKOUT_SECONDS = 15 * 60

export function isMonthlyCollageUnlocked(photosCount: number): boolean {
  return photosCount >= MIN_PHOTOS_TO_UNLOCK_MONTHLY_COLLAGE
}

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
  private readonly objectInspector: MediaObjectInspector
  private readonly maxDailyMuralPhotos: number

  constructor(
    private readonly db: DbClient,
    private readonly signer: MediaStorageSigner,
    private readonly nowProvider: () => Date = () => new Date(),
    private readonly publisher?: CoupleEventPublisher,
    private readonly dispatchTask: (task: Promise<unknown>) => Promise<void> = async (task) => {
      await task.catch(() => undefined)
    },
    private readonly pushNotifier?: MuralPushNotifier,
    objectInspector?: MediaObjectInspector,
    maxDailyMuralPhotos: number = MAX_DAILY_MURAL_PHOTOS_PER_COUPLE
  ) {
    this.repo = new MediaRepository(db)
    this.objectInspector = objectInspector ?? createMediaObjectInspector()
    this.maxDailyMuralPhotos =
      Number.isInteger(maxDailyMuralPhotos) && maxDailyMuralPhotos > 0
        ? maxDailyMuralPhotos
        : MAX_DAILY_MURAL_PHOTOS_PER_COUPLE
  }

  private async verifyStoredMediaObject(params: {
    mediaKey: string
    maxSizeBytes: number
    allowedMimeTypes: readonly string[]
    missingMessage: string
  }): Promise<void> {
    const storedHead = await this.objectInspector.head(params.mediaKey)
    if (!storedHead) {
      throw new MediaNotFoundError(params.missingMessage)
    }
    if (
      !Number.isFinite(storedHead.size) ||
      storedHead.size <= 0 ||
      storedHead.size > params.maxSizeBytes
    ) {
      throw new MediaValidationError(
        `El tamaño del archivo en almacenamiento es inválido o supera el máximo (${Math.round(params.maxSizeBytes / (1024 * 1024))} MB)`
      )
    }
    const baseContentType = storedHead.contentType?.split(';')[0]?.trim().toLowerCase() ?? ''
    if (!params.allowedMimeTypes.includes(baseContentType)) {
      throw new MediaValidationError(
        `Tipo MIME inválido en almacenamiento (${baseContentType || 'desconocido'}). Permitidos: ${params.allowedMimeTypes.join(', ')}`
      )
    }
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
    const now = this.nowProvider()

    const rateLimit = await consumeRateLimit(this.db, {
      identifier: `media:upload:${coupleCtx.coupleId}`,
      maxAttempts: UPLOAD_URL_RATE_LIMIT_MAX_ATTEMPTS,
      windowSeconds: UPLOAD_URL_RATE_LIMIT_WINDOW_SECONDS,
      lockoutSeconds: UPLOAD_URL_RATE_LIMIT_LOCKOUT_SECONDS,
      now,
    })
    if (!rateLimit.allowed) {
      throw new MediaRateLimitError(
        'Alcanzaron el límite temporal de subidas multimedia. Intenta de nuevo en unos minutos.',
        rateLimit.retryAfterSeconds
      )
    }

    const ext = getExtensionForMimeType(input.content_type)
    const mediaKey = `couples/${coupleCtx.coupleId}/${input.kind}/${crypto.randomUUID()}.${ext}`

    const signed = await this.signer.createUploadUrl({
      key: mediaKey,
      contentType: input.content_type,
      contentLength: input.size_bytes,
      expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
      now,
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

    // Invariante Zero-Leak: verificar en PostgreSQL si el archivo pertenece a una submission de la pareja
    const ownership = await this.repo.findSubmissionByMediaKey(mediaKey, coupleCtx.coupleId)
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

  /**
   * Emite URLs firmadas GET en lote (hasta MAX_BATCH_VIEW_URLS) verificando estrictamente
   * aislamiento por pareja e invariante Zero-Leak para CADA clave (fail-closed si alguna falla).
   */
  async requestBatchViewUrls(
    userId: string,
    mediaKeys: string[]
  ): Promise<RequestBatchViewUrlsResponse> {
    if (mediaKeys.length === 0 || mediaKeys.length > MAX_BATCH_VIEW_URLS) {
      throw new MediaValidationError(
        `El lote debe contener entre 1 y ${MAX_BATCH_VIEW_URLS} claves de archivo`
      )
    }

    const coupleCtx = await this.requireCoupleContext(userId)
    const uniqueKeys = Array.from(new Set(mediaKeys))

    // 1. Validación estricta de formato y prefijo de pareja para cada clave
    for (const key of uniqueKeys) {
      this.assertKeyBelongsToCouple(key, coupleCtx.coupleId)
    }

    // 2. Verificación Zero-Leak y propiedad en PostgreSQL (en lote)
    const [submissionsByKey, muralByKey] = await Promise.all([
      this.repo.findSubmissionsByMediaKeys(uniqueKeys, coupleCtx.coupleId),
      this.repo.findMuralPhotosByMediaKeys(uniqueKeys),
    ])

    for (const key of uniqueKeys) {
      const submissionOwnership = submissionsByKey.get(key)
      if (submissionOwnership) {
        if (submissionOwnership.coupleId !== coupleCtx.coupleId) {
          throw new MediaForbiddenError('No tienes permiso para acceder a este archivo')
        }
        if (
          submissionOwnership.submissionUserId !== userId &&
          submissionOwnership.activityStatus !== 'revealed'
        ) {
          throw new MediaForbiddenError(
            'El archivo de tu pareja está bloqueado hasta que ambos completen la actividad'
          )
        }
        continue
      }

      const muralOwnership = muralByKey.get(key)
      if (muralOwnership && muralOwnership.coupleId !== coupleCtx.coupleId) {
        throw new MediaForbiddenError('No tienes permiso para acceder a este archivo')
      }
    }

    // 3. Firmar todas las claves autorizadas en paralelo
    const now = this.nowProvider()
    const items = await Promise.all(
      uniqueKeys.map(async (key): Promise<RequestViewUrlResponse> => {
        const signed = await this.signer.createViewUrl({
          key,
          expiresInSeconds: VIEW_URL_TTL_SECONDS,
          now,
        })
        return {
          media_key: key,
          view_url: signed.url,
          expires_in: signed.expiresIn,
          expires_at: signed.expiresAt,
        }
      })
    )

    return { items }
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

    // Validación servidor HEAD en R2 antes de sellar el collage en BD
    await this.verifyStoredMediaObject({
      mediaKey: input.media_key,
      maxSizeBytes: MAX_COLLAGE_SIZE_BYTES,
      allowedMimeTypes: ALLOWED_COLLAGE_MIME_TYPES,
      missingMessage:
        'El archivo del collage no existe en el almacenamiento. Sube el collage antes de guardarlo.',
    })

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

  // --- Mural Mensual vivo (fotos de retos revelados + fotos espontáneas) ---

  async createMuralPhoto(
    userId: string,
    input: CreateMuralPhotoInput
  ): Promise<{ body: CreateMuralPhotoResponse; statusCode: 200 | 201 }> {
    const coupleCtx = await this.requireCoupleContext(userId)
    this.assertKeyBelongsToCouple(input.media_key, coupleCtx.coupleId, 'photo')

    // Garantía Zero-Leak: impedir registrar como foto espontánea un archivo ya vinculado a una submission
    const submissionOwnership = await this.repo.findSubmissionByMediaKey(
      input.media_key,
      coupleCtx.coupleId
    )
    if (submissionOwnership) {
      throw new MediaForbiddenError(
        'Esta imagen pertenece a una actividad diaria y no puede registrarse en el mural'
      )
    }

    // Validación servidor (4A.4): comprobar existencia, tamaño y Content-Type real en R2 vía HEAD antes de insertar
    await this.verifyStoredMediaObject({
      mediaKey: input.media_key,
      maxSizeBytes: MAX_PHOTO_SIZE_BYTES,
      allowedMimeTypes: ALLOWED_PHOTO_MIME_TYPES,
      missingMessage:
        'El archivo no existe en el almacenamiento. Sube la foto antes de registrarla en el mural.',
    })

    const now = this.nowProvider()
    const { logicalDate } = computeLogicalDateParts(coupleCtx.timezone, now)
    const { monthKey } = computeMonthRange(logicalDate)
    const normalizedCaption = input.caption?.trim() ? input.caption.trim() : null

    const txResult = await this.repo.createMuralPhotoIdempotent({
      coupleId: coupleCtx.coupleId,
      userId,
      mediaKey: input.media_key,
      caption: normalizedCaption,
      logicalDate,
      monthKey,
      clientMutationId: input.client_mutation_id,
      maxDailyPhotos: this.maxDailyMuralPhotos,
      now,
    })

    if (!txResult.isReplay) {
      await this.compileMonthlyCollageForCouple(coupleCtx.coupleId, coupleCtx.timezone, now)

      const sideEffects: Array<Promise<unknown>> = []
      if (this.publisher) {
        sideEffects.push(
          this.publisher.publish({
            coupleId: coupleCtx.coupleId,
            audience: 'partner_only',
            excludeUserId: userId,
            event: {
              type: 'mural_photo_added',
              monthKey,
              timestamp: now.toISOString(),
            },
          })
        )
      }
      if (this.pushNotifier) {
        sideEffects.push(
          this.pushNotifier.notifyPartnerMuralPhotoAdded(coupleCtx.coupleId, userId, monthKey)
        )
      }
      if (sideEffects.length > 0) {
        await this.dispatchTask(Promise.allSettled(sideEffects))
      }
    }

    return {
      body: txResult.responseBody,
      statusCode: txResult.statusCode,
    }
  }

  async compileMonthlyCollageForCouple(
    coupleId: string,
    timezone: string,
    referenceDate?: Date
  ): Promise<typeof monthlyCollages.$inferSelect | null> {
    const now = referenceDate ?? this.nowProvider()
    const { logicalDate } = computeLogicalDateParts(timezone, now)
    const { monthKey, monthStartDate, monthEndDate } = computeMonthRange(logicalDate)

    // Invariante Zero-Leak: findRevealedActivitiesInDateRange solo devuelve status = 'revealed'
    const [revealedRows, muralRows] = await Promise.all([
      this.repo.findRevealedActivitiesInDateRange(coupleId, monthStartDate, monthEndDate),
      this.repo.findMuralPhotosByMonth(coupleId, monthKey),
    ])

    if (revealedRows.length === 0 && muralRows.length === 0) {
      return null
    }

    // Fusionar todas las fotos del mes: retos revelados + fotos espontáneas del mural
    const photos: MonthlyCollagePhoto[] = []
    for (const row of revealedRows) {
      if (row.activity.responseType === 'voice') continue
      for (const sub of row.submissions) {
        if (!sub.mediaKey || sub.mediaKey.includes('/voice/')) continue
        photos.push({
          id: sub.submissionId,
          source: 'activity',
          activity_id: row.activity.id,
          logical_date: row.activity.logicalDate,
          category: row.activity.category,
          media_key: sub.mediaKey,
          owner_name: sub.displayName,
          caption: summarizeSubmissionText(sub),
          created_at: sub.completedAt.toISOString(),
        })
      }
    }

    for (const mural of muralRows) {
      photos.push({
        id: mural.id,
        source: 'mural',
        activity_id: null,
        logical_date: mural.logicalDate,
        category: null,
        media_key: mural.mediaKey,
        owner_name: mural.displayName,
        caption: mural.caption ?? null,
        created_at: mural.createdAt.toISOString(),
      })
    }

    // Ordenar de la más reciente a la más antigua (el frontend toma las 14 más recientes para el collage 9:16)
    photos.sort((a, b) => {
      const dateCmp = b.logical_date.localeCompare(a.logical_date)
      if (dateCmp !== 0) return dateCmp
      return (b.created_at ?? '').localeCompare(a.created_at ?? '')
    })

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

    // Solo lectura: la compilación del mural mensual ocurre al escribir (createMuralPhoto / reveal de actividad)
    const rows = await this.repo.listMonthlyCollagesForCouple(coupleCtx.coupleId)
    const currentMonthRow = rows.find((row) => row.monthKey === lockInfo.month_key)
    const currentMonthUnlocked = isMonthlyCollageUnlocked(currentMonthRow?.photosCount ?? 0)

    return {
      items: rows.map((row) =>
        this.mapMonthlyCollageRowForUser(row, userId, isMonthlyCollageUnlocked(row.photosCount))
      ),
      current_month_lock: {
        ...lockInfo,
        is_unlocked: currentMonthUnlocked,
        days_remaining: currentMonthUnlocked ? 0 : lockInfo.days_remaining,
      },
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
    if (!isMonthlyCollageUnlocked(existing.photosCount)) {
      throw new MediaForbiddenError(
        `Necesitan al menos ${MIN_PHOTOS_TO_UNLOCK_MONTHLY_COLLAGE} fotos en el mural del mes para exportar el collage`
      )
    }

    // Validación servidor HEAD en R2 antes de sellar el collage mensual en BD
    await this.verifyStoredMediaObject({
      mediaKey: input.media_key,
      maxSizeBytes: MAX_COLLAGE_SIZE_BYTES,
      allowedMimeTypes: ALLOWED_COLLAGE_MIME_TYPES,
      missingMessage:
        'El archivo del collage mensual no existe en el almacenamiento. Sube el collage antes de guardarlo.',
    })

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

  /**
   * Limpieza periódica de objetos huérfanos en R2 bajo `couples/` que fueron subidos
   * pero nunca registrados en PostgreSQL (respeta ventana de gracia de 24h y nunca toca
   * fotos referenciadas ni `assets/segmentation/`).
   */
  async cleanupOrphanedR2Objects(
    bucket: Pick<R2Bucket, 'list' | 'delete'>,
    options?: {
      minAgeMs?: number
      maxObjectsPerRun?: number
      now?: Date
    }
  ): Promise<{ scanned: number; candidates: number; referenced: number; deleted: number }> {
    const now = options?.now ?? this.nowProvider()
    const minAgeMs = options?.minAgeMs ?? 24 * 60 * 60 * 1000
    const maxObjectsPerRun = options?.maxObjectsPerRun ?? 200
    const cutoffTime = now.getTime() - minAgeMs

    let scanned = 0
    let cursor: string | undefined
    const agedKeys: string[] = []

    while (scanned < maxObjectsPerRun) {
      const remaining = maxObjectsPerRun - scanned
      const page = await bucket.list({
        prefix: 'couples/',
        limit: Math.min(100, remaining),
        cursor,
      })

      for (const obj of page.objects) {
        scanned++
        if (obj.uploaded.getTime() <= cutoffTime) {
          agedKeys.push(obj.key)
        }
      }

      if (!page.truncated || !page.cursor) {
        break
      }
      cursor = page.cursor
    }

    if (agedKeys.length === 0) {
      return { scanned, candidates: 0, referenced: 0, deleted: 0 }
    }

    const referencedSet = await this.repo.findReferencedMediaKeys(agedKeys)
    const orphanKeys = agedKeys.filter((k) => !referencedSet.has(k))

    if (orphanKeys.length > 0) {
      await bucket.delete(orphanKeys)
    }

    return {
      scanned,
      candidates: agedKeys.length,
      referenced: agedKeys.length - orphanKeys.length,
      deleted: orphanKeys.length,
    }
  }
}
