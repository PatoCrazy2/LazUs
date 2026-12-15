import type {
  AuthUserDto,
  RegisterInput,
  LoginInput,
  ResetPasswordInput,
  SetPasswordInput,
  UpdateProfileInput,
} from '../../../shared'
import type { DbClient } from '../../db'
import { log } from '../../lib/logger'
import { consumeRateLimit } from '../../lib/rate-limit'
import {
  generatePkcePair,
  generateRandomToken,
  hashPassword,
  sha256Hash,
  signOAuthState,
  timingSafeEqual,
  verifyOAuthState,
  verifyPassword,
} from './auth.crypto'
import { AuthRepository } from './auth.repository'
import { EmailService } from './email.service'
import { verifyTurnstileToken } from './turnstile.service'

export interface AuthServiceEnv {
  AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  RESEND_API_KEY?: string
  RESEND_FROM_EMAIL?: string
  APP_BASE_URL?: string
  ENVIRONMENT?: string
  TURNSTILE_SECRET_KEY?: string
}

export const OAUTH_STATE_MAX_AGE_SECONDS = 10 * 60
export const SET_PASSWORD_RATE_LIMIT_MAX_ATTEMPTS = 5
export const SET_PASSWORD_RATE_LIMIT_WINDOW_SECONDS = 15 * 60
export const SET_PASSWORD_RATE_LIMIT_LOCKOUT_SECONDS = 15 * 60

export const REGISTER_IP_RATE_LIMIT_MAX_ATTEMPTS = 5
export const REGISTER_EMAIL_RATE_LIMIT_MAX_ATTEMPTS = 5
export const REGISTER_RATE_LIMIT_WINDOW_SECONDS = 15 * 60
export const REGISTER_RATE_LIMIT_LOCKOUT_SECONDS = 15 * 60
export const GENERIC_REGISTER_ERROR_MESSAGE =
  'No pudimos completar el registro. Verifica tus datos o intenta iniciar sesión si ya tienes una cuenta.'

export const LOGIN_IP_GLOBAL_MAX_ATTEMPTS = 25
export const LOGIN_IP_GLOBAL_WINDOW_SECONDS = 15 * 60
export const LOGIN_IP_GLOBAL_LOCKOUT_SECONDS = 15 * 60
export const LOGIN_IP_EMAIL_MAX_ATTEMPTS = 5
export const LOGIN_IP_EMAIL_WINDOW_SECONDS = 15 * 60
export const LOGIN_IP_EMAIL_LOCKOUT_SECONDS = 15 * 60
export const LOGIN_EMAIL_MAX_ATTEMPTS = 30
export const LOGIN_EMAIL_WINDOW_SECONDS = 15 * 60
export const LOGIN_EMAIL_LOCKOUT_SECONDS = 5 * 60

interface OAuthStateCookiePayload {
  nonce: string
  codeVerifier: string
  timestamp: number
  returnTo?: string
}

type OAuthErrorCode = 'not_configured' | 'invalid_state' | 'expired' | 'unverified_email' | 'failed'

function createOAuthError(message: string, status: number, oauthCode: OAuthErrorCode) {
  const err = new Error(message) as Error & { status?: number; oauthCode?: OAuthErrorCode }
  err.status = status
  err.oauthCode = oauthCode
  return err
}

function isPlaceholderCredential(value?: string): boolean {
  return Boolean(value && value.trim().toLowerCase().startsWith('mock-'))
}

export class AuthService {
  private repository: AuthRepository

  constructor(
    private db: DbClient,
    private readonly scheduleBackground?: (task: Promise<unknown>) => Promise<void> | void
  ) {
    this.repository = new AuthRepository(db)
  }

  private async runBackground(task: Promise<unknown>): Promise<void> {
    if (this.scheduleBackground) {
      await this.scheduleBackground(task)
      return
    }
    void task.catch(() => undefined)
  }

  // --- Helper Zero-Leak DTO ---
  private toAuthUserDto(user: {
    id: string
    email: string
    displayName: string
    avatarUrl?: string | null
    emailVerified: boolean
    passwordHash?: string | null
    createdAt?: Date
  }): AuthUserDto {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl || null,
      emailVerified: user.emailVerified,
      hasPassword: Boolean(user.passwordHash),
      createdAt: user.createdAt?.toISOString(),
    }
  }

  // --- Registro de Usuario (Anti-enumeración + trabajo PBKDF2 constante B6) ---
  async register(input: RegisterInput, ip: string, env: AuthServiceEnv) {
    const normalizedEmail = input.email.toLowerCase().trim()

    // 1. Rate limiting dual: por IP (5/15m) y por email (5/15m) para frenar enumeración rotando IP
    const ipIdentifier = `ip:register:${ip}`
    const emailIdentifier = `email:register:${normalizedEmail}`
    const [ipRateCheck, emailRateCheck] = await Promise.all([
      this.repository.checkRateLimit(ipIdentifier),
      this.repository.checkRateLimit(emailIdentifier),
    ])

    if (!ipRateCheck.allowed || !emailRateCheck.allowed) {
      const err = new Error('Demasiadas solicitudes de registro. Intenta más tarde.') as Error & {
        status?: number
        retryAfter?: number
      }
      err.status = 429
      err.retryAfter = Math.max(
        ipRateCheck.retryAfterSeconds ?? 0,
        emailRateCheck.retryAfterSeconds ?? 0,
        1
      )
      throw err
    }

    // Contabilizar cada solicitud de registro (exitosa o duplicada) para evitar spam masivo a Resend/BD
    await Promise.all([
      this.repository.recordFailedAttempt(
        ipIdentifier,
        REGISTER_IP_RATE_LIMIT_MAX_ATTEMPTS,
        REGISTER_RATE_LIMIT_WINDOW_SECONDS,
        REGISTER_RATE_LIMIT_LOCKOUT_SECONDS
      ),
      this.repository.recordFailedAttempt(
        emailIdentifier,
        REGISTER_EMAIL_RATE_LIMIT_MAX_ATTEMPTS,
        REGISTER_RATE_LIMIT_WINDOW_SECONDS,
        REGISTER_RATE_LIMIT_LOCKOUT_SECONDS
      ),
    ])

    // 1b. Verificación anti-bot Cloudflare Turnstile (fail-closed si TURNSTILE_SECRET_KEY está configurado)
    await verifyTurnstileToken({
      secretKey: env.TURNSTILE_SECRET_KEY,
      token: input.turnstileToken,
      remoteIp: ip,
    })

    // 2. Hashear contraseña con PBKDF2 ANTES de comprobar existencia (mitiga canal lateral de tiempo)
    const passwordHash = await hashPassword(input.password)

    // 3. Verificar si el email ya existe sin revelar explícitamente su registro (400 genérico, sin 409)
    const existing = await this.repository.findUserByEmail(normalizedEmail)
    if (existing) {
      const err = new Error(GENERIC_REGISTER_ERROR_MESSAGE) as Error & { status?: number }
      err.status = 400
      throw err
    }

    // 4. Crear usuario con email_verified = false (manejo seguro de carrera concurrente 23505)
    let newUser: Awaited<ReturnType<AuthRepository['createUser']>>
    try {
      newUser = await this.repository.createUser({
        email: normalizedEmail,
        displayName: input.displayName,
        passwordHash,
        emailVerified: false,
      })
    } catch (error: any) {
      const pgCode = error?.code ?? error?.cause?.code
      if (pgCode === '23505') {
        const err = new Error(GENERIC_REGISTER_ERROR_MESSAGE) as Error & { status?: number }
        err.status = 400
        throw err
      }
      throw error
    }

    // 5. Generar token de verificación (24h)
    const rawVerificationToken = generateRandomToken(32)
    const verificationTokenHash = await sha256Hash(rawVerificationToken)
    const tokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

    await this.repository.createAuthToken(
      newUser.id,
      verificationTokenHash,
      'email_verification',
      tokenExpiresAt
    )

    // 6. Enviar correo con Resend (no bloqueante ante errores)
    const emailService = new EmailService({
      resendApiKey: env.RESEND_API_KEY,
      fromEmail: env.RESEND_FROM_EMAIL,
      appBaseUrl: env.APP_BASE_URL,
      environment: env.ENVIRONMENT,
    })

    await this.runBackground(
      emailService.sendVerificationEmail({
        email: newUser.email,
        displayName: newUser.displayName,
        token: rawVerificationToken,
      })
    )

    // 7. Generar sesión inicial de 30 días
    const rawSessionToken = generateRandomToken(32)
    const sessionTokenHash = await sha256Hash(rawSessionToken)
    const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)

    await this.repository.createSession(sessionTokenHash, newUser.id, sessionExpiresAt)

    return {
      user: this.toAuthUserDto(newUser),
      sessionToken: rawSessionToken,
      sessionExpiresAt,
    }
  }

  // --- Login con Rate Limiting Triple (IP global + IP/Email + Email anti-botnet con cooldown acotado B6) ---
  async login(input: LoginInput, ip: string) {
    const normalizedEmail = input.email.toLowerCase().trim()
    const ipGlobalKey = `ip:login_global:${ip}`
    const ipKey = `ip:login:${ip}:${normalizedEmail}`
    const emailKey = `email:login:${normalizedEmail}`

    // 1. Verificar Rate Limit:
    //    - IP Global (25/15m -> 15m, anti password-spraying)
    //    - Local IP+Email (5/15m -> 15m, aísla atacante por IP sin afectar al usuario legítimo)
    //    - Global Email anti-botnet (30/15m -> cooldown breve de 5m para evitar DoS prolongado)
    const ipGlobalCheck = await this.repository.checkRateLimit(ipGlobalKey)
    if (!ipGlobalCheck.allowed) {
      const err = new Error('Demasiados intentos fallidos desde esta IP. Intenta más tarde.') as Error & {
        status?: number
        retryAfter?: number
      }
      err.status = 429
      err.retryAfter = ipGlobalCheck.retryAfterSeconds
      throw err
    }

    const ipCheck = await this.repository.checkRateLimit(ipKey)
    if (!ipCheck.allowed) {
      const err = new Error('Demasiados intentos fallidos desde esta IP. Intenta más tarde.') as Error & {
        status?: number
        retryAfter?: number
      }
      err.status = 429
      err.retryAfter = ipCheck.retryAfterSeconds
      throw err
    }

    const emailCheck = await this.repository.checkRateLimit(emailKey)
    if (!emailCheck.allowed) {
      const err = new Error(
        'Acceso temporalmente pausado por actividad sospechosa. Intenta de nuevo en unos minutos.'
      ) as Error & {
        status?: number
        retryAfter?: number
      }
      err.status = 429
      err.retryAfter = emailCheck.retryAfterSeconds
      throw err
    }

    // 2. Buscar usuario
    const user = await this.repository.findUserByEmail(normalizedEmail)

    // 3. Verificar contraseña con tolerancia a passwordHash null y trabajo PBKDF2 constante (§2.9)
    const isValid = await verifyPassword(input.password, user?.passwordHash)

    if (!user || !isValid) {
      // Registrar intento fallido de forma atómica en los tres contadores
      await Promise.all([
        this.repository.recordFailedAttempt(
          ipGlobalKey,
          LOGIN_IP_GLOBAL_MAX_ATTEMPTS,
          LOGIN_IP_GLOBAL_WINDOW_SECONDS,
          LOGIN_IP_GLOBAL_LOCKOUT_SECONDS
        ),
        this.repository.recordFailedAttempt(
          ipKey,
          LOGIN_IP_EMAIL_MAX_ATTEMPTS,
          LOGIN_IP_EMAIL_WINDOW_SECONDS,
          LOGIN_IP_EMAIL_LOCKOUT_SECONDS
        ),
        this.repository.recordFailedAttempt(
          emailKey,
          LOGIN_EMAIL_MAX_ATTEMPTS,
          LOGIN_EMAIL_WINDOW_SECONDS,
          LOGIN_EMAIL_LOCKOUT_SECONDS
        ),
      ])

      const err = new Error('Credenciales inválidas') as Error & { status?: number }
      err.status = 401
      throw err
    }

    // 4. Limpiar contadores por cuenta al acertar (ipGlobalKey expira por ventana para evitar bypass)
    await Promise.all([
      this.repository.resetRateLimit(ipKey),
      this.repository.resetRateLimit(emailKey),
    ])

    // 5. Emitir nueva sesión (30 días)
    const rawSessionToken = generateRandomToken(32)
    const sessionTokenHash = await sha256Hash(rawSessionToken)
    const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)

    await this.repository.createSession(sessionTokenHash, user.id, sessionExpiresAt)

    return {
      user: this.toAuthUserDto(user),
      sessionToken: rawSessionToken,
      sessionExpiresAt,
    }
  }

  // --- Logout ---
  async logout(rawSessionToken: string) {
    if (!rawSessionToken) return
    const sessionTokenHash = await sha256Hash(rawSessionToken)
    await this.repository.deleteSession(sessionTokenHash)
  }

  // --- Obtener Perfil (Zero-Leak) ---
  async getMe(userId: string) {
    const user = await this.repository.findUserById(userId)
    if (!user) {
      const err = new Error('Usuario no encontrado') as Error & { status?: number }
      err.status = 404
      throw err
    }
    return this.toAuthUserDto(user)
  }

  // --- Actualizar Perfil (Nombre visible) ---
  async updateProfile(userId: string, input: UpdateProfileInput): Promise<AuthUserDto> {
    const updated = await this.repository.updateUserDisplayName(userId, input.displayName)
    if (!updated) {
      const err = new Error('Usuario no encontrado') as Error & { status?: number }
      err.status = 404
      throw err
    }
    return this.toAuthUserDto(updated)
  }

  // --- Verificación de Email (Anti-Prefetch vía POST + consumo atómico B5) ---
  async verifyEmail(rawToken: string) {
    const tokenHash = await sha256Hash(rawToken)
    const token = await this.repository.consumeValidAuthToken(tokenHash, 'email_verification')

    if (!token) {
      const err = new Error('Token de verificación inválido o expirado') as Error & { status?: number }
      err.status = 400
      throw err
    }

    // Marcar usuario como verificado (el token ya fue marcado como consumido atómicamente)
    await this.repository.markEmailAsVerified(token.userId)

    return { message: 'Correo electrónico verificado con éxito' }
  }

  // --- Reenvío de Verificación (Silencioso si ya verificado §2.7 + Turnstile anti-spam) ---
  async resendVerification(
    email: string,
    ip: string,
    env: AuthServiceEnv,
    turnstileToken?: string
  ) {
    const ipKey = `ip:resend:${ip}`
    const rateCheck = await this.repository.checkRateLimit(ipKey)
    if (!rateCheck.allowed) {
      const err = new Error('Demasiadas solicitudes de reenvío. Intenta más tarde.') as Error & {
        status?: number
        retryAfter?: number
      }
      err.status = 429
      err.retryAfter = rateCheck.retryAfterSeconds
      throw err
    }

    await this.repository.recordFailedAttempt(ipKey, 5, 900, 900)

    await verifyTurnstileToken({
      secretKey: env.TURNSTILE_SECRET_KEY,
      token: turnstileToken,
      remoteIp: ip,
    })

    const user = await this.repository.findUserByEmail(email)

    // Si no existe o ya está verificado, no hacer nada y devolver mensaje genérico
    if (!user || user.emailVerified) {
      return { message: 'Si la cuenta existe y no está verificada, recibirás un nuevo enlace' }
    }

    // Purgar tokens previos
    await this.repository.purgePendingTokensForUser(user.id, 'email_verification')

    // Generar nuevo token (24h)
    const rawToken = generateRandomToken(32)
    const tokenHash = await sha256Hash(rawToken)
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

    await this.repository.createAuthToken(user.id, tokenHash, 'email_verification', expiresAt)

    const emailService = new EmailService({
      resendApiKey: env.RESEND_API_KEY,
      fromEmail: env.RESEND_FROM_EMAIL,
      appBaseUrl: env.APP_BASE_URL,
      environment: env.ENVIRONMENT,
    })

    await this.runBackground(
      emailService.sendVerificationEmail({
        email: user.email,
        displayName: user.displayName,
        token: rawToken,
      })
    )

    return { message: 'Si la cuenta existe y no está verificada, recibirás un nuevo enlace' }
  }

  // --- Forgot Password (Soporte para password_hash = NULL §2.4) ---
  async forgotPassword(email: string, ip: string, env: AuthServiceEnv, turnstileToken?: string) {
    const ipKey = `ip:forgot:${ip}`
    const rateCheck = await this.repository.checkRateLimit(ipKey)
    if (!rateCheck.allowed) {
      const err = new Error('Demasiadas solicitudes de restablecimiento. Intenta más tarde.') as Error & {
        status?: number
        retryAfter?: number
      }
      err.status = 429
      err.retryAfter = rateCheck.retryAfterSeconds
      throw err
    }

    await this.repository.recordFailedAttempt(ipKey, 5, 900, 900)

    await verifyTurnstileToken({
      secretKey: env.TURNSTILE_SECRET_KEY,
      token: turnstileToken,
      remoteIp: ip,
    })

    const user = await this.repository.findUserByEmail(email)

    // Respuesta genérica anti-enumeración
    const genericResponse = {
      message: 'Si la cuenta existe, recibirás un correo para restablecer tu contraseña',
    }

    if (!user) {
      return genericResponse
    }

    // Purgar tokens de reseteo previos
    await this.repository.purgePendingTokensForUser(user.id, 'password_reset')

    // Generar token de reseteo (1 hora)
    const rawToken = generateRandomToken(32)
    const tokenHash = await sha256Hash(rawToken)
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000)

    await this.repository.createAuthToken(user.id, tokenHash, 'password_reset', expiresAt)

    const emailService = new EmailService({
      resendApiKey: env.RESEND_API_KEY,
      fromEmail: env.RESEND_FROM_EMAIL,
      appBaseUrl: env.APP_BASE_URL,
      environment: env.ENVIRONMENT,
    })

    await this.runBackground(
      emailService.sendPasswordResetEmail({
        email: user.email,
        displayName: user.displayName,
        token: rawToken,
      })
    )

    return genericResponse
  }

  // --- Reset Password (Orden Estricto §2.5 + consumo atómico de token B5) ---
  async resetPassword(input: ResetPasswordInput) {
    const tokenHash = await sha256Hash(input.token)

    // 1. Consumir token de forma atómica (impide uso concurrente del mismo token)
    const token = await this.repository.consumeValidAuthToken(tokenHash, 'password_reset')
    if (!token) {
      const err = new Error('Token de restablecimiento inválido o expirado') as Error & { status?: number }
      err.status = 400
      throw err
    }

    // 2. Hashear y actualizar contraseña
    const newPasswordHash = await hashPassword(input.newPassword)
    const updatedUser = await this.repository.updateUserPassword(token.userId, newPasswordHash)
    if (!updatedUser) {
      const err = new Error('Usuario no encontrado') as Error & { status?: number }
      err.status = 404
      throw err
    }

    // Si el usuario no estaba verificado, la posesión del token de correo lo verifica
    if (!updatedUser.emailVerified) {
      await this.repository.markEmailAsVerified(updatedUser.id)
      updatedUser.emailVerified = true
    }

    // 3. Invalidar TODAS las sesiones previas del usuario
    await this.repository.deleteAllSessionsForUser(updatedUser.id)

    // 4. Crear y emitir nueva sesión (30 días)
    const rawSessionToken = generateRandomToken(32)
    const sessionTokenHash = await sha256Hash(rawSessionToken)
    const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)

    await this.repository.createSession(sessionTokenHash, updatedUser.id, sessionExpiresAt)

    return {
      user: this.toAuthUserDto(updatedUser),
      sessionToken: rawSessionToken,
      sessionExpiresAt,
    }
  }

  // --- Set Password (Asignación o Cambio de Contraseña con rate limit por userId) ---
  async setPassword(userId: string, input: SetPasswordInput, currentSessionIdHash: string) {
    const rateLimit = await consumeRateLimit(this.db, {
      identifier: `auth:set_password:user:${userId}`,
      maxAttempts: SET_PASSWORD_RATE_LIMIT_MAX_ATTEMPTS,
      windowSeconds: SET_PASSWORD_RATE_LIMIT_WINDOW_SECONDS,
      lockoutSeconds: SET_PASSWORD_RATE_LIMIT_LOCKOUT_SECONDS,
    })
    if (!rateLimit.allowed) {
      const err = new Error(
        'Demasiados intentos de cambio de contraseña. Intenta de nuevo más tarde.'
      ) as Error & {
        status?: number
        retryAfter?: number
      }
      err.status = 429
      err.retryAfter = rateLimit.retryAfterSeconds
      throw err
    }

    const user = await this.repository.findUserById(userId)
    if (!user) {
      const err = new Error('Usuario no encontrado') as Error & { status?: number }
      err.status = 404
      throw err
    }

    // Si el usuario ya poseía contraseña, exigir y verificar currentPassword
    if (user.passwordHash) {
      if (!input.currentPassword) {
        const err = new Error('Se requiere la contraseña actual') as Error & { status?: number }
        err.status = 400
        throw err
      }

      const isCurrentValid = await verifyPassword(input.currentPassword, user.passwordHash)
      if (!isCurrentValid) {
        const err = new Error('La contraseña actual es incorrecta') as Error & { status?: number }
        err.status = 401
        throw err
      }
    }

    // Hashear y actualizar contraseña
    const newHash = await hashPassword(input.newPassword)
    await this.repository.updateUserPassword(user.id, newHash)

    // Revocar todas las otras sesiones concurrentes excepto la actual
    await this.repository.deleteAllSessionsForUser(user.id, currentSessionIdHash)

    return { message: 'Contraseña asignada exitosamente' }
  }

  // --- Google OAuth 2.0 PKCE & State (Cookie HttpOnly + state opaco en URL) ---
  async getGoogleAuthUrl(env: AuthServiceEnv, redirectUri: string, returnTo?: string) {
    if (
      !env.GOOGLE_CLIENT_ID ||
      !env.AUTH_SECRET ||
      (env.ENVIRONMENT === 'production' && isPlaceholderCredential(env.GOOGLE_CLIENT_ID))
    ) {
      throw createOAuthError('Google OAuth o AUTH_SECRET no configurado', 500, 'not_configured')
    }

    const { codeVerifier, codeChallenge } = await generatePkcePair()
    const state = generateRandomToken(32)
    const cookiePayload: OAuthStateCookiePayload = {
      nonce: state,
      codeVerifier,
      timestamp: Date.now(),
      returnTo: returnTo || undefined,
    }

    const cookieValue = await signOAuthState(
      cookiePayload as unknown as Record<string, unknown>,
      env.AUTH_SECRET
    )

    const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    googleAuthUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID)
    googleAuthUrl.searchParams.set('redirect_uri', redirectUri)
    googleAuthUrl.searchParams.set('response_type', 'code')
    googleAuthUrl.searchParams.set('scope', 'openid email profile')
    googleAuthUrl.searchParams.set('code_challenge', codeChallenge)
    googleAuthUrl.searchParams.set('code_challenge_method', 'S256')
    googleAuthUrl.searchParams.set('state', state)
    googleAuthUrl.searchParams.set('prompt', 'select_account')

    return {
      authUrl: googleAuthUrl.toString(),
      state,
      cookieValue,
      cookieMaxAge: OAUTH_STATE_MAX_AGE_SECONDS,
    }
  }

  async handleGoogleCallback(
    code: string,
    state: string,
    oauthStateCookie: string | undefined,
    redirectUri: string,
    env: AuthServiceEnv
  ) {
    if (
      !env.AUTH_SECRET ||
      !env.GOOGLE_CLIENT_ID ||
      !env.GOOGLE_CLIENT_SECRET ||
      (env.ENVIRONMENT === 'production' &&
        (isPlaceholderCredential(env.GOOGLE_CLIENT_ID) ||
          isPlaceholderCredential(env.GOOGLE_CLIENT_SECRET)))
    ) {
      throw createOAuthError('Google OAuth credentials no configuradas', 500, 'not_configured')
    }

    if (!oauthStateCookie) {
      throw createOAuthError('Estado de OAuth inválido o alterado', 400, 'invalid_state')
    }

    // 1. Validar firma HMAC de la cookie HttpOnly, comparar state vs nonce en tiempo constante y validar caducidad
    const stateData = await verifyOAuthState<OAuthStateCookiePayload>(
      oauthStateCookie,
      env.AUTH_SECRET
    )

    if (
      !stateData ||
      typeof stateData.nonce !== 'string' ||
      stateData.nonce.length === 0 ||
      typeof stateData.codeVerifier !== 'string' ||
      stateData.codeVerifier.length === 0 ||
      typeof stateData.timestamp !== 'number' ||
      !Number.isFinite(stateData.timestamp) ||
      !timingSafeEqual(state, stateData.nonce)
    ) {
      throw createOAuthError('Estado de OAuth inválido o alterado', 400, 'invalid_state')
    }

    if (Date.now() - stateData.timestamp > OAUTH_STATE_MAX_AGE_SECONDS * 1000) {
      throw createOAuthError('La solicitud de Google OAuth ha caducado', 400, 'expired')
    }

    // 2. Intercambio de código por tokens con PKCE
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        code,
        code_verifier: stateData.codeVerifier,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }),
    })

    if (!tokenResponse.ok) {
      let googleErrorCode = 'unknown_error'
      try {
        const errPayload = (await tokenResponse.json()) as { error?: string }
        if (typeof errPayload?.error === 'string') {
          googleErrorCode = errPayload.error
        }
      } catch {
        // Ignorar si la respuesta no es JSON
      }
      log.error('google_oauth_token_exchange_failed', {
        status_code: tokenResponse.status,
        error_code: googleErrorCode,
      })
      throw createOAuthError('Error al autenticar con Google', 401, 'failed')
    }

    const tokens = (await tokenResponse.json()) as { access_token: string }

    // 3. Obtener información de usuario desde UserInfo endpoint
    const userInfoResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    })

    if (!userInfoResponse.ok) {
      throw createOAuthError('No se pudo obtener información del usuario de Google', 401, 'failed')
    }

    const userInfo = (await userInfoResponse.json()) as {
      sub: string
      email: string
      email_verified?: boolean
      name?: string
      picture?: string
    }

    if (!userInfo.email_verified) {
      throw createOAuthError(
        'La cuenta de Google debe tener un correo electrónico verificado',
        400,
        'unverified_email'
      )
    }

    // 4. Vinculación o creación de usuario con protección integral de Squatting (§2.1)
    const { user, wasSquatted } = await this.repository.handleGoogleUserLinking({
      email: userInfo.email,
      googleId: userInfo.sub,
      displayName: userInfo.name || userInfo.email.split('@')[0],
      avatarUrl: userInfo.picture,
    })

    // 5. Emitir nueva sesión (30 días)
    const rawSessionToken = generateRandomToken(32)
    const sessionTokenHash = await sha256Hash(rawSessionToken)
    const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)

    await this.repository.createSession(sessionTokenHash, user.id, sessionExpiresAt)

    return {
      user: this.toAuthUserDto(user),
      sessionToken: rawSessionToken,
      sessionExpiresAt,
      wasSquatted,
      returnTo: stateData.returnTo,
    }
  }

  // --- Tarea Periódica de Mantenimiento ---
  async cleanupExpiredAuthData() {
    return await this.repository.cleanupExpiredAuthData()
  }
}
