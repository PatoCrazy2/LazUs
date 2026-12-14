import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { HTTPException } from 'hono/http-exception'
import { sql } from 'drizzle-orm'
import { createRequestDb, getDb, type DbClient } from './db'
import { activitiesRouter } from './features/activities/activities.routes'
import { affectionRouter } from './features/affection/affection.routes'
import { authRouter } from './features/auth/auth.routes'
import { coupleRouter } from './features/couple/couple.routes'
import { mediaRouter } from './features/media/media.routes'
import { segmentationAssetsRouter } from './features/media/segmentation-assets.routes'
import { MediaService } from './features/media/media.service'
import { createMediaSigner } from './features/media/r2.signer'
import { notificationsRouter } from './features/notifications/notifications.routes'
import { createNotificationsService } from './features/notifications/notifications.service'
import { realtimeRouter } from './features/realtime/realtime.routes'
import { AuthService } from './features/auth/auth.service'

export { CoupleDurableObject } from './features/realtime/couple.durable-object'

export type Bindings = {
  ENVIRONMENT?: string
  ASSETS?: Fetcher
  COUPLE_ROOM?: DurableObjectNamespace
  MEDIA_BUCKET?: R2Bucket
  HYPERDRIVE?: { connectionString: string }
  DATABASE_URL?: string
  AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  RESEND_API_KEY?: string
  RESEND_FROM_EMAIL?: string
  APP_BASE_URL?: string
  R2_ACCOUNT_ID?: string
  R2_BUCKET_NAME?: string
  R2_ACCESS_KEY_ID?: string
  R2_SECRET_ACCESS_KEY?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
  TURNSTILE_SECRET_KEY?: string
}

type AppVariables = {
  db: DbClient
  registerBackgroundTask?: (task: Promise<unknown>) => void
}

const app = new Hono<{ Bindings: Bindings; Variables: AppVariables }>()

function isProductionEnv(env?: Pick<Bindings, 'ENVIRONMENT'>): boolean {
  const value = (
    env?.ENVIRONMENT ||
    process.env.ENVIRONMENT ||
    process.env.NODE_ENV ||
    'development'
  )
    .toLowerCase()
    .trim()
  return value === 'production'
}

function parseOrigin(raw?: string): string | null {
  if (!raw) return null
  try {
    return new URL(raw).origin
  } catch {
    return null
  }
}

function isLocalDevOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  } catch {
    return false
  }
}

function resolveAllowedCorsOrigin(
  requestOrigin: string,
  env?: Pick<Bindings, 'ENVIRONMENT' | 'APP_BASE_URL'>
): string | null {
  if (!requestOrigin) return null

  const configuredOrigin = parseOrigin(env?.APP_BASE_URL || process.env.APP_BASE_URL)
  if (configuredOrigin && requestOrigin === configuredOrigin) {
    return requestOrigin
  }

  if (isProductionEnv(env)) {
    return null
  }

  if (isLocalDevOrigin(requestOrigin)) {
    return requestOrigin
  }

  return null
}

// Middleware global de cabeceras HTTP de seguridad (respeta WebSockets 101 y assets)
app.use('*', async (c, next) => {
  await next()
  if (c.res.status === 101) {
    return
  }
  const setIfMissing = (name: string, value: string) => {
    if (!c.res.headers.has(name)) {
      c.header(name, value)
    }
  }
  setIfMissing('X-Content-Type-Options', 'nosniff')
  setIfMissing('X-Frame-Options', 'DENY')
  setIfMissing('Referrer-Policy', 'strict-origin-when-cross-origin')
  setIfMissing('Permissions-Policy', 'geolocation=(), payment=(), usb=()')
  setIfMissing('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  if (isProductionEnv(c.env)) {
    setIfMissing('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
})

// Middleware de logs técnico sin PII (nunca registra query strings, tokens, captions ni media_key)
app.use('*', async (c, next) => {
  const startedAt = Date.now()
  await next()
  const latencyMs = Date.now() - startedAt
  console.info(`[HTTP] ${c.req.method} ${c.req.path} ${c.res.status} ${latencyMs}ms`)
})
app.use('/api/*', async (c, next) => {
  const dbUrl =
    c.env?.HYPERDRIVE?.connectionString ||
    c.env?.DATABASE_URL ||
    process.env.DATABASE_URL
  const { db, close } = createRequestDb(dbUrl)
  const backgroundTasks: Promise<unknown>[] = []
  c.set('db', db)
  c.set('registerBackgroundTask', (task: Promise<unknown>) => {
    backgroundTasks.push(task)
  })
  try {
    await next()
  } finally {
    const closeAfterBackground = async () => {
      if (backgroundTasks.length > 0) {
        await Promise.allSettled(backgroundTasks)
      }
      await close()
    }

    let scheduledInCtx = false
    try {
      const executionCtx = c.executionCtx
      if (executionCtx?.waitUntil) {
        executionCtx.waitUntil(closeAfterBackground())
        scheduledInCtx = true
      }
    } catch {
      // En entornos sin ExecutionContext (ej. Vitest app.request) se cierra inline
    }
    if (!scheduledInCtx) {
      await closeAfterBackground()
    }
  }
})
app.use(
  '/api/*',
  cors({
    origin: (origin, c) => resolveAllowedCorsOrigin(origin, c.env),
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  })
)
// Evitar caché HTTP implícito en rutas dinámicas de API (preserva Cache-Control explícito en assets inmutables)
app.use('/api/*', async (c, next) => {
  await next()
  if (!c.res.headers.has('Cache-Control')) {
    c.header('Cache-Control', 'no-store')
  }
})
app.onError((err, c) => {
  if (err instanceof HTTPException) {
    const message =
      err.status === 400 && err.message.toLowerCase().includes('malformed json')
        ? 'Cuerpo JSON mal formado'
        : err.message || 'Solicitud inválida'
    return c.json({ error: message }, err.status)
  }

  const isProd = isProductionEnv(c.env)
  const pgCode = (err as { cause?: { code?: string }; code?: string }).cause?.code ??
    (err as { code?: string }).code
  console.error('[Hono Error]', {
    name: err.name,
    path: c.req.path,
    method: c.req.method,
    code: pgCode,
    ...(isProd ? {} : { message: err.message }),
  })
  if (isProd) {
    return c.json({ error: 'Error interno del servidor' }, 500)
  }
  const cause = (err as any).cause
  return c.json(
    {
      error: err.message,
      name: err.name,
      cause: cause ? (cause.message || String(cause)) : undefined,
      stack: err.stack,
    },
    500
  )
})

// Base API healthcheck endpoint con verificación real de PostgreSQL
app.get('/api/health', async (c) => {
  try {
    const db = c.get('db')
    
    // Consulta SQL real ejecutada contra PostgreSQL en Docker
    const result = await db.execute(sql`SELECT 1 as connected`)
    const row = result.rows[0] as { connected: number } | undefined

    return c.json({
      status: 'healthy',
      database: 'connected',
      db_check: row ?? { connected: 1 },
      timestamp: new Date().toISOString(),
      runtime: 'Cloudflare Workers (Hono)',
      environment: c.env?.ENVIRONMENT || 'development',
    })
  } catch (error) {
    console.error('[Health Error]', {
      name: error instanceof Error ? error.name : 'UnknownError',
      message: error instanceof Error ? error.message : String(error),
    })
    if (isProductionEnv(c.env)) {
      return c.json(
        {
          status: 'error',
          database: 'disconnected',
          timestamp: new Date().toISOString(),
        },
        500
      )
    }
    return c.json(
      {
        status: 'error',
        database: 'disconnected',
        error: error instanceof Error ? error.message : String(error),
        cause: (error as any)?.cause?.message || String((error as any)?.cause),
        timestamp: new Date().toISOString(),
      },
      500
    )
  }
})

// Rutas modulares por Features
app.route('/api/auth', authRouter)
app.route('/api/couple', coupleRouter)
app.route('/api/activities', activitiesRouter)
app.route('/api/affection', affectionRouter)
app.route('/api/realtime', realtimeRouter)
app.route('/api/media', mediaRouter)
app.route('/api/assets/segmentation', segmentationAssetsRouter)
app.route('/api/notifications', notificationsRouter)

// Handler de Cloudflare Cron Trigger (§2.6) para limpieza nocturna (0 4 * * *) y aviso diario de actividad (0 * * * *)
export const scheduledHandler = async (event: any, env: Bindings, _ctx?: any) => {
  const dbUrl = env?.HYPERDRIVE?.connectionString || env?.DATABASE_URL || process.env.DATABASE_URL
  const db = getDb(dbUrl)

  if (event?.cron === '0 * * * *') {
    const scheduledNow = event?.scheduledTime ? new Date(event.scheduledTime) : new Date()
    const notificationsService = createNotificationsService(db, env)
    const dailySummary = await notificationsService.notifyDailyActivityAvailable(scheduledNow)
    console.info('[Scheduled] Aviso diario de actividad ejecutado:', dailySummary)
    return dailySummary
  }

  const authService = new AuthService(db)
  const result = await authService.cleanupExpiredAuthData()
  console.info('[Scheduled] Limpieza periódica de auth ejecutada:', result)

  try {
    const mediaService = new MediaService(db, createMediaSigner(env))
    const collageResult = await mediaService.compileAllCouplesWeeklyCollages()
    console.info('[Scheduled] Compilación de collages semanales ejecutada:', collageResult)

    if (env?.MEDIA_BUCKET) {
      const orphanResult = await mediaService.cleanupOrphanedR2Objects(env.MEDIA_BUCKET)
      console.info('[Scheduled] Limpieza de objetos R2 huérfanos ejecutada:', orphanResult)
    }
  } catch (error) {
    console.error('[Scheduled] Error en tareas periódicas de media:', error)
  }

  return result
}

;(app as any).scheduled = scheduledHandler

export { app }
export default app

