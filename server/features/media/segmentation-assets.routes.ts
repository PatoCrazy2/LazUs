import { Hono } from 'hono'
import type { DbClient } from '../../db'
import { authMiddleware, type AuthContextVariables } from '../auth/auth.middleware'
import { localDevMediaStore, type MediaSignerEnv } from './r2.signer'

const SEGMENTATION_R2_PREFIX = 'assets/segmentation/'
const SAFE_ASSET_FILENAME_RE = /^[a-zA-Z0-9._-]{1,128}$/
const IMMUTABLE_PRIVATE_CACHE_CONTROL = 'private, max-age=31536000, immutable'

function isDevOrTestEnvironment(env?: MediaSignerEnv): boolean {
  const value = (
    env?.ENVIRONMENT ||
    process.env.ENVIRONMENT ||
    process.env.NODE_ENV ||
    'development'
  ).toLowerCase()
  return value === 'development' || value === 'test'
}

function inferSegmentationContentType(filename: string, storedContentType?: string | null): string {
  if (storedContentType && storedContentType !== 'application/octet-steam') {
    return storedContentType
  }
  const lower = filename.toLowerCase()
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8'
  if (lower.endsWith('.wasm')) return 'application/wasm'
  if (lower.endsWith('.mjs') || lower.endsWith('.js')) return 'text/javascript; charset=utf-8'
  return 'application/octet-stream'
}

function getEdgeDefaultCache(): Cache | null {
  if (typeof caches !== 'undefined' && 'default' in caches) {
    return (caches as unknown as { default: Cache }).default
  }
  return null
}

export const segmentationAssetsRouter = new Hono<{
  Bindings: MediaSignerEnv & {
    DATABASE_URL?: string
    MEDIA_BUCKET?: R2Bucket
  }
  Variables: AuthContextVariables & { db: DbClient }
}>()

/**
 * GET /api/assets/segmentation/:file
 * Sirve el modelo de recorte ONNX (`isnet_quint8`) y runtimes WASM desde R2 privado
 * únicamente a usuarios autenticados, con caché inmutable en navegador + Edge Cache API.
 */
segmentationAssetsRouter.get('/:file', authMiddleware, async (c) => {
  const file = c.req.param('file') || ''
  if (!SAFE_ASSET_FILENAME_RE.test(file) || file.includes('..')) {
    return c.json({ error: 'Nombre de asset de segmentación inválido' }, 400)
  }

  const edgeCache = getEdgeDefaultCache()
  const edgeCacheKey = edgeCache
    ? new Request(`https://lazus-internal.cache/assets/segmentation/${encodeURIComponent(file)}`, {
        method: 'GET',
      })
    : null

  if (edgeCache && edgeCacheKey) {
    const cached = await edgeCache.match(edgeCacheKey)
    if (cached) {
      const headers = new Headers(cached.headers)
      headers.set('Cache-Control', IMMUTABLE_PRIVATE_CACHE_CONTROL)
      headers.set('X-Content-Type-Options', 'nosniff')
      return new Response(cached.body, { status: 200, headers })
    }
  }

  const r2Key = `${SEGMENTATION_R2_PREFIX}${file}`
  let body: BodyInit | null = null
  let contentType: string | null = null

  if (c.env?.MEDIA_BUCKET) {
    const r2Object = await c.env.MEDIA_BUCKET.get(r2Key)
    if (!r2Object) {
      return c.json({ error: 'Asset de segmentación no encontrado' }, 404)
    }
    body = r2Object.body
    contentType = inferSegmentationContentType(file, r2Object.httpMetadata?.contentType)
  } else if (isDevOrTestEnvironment(c.env)) {
    const stored = localDevMediaStore.get(r2Key)
    if (!stored) {
      return c.json({ error: 'Asset de segmentación no encontrado' }, 404)
    }
    body = new Uint8Array(stored.body)
    contentType = inferSegmentationContentType(file, stored.contentType)
  } else {
    return c.json({ error: 'Almacenamiento R2 no configurado en producción' }, 503)
  }

  const response = new Response(body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': IMMUTABLE_PRIVATE_CACHE_CONTROL,
      'X-Content-Type-Options': 'nosniff',
    },
  })

  if (edgeCache && edgeCacheKey) {
    // Cloudflare Cache API solo cachea cuando Cache-Control permite almacenamiento en edge
    const cacheCopy = new Response(response.clone().body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
    const putTask = edgeCache.put(edgeCacheKey, cacheCopy).catch(() => undefined)
    try {
      c.executionCtx?.waitUntil(putTask)
    } catch {
      await putTask
    }
  }

  return response
})
