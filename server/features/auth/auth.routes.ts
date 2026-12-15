import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import {
  ForgotPasswordInputSchema,
  LoginInputSchema,
  RegisterInputSchema,
  ResendVerificationInputSchema,
  ResetPasswordInputSchema,
  sanitizeInternalRedirect,
  SetPasswordInputSchema,
  UpdateProfileInputSchema,
  VerifyEmailInputSchema,
} from '../../../shared'
import { getDb } from '../../db'
import { getClientIp } from '../../lib/rate-limit'
import { jsonValidator } from '../../lib/validation'
import { authMiddleware, SESSION_COOKIE_NAME, type AuthContextVariables } from './auth.middleware'
import { AuthService, type AuthServiceEnv } from './auth.service'
import { dispatchRealtimeTask } from '../realtime/realtime.publisher'

export const authRouter = new Hono<{
  Bindings: AuthServiceEnv & { DATABASE_URL?: string; ENVIRONMENT?: string }
  Variables: AuthContextVariables
}>()

export const OAUTH_STATE_COOKIE_NAME = 'lazus_oauth_state'
const OAUTH_STATE_COOKIE_PATH = '/api/auth/google/callback'

function isSecureCookieRequest(c: any): boolean {
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  return (
    c.req.url.startsWith('https://') ||
    forwardedProto === 'https' ||
    c.env?.ENVIRONMENT === 'production' ||
    process.env.NODE_ENV === 'production'
  )
}

function setSessionCookie(c: any, token: string, expiresAt: Date) {
  const isSecure = isSecureCookieRequest(c)

  setCookie(c, SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    secure: isSecure,
    sameSite: 'Lax',
    expires: expiresAt,
    maxAge: Math.floor((expiresAt.getTime() - Date.now()) / 1000),
  })
}

function clearSessionCookie(c: any) {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    secure: isSecureCookieRequest(c),
    sameSite: 'Lax',
  })
}

function setOAuthStateCookie(c: any, cookieValue: string, maxAgeSeconds: number) {
  setCookie(c, OAUTH_STATE_COOKIE_NAME, cookieValue, {
    path: OAUTH_STATE_COOKIE_PATH,
    httpOnly: true,
    secure: isSecureCookieRequest(c),
    sameSite: 'Lax',
    maxAge: maxAgeSeconds,
  })
}

function clearOAuthStateCookie(c: any) {
  deleteCookie(c, OAUTH_STATE_COOKIE_NAME, {
    path: OAUTH_STATE_COOKIE_PATH,
    httpOnly: true,
    secure: isSecureCookieRequest(c),
    sameSite: 'Lax',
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
  return sanitizeInternalRedirect(path)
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
authRouter.post('/register', jsonValidator(RegisterInputSchema), async (c) => {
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
authRouter.post('/login', jsonValidator(LoginInputSchema), async (c) => {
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
  clearSessionCookie(c)

  return c.json({ message: 'Sesión cerrada correctamente' }, 200)
})

// 4. GET /api/auth/me (Zero-Leak)
authRouter.get('/me', authMiddleware, async (c) => {
  const user = c.get('user')
  return c.json({ user }, 200)
})

// 4b. PATCH /api/auth/profile (Actualizar nombre visible)
authRouter.patch('/profile', authMiddleware, jsonValidator(UpdateProfileInputSchema), async (c) => {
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
authRouter.post('/verify-email', jsonValidator(VerifyEmailInputSchema), async (c) => {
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
authRouter.post('/resend-verification', jsonValidator(ResendVerificationInputSchema), async (c) => {
  const { email, turnstileToken } = c.req.valid('json')
  const ip = getClientIp(c)
  const service = getAuthService(c)
  const env = getAuthEnv(c)

  try {
    const result = await service.resendVerification(email, ip, env, turnstileToken)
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
authRouter.post('/forgot-password', jsonValidator(ForgotPasswordInputSchema), async (c) => {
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
authRouter.post('/reset-password', jsonValidator(ResetPasswordInputSchema), async (c) => {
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

// 9. POST /api/auth/set-password (Protegido por authMiddleware + rate limit por userId)
authRouter.post('/set-password', authMiddleware, jsonValidator(SetPasswordInputSchema), async (c) => {
  const input = c.req.valid('json')
  const user = c.get('user')
  const sessionId = c.get('sessionId')
  const service = getAuthService(c)

  try {
    const result = await service.setPassword(user.id, input, sessionId)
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

// 10. GET /api/auth/google (Inicia flujo PKCE con state aleatorio en URL y cookie HttpOnly firmada)
authRouter.get('/google', async (c) => {
  const service = getAuthService(c)
  const env = getAuthEnv(c)
  const redirectUri = buildGoogleRedirectUri(c, env)
  const returnTo = sanitizeReturnTo(c.req.query('redirect'))

  try {
    const { authUrl, cookieValue, cookieMaxAge } = await service.getGoogleAuthUrl(
      env,
      redirectUri,
      returnTo
    )
    setOAuthStateCookie(c, cookieValue, cookieMaxAge)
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

// 11. GET /api/auth/google/callback (Callback OAuth con validación cookie HttpOnly de un único uso)
authRouter.get('/google/callback', async (c) => {
  const env = getAuthEnv(c)
  const oauthStateCookie = getCookie(c, OAUTH_STATE_COOKIE_NAME)
  clearOAuthStateCookie(c)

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
    const result = await service.handleGoogleCallback(
      code,
      state,
      oauthStateCookie,
      redirectUri,
      env
    )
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
