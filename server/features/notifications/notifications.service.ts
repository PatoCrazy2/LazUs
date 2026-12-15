import type {
  PushStatusResponse,
  PushSubscriptionInput,
  PushSubscriptionMutationResponse,
  SafePushPayload,
  TestPushInput,
  TestPushResponse,
  VapidPublicKeyResponse,
} from '../../../shared'
import type { DbClient } from '../../db'
import { consumeRateLimit } from '../../lib/rate-limit'
import { NotificationsRepository, type StoredPushSubscription } from './notifications.repository'
import {
  buildWebPushRequest,
  type VapidConfig,
  type WebPushUrgency,
} from './webpush.crypto'

export class NotificationNotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NotificationNotFoundError'
  }
}

export interface VapidEnvBindings {
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
}

export interface PushDispatchSummary {
  sent: number
  pruned: number
  failed: number
  skipped: boolean
}

export interface DailyActivityReadySummary {
  couplesEvaluated: number
  couplesMatched: number
  couplesNotified: number
  couplesSkippedDuplicate: number
  sent: number
  pruned: number
  failed: number
  skipped: boolean
}

const DEFAULT_COUPLE_TIMEZONE = 'America/Mexico_City'
export const DAILY_ACTIVITY_NOTIFY_LOCAL_HOUR = 9

export function getLocalHourAndLogicalDate(
  timezone: string,
  referenceDate: Date = new Date()
): { logicalDate: string; localHour: number } {
  let tz = timezone || DEFAULT_COUPLE_TIMEZONE
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: tz })
  } catch {
    tz = DEFAULT_COUPLE_TIMEZONE
  }

  const logicalDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(referenceDate)

  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(referenceDate)

  const parsedHour = Number.parseInt(hourStr, 10)
  const localHour = Number.isNaN(parsedHour) ? 0 : parsedHour % 24

  return { logicalDate, localHour }
}

export interface ActivityPushNotifier {
  notifyPartnerActivityUpdate(
    coupleId: string,
    senderUserId: string,
    activityStatus: 'pending' | 'revealed'
  ): Promise<PushDispatchSummary>
}

export interface MuralPushNotifier {
  notifyPartnerMuralPhotoAdded(
    coupleId: string,
    senderUserId: string,
    monthKey: string
  ): Promise<PushDispatchSummary>
}

export interface CouplePushNotifier {
  notifyPartnerAnniversaryUpdated(
    coupleId: string,
    senderUserId: string
  ): Promise<PushDispatchSummary>
}

export function resolveVapidConfig(env?: VapidEnvBindings): VapidConfig | null {
  const publicKey = (env?.VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY || '').trim()
  const privateKey = (env?.VAPID_PRIVATE_KEY || process.env.VAPID_PRIVATE_KEY || '').trim()
  const subject = (env?.VAPID_SUBJECT || process.env.VAPID_SUBJECT || '').trim()

  if (!publicKey || !privateKey || !subject) {
    return null
  }

  return { publicKey, privateKey, subject }
}

function getDisplayFirstName(displayName: string): string {
  const trimmed = displayName.trim()
  if (!trimmed) return 'Tu pareja'
  const first = trimmed.split(/\s+/)[0] || trimmed
  return first.slice(0, 40)
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class NotificationValidationError extends Error {
  constructor(message = 'Clave criptográfica Web Push inválida') {
    super(message)
    this.name = 'NotificationValidationError'
  }
}

function decodeBase64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.trim().replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=')
  const binary = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

async function assertValidP256PublicKeyOnCurve(p256dh: string): Promise<void> {
  const bytes = decodeBase64ToBytes(p256dh)
  if (bytes.length !== 65 || bytes[0] !== 0x04) {
    throw new NotificationValidationError()
  }
  try {
    await crypto.subtle.importKey(
      'raw',
      bytes,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    )
  } catch {
    throw new NotificationValidationError()
  }
}

export class NotificationsService
  implements ActivityPushNotifier, MuralPushNotifier, CouplePushNotifier
{
  private readonly repo: NotificationsRepository

  constructor(
    private readonly db: DbClient,
    private readonly vapidConfig: VapidConfig | null,
    private readonly fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init),
    private readonly sleepImpl: (ms: number) => Promise<void> = defaultSleep
  ) {
    this.repo = new NotificationsRepository(db)
  }

  getPublicKeyConfig(): VapidPublicKeyResponse {
    if (!this.vapidConfig) {
      return { enabled: false, public_key: null }
    }
    return {
      enabled: true,
      public_key: this.vapidConfig.publicKey,
    }
  }

  async getStatus(userId: string, endpoint?: string): Promise<PushStatusResponse> {
    const status = await this.repo.getUserSubscriptionStatus(userId, endpoint)
    return {
      enabled: Boolean(this.vapidConfig),
      subscribed: status.subscriptionsCount > 0,
      subscriptions_count: status.subscriptionsCount,
      current_device_subscribed: status.currentDeviceSubscribed,
    }
  }

  async subscribe(
    userId: string,
    input: PushSubscriptionInput
  ): Promise<PushSubscriptionMutationResponse> {
    await assertValidP256PublicKeyOnCurve(input.keys.p256dh)

    const subscriptionsCount = await this.repo.upsertSubscription({
      userId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent: input.user_agent,
    })

    return {
      status: 'success',
      subscribed: subscriptionsCount > 0,
      subscriptions_count: subscriptionsCount,
    }
  }

  async unsubscribe(
    userId: string,
    endpoint: string
  ): Promise<PushSubscriptionMutationResponse> {
    const { subscriptionsCount } = await this.repo.deleteSubscriptionByEndpoint(userId, endpoint)

    return {
      status: 'success',
      subscribed: subscriptionsCount > 0,
      subscriptions_count: subscriptionsCount,
    }
  }

  /**
   * Prepara un envío Push de prueba estrictamente hacia el endpoint del propio usuario.
   * Permite programar un retardo ligero (ej. 3 s en waitUntil) para bloquear la pantalla del móvil.
   */
  async prepareTestPush(
    userId: string,
    input: TestPushInput
  ): Promise<{ response: TestPushResponse; task: Promise<PushDispatchSummary> | null }> {
    if (!this.vapidConfig) {
      return {
        response: { status: 'disabled', delay_seconds: 0 },
        task: null,
      }
    }

    const subscription = await this.repo.findUserSubscriptionByEndpoint(userId, input.endpoint)
    if (!subscription) {
      throw new NotificationNotFoundError(
        'Este dispositivo no tiene una suscripción activa para recibir avisos'
      )
    }

    const payload: SafePushPayload = {
      title: 'LazUs',
      body: '🔔 ¡Avisos activos en este dispositivo! Todo listo en LazUs.',
      tag: 'lazus-test',
      renotify: true,
      url: '/us?open=notifications',
    }

    // Construimos la petición cifrada de inmediato antes de cualquier retardo
    const preparedRequest = await buildWebPushRequest({
      subscription,
      payload,
      vapid: this.vapidConfig,
      ttlSeconds: 300,
      urgency: 'high',
    })

    const delaySeconds = input.delay_seconds

    const runDelivery = async (): Promise<PushDispatchSummary> => {
      if (delaySeconds > 0) {
        await this.sleepImpl(delaySeconds * 1000)
      }
      return this.deliverPreparedRequests([{ subscription, request: preparedRequest }], {
        eventType: 'test_push',
      })
    }

    return {
      response: {
        status: delaySeconds > 0 ? 'scheduled' : 'sent',
        delay_seconds: delaySeconds,
      },
      task: runDelivery(),
    }
  }

  async notifyPartnerAffection(
    coupleId: string,
    senderUserId: string
  ): Promise<PushDispatchSummary> {
    if (!this.vapidConfig) {
      return { sent: 0, pruned: 0, failed: 0, skipped: true }
    }

    const target = await this.repo.findPartnerSubscriptionsForCouple(coupleId, senderUserId)
    if (target.subscriptions.length === 0) {
      return { sent: 0, pruned: 0, failed: 0, skipped: false }
    }

    const senderFirstName = getDisplayFirstName(target.senderName)
    const payload: SafePushPayload = {
      title: 'LazUs',
      body: `❤️ ${senderFirstName} te envió un toque`,
      tag: 'lazus-affection',
      renotify: true,
      url: '/?from=affection',
    }

    return this.dispatchToSubscriptions(target.subscriptions, payload, {
      coupleId,
      eventType: 'affection_received',
      urgency: 'high',
      ttlSeconds: 3600,
    })
  }

  async notifyPartnerActivityUpdate(
    coupleId: string,
    senderUserId: string,
    activityStatus: 'pending' | 'revealed'
  ): Promise<PushDispatchSummary> {
    if (!this.vapidConfig) {
      return { sent: 0, pruned: 0, failed: 0, skipped: true }
    }

    const target = await this.repo.findPartnerSubscriptionsForCouple(coupleId, senderUserId)
    if (target.subscriptions.length === 0) {
      return { sent: 0, pruned: 0, failed: 0, skipped: false }
    }

    const senderFirstName = getDisplayFirstName(target.senderName)
    const payload: SafePushPayload =
      activityStatus === 'revealed'
        ? {
            title: 'LazUs',
            body: '🎉 ¡Ambos respondieron hoy! Toca para revelar',
            tag: 'lazus-daily-activity',
            renotify: true,
            url: '/?focus=reveal',
          }
        : {
            title: 'LazUs',
            body: `✨ ${senderFirstName} ya respondió al reto de hoy. ¡Descubre qué dijo!`,
            tag: 'lazus-daily-activity',
            renotify: true,
            url: '/?focus=activity',
          }

    return this.dispatchToSubscriptions(target.subscriptions, payload, {
      coupleId,
      eventType:
        activityStatus === 'revealed'
          ? 'activity_ready_to_reveal'
          : 'partner_submission_completed',
      urgency: 'normal',
      ttlSeconds: 43200,
    })
  }

  async notifyPartnerMuralPhotoAdded(
    coupleId: string,
    senderUserId: string,
    monthKey: string
  ): Promise<PushDispatchSummary> {
    if (!this.vapidConfig) {
      return { sent: 0, pruned: 0, failed: 0, skipped: true }
    }

    const target = await this.repo.findPartnerSubscriptionsForCouple(coupleId, senderUserId)
    if (target.subscriptions.length === 0) {
      return { sent: 0, pruned: 0, failed: 0, skipped: false }
    }

    const senderFirstName = getDisplayFirstName(target.senderName)
    // Garantía Zero-Leak: nunca incluir media_key ni caption en la notificación Push
    const payload: SafePushPayload = {
      title: 'LazUs',
      body: `📸 ${senderFirstName} sumó un momento al mural del mes`,
      tag: 'lazus-mural',
      renotify: true,
      url: `/moments?tab=lazus&month=${monthKey}`,
    }

    return this.dispatchToSubscriptions(target.subscriptions, payload, {
      coupleId,
      eventType: 'mural_photo_added',
      urgency: 'normal',
      ttlSeconds: 43200,
    })
  }

  async notifyPartnerAnniversaryUpdated(
    coupleId: string,
    senderUserId: string
  ): Promise<PushDispatchSummary> {
    if (!this.vapidConfig) {
      return { sent: 0, pruned: 0, failed: 0, skipped: true }
    }

    const target = await this.repo.findPartnerSubscriptionsForCouple(coupleId, senderUserId)
    if (target.subscriptions.length === 0) {
      return { sent: 0, pruned: 0, failed: 0, skipped: false }
    }

    const senderFirstName = getDisplayFirstName(target.senderName)
    const payload: SafePushPayload = {
      title: 'LazUs',
      body: `💕 ${senderFirstName} actualizó su fecha de aniversario`,
      tag: 'lazus-anniversary',
      renotify: true,
      url: '/us?focus=anniversary',
    }

    return this.dispatchToSubscriptions(target.subscriptions, payload, {
      coupleId,
      eventType: 'anniversary_updated',
      urgency: 'normal',
      ttlSeconds: 43200,
    })
  }

  /**
   * Envía el aviso diario "Nuevo reto disponible" a parejas activas cuya hora local
   * coincide con `targetLocalHour` (por defecto 09:00 según `couples.timezone`).
   * - Excluye a miembros que ya respondieron la actividad del `logicalDate` actual.
   * - Garantiza idempotencia diaria vía `consumeRateLimit` (0 migraciones SQL).
   */
  async notifyDailyActivityAvailable(
    now: Date = new Date(),
    targetLocalHour: number = DAILY_ACTIVITY_NOTIFY_LOCAL_HOUR
  ): Promise<DailyActivityReadySummary> {
    if (!this.vapidConfig) {
      return {
        couplesEvaluated: 0,
        couplesMatched: 0,
        couplesNotified: 0,
        couplesSkippedDuplicate: 0,
        sent: 0,
        pruned: 0,
        failed: 0,
        skipped: true,
      }
    }

    const coupleGroups = await this.repo.findActiveCouplesWithPushSubscriptions()
    let couplesMatched = 0
    let couplesNotified = 0
    let couplesSkippedDuplicate = 0
    let sent = 0
    let pruned = 0
    let failed = 0

    const payload: SafePushPayload = {
      title: 'LazUs',
      body: '☀️ ¡Ya está listo el reto de hoy! Toca para verlo',
      tag: 'lazus-daily-activity',
      renotify: true,
      url: '/?focus=activity',
    }

    for (const group of coupleGroups) {
      try {
        const { logicalDate, localHour } = getLocalHourAndLogicalDate(group.timezone, now)
        if (localHour !== targetLocalHour) {
          continue
        }

        couplesMatched++

        const submittedUserIds = await this.repo.findSubmittedUserIdsForDate(
          group.coupleId,
          logicalDate
        )
        const pendingSubscriptions = group.subscriptions.filter(
          (sub) => !submittedUserIds.has(sub.userId)
        )

        if (pendingSubscriptions.length === 0) {
          continue
        }

        const claim = await consumeRateLimit(this.db, {
          identifier: `push:daily_ready:${group.coupleId}:${logicalDate}`,
          maxAttempts: 1,
          windowSeconds: 24 * 60 * 60,
          lockoutSeconds: 24 * 60 * 60,
          now,
        })

        if (!claim.allowed) {
          couplesSkippedDuplicate++
          continue
        }

        const dispatch = await this.dispatchToSubscriptions(pendingSubscriptions, payload, {
          coupleId: group.coupleId,
          eventType: 'daily_activity_ready',
          urgency: 'normal',
          ttlSeconds: 43200,
        })

        sent += dispatch.sent
        pruned += dispatch.pruned
        failed += dispatch.failed
        if (dispatch.sent > 0) {
          couplesNotified++
        }
      } catch (error) {
        failed++
        console.error('[NotificationsService] Error en envío diario para pareja', {
          couple_id: group.coupleId,
          error_name: error instanceof Error ? error.name : 'UnknownError',
        })
      }
    }

    return {
      couplesEvaluated: coupleGroups.length,
      couplesMatched,
      couplesNotified,
      couplesSkippedDuplicate,
      sent,
      pruned,
      failed,
      skipped: false,
    }
  }

  private async dispatchToSubscriptions(
    subscriptions: StoredPushSubscription[],
    payload: SafePushPayload,
    meta: {
      coupleId?: string
      eventType: string
      urgency: WebPushUrgency
      ttlSeconds: number
    }
  ): Promise<PushDispatchSummary> {
    if (!this.vapidConfig || subscriptions.length === 0) {
      return { sent: 0, pruned: 0, failed: 0, skipped: !this.vapidConfig }
    }

    const settled = await Promise.allSettled(
      subscriptions.map(async (subscription) => ({
        subscription,
        request: await buildWebPushRequest({
          subscription,
          payload,
          vapid: this.vapidConfig!,
          ttlSeconds: meta.ttlSeconds,
          urgency: meta.urgency,
        }),
      }))
    )

    const prepared: Array<{
      subscription: StoredPushSubscription
      request: Awaited<ReturnType<typeof buildWebPushRequest>>
    }> = []
    const invalidEndpoints: string[] = []

    for (let i = 0; i < settled.length; i++) {
      const outcome = settled[i]
      if (outcome.status === 'fulfilled') {
        prepared.push(outcome.value)
      } else {
        invalidEndpoints.push(subscriptions[i].endpoint)
      }
    }

    let prunedInvalid = 0
    if (invalidEndpoints.length > 0) {
      try {
        prunedInvalid = await this.repo.deleteSubscriptionsByEndpoints(invalidEndpoints)
      } catch {
        // Silencioso si falla la poda de claves corruptas
      }
    }

    if (prepared.length === 0) {
      return {
        sent: 0,
        pruned: prunedInvalid,
        failed: invalidEndpoints.length,
        skipped: false,
      }
    }

    const delivery = await this.deliverPreparedRequests(prepared, {
      coupleId: meta.coupleId,
      eventType: meta.eventType,
    })

    return {
      sent: delivery.sent,
      pruned: delivery.pruned + prunedInvalid,
      failed: delivery.failed + invalidEndpoints.length,
      skipped: false,
    }
  }

  private async deliverPreparedRequests(
    entries: Array<{
      subscription: StoredPushSubscription
      request: Awaited<ReturnType<typeof buildWebPushRequest>>
    }>,
    meta: { coupleId?: string; eventType: string }
  ): Promise<PushDispatchSummary> {
    const startMs = Date.now()
    const deliveredEndpoints: string[] = []
    const staleEndpoints: string[] = []
    const statusCodes: number[] = []
    const errorNames: string[] = []
    let failed = 0

    // Evita `Illegal invocation` en Cloudflare Workers (workerd exige `this === globalThis` en `fetch`)
    const fetchFn = this.fetchImpl

    const results = await Promise.allSettled(
      entries.map(async ({ subscription, request }) => {
        const res = await fetchFn(request.url, {
          method: request.method,
          headers: request.headers,
          body: request.body,
        })
        return { endpoint: subscription.endpoint, status: res.status, ok: res.ok }
      })
    )

    for (const outcome of results) {
      if (outcome.status === 'rejected') {
        failed++
        const err = outcome.reason
        errorNames.push(err instanceof Error ? err.name : 'UnknownError')
        continue
      }

      const { endpoint, status, ok } = outcome.value
      statusCodes.push(status)
      if (ok) {
        deliveredEndpoints.push(endpoint)
      } else if (status === 404 || status === 410) {
        staleEndpoints.push(endpoint)
      } else {
        failed++
      }
    }

    let pruned = 0
    if (staleEndpoints.length > 0) {
      try {
        pruned = await this.repo.deleteSubscriptionsByEndpoints(staleEndpoints)
      } catch {
        // Silencioso en caso de cierre anticipado de conexión en segundo plano
      }
    }

    if (deliveredEndpoints.length > 0) {
      await this.repo.touchSubscriptionsLastUsed(deliveredEndpoints).catch(() => undefined)
    }

    // Logs estrictamente sanitizados (cero endpoints, cero claves, cero contenido)
    console.info('[NotificationsService] Push dispatch completado', {
      couple_id: meta.coupleId ?? null,
      event_type: meta.eventType,
      sent_count: deliveredEndpoints.length,
      pruned_count: pruned,
      failed_count: failed,
      status_codes: statusCodes,
      ...(errorNames.length > 0 ? { error_names: errorNames } : {}),
      latency_ms: Date.now() - startMs,
    })

    return {
      sent: deliveredEndpoints.length,
      pruned,
      failed,
      skipped: false,
    }
  }
}

export function createNotificationsService(
  db: DbClient,
  env?: VapidEnvBindings,
  fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init)
): NotificationsService {
  return new NotificationsService(db, resolveVapidConfig(env), fetchImpl)
}
