import {
  LAZUS_PUSH_SIGNAL_TYPE,
  SafePushPayloadSchema,
  type LazusPushSignalMessage,
  type SafePushPayload,
} from '../../../../shared'

export interface MinimalWindowClient {
  focused?: boolean
  visibilityState?: string
  url?: string
}

const DEFAULT_FALLBACK_PAYLOAD: SafePushPayload = {
  title: 'LazUs',
  body: 'Tienes una novedad en tu espacio compartido ❤️',
  tag: 'lazus-daily-activity',
  renotify: true,
  url: '/',
}

/**
 * Parsea y valida estrictamente el payload entrante del evento `push` contra `SafePushPayloadSchema`.
 * - Si el evento viene vacío (ej. prueba desde DevTools), retorna un aviso genérico seguro.
 * - Si el JSON viola el contrato Zero-Leak, retorna `null` para descartarlo.
 */
export function parseIncomingPushPayload(rawText: string | null | undefined): SafePushPayload | null {
  if (!rawText || rawText.trim().length === 0) {
    return DEFAULT_FALLBACK_PAYLOAD
  }

  try {
    const parsedJson: unknown = JSON.parse(rawText)
    const validated = SafePushPayloadSchema.safeParse(parsedJson)
    if (!validated.success) {
      return null
    }
    return validated.data
  } catch {
    return null
  }
}

/**
 * Determina si debe suprimirse el banner nativo del sistema operativo porque el usuario
 * ya tiene LazUs abierta y visible en primer plano (recibiendo eventos en vivo vía WebSocket).
 * En móvil (Android Chrome PWA / iOS Standalone), `client.focused` suele ser `false` incluso con
 * la app abierta en pantalla, por lo que `visibilityState === 'visible'` también suprime el banner.
 * Los avisos de prueba (`lazus-test`) nunca se suprimen.
 */
export function shouldSuppressForegroundPush(
  payload: SafePushPayload,
  clients: readonly MinimalWindowClient[]
): boolean {
  if (payload.tag === 'lazus-test') {
    return false
  }

  return clients.some(
    (client) => client.visibilityState === 'visible' || client.focused === true
  )
}

/**
 * Construye una señal Zero-Leak para notificar a las ventanas abiertas de la PWA
 * que llegó un evento push (solo transmite `type` y `tag`, nunca contenido ni media_key).
 */
export function buildPushSignalMessage(payload: SafePushPayload): LazusPushSignalMessage {
  return {
    type: LAZUS_PUSH_SIGNAL_TYPE,
    tag: payload.tag,
  }
}

/**
 * Garantiza que el clic en la notificación solo navegue a rutas internas seguras del mismo origen.
 */
export function resolveNotificationTargetUrl(rawUrl: unknown, origin: string): string {
  if (typeof rawUrl === 'string' && rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
    return new URL(rawUrl, origin).href
  }
  return new URL('/', origin).href
}
