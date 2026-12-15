import { useEffect, useRef } from 'react'
import { LazusNotificationNavigateMessageSchema } from '../../../../shared'
import { consumePendingNotificationNav } from '../utils/pendingNavigationMailbox'
import { sanitizeNotificationRelativeUrl } from '../utils/swPushLogic'

const NAVIGATION_DEDUPE_WINDOW_MS = 1_500

/**
 * Valida y extrae la URL interna segura desde un mensaje `LAZUS_NOTIFICATION_NAVIGATE`
 * emitido por el Service Worker al pulsar una notificación.
 */
export function parseNotificationNavigateEvent(data: unknown): string | null {
  const parsed = LazusNotificationNavigateMessageSchema.safeParse(data)
  if (!parsed.success) {
    return null
  }
  return sanitizeNotificationRelativeUrl(parsed.data.url)
}

export interface NotificationDispatcherOptions {
  dedupeWindowMs?: number
  now?: () => number
  getCurrentRelativeUrl?: () => string | null
}

/**
 * Crea un despachador deduplicado para evitar dobles navegaciones cuando llegan
 * casi a la vez el `postMessage` del SW y el evento `visibilitychange`/`pageshow` en iOS.
 */
export function createNotificationNavigationDispatcher(
  onNavigate: (url: string) => void,
  options?: NotificationDispatcherOptions
) {
  const dedupeWindowMs = options?.dedupeWindowMs ?? NAVIGATION_DEDUPE_WINDOW_MS
  const now = options?.now ?? Date.now
  const getCurrentRelativeUrl =
    options?.getCurrentRelativeUrl ??
    (() =>
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : null)

  let lastDispatchedUrl: string | null = null
  let lastDispatchedAt = -Infinity

  return (rawUrl: string, source: 'message' | 'mailbox_mount' | 'mailbox_resume'): boolean => {
    const targetUrl = sanitizeNotificationRelativeUrl(rawUrl)
    const currentNow = now()

    if (
      lastDispatchedUrl === targetUrl &&
      currentNow - lastDispatchedAt < dedupeWindowMs
    ) {
      return false
    }

    // En arranque en frío (openWindow), si ya aterrizamos exactamente en targetUrl no re-navegar
    if (source === 'mailbox_mount' && getCurrentRelativeUrl() === targetUrl) {
      lastDispatchedUrl = targetUrl
      lastDispatchedAt = currentNow
      return false
    }

    lastDispatchedUrl = targetUrl
    lastDispatchedAt = currentNow
    onNavigate(targetUrl)
    return true
  }
}

export interface UseNotificationNavigationOptions {
  /**
   * Permite diferir el drenaje del buzón en arranque en frío hasta que auth haya resuelto,
   * evitando borrar la navegación pendiente antes de poder enrutar al usuario autenticado.
   */
  enabled?: boolean
}

export interface AttachNotificationNavigationOptions {
  enabled?: boolean
  onNavigate: (url: string) => void
}

const MAILBOX_RETRY_DELAYS_MS = [150, 450] as const

/**
 * Registra los listeners de `message` del Service Worker y el drenaje con reintentos (+150ms, +450ms)
 * del buzón de Cache Storage. Devuelve la función de limpieza para desmontaje o cambio de `enabled`.
 */
export function attachNotificationNavigationListeners({
  enabled = true,
  onNavigate,
}: AttachNotificationNavigationOptions): () => void {
  if (!enabled || typeof window === 'undefined') {
    return () => undefined
  }

  const dispatch = createNotificationNavigationDispatcher(onNavigate)

  let isActive = true
  let drainGeneration = 0
  const retryTimers = new Set<ReturnType<typeof setTimeout>>()

  const clearRetryTimers = () => {
    for (const timer of retryTimers) {
      clearTimeout(timer)
    }
    retryTimers.clear()
  }

  const drainMailboxOnce = async (
    source: 'mailbox_mount' | 'mailbox_resume'
  ): Promise<boolean> => {
    const pendingUrl = await consumePendingNotificationNav()
    if (!isActive || !pendingUrl) return false
    drainGeneration += 1
    clearRetryTimers()
    dispatch(pendingUrl, source)
    return true
  }

  const scheduleMailboxDrain = (source: 'mailbox_mount' | 'mailbox_resume') => {
    clearRetryTimers()
    const currentGeneration = ++drainGeneration
    void drainMailboxOnce(source).then((found) => {
      if (found || !isActive || currentGeneration !== drainGeneration) return
      for (const delayMs of MAILBOX_RETRY_DELAYS_MS) {
        const timer = setTimeout(() => {
          retryTimers.delete(timer)
          if (!isActive || currentGeneration !== drainGeneration) return
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            clearRetryTimers()
            return
          }
          void drainMailboxOnce(source)
        }, delayMs)
        retryTimers.add(timer)
      }
    })
  }

  const handleMessage = (event: MessageEvent) => {
    const targetUrl = parseNotificationNavigateEvent(event.data)
    if (!targetUrl) return
    // Cancelar reintentos y limpiar buzón para evitar re-disparo en visibilitychange/focus inmediato
    drainGeneration += 1
    clearRetryTimers()
    void consumePendingNotificationNav()
    dispatch(targetUrl, 'message')
  }

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      scheduleMailboxDrain('mailbox_resume')
    } else {
      drainGeneration += 1
      clearRetryTimers()
    }
  }

  const handlePageShow = () => {
    scheduleMailboxDrain('mailbox_resume')
  }

  const handleFocus = () => {
    scheduleMailboxDrain('mailbox_resume')
  }

  // 1. Drenar al quedar habilitado (cubre arranque en frío donde iOS abre `/` en vez de targetHref)
  scheduleMailboxDrain('mailbox_mount')

  // 2. Escuchar mensajes directos del SW cuando la ventana ya estaba despierta
  const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined
  sw?.addEventListener('message', handleMessage)

  // 3. Reconciliar al descongelar la PWA en iOS Safari Standalone
  const doc = typeof document !== 'undefined' ? document : undefined
  doc?.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('pageshow', handlePageShow)
  window.addEventListener('focus', handleFocus)

  return () => {
    isActive = false
    drainGeneration += 1
    clearRetryTimers()
    sw?.removeEventListener('message', handleMessage)
    doc?.removeEventListener('visibilitychange', handleVisibilityChange)
    window.removeEventListener('pageshow', handlePageShow)
    window.removeEventListener('focus', handleFocus)
  }
}

/**
 * Escucha eventos `message` del Service Worker y drena el buzón de Cache Storage al despertar
 * (`mount`, `visibilitychange`, `pageshow`, `focus`) con reintentos cortos (+150ms, +450ms)
 * para garantizar deep-linking confiable en iOS Safari Standalone y Android Chrome PWA.
 */
export function useNotificationNavigation(
  onNavigate: (url: string) => void,
  options?: UseNotificationNavigationOptions
): void {
  const enabled = options?.enabled ?? true
  const onNavigateRef = useRef(onNavigate)

  useEffect(() => {
    onNavigateRef.current = onNavigate
  }, [onNavigate])

  useEffect(() => {
    return attachNotificationNavigationListeners({
      enabled,
      onNavigate: (url) => {
        onNavigateRef.current(url)
      },
    })
  }, [enabled])
}
