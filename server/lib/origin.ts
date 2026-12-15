export interface OriginPolicyEnv {
  ENVIRONMENT?: string
  APP_BASE_URL?: string
}

export function isProductionEnv(env?: Pick<OriginPolicyEnv, 'ENVIRONMENT'>): boolean {
  const value = (
    env?.ENVIRONMENT ||
    process.env.ENVIRONMENT ||
    process.env.NODE_ENV ||
    'development'
  )
    .toLowerCase()
    .trim()
  return value === 'production'
}

export function parseOrigin(raw?: string | null): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.origin
  } catch {
    return null
  }
}

export function isLocalDevOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  } catch {
    return false
  }
}

/**
 * Política estricta de origen compartida entre CORS, WebSocket upgrade (B1) y CSRF (B6):
 * - En producción: permite únicamente el origen exacto configurado en APP_BASE_URL.
 * - En development/test: permite APP_BASE_URL y orígenes loopback locales (localhost / 127.0.0.1).
 * - Rechaza cualquier origen externo, nulo ('null') o mal formado.
 */
export function resolveAllowedOrigin(
  requestOrigin: string | null | undefined,
  env?: OriginPolicyEnv
): string | null {
  if (!requestOrigin) return null

  const normalizedOrigin = parseOrigin(requestOrigin)
  if (!normalizedOrigin || normalizedOrigin !== requestOrigin) {
    return null
  }

  const configuredOrigin = parseOrigin(env?.APP_BASE_URL || process.env.APP_BASE_URL)
  if (configuredOrigin && normalizedOrigin === configuredOrigin) {
    return normalizedOrigin
  }

  if (isProductionEnv(env)) {
    return null
  }

  if (isLocalDevOrigin(normalizedOrigin)) {
    return normalizedOrigin
  }

  return null
}

const MUTATING_HTTP_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export interface CsrfValidationResult {
  allowed: boolean
  reason?: string
}

/**
 * Defensa CSRF en profundidad para rutas mutantes `/api/*` (B6):
 * Complementa `SameSite=Lax` validando `Sec-Fetch-Site`, `Origin` y `Referer`.
 * - Bloquea solicitudes `Sec-Fetch-Site: cross-site`.
 * - En `same-site` exige `Origin` válido según `resolveAllowedOrigin`.
 * - Si llega `Origin` (en cualquier entorno), debe pasar `resolveAllowedOrigin` (bloquea `Origin: null` y orígenes externos).
 * - Si no llegan `Origin` ni `Sec-Fetch-Site`, valida `Referer` si existe; en producción, exige alguna cabecera de origen cuando viaja la cookie `lazus_session`.
 */
export function validateCsrfHeaders(
  method: string,
  headers: Pick<Headers, 'get'>,
  env?: OriginPolicyEnv
): CsrfValidationResult {
  if (!MUTATING_HTTP_METHODS.has(method.toUpperCase())) {
    return { allowed: true }
  }

  const secFetchSite = headers.get('sec-fetch-site')?.trim().toLowerCase() || null
  const origin = headers.get('origin')?.trim() || null
  const referer = headers.get('referer')?.trim() || null
  const cookie = headers.get('cookie') || ''
  const hasSessionCookie = /(?:^|;\s*)lazus_session=/.test(cookie)

  if (secFetchSite) {
    if (secFetchSite === 'cross-site') {
      return { allowed: false, reason: 'Solicitud cross-site bloqueada por protección CSRF' }
    }
    if (secFetchSite === 'same-site') {
      if (!origin || !resolveAllowedOrigin(origin, env)) {
        return { allowed: false, reason: 'Origen same-site no autorizado por protección CSRF' }
      }
      return { allowed: true }
    }
    if (secFetchSite === 'same-origin') {
      if (origin && !resolveAllowedOrigin(origin, env)) {
        return { allowed: false, reason: 'Origen no permitido por protección CSRF' }
      }
      return { allowed: true }
    }
    // Otros valores (ej. 'none'): validar Origin si viene; en producción con sesión exigir Origin permitido
    if (origin) {
      if (!resolveAllowedOrigin(origin, env)) {
        return { allowed: false, reason: 'Origen no permitido por protección CSRF' }
      }
      return { allowed: true }
    }
    if (isProductionEnv(env) && hasSessionCookie) {
      return { allowed: false, reason: 'Cabecera Origin requerida por protección CSRF' }
    }
    return { allowed: true }
  }

  if (origin !== null) {
    if (!resolveAllowedOrigin(origin, env)) {
      return { allowed: false, reason: 'Origen no permitido por protección CSRF' }
    }
    return { allowed: true }
  }

  if (referer !== null) {
    const refererOrigin = parseOrigin(referer)
    if (!refererOrigin || !resolveAllowedOrigin(refererOrigin, env)) {
      return { allowed: false, reason: 'Origen de referencia no permitido por protección CSRF' }
    }
    return { allowed: true }
  }

  if (isProductionEnv(env) && hasSessionCookie) {
    return {
      allowed: false,
      reason: 'Se requiere cabecera Origin o Sec-Fetch-Site en solicitudes autenticadas',
    }
  }

  return { allowed: true }
}
