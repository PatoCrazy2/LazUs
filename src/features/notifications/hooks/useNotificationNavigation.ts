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

/**
 * Escucha eventos `message` del Service Worker y drena el buzón de Cache Storage al despertar
 * (`mount`, `visibilitychange`, `pageshow`, `focus`) para garantizar deep-linking confiable
 * en iOS Safari Standalone y Android Chrome PWA sin recargar la app.
 */
export function useNotificationNavigation(onNavigate: (url: string) => void): void {
  const onNavigateRef = useRef(onNavigate)

  useEffect(() => {
    onNavigateRef.current = onNavigate
  }, [onNavigate])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const dispatch = createNotificationNavigationDispatcher((url) => {
      onNavigateRef.current(url)
    })

    let isMounted = true

    const drainMailbox = (source: 'mailbox_mount' | 'mailbox_resume') => {
      void consumePendingNotificationNav().then((pendingUrl) => {
        if (!isMounted || !pendingUrl) return
        dispatch(pendingUrl, source)
      })
    }

    const handleMessage = (event: MessageEvent) => {
      const targetUrl = parseNotificationNavigateEvent(event.data)
      if (!targetUrl) return
      // Limpiar buzón para evitar re-disparo en el visibilitychange/focus inmediato
      void consumePendingNotificationNav()
      dispatch(targetUrl, 'message')
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        drainMailbox('mailbox_resume')
      }
    }

    const handlePageShow = () => {
      drainMailbox('mailbox_resume')
    }

    const handleFocus = () => {
      drainMailbox('mailbox_resume')
    }

    // 1. Drenar al montar (cubre arranque en frío donde iOS abre start_url `/` en vez de targetHref)
    drainMailbox('mailbox_mount')

    // 2. Escuchar mensajes directos del SW cuando la ventana ya estaba despierta
    const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined
    sw?.addEventListener('message', handleMessage)

    // 3. Reconciliar al descongelar la PWA en iOS Safari Standalone
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('focus', handleFocus)

    return () => {
      isMounted = false
      sw?.removeEventListener('message', handleMessage)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pageshow', handlePageShow)
      window.removeEventListener('focus', handleFocus)
    }
  }, [])
}
