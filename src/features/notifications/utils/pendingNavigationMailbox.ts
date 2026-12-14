import { sanitizeNotificationRelativeUrl } from './swPushLogic'

const PENDING_NAV_CACHE_NAME = 'lazus-notification-nav-v1'
const PENDING_NAV_CACHE_KEY = '/__lazus_pending_notification_nav__'
export const PENDING_NAV_TTL_MS = 45_000

interface PendingNotificationNavEntry {
  url: string
  ts: number
}

export interface PendingNavCacheOptions {
  cacheStorage?: CacheStorage | null
  now?: () => number
}

function resolveCacheStorage(override?: CacheStorage | null): CacheStorage | null {
  if (override !== undefined) return override
  if (typeof caches !== 'undefined') return caches
  return null
}

/**
 * Persiste temporalmente la ruta interna sanitizada al pulsar una notificación.
 * En iOS Safari Standalone, `client.postMessage()` puede perderse si la PWA está congelada
 * en segundo plano; este buzón en Cache Storage permite recuperar el destino al despertar.
 */
export async function writePendingNotificationNav(
  rawUrl: unknown,
  options?: PendingNavCacheOptions
): Promise<string> {
  const sanitizedUrl = sanitizeNotificationRelativeUrl(rawUrl)
  const storage = resolveCacheStorage(options?.cacheStorage)
  if (!storage) return sanitizedUrl

  const payload: PendingNotificationNavEntry = {
    url: sanitizedUrl,
    ts: (options?.now ?? Date.now)(),
  }

  try {
    const cache = await storage.open(PENDING_NAV_CACHE_NAME)
    await cache.put(
      PENDING_NAV_CACHE_KEY,
      new Response(JSON.stringify(payload), {
        headers: { 'Content-Type': 'application/json' },
      })
    )
  } catch {
    // Ignorar si Cache Storage está restringido (p. ej. modo privado estricto)
  }

  return sanitizedUrl
}

/**
 * Lee y elimina atómicamente la navegación pendiente si sigue dentro del TTL (`45s`).
 * Devuelve `null` si no existe, expiró o es inválida.
 */
export async function consumePendingNotificationNav(
  options?: PendingNavCacheOptions
): Promise<string | null> {
  const storage = resolveCacheStorage(options?.cacheStorage)
  if (!storage) return null

  try {
    const cache = await storage.open(PENDING_NAV_CACHE_NAME)
    const match = await cache.match(PENDING_NAV_CACHE_KEY)
    if (!match) return null

    await cache.delete(PENDING_NAV_CACHE_KEY).catch(() => undefined)

    const parsed = (await match.json()) as Partial<PendingNotificationNavEntry> | null
    if (!parsed || typeof parsed.url !== 'string' || typeof parsed.ts !== 'number') {
      return null
    }

    const ageMs = (options?.now ?? Date.now)() - parsed.ts
    if (ageMs < 0 || ageMs > PENDING_NAV_TTL_MS) {
      return null
    }

    return sanitizeNotificationRelativeUrl(parsed.url)
  } catch {
    return null
  }
}
