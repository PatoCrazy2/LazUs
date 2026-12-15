import { and, desc, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { SendAffectionInputSchema } from '../../../shared'
import { getDb, type DbClient } from '../../db'
import { jsonValidator } from '../../lib/validation'
import { affectionEvents, coupleMembers, couples, idempotencyKeys } from '../../db/schema'
import { authMiddleware, type AuthContextVariables } from '../auth/auth.middleware'
import {
  createNotificationsService,
  type VapidEnvBindings,
} from '../notifications/notifications.service'
import { createRealtimePublisher, dispatchRealtimeTask } from '../realtime/realtime.publisher'

export const AFFECTION_COOLDOWN_MS = 10_000
export const AFFECTION_PUSH_THROTTLE_MS = 60_000

export const affectionRouter = new Hono<{
  Bindings: VapidEnvBindings & {
    DATABASE_URL?: string
    ENVIRONMENT?: string
    COUPLE_ROOM?: DurableObjectNamespace
  }
  Variables: AuthContextVariables & { db: DbClient }
}>()

// POST /api/affection
// Toque de cariño originado por NFC o interacción rápida (Idempotente + Cooldown 10s + Push Throttle 60s)
affectionRouter.post(
  '/',
  authMiddleware,
  jsonValidator(SendAffectionInputSchema),
  async (c) => {
    const user = c.get('user')
    const data = c.req.valid('json')
    const db: DbClient = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)

    const [membership] = await db
      .select({
        coupleId: couples.id,
      })
      .from(coupleMembers)
      .innerJoin(couples, eq(coupleMembers.coupleId, couples.id))
      .where(and(eq(coupleMembers.userId, user.id), eq(couples.status, 'active')))
      .limit(1)

    if (!membership) {
      return c.json(
        { error: 'Debes tener una pareja vinculada activa para enviar un toque de afecto' },
        403
      )
    }

    const txResult = await db.transaction(async (tx) => {
      // 1. Bloqueo pesimista sobre la pareja para serializar cooldown (10s), push throttle (60s) e idempotencia
      await tx.execute(sql`SELECT id FROM ${couples} WHERE id = ${membership.coupleId} FOR UPDATE`)

      // 2. Comprobar llave de idempotencia DESPUÉS del bloqueo, validando userId, operationType y recurso
      const expectedResourceId = `${membership.coupleId}:${data.event_type}`
      const [existingKey] = await tx
        .select({
          userId: idempotencyKeys.userId,
          operationType: idempotencyKeys.operationType,
          resourceId: idempotencyKeys.resourceId,
          responseBody: idempotencyKeys.responseBody,
        })
        .from(idempotencyKeys)
        .where(eq(idempotencyKeys.key, data.client_mutation_id))
        .limit(1)

      if (existingKey) {
        if (existingKey.userId !== user.id) {
          return {
            status: 'idempotency_conflict' as const,
            statusCode: 403 as const,
            error: 'La llave de idempotencia no pertenece a este usuario',
          }
        }
        if (existingKey.operationType !== 'SEND_AFFECTION') {
          return {
            status: 'idempotency_conflict' as const,
            statusCode: 409 as const,
            error: 'La llave de idempotencia ya fue utilizada en otra operación',
          }
        }
        const storedBody = existingKey.responseBody as Record<string, unknown> | null
        const storedResourceId =
          existingKey.resourceId ??
          (typeof storedBody?.event_type === 'string'
            ? `${membership.coupleId}:${storedBody.event_type}`
            : null)
        if (storedResourceId !== expectedResourceId) {
          return {
            status: 'idempotency_conflict' as const,
            statusCode: 409 as const,
            error: 'La llave de idempotencia ya fue utilizada para otro recurso',
          }
        }
        return {
          status: 'replay' as const,
          responseBody: storedBody as Record<string, unknown>,
        }
      }

      const [lastEvent] = await tx
        .select({
          createdAt: affectionEvents.createdAt,
        })
        .from(affectionEvents)
        .where(
          and(
            eq(affectionEvents.coupleId, membership.coupleId),
            eq(affectionEvents.senderUserId, user.id)
          )
        )
        .orderBy(desc(affectionEvents.createdAt))
        .limit(1)

      const nowMs = Date.now()
      const elapsedMs = lastEvent ? nowMs - lastEvent.createdAt.getTime() : Number.POSITIVE_INFINITY

      if (elapsedMs < AFFECTION_COOLDOWN_MS) {
        const retryAfterSeconds = Math.max(1, Math.ceil((AFFECTION_COOLDOWN_MS - elapsedMs) / 1000))
        return {
          status: 'rate_limited' as const,
          retryAfterSeconds,
        }
      }

      const shouldSendPush = elapsedMs >= AFFECTION_PUSH_THROTTLE_MS

      const [inserted] = await tx
        .insert(affectionEvents)
        .values({
          coupleId: membership.coupleId,
          senderUserId: user.id,
          eventType: data.event_type,
        })
        .returning({
          id: affectionEvents.id,
          createdAt: affectionEvents.createdAt,
        })

      const responseBody = {
        status: 'success',
        affection_id: inserted.id,
        client_mutation_id: data.client_mutation_id,
        event_type: data.event_type,
        created_at: inserted.createdAt.toISOString(),
        message: 'Toque de afecto registrado.',
      }

      await tx.insert(idempotencyKeys).values({
        key: data.client_mutation_id,
        userId: user.id,
        operationType: 'SEND_AFFECTION',
        resourceId: expectedResourceId,
        responseCode: 200,
        responseBody,
      })

      return {
        status: 'created' as const,
        responseBody,
        createdAt: inserted.createdAt.toISOString(),
        shouldSendPush,
      }
    })

    if (txResult.status === 'idempotency_conflict') {
      return c.json({ error: txResult.error }, txResult.statusCode)
    }

    if (txResult.status === 'rate_limited') {
      c.header('Retry-After', String(txResult.retryAfterSeconds))
      return c.json(
        {
          error: 'Espera unos segundos antes de enviar otro latido',
          retry_after_seconds: txResult.retryAfterSeconds,
        },
        429
      )
    }

    if (txResult.status === 'created') {
      const publisher = createRealtimePublisher(c.env?.COUPLE_ROOM)
      const tasks: Promise<unknown>[] = [
        publisher.publish({
          coupleId: membership.coupleId,
          audience: 'partner_only',
          excludeUserId: user.id,
          event: {
            type: 'affection_received',
            senderUserId: user.id,
            eventType: data.event_type,
            timestamp: txResult.createdAt ?? new Date().toISOString(),
          },
        }),
      ]

      if (txResult.shouldSendPush) {
        const notificationsService = createNotificationsService(db, c.env)
        tasks.push(notificationsService.notifyPartnerAffection(membership.coupleId, user.id))
      }

      await dispatchRealtimeTask(c, Promise.allSettled(tasks))
    }

    return c.json(txResult.responseBody, 200)
  }
)
