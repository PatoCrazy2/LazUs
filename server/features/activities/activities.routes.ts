import { Hono } from 'hono'
import { SubmitActivityInputSchema } from '../../../shared'
import { getDb, type DbClient } from '../../db'
import { consumeRateLimit } from '../../lib/rate-limit'
import { jsonValidator } from '../../lib/validation'
import { authMiddleware, type AuthContextVariables } from '../auth/auth.middleware'
import { MediaService } from '../media/media.service'
import { createMediaSigner, type MediaSignerEnv } from '../media/r2.signer'
import {
  createNotificationsService,
  type VapidEnvBindings,
} from '../notifications/notifications.service'
import { createRealtimePublisher, dispatchRealtimeTask } from '../realtime/realtime.publisher'
import {
  ActivityForbiddenError,
  ActivityImmutableConflictError,
  ActivityNotFoundError,
  ActivityValidationError,
} from './activities.errors'
import { ActivitiesService } from './activities.service'

function getActivitiesService(c: any): ActivitiesService {
  const db: DbClient = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)
  const publisher = createRealtimePublisher(c.env?.COUPLE_ROOM)
  const pushNotifier = createNotificationsService(db, c.env)
  return new ActivitiesService(
    db,
    () => new Date(),
    (input, init) => fetch(input, init),
    publisher,
    (task) => dispatchRealtimeTask(c, task),
    pushNotifier,
    async ({ coupleId, timezone, now }) => {
      const mediaService = new MediaService(db, createMediaSigner(c.env as MediaSignerEnv))
      await mediaService.compileMonthlyCollageForCouple(coupleId, timezone, now)
    }
  )
}

function mapActivityError(c: any, error: unknown) {
  if (error instanceof ActivityForbiddenError) {
    return c.json({ error: error.message }, 403)
  }
  if (error instanceof ActivityNotFoundError) {
    return c.json({ error: error.message }, 404)
  }
  if (error instanceof ActivityImmutableConflictError) {
    return c.json({ error: error.message }, 409)
  }
  if (error instanceof ActivityValidationError) {
    return c.json({ error: error.message }, 400)
  }
  throw error
}

export const activitiesRouter = new Hono<{
  Bindings: VapidEnvBindings & {
    DATABASE_URL?: string
    ENVIRONMENT?: string
    COUPLE_ROOM?: DurableObjectNamespace
  }
  Variables: AuthContextVariables & { db: DbClient }
}>()

// 1. GET /api/activities/today — Obtiene o inicializa la actividad diaria (Zero-Leak)
activitiesRouter.get('/today', authMiddleware, async (c) => {
  const user = c.get('user')
  const service = getActivitiesService(c)

  try {
    const result = await service.getOrCreateTodayActivity(user.id)
    return c.json(result, 200)
  } catch (error) {
    return mapActivityError(c, error)
  }
})

// 2. GET /api/activities/history — Historial de actividades reveladas de la pareja
activitiesRouter.get('/history', authMiddleware, async (c) => {
  const user = c.get('user')
  const service = getActivitiesService(c)

  try {
    const result = await service.getHistory(user.id)
    return c.json(result, 200)
  } catch (error) {
    return mapActivityError(c, error)
  }
})

// 2b. GET /api/activities/calendar?month=YYYY-MM — Índice ligero de días revelados por mes (sin submissions)
activitiesRouter.get('/calendar', authMiddleware, async (c) => {
  const user = c.get('user')
  const month = c.req.query('month')
  const service = getActivitiesService(c)

  try {
    const result = await service.getCalendarMonth(user.id, month)
    return c.json(result, 200)
  } catch (error) {
    return mapActivityError(c, error)
  }
})

export const MUSIC_SEARCH_RATE_LIMIT_MAX_ATTEMPTS = 30
export const MUSIC_SEARCH_RATE_LIMIT_WINDOW_SECONDS = 5 * 60

// 3. GET /api/activities/music/search?q=... — Buscador musical vía iTunes Search API
activitiesRouter.get('/music/search', authMiddleware, async (c) => {
  const user = c.get('user')
  const db: DbClient = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)

  const rateLimit = await consumeRateLimit(db, {
    identifier: `music:search:${user.id}`,
    maxAttempts: MUSIC_SEARCH_RATE_LIMIT_MAX_ATTEMPTS,
    windowSeconds: MUSIC_SEARCH_RATE_LIMIT_WINDOW_SECONDS,
    lockoutSeconds: MUSIC_SEARCH_RATE_LIMIT_WINDOW_SECONDS,
  })
  if (!rateLimit.allowed) {
    return c.json(
      { error: 'Demasiadas búsquedas musicales en poco tiempo. Intenta de nuevo en unos minutos.' },
      429,
      {
        'Retry-After': String(
          rateLimit.retryAfterSeconds ?? MUSIC_SEARCH_RATE_LIMIT_WINDOW_SECONDS
        ),
      }
    )
  }

  const q = c.req.query('q') || ''
  if (q.trim().length > 120) {
    return c.json({ error: 'El término de búsqueda no puede exceder 120 caracteres' }, 400)
  }
  const service = getActivitiesService(c)
  const startedAt = Date.now()

  try {
    const result = await service.searchMusic(q)
    return c.json(result, 200)
  } catch (error) {
    // Solo metadata técnica: nunca loguear el término de búsqueda ni datos de usuario.
    console.error('music_search_failed', {
      error_name: error instanceof Error ? error.name : 'UnknownError',
      error_message: error instanceof Error ? error.message : 'unknown',
      status_code: 502,
      latency_ms: Date.now() - startedAt,
    })
    return c.json({ error: 'No se pudo realizar la búsqueda musical' }, 502)
  }
})

// 4. GET /api/activities/:id/results — Resultados completos (solo si status === 'revealed')
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

activitiesRouter.get('/:id/results', authMiddleware, async (c) => {
  const user = c.get('user')
  const activityId = c.req.param('id') || ''
  if (!UUID_REGEX.test(activityId)) {
    return c.json({ error: 'Identificador de actividad inválido' }, 400)
  }
  const service = getActivitiesService(c)

  try {
    const result = await service.getActivityResults(user.id, activityId)
    return c.json(result, 200)
  } catch (error) {
    return mapActivityError(c, error)
  }
})

// 5. POST /api/activities/:id/submissions — Sellar respuesta diaria (Idempotente + Blind Reveal)
activitiesRouter.post(
  '/:id/submissions',
  authMiddleware,
  jsonValidator(SubmitActivityInputSchema),
  async (c) => {
    const user = c.get('user')
    const rawActivityId = c.req.param('id') || inputActivityFallback(c)
    const input = c.req.valid('json')
    const activityId = rawActivityId || input.activity_id
    if (!UUID_REGEX.test(activityId)) {
      return c.json({ error: 'Identificador de actividad inválido' }, 400)
    }
    const service = getActivitiesService(c)

    try {
      const result = await service.submitActivity(user.id, activityId, input)
      return c.json(result, 200)
    } catch (error) {
      return mapActivityError(c, error)
    }
  }
)

function inputActivityFallback(_c: any): string {
  return ''
}

// Alias de compatibilidad: POST /api/activities/submissions (usando input.activity_id)
activitiesRouter.post(
  '/submissions',
  authMiddleware,
  jsonValidator(SubmitActivityInputSchema),
  async (c) => {
    const user = c.get('user')
    const input = c.req.valid('json')
    const service = getActivitiesService(c)

    try {
      const result = await service.submitActivity(user.id, input.activity_id, input)
      return c.json(result, 200)
    } catch (error) {
      return mapActivityError(c, error)
    }
  }
)
