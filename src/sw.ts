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

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close()

  const handleNotificationClick = async () => {
    const rawUrl = (event.notification.data as { url?: unknown } | undefined)?.url
    const navigateMessage = buildNotificationNavigateMessage(rawUrl)
    const targetHref = resolveNotificationTargetUrl(navigateMessage.url, self.location.origin)

    // Guardar en Cache Storage antes de enfocar/abrir para garantizar entrega en iOS cuando la PWA despierta
    await writePendingNotificationNav(navigateMessage.url)

    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    })

    for (const client of windowClients) {
      if (client.url.startsWith(self.location.origin) && 'focus' in client) {
        try {
          const focusedClient = await client.focus()
          ;(focusedClient ?? client).postMessage(navigateMessage)
          return
        } catch {
          // Si client.focus() falla en iOS (cliente suspendido/evicted), intentar siguiente cliente o openWindow
        }
      }
    }

    if (self.clients.openWindow) {
      await self.clients.openWindow(targetHref)
    }
  }

  event.waitUntil(handleNotificationClick())
})
