import { Hono } from 'hono'
import {
  CreateMuralPhotoInputSchema,
  RequestBatchViewUrlsInputSchema,
  RequestUploadUrlInputSchema,
  RequestViewUrlInputSchema,
  SaveRenderedCollageInputSchema,
} from '../../../shared'
import { getDb, type DbClient } from '../../db'
import { jsonValidator } from '../../lib/validation'
import { authMiddleware, type AuthContextVariables } from '../auth/auth.middleware'
import {
  createNotificationsService,
  type VapidEnvBindings,
} from '../notifications/notifications.service'
import { createRealtimePublisher, dispatchRealtimeTask } from '../realtime/realtime.publisher'
import {
  MediaConflictError,
  MediaForbiddenError,
  MediaNotFoundError,
  MediaRateLimitError,
  MediaValidationError,
} from './media.errors'
import { MediaService } from './media.service'
import {
  MAX_UPLOAD_SIZE_BYTES,
  createMediaObjectInspector,
  createMediaSigner,
  localDevMediaStore,
  resolveLocalDevMediaSecret,
  resolveRequestOrigin,
  verifyLocalDevSignature,
  type MediaSignerEnv,
} from './r2.signer'

function getMediaService(c: any): MediaService {
  const db: DbClient = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)
  const requestOrigin = c.req ? resolveRequestOrigin(c.req) : undefined
  const signer = createMediaSigner(c.env as MediaSignerEnv, { requestOrigin })
  const inspector = createMediaObjectInspector(
    c.env as MediaSignerEnv & { MEDIA_BUCKET?: R2Bucket }
  )
  const publisher = createRealtimePublisher(c.env?.COUPLE_ROOM)
  const pushNotifier = createNotificationsService(db, c.env)
  return new MediaService(
    db,
    signer,
    () => new Date(),
    publisher,
    (task) => dispatchRealtimeTask(c, task),
    pushNotifier,
    inspector
  )
}

function mapMediaError(c: any, error: unknown) {
  if (error instanceof MediaForbiddenError) {
    return c.json({ error: error.message }, 403)
  }
  if (error instanceof MediaNotFoundError) {
    return c.json({ error: error.message }, 404)
  }
  if (error instanceof MediaRateLimitError) {
    const headers: Record<string, string> = {}
    if (error.retryAfterSeconds && error.retryAfterSeconds > 0) {
      headers['Retry-After'] = String(error.retryAfterSeconds)
    }
    return c.json({ error: error.message }, 429, headers)
  }
  if (error instanceof MediaConflictError) {
    return c.json({ error: error.message }, 409)
  }
  if (error instanceof MediaValidationError) {
    return c.json({ error: error.message }, 400)
  }
  throw error
}

function isDevOrTestEnvironment(env?: MediaSignerEnv): boolean {
  const value = (
    env?.ENVIRONMENT ||
    process.env.ENVIRONMENT ||
    process.env.NODE_ENV ||
    ''
  ).toLowerCase()
  return value === 'development' || value === 'test'
}

export const mediaRouter = new Hono<{
  Bindings: MediaSignerEnv &
    VapidEnvBindings & {
      DATABASE_URL?: string
      COUPLE_ROOM?: DurableObjectNamespace
      MEDIA_BUCKET?: R2Bucket
    }
  Variables: AuthContextVariables & { db: DbClient }
}>()

// 1. POST /api/media/upload-url — Genera URL prefirmada PUT (<= 10 min) para subida directa a R2
mediaRouter.post(
  '/upload-url',
  authMiddleware,
  jsonValidator(RequestUploadUrlInputSchema),
  async (c) => {
    const user = c.get('user')
    const input = c.req.valid('json')
    const service = getMediaService(c)

    try {
      const result = await service.requestUploadUrl(user.id, input)
      return c.json(result, 200)
    } catch (error) {
      return mapMediaError(c, error)
    }
  }
)

// 2. POST /api/media/view-url — Genera URL firmada GET (<= 15 min) con verificación Zero-Leak
mediaRouter.post(
  '/view-url',
  authMiddleware,
  jsonValidator(RequestViewUrlInputSchema),
  async (c) => {
    const user = c.get('user')
    const input = c.req.valid('json')
    const service = getMediaService(c)

    try {
      const result = await service.requestViewUrl(user.id, input.media_key)
      return c.json(result, 200)
    } catch (error) {
      return mapMediaError(c, error)
    }
  }
)

// 2b. POST /api/media/view-urls — Firma por lotes (<= 24 claves) con verificación Zero-Leak por cada clave
mediaRouter.post(
  '/view-urls',
  authMiddleware,
  jsonValidator(RequestBatchViewUrlsInputSchema),
  async (c) => {
    const user = c.get('user')
    const input = c.req.valid('json')
    const service = getMediaService(c)

    try {
      const result = await service.requestBatchViewUrls(user.id, input.media_keys)
      return c.json(result, 200)
    } catch (error) {
      return mapMediaError(c, error)
    }
  }
)

// 3. GET /api/media/collages — Lista collages semanales ("Nuestros Momentos")
mediaRouter.get('/collages', authMiddleware, async (c) => {
  const user = c.get('user')
  const service = getMediaService(c)

  try {
    const result = await service.listWeeklyCollages(user.id)
    return c.json(result, 200)
  } catch (error) {
    return mapMediaError(c, error)
  }
})

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// 4. POST /api/media/collages/:id/render — Sella el media_key del collage 1080x1920 subido a R2
mediaRouter.post(
  '/collages/:id/render',
  authMiddleware,
  jsonValidator(SaveRenderedCollageInputSchema),
  async (c) => {
    const user = c.get('user')
    const collageId = c.req.param('id') || ''
    if (!UUID_REGEX.test(collageId)) {
      return c.json({ error: 'Identificador de collage inválido' }, 400)
    }
    const input = c.req.valid('json')
    const service = getMediaService(c)

    try {
      const result = await service.saveRenderedCollage(user.id, collageId, input)
      return c.json(result, 200)
    } catch (error) {
      return mapMediaError(c, error)
    }
  }
)

// 5. GET /api/media/collages/monthly — Lista collages mensuales + estado de desbloqueo del mes actual
mediaRouter.get('/collages/monthly', authMiddleware, async (c) => {
  const user = c.get('user')
  const service = getMediaService(c)

  try {
    const result = await service.listMonthlyCollages(user.id)
    return c.json(result, 200)
  } catch (error) {
    return mapMediaError(c, error)
  }
})

// 6. POST /api/media/collages/monthly/:id/render — Sella el media_key del collage mensual 1080x1920 en R2
mediaRouter.post(
  '/collages/monthly/:id/render',
  authMiddleware,
  jsonValidator(SaveRenderedCollageInputSchema),
  async (c) => {
    const user = c.get('user')
    const collageId = c.req.param('id') || ''
    if (!UUID_REGEX.test(collageId)) {
      return c.json({ error: 'Identificador de collage inválido' }, 400)
    }
    const input = c.req.valid('json')
    const service = getMediaService(c)

    try {
      const result = await service.saveRenderedMonthlyCollage(user.id, collageId, input)
      return c.json(result, 200)
    } catch (error) {
      return mapMediaError(c, error)
    }
  }
)

// 7. POST /api/media/mural-photos — Registra una foto espontánea ("Capturar momento") con idempotencia + Realtime + Push
mediaRouter.post(
  '/mural-photos',
  authMiddleware,
  jsonValidator(CreateMuralPhotoInputSchema),
  async (c) => {
    const user = c.get('user')
    const input = c.req.valid('json')
    const service = getMediaService(c)

    try {
      const result = await service.createMuralPhoto(user.id, input)
      return c.json(result.body, result.statusCode)
    } catch (error) {
      return mapMediaError(c, error)
    }
  }
)

// 5. Fallback exclusivo de desarrollo/test cuando aún no hay credenciales R2 configuradas
mediaRouter.put('/dev-object', async (c) => {
  if (!isDevOrTestEnvironment(c.env)) {
    return c.json({ error: 'Not found' }, 404)
  }

  const key = c.req.query('key') || ''
  const op = c.req.query('op') || ''
  const exp = Number(c.req.query('exp') || '0')
  const ct = c.req.query('ct') || ''
  const rawCl = c.req.query('cl')
  const expectedSize = rawCl !== undefined ? Number(rawCl) : undefined
  const sig = c.req.query('sig') || ''

  if (expectedSize !== undefined && (!Number.isInteger(expectedSize) || expectedSize < 1)) {
    return c.json({ error: 'Firma de subida local inválida o expirada' }, 403)
  }

  const valid =
    op === 'put' &&
    (await verifyLocalDevSignature({
      secret: resolveLocalDevMediaSecret(c.env),
      op: 'put',
      key,
      exp,
      ct,
      cl: expectedSize,
      sig,
    }))

  if (!valid) {
    return c.json({ error: 'Firma de subida local inválida o expirada' }, 403)
  }

  const buffer = await c.req.arrayBuffer()
  if (buffer.byteLength > MAX_UPLOAD_SIZE_BYTES) {
    return c.json({ error: 'El archivo supera el tamaño máximo permitido' }, 400)
  }
  if (expectedSize !== undefined && buffer.byteLength !== expectedSize) {
    return c.json(
      { error: 'El tamaño del archivo subido no coincide con el tamaño declarado' },
      400
    )
  }

  const contentType = ct || c.req.header('content-type') || 'application/octet-stream'

  if (c.env?.MEDIA_BUCKET) {
    await c.env.MEDIA_BUCKET.put(key, buffer, {
      httpMetadata: { contentType },
    })
  } else {
    localDevMediaStore.put(key, new Uint8Array(buffer), contentType)
  }

  return c.body(null, 200)
})

mediaRouter.get('/dev-object', async (c) => {
  if (!isDevOrTestEnvironment(c.env)) {
    return c.json({ error: 'Not found' }, 404)
  }

  const key = c.req.query('key') || ''
  const op = c.req.query('op') || ''
  const exp = Number(c.req.query('exp') || '0')
  const sig = c.req.query('sig') || ''

  const valid =
    op === 'get' &&
    (await verifyLocalDevSignature({
      secret: resolveLocalDevMediaSecret(c.env),
      op: 'get',
      key,
      exp,
      sig,
    }))

  if (!valid) {
    return c.json({ error: 'Firma de lectura local inválida o expirada' }, 403)
  }

  if (c.env?.MEDIA_BUCKET) {
    const r2Object = await c.env.MEDIA_BUCKET.get(key)
    if (!r2Object) {
      return c.json({ error: 'Objeto no encontrado en almacenamiento local' }, 404)
    }

    return new Response(r2Object.body, {
      status: 200,
      headers: {
        'Content-Type': r2Object.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'private, max-age=300',
      },
    })
  }

  const stored = localDevMediaStore.get(key)
  if (!stored) {
    return c.json({ error: 'Objeto no encontrado en almacenamiento local' }, 404)
  }

  return new Response(new Uint8Array(stored.body), {
    status: 200,
    headers: {
      'Content-Type': stored.contentType,
      'Cache-Control': 'private, max-age=300',
    },
  })
})
