import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { deleteCookie, setCookie } from 'hono/cookie'
import {
  ForgotPasswordInputSchema,
  LoginInputSchema,
  RegisterInputSchema,
  ResendVerificationInputSchema,
  ResetPasswordInputSchema,
  SetPasswordInputSchema,
  UpdateProfileInputSchema,
  VerifyEmailInputSchema,
} from '../../../shared'
import { getDb } from '../../db'
import { authMiddleware, SESSION_COOKIE_NAME, type AuthContextVariables } from './auth.middleware'
import { AuthService, type AuthServiceEnv } from './auth.service'
import { dispatchRealtimeTask } from '../realtime/realtime.publisher'

export const authRouter = new Hono<{
  Bindings: AuthServiceEnv & { DATABASE_URL?: string; ENVIRONMENT?: string }
  Variables: AuthContextVariables
}>()

function getClientIp(c: any): string {
  return (
    c.req.header('cf-connecting-ip') ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    '127.0.0.1'
  )
}

function setSessionCookie(c: any, token: string, expiresAt: Date) {
  const isSecure =
    c.req.url.startsWith('https://') ||
    c.env?.ENVIRONMENT === 'production' ||
    process.env.NODE_ENV === 'production'

  setCookie(c, SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    secure: isSecure,
    sameSite: 'Lax',
    expires: expiresAt,
    maxAge: Math.floor((expiresAt.getTime() - Date.now()) / 1000),
  })
}

function getAuthService(c: any): AuthService {
  const db = c.get('db') || getDb(c.env?.DATABASE_URL || process.env.DATABASE_URL)
  return new AuthService(db, (task) => dispatchRealtimeTask(c, task))
}

function getAuthEnv(c: any): AuthServiceEnv {
  return {
    AUTH_SECRET: c.env?.AUTH_SECRET || process.env.AUTH_SECRET,
    GOOGLE_CLIENT_ID: c.env?.GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: c.env?.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET,
    RESEND_API_KEY: c.env?.RESEND_API_KEY || process.env.RESEND_API_KEY,
    RESEND_FROM_EMAIL: c.env?.RESEND_FROM_EMAIL || process.env.RESEND_FROM_EMAIL,
    APP_BASE_URL: c.env?.APP_BASE_URL || process.env.APP_BASE_URL,
    ENVIRONMENT: c.env?.ENVIRONMENT || process.env.ENVIRONMENT,
    TURNSTILE_SECRET_KEY: c.env?.TURNSTILE_SECRET_KEY || process.env.TURNSTILE_SECRET_KEY,
  }
}

function buildGoogleRedirectUri(c: any, env: AuthServiceEnv): string {
  const baseUrl = env.APP_BASE_URL || c.req.url
  return new URL('/api/auth/google/callback', baseUrl).toString()
}

function sanitizeReturnTo(path?: string | null): string | undefined {
  if (!path || !path.startsWith('/') || path.startsWith('//')) {
    return undefined
  }
  return path
}

function buildAppRedirectUrl(env: AuthServiceEnv, path: string): string {
  if (env.APP_BASE_URL) {
    return `${env.APP_BASE_URL.replace(/\/$/, '')}${path}`
  }
  return path
}

function prefersHtml(c: any): boolean {
  const accept = c.req.header('accept') || ''
  return accept.includes('text/html')
}

// 1. POST /api/auth/register
authRouter.post('/register', zValidator('json', RegisterInputSchema), async (c) => {
  const input = c.req.valid('json')
  const ip = getClientIp(c)
  const service = getAuthService(c)
  const env = getAuthEnv(c)

  try {
    const result = await service.register(input, ip, env)
    setSessionCookie(c, result.sessionToken, result.sessionExpiresAt)
    return c.json({ user: result.user }, 201)
  } catch (error: any) {
    const status = error.status || 500
    const headers: Record<string, string> = {}
    if (error.retryAfter) {
      headers['Retry-After'] = String(error.retryAfter)
    }
    return c.json({ error: error.message }, status, headers)
  }
})

// 2. POST /api/auth/login
authRouter.post('/login', zValidator('json', LoginInputSchema), async (c) => {
  const input = c.req.valid('json')
  const ip = getClientIp(c)
  const service = getAuthService(c)

  try {
    const result = await service.login(input, ip)
    setSessionCookie(c, result.sessionToken, result.sessionExpiresAt)
    return c.json({ user: result.user }, 200)
  } catch (error: any) {
    const status = error.status || 500
    const headers: Record<string, string> = {}
    if (error.retryAfter) {
      headers['Retry-After'] = String(error.retryAfter)
    }
    return c.json({ error: error.message }, status, headers)
  }
})

// 3. POST /api/auth/logout
authRouter.post('/logout', authMiddleware, async (c) => {
  const rawToken = c.get('rawSessionToken')
  const service = getAuthService(c)

  await service.logout(rawToken)
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' })

  return c.json({ message: 'Sesión cerrada correctamente' }, 200)
})

// 4. GET /api/auth/me (Zero-Leak)
authRouter.get('/me', authMiddleware, async (c) => {
  const user = c.get('user')
  return c.json({ user }, 200)
})

// 4b. PATCH /api/auth/profile (Actualizar nombre visible)
authRouter.patch('/profile', authMiddleware, zValidator('json', UpdateProfileInputSchema), async (c) => {
  const input = c.req.valid('json')
  const user = c.get('user')
  const service = getAuthService(c)

  try {
    const updatedUser = await service.updateProfile(user.id, input)
    return c.json({ user: updatedUser }, 200)
  } catch (error: any) {
    const status = error.status || 400
    return c.json({ error: error.message }, status)
  }
})

// 5. POST /api/auth/verify-email (Anti-Prefetch con Referrer-Policy: no-referrer)
authRouter.post('/verify-email', zValidator('json', VerifyEmailInputSchema), async (c) => {
  const { token } = c.req.valid('json')
  const service = getAuthService(c)

  try {
    const result = await service.verifyEmail(token)
    c.header('Referrer-Policy', 'no-referrer')
    return c.json(result, 200)
  } catch (error: any) {
    c.header('Referrer-Policy', 'no-referrer')
    const status = error.status || 400
    return c.json({ error: error.message }, status)
  }
})

// 6. POST /api/auth/resend-verification
authRouter.post('/resend-verification', zValidator('json', ResendVerificationInputSchema), async (c) => {
  const { email } = c.req.valid('json')
  const ip = getClientIp(c)
  const service = getAuthService(c)
  const env = getAuthEnv(c)

  try {
    const result = await service.resendVerification(email, ip, env)
    return c.json(result, 200)
  } catch (error: any) {
    const status = error.status || 400
    const headers: Record<string, string> = {}
    if (error.retryAfter) {
      headers['Retry-After'] = String(error.retryAfter)
    }
    return c.json({ error: error.message }, status, headers)
  }
})

// 7. POST /api/auth/forgot-password
authRouter.post('/forgot-password', zValidator('json', ForgotPasswordInputSchema), async (c) => {
  const { email, turnstileToken } = c.req.valid('json')
  const ip = getClientIp(c)
  const service = getAuthService(c)
  const env = getAuthEnv(c)

  try {
    const result = await service.forgotPassword(email, ip, env, turnstileToken)
    return c.json(result, 200)
  } catch (error: any) {
    const status = error.status || 400
    const headers: Record<string, string> = {}
    if (error.retryAfter) {
      headers['Retry-After'] = String(error.retryAfter)
    }
    return c.json({ error: error.message }, status, headers)
  }
})

// 8. POST /api/auth/reset-password (Orden estricto y emisión de nueva sesión)
authRouter.post('/reset-password', zValidator('json', ResetPasswordInputSchema), async (c) => {
  const input = c.req.valid('json')
  const service = getAuthService(c)

  try {
    const result = await service.resetPassword(input)
    setSessionCookie(c, result.sessionToken, result.sessionExpiresAt)
    return c.json({ user: result.user, message: 'Contraseña restablecida exitosamente' }, 200)
  } catch (error: any) {
    const status = error.status || 400
    return c.json({ error: error.message }, status)
  }
})

// 9. POST /api/auth/set-password (Protegido por authMiddleware)
authRouter.post('/set-password', authMiddleware, zValidator('json', SetPasswordInputSchema), async (c) => {
  const input = c.req.valid('json')
  const user = c.get('user')
  const sessionId = c.get('sessionId')
  const service = getAuthService(c)

  try {
    const result = await service.setPassword(user.id, input, sessionId)
    return c.json(result, 200)
  } catch (error: any) {
    const status = error.status || 400
    return c.json({ error: error.message }, status)
  }
})

// 10. GET /api/auth/google (Inicia flujo PKCE + HMAC state)
authRouter.get('/google', async (c) => {
  const service = getAuthService(c)
  const env = getAuthEnv(c)
  const redirectUri = buildGoogleRedirectUri(c, env)
  const returnTo = sanitizeReturnTo(c.req.query('redirect'))

  try {
    const { authUrl } = await service.getGoogleAuthUrl(env, redirectUri, returnTo)
    return c.redirect(authUrl)
  } catch (error: any) {
    if (prefersHtml(c)) {
      const code = error.oauthCode || 'not_configured'
      return c.redirect(buildAppRedirectUrl(env, `/login?oauth_error=${encodeURIComponent(code)}`))
    }
    const status = error.status || 500
    return c.json({ error: error.message }, status)
  }
})

// 11. GET /api/auth/google/callback (Callback OAuth, squatting prevention y emisión de sesión)
authRouter.get('/google/callback', async (c) => {
  const env = getAuthEnv(c)
  const oauthError = c.req.query('error')

  if (oauthError) {
    const mappedError = oauthError === 'access_denied' ? 'cancelled' : 'failed'
    return c.redirect(buildAppRedirectUrl(env, `/login?oauth_error=${mappedError}`))
  }

  const code = c.req.query('code')
  const state = c.req.query('state')

  if (!code || !state) {
    if (prefersHtml(c)) {
      return c.redirect(buildAppRedirectUrl(env, '/login?oauth_error=failed'))
    }
    return c.json({ error: 'Faltan parámetros de autorización code o state' }, 400)
  }

  const service = getAuthService(c)
  const redirectUri = buildGoogleRedirectUri(c, env)

  try {
    const result = await service.handleGoogleCallback(code, state, redirectUri, env)
    setSessionCookie(c, result.sessionToken, result.sessionExpiresAt)

    // Redirección a la aplicación cliente (respetando returnTo seguro si existe)
    const safeReturnTo = sanitizeReturnTo(result.returnTo)
    const appUrl = buildAppRedirectUrl(env, safeReturnTo || '/')
    return c.redirect(appUrl)
  } catch (error: any) {
    if (prefersHtml(c)) {
      const errorCode = error.oauthCode || 'failed'
      return c.redirect(buildAppRedirectUrl(env, `/login?oauth_error=${encodeURIComponent(errorCode)}`))
    }
    const status = error.status || 400
    return c.json({ error: error.message }, status)
  }
})
