const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const TURNSTILE_TIMEOUT_MS = 5_000

export interface VerifyTurnstileOptions {
  secretKey?: string
  token?: string
  remoteIp?: string
  fetchImpl?: typeof fetch
}

export interface VerifyTurnstileResult {
  ok: true
  skipped: boolean
}

function createTurnstileError(message: string): Error & { status: number } {
  const err = new Error(message) as Error & { status: number }
  err.status = 400
  return err
}

/**
 * Valida un token de Cloudflare Turnstile contra `siteverify` (0 dependencias externas, $0/mes).
 * - Si `secretKey` no está configurado (entorno local / tests sin Turnstile), omite de forma explícita.
 * - Si `secretKey` está configurado (producción), aplica fail-closed: exige token válido.
 * - Nunca loguea ni expone `secretKey` ni `token`.
 */
export async function verifyTurnstileToken(
  options: VerifyTurnstileOptions
): Promise<VerifyTurnstileResult> {
  const secretKey = options.secretKey?.trim()
  if (!secretKey) {
    return { ok: true, skipped: true }
  }

  const token = options.token?.trim()
  if (!token) {
    throw createTurnstileError('Completa la verificación de seguridad e intenta de nuevo.')
  }

  const formBody = new URLSearchParams()
  formBody.set('secret', secretKey)
  formBody.set('response', token)
  if (options.remoteIp) {
    formBody.set('remoteip', options.remoteIp)
  }

  const doFetch = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  const startedAt = Date.now()

  let response: Response
  try {
    response = await doFetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody.toString(),
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    })
  } catch (err) {
    console.error('[Turnstile] Error de red al verificar token', {
      error_name: err instanceof Error ? err.name : 'UnknownError',
      latency_ms: Date.now() - startedAt,
    })
    throw createTurnstileError('No pudimos completar la verificación de seguridad. Intenta de nuevo.')
  }

  if (!response.ok) {
    console.warn('[Turnstile] Respuesta HTTP no exitosa de siteverify', {
      status_code: response.status,
      latency_ms: Date.now() - startedAt,
    })
    throw createTurnstileError('No pudimos completar la verificación de seguridad. Intenta de nuevo.')
  }

  let data: { success?: boolean; 'error-codes'?: string[] }
  try {
    data = (await response.json()) as { success?: boolean; 'error-codes'?: string[] }
  } catch {
    throw createTurnstileError('No pudimos completar la verificación de seguridad. Intenta de nuevo.')
  }

  if (data.success !== true) {
    console.warn('[Turnstile] Verificación rechazada', {
      error_codes: Array.isArray(data['error-codes']) ? data['error-codes'] : [],
      latency_ms: Date.now() - startedAt,
    })
    throw createTurnstileError('No pudimos verificar que eres humano. Intenta de nuevo.')
  }

  return { ok: true, skipped: false }
}
