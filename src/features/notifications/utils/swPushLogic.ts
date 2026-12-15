import {
  LAZUS_NOTIFICATION_NAVIGATE_TYPE,
  LAZUS_PUSH_SIGNAL_TYPE,
  SafePushPayloadSchema,
  TapIntentSchema,
  type LazusNotificationNavigateMessage,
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

const SYNTHETIC_ORIGIN = 'https://lazus.local'
const MONTH_KEY_REGEX = /^\d{4}-\d{2}$/

/**
 * Sanitiza y restringe una URL de notificación a rutas internas conocidas (`/`, `/moments`, `/us`)
 * y parámetros de consulta explícitamente permitidos. Cualquier ruta externa, malformada o
 * desconocida degrada de forma segura a `'/'`.
 */
export function sanitizeNotificationRelativeUrl(rawUrl: unknown): string {
  if (
    typeof rawUrl !== 'string' ||
    !rawUrl.startsWith('/') ||
    rawUrl.startsWith('//') ||
    rawUrl.includes('\\')
  ) {
    return '/'
  }

  let parsed: URL
  try {
    parsed = new URL(rawUrl, SYNTHETIC_ORIGIN)
  } catch {
    return '/'
  }

  if (parsed.origin !== SYNTHETIC_ORIGIN) {
    return '/'
  }

  const nextParams = new URLSearchParams()

  if (parsed.pathname === '/') {
    const focus = parsed.searchParams.get('focus')
    if (focus === 'activity' || focus === 'reveal') {
      nextParams.set('focus', focus)
    }
    if (parsed.searchParams.get('from') === 'affection') {
      nextParams.set('from', 'affection')
    }
    const tapIntent = TapIntentSchema.safeParse(parsed.searchParams.get('tapIntent'))
    if (tapIntent.success) {
      nextParams.set('tapIntent', tapIntent.data)
    }
  } else if (parsed.pathname === '/moments') {
    const tab = parsed.searchParams.get('tab')
    if (tab === 'history' || tab === 'lazus') {
      nextParams.set('tab', tab)
    }
    const month = parsed.searchParams.get('month')
    if (month && MONTH_KEY_REGEX.test(month)) {
      nextParams.set('month', month)
    }
  } else if (parsed.pathname === '/us') {
    if (parsed.searchParams.get('focus') === 'anniversary') {
      nextParams.set('focus', 'anniversary')
    }
    if (parsed.searchParams.get('open') === 'notifications') {
      nextParams.set('open', 'notifications')
    }
  } else {
    return '/'
  }

  const query = nextParams.toString()
  return query ? `${parsed.pathname}?${query}` : parsed.pathname
}

/**
 * Construye el mensaje Zero-Leak para que TanStack Router navegue internamente al pulsar
 * una notificación cuando la PWA ya está abierta en segundo plano.
 */
export function buildNotificationNavigateMessage(
  rawUrl: unknown
): LazusNotificationNavigateMessage {
  return {
    type: LAZUS_NOTIFICATION_NAVIGATE_TYPE,
    url: sanitizeNotificationRelativeUrl(rawUrl),
  }
}

/**
 * Garantiza que el clic en la notificación solo navegue a rutas internas seguras del mismo origen.
 */
export function resolveNotificationTargetUrl(rawUrl: unknown, origin: string): string {
  return new URL(sanitizeNotificationRelativeUrl(rawUrl), origin).href
}

export type NotificationRouterTarget =
  | {
      to: '/'
      search: {
        focus?: 'activity' | 'reveal'
        from?: 'affection'
      }
    }
  | {
      to: '/moments'
      search: {
        tab?: 'history' | 'lazus'
        month?: string
      }
    }
  | {
      to: '/us'
      search: {
        focus?: 'anniversary'
        open?: 'notifications'
      }
    }

/**
 * Convierte cualquier URL de notificación sanitizada en un destino tipado de TanStack Router.
 * Regla de producto: el reto diario (`/?focus=activity` o `/?focus=reveal`) siempre lleva a Hoy (`/`)
 * sin inyectar `tapIntent` ni activar `autoReveal`; el mural abre directo `/moments?tab=lazus`.
 */
export function parseNotificationRouterTarget(rawUrl: unknown): NotificationRouterTarget {
  const sanitized = sanitizeNotificationRelativeUrl(rawUrl)
  const parsed = new URL(sanitized, SYNTHETIC_ORIGIN)

  if (parsed.pathname === '/moments') {
    const search: { tab?: 'history' | 'lazus'; month?: string } = {}
    const tab = parsed.searchParams.get('tab')
    if (tab === 'history' || tab === 'lazus') {
      search.tab = tab
    }
    const month = parsed.searchParams.get('month')
    if (month && MONTH_KEY_REGEX.test(month)) {
      search.month = month
    }
    return { to: '/moments', search }
  }

  if (parsed.pathname === '/us') {
    const search: { focus?: 'anniversary'; open?: 'notifications' } = {}
    if (parsed.searchParams.get('focus') === 'anniversary') {
      search.focus = 'anniversary'
    }
    if (parsed.searchParams.get('open') === 'notifications') {
      search.open = 'notifications'
    }
    return { to: '/us', search }
  }

  const search: { focus?: 'activity' | 'reveal'; from?: 'affection' } = {}
  const focus = parsed.searchParams.get('focus')
  if (focus === 'activity' || focus === 'reveal') {
    search.focus = focus
  }
  if (parsed.searchParams.get('from') === 'affection') {
    search.from = 'affection'
  }
  return { to: '/', search }
}
