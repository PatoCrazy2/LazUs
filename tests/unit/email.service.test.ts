import { describe, expect, it, vi } from 'vitest'
import { EmailService } from '../../server/features/auth/email.service'

describe('EmailService (Gmail Liquid Crystal templates & privacy)', () => {
  it('generates warm LazUs HTML + plain text for verification emails and escapes displayName', async () => {
    const sendMock = vi.fn().mockResolvedValue({ data: { id: 'email_123' }, error: null })
    const service = new EmailService({
      resendApiKey: 're_test_key',
      fromEmail: 'LazUs <hola@lazus.app>',
      appBaseUrl: 'https://lazus.app',
      environment: 'production',
    })
    ;(service as unknown as { resend: { emails: { send: typeof sendMock } } }).resend = {
      emails: { send: sendMock },
    }

    const logSpy = vi.spyOn(console, 'info').mockImplementation(() => {})

    const ok = await service.sendVerificationEmail({
      email: 'alex@lazus.app',
      displayName: '<script>Alex</script>',
      token: 'tok+123/abc',
    })

    expect(ok).toBe(true)
    expect(sendMock).toHaveBeenCalledTimes(1)
    const payload = sendMock.mock.calls[0][0] as {
      from: string
      to: string
      subject: string
      html: string
      text: string
    }

    expect(payload.from).toBe('LazUs <hola@lazus.app>')
    expect(payload.to).toBe('alex@lazus.app')
    expect(payload.subject).toBe('Confirma tu correo en LazUs')
    expect(payload.html).toContain('#FFF6FA')
    expect(payload.html).toContain('#C82874')
    expect(payload.html).toContain('https://lazus.app/verify-email?token=tok%2B123%2Fabc')
    expect(payload.html).toContain('&lt;script&gt;Alex&lt;/script&gt;')
    expect(payload.html).not.toContain('<script>Alex</script>')
    expect(payload.text).toContain('https://lazus.app/verify-email?token=tok%2B123%2Fabc')

    // Production privacy guard: never log token/url in production
    expect(logSpy).not.toHaveBeenCalled()
    logSpy.mockRestore()
  })

  it('generates warm LazUs HTML + plain text for password reset emails', async () => {
    const sendMock = vi.fn().mockResolvedValue({ data: { id: 'email_456' }, error: null })
    const service = new EmailService({
      resendApiKey: 're_test_key',
      fromEmail: 'LazUs <hola@lazus.app>',
      appBaseUrl: 'https://lazus.app/',
      environment: 'development',
    })
    ;(service as unknown as { resend: { emails: { send: typeof sendMock } } }).resend = {
      emails: { send: sendMock },
    }

    const logSpy = vi.spyOn(console, 'info').mockImplementation(() => {})

    const ok = await service.sendPasswordResetEmail({
      email: 'sam@lazus.app',
      displayName: 'Sam',
      token: 'reset-tok-999',
    })

    expect(ok).toBe(true)
    const payload = sendMock.mock.calls[0][0] as {
      subject: string
      html: string
      text: string
    }

    expect(payload.subject).toBe('Restablece tu contraseña en LazUs')
    expect(payload.html).toContain('https://lazus.app/reset-password?token=reset-tok-999')
    expect(payload.html).toContain('Crear nueva contraseña')
    expect(payload.text).toContain('https://lazus.app/reset-password?token=reset-tok-999')
    expect(logSpy).toHaveBeenCalledTimes(1)
    logSpy.mockRestore()
  })

  it('never logs token URLs outside explicit development environment (e.g. staging/preview)', async () => {
    const sendMock = vi.fn().mockResolvedValue({ data: { id: 'email_789' }, error: null })
    const service = new EmailService({
      resendApiKey: 're_test_key',
      fromEmail: 'LazUs <hola@lazus.app>',
      appBaseUrl: 'https://preview.lazus.app',
      environment: 'staging',
    })
    ;(service as unknown as { resend: { emails: { send: typeof sendMock } } }).resend = {
      emails: { send: sendMock },
    }

    const logSpy = vi.spyOn(console, 'info').mockImplementation(() => {})

    const ok = await service.sendVerificationEmail({
      email: 'alex@lazus.app',
      displayName: 'Alex',
      token: 'staging-secret-token',
    })

    expect(ok).toBe(true)
    expect(logSpy).not.toHaveBeenCalled()
    logSpy.mockRestore()
  })

  it('sanitizes Resend error logs so recipient email and raw error message never leak', async () => {
    const sendMock = vi.fn().mockResolvedValue({
      data: null,
      error: {
        name: 'validation_error',
        statusCode: 422,
        message: 'Unable to send to alex@lazus.app',
      },
    })
    const service = new EmailService({
      resendApiKey: 're_test_key',
      fromEmail: 'LazUs <hola@lazus.app>',
      appBaseUrl: 'https://lazus.app',
      environment: 'production',
    })
    ;(service as unknown as { resend: { emails: { send: typeof sendMock } } }).resend = {
      emails: { send: sendMock },
    }

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const ok = await service.sendVerificationEmail({
      email: 'alex@lazus.app',
      displayName: 'Alex',
      token: 'tok-no-leak',
    })

    expect(ok).toBe(false)
    expect(errorSpy).toHaveBeenCalledTimes(1)
    const rawLog = String(errorSpy.mock.calls[0][0])
    expect(rawLog).not.toContain('alex@lazus.app')
    expect(rawLog).not.toContain('tok-no-leak')
    expect(rawLog).not.toContain('Unable to send')

    const parsed = JSON.parse(rawLog) as Record<string, unknown>
    expect(parsed.event).toBe('email_send_failed')
    expect(parsed.event_type).toBe('verification')
    expect(parsed.error_name).toBe('validation_error')
    expect(parsed.status_code).toBe(422)
    errorSpy.mockRestore()
  })
})
