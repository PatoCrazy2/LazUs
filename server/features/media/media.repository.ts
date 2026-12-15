import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import type { CreateMuralPhotoResponse } from '../../../shared'
import type { DbClient } from '../../db'
import {
  coupleMediaUsage,
  coupleMembers,
  couples,
  dailyActivities,
  idempotencyKeys,
  maintenanceJobsState,
  monthlyCollages,
  muralPhotos,
  submissions,
  users,
  weeklyCollages,
} from '../../db/schema'
import { MediaConflictError, MediaForbiddenError, MediaRateLimitError } from './media.errors'

export interface MediaCoupleContext {
  coupleId: string
  timezone: string
  role: 'partner_a' | 'partner_b'
}

export interface SubmissionMediaOwnership {
  submissionId: string
  submissionUserId: string
  activityId: string
  coupleId: string
  activityStatus: 'pending' | 'revealed'
}

export interface RevealedWeekActivityRow {
  activity: typeof dailyActivities.$inferSelect
  submissions: Array<{
    submissionId: string
    userId: string
    displayName: string
    content: string | null
    mediaKey: string | null
    payload: unknown
    completedAt: Date
  }>
}

export interface MuralPhotoRow {
  id: string
  coupleId: string
  userId: string
  displayName: string
  mediaKey: string
  caption: string | null
  logicalDate: string
  monthKey: string
  createdAt: Date
}

export class MediaRepository {
  constructor(private readonly db: DbClient) {}

  async findActiveCoupleContextByUserId(userId: string): Promise<MediaCoupleContext | null> {
    const [row] = await this.db
      .select({
        coupleId: couples.id,
        timezone: couples.timezone,
        role: coupleMembers.role,
      })
      .from(coupleMembers)
      .innerJoin(couples, eq(coupleMembers.coupleId, couples.id))
      .where(and(eq(coupleMembers.userId, userId), eq(couples.status, 'active')))
      .limit(1)

    return row ?? null
  }

  async findSubmissionByMediaKey(
    mediaKey: string,
    coupleId?: string
  ): Promise<SubmissionMediaOwnership | null> {
    const condition = coupleId
      ? and(eq(submissions.mediaKey, mediaKey), eq(dailyActivities.coupleId, coupleId))
      : eq(submissions.mediaKey, mediaKey)

    const [row] = await this.db
      .select({
        submissionId: submissions.id,
        submissionUserId: submissions.userId,
        activityId: dailyActivities.id,
        coupleId: dailyActivities.coupleId,
        activityStatus: dailyActivities.status,
      })
      .from(submissions)
      .innerJoin(dailyActivities, eq(submissions.activityId, dailyActivities.id))
      .where(condition)
      .limit(1)

    return row ?? null
  }

  async findSubmissionsByMediaKeys(
    mediaKeys: string[],
    coupleId?: string
  ): Promise<Map<string, SubmissionMediaOwnership>> {
    const map = new Map<string, SubmissionMediaOwnership>()
    if (mediaKeys.length === 0) return map

    const condition = coupleId
      ? and(inArray(submissions.mediaKey, mediaKeys), eq(dailyActivities.coupleId, coupleId))
      : inArray(submissions.mediaKey, mediaKeys)

    const rows = await this.db
      .select({
        mediaKey: submissions.mediaKey,
        submissionId: submissions.id,
        submissionUserId: submissions.userId,
        activityId: dailyActivities.id,
        coupleId: dailyActivities.coupleId,
        activityStatus: dailyActivities.status,
      })
      .from(submissions)
      .innerJoin(dailyActivities, eq(submissions.activityId, dailyActivities.id))
      .where(condition)

    for (const row of rows) {
      if (!row.mediaKey) continue
      map.set(row.mediaKey, {
        submissionId: row.submissionId,
        submissionUserId: row.submissionUserId,
        activityId: row.activityId,
        coupleId: row.coupleId,
        activityStatus: row.activityStatus,
      })
    }

    return map
  }

  async findMuralPhotosByMediaKeys(
    mediaKeys: string[]
  ): Promise<Map<string, { id: string; coupleId: string }>> {
    const map = new Map<string, { id: string; coupleId: string }>()
    if (mediaKeys.length === 0) return map

    const rows = await this.db
      .select({
        id: muralPhotos.id,
        coupleId: muralPhotos.coupleId,
        mediaKey: muralPhotos.mediaKey,
      })
      .from(muralPhotos)
      .where(inArray(muralPhotos.mediaKey, mediaKeys))

    for (const row of rows) {
      map.set(row.mediaKey, { id: row.id, coupleId: row.coupleId })
    }

    return map
  }

  /**
   * Devuelve el subconjunto de claves registradas para una pareja fuera de `submissions`
   * (`mural_photos`, `weekly_collages`, `monthly_collages`).
   * Usado por `view-url` / `view-urls` para impedir firmar claves arbitrarias no persistidas en BD.
   */
  async findRegisteredNonSubmissionMediaKeys(
    mediaKeys: string[],
    coupleId: string
  ): Promise<Set<string>> {
    const registered = new Set<string>()
    if (mediaKeys.length === 0) return registered

    const [muralRows, weeklyRows, monthlyRows] = await Promise.all([
      this.db
        .select({ mediaKey: muralPhotos.mediaKey })
        .from(muralPhotos)
        .where(and(eq(muralPhotos.coupleId, coupleId), inArray(muralPhotos.mediaKey, mediaKeys))),
      this.db
        .select({ mediaKey: weeklyCollages.mediaKey })
        .from(weeklyCollages)
        .where(
          and(eq(weeklyCollages.coupleId, coupleId), inArray(weeklyCollages.mediaKey, mediaKeys))
        ),
      this.db
        .select({ mediaKey: monthlyCollages.mediaKey })
        .from(monthlyCollages)
        .where(
          and(eq(monthlyCollages.coupleId, coupleId), inArray(monthlyCollages.mediaKey, mediaKeys))
        ),
    ])

    for (const r of muralRows) if (r.mediaKey) registered.add(r.mediaKey)
    for (const r of weeklyRows) if (r.mediaKey) registered.add(r.mediaKey)
    for (const r of monthlyRows) if (r.mediaKey) registered.add(r.mediaKey)

    return registered
  }

  async getMaintenanceCursor(jobKey: string): Promise<string | null> {
    const [row] = await this.db
      .select({ cursor: maintenanceJobsState.cursor })
      .from(maintenanceJobsState)
      .where(eq(maintenanceJobsState.jobKey, jobKey))
      .limit(1)
    return row?.cursor ?? null
  }

  async saveMaintenanceCursor(jobKey: string, cursor: string | null, now: Date): Promise<void> {
    await this.db
      .insert(maintenanceJobsState)
      .values({
        jobKey,
        cursor,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: maintenanceJobsState.jobKey,
        set: {
          cursor,
          updatedAt: now,
        },
      })
  }

  async consumeCoupleUploadQuota(params: {
    coupleId: string
    usageDate: string
    sizeBytes: number
    maxDailyFiles: number
    maxDailyBytes: number
    maxTotalBytes: number
    now: Date
  }): Promise<
    | { allowed: true }
    | {
        allowed: false
        reason: 'daily_files' | 'daily_bytes' | 'total_bytes'
        retryAfterSeconds?: number
      }
  > {
    return await this.db.transaction(async (tx) => {
      await tx
        .insert(coupleMediaUsage)
        .values({
          coupleId: params.coupleId,
          usageDate: params.usageDate,
          dailyFilesCount: 0,
          dailyBytes: 0,
          totalFilesCount: 0,
          totalBytes: 0,
          updatedAt: params.now,
        })
        .onConflictDoNothing({ target: coupleMediaUsage.coupleId })

      const locked = await tx.execute(
        sql`SELECT usage_date, daily_files_count, daily_bytes, total_files_count, total_bytes
            FROM ${coupleMediaUsage}
            WHERE couple_id = ${params.coupleId}
            FOR UPDATE`
      )
      const raw = locked.rows[0] as
        | {
            usage_date: string
            daily_files_count: number | string
            daily_bytes: number | string
            total_files_count: number | string
            total_bytes: number | string
          }
        | undefined

      const isSameDay = raw?.usage_date === params.usageDate
      const currentDailyFiles = isSameDay ? Number(raw?.daily_files_count ?? 0) : 0
      const currentDailyBytes = isSameDay ? Number(raw?.daily_bytes ?? 0) : 0
      const currentTotalFiles = Number(raw?.total_files_count ?? 0)
      const currentTotalBytes = Number(raw?.total_bytes ?? 0)

      if (currentTotalBytes + params.sizeBytes > params.maxTotalBytes) {
        return {
          allowed: false,
          reason: 'total_bytes',
        }
      }

      const endOfUtcDayMs = Date.UTC(
        params.now.getUTCFullYear(),
        params.now.getUTCMonth(),
        params.now.getUTCDate() + 1,
        0,
        0,
        0
      )
      const retryAfterSeconds = Math.max(
        60,
        Math.ceil((endOfUtcDayMs - params.now.getTime()) / 1000)
      )

      if (currentDailyFiles + 1 > params.maxDailyFiles) {
        return {
          allowed: false,
          reason: 'daily_files',
          retryAfterSeconds,
        }
      }

      if (currentDailyBytes + params.sizeBytes > params.maxDailyBytes) {
        return {
          allowed: false,
          reason: 'daily_bytes',
          retryAfterSeconds,
        }
      }

      await tx
        .update(coupleMediaUsage)
        .set({
          usageDate: params.usageDate,
          dailyFilesCount: currentDailyFiles + 1,
          dailyBytes: currentDailyBytes + params.sizeBytes,
          totalFilesCount: currentTotalFiles + 1,
          totalBytes: currentTotalBytes + params.sizeBytes,
          updatedAt: params.now,
        })
        .where(eq(coupleMediaUsage.coupleId, params.coupleId))

      return { allowed: true }
    })
  }

  /**
   * Devuelve el subconjunto de claves que siguen referenciadas en alguna tabla de PostgreSQL
   * (submissions, mural_photos, weekly_collages o monthly_collages). Usado por el cron de huérfanas.
   */
  async findReferencedMediaKeys(mediaKeys: string[]): Promise<Set<string>> {
    const referenced = new Set<string>()
    if (mediaKeys.length === 0) return referenced

    const [subRows, muralRows, weeklyRows, monthlyRows] = await Promise.all([
      this.db
        .select({ mediaKey: submissions.mediaKey })
        .from(submissions)
        .where(inArray(submissions.mediaKey, mediaKeys)),
      this.db
        .select({ mediaKey: muralPhotos.mediaKey })
        .from(muralPhotos)
        .where(inArray(muralPhotos.mediaKey, mediaKeys)),
      this.db
        .select({ mediaKey: weeklyCollages.mediaKey })
        .from(weeklyCollages)
        .where(inArray(weeklyCollages.mediaKey, mediaKeys)),
      this.db
        .select({ mediaKey: monthlyCollages.mediaKey })
        .from(monthlyCollages)
        .where(inArray(monthlyCollages.mediaKey, mediaKeys)),
    ])

    for (const r of subRows) if (r.mediaKey) referenced.add(r.mediaKey)
    for (const r of muralRows) if (r.mediaKey) referenced.add(r.mediaKey)
    for (const r of weeklyRows) if (r.mediaKey) referenced.add(r.mediaKey)
    for (const r of monthlyRows) if (r.mediaKey) referenced.add(r.mediaKey)

    return referenced
  }

  async listActiveCouples(): Promise<Array<{ id: string; timezone: string }>> {
    return await this.db
      .select({
        id: couples.id,
        timezone: couples.timezone,
      })
      .from(couples)
      .where(eq(couples.status, 'active'))
  }

  async findRevealedActivitiesInDateRange(
    coupleId: string,
    weekStartDate: string,
    weekEndDate: string
  ): Promise<RevealedWeekActivityRow[]> {
    const activities = await this.db
      .select()
      .from(dailyActivities)
      .where(
        and(
          eq(dailyActivities.coupleId, coupleId),
          eq(dailyActivities.status, 'revealed'),
          gte(dailyActivities.logicalDate, weekStartDate),
          lte(dailyActivities.logicalDate, weekEndDate)
        )
      )
      .orderBy(desc(dailyActivities.logicalDate))

    if (activities.length === 0) {
      return []
    }

    const activityIds = activities.map((a) => a.id)
    const subs = await this.db
      .select({
        submissionId: submissions.id,
        activityId: submissions.activityId,
        userId: submissions.userId,
        displayName: users.displayName,
        content: submissions.content,
        mediaKey: submissions.mediaKey,
        payload: submissions.payload,
        completedAt: submissions.completedAt,
      })
      .from(submissions)
      .innerJoin(users, eq(submissions.userId, users.id))
      .where(inArray(submissions.activityId, activityIds))

    const byActivity = new Map<string, RevealedWeekActivityRow['submissions']>()
    for (const s of subs) {
      const list = byActivity.get(s.activityId) ?? []
      list.push({
        submissionId: s.submissionId,
        userId: s.userId,
        displayName: s.displayName,
        content: s.content,
        mediaKey: s.mediaKey,
        payload: s.payload,
        completedAt: s.completedAt,
      })
      byActivity.set(s.activityId, list)
    }

    return activities.map((activity) => ({
      activity,
      submissions: byActivity.get(activity.id) ?? [],
    }))
  }

  async findCollageByCoupleAndWeek(coupleId: string, weekStartDate: string) {
    const [row] = await this.db
      .select()
      .from(weeklyCollages)
      .where(
        and(
          eq(weeklyCollages.coupleId, coupleId),
          eq(weeklyCollages.weekStartDate, weekStartDate)
        )
      )
      .limit(1)
    return row ?? null
  }

  async findCollageById(collageId: string) {
    const [row] = await this.db
      .select()
      .from(weeklyCollages)
      .where(eq(weeklyCollages.id, collageId))
      .limit(1)
    return row ?? null
  }

  async listCollagesForCouple(coupleId: string, limit = 52) {
    return await this.db
      .select()
      .from(weeklyCollages)
      .where(eq(weeklyCollages.coupleId, coupleId))
      .orderBy(desc(weeklyCollages.weekStartDate))
      .limit(limit)
  }

  async upsertWeeklyCollage(params: {
    coupleId: string
    weekStartDate: string
    weekEndDate: string
    highlights: unknown
    activitiesCount: number
    now: Date
  }) {
    const existing = await this.findCollageByCoupleAndWeek(params.coupleId, params.weekStartDate)
    if (!existing) {
      const [created] = await this.db
        .insert(weeklyCollages)
        .values({
          coupleId: params.coupleId,
          weekStartDate: params.weekStartDate,
          weekEndDate: params.weekEndDate,
          status: 'ready',
          highlights: params.highlights,
          activitiesCount: params.activitiesCount,
          createdAt: params.now,
          updatedAt: params.now,
        })
        .returning()
      return created!
    }

    // Si llegaron nuevas actividades reveladas durante la semana, actualizamos highlights
    // pero preservamos rendered/mediaKey si no cambió el conteo.
    const countChanged = existing.activitiesCount !== params.activitiesCount
    const [updated] = await this.db
      .update(weeklyCollages)
      .set({
        highlights: params.highlights,
        activitiesCount: params.activitiesCount,
        status: countChanged ? 'ready' : existing.status,
        updatedAt: params.now,
      })
      .where(eq(weeklyCollages.id, existing.id))
      .returning()

    return updated!
  }

  async markCollageRendered(params: {
    collageId: string
    coupleId: string
    mediaKey: string
    now: Date
  }) {
    const [updated] = await this.db
      .update(weeklyCollages)
      .set({
        status: 'rendered',
        mediaKey: params.mediaKey,
        renderedAt: params.now,
        updatedAt: params.now,
      })
      .where(
        and(eq(weeklyCollages.id, params.collageId), eq(weeklyCollages.coupleId, params.coupleId))
      )
      .returning()

    return updated ?? null
  }

  async findMonthlyCollageByCoupleAndMonth(coupleId: string, monthKey: string) {
    const [row] = await this.db
      .select()
      .from(monthlyCollages)
      .where(
        and(eq(monthlyCollages.coupleId, coupleId), eq(monthlyCollages.monthKey, monthKey))
      )
      .limit(1)
    return row ?? null
  }

  async findMonthlyCollageById(collageId: string) {
    const [row] = await this.db
      .select()
      .from(monthlyCollages)
      .where(eq(monthlyCollages.id, collageId))
      .limit(1)
    return row ?? null
  }

  async listMonthlyCollagesForCouple(coupleId: string, limit = 24) {
    return await this.db
      .select()
      .from(monthlyCollages)
      .where(eq(monthlyCollages.coupleId, coupleId))
      .orderBy(desc(monthlyCollages.monthKey))
      .limit(limit)
  }

  async upsertMonthlyCollage(params: {
    coupleId: string
    monthKey: string
    monthStartDate: string
    monthEndDate: string
    highlights: unknown
    photos: unknown
    activitiesCount: number
    photosCount: number
    topCategories: unknown
    now: Date
  }) {
    const existing = await this.findMonthlyCollageByCoupleAndMonth(params.coupleId, params.monthKey)
    if (!existing) {
      const [created] = await this.db
        .insert(monthlyCollages)
        .values({
          coupleId: params.coupleId,
          monthKey: params.monthKey,
          monthStartDate: params.monthStartDate,
          monthEndDate: params.monthEndDate,
          status: 'ready',
          highlights: params.highlights,
          photos: params.photos,
          activitiesCount: params.activitiesCount,
          photosCount: params.photosCount,
          topCategories: params.topCategories,
          createdAt: params.now,
          updatedAt: params.now,
        })
        .returning()
      return created!
    }

    const changed =
      existing.activitiesCount !== params.activitiesCount ||
      existing.photosCount !== params.photosCount

    const [updated] = await this.db
      .update(monthlyCollages)
      .set({
        highlights: params.highlights,
        photos: params.photos,
        activitiesCount: params.activitiesCount,
        photosCount: params.photosCount,
        topCategories: params.topCategories,
        status: changed ? 'ready' : existing.status,
        updatedAt: params.now,
      })
      .where(eq(monthlyCollages.id, existing.id))
      .returning()

    return updated!
  }

  async markMonthlyCollageRendered(params: {
    collageId: string
    coupleId: string
    mediaKey: string
    now: Date
  }) {
    const [updated] = await this.db
      .update(monthlyCollages)
      .set({
        status: 'rendered',
        mediaKey: params.mediaKey,
        renderedAt: params.now,
        updatedAt: params.now,
      })
      .where(
        and(eq(monthlyCollages.id, params.collageId), eq(monthlyCollages.coupleId, params.coupleId))
      )
      .returning()

    return updated ?? null
  }

  async findMuralPhotosByMonth(coupleId: string, monthKey: string): Promise<MuralPhotoRow[]> {
    return await this.db
      .select({
        id: muralPhotos.id,
        coupleId: muralPhotos.coupleId,
        userId: muralPhotos.userId,
        displayName: users.displayName,
        mediaKey: muralPhotos.mediaKey,
        caption: muralPhotos.caption,
        logicalDate: muralPhotos.logicalDate,
        monthKey: muralPhotos.monthKey,
        createdAt: muralPhotos.createdAt,
      })
      .from(muralPhotos)
      .innerJoin(users, eq(muralPhotos.userId, users.id))
      .where(and(eq(muralPhotos.coupleId, coupleId), eq(muralPhotos.monthKey, monthKey)))
      .orderBy(desc(muralPhotos.createdAt))
  }

  async createMuralPhotoIdempotent(params: {
    coupleId: string
    userId: string
    mediaKey: string
    caption: string | null
    logicalDate: string
    monthKey: string
    clientMutationId: string
    maxDailyPhotos: number
    now: Date
  }): Promise<{
    isReplay: boolean
    statusCode: 200 | 201
    responseBody: CreateMuralPhotoResponse
  }> {
    return await this.db.transaction(async (tx) => {
      // 1. Bloqueo pesimista sobre la pareja para serializar el tope diario y evitar TOCTOU
      await tx.execute(sql`SELECT id FROM ${couples} WHERE id = ${params.coupleId} FOR UPDATE`)

      // 2. Comprobar llave de idempotencia DESPUÉS del bloqueo, validando userId, operationType y recurso
      const expectedResourceId = `${params.coupleId}:${params.mediaKey}`
      const [existingKey] = await tx
        .select({
          userId: idempotencyKeys.userId,
          operationType: idempotencyKeys.operationType,
          resourceId: idempotencyKeys.resourceId,
          responseCode: idempotencyKeys.responseCode,
          responseBody: idempotencyKeys.responseBody,
        })
        .from(idempotencyKeys)
        .where(eq(idempotencyKeys.key, params.clientMutationId))
        .limit(1)

      if (existingKey) {
        if (existingKey.userId !== params.userId) {
          throw new MediaForbiddenError('La llave de idempotencia no pertenece a este usuario')
        }
        if (existingKey.operationType !== 'CREATE_MURAL_PHOTO') {
          throw new MediaConflictError(
            'La llave de idempotencia ya fue utilizada en otra operación'
          )
        }
        const storedBody = existingKey.responseBody as CreateMuralPhotoResponse | null
        const storedResourceId =
          existingKey.resourceId ??
          (storedBody?.photo ? `${storedBody.photo.couple_id}:${storedBody.photo.media_key}` : null)
        if (storedResourceId !== expectedResourceId) {
          throw new MediaConflictError(
            'La llave de idempotencia ya fue utilizada para otro recurso'
          )
        }
        return {
          isReplay: true,
          statusCode: existingKey.responseCode === 200 ? 200 : 201,
          responseBody: storedBody as CreateMuralPhotoResponse,
        }
      }

      // 3. Límite diario por pareja según logical_date (D3: 20 fotos espontáneas/día)
      const [dailyCountRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(muralPhotos)
        .where(
          and(
            eq(muralPhotos.coupleId, params.coupleId),
            eq(muralPhotos.logicalDate, params.logicalDate)
          )
        )

      const dailyCount = Number(dailyCountRow?.count ?? 0)
      if (dailyCount >= params.maxDailyPhotos) {
        throw new MediaRateLimitError(
          `Alcanzaron el límite de ${params.maxDailyPhotos} fotos espontáneas por hoy. Podrán sumar más mañana.`
        )
      }

      const [inserted] = await tx
        .insert(muralPhotos)
        .values({
          coupleId: params.coupleId,
          userId: params.userId,
          mediaKey: params.mediaKey,
          caption: params.caption,
          logicalDate: params.logicalDate,
          monthKey: params.monthKey,
          createdAt: params.now,
        })
        .returning()

      const responseBody: CreateMuralPhotoResponse = {
        status: 'success',
        photo: {
          id: inserted!.id,
          couple_id: inserted!.coupleId,
          user_id: inserted!.userId,
          media_key: inserted!.mediaKey,
          caption: inserted!.caption ?? null,
          logical_date: inserted!.logicalDate,
          month_key: inserted!.monthKey,
          created_at: inserted!.createdAt.toISOString(),
        },
      }

      await tx.insert(idempotencyKeys).values({
        key: params.clientMutationId,
        userId: params.userId,
        operationType: 'CREATE_MURAL_PHOTO',
        resourceId: expectedResourceId,
        responseCode: 201,
        responseBody,
      })

      return {
        isReplay: false,
        statusCode: 201,
        responseBody,
      }
    })
  }
}
