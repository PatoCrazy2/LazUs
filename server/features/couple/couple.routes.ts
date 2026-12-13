import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import {
  ClaimTagInputSchema,
  PairCoupleInputSchema,
  UpdateAnniversaryInputSchema,
} from '../../../shared'
import { getDb, type DbClient } from '../../db'
import { consumeRateLimit, getClientIp } from '../../lib/rate-limit'
import {
  authMiddleware,
  optionalAuthMiddleware,
  type AuthContextVariables,
  type OptionalAuthContextVariables,
} from '../auth/auth.middleware'
import { CoupleConflictError } from './couple.errors'
import { CoupleService } from './couple.service'
import {
  createNotificationsService,
  type VapidEnvBindings,
} from '../notifications/notifications.service'
import { createRealtimePublisher, dispatchRealtimeTask } from '../realtime/realtime.publisher'

function getCoupleService(c: any): CoupleService {
  const db = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)
  const publisher = createRealtimePublisher(c.env?.COUPLE_ROOM)
  const pushNotifier = createNotificationsService(db, c.env)
  return new CoupleService(
    db,
    publisher,
    (task) => dispatchRealtimeTask(c, task),
    pushNotifier
  )
}

export const coupleRouter = new Hono<{
  Bindings: VapidEnvBindings & {
    DATABASE_URL?: string
    ENVIRONMENT?: string
    COUPLE_ROOM?: DurableObjectNamespace
  }
  Variables: AuthContextVariables & OptionalAuthContextVariables & { db: DbClient }
}>()

export const COUPLE_RESOLVE_RATE_LIMIT_MAX_ATTEMPTS = 30
export const COUPLE_RESOLVE_RATE_LIMIT_WINDOW_SECONDS = 15 * 60

// 1. GET /api/couple/resolve/:identifier (Autenticación opcional)
coupleRouter.get('/resolve/:identifier', optionalAuthMiddleware, async (c) => {
  const identifier = c.req.param('identifier')
  if (!identifier) {
    return c.json({ error: 'Identificador requerido' }, 400)
  }

  const db: DbClient = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)
  const ip = getClientIp(c)
  const rateLimit = await consumeRateLimit(db, {
    identifier: `couple:resolve:${ip}`,
    maxAttempts: COUPLE_RESOLVE_RATE_LIMIT_MAX_ATTEMPTS,
    windowSeconds: COUPLE_RESOLVE_RATE_LIMIT_WINDOW_SECONDS,
    lockoutSeconds: COUPLE_RESOLVE_RATE_LIMIT_WINDOW_SECONDS,
  })
  if (!rateLimit.allowed) {
    return c.json(
      { error: 'Demasiadas consultas de códigos o pulseras. Intenta de nuevo en unos minutos.' },
      429,
      {
        'Retry-After': String(
          rateLimit.retryAfterSeconds ?? COUPLE_RESOLVE_RATE_LIMIT_WINDOW_SECONDS
        ),
      }
    )
  }

  const user = c.get('user')
  const service = getCoupleService(c)

  const result = await service.resolveIdentifier(identifier, user?.id)
  return c.json(result, 200)
})

// 2. POST /api/couple/claim-tag (Auth obligatorio)
coupleRouter.post(
  '/claim-tag',
  authMiddleware,
  zValidator('json', ClaimTagInputSchema),
  async (c) => {
    const user = c.get('user')
    if (!user) {
      return c.json({ error: 'No autenticado' }, 401)
    }

    const input = c.req.valid('json')
    const service = getCoupleService(c)

    try {
      await service.claimTag(user.id, input)
      return c.json(
        {
          status: 'success',
          message: 'Pulsera asignada exitosamente',
        },
        200
      )
    } catch (error: any) {
      return c.json(
        {
          error: error.message || 'Error al asignar la pulsera',
        },
        400
      )
    }
  }
)

// 3. POST /api/couple/pair (Auth obligatorio + Transacción Atómica con Idempotencia)
coupleRouter.post(
  '/pair',
  authMiddleware,
  zValidator('json', PairCoupleInputSchema),
  async (c) => {
    const user = c.get('user')
    if (!user) {
      return c.json({ error: 'No autenticado' }, 401)
    }

    const input = c.req.valid('json')
    const service = getCoupleService(c)

    try {
      const response = await service.pairCouple(user.id, input, user.displayName)
      return c.json(response, 200)
    } catch (error: any) {
      if (error instanceof CoupleConflictError) {
        return c.json({ error: error.message }, 409)
      }
      return c.json(
        {
          error: error.message || 'Error al vincular pareja',
        },
        400
      )
    }
  }
)

// 4. GET /api/couple/current (Auth obligatorio)
coupleRouter.get('/current', authMiddleware, async (c) => {
  const user = c.get('user')
  if (!user) {
    return c.json({ error: 'No autenticado' }, 401)
  }

  const service = getCoupleService(c)
  const result = await service.getCurrentCouple(user.id)
  return c.json(result, 200)
})

// 5. POST /api/couple/invite-code (Auth obligatorio)
coupleRouter.post('/invite-code', authMiddleware, async (c) => {
  const user = c.get('user')
  if (!user) {
    return c.json({ error: 'No autenticado' }, 401)
  }

  const service = getCoupleService(c)

  try {
    const result = await service.generateInviteCode(user.id)
    return c.json(result, 200)
  } catch (error: any) {
    if (error instanceof CoupleConflictError) {
      return c.json({ error: error.message }, 409)
    }
    return c.json(
      {
        error: error.message || 'Error al generar código de invitación',
      },
      400
    )
  }
})

// 6. PATCH /api/couple/anniversary (Auth obligatorio)
coupleRouter.patch(
  '/anniversary',
  authMiddleware,
  zValidator('json', UpdateAnniversaryInputSchema),
  async (c) => {
    const user = c.get('user')
    if (!user) {
      return c.json({ error: 'No autenticado' }, 401)
    }

    const input = c.req.valid('json')
    const service = getCoupleService(c)

    try {
      const result = await service.updateAnniversary(user.id, input)
      return c.json(result, 200)
    } catch (error: any) {
      const status = error.status || 400
      return c.json(
        {
          error: error.message || 'Error al actualizar la fecha de aniversario',
        },
        status
      )
    }
  }
)
