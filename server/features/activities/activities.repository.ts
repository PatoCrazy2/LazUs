import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, notInArray, sql } from 'drizzle-orm'
import type {
  ActivityCalendarResponse,
  ActivityCategory,
  ActivityHistoryItem,
  ActivityOccasion,
  ActivityResponseType,
  ActivityTone,
  PromptConfig,
  SubmissionItem,
  SubmissionPayload,
  SubmitActivityInput,
  SubmitActivityResponse,
  TodayActivityResponse,
} from '../../../shared'
import type { DbClient } from '../../db'
import {
  activityPrompts,
  coupleMembers,
  couples,
  dailyActivities,
  idempotencyKeys,
  submissions,
} from '../../db/schema'
import {
  ActivityForbiddenError,
  ActivityIdempotencyHitError,
  ActivityImmutableConflictError,
  ActivityNotFoundError,
  ActivityValidationError,
} from './activities.errors'
import { evaluateWeeklyPhotoCadence, isPhotoResponseType } from './prompt-cadence'

const ENABLED_HITO3_RESPONSE_TYPES: ActivityResponseType[] = [
  'text_only',
  'choice',
  'scale',
  'prediction',
  'music',
  'photo_only',
  'both',
  'voice',
  'drawing',
]

export interface CoupleActivityContext {
  coupleId: string
  timezone: string
  maxRomanceIntensity: number
  anniversaryDate: Date | null
}

export class ActivitiesRepository {
  constructor(private readonly db: DbClient) {}

  async findActiveCoupleContextByUserId(userId: string): Promise<CoupleActivityContext | null> {
    const rows = await this.db
      .select({
        coupleId: couples.id,
        status: couples.status,
        timezone: couples.timezone,
        maxRomanceIntensity: couples.maxRomanceIntensity,
        anniversaryDate: couples.anniversaryDate,
      })
      .from(coupleMembers)
      .innerJoin(couples, eq(coupleMembers.coupleId, couples.id))
      .where(and(eq(coupleMembers.userId, userId), eq(couples.status, 'active')))
      .limit(1)

    if (!rows.length) return null

    return {
      coupleId: rows[0].coupleId,
      timezone: rows[0].timezone,
      maxRomanceIntensity: rows[0].maxRomanceIntensity,
      anniversaryDate: rows[0].anniversaryDate,
    }
  }

  async findDailyActivityByDate(coupleId: string, logicalDate: string) {
    const rows = await this.db
      .select()
      .from(dailyActivities)
      .where(and(eq(dailyActivities.coupleId, coupleId), eq(dailyActivities.logicalDate, logicalDate)))
      .limit(1)

    return rows[0] || null
  }

  async selectNextPromptForCouple(
    coupleId: string,
    logicalDate: string,
    mmDd: string,
    isAnniversary: boolean,
    maxRomanceIntensity: number
  ) {
    // 1. Prioridad Fecha Especial: Aniversario primero, luego fecha calendario MM-DD
    const specialCandidates: string[] = []
    if (isAnniversary) specialCandidates.push('anniversary')
    specialCandidates.push(mmDd)

    for (const specialKey of specialCandidates) {
      const specialRows = await this.db
        .select()
        .from(activityPrompts)
        .where(
          and(
            eq(activityPrompts.isActive, true),
            eq(activityPrompts.specialDate, specialKey),
            inArray(activityPrompts.responseType, ENABLED_HITO3_RESPONSE_TYPES),
            lte(activityPrompts.intensity, maxRomanceIntensity)
          )
        )
        .limit(1)

      if (specialRows.length > 0) {
        return specialRows[0]
      }
    }

    // 2. Obtener historial de prompts ya usados por la pareja, última categoría y cadencia semanal de fotos
    const pastActivities = await this.db
      .select({
        promptId: dailyActivities.promptId,
        category: dailyActivities.category,
        logicalDate: dailyActivities.logicalDate,
        responseType: dailyActivities.responseType,
      })
      .from(dailyActivities)
      .where(eq(dailyActivities.coupleId, coupleId))
      .orderBy(desc(dailyActivities.logicalDate))

    const lastCategory = pastActivities[0]?.category ?? null
    const usedPromptIds = pastActivities
      .map((a) => a.promptId)
      .filter((id): id is string => Boolean(id))

    const photoPreference = evaluateWeeklyPhotoCadence(logicalDate, pastActivities)

    const pickWithCategoryPreference = <
      T extends { category: ActivityCategory; responseType: ActivityResponseType },
    >(
      pool: T[]
    ): T | null => {
      if (pool.length === 0) return null
      const diffCat = lastCategory ? pool.filter((p) => p.category !== lastCategory) : pool
      const candidates = diffCat.length > 0 ? diffCat : pool
      return candidates[Math.floor(Math.random() * candidates.length)] ?? null
    }

    const filterByPhotoPreference = <T extends { responseType: ActivityResponseType }>(
      pool: T[]
    ): T[] => {
      if (photoPreference === 'prefer') {
        return pool.filter((p) => isPhotoResponseType(p.responseType))
      }
      if (photoPreference === 'avoid') {
        return pool.filter((p) => !isPhotoResponseType(p.responseType))
      }
      return pool
    }

    const baseConditions = [
      eq(activityPrompts.isActive, true),
      isNull(activityPrompts.specialDate),
      inArray(activityPrompts.responseType, ENABLED_HITO3_RESPONSE_TYPES),
      lte(activityPrompts.intensity, maxRomanceIntensity),
    ]

    const unusedConditions =
      usedPromptIds.length > 0
        ? [...baseConditions, notInArray(activityPrompts.id, usedPromptIds)]
        : baseConditions

    const unusedPrompts = await this.db
      .select()
      .from(activityPrompts)
      .where(and(...unusedConditions))

    if (unusedPrompts.length > 0) {
      const preferredUnused = filterByPhotoPreference(unusedPrompts)
      const chosen = pickWithCategoryPreference(
        preferredUnused.length > 0 ? preferredUnused : unusedPrompts
      )
      if (chosen) return chosen
    }

    // 3. Fallback si se agotó el catálogo (o todos los prompts con foto):
    // reciclar evitando los últimos 14 prompts usados y respetando cadencia/categoría.
    const allEligible = await this.db
      .select()
      .from(activityPrompts)
      .where(and(...baseConditions))

    if (allEligible.length === 0) {
      return null
    }

    const recentIds = new Set(usedPromptIds.slice(0, 14))
    const nonRecent = allEligible.filter((p) => !recentIds.has(p.id))
    const recyclePool = nonRecent.length > 0 ? nonRecent : allEligible

    const preferredRecycled = filterByPhotoPreference(recyclePool)
    return (
      pickWithCategoryPreference(preferredRecycled) ??
      pickWithCategoryPreference(recyclePool) ??
      allEligible[0] ??
      null
    )
  }

  async createOrGetDailyActivity(params: {
    coupleId: string
    logicalDate: string
    promptId: string | null
    prompt: string
    category: ActivityCategory
    tone: ActivityTone
    occasion: ActivityOccasion
    responseType: ActivityResponseType
    promptConfig: PromptConfig
  }) {
    const inserted = await this.db
      .insert(dailyActivities)
      .values({
        coupleId: params.coupleId,
        logicalDate: params.logicalDate,
        promptId: params.promptId,
        prompt: params.prompt,
        category: params.category,
        tone: params.tone,
        occasion: params.occasion,
        responseType: params.responseType,
        promptConfig: params.promptConfig ?? null,
        status: 'pending',
      })
      .onConflictDoNothing({
        target: [dailyActivities.coupleId, dailyActivities.logicalDate],
      })
      .returning()

    if (inserted[0]) {
      return inserted[0]
    }

    const existing = await this.findDailyActivityByDate(params.coupleId, params.logicalDate)
    if (!existing) {
      throw new Error('No se pudo inicializar la actividad diaria')
    }
    return existing
  }

  /**
   * INVARIANTE ZERO-LEAK:
   * Si status !== 'revealed', la consulta SQL hacia el partner NUNCA selecciona
   * las columnas content, media_key ni payload; únicamente comprueba la existencia del id.
   */
  async getSafeActivityViewForUser(
    activityId: string,
    coupleId: string,
    userId: string
  ): Promise<TodayActivityResponse> {
    const actRows = await this.db
      .select()
      .from(dailyActivities)
      .where(eq(dailyActivities.id, activityId))
      .limit(1)

    const activity = actRows[0]
    if (!activity) {
      throw new ActivityNotFoundError()
    }
    if (activity.coupleId !== coupleId) {
      throw new ActivityForbiddenError()
    }

    // 1. Propia respuesta del usuario actual (siempre permitida)
    const myRows = await this.db
      .select({
        content: submissions.content,
        mediaKey: submissions.mediaKey,
        payload: submissions.payload,
        completedAt: submissions.completedAt,
      })
      .from(submissions)
      .where(and(eq(submissions.activityId, activityId), eq(submissions.userId, userId)))
      .limit(1)

    const mySubmission: SubmissionItem | null = myRows[0]
      ? {
          content: myRows[0].content,
          media_key: myRows[0].mediaKey,
          payload: (myRows[0].payload as SubmissionPayload | null) ?? null,
          completed_at: myRows[0].completedAt.toISOString(),
        }
      : null

    // 2. Estado/respuesta de la pareja con aislamiento SQL estricto
    if (activity.status !== 'revealed') {
      const partnerStatusRows = await this.db
        .select({ id: submissions.id })
        .from(submissions)
        .where(and(eq(submissions.activityId, activityId), ne(submissions.userId, userId)))
        .limit(1)

      return {
        id: activity.id,
        logical_date: activity.logicalDate,
        prompt: activity.prompt,
        category: activity.category,
        tone: activity.tone,
        occasion: activity.occasion,
        response_type: activity.responseType,
        prompt_config: (activity.promptConfig as PromptConfig) ?? null,
        status: 'pending',
        revealed_at: null,
        my_submission: mySubmission,
        partner_completed: partnerStatusRows.length > 0,
      }
    }

    // Solo cuando status === 'revealed' leemos el contenido de la pareja en SQL
    const partnerFullRows = await this.db
      .select({
        content: submissions.content,
        mediaKey: submissions.mediaKey,
        payload: submissions.payload,
        completedAt: submissions.completedAt,
      })
      .from(submissions)
      .where(and(eq(submissions.activityId, activityId), ne(submissions.userId, userId)))
      .limit(1)

    const partnerSubmission: SubmissionItem | null = partnerFullRows[0]
      ? {
          content: partnerFullRows[0].content,
          media_key: partnerFullRows[0].mediaKey,
          payload: (partnerFullRows[0].payload as SubmissionPayload | null) ?? null,
          completed_at: partnerFullRows[0].completedAt.toISOString(),
        }
      : null

    return {
      id: activity.id,
      logical_date: activity.logicalDate,
      prompt: activity.prompt,
      category: activity.category,
      tone: activity.tone,
      occasion: activity.occasion,
      response_type: activity.responseType,
      prompt_config: (activity.promptConfig as PromptConfig) ?? null,
      status: 'revealed',
      revealed_at: activity.revealedAt?.toISOString() ?? null,
      my_submission: mySubmission,
      partner_completed: Boolean(partnerSubmission),
      partner_submission: partnerSubmission,
    }
  }

  async executeAtomicSubmission(params: {
    userId: string
    coupleId: string
    todayLogicalDate: string
    activityId: string
    input: SubmitActivityInput
    validateActivityInput: (activity: typeof dailyActivities.$inferSelect) => void
  }): Promise<SubmitActivityResponse> {
    const { userId, coupleId, todayLogicalDate, activityId, input, validateActivityInput } = params

    return await this.db.transaction(async (tx) => {
      // 1. Bloqueo pesimista FOR UPDATE sobre daily_activities para sincronizar el blind reveal
      //    y serializar reintentos concurrentes con el mismo client_mutation_id
      const lockedResult = await tx.execute(
        sql`SELECT id FROM ${dailyActivities} WHERE id = ${activityId} FOR UPDATE`
      )
      if (!lockedResult.rows.length) {
        throw new ActivityNotFoundError()
      }

      const actRows = await tx
        .select()
        .from(dailyActivities)
        .where(eq(dailyActivities.id, activityId))
        .limit(1)

      const activity = actRows[0]
      if (!activity) {
        throw new ActivityNotFoundError()
      }

      // 2. Autorización de pareja antes de evaluar idempotencia
      if (activity.coupleId !== coupleId) {
        throw new ActivityForbiddenError()
      }

      // 3. Idempotency Check DESPUÉS del FOR UPDATE, validando userId, operationType y recurso destino
      const existingKey = await tx
        .select({
          userId: idempotencyKeys.userId,
          operationType: idempotencyKeys.operationType,
          resourceId: idempotencyKeys.resourceId,
          responseCode: idempotencyKeys.responseCode,
          responseBody: idempotencyKeys.responseBody,
        })
        .from(idempotencyKeys)
        .where(eq(idempotencyKeys.key, input.client_mutation_id))
        .limit(1)

      if (existingKey.length > 0) {
        const record = existingKey[0]
        if (record.userId !== userId) {
          throw new ActivityForbiddenError('La llave de idempotencia no pertenece a este usuario')
        }
        if (record.operationType !== 'SUBMIT_ACTIVITY') {
          throw new ActivityImmutableConflictError(
            'La llave de idempotencia ya fue utilizada en otra operación'
          )
        }
        const storedBody = record.responseBody as { activity_id?: string } | null
        const storedResourceId = record.resourceId ?? storedBody?.activity_id ?? null
        if (storedResourceId !== activityId) {
          throw new ActivityImmutableConflictError(
            'La llave de idempotencia ya fue utilizada para otra actividad'
          )
        }
        throw new ActivityIdempotencyHitError(record.responseBody, record.responseCode)
      }

      // 4. Vigencia diaria estricta
      if (activity.logicalDate !== todayLogicalDate) {
        throw new ActivityValidationError(
          'Esta actividad pertenece a otro día y ya se encuentra cerrada'
        )
      }

      // 5. Validar formato de respuesta contra el tipo de la actividad
      validateActivityInput(activity)

      // 6. Inmutabilidad: verificar si el usuario ya respondió
      const existingSub = await tx
        .select({ id: submissions.id })
        .from(submissions)
        .where(and(eq(submissions.activityId, activityId), eq(submissions.userId, userId)))
        .limit(1)

      if (existingSub.length > 0) {
        throw new ActivityImmutableConflictError()
      }

      // 6. Insertar respuesta sellada (sanitizando campos permitidos según el tipo de actividad)
      const allowsMediaKey =
        activity.responseType === 'photo_only' ||
        activity.responseType === 'both' ||
        activity.responseType === 'voice'
      const allowsPayload =
        activity.responseType === 'choice' ||
        activity.responseType === 'scale' ||
        activity.responseType === 'prediction' ||
        activity.responseType === 'music' ||
        activity.responseType === 'voice' ||
        activity.responseType === 'drawing'

      try {
        await tx.insert(submissions).values({
          activityId,
          userId,
          content: input.content?.trim() || null,
          mediaKey: allowsMediaKey ? input.media_key || null : null,
          payload: allowsPayload ? input.payload ?? null : null,
        })
      } catch (err: any) {
        if (err?.code === '23505' || err?.cause?.code === '23505') {
          throw new ActivityImmutableConflictError()
        }
        throw err
      }

      // 7. Evaluar si ambos miembros ya respondieron para desbloquear el Blind Reveal
      const allSubs = await tx
        .select({ id: submissions.id })
        .from(submissions)
        .where(eq(submissions.activityId, activityId))

      const bothCompleted = allSubs.length >= 2
      const finalStatus: 'pending' | 'revealed' = bothCompleted ? 'revealed' : 'pending'

      if (bothCompleted && activity.status !== 'revealed') {
        await tx
          .update(dailyActivities)
          .set({
            status: 'revealed',
            revealedAt: new Date(),
          })
          .where(eq(dailyActivities.id, activityId))
      }

      const responseBody: SubmitActivityResponse = {
        status: 'success',
        client_mutation_id: input.client_mutation_id,
        activity_id: activityId,
        activity_status: finalStatus,
        state: bothCompleted ? 'revealed' : 'partner_pending',
        message: bothCompleted
          ? '¡Ambos respondieron! Sus respuestas han sido reveladas.'
          : 'Respuesta guardada ❤️. Esperando a tu pareja para revelar.',
      }

      // 8. Registrar llave de idempotencia
      await tx.insert(idempotencyKeys).values({
        key: input.client_mutation_id,
        userId,
        operationType: 'SUBMIT_ACTIVITY',
        resourceId: activityId,
        responseCode: 200,
        responseBody,
      })

      return responseBody
    })
  }

  async findRevealedHistory(
    coupleId: string,
    userId: string,
    limit = 30
  ): Promise<ActivityHistoryItem[]> {
    const revealedActivities = await this.db
      .select()
      .from(dailyActivities)
      .where(and(eq(dailyActivities.coupleId, coupleId), eq(dailyActivities.status, 'revealed')))
      .orderBy(desc(dailyActivities.logicalDate), desc(dailyActivities.revealedAt))
      .limit(limit)

    if (!revealedActivities.length) return []

    const activityIds = revealedActivities.map((a) => a.id)
    const subs = await this.db
      .select()
      .from(submissions)
      .where(inArray(submissions.activityId, activityIds))

    const subsByActivity = new Map<string, (typeof subs)[number][]>()
    for (const s of subs) {
      const list = subsByActivity.get(s.activityId) ?? []
      list.push(s)
      subsByActivity.set(s.activityId, list)
    }

    return revealedActivities.map((act) => {
      const actSubs = subsByActivity.get(act.id) ?? []
      const mine = actSubs.find((s) => s.userId === userId)
      const partner = actSubs.find((s) => s.userId !== userId)

      return {
        id: act.id,
        logical_date: act.logicalDate,
        prompt: act.prompt,
        category: act.category,
        tone: act.tone,
        occasion: act.occasion,
        response_type: act.responseType,
        revealed_at: act.revealedAt?.toISOString() ?? null,
        my_submission: mine
          ? {
              content: mine.content,
              media_key: mine.mediaKey,
              payload: (mine.payload as SubmissionPayload | null) ?? null,
              completed_at: mine.completedAt.toISOString(),
            }
          : null,
        partner_submission: partner
          ? {
              content: partner.content,
              media_key: partner.mediaKey,
              payload: (partner.payload as SubmissionPayload | null) ?? null,
              completed_at: partner.completedAt.toISOString(),
            }
          : null,
      }
    })
  }

  async findRevealedCalendarMonth(
    coupleId: string,
    month: string
  ): Promise<ActivityCalendarResponse> {
    const monthStart = `${month}-01`
    const monthEnd = `${month}-31`

    const [daysRows, boundsRows] = await Promise.all([
      this.db
        .select({
          id: dailyActivities.id,
          logicalDate: dailyActivities.logicalDate,
          category: dailyActivities.category,
          occasion: dailyActivities.occasion,
        })
        .from(dailyActivities)
        .where(
          and(
            eq(dailyActivities.coupleId, coupleId),
            eq(dailyActivities.status, 'revealed'),
            gte(dailyActivities.logicalDate, monthStart),
            lte(dailyActivities.logicalDate, monthEnd)
          )
        )
        .orderBy(asc(dailyActivities.logicalDate)),
      this.db
        .select({
          firstRevealedDate: sql<string | null>`min(${dailyActivities.logicalDate})`,
          latestRevealedDate: sql<string | null>`max(${dailyActivities.logicalDate})`,
        })
        .from(dailyActivities)
        .where(and(eq(dailyActivities.coupleId, coupleId), eq(dailyActivities.status, 'revealed'))),
    ])

    const bounds = boundsRows[0]

    return {
      month,
      days: daysRows.map((row) => ({
        id: row.id,
        logical_date: row.logicalDate,
        category: row.category,
        occasion: row.occasion,
      })),
      first_revealed_date: bounds?.firstRevealedDate ?? null,
      latest_revealed_date: bounds?.latestRevealedDate ?? null,
    }
  }
}
