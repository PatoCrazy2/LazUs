import { Resend } from 'resend'
import { extractErrorMeta, log } from '../../lib/logger'

export interface EmailServiceConfig {
  resendApiKey?: string
  fromEmail?: string
  appBaseUrl?: string
  environment?: string
}

export interface SendVerificationEmailParams {
  email: string
  displayName: string
  token: string
}

export interface SendPasswordResetEmailParams {
  email: string
  displayName: string
  token: string
}

const EMAIL_LOGO_URL = 'https://lazus.app/apple-touch-icon.png'

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

interface LazUsEmailTemplateOptions {
  preheader: string
  eyebrow: string
  heading: string
  bodyParagraphs: string[]
  ctaLabel: string
  ctaUrl: string
  footnote: string
}

function buildLazUsEmailLayout(options: LazUsEmailTemplateOptions): string {
  const safePreheader = escapeHtml(options.preheader)
  const safeEyebrow = escapeHtml(options.eyebrow)
  const safeHeading = escapeHtml(options.heading)
  const safeCtaLabel = escapeHtml(options.ctaLabel)
  const safeCtaUrl = escapeHtml(options.ctaUrl)
  const safeFootnote = escapeHtml(options.footnote)
  const bodyHtml = options.bodyParagraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#3A1E37;">${paragraph}</p>`
    )
    .join('')

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${safeHeading}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#FFF6FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
      ${safePreheader}
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFF6FA;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background-color:#FFFFFF;border:1px solid #F7DCEB;border-radius:24px;box-shadow:0 12px 32px rgba(42,24,41,0.06);">
            <tr>
              <td style="padding:32px 28px 28px 28px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td align="left" style="padding-bottom:20px;">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td style="vertical-align:middle;padding-right:10px;">
                            <img src="${EMAIL_LOGO_URL}" alt="LazUs" width="36" height="36" style="display:block;width:36px;height:36px;border-radius:10px;border:0;" />
                          </td>
                          <td style="vertical-align:middle;">
                            <span style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#1F0F1E;">LazUs</span>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding-bottom:6px;">
                      <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#FFEAF4;color:#C82874;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
                        ${safeEyebrow}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding-top:8px;padding-bottom:14px;">
                      <h1 style="margin:0;font-size:22px;line-height:1.25;font-weight:700;letter-spacing:-0.02em;color:#1F0F1E;">
                        ${safeHeading}
                      </h1>
                    </td>
                  </tr>
                  <tr>
                    <td>
                      ${bodyHtml}
                    </td>
                  </tr>
                  <tr>
                    <td align="left" style="padding-top:10px;padding-bottom:22px;">
                      <a href="${safeCtaUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#C82874;color:#FFFFFF;font-size:15px;font-weight:600;text-decoration:none;padding:14px 28px;border-radius:999px;letter-spacing:-0.01em;">
                        ${safeCtaLabel}
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:16px;border-radius:16px;background-color:#FFF9FC;border:1px solid #F7DCEB;">
                      <p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#5C3D58;">
                        Si el botón no funciona, copia y pega este enlace en tu navegador:
                      </p>
                      <p style="margin:0;font-size:12px;line-height:1.45;word-break:break-all;">
                        <a href="${safeCtaUrl}" target="_blank" rel="noopener noreferrer" style="color:#C82874;text-decoration:underline;">${safeCtaUrl}</a>
                      </p>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding-top:20px;border-top:1px solid #F7DCEB;margin-top:20px;">
                      <p style="margin:14px 0 0 0;font-size:12px;line-height:1.5;color:#7A5C75;">
                        ${safeFootnote}
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
            <tr>
              <td align="center" style="padding-top:16px;font-size:11.5px;color:#8E6F88;">
                LazUs · Un espacio privado para los dos · lazus.app
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

export class EmailService {
  private resend: Resend | null = null
  private fromEmail: string
  private appBaseUrl: string
  private isDevelopment: boolean

  constructor(config: EmailServiceConfig) {
    if (config.resendApiKey) {
      this.resend = new Resend(config.resendApiKey)
    }
    this.fromEmail = config.fromEmail || 'LazUs <onboarding@resend.dev>'
    this.appBaseUrl = (config.appBaseUrl || 'http://localhost:5173').replace(/\/$/, '')
    const envName = config.environment || process.env.ENVIRONMENT || process.env.NODE_ENV
    this.isDevelopment = envName === 'development'
  }

  /**
   * Envía correo de verificación de email (anti-prefetching vía POST).
   * Invariante canónica (§2.8): Envío resiliente y no bloqueante.
   */
  async sendVerificationEmail(params: SendVerificationEmailParams): Promise<boolean> {
    const verificationUrl = `${this.appBaseUrl}/verify-email?token=${encodeURIComponent(params.token)}`
    const safeName = escapeHtml(params.displayName.trim() || 'hola')

    if (this.isDevelopment) {
      console.info(`[EmailService] Enlace de verificación generado: ${verificationUrl}`)
    }

    if (!this.resend) {
      log.warn('email_smtp_skipped', {
        event_type: 'verification',
        reason: 'missing_api_key',
      })
      return false
    }

    const html = buildLazUsEmailLayout({
      preheader: 'Confirma tu correo para mantener seguro tu espacio compartido en LazUs.',
      eyebrow: 'Verificación de cuenta',
      heading: `¡Hola, ${params.displayName.trim() || 'bienvenido'}!`,
      bodyParagraphs: [
        `Gracias por crear tu espacio en <strong>LazUs</strong>, ${safeName}.`,
        'Confirma tu dirección de correo con un toque para proteger tu cuenta y recibir avisos importantes de tu pareja.',
      ],
      ctaLabel: 'Confirmar mi correo',
      ctaUrl: verificationUrl,
      footnote: 'Si no creaste esta cuenta en LazUs, puedes ignorar este correo de forma segura.',
    })

    const text = [
      `¡Hola, ${params.displayName.trim() || 'bienvenido'}!`,
      '',
      'Gracias por crear tu espacio en LazUs.',
      'Confirma tu dirección de correo abriendo este enlace:',
      verificationUrl,
      '',
      'Si no creaste esta cuenta, puedes ignorar este mensaje.',
      'LazUs · lazus.app',
    ].join('\n')

    try {
      const { error } = await this.resend.emails.send({
        from: this.fromEmail,
        to: params.email,
        subject: 'Confirma tu correo en LazUs',
        html,
        text,
      })

      if (error) {
        log.error('email_send_failed', {
          event_type: 'verification',
          ...extractErrorMeta(error),
        })
        return false
      }

      return true
    } catch (err) {
      log.error('email_send_exception', {
        event_type: 'verification',
        ...extractErrorMeta(err),
      })
      return false
    }
  }

  /**
   * Envía correo de recuperación de contraseña.
   * Invariante canónica (§2.8): Envío resiliente y no bloqueante.
   */
  async sendPasswordResetEmail(params: SendPasswordResetEmailParams): Promise<boolean> {
    const resetUrl = `${this.appBaseUrl}/reset-password?token=${encodeURIComponent(params.token)}`
    const safeName = escapeHtml(params.displayName.trim() || 'hola')

    if (this.isDevelopment) {
      console.info(`[EmailService] Enlace de recuperación generado: ${resetUrl}`)
    }

    if (!this.resend) {
      log.warn('email_smtp_skipped', {
        event_type: 'password_reset',
        reason: 'missing_api_key',
      })
      return false
    }

    const html = buildLazUsEmailLayout({
      preheader: 'Usa este enlace para elegir una nueva contraseña en LazUs (expira en 1 hora).',
      eyebrow: 'Seguridad de cuenta',
      heading: 'Restablece tu contraseña',
      bodyParagraphs: [
        `Hola, <strong>${safeName}</strong>.`,
        'Recibimos una solicitud para cambiar la contraseña de tu cuenta en LazUs. Toca el botón para elegir una nueva:',
      ],
      ctaLabel: 'Crear nueva contraseña',
      ctaUrl: resetUrl,
      footnote:
        'Este enlace expira en 1 hora. Si no solicitaste este cambio, puedes ignorar este correo.',
    })

    const text = [
      `Hola, ${params.displayName.trim() || 'hola'}.`,
      '',
      'Recibimos una solicitud para restablecer tu contraseña en LazUs.',
      'Abre este enlace para elegir una nueva (expira en 1 hora):',
      resetUrl,
      '',
      'Si no solicitaste este cambio, puedes ignorar este mensaje.',
      'LazUs · lazus.app',
    ].join('\n')

    try {
      const { error } = await this.resend.emails.send({
        from: this.fromEmail,
        to: params.email,
        subject: 'Restablece tu contraseña en LazUs',
        html,
        text,
      })

      if (error) {
        log.error('email_send_failed', {
          event_type: 'password_reset',
          ...extractErrorMeta(error),
        })
        return false
      }

      return true
    } catch (err) {
      log.error('email_send_exception', {
        event_type: 'password_reset',
        ...extractErrorMeta(err),
      })
      return false
    }
  }
}
