import type { Context, Next } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { AuthUserDto } from '../../../shared'
import { getDb } from '../../db'
import { sha256Hash } from './auth.crypto'
import { AuthRepository } from './auth.repository'

export const SESSION_COOKIE_NAME = 'lazus_session'
export const SLIDING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000 // Si restan menos de 7 días
export const EXTENSION_TIME_MS = 30 * 24 * 60 * 60 * 1000 // Extender a 30 días
export const SESSION_ABSOLUTE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000 // Expiración absoluta máxima: 90 días

export interface AuthContextVariables {
  user: AuthUserDto
  sessionId: string
  rawSessionToken: string
}

export interface OptionalAuthContextVariables {
  user?: AuthUserDto
  sessionId?: string
  rawSessionToken?: string
}

function isSecureCookieRequest(c: Context): boolean {
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  return (
    c.req.url.startsWith('https://') ||
    forwardedProto === 'https' ||
    c.env?.ENVIRONMENT === 'production' ||
    process.env.NODE_ENV === 'production'
  )
}

async function resolveAndRefreshSession(
  c: Context,
  repo: AuthRepository,
  rawSessionToken: string
): Promise<{ userDto: AuthUserDto; sessionId: string } | null> {
  const sessionTokenHash = await sha256Hash(rawSessionToken)
  const sessionData = await repo.findSessionWithUser(sessionTokenHash)

  if (!sessionData) {
    return null
  }

  const { session, user } = sessionData
  const now = Date.now()
  const absoluteExpiresAtMs = session.createdAt.getTime() + SESSION_ABSOLUTE_MAX_AGE_MS

  // Expiración absoluta máxima (B5): impide renovación ilimitada sin reautenticación
  if (now >= absoluteExpiresAtMs) {
    await repo.deleteSession(session.id)
    return null
  }

  const remainingTime = session.expiresAt.getTime() - now

  // Sliding Expiration acotada por la expiración absoluta máxima
  if (remainingTime < SLIDING_WINDOW_MS) {
    const cappedExpiresAtMs = Math.min(now + EXTENSION_TIME_MS, absoluteExpiresAtMs)
    if (cappedExpiresAtMs > session.expiresAt.getTime()) {
      const newExpiresAt = new Date(cappedExpiresAtMs)
      await repo.touchSession(session.id, newExpiresAt)

      setCookie(c, SESSION_COOKIE_NAME, rawSessionToken, {
        path: '/',
        httpOnly: true,
        secure: isSecureCookieRequest(c),
        sameSite: 'Lax',
        maxAge: Math.max(1, Math.floor((cappedExpiresAtMs - now) / 1000)),
        expires: newExpiresAt,
      })
    }
  }

  const userDto: AuthUserDto = {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    emailVerified: user.emailVerified,
    hasPassword: Boolean(user.passwordHash),
    createdAt: user.createdAt?.toISOString(),
  }

  return { userDto, sessionId: session.id }
}

export async function authMiddleware(c: Context, next: Next) {
  const rawSessionToken = getCookie(c, SESSION_COOKIE_NAME)

  if (!rawSessionToken) {
    return c.json({ error: 'No autenticado' }, 401)
  }

  const db = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)
  const repo = new AuthRepository(db)

  const resolved = await resolveAndRefreshSession(c, repo, rawSessionToken)
  if (!resolved) {
    return c.json({ error: 'Sesión inválida o expirada' }, 401)
  }

  c.set('user', resolved.userDto)
  c.set('sessionId', resolved.sessionId)
  c.set('rawSessionToken', rawSessionToken)

  await next()
}

/**
 * Middleware de autenticación opcional:
 * Extrae y valida la sesión si existe la cookie, poblando c.get('user').
 * Si no hay cookie o la sesión es inválida/expirada, no rechaza con 401 y permite continuar como anónimo.
 */
export async function optionalAuthMiddleware(c: Context, next: Next) {
  const rawSessionToken = getCookie(c, SESSION_COOKIE_NAME)

  if (!rawSessionToken) {
    return await next()
  }

  try {
    const db = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)
    const repo = new AuthRepository(db)

    const resolved = await resolveAndRefreshSession(c, repo, rawSessionToken)
    if (resolved) {
      c.set('user', resolved.userDto)
      c.set('sessionId', resolved.sessionId)
      c.set('rawSessionToken', rawSessionToken)
    }
  } catch {
    // Si ocurre algún error en verificación opcional, continuamos anónimamente
  }

  await next()
}
