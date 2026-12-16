import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../../server'
import { MUSIC_SEARCH_RATE_LIMIT_MAX_ATTEMPTS } from '../../server/features/activities/activities.routes'
import { COUPLE_RESOLVE_RATE_LIMIT_MAX_ATTEMPTS } from '../../server/features/couple/couple.routes'
import { getTestEnv, truncateAuthTables } from '../helpers/db'

const baseEnv = getTestEnv()

async function registerUser(email: string, displayName: string) {
  const res = await app.request(
    '/api/auth/register',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'Password123!',
        displayName,
      }),
    },
    baseEnv
  )
  const setCookie = res.headers.get('set-cookie') || ''
  return { cookie: setCookie.split(';')[0] }
}

describe('Fase 2: CORS Estricto, Cabeceras de Seguridad y Sanitización de Errores', () => {
  beforeEach(async () => {
    await truncateAuthTables()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const prodEnv = {
    ...baseEnv,
    ENVIRONMENT: 'production',
    APP_BASE_URL: 'https://lazus.app',
  }

  it('1. CORS en producción permite únicamente APP_BASE_URL (incluye PATCH) y rechaza orígenes externos o localhost', async () => {
    // Preflight desde https://lazus.app -> permitido con PATCH y credentials
    const allowedPreflight = await app.request(
      '/api/couple/anniversary',
      {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://lazus.app',
          'Access-Control-Request-Method': 'PATCH',
          'Access-Control-Request-Headers': 'Content-Type',
        },
      },
      prodEnv
    )
    expect(allowedPreflight.status).toBe(204)
    expect(allowedPreflight.headers.get('access-control-allow-origin')).toBe('https://lazus.app')
    expect(allowedPreflight.headers.get('access-control-allow-credentials')).toBe('true')
    expect(allowedPreflight.headers.get('access-control-allow-methods')).toContain('PATCH')

    // GET desde https://lazus.app -> permitido
    const allowedGet = await app.request(
      '/api/health',
      {
        method: 'GET',
        headers: { Origin: 'https://lazus.app' },
      },
      prodEnv
    )
    expect(allowedGet.status).toBe(200)
    expect(allowedGet.headers.get('access-control-allow-origin')).toBe('https://lazus.app')

    // Origen externo malicioso -> rechazado (sin Access-Control-Allow-Origin)
    const evilRes = await app.request(
      '/api/health',
      {
        method: 'GET',
        headers: { Origin: 'https://evil.example' },
      },
      prodEnv
    )
    expect(evilRes.headers.get('access-control-allow-origin')).toBeNull()

    // Subdominio/prefijo engañoso -> rechazado
    const spoofedRes = await app.request(
      '/api/health',
      {
        method: 'GET',
        headers: { Origin: 'https://lazus.app.evil.example' },
      },
      prodEnv
    )
    expect(spoofedRes.headers.get('access-control-allow-origin')).toBeNull()

    // localhost en producción -> rechazado
    const localhostInProd = await app.request(
      '/api/health',
      {
        method: 'GET',
        headers: { Origin: 'http://localhost:5173' },
      },
      prodEnv
    )
    expect(localhostInProd.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('2. CORS en development/test permite orígenes locales (localhost / 127.0.0.1) y rechaza orígenes externos', async () => {
    const devEnv = {
      ...baseEnv,
      ENVIRONMENT: 'development',
      APP_BASE_URL: 'http://localhost:5173',
    }

    const localhostRes = await app.request(
      '/api/health',
      { method: 'GET', headers: { Origin: 'http://localhost:5173' } },
      devEnv
    )
    expect(localhostRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')

    const loopbackRes = await app.request(
      '/api/health',
      { method: 'GET', headers: { Origin: 'http://127.0.0.1:8787' } },
      devEnv
    )
    expect(loopbackRes.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:8787')

    const evilInDev = await app.request(
      '/api/health',
      { method: 'GET', headers: { Origin: 'https://evil.example' } },
      devEnv
    )
    expect(evilInDev.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('3. Cabeceras HTTP de seguridad globales presentes y HSTS activo únicamente en producción', async () => {
    const prodRes = await app.request('/api/health', { method: 'GET' }, prodEnv)
    expect(prodRes.status).toBe(200)
    expect(prodRes.headers.get('x-content-type-options')).toBe('nosniff')
    expect(prodRes.headers.get('x-frame-options')).toBe('DENY')
    expect(prodRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(prodRes.headers.get('permissions-policy')).toBe('geolocation=(), payment=(), usb=()')
    expect(prodRes.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'"
    )
    expect(prodRes.headers.get('strict-transport-security')).toBe(
      'max-age=31536000; includeSubDomains'
    )

    const testRes = await app.request('/api/health', { method: 'GET' }, baseEnv)
    expect(testRes.status).toBe(200)
    expect(testRes.headers.get('x-content-type-options')).toBe('nosniff')
    expect(testRes.headers.get('x-frame-options')).toBe('DENY')
    expect(testRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(testRes.headers.get('permissions-policy')).toBe('geolocation=(), payment=(), usb=()')
    expect(testRes.headers.get('strict-transport-security')).toBeNull()
  })

  it('4. Sanitiza /api/health y errores 500 en producción sin filtrar detalles internos SQL/Neon', async () => {
    const brokenDbUrl = 'postgresql://postgres:wrong@127.0.0.1:1/nonexistent_db'

    // A) /api/health en producción ante fallo de BD
    const prodHealthFail = await app.request(
      '/api/health',
      { method: 'GET' },
      { ...prodEnv, DATABASE_URL: brokenDbUrl }
    )
    expect(prodHealthFail.status).toBe(500)
    const prodHealthBody = (await prodHealthFail.json()) as Record<string, unknown>
    expect(prodHealthBody.status).toBe('error')
    expect(prodHealthBody.database).toBe('disconnected')
    expect(typeof prodHealthBody.timestamp).toBe('string')
    expect('error' in prodHealthBody).toBe(false)
    expect('cause' in prodHealthBody).toBe(false)
    expect('stack' in prodHealthBody).toBe(false)
    expect(prodHealthFail.headers.get('x-content-type-options')).toBe('nosniff')

    // B) /api/health en test conserva detalles de depuración
    const testHealthFail = await app.request(
      '/api/health',
      { method: 'GET' },
      { ...baseEnv, DATABASE_URL: brokenDbUrl }
    )
    expect(testHealthFail.status).toBe(500)
    const testHealthBody = (await testHealthFail.json()) as Record<string, unknown>
    expect(testHealthBody.status).toBe('error')
    expect(testHealthBody.database).toBe('disconnected')
    expect(typeof testHealthBody.error).toBe('string')

    // C) Error 500 no controlado (app.onError) en producción: solo mensaje genérico sin stack/cause
    const prodUnhandled500 = await app.request(
      '/api/couple/resolve/LZ-TEST99',
      { method: 'GET' },
      { ...prodEnv, DATABASE_URL: brokenDbUrl }
    )
    expect(prodUnhandled500.status).toBe(500)
    const prod500Body = (await prodUnhandled500.json()) as Record<string, unknown>
    expect(prod500Body).toEqual({ error: 'Error interno del servidor' })
    expect(prodUnhandled500.headers.get('x-frame-options')).toBe('DENY')
    expect(prodUnhandled500.headers.get('strict-transport-security')).toBe(
      'max-age=31536000; includeSubDomains'
    )

    // D) Error 500 no controlado en test conserva detalles para depuración
    const testUnhandled500 = await app.request(
      '/api/couple/resolve/LZ-TEST99',
      { method: 'GET' },
      { ...baseEnv, DATABASE_URL: brokenDbUrl }
    )
    expect(testUnhandled500.status).toBe(500)
    const test500Body = (await testUnhandled500.json()) as Record<string, unknown>
    expect(typeof test500Body.error).toBe('string')
    expect(test500Body.error).not.toBe('Error interno del servidor')
    expect(typeof test500Body.stack).toBe('string')
  })

  it('5. Rate limit en GET /api/couple/resolve/:identifier (30/15min por IP): devuelve 429 + Retry-After y aísla por IP', async () => {
    const ipA = '203.0.113.42'
    const ipB = '203.0.113.99'

    for (let i = 0; i < COUPLE_RESOLVE_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      const res = await app.request(
        `/api/couple/resolve/LZ-ENUM${String(i).padStart(2, '0')}`,
        {
          method: 'GET',
          headers: { 'cf-connecting-ip': ipA },
        },
        baseEnv
      )
      expect(res.status).toBe(200)
    }

    const blocked = await app.request(
      '/api/couple/resolve/LZ-ENUM99',
      {
        method: 'GET',
        headers: { 'cf-connecting-ip': ipA },
      },
      baseEnv
    )
    expect(blocked.status).toBe(429)
    const retryAfter = Number(blocked.headers.get('retry-after'))
    expect(Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 900).toBe(true)

    // Otra IP distinta no resulta bloqueada -> 200
    const otherIpRes = await app.request(
      '/api/couple/resolve/LZ-ENUM99',
      {
        method: 'GET',
        headers: { 'cf-connecting-ip': ipB },
      },
      baseEnv
    )
    expect(otherIpRes.status).toBe(200)
  })

  it('6. Rate limit en GET /api/activities/music/search (30/5min por usuario): devuelve 429 + Retry-After sin llamar a iTunes', async () => {
    const userA = await registerUser('music-rl-a@example.com', 'Ana')
    const userB = await registerUser('music-rl-b@example.com', 'Emilio')

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          resultCount: 1,
          results: [
            {
              trackId: 12345,
              trackName: 'Yellow',
              artistName: 'Coldplay',
              collectionName: 'Parachutes',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
              previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
              trackTimeMillis: 266000,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    })

    for (let i = 0; i < MUSIC_SEARCH_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      const res = await app.request(
        '/api/activities/music/search?q=yellow',
        {
          method: 'GET',
          headers: { Cookie: userA.cookie },
        },
        baseEnv
      )
      expect(res.status).toBe(200)
    }
    expect(fetchSpy).toHaveBeenCalledTimes(MUSIC_SEARCH_RATE_LIMIT_MAX_ATTEMPTS)

    // Solicitud #31 de userA -> 429 + Retry-After y sin nueva llamada a fetch (iTunes)
    const blocked = await app.request(
      '/api/activities/music/search?q=yellow',
      {
        method: 'GET',
        headers: { Cookie: userA.cookie },
      },
      baseEnv
    )
    expect(blocked.status).toBe(429)
    const retryAfter = Number(blocked.headers.get('retry-after'))
    expect(Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 300).toBe(true)
    expect(fetchSpy).toHaveBeenCalledTimes(MUSIC_SEARCH_RATE_LIMIT_MAX_ATTEMPTS)

    // Otro usuario (userB) sigue pudiendo buscar -> 200
    const otherUserRes = await app.request(
      '/api/activities/music/search?q=yellow',
      {
        method: 'GET',
        headers: { Cookie: userB.cookie },
      },
      baseEnv
    )
    expect(otherUserRes.status).toBe(200)
  })

  it('7. JSON mal formado devuelve 400 (nunca 500) en login, registro y recuperar contraseña', async () => {
    const endpoints = ['/api/auth/login', '/api/auth/register', '/api/auth/forgot-password']

    for (const endpoint of endpoints) {
      const res = await app.request(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"email": "broken-json',
        },
        prodEnv
      )

      expect(res.status).toBe(400)
      const body = (await res.json()) as Record<string, unknown>
      expect(body).toEqual({ error: 'Cuerpo JSON mal formado' })
    }
  })

  it('8. Errores de validación Zod devuelven contrato sanitizado { error: string } sin ZodError ni issues', async () => {
    // 1. Campo con mensaje personalizado (correo inválido)
    const invalidEmailRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'no-es-correo', password: 'Password123' }),
      },
      prodEnv
    )
    expect(invalidEmailRes.status).toBe(400)
    const invalidEmailBody = (await invalidEmailRes.json()) as Record<string, unknown>
    expect(Object.keys(invalidEmailBody)).toEqual(['error'])
    expect(typeof invalidEmailBody.error).toBe('string')
    expect(invalidEmailBody.error).toBe('El correo electrónico no es válido')
    expect('issues' in invalidEmailBody).toBe(false)
    expect('success' in invalidEmailBody).toBe(false)

    // 2. Campo extra no permitido (.strict()) -> mensaje genérico sin exponer nombres internos
    const extraKeyRes = await app.request(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'ana@example.com', isAdmin: true }),
      },
      prodEnv
    )
    expect(extraKeyRes.status).toBe(400)
    const extraKeyBody = (await extraKeyRes.json()) as Record<string, unknown>
    expect(extraKeyBody).toEqual({ error: 'Datos de entrada inválidos' })
  })

  it('9. public/_headers define HSTS, Referrer-Policy y CSP calibrada en /* (sin unsafe-eval) y aísla unsafe-eval solo en /assets/cutout.worker-*', () => {
    const raw = readFileSync(resolve(process.cwd(), 'public/_headers'), 'utf8')
    const rawLines = raw
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.trim().length > 0 && !line.trimStart().startsWith('#'))

    const rules = new Map<string, { headers: Map<string, string>; unset: string[] }>()
    let currentPath: string | null = null

    for (const line of rawLines) {
      expect(line.length).toBeLessThan(2000)
      if (!/^\s/.test(line)) {
        currentPath = line.trim()
        rules.set(currentPath, { headers: new Map(), unset: [] })
        continue
      }
      expect(currentPath).not.toBeNull()
      const currentRule = rules.get(currentPath!)!
      const trimmed = line.trim()
      if (trimmed.startsWith('! ')) {
        currentRule.unset.push(trimmed.slice(2).trim().toLowerCase())
        continue
      }
      const match = /^([^:]+):\s*(.+)$/.exec(trimmed)
      expect(match).not.toBeNull()
      currentRule.headers.set(match![1].toLowerCase(), match![2])
    }

    // 1. Regla raíz /* (HTML y scripts principales de la PWA): sin unsafe-eval ni unsafe-inline
    const rootRule = rules.get('/*')
    expect(rootRule).toBeDefined()
    const headers = rootRule!.headers

    expect(headers.get('strict-transport-security')).toBe('max-age=31536000; includeSubDomains')
    expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(headers.get('x-content-type-options')).toBe('nosniff')
    expect(headers.get('x-frame-options')).toBe('DENY')
    expect(headers.get('permissions-policy')).toBe('geolocation=(), payment=(), usb=()')

    const parseCspDirectives = (csp: string) =>
      new Map<string, string>(
        csp
          .split(';')
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => {
            const [name, ...rest] = part.split(/\s+/)
            return [name, rest.join(' ')]
          })
      )

    const directives = parseCspDirectives(headers.get('content-security-policy') || '')
    const scriptSrc = directives.get('script-src') || ''
    expect(scriptSrc).not.toContain("'unsafe-inline'")
    expect(scriptSrc).not.toContain("'unsafe-eval'")
    expect(scriptSrc).toContain("'self'")
    expect(scriptSrc).toContain("'wasm-unsafe-eval'")
    expect(scriptSrc).toContain('https://challenges.cloudflare.com')

    expect(directives.get('frame-src')).toContain('https://challenges.cloudflare.com')
    expect(directives.get('worker-src')).toContain("'self'")
    expect(directives.get('worker-src')).toContain('blob:')
    expect(directives.get('connect-src')).toContain('wss://lazus.app')
    expect(directives.get('connect-src')).toContain('https://*.r2.cloudflarestorage.com')
    expect(directives.get('connect-src')).toContain('https://itunes.apple.com')
    expect(directives.get('img-src')).toContain('https://*.r2.cloudflarestorage.com')
    expect(directives.get('img-src')).toContain('https://*.mzstatic.com')
    expect(directives.get('img-src')).toContain('https://*.googleusercontent.com')
    expect(directives.get('media-src')).toContain('https://*.itunes.apple.com')
    expect(directives.get('style-src')).toContain('https://fonts.googleapis.com')
    expect(directives.get('font-src')).toContain('https://fonts.gstatic.com')
    expect(directives.get('object-src')).toBe("'none'")
    expect(directives.get('frame-ancestors')).toBe("'none'")

    // 2. Regla aislada /assets/cutout.worker-*: reemplaza CSP heredada con `! Content-Security-Policy`
    //    y habilita `'unsafe-eval'` únicamente en el Worker dedicado para Emscripten embind + ndarray
    const workerRule = rules.get('/assets/cutout.worker-*')
    expect(workerRule).toBeDefined()
    expect(workerRule!.unset).toContain('content-security-policy')
    const workerDirectives = parseCspDirectives(
      workerRule!.headers.get('content-security-policy') || ''
    )
    const workerScriptSrc = workerDirectives.get('script-src') || ''
    expect(workerScriptSrc).not.toContain("'unsafe-inline'")
    expect(workerScriptSrc).toContain("'self'")
    expect(workerScriptSrc).toContain("'unsafe-eval'")
    expect(workerScriptSrc).toContain("'wasm-unsafe-eval'")
    expect(workerScriptSrc).toContain('blob:')
    expect(workerDirectives.get('connect-src')).toContain("'self'")
    expect(workerDirectives.get('connect-src')).toContain('blob:')
    expect(workerDirectives.get('object-src')).toBe("'none'")
  })
})
