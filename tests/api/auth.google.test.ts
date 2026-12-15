import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDb } from '../../server/db'
import { users } from '../../server/db/schema'
import app from '../../server/index'
import { signOAuthState } from '../../server/features/auth/auth.crypto'
import { OAUTH_STATE_COOKIE_NAME } from '../../server/features/auth/auth.routes'
import { getTestEnv, truncateAuthTables } from '../helpers/db'

describe('Google OAuth 2.0 Flow (PKCE, HttpOnly Cookie State & UserInfo)', () => {
  const env = getTestEnv()
  const db = getDb(env.DATABASE_URL)

  beforeEach(async () => {
    await truncateAuthTables(db)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function buildOAuthStatePair(payload: {
    nonce: string
    codeVerifier: string
    timestamp: number
    returnTo?: string
  }) {
    const cookieValue = await signOAuthState(payload, env.AUTH_SECRET)
    return {
      state: payload.nonce,
      cookieHeader: `${OAUTH_STATE_COOKIE_NAME}=${cookieValue}`,
    }
  }

  it('debe iniciar flujo OAuth redirigiendo a Google con PKCE, state aleatorio en URL y cookie HttpOnly', async () => {
    const res = await app.request('/api/auth/google', {}, env)
    expect(res.status).toBe(302)

    const location = res.headers.get('location')
    expect(location).toBeTruthy()

    const url = new URL(location!)
    expect(url.hostname).toBe('accounts.google.com')
    expect(url.searchParams.get('client_id')).toBe(env.GOOGLE_CLIENT_ID)
    expect(url.searchParams.get('code_challenge')).toBeTruthy()
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')

    const stateParam = url.searchParams.get('state') || ''
    expect(stateParam).toMatch(/^[a-f0-9]{64}$/)
    expect(stateParam).not.toContain('.')

    const setCookie = res.headers.get('set-cookie') || ''
    expect(setCookie).toContain(`${OAUTH_STATE_COOKIE_NAME}=`)
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).toContain('Max-Age=600')
  })

  it('debe rechazar el callback si falta la cookie HttpOnly o el state no coincide', async () => {
    const res = await app.request(
      '/api/auth/google/callback?code=mock_code&state=invalid_tampered_state',
      {},
      env
    )
    expect(res.status).toBe(400)
    const data = (await res.json()) as { error: string }
    expect(data.error).toContain('Estado de OAuth inválido')
  })

  it('debe rechazar si Google retorna un usuario con email no verificado', async () => {
    const { state, cookieHeader } = await buildOAuthStatePair({
      codeVerifier: 'mock_code_verifier_123',
      nonce: 'nonce_123_abcdef0123456789abcdef0123456789',
      timestamp: Date.now(),
    })

    // Mock de las llamadas a Google APIs
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const urlStr = String(url)
      if (urlStr.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'mock_access_token' }), { status: 200 })
      }
      if (urlStr.includes('googleapis.com/oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({
            sub: 'google_user_1',
            email: 'unverified@gmail.com',
            email_verified: false, // NO VERIFICADO POR GOOGLE
            name: 'Unverified Google User',
          }),
          { status: 200 }
        )
      }
      return new Response('Not Found', { status: 404 })
    })

    const res = await app.request(
      `/api/auth/google/callback?code=mock_code&state=${encodeURIComponent(state)}`,
      { headers: { Cookie: cookieHeader } },
      env
    )

    expect(res.status).toBe(400)
    const data = (await res.json()) as { error: string }
    expect(data.error).toContain('correo electrónico verificado')
  })

  it('debe autenticar, crear usuario verificado, borrar cookie OAuth y emitir cookie de sesión ante callback exitoso', async () => {
    const { state, cookieHeader } = await buildOAuthStatePair({
      codeVerifier: 'mock_code_verifier_abc',
      nonce: 'nonce_abc_0123456789abcdef0123456789abcdef',
      timestamp: Date.now(),
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const urlStr = String(url)
      if (urlStr.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'google_token_xyz' }), { status: 200 })
      }
      if (urlStr.includes('googleapis.com/oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({
            sub: 'google_id_9999',
            email: 'verified.google@gmail.com',
            email_verified: true,
            name: 'Google Verified User',
            picture: 'https://lh3.googleusercontent.com/avatar.jpg',
          }),
          { status: 200 }
        )
      }
      return new Response('Not Found', { status: 404 })
    })

    const res = await app.request(
      `/api/auth/google/callback?code=valid_code&state=${encodeURIComponent(state)}`,
      { headers: { Cookie: cookieHeader } },
      env
    )

    expect(res.status).toBe(302)
    const setCookie = res.headers.get('set-cookie') || ''
    expect(setCookie).toContain('lazus_session=')
    expect(setCookie).toContain(`${OAUTH_STATE_COOKIE_NAME}=;`)

    // Verificar en BD
    const [dbUser] = await db.select().from(users)
    expect(dbUser).toBeDefined()
    expect(dbUser.email).toBe('verified.google@gmail.com')
    expect(dbUser.googleId).toBe('google_id_9999')
    expect(dbUser.emailVerified).toBe(true)
    expect(dbUser.passwordHash).toBeNull()
  })

  it('debe redirigir a /login?oauth_error=cancelled cuando el usuario cancela en Google', async () => {
    const res = await app.request('/api/auth/google/callback?error=access_denied', {}, env)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${env.APP_BASE_URL}/login?oauth_error=cancelled`)
  })

  it('debe redirigir a /login con oauth_error cuando el navegador solicita HTML y el state es inválido', async () => {
    const res = await app.request(
      '/api/auth/google/callback?code=mock_code&state=invalid_tampered_state',
      { headers: { Accept: 'text/html,application/xhtml+xml' } },
      env
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${env.APP_BASE_URL}/login?oauth_error=invalid_state`)
  })

  it('debe usar APP_BASE_URL para construir redirect_uri de forma consistente', async () => {
    const customEnv = { ...env, APP_BASE_URL: 'https://lazus.app' }
    const res = await app.request('/api/auth/google', {}, customEnv)
    expect(res.status).toBe(302)

    const location = res.headers.get('location')
    const url = new URL(location!)
    expect(url.searchParams.get('redirect_uri')).toBe('https://lazus.app/api/auth/google/callback')
  })

  it('debe bloquear open redirect (//evil.com) en returnTo tras callback exitoso', async () => {
    const { state, cookieHeader } = await buildOAuthStatePair({
      codeVerifier: 'mock_code_verifier_open_redirect',
      nonce: 'nonce_open_redirect_0123456789abcdef01234567',
      timestamp: Date.now(),
      returnTo: '//evil.com/phish',
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const urlStr = String(url)
      if (urlStr.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'google_token_safe' }), { status: 200 })
      }
      if (urlStr.includes('googleapis.com/oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({
            sub: 'google_id_safe_redirect',
            email: 'safe.redirect@gmail.com',
            email_verified: true,
            name: 'Safe Redirect User',
          }),
          { status: 200 }
        )
      }
      return new Response('Not Found', { status: 404 })
    })

    const res = await app.request(
      `/api/auth/google/callback?code=valid_code&state=${encodeURIComponent(state)}`,
      { headers: { Cookie: cookieHeader } },
      env
    )

    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${env.APP_BASE_URL}/`)
  })

  it('debe bloquear open redirect con barra invertida (/\\evil.com) en returnTo', async () => {
    const { state, cookieHeader } = await buildOAuthStatePair({
      codeVerifier: 'mock_code_verifier_backslash_redirect',
      nonce: 'nonce_backslash_redirect_0123456789abcdef012',
      timestamp: Date.now(),
      returnTo: '/\\evil.com/phish',
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const urlStr = String(url)
      if (urlStr.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'google_token_safe_2' }), { status: 200 })
      }
      if (urlStr.includes('googleapis.com/oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({
            sub: 'google_id_safe_redirect_2',
            email: 'safe.redirect2@gmail.com',
            email_verified: true,
            name: 'Safe Redirect User 2',
          }),
          { status: 200 }
        )
      }
      return new Response('Not Found', { status: 404 })
    })

    const res = await app.request(
      `/api/auth/google/callback?code=valid_code&state=${encodeURIComponent(state)}`,
      { headers: { Cookie: cookieHeader } },
      env
    )

    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${env.APP_BASE_URL}/`)
  })
})
