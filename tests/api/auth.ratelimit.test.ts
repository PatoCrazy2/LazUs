import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDb } from '../../server/db'
import {
  LOGIN_EMAIL_LOCKOUT_SECONDS,
  LOGIN_EMAIL_MAX_ATTEMPTS,
} from '../../server/features/auth/auth.service'
import app from '../../server/index'
import { getTestEnv, truncateAuthTables } from '../helpers/db'

describe('Dual Rate Limiting (Local IP+Email & Global Email Anti-Botnet §2.3)', () => {
  const env = getTestEnv()
  const db = getDb(env.DATABASE_URL)

  beforeEach(async () => {
    await truncateAuthTables(db)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('debe bloquear tras 5 intentos fallidos desde una misma IP (Nivel Local)', async () => {
    // 1. Crear cuenta legítima
    await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'victim.ratelimit@example.com',
          displayName: 'Victim',
          password: 'Password123!',
        }),
      },
      env
    )

    // 2. Realizar 5 intentos fallidos desde la IP 192.168.1.50
    for (let i = 0; i < 5; i++) {
      const res = await app.request(
        '/api/auth/login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': '192.168.1.50',
          },
          body: JSON.stringify({
            email: 'victim.ratelimit@example.com',
            password: 'WrongPassword!',
          }),
        },
        env
      )
      expect(res.status).toBe(401)
    }

    // 3. El 6º intento desde la misma IP debe recibir 429
    const blockedRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '192.168.1.50',
        },
        body: JSON.stringify({
          email: 'victim.ratelimit@example.com',
          password: 'Password123!',
        }),
      },
      env
    )

    expect(blockedRes.status).toBe(429)
    expect(blockedRes.headers.get('Retry-After')).toBeTruthy()
  })

  it('debe activar pausa breve anti-botnet tras alcanzar el umbral global desde IPs rotativas (sin bloqueo de 1 hora)', async () => {
    await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'botnet.target@example.com',
          displayName: 'Target',
          password: 'Password123!',
        }),
      },
      env
    )

    // Simular botnet atacando desde N IPs distintas (1 intento por IP)
    for (let i = 1; i <= LOGIN_EMAIL_MAX_ATTEMPTS; i++) {
      const res = await app.request(
        '/api/auth/login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': `10.0.0.${i}`,
          },
          body: JSON.stringify({
            email: 'botnet.target@example.com',
            password: 'WrongGuess!',
          }),
        },
        env
      )
      expect(res.status).toBe(401)
    }

    // El siguiente intento desde una IP completamente nueva (10.0.0.99) recibe pausa breve (<= 5 min)
    const botnetBlocked = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '10.0.0.99',
        },
        body: JSON.stringify({
          email: 'botnet.target@example.com',
          password: 'Password123!',
        }),
      },
      env
    )

    expect(botnetBlocked.status).toBe(429)
    const retryAfter = Number(botnetBlocked.headers.get('Retry-After'))
    expect(retryAfter).toBeGreaterThanOrEqual(1)
    expect(retryAfter).toBeLessThanOrEqual(LOGIN_EMAIL_LOCKOUT_SECONDS)
    const json = (await botnetBlocked.json()) as { error: string }
    expect(json.error).toContain('sospechosa')
  })

  it('debe bloquear tras 5 registros exitosos con correos distintos desde la misma IP (anti-spam Resend/BD)', async () => {
    for (let i = 1; i <= 5; i++) {
      const res = await app.request(
        '/api/auth/register',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': '203.0.113.42',
          },
          body: JSON.stringify({
            email: `spam.bot.${i}@example.com`,
            displayName: `Bot ${i}`,
            password: 'Password123!',
          }),
        },
        env
      )
      expect(res.status).toBe(201)
    }

    const blockedRes = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '203.0.113.42',
        },
        body: JSON.stringify({
          email: 'spam.bot.6@example.com',
          displayName: 'Bot 6',
          password: 'Password123!',
        }),
      },
      env
    )

    expect(blockedRes.status).toBe(429)
    expect(Number(blockedRes.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
  })

  it('valida Cloudflare Turnstile fail-closed en register y forgot-password cuando TURNSTILE_SECRET_KEY está configurado', async () => {
    const turnstileEnv = {
      ...env,
      TURNSTILE_SECRET_KEY: 'test-turnstile-secret-key',
    }

    // 1. Sin token en register -> 400
    const missingTokenRes = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '198.51.100.10',
        },
        body: JSON.stringify({
          email: 'turnstile.missing@example.com',
          displayName: 'Ana',
          password: 'Password123!',
        }),
      },
      turnstileEnv
    )
    expect(missingTokenRes.status).toBe(400)

    // 2. Token rechazado por siteverify -> 400
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const invalidTokenRes = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '198.51.100.11',
        },
        body: JSON.stringify({
          email: 'turnstile.invalid@example.com',
          displayName: 'Ana',
          password: 'Password123!',
          turnstileToken: 'bad-token-123',
        }),
      },
      turnstileEnv
    )
    expect(invalidTokenRes.status).toBe(400)
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // 3. Token válido en register -> 201 Created
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const validTokenRes = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '198.51.100.12',
        },
        body: JSON.stringify({
          email: 'turnstile.valid@example.com',
          displayName: 'Ana',
          password: 'Password123!',
          turnstileToken: 'valid-token-456',
        }),
      },
      turnstileEnv
    )
    expect(validTokenRes.status).toBe(201)

    // 4. Sin token en forgot-password -> 400
    const forgotMissingRes = await app.request(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': '198.51.100.13',
        },
        body: JSON.stringify({
          email: 'turnstile.valid@example.com',
        }),
      },
      turnstileEnv
    )
    expect(forgotMissingRes.status).toBe(400)
  })

  it('debe bloquear password spraying desde 1 sola IP contra múltiples correos distintos (IP global 25/15m)', async () => {
    const attackerIp = '198.51.100.200'

    // Cuenta propia del atacante para verificar que acertar un login NO reinicia el contador global por IP
    await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'attacker.own@example.com',
          displayName: 'Attacker',
          password: 'Password123!',
        }),
      },
      env
    )

    // 20 fallos contra correos distintos
    for (let i = 1; i <= 20; i++) {
      const res = await app.request(
        '/api/auth/login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': attackerIp,
          },
          body: JSON.stringify({
            email: `spray.target.${i}@example.com`,
            password: 'CommonPassword123',
          }),
        },
        env
      )
      expect(res.status).toBe(401)
    }

    // Login exitoso en cuenta propia no debe limpiar ip:login_global
    const ownLogin = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': attackerIp,
        },
        body: JSON.stringify({
          email: 'attacker.own@example.com',
          password: 'Password123!',
        }),
      },
      env
    )
    expect(ownLogin.status).toBe(200)

    // 5 fallos más completan el límite de 25 por IP global
    for (let i = 21; i <= 25; i++) {
      const res = await app.request(
        '/api/auth/login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': attackerIp,
          },
          body: JSON.stringify({
            email: `spray.target.${i}@example.com`,
            password: 'CommonPassword123',
          }),
        },
        env
      )
      expect(res.status).toBe(401)
    }

    // El intento 26 con un correo nuevo debe recibir 429 + Retry-After
    const blockedRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': attackerIp,
        },
        body: JSON.stringify({
          email: 'spray.target.26@example.com',
          password: 'CommonPassword123',
        }),
      },
      env
    )

    expect(blockedRes.status).toBe(429)
    expect(Number(blockedRes.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
  })

  it('debe contabilizar intentos concurrentes en paralelo de forma atómica sin errores 500', async () => {
    const burstIp = '198.51.100.201'
    const targetEmail = 'burst.atomic@example.com'

    const burstResponses = await Promise.all(
      Array.from({ length: 6 }, () =>
        app.request(
          '/api/auth/login',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'cf-connecting-ip': burstIp,
            },
            body: JSON.stringify({
              email: targetEmail,
              password: 'WrongPassword123',
            }),
          },
          env
        )
      )
    )

    for (const res of burstResponses) {
      expect([401, 429]).toContain(res.status)
    }

    // Tras 6 intentos fallidos en paralelo, el siguiente debe quedar bloqueado con 429
    const followUp = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-connecting-ip': burstIp,
        },
        body: JSON.stringify({
          email: targetEmail,
          password: 'WrongPassword123',
        }),
      },
      env
    )

    expect(followUp.status).toBe(429)
    expect(Number(followUp.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
  })
})
