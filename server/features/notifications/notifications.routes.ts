import { Hono } from 'hono'
import {
  PushSubscriptionInputSchema,
  TestPushInputSchema,
  UnsubscribePushInputSchema,
} from '../../../shared'
import { getDb, type DbClient } from '../../db'
import { consumeRateLimit } from '../../lib/rate-limit'
import { jsonValidator } from '../../lib/validation'
import { authMiddleware, type AuthContextVariables } from '../auth/auth.middleware'
import { dispatchRealtimeTask } from '../realtime/realtime.publisher'
import {
  createNotificationsService,
  NotificationNotFoundError,
  NotificationValidationError,
  type VapidEnvBindings,
} from './notifications.service'

export const notificationsRouter = new Hono<{
  Bindings: VapidEnvBindings & {
    DATABASE_URL?: string
    ENVIRONMENT?: string
  }
  Variables: AuthContextVariables & { db: DbClient }
}>()

function getNotificationsService(c: any) {
  const db: DbClient = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)
  return createNotificationsService(db, c.env)
}

// GET /api/notifications/vapid-public-key
notificationsRouter.get('/vapid-public-key', authMiddleware, (c) => {
  const service = getNotificationsService(c)
  return c.json(service.getPublicKeyConfig(), 200)
})

// GET /api/notifications/status?endpoint=...
notificationsRouter.get('/status', authMiddleware, async (c) => {
  const user = c.get('user')
  const endpoint = c.req.query('endpoint') || undefined
  const service = getNotificationsService(c)

  const status = await service.getStatus(user.id, endpoint)
  return c.json(status, 200)
})

export const PUSH_SUBSCRIBE_RATE_LIMIT_MAX_ATTEMPTS = 20
export const PUSH_SUBSCRIBE_RATE_LIMIT_WINDOW_SECONDS = 15 * 60

// POST /api/notifications/subscribe
notificationsRouter.post(
  '/subscribe',
  authMiddleware,
  jsonValidator(PushSubscriptionInputSchema),
  async (c) => {
    const user = c.get('user')
    const input = c.req.valid('json')
    const db: DbClient = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)

    const rateLimit = await consumeRateLimit(db, {
      identifier: `push:subscribe:${user.id}`,
      maxAttempts: PUSH_SUBSCRIBE_RATE_LIMIT_MAX_ATTEMPTS,
      windowSeconds: PUSH_SUBSCRIBE_RATE_LIMIT_WINDOW_SECONDS,
      lockoutSeconds: PUSH_SUBSCRIBE_RATE_LIMIT_WINDOW_SECONDS,
    })
    if (!rateLimit.allowed) {
      return c.json(
        { error: 'Demasiados cambios de suscripción. Intenta de nuevo en unos minutos.' },
        429,
        {
          'Retry-After': String(
            rateLimit.retryAfterSeconds ?? PUSH_SUBSCRIBE_RATE_LIMIT_WINDOW_SECONDS
          ),
        }
      )
    }

    const service = getNotificationsService(c)

    try {
      const result = await service.subscribe(user.id, input)
      return c.json(result, 200)
    } catch (error) {
      if (error instanceof NotificationValidationError) {
        return c.json({ error: error.message }, 400)
      }
      throw error
    }
  }
)

// DELETE /api/notifications/subscribe
notificationsRouter.delete(
  '/subscribe',
  authMiddleware,
  jsonValidator(UnsubscribePushInputSchema),
  async (c) => {
    const user = c.get('user')
    const input = c.req.valid('json')
    const service = getNotificationsService(c)

    const result = await service.unsubscribe(user.id, input.endpoint)
    return c.json(result, 200)
  }
)

export const PUSH_TEST_RATE_LIMIT_MAX_ATTEMPTS = 5
export const PUSH_TEST_RATE_LIMIT_WINDOW_SECONDS = 5 * 60

// POST /api/notifications/test
notificationsRouter.post(
  '/test',
  authMiddleware,
  jsonValidator(TestPushInputSchema),
  async (c) => {
    const user = c.get('user')
    const input = c.req.valid('json')
    const db: DbClient = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)

    const rateLimit = await consumeRateLimit(db, {
      identifier: `push:test:${user.id}`,
      maxAttempts: PUSH_TEST_RATE_LIMIT_MAX_ATTEMPTS,
      windowSeconds: PUSH_TEST_RATE_LIMIT_WINDOW_SECONDS,
      lockoutSeconds: PUSH_TEST_RATE_LIMIT_WINDOW_SECONDS,
    })
    if (!rateLimit.allowed) {
      return c.json(
        { error: 'Demasiados envíos de prueba. Intenta de nuevo en unos minutos.' },
        429,
        { 'Retry-After': String(rateLimit.retryAfterSeconds ?? PUSH_TEST_RATE_LIMIT_WINDOW_SECONDS) }
      )
    }

    const service = getNotificationsService(c)

    try {
      const { response, task } = await service.prepareTestPush(user.id, input)
      if (task) {
        await dispatchRealtimeTask(c, task)
      }
      return c.json(response, 200)
    } catch (error) {
      if (error instanceof NotificationNotFoundError) {
        return c.json({ error: error.message }, 404)
      }
      throw error
    }
  }
)
