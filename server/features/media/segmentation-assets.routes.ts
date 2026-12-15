import { Hono } from 'hono'
import { getDb, type DbClient } from '../../db'
import { consumeRateLimit } from '../../lib/rate-limit'
import { authMiddleware, type AuthContextVariables } from '../auth/auth.middleware'
import { localDevMediaStore, type MediaSignerEnv } from './r2.signer'

const SEGMENTATION_R2_PREFIX = 'assets/segmentation/'
const SAFE_ASSET_FILENAME_RE = /^[a-zA-Z0-9._-]{1,128}$/
const IMMUTABLE_PRIVATE_CACHE_CONTROL = 'private, max-age=31536000, immutable'

export const SEGMENTATION_ASSETS_RATE_LIMIT_MAX_ATTEMPTS = 120
export const SEGMENTATION_ASSETS_RATE_LIMIT_WINDOW_SECONDS = 15 * 60

/**
 * Allowlist fija de assets sincronizados desde `@imgly/background-removal-data@1.7.0`
 * (`scripts/sync-segmentation-assets.mjs`: `resources.json` + chunks `isnet_quint8` y `onnxruntime-web`).
 */
export const ALLOWED_SEGMENTATION_ASSETS: ReadonlySet<string> = new Set([
  'resources.json',
  // /models/isnet_quint8
  'f27ae13d9f59f61a6a1b5d9a91c203f2c613346083f02072c27c91672ccda8cf',
  '064e16ef5bd663f4c8b2d2531c018973282906db2b80c9995731340b84d28a47',
  '829842727f98368990f103f052e112e521dd27123b9f6b8615efa6cb32bfaa4f',
  '9d4c548caff42434be7b42d2f46e35a0da25f4d679ff4218b72bc8cf8fd4d291',
  'f3ce5fa0c5dc650423b4cb885d9fce1dbf043ee002c4a161688f36c2d2a122e0',
  '0a2415f50fe3072be594f7c4c66787f9465efed8dae6010b02f8575ea36bf81b',
  'a2385cccf96fda2efcf32b61349bc9c3a8ccb9be2246e45db6bfca6e37b78117',
  'ef08462567a199c89e0701ad47876c8fdc1b5eb487bbd6c2b58dd65fdc8bdc47',
  'e57a35056b1480bc581977524cf0c19994542cb044626cfffca0b304a6cf227c',
  'b7b88898b9ab9e43209322097282f88e9e02315273e291373366261cd0a77059',
  'b275d60a2e1790daff7c9040fd99a3897bfdf7d1550da1ccf8bea60902e9c585',
  // /onnxruntime-web/ort-wasm-simd-threaded.wasm
  '3dae4038fc722ce4ce041fbc9c63fd5c2d9864bc732a01994518f96e9ec2f357',
  'ff8e86f29887739d249494309ca84dff33bef456c0346c2bbfcd21e3b388d87a',
  '84addde9e759e397be2ee00d49a52dbf1b1a98863df325dc1c080252cbfe5fd9',
  // /onnxruntime-web/ort-wasm-simd-threaded.mjs
  'aa485cf3fa61ca007b3e1ca7b65068328270f072b61cdda490b732211e1da5d9',
  // /onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm
  '9bd2256393c4c4fc105643b7d71d4d39e83c3577ffd91aa6d53ce8971f2ac995',
  '9232f8a6aabac61aee2a62e5a2556c83682dce65234d92455eb29fa0e7e98740',
  '0b5a74280e7b02e36dbb657b3e2a33480919507b6cf93750011d317d588d97d3',
  '50c6f203a499b1f5d6af3649f3d85159333dc720b1384d322b4070ae9a46dc19',
  'afd167a9b8713d055cca15b3595e0f296d1c68a285075c87c32ff52884120809',
  '3d1ff5fb0d1bc301e7b3b33b49636afd74f8dc837a9580fb084de1c9b7d3a81c',
  // /onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs
  '2004e7fc76dd246901aaec08a7268cfb9832dcafa9e5a889b7f23f990ffe16ab',
])

function isDevOrTestEnvironment(env?: MediaSignerEnv): boolean {
  const value = (
    env?.ENVIRONMENT ||
    process.env.ENVIRONMENT ||
    process.env.NODE_ENV ||
    ''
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
 * únicamente a usuarios autenticados, con rate limit, allowlist fija y caché inmutable.
 */
segmentationAssetsRouter.get('/:file', authMiddleware, async (c) => {
  const user = c.get('user')
  const db: DbClient = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)

  const rateLimit = await consumeRateLimit(db, {
    identifier: `media:segmentation:${user.id}`,
    maxAttempts: SEGMENTATION_ASSETS_RATE_LIMIT_MAX_ATTEMPTS,
    windowSeconds: SEGMENTATION_ASSETS_RATE_LIMIT_WINDOW_SECONDS,
    lockoutSeconds: SEGMENTATION_ASSETS_RATE_LIMIT_WINDOW_SECONDS,
  })
  if (!rateLimit.allowed) {
    return c.json(
      { error: 'Demasiadas solicitudes de assets de segmentación. Intenta más tarde.' },
      429,
      {
        'Retry-After': String(
          rateLimit.retryAfterSeconds ?? SEGMENTATION_ASSETS_RATE_LIMIT_WINDOW_SECONDS
        ),
      }
    )
  }

  const file = c.req.param('file') || ''
  if (!SAFE_ASSET_FILENAME_RE.test(file) || file.includes('..')) {
    return c.json({ error: 'Nombre de asset de segmentación inválido' }, 400)
  }

  if (!ALLOWED_SEGMENTATION_ASSETS.has(file)) {
    return c.json({ error: 'Asset de segmentación no encontrado' }, 404)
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
