import { sql } from 'drizzle-orm'
import type { DbClient } from '../db'
import { loginAttempts } from '../db/schema'

export interface ConsumeRateLimitOptions {
  /** Clave única con prefijo de dominio, p. ej. `media:upload:<coupleId>` */
  identifier: string
  /** Número máximo de solicitudes permitidas dentro de la ventana */
  maxAttempts: number
  /** Duración de la ventana de conteo en segundos */
  windowSeconds: number
  /** Duración del bloqueo en segundos al exceder maxAttempts (por defecto = windowSeconds) */
  lockoutSeconds?: number
  /** Fecha de referencia para pruebas deterministas */
  now?: Date
}

export interface ConsumeRateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds?: number
}

/**
 * Consume una unidad del bucket de rate limit en PostgreSQL reutilizando la tabla
 * existente `login_attempts` (purgada diariamente por el cron `cleanupExpiredAuthData`).
 *
 * Operación atómica (1 sola consulta SQL `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`)
 * compatible con Cloudflare Workers + Hyperdrive dentro del tier $0/mes.
 */
export async function consumeRateLimit(
  db: DbClient,
  options: ConsumeRateLimitOptions
): Promise<ConsumeRateLimitResult> {
  const { identifier, maxAttempts, windowSeconds } = options
  const lockoutSeconds = options.lockoutSeconds ?? windowSeconds

  if (!identifier || identifier.length > 255) {
    throw new RangeError('Identificador de rate limit inválido')
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError('maxAttempts debe ser un entero positivo')
  }
  if (!Number.isInteger(windowSeconds) || windowSeconds < 1) {
    throw new RangeError('windowSeconds debe ser un entero positivo')
  }
  if (!Number.isInteger(lockoutSeconds) || lockoutSeconds < 1) {
    throw new RangeError('lockoutSeconds debe ser un entero positivo')
  }

  const now = options.now ?? new Date()
  const nowIso = now.toISOString()
  const windowStartIso = new Date(now.getTime() - windowSeconds * 1000).toISOString()
  const lockoutUntil = new Date(now.getTime() + lockoutSeconds * 1000)
  const lockoutUntilIso = lockoutUntil.toISOString()
  const initialLockedUntil = maxAttempts <= 1 ? lockoutUntil : null
  const initialLockedUntilSql = initialLockedUntil
    ? sql`${initialLockedUntil.toISOString()}::timestamptz`
    : sql`NULL`

  const [row] = await db
    .insert(loginAttempts)
    .values({
      identifier,
      attemptCount: 1,
      lockedUntil: initialLockedUntil,
      lastAttemptAt: now,
    })
    .onConflictDoUpdate({
      target: loginAttempts.identifier,
      set: {
        attemptCount: sql`CASE
          WHEN ${loginAttempts.lockedUntil} IS NOT NULL AND ${loginAttempts.lockedUntil} > ${nowIso}::timestamptz
            THEN ${loginAttempts.attemptCount} + 1
          WHEN (${loginAttempts.lockedUntil} IS NOT NULL AND ${loginAttempts.lockedUntil} <= ${nowIso}::timestamptz)
            OR (${loginAttempts.lockedUntil} IS NULL AND ${loginAttempts.lastAttemptAt} < ${windowStartIso}::timestamptz)
            THEN 1
          ELSE ${loginAttempts.attemptCount} + 1
        END`,
        lockedUntil: sql`CASE
          WHEN ${loginAttempts.lockedUntil} IS NOT NULL AND ${loginAttempts.lockedUntil} > ${nowIso}::timestamptz
            THEN ${loginAttempts.lockedUntil}
          WHEN (${loginAttempts.lockedUntil} IS NOT NULL AND ${loginAttempts.lockedUntil} <= ${nowIso}::timestamptz)
            OR (${loginAttempts.lockedUntil} IS NULL AND ${loginAttempts.lastAttemptAt} < ${windowStartIso}::timestamptz)
            THEN ${initialLockedUntilSql}
          WHEN ${loginAttempts.attemptCount} + 1 >= ${maxAttempts}
            THEN ${lockoutUntilIso}::timestamptz
          ELSE NULL
        END`,
        lastAttemptAt: sql`CASE
          WHEN ${loginAttempts.lockedUntil} IS NOT NULL AND ${loginAttempts.lockedUntil} > ${nowIso}::timestamptz
            THEN ${loginAttempts.lastAttemptAt}
          WHEN (${loginAttempts.lockedUntil} IS NOT NULL AND ${loginAttempts.lockedUntil} <= ${nowIso}::timestamptz)
            OR (${loginAttempts.lockedUntil} IS NULL AND ${loginAttempts.lastAttemptAt} < ${windowStartIso}::timestamptz)
            THEN ${nowIso}::timestamptz
          ELSE ${loginAttempts.lastAttemptAt}
        END`,
      },
    })
    .returning({
      attemptCount: loginAttempts.attemptCount,
      lockedUntil: loginAttempts.lockedUntil,
    })

  const attemptCount = row?.attemptCount ?? 1
  if (attemptCount > maxAttempts) {
    const lockedUntilDate = row?.lockedUntil
    const retryAfterSeconds =
      lockedUntilDate && lockedUntilDate > now
        ? Math.max(1, Math.ceil((lockedUntilDate.getTime() - now.getTime()) / 1000))
        : lockoutSeconds
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - attemptCount),
  }
}

/**
 * Extrae la IP de cliente de forma centralizada en Cloudflare Workers y proxies locales.
 * Orden de prioridad: `cf-connecting-ip` -> primer salto de `x-forwarded-for` -> `x-real-ip` -> `127.0.0.1`.
 */
export function getClientIp(c: {
  req: { header: (name: string) => string | undefined }
}): string {
  const cfIp = c.req.header('cf-connecting-ip')?.trim()
  if (cfIp) return cfIp

  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded) return forwarded

  const realIp = c.req.header('x-real-ip')?.trim()
  if (realIp) return realIp

  return '127.0.0.1'
}
