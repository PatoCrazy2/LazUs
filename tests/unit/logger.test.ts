import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractErrorMeta, log, sanitizeLogMeta } from '../../server/lib/logger'

describe('Structured Logger (allowlist & Zero-PII)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps allowed technical fields and strips PII / sensitive keys', () => {
    const dirty = {
      couple_id: 'couple-123',
      activity_id: 'act-456',
      method: 'POST',
      route: '/api/activities/:id/submit?token=secret-tok',
      status_code: 201,
      latency_ms: 42,
      error_name: 'ValidationError',
      error_code: '23505',
      // Campos prohibidos / PII que deben descartarse siempre
      token: 'secret-tok',
      email: 'alex@lazus.app',
      password: 'SuperSecretPassword!',
      caption: 'Respuesta secreta antes del reveal',
      content: 'Texto privado de pareja',
      media_key: 'couples/couple-123/photo.webp',
      message: 'SQL error for alex@lazus.app',
      error_message: 'Bearer eyJhbGciOi...',
      headers: { cookie: 'session=abc' },
      endpoint: 'https://fcm.googleapis.com/fcm/send/secret',
    } as Record<string, unknown>

    const clean = sanitizeLogMeta(dirty)

    expect(clean).toEqual({
      couple_id: 'couple-123',
      activity_id: 'act-456',
      method: 'POST',
      route: '/api/activities/:id/submit',
      status_code: 201,
      latency_ms: 42,
      error_name: 'ValidationError',
      error_code: '23505',
    })

    const serialized = JSON.stringify(clean)
    expect(serialized).not.toContain('secret-tok')
    expect(serialized).not.toContain('alex@lazus.app')
    expect(serialized).not.toContain('SuperSecretPassword')
    expect(serialized).not.toContain('Respuesta secreta')
    expect(serialized).not.toContain('photo.webp')
    expect(serialized).not.toContain('eyJhbGciOi')
    expect(serialized).not.toContain('fcm.googleapis.com')
  })

  it('extractErrorMeta extracts only name, code, and statusCode without message or stack', () => {
    const pgErr = Object.assign(new Error('duplicate key value violates unique constraint for alex@lazus.app'), {
      cause: { code: '23505' },
    })
    const meta = extractErrorMeta(pgErr)

    expect(meta).toEqual({
      error_name: 'Error',
      error_code: '23505',
    })
    expect(JSON.stringify(meta)).not.toContain('alex@lazus.app')

    const resendErr = {
      name: 'validation_error',
      statusCode: 422,
      message: 'The `to` field alex@lazus.app is invalid',
    }
    const resendMeta = extractErrorMeta(resendErr)
    expect(resendMeta).toEqual({
      error_name: 'validation_error',
      status_code: 422,
    })
    expect(JSON.stringify(resendMeta)).not.toContain('alex@lazus.app')
  })

  it('emits single-line JSON via console.info, console.warn, and console.error', () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    log.info('http_request', {
      method: 'GET',
      route: '/api/health',
      status_code: 200,
      latency_ms: 11,
      ...({ email: 'leak@lazus.app', token: 'tok_leak' } as Record<string, unknown>),
    })
    log.warn('turnstile_http_error', { status_code: 503, latency_ms: 210 })
    log.error('http_unhandled_error', { status_code: 500, error_name: 'TypeError' })

    expect(infoSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalledTimes(1)

    const infoRaw = String(infoSpy.mock.calls[0][0])
    expect(infoRaw).not.toContain('leak@lazus.app')
    expect(infoRaw).not.toContain('tok_leak')
    const parsedInfo = JSON.parse(infoRaw) as Record<string, unknown>
    expect(parsedInfo.level).toBe('info')
    expect(parsedInfo.event).toBe('http_request')
    expect(parsedInfo.method).toBe('GET')
    expect(parsedInfo.route).toBe('/api/health')
    expect(parsedInfo.status_code).toBe(200)
    expect(parsedInfo.latency_ms).toBe(11)
    expect(typeof parsedInfo.ts).toBe('string')

    const parsedWarn = JSON.parse(String(warnSpy.mock.calls[0][0])) as Record<string, unknown>
    expect(parsedWarn.level).toBe('warn')
    expect(parsedWarn.event).toBe('turnstile_http_error')

    const parsedError = JSON.parse(String(errorSpy.mock.calls[0][0])) as Record<string, unknown>
    expect(parsedError.level).toBe('error')
    expect(parsedError.event).toBe('http_unhandled_error')
    expect(parsedError.error_name).toBe('TypeError')
  })
})
