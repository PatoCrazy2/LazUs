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
})
