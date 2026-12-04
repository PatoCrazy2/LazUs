import type {
  CurrentCoupleResponse,
  TapIntent,
  TodayActivityResponse,
} from '../../../../shared'
import { db, type LocalActivity } from '../../../db'
import {
  affectionStore,
  type EnqueueAffectionResult,
  triggerAffectionHaptics,
} from '../../affection'

export const DEFAULT_TAP_TIMEZONE = 'America/Mexico_City'
export const DEFAULT_NETWORK_FALLBACK_TIMEOUT_MS = 2500

export type TapResolutionResult =
  | {
      type: 'redirect_link'
      identifier: string
      elapsedMs: number
    }
  | {
      type: 'navigate_home'
      tapIntent: TapIntent
      caseNumber: 1 | 2 | 3
      deduplicated?: boolean
      clientMutationId?: string | null
      elapsedMs: number
    }

export interface TapResolverOptions {
  referenceDate?: Date
  nowMs?: number
  timeZone?: string
  vibrate?: (pattern: number[]) => boolean | void
  enqueueAffection?: (nowMs: number) => Promise<EnqueueAffectionResult>
  fetchCurrentCouple?: (signal?: AbortSignal) => Promise<CurrentCoupleResponse | null>
  fetchTodayActivity?: (signal?: AbortSignal) => Promise<TodayActivityResponse | null>
  networkFallbackTimeoutMs?: number
}

function isDeviceOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

function canUseDefaultBrowserFetch(): boolean {
  return typeof window !== 'undefined' && typeof fetch === 'function'
}

async function fetchJsonWithTimeout<T>(
  endpoint: string,
  timeoutMs: number
): Promise<T | null> {
  if (!canUseDefaultBrowserFetch()) return null
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timeoutHandle =
    controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : undefined

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      credentials: 'include',
      signal: controller?.signal,
    })
    if (!response.ok) return null
    const contentType = response.headers.get('content-type')
    if (!contentType || !contentType.includes('application/json')) return null
    return (await response.json()) as T
  } catch {
    return null
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle)
  }
}

async function runWithTimeout<T>(
  fn: (signal?: AbortSignal) => Promise<T | null>,
  timeoutMs: number
): Promise<T | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined

  try {
    const timeoutPromise = new Promise<null>((resolve) => {
      timeoutHandle = setTimeout(() => {
        controller?.abort()
        resolve(null)
      }, timeoutMs)
    })
    return await Promise.race([
      fn(controller?.signal).catch(() => null),
      timeoutPromise,
    ])
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle)
  }
}

function mapRemoteActivityToLocal(remote: TodayActivityResponse): LocalActivity {
  const isRevealed = remote.status === 'revealed'
  return {
    id: remote.id,
    logicalDate: remote.logical_date,
    prompt: remote.prompt,
    category: remote.category,
    tone: remote.tone,
    occasion: remote.occasion,
    responseType: remote.response_type,
    promptConfig: remote.prompt_config,
    status: remote.status,
    mySubmissionCompleted: Boolean(remote.my_submission),
    partnerSubmissionCompleted: Boolean(
      remote.partner_completed || (isRevealed && remote.partner_submission)
    ),
    myContent: remote.my_submission?.content ?? undefined,
    myMediaKey: remote.my_submission?.media_key ?? null,
    myPayload: remote.my_submission?.payload ?? null,
    partnerContent: isRevealed ? (remote.partner_submission?.content ?? undefined) : undefined,
    partnerMediaKey: isRevealed ? (remote.partner_submission?.media_key ?? null) : undefined,
    partnerPayload: isRevealed ? (remote.partner_submission?.payload ?? null) : undefined,
    revealedAt: remote.revealed_at ?? undefined,
    syncStatus: 'synced',
  }
}

export function computeTapLogicalDate(
  referenceDate: Date = new Date(),
  timeZone: string = DEFAULT_TAP_TIMEZONE
): string {
  let safeTz = timeZone || DEFAULT_TAP_TIMEZONE
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: safeTz })
  } catch {
    safeTz = DEFAULT_TAP_TIMEZONE
  }

  return new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(referenceDate)
}

/**
 * Resuelve instantáneamente (<50 ms) la acción de una lectura HTTPS /tap/:tagId
 * consultando únicamente Dexie local (cero bloqueo por red, cero Web NFC API).
 */
export async function resolveTapAction(
  tagId: string,
  options: TapResolverOptions = {}
): Promise<TapResolutionResult> {
  const startPerf = performance.now()
  const cleanTagId = tagId.trim()
  const referenceDate = options.referenceDate ?? new Date()
  const nowMs = options.nowMs ?? referenceDate.getTime()

  // Lectura paralela ultrarrápida sobre índices locales de Dexie
  const [couple, profile, latestActivity] = await Promise.all([
    db.couple.toCollection().first(),
    db.profile.toCollection().first(),
    db.activities.orderBy('logicalDate').reverse().first(),
  ])

  let hasActiveCouple = couple ? couple.status === 'active' : Boolean(profile?.coupleId)
  const timeoutMs = options.networkFallbackTimeoutMs ?? DEFAULT_NETWORK_FALLBACK_TIMEOUT_MS
  const online = isDeviceOnline()

  // Fallback de hidratación para Dexie frío (ej. iOS Safari aislado de la PWA instalada)
  if (!hasActiveCouple && online && (options.fetchCurrentCouple || canUseDefaultBrowserFetch())) {
    const remoteCouple = options.fetchCurrentCouple
      ? await runWithTimeout(options.fetchCurrentCouple, timeoutMs)
      : await fetchJsonWithTimeout<CurrentCoupleResponse>('/api/couple/current', timeoutMs)

    if (remoteCouple?.couple?.status === 'active') {
      hasActiveCouple = true
      await db.couple
        .put({
          id: remoteCouple.couple.id,
          status: remoteCouple.couple.status,
          partnerId: remoteCouple.partner?.id,
          partnerName: remoteCouple.partner?.display_name,
          anniversaryDate: remoteCouple.couple.anniversary_date ?? undefined,
        })
        .catch(() => undefined)
    }
  }

  // Opción A: Si el usuario aún no tiene pareja vinculada activa, delegar al flujo /link/:identifier
  if (!hasActiveCouple) {
    return {
      type: 'redirect_link',
      identifier: cleanTagId,
      elapsedMs: performance.now() - startPerf,
    }
  }

  const todayLogicalDate = computeTapLogicalDate(referenceDate, options.timeZone)
  let todayActivity =
    latestActivity && latestActivity.logicalDate === todayLogicalDate ? latestActivity : undefined

  // Fallback de hidratación si Dexie está frío o desactualizado respecto a la PWA instalada
  if (
    (!todayActivity || !todayActivity.mySubmissionCompleted) &&
    online &&
    (options.fetchTodayActivity || canUseDefaultBrowserFetch())
  ) {
    const remoteActivity = options.fetchTodayActivity
      ? await runWithTimeout(options.fetchTodayActivity, timeoutMs)
      : await fetchJsonWithTimeout<TodayActivityResponse>('/api/activities/today', timeoutMs)

    if (remoteActivity) {
      const hydrated = mapRemoteActivityToLocal(remoteActivity)
      todayActivity = hydrated
      await db.activities.put(hydrated).catch(() => undefined)
    }
  }

  // Caso 1: No existe actividad local hoy o el usuario aún no ha respondido -> ir a responder
  if (!todayActivity || !todayActivity.mySubmissionCompleted) {
    return {
      type: 'navigate_home',
      tapIntent: 'answer',
      caseNumber: 1,
      elapsedMs: performance.now() - startPerf,
    }
  }

  // Caso 3: Ambos respondieron (o el estado ya figura como 'revealed') -> abrir resultados revelados
  if (
    todayActivity.status === 'revealed' ||
    (todayActivity.mySubmissionCompleted && todayActivity.partnerSubmissionCompleted)
  ) {
    return {
      type: 'navigate_home',
      tapIntent: 'reveal',
      caseNumber: 3,
      elapsedMs: performance.now() - startPerf,
    }
  }

  // Caso 2: El usuario ya respondió y su pareja aún no -> vibración + toque de afecto en segundo plano
  triggerAffectionHaptics(options.vibrate)

  const enqueue =
    options.enqueueAffection ??
    ((timestampMs: number) => affectionStore.sendOrQueueAffection('heart_tap', timestampMs))

  const affectionResult = await enqueue(nowMs)

  return {
    type: 'navigate_home',
    tapIntent: 'affection_sent',
    caseNumber: 2,
    deduplicated: affectionResult.deduplicated,
    clientMutationId: affectionResult.clientMutationId,
    elapsedMs: performance.now() - startPerf,
  }
}
