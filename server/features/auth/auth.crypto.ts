/**
 * Módulo de Criptografía Web Crypto estándar.
 * Totalmente compatible con Cloudflare Workers, Node.js 20+ y navegadores modernos.
 */

// Comparación en tiempo constante para mitigar ataques de temporización (timing attacks)
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false
  }
  let result = 0
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return result === 0
}

// Convertir ArrayBuffer o Uint8Array a cadena hexadecimal
export function bufferToHex(buffer: ArrayBufferLike | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

// Convertir cadena hexadecimal a Uint8Array
export function hexToBuffer(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16)
  }
  return bytes
}

// Generar bytes aleatorios criptográficamente seguros
export function getRandomBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  crypto.getRandomValues(bytes)
  return bytes
}

// Generar token aleatorio en formato hexadecimal seguro (longitud = bytes * 2)
export function generateRandomToken(bytes = 32): string {
  return bufferToHex(getRandomBytes(bytes))
}

// Generar hash SHA-256 de una cadena
export async function sha256Hash(data: string): Promise<string> {
  const encoder = new TextEncoder()
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(data))
  return bufferToHex(digest)
}

// Base64URL encoding y decoding para PKCE y tokens de estado
export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function base64UrlDecode(str: string): Uint8Array {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/')
  while (base64.length % 4) {
    base64 += '='
  }
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

const PBKDF2_ITERATIONS = 100000
const PBKDF2_KEY_LEN = 32 // 256 bits
const DUMMY_PBKDF2_SALT_HEX = '000102030405060708090a0b0c0d0e0f'
const DUMMY_PBKDF2_HASH_HEX = '0'.repeat(64)

async function derivePbkdf2Hex(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<string> {
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  )

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_KEY_LEN * 8
  )

  return bufferToHex(derivedBits)
}

/**
 * Hashear contraseña utilizando PBKDF2 con salt criptográfico de 16 bytes y 100,000 iteraciones.
 * Formato resultante: pbkdf2:sha256:100000:<salt_hex>:<hash_hex>
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = getRandomBytes(16)
  const saltHex = bufferToHex(salt)
  const hashHex = await derivePbkdf2Hex(password, salt, PBKDF2_ITERATIONS)

  return `pbkdf2:sha256:${PBKDF2_ITERATIONS}:${saltHex}:${hashHex}`
}

/**
 * Verificar contraseña contra el hash almacenado en formato PBKDF2.
 * Invariante canónica (§2.9): Tolerancia estricta a password_hash = NULL / undefined.
 * Ejecuta una derivación PBKDF2 dummy cuando el hash es nulo o inválido para igualar
 * latencia (anti-enumeración por timing) y retorna false sin arrojar excepción 500.
 */
export async function verifyPassword(
  password: string,
  storedHash?: string | null
): Promise<boolean> {
  let iterations = PBKDF2_ITERATIONS
  let saltHex = DUMMY_PBKDF2_SALT_HEX
  let originalHashHex = DUMMY_PBKDF2_HASH_HEX
  let hasValidStoredHash = false

  if (storedHash && typeof storedHash === 'string') {
    const parts = storedHash.split(':')
    if (parts.length === 5 && parts[0] === 'pbkdf2' && parts[1] === 'sha256') {
      const parsedIterations = parseInt(parts[2], 10)
      if (!isNaN(parsedIterations) && parsedIterations > 0 && parts[3] && parts[4]) {
        iterations = parsedIterations
        saltHex = parts[3]
        originalHashHex = parts[4]
        hasValidStoredHash = true
      }
    }
  }

  const salt = hexToBuffer(saltHex)
  const computedHashHex = await derivePbkdf2Hex(password, salt, iterations)
  const matches = timingSafeEqual(computedHashHex, originalHashHex)

  return hasValidStoredHash && matches
}

/**
 * Firma HMAC-SHA256 para estado de OAuth (OAuth State Signature)
 */
export async function signOAuthState(
  payload: Record<string, unknown>,
  secret: string
): Promise<string> {
  const encoder = new TextEncoder()
  const payloadStr = JSON.stringify(payload)
  const payloadBase64 = base64UrlEncode(encoder.encode(payloadStr))

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )

  const signatureBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(payloadBase64)
  )

  const signatureHex = bufferToHex(signatureBuffer)
  return `${payloadBase64}.${signatureHex}`
}

export async function verifyOAuthState<T = Record<string, unknown>>(
  signedState: string,
  secret: string
): Promise<T | null> {
  if (!signedState || !signedState.includes('.')) {
    return null
  }

  const [payloadBase64, providedSignatureHex] = signedState.split('.')
  if (!payloadBase64 || !providedSignatureHex) {
    return null
  }

  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )

  const expectedSignatureBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(payloadBase64)
  )

  const expectedSignatureHex = bufferToHex(expectedSignatureBuffer)
  if (!timingSafeEqual(providedSignatureHex, expectedSignatureHex)) {
    return null
  }

  try {
    const jsonStr = new TextDecoder().decode(base64UrlDecode(payloadBase64))
    return JSON.parse(jsonStr) as T
  } catch {
    return null
  }
}

/**
 * Generador PKCE para Google OAuth 2.0 (RFC 7636)
 */
export async function generatePkcePair(): Promise<{
  codeVerifier: string
  codeChallenge: string
}> {
  const randomBytes = getRandomBytes(32)
  const codeVerifier = base64UrlEncode(randomBytes)

  const encoder = new TextEncoder()
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(codeVerifier))
  const codeChallenge = base64UrlEncode(new Uint8Array(digest))

  return { codeVerifier, codeChallenge }
}

export async function verifyCodeChallenge(
  codeVerifier: string,
  codeChallenge: string
): Promise<boolean> {
  const encoder = new TextEncoder()
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(codeVerifier))
  const computedChallenge = base64UrlEncode(new Uint8Array(digest))
  return timingSafeEqual(computedChallenge, codeChallenge)
}
