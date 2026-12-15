import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../../server'
import { getDb } from '../../server/db'
import { authTokens, couples, idempotencyKeys, sessions, users } from '../../server/db/schema'
import { generateRandomToken, sha256Hash } from '../../server/features/auth/auth.crypto'
import {
  SESSION_ABSOLUTE_MAX_AGE_MS,
  SESSION_COOKIE_NAME,
} from '../../server/features/auth/auth.middleware'
import { AuthRepository } from '../../server/features/auth/auth.repository'
import {
  LOGIN_EMAIL_LOCKOUT_SECONDS,
  LOGIN_IP_EMAIL_MAX_ATTEMPTS,
  REGISTER_EMAIL_RATE_LIMIT_MAX_ATTEMPTS,
} from '../../server/features/auth/auth.service'
import { getTestEnv, truncateAuthTables } from '../helpers/db'

const env = getTestEnv()
const prodEnv = {
  ...env,
  ENVIRONMENT: 'production',
  APP_BASE_URL: 'https://lazus.app',
}

async function registerUser(email: string, displayName: string, ip = '198.51.100.1') {
  const res = await app.request(
    '/api/auth/register',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': ip,
      },
      body: JSON.stringify({
        email,
        password: 'Password123!',
        displayName,
      }),
    },
    env
  )
  expect(res.status).toBe(201)
  const setCookie = res.headers.get('set-cookie') || ''
  const data = (await res.json()) as { user: { id: string; email: string } }
  return { cookie: setCookie.split(';')[0], userId: data.user.id, email: data.user.email }
}

describe('Bloque 3 — Regresión de seguridad en API (B1, B4, B5 y B6)', () => {
  const db = getDb(env.DATABASE_URL)

  beforeEach(async () => {
    await truncateAuthTables(db)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('B1: /api/realtime/ws valida Origin con política estricta por entorno (403 ante origen externo o ausente en prod)', async () => {
    const user = await registerUser('ws-origin@lazus.test', 'WS User')

    const stubFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const idFromName = vi.fn().mockReturnValue('stub-id')
    const get = vi.fn().mockReturnValue({ fetch: stubFetch })
    const fakeRoom = { idFromName, get } as unknown as DurableObjectNamespace

    const prodWsEnv = { ...prodEnv, COUPLE_ROOM: fakeRoom }
    const devWsEnv = { ...env, ENVIRONMENT: 'development', COUPLE_ROOM: fakeRoom }

    // 1. Producción sin Origin -> 403
    const prodMissingOrigin = await app.request(
      'https://lazus.app/api/realtime/ws',
      {
        method: 'GET',
        headers: { Cookie: user.cookie, Upgrade: 'websocket' },
      },
      prodWsEnv
    )
    expect(prodMissingOrigin.status).toBe(403)
    expect(stubFetch).not.toHaveBeenCalled()

    // 2. Producción con Origin externo -> 403
    const prodEvilOrigin = await app.request(
      'https://lazus.app/api/realtime/ws',
      {
        method: 'GET',
        headers: {
          Cookie: user.cookie,
          Upgrade: 'websocket',
          Origin: 'https://evil.example',
        },
      },
      prodWsEnv
    )
    expect(prodEvilOrigin.status).toBe(403)

    // 3. Producción con localhost -> 403
    const prodLocalhostOrigin = await app.request(
      'https://lazus.app/api/realtime/ws',
      {
        method: 'GET',
        headers: {
          Cookie: user.cookie,
          Upgrade: 'websocket',
          Origin: 'http://localhost:5173',
        },
      },
      prodWsEnv
    )
    expect(prodLocalhostOrigin.status).toBe(403)

    // 4. Producción con APP_BASE_URL -> 200 (reenviado al DO)
    const prodAllowedOrigin = await app.request(
      'https://lazus.app/api/realtime/ws',
      {
        method: 'GET',
        headers: {
          Cookie: user.cookie,
          Upgrade: 'websocket',
          Origin: 'https://lazus.app',
        },
      },
      prodWsEnv
    )
    expect(prodAllowedOrigin.status).toBe(200)
    expect(stubFetch).toHaveBeenCalledTimes(1)

    // 5. Development con origen externo -> 403
    const devEvilOrigin = await app.request(
      '/api/realtime/ws',
      {
        method: 'GET',
        headers: {
          Cookie: user.cookie,
          Upgrade: 'websocket',
          Origin: 'https://evil.example',
        },
      },
      devWsEnv
    )
    expect(devEvilOrigin.status).toBe(403)

    // 6. Development con localhost -> 200
    const devLocalOrigin = await app.request(
      '/api/realtime/ws',
      {
        method: 'GET',
        headers: {
          Cookie: user.cookie,
          Upgrade: 'websocket',
          Origin: 'http://localhost:5173',
        },
      },
      devWsEnv
    )
    expect(devLocalOrigin.status).toBe(200)
    expect(stubFetch).toHaveBeenCalledTimes(2)
  })

  it('B4: executeAtomicPairing valida idempotency_keys después del FOR UPDATE con alcance userId + operationType + resource_id', async () => {
    const userA = await registerUser('b4-a@lazus.test', 'User A', '198.51.100.10')
    const userB = await registerUser('b4-b@lazus.test', 'User B', '198.51.100.11')
    const userC = await registerUser('b4-c@lazus.test', 'User C', '198.51.100.12')
    const userD = await registerUser('b4-d@lazus.test', 'User D', '198.51.100.13')

    // A y D reclaman tags NFC para probar emparejamiento e idempotencia
    const claimA = await app.request(
      '/api/couple/claim-tag',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ tag_identifier: 'B4-TAG-A' }),
      },
      env
    )
    expect(claimA.status).toBe(200)

    const claimD = await app.request(
      '/api/couple/claim-tag',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userD.cookie },
        body: JSON.stringify({ tag_identifier: 'B4-TAG-D' }),
      },
      env
    )
    expect(claimD.status).toBe(200)

    // 1. Reintentos concurrentes de B contra A con el mismo client_mutation_id -> ambos 200 (nunca 409)
    const mutationId = crypto.randomUUID()
    const [res1, res2] = await Promise.all([
      app.request(
        '/api/couple/pair',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
          body: JSON.stringify({ identifier: 'B4-TAG-A', client_mutation_id: mutationId }),
        },
        env
      ),
      app.request(
        '/api/couple/pair',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
          body: JSON.stringify({ identifier: 'B4-TAG-A', client_mutation_id: mutationId }),
        },
        env
      ),
    ])

    expect(res1.status).toBe(200)
    expect(res2.status).toBe(200)
    const body1 = (await res1.json()) as { couple_id: string; partner: { id: string } }
    const body2 = (await res2.json()) as { couple_id: string; partner: { id: string } }
    expect(body1).toEqual(body2)
    expect(await db.select().from(couples)).toHaveLength(1)

    // Verificar resource_id guardado en idempotency_keys
    const [savedKey] = await db
      .select()
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, mutationId))
    expect(savedKey.userId).toBe(userB.userId)
    expect(savedKey.operationType).toBe('LINK_COUPLE')
    expect(savedKey.resourceId).toBe(userA.userId)

    // 2. Otro usuario (C) intenta reusar la llave de idempotencia de B -> 403 Forbidden (nunca filtra respuesta de B)
    const crossUserRes = await app.request(
      '/api/couple/pair',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userC.cookie },
        body: JSON.stringify({ identifier: 'B4-TAG-D', client_mutation_id: mutationId }),
      },
      env
    )
    expect(crossUserRes.status).toBe(403)
    const crossUserBody = (await crossUserRes.json()) as Record<string, unknown>
    expect(crossUserBody.couple_id).toBeUndefined()

    // 3. Mismo usuario (B) intenta reusar su llave de LINK_COUPLE contra otro inviter (D) -> 409 Conflict
    const diffTargetRes = await app.request(
      '/api/couple/pair',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({ identifier: 'B4-TAG-D', client_mutation_id: mutationId }),
      },
      env
    )
    expect(diffTargetRes.status).toBe(409)

    // 4. Usuario C intenta reusar una llave de otra operación (SEND_AFFECTION) en /couple/pair -> 409 Conflict
    const otherOpKey = crypto.randomUUID()
    await db.insert(idempotencyKeys).values({
      key: otherOpKey,
      userId: userC.userId,
      operationType: 'SEND_AFFECTION',
      resourceId: 'heart_tap',
      responseCode: 200,
      responseBody: { status: 'sent' },
    })

    const crossOpRes = await app.request(
      '/api/couple/pair',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userC.cookie },
        body: JSON.stringify({ identifier: 'B4-TAG-D', client_mutation_id: otherOpKey }),
      },
      env
    )
    expect(crossOpRes.status).toBe(409)
  })

  it('B5a: sesiones respetan expiración absoluta máxima (90 días), acotan sliding expiration y purgan en cleanup', async () => {
    const [user] = await db
      .insert(users)
      .values({ email: 'b5-session@lazus.test', displayName: 'Session User', emailVerified: true })
      .returning()

    const now = Date.now()
    const dayMs = 24 * 60 * 60 * 1000

    // 1. Sesión con 80 días de antigüedad y 2 días restantes -> sliding acotado a createdAt + 90 días (no +30d desde hoy)
    const clampedToken = generateRandomToken(32)
    const clampedHash = await sha256Hash(clampedToken)
    const created80DaysAgo = new Date(now - 80 * dayMs)
    const expectedCapMs = created80DaysAgo.getTime() + SESSION_ABSOLUTE_MAX_AGE_MS

    await db.insert(sessions).values({
      id: clampedHash,
      userId: user.id,
      createdAt: created80DaysAgo,
      expiresAt: new Date(now + 2 * dayMs),
    })

    const clampedRes = await app.request(
      '/api/auth/me',
      { headers: { Cookie: `${SESSION_COOKIE_NAME}=${clampedToken}` } },
      env
    )
    expect(clampedRes.status).toBe(200)

    const [refreshedRow] = await db.select().from(sessions).where(eq(sessions.id, clampedHash))
    expect(refreshedRow.expiresAt.getTime()).toBeLessThanOrEqual(expectedCapMs)
    expect(refreshedRow.expiresAt.getTime()).toBeGreaterThan(now + 8 * dayMs)

    // 2. Sesión con 91 días de antigüedad (aunque expiresAt siga en el futuro) -> 401 y revocación en BD
    const expiredAbsToken = generateRandomToken(32)
    const expiredAbsHash = await sha256Hash(expiredAbsToken)
    await db.insert(sessions).values({
      id: expiredAbsHash,
      userId: user.id,
      createdAt: new Date(now - 91 * dayMs),
      expiresAt: new Date(now + 15 * dayMs),
    })

    const rejectedRes = await app.request(
      '/api/auth/me',
      { headers: { Cookie: `${SESSION_COOKIE_NAME}=${expiredAbsToken}` } },
      env
    )
    expect(rejectedRes.status).toBe(401)
    const remainingAbs = await db.select().from(sessions).where(eq(sessions.id, expiredAbsHash))
    expect(remainingAbs).toHaveLength(0)

    // 3. cleanupExpiredAuthData también purga sesiones que excedieron el límite absoluto de 90 días
    const staleAbsHash = await sha256Hash(generateRandomToken(32))
    await db.insert(sessions).values({
      id: staleAbsHash,
      userId: user.id,
      createdAt: new Date(now - 95 * dayMs),
      expiresAt: new Date(now + 10 * dayMs),
    })

    const repo = new AuthRepository(db)
    await repo.cleanupExpiredAuthData()
    const afterCleanup = await db.select().from(sessions).where(eq(sessions.id, staleAbsHash))
    expect(afterCleanup).toHaveLength(0)
  })

  it('B5b: verifyEmail y resetPassword consumen auth_tokens atómicamente (1 solo ganador bajo concurrencia)', async () => {
    const [user] = await db
      .insert(users)
      .values({
        email: 'b5-atomic@lazus.test',
        displayName: 'Atomic User',
        emailVerified: false,
      })
      .returning()

    // 1. Carrera concurrente en POST /api/auth/verify-email
    const rawVerifyToken = generateRandomToken(32)
    await db.insert(authTokens).values({
      userId: user.id,
      tokenHash: await sha256Hash(rawVerifyToken),
      type: 'email_verification',
      expiresAt: new Date(Date.now() + 3600 * 1000),
    })

    const verifyResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        app.request(
          '/api/auth/verify-email',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: rawVerifyToken }),
          },
          env
        )
      )
    )
    const verifyStatuses = verifyResponses.map((r) => r.status).sort((a, b) => a - b)
    expect(verifyStatuses).toEqual([200, 400, 400, 400, 400])

    // 2. Carrera concurrente en POST /api/auth/reset-password
    const rawResetToken = generateRandomToken(32)
    await db.insert(authTokens).values({
      userId: user.id,
      tokenHash: await sha256Hash(rawResetToken),
      type: 'password_reset',
      expiresAt: new Date(Date.now() + 3600 * 1000),
    })

    const resetResponses = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        app.request(
          '/api/auth/reset-password',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token: rawResetToken,
              newPassword: `ResetPass${i}23!`,
            }),
          },
          env
        )
      )
    )
    const resetStatuses = resetResponses.map((r) => r.status).sort((a, b) => a - b)
    expect(resetStatuses).toEqual([200, 400, 400, 400, 400])

    // Solo debe existir 1 sesión emitida por el único ganador
    const activeSessions = await db.select().from(sessions).where(eq(sessions.userId, user.id))
    expect(activeSessions).toHaveLength(1)
  })

  it('B5c: POST /api/auth/logout emite deleteCookie con flags completas (Path, HttpOnly, Secure en HTTPS/prod, SameSite=Lax)', async () => {
    const user = await registerUser('b5-logout@lazus.test', 'Logout User')

    const logoutRes = await app.request(
      'https://lazus.app/api/auth/logout',
      {
        method: 'POST',
        headers: {
          Cookie: user.cookie,
          Origin: 'https://lazus.app',
          'Sec-Fetch-Site': 'same-origin',
        },
      },
      prodEnv
    )

    expect(logoutRes.status).toBe(200)
    const setCookie = logoutRes.headers.get('set-cookie') || ''
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=;`)
    expect(setCookie).toContain('Max-Age=0')
    expect(setCookie).toContain('Path=/')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('Secure')
    expect(setCookie).toContain('SameSite=Lax')
  })

  it('B6a: middleware CSRF en /api/* bloquea mutaciones cross-site/sin origen en prod y permite same-origin', async () => {
    const user = await registerUser('b6-csrf@lazus.test', 'CSRF User')

    // 1. Mutación con Origin malicioso -> 403
    const evilOriginRes = await app.request(
      'https://lazus.app/api/auth/profile',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: user.cookie,
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ displayName: 'Hacked' }),
      },
      prodEnv
    )
    expect(evilOriginRes.status).toBe(403)

    // 2. Mutación con Sec-Fetch-Site: cross-site -> 403
    const crossSiteRes = await app.request(
      'https://lazus.app/api/auth/profile',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: user.cookie,
          'Sec-Fetch-Site': 'cross-site',
        },
        body: JSON.stringify({ displayName: 'Hacked' }),
      },
      prodEnv
    )
    expect(crossSiteRes.status).toBe(403)

    // 3. Mutación autenticada con cookie en producción SIN Origin ni Sec-Fetch-Site -> 403
    const missingHeadersProdRes = await app.request(
      'https://lazus.app/api/auth/profile',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: user.cookie,
        },
        body: JSON.stringify({ displayName: 'No Origin' }),
      },
      prodEnv
    )
    expect(missingHeadersProdRes.status).toBe(403)

    // 4. Mutación same-origin válida -> 200
    const allowedRes = await app.request(
      'https://lazus.app/api/auth/profile',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: user.cookie,
          Origin: 'https://lazus.app',
          'Sec-Fetch-Site': 'same-origin',
        },
        body: JSON.stringify({ displayName: 'Nombre Seguro' }),
      },
      prodEnv
    )
    expect(allowedRes.status).toBe(200)
  })

  it('B6b: /api/auth/register mitiga enumeración (400 genérico, concurrente seguro y rate limit por email)', async () => {
    // 1. Carrera concurrente de registro con el mismo email -> 1 éxito (201) y 1 rechazo genérico (400), nunca 500 ni 409
    const [r1, r2] = await Promise.all([
      app.request(
        '/api/auth/register',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.50' },
          body: JSON.stringify({
            email: 'race.enum@lazus.test',
            displayName: 'Uno',
            password: 'Password123!',
          }),
        },
        env
      ),
      app.request(
        '/api/auth/register',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.51' },
          body: JSON.stringify({
            email: 'race.enum@lazus.test',
            displayName: 'Dos',
            password: 'Password123!',
          }),
        },
        env
      ),
    ])

    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    expect(statuses).toEqual([201, 400])

    const failedRes = r1.status === 400 ? r1 : r2
    expect(failedRes.headers.get('set-cookie')).toBeNull()
    const failedBody = (await failedRes.json()) as { error: string }
    expect(failedBody.error).not.toContain('ya está registrado')

    // 2. Rate limit por email aunque el atacante rote IP en cada intento
    for (let i = 0; i < REGISTER_EMAIL_RATE_LIMIT_MAX_ATTEMPTS - 2; i += 1) {
      const probe = await app.request(
        '/api/auth/register',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': `203.0.113.${60 + i}`,
          },
          body: JSON.stringify({
            email: 'race.enum@lazus.test',
            displayName: 'Probe',
            password: 'Password123!',
          }),
        },
        env
      )
      expect(probe.status).toBe(400)
    }

    const throttledProbe = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.99',
        },
        body: JSON.stringify({
          email: 'race.enum@lazus.test',
          displayName: 'Probe Blocked',
          password: 'Password123!',
        }),
      },
      env
    )
    expect(throttledProbe.status).toBe(429)
    expect(Number(throttledProbe.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
  })

  it('B6c: /api/auth/login aísla bloqueos de atacante por IP sin bloquear al usuario legítimo desde otra IP', async () => {
    await registerUser('b6-legit@lazus.test', 'Legit User', '198.51.100.30')

    // Un atacante agota los 5 intentos permitidos desde su IP y queda bloqueado con 429
    for (let i = 0; i < LOGIN_IP_EMAIL_MAX_ATTEMPTS; i += 1) {
      const fail = await app.request(
        '/api/auth/login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': '203.0.113.200',
          },
          body: JSON.stringify({
            email: 'b6-legit@lazus.test',
            password: 'WrongPassword!',
          }),
        },
        env
      )
      expect(fail.status).toBe(401)
    }

    const attackerBlocked = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.200',
        },
        body: JSON.stringify({
          email: 'b6-legit@lazus.test',
          password: 'Password123!',
        }),
      },
      env
    )
    expect(attackerBlocked.status).toBe(429)

    // El usuario legítimo desde otra IP sigue pudiendo iniciar sesión sin DoS global
    const legitLogin = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '198.51.100.30',
        },
        body: JSON.stringify({
          email: 'b6-legit@lazus.test',
          password: 'Password123!',
        }),
      },
      env
    )
    expect(legitLogin.status).toBe(200)
    expect(LOGIN_EMAIL_LOCKOUT_SECONDS).toBeLessThanOrEqual(300)
  })
})
