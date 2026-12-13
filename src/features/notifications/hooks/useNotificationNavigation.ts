import { useEffect, useRef } from 'react'
import { LazusNotificationNavigateMessageSchema } from '../../../../shared'
import { sanitizeNotificationRelativeUrl } from '../utils/swPushLogic'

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

/**
 * Escucha eventos `message` del Service Worker para navegar vía TanStack Router
 * sin recargar la PWA cuando el usuario pulsa una notificación con la app abierta.
 */
export function useNotificationNavigation(onNavigate: (url: string) => void): void {
  const onNavigateRef = useRef(onNavigate)

  useEffect(() => {
    onNavigateRef.current = onNavigate
  }, [onNavigate])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return
    }

    const handleMessage = (event: MessageEvent) => {
      const targetUrl = parseNotificationNavigateEvent(event.data)
      if (!targetUrl) return
      onNavigateRef.current(targetUrl)
    }

    navigator.serviceWorker.addEventListener('message', handleMessage)
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleMessage)
    }
  }, [])
}
