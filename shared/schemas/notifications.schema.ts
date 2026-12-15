import { z } from 'zod'

const BASE64_OR_URL_REGEX = /^[A-Za-z0-9+/_-]+=*$/

function decodeBase64Bytes(value: string): Uint8Array | null {
  const cleaned = value.trim().replace(/-/g, '+').replace(/_/g, '/')
  if (!cleaned) return null
  const padded = cleaned.padEnd(cleaned.length + ((4 - (cleaned.length % 4)) % 4), '=')
  try {
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  } catch {
    return null
  }
}

function isUncompressedP256PublicKey(value: string): boolean {
  const bytes = decodeBase64Bytes(value)
  return bytes !== null && bytes.length === 65 && bytes[0] === 0x04
}

function decodeBase64ByteLength(value: string): number {
  const bytes = decodeBase64Bytes(value)
  return bytes ? bytes.length : -1
}

const ALLOWED_PUSH_EXACT_HOSTS = new Set([
  'push.apple.com',
  'fcm.googleapis.com',
  'android.googleapis.com',
])

const ALLOWED_PUSH_SUBDOMAIN_SUFFIXES = [
  '.push.apple.com',
  '.push.services.mozilla.com',
  '.notify.windows.com',
  '.push.samsungosp.com',
] as const

/**
 * Valida estrictamente que el endpoint Web Push pertenezca a un proveedor oficial
 * sobre HTTPS sin puerto personalizado ni credenciales (protección anti-SSRF).
 */
export function isAllowedWebPushEndpoint(rawUrl: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:') return false
  if (parsed.port !== '') return false
  if (parsed.username !== '' || parsed.password !== '') return false

  const hostname = parsed.hostname.toLowerCase()
  if (!hostname || hostname.startsWith('.') || hostname.endsWith('.') || hostname.includes('..')) {
    return false
  }

  if (ALLOWED_PUSH_EXACT_HOSTS.has(hostname)) {
    return true
  }

  return ALLOWED_PUSH_SUBDOMAIN_SUFFIXES.some(
    (suffix) => hostname.endsWith(suffix) && hostname.length > suffix.length
  )
}

export const PushEndpointSchema = z
  .string()
  .trim()
  .url('El endpoint de suscripción debe ser una URL válida')
  .max(2048, 'El endpoint de suscripción excede el tamaño máximo permitido')
  .refine(
    isAllowedWebPushEndpoint,
    'El endpoint Web Push debe usar HTTPS en un proveedor oficial soportado sin puerto personalizado'
  )

export const PushSubscriptionKeysSchema = z.object({
  p256dh: z
    .string()
    .trim()
    .regex(BASE64_OR_URL_REGEX, 'Clave p256dh con formato base64 inválido')
    .refine(
      isUncompressedP256PublicKey,
      'La clave p256dh debe corresponder a un punto P-256 sin comprimir de 65 bytes (prefijo 0x04)'
    ),
  auth: z
    .string()
    .trim()
    .regex(BASE64_OR_URL_REGEX, 'Clave auth con formato base64 inválido')
    .refine(
      (val) => decodeBase64ByteLength(val) === 16,
      'La clave auth debe tener exactamente 16 bytes'
    ),
})

export type PushSubscriptionKeys = z.infer<typeof PushSubscriptionKeysSchema>

export const PushSubscriptionInputSchema = z.object({
  endpoint: PushEndpointSchema,
  keys: PushSubscriptionKeysSchema,
  user_agent: z.string().trim().max(255).optional(),
})

export type PushSubscriptionInput = z.infer<typeof PushSubscriptionInputSchema>

export const UnsubscribePushInputSchema = z.object({
  endpoint: PushEndpointSchema,
})

export type UnsubscribePushInput = z.infer<typeof UnsubscribePushInputSchema>

export const TestPushInputSchema = z.object({
  endpoint: PushEndpointSchema,
  delay_seconds: z.number().int().min(0).max(10).default(3),
})

export type TestPushInput = z.infer<typeof TestPushInputSchema>

export const VapidPublicKeyResponseSchema = z.object({
  enabled: z.boolean(),
  public_key: z.string().min(80).max(140).nullable(),
})

export type VapidPublicKeyResponse = z.infer<typeof VapidPublicKeyResponseSchema>

export const PushStatusResponseSchema = z.object({
  enabled: z.boolean(),
  subscribed: z.boolean(),
  subscriptions_count: z.number().int().min(0),
  current_device_subscribed: z.boolean(),
})

export type PushStatusResponse = z.infer<typeof PushStatusResponseSchema>

export const PushSubscriptionMutationResponseSchema = z.object({
  status: z.literal('success'),
  subscribed: z.boolean(),
  subscriptions_count: z.number().int().min(0),
})

export type PushSubscriptionMutationResponse = z.infer<
  typeof PushSubscriptionMutationResponseSchema
>

export const TestPushResponseSchema = z.object({
  status: z.enum(['scheduled', 'sent', 'disabled']),
  delay_seconds: z.number().int().min(0).max(10),
})

export type TestPushResponse = z.infer<typeof TestPushResponseSchema>

// --- Contrato Zero-Leak para Payloads Web Push (compartido con src/sw.ts) ---

export const PushNotificationTagSchema = z.enum([
  'lazus-affection',
  'lazus-daily-activity',
  'lazus-mural',
  'lazus-anniversary',
  'lazus-test',
])

export type PushNotificationTag = z.infer<typeof PushNotificationTagSchema>

export const SafePushPayloadSchema = z
  .object({
    title: z.string().min(1).max(80),
    body: z.string().min(1).max(180),
    tag: PushNotificationTagSchema,
    renotify: z.boolean().default(true),
    url: z
      .string()
      .min(1)
      .max(256)
      .refine(
        (u) => u.startsWith('/') && !u.startsWith('//'),
        'La URL de la notificación debe ser una ruta interna relativa'
      ),
  })
  .strict()

export type SafePushPayload = z.infer<typeof SafePushPayloadSchema>

export const LAZUS_PUSH_SIGNAL_TYPE = 'LAZUS_PUSH_SIGNAL' as const

export const LazusPushSignalMessageSchema = z
  .object({
    type: z.literal(LAZUS_PUSH_SIGNAL_TYPE),
    tag: PushNotificationTagSchema,
  })
  .strict()

export type LazusPushSignalMessage = z.infer<typeof LazusPushSignalMessageSchema>

export const LAZUS_NOTIFICATION_NAVIGATE_TYPE = 'LAZUS_NOTIFICATION_NAVIGATE' as const

export const LazusNotificationNavigateMessageSchema = z
  .object({
    type: z.literal(LAZUS_NOTIFICATION_NAVIGATE_TYPE),
    url: z
      .string()
      .min(1)
      .max(256)
      .refine(
        (u) => u.startsWith('/') && !u.startsWith('//'),
        'La URL de navegación debe ser una ruta interna relativa'
      ),
  })
  .strict()

export type LazusNotificationNavigateMessage = z.infer<
  typeof LazusNotificationNavigateMessageSchema
>
