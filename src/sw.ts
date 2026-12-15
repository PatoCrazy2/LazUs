/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching'
import {
  buildNotificationNavigateMessage,
  buildPushSignalMessage,
  parseIncomingPushPayload,
  resolveNotificationTargetUrl,
  shouldSuppressForegroundPush,
} from './features/notifications/utils/swPushLogic'
import { writePendingNotificationNav } from './features/notifications/utils/pendingNavigationMailbox'

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<PrecacheEntry | string>
}

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)
void self.skipWaiting()
clientsClaim()

const SEGMENTATION_RUNTIME_CACHE = 'lazus-segmentation-assets-v1'
const SEGMENTATION_PATH_PREFIX = '/api/assets/segmentation/'

self.addEventListener('activate', (event: ExtendableEvent) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter(
            (key) =>
              key.startsWith('lazus-segmentation-assets-') && key !== SEGMENTATION_RUNTIME_CACHE
          )
          .map((key) => caches.delete(key))
      )
    )
  )
})

// Caché en runtime (CacheFirst, sin precache inicial) para pesos ONNX/WASM servidos desde R2 privado
self.addEventListener('fetch', (event: FetchEvent) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SEGMENTATION_PATH_PREFIX)) {
    return
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(SEGMENTATION_RUNTIME_CACHE)
      const cached = await cache.match(request)
      if (cached) {
        return cached
      }

      const networkResponse = await fetch(request, { credentials: 'same-origin' })
      if (networkResponse.ok && networkResponse.status === 200) {
        await cache.put(request, networkResponse.clone()).catch(() => undefined)
      }
      return networkResponse
    })()
  )
})

self.addEventListener('push', (event: PushEvent) => {
  const handlePush = async () => {
    const rawText = event.data ? event.data.text() : ''
    const payload = parseIncomingPushPayload(rawText)
    if (!payload) return

    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    })

    // Aviso Zero-Leak a ventanas abiertas para reconciliar estado (p. ej. si el WS estaba reconectando)
    const signal = buildPushSignalMessage(payload)
    for (const client of windowClients) {
      try {
        client.postMessage(signal)
      } catch {
        // Ignorar clientes en proceso de cierre
      }
    }

    if (shouldSuppressForegroundPush(payload, windowClients)) {
      return
    }

    const options: NotificationOptions & { renotify?: boolean } = {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/badge-96x96.png',
      tag: payload.tag,
      renotify: payload.renotify,
      data: { url: payload.url },
    }

    await self.registration.showNotification(payload.title, options)
  }

  event.waitUntil(handlePush())
})

const NOTIFICATION_POST_MESSAGE_RETRY_DELAY_MS = 300

function isSameOriginWindowClient(client: WindowClient, origin: string): boolean {
  try {
    return new URL(client.url).origin === origin
  } catch {
    return false
  }
}

function postMessageSafely(client: WindowClient | null | undefined, message: unknown): void {
  if (!client) return
  try {
    client.postMessage(message)
  } catch {
    // Ignorar clientes en proceso de cierre o suspendidos por WebKit
  }
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close()

  const rawUrl = (event.notification.data as { url?: unknown } | undefined)?.url
  const navigateMessage = buildNotificationNavigateMessage(rawUrl)
  const targetHref = resolveNotificationTargetUrl(navigateMessage.url, self.location.origin)

  // Escribir en Cache Storage en paralelo SIN `await` previo para preservar transient user activation en iOS WebKit
  const mailboxWritePromise = writePendingNotificationNav(navigateMessage.url)

  const handleNotificationNavigation = async () => {
    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    })

    const sameOriginClients = windowClients.filter((client) =>
      isSameOriginWindowClient(client, self.location.origin)
    )

    if (sameOriginClients.length > 0) {
      const preferredClient =
        sameOriginClients.find(
          (client) => client.visibilityState === 'visible' || client.focused
        ) ?? sameOriginClients[0]

      // 1. Enviar postMessage de inmediato sin bloquearlo por un posible rechazo de client.focus()
      postMessageSafely(preferredClient, navigateMessage)

      // 2. Intentar enfocar el cliente en su propio try/catch
      const orderedClients = [
        preferredClient,
        ...sameOriginClients.filter((client) => client !== preferredClient),
      ]
      let focusedClient: WindowClient | null = null
      for (const client of orderedClients) {
        if ('focus' in client) {
          try {
            focusedClient = (await client.focus()) ?? client
            break
          } catch {
            // En WebKit iOS client.focus() puede rechazar si el WebView estuvo suspendido/evicted
          }
        }
      }

      if (focusedClient) {
        postMessageSafely(focusedClient, navigateMessage)
        // 3. Respaldo a 300ms (deduplicado en el cliente) para cubrir descongelado tardío del WebView en iOS
        await waitMs(NOTIFICATION_POST_MESSAGE_RETRY_DELAY_MS)
        postMessageSafely(focusedClient, navigateMessage)
        return
      }

      // Fallback cuando client.focus() falla: abrir ventana conservando user activation
      let fallbackClient: WindowClient | null = null
      if (self.clients.openWindow) {
        fallbackClient = await self.clients.openWindow(targetHref).catch(() => null)
      }

      const retryTarget = fallbackClient ?? preferredClient
      if (fallbackClient) {
        postMessageSafely(fallbackClient, navigateMessage)
      }
      await waitMs(NOTIFICATION_POST_MESSAGE_RETRY_DELAY_MS)
      postMessageSafely(retryTarget, navigateMessage)
      return
    }

    // PWA cerrada por completo: abrir inmediatamente con user activation intacta
    if (self.clients.openWindow) {
      await self.clients.openWindow(targetHref).catch(() => null)
    }
  }

  event.waitUntil(Promise.allSettled([mailboxWritePromise, handleNotificationNavigation()]))
})
