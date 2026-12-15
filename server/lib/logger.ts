export type LogLevel = 'info' | 'warn' | 'error'

export interface AllowedLogMeta {
  couple_id?: string | null
  activity_id?: string | null
  method?: string
  route?: string
  status_code?: number
  latency_ms?: number
  error_name?: string
  error_code?: string
  error_codes?: string[]
  error_names?: string[]
  status_codes?: number[]
  event_type?: string
  cron?: string
  reason?: string
  sent_count?: number
  pruned_count?: number
  failed_count?: number
  evaluated_count?: number
  matched_count?: number
  notified_count?: number
  skipped_count?: number
  deleted_count?: number
  compiled_count?: number
  scanned_count?: number
  candidates_count?: number
  referenced_count?: number
  deleted_attempts?: number
  deleted_tokens?: number
  deleted_sessions?: number
}

const ALLOWED_STRING_FIELDS = new Set<string>([
  'couple_id',
  'activity_id',
  'method',
  'route',
  'error_name',
  'error_code',
  'event_type',
  'cron',
  'reason',
])

const NULLABLE_STRING_FIELDS = new Set<string>(['couple_id', 'activity_id'])

const ALLOWED_NUMBER_FIELDS = new Set<string>([
  'status_code',
  'latency_ms',
  'sent_count',
  'pruned_count',
  'failed_count',
  'evaluated_count',
  'matched_count',
  'notified_count',
  'skipped_count',
  'deleted_count',
  'compiled_count',
  'scanned_count',
  'candidates_count',
  'referenced_count',
  'deleted_attempts',
  'deleted_tokens',
  'deleted_sessions',
])

const ALLOWED_STRING_ARRAY_FIELDS = new Set<string>(['error_codes', 'error_names'])
const ALLOWED_NUMBER_ARRAY_FIELDS = new Set<string>(['status_codes'])

const MAX_STRING_LENGTH = 160
const MAX_ARRAY_STRING_LENGTH = 64
const MAX_ARRAY_ITEMS = 20

function sanitizeString(key: string, value: string): string {
  const cleaned = key === 'route' ? value.split('?')[0] ?? value : value
  return cleaned.length > MAX_STRING_LENGTH ? cleaned.slice(0, MAX_STRING_LENGTH) : cleaned
}

/**
 * Filtra metadatos contra una lista estricta de campos técnicos permitidos.
 * Cualquier campo con potencial PII (email, token, caption, content, media_key,
 * error.message, headers, query strings, etc.) se descarta físicamente antes de emitir el log.
 */
export function sanitizeLogMeta(meta?: Record<string, unknown>): AllowedLogMeta {
  if (!meta || typeof meta !== 'object') {
    return {}
  }

  const safe: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined) continue

    if (ALLOWED_STRING_FIELDS.has(key)) {
      if (typeof value === 'string') {
        safe[key] = sanitizeString(key, value)
      } else if (value === null && NULLABLE_STRING_FIELDS.has(key)) {
        safe[key] = null
      }
      continue
    }

    if (ALLOWED_NUMBER_FIELDS.has(key)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        safe[key] = value
      }
      continue
    }

    if (ALLOWED_STRING_ARRAY_FIELDS.has(key)) {
      if (Array.isArray(value)) {
        safe[key] = value
          .filter((item): item is string => typeof item === 'string')
          .slice(0, MAX_ARRAY_ITEMS)
          .map((item) =>
            item.length > MAX_ARRAY_STRING_LENGTH
              ? item.slice(0, MAX_ARRAY_STRING_LENGTH)
              : item
          )
      }
      continue
    }

    if (ALLOWED_NUMBER_ARRAY_FIELDS.has(key)) {
      if (Array.isArray(value)) {
        safe[key] = value
          .filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
          .slice(0, MAX_ARRAY_ITEMS)
      }
    }
  }

  return safe as AllowedLogMeta
}

/**
 * Extrae únicamente metadatos técnicos no sensibles de un error (nombre, código, status HTTP).
 * Nunca incluye `error.message` ni `stack`, evitando fugas de emails, SQL params o tokens.
 */
export function extractErrorMeta(
  err: unknown
): Pick<AllowedLogMeta, 'error_name' | 'error_code' | 'status_code'> {
  const result: Pick<AllowedLogMeta, 'error_name' | 'error_code' | 'status_code'> = {
    error_name: 'UnknownError',
  }

  if (err instanceof Error) {
    result.error_name = err.name || 'Error'
  } else if (err && typeof err === 'object' && 'name' in err && typeof err.name === 'string') {
    result.error_name = err.name
  }

  if (err && typeof err === 'object') {
    const record = err as {
      code?: unknown
      statusCode?: unknown
      cause?: { code?: unknown }
    }
    const rawCode = record.cause?.code ?? record.code
    if (typeof rawCode === 'string' && rawCode.length > 0) {
      result.error_code = rawCode
    }
    if (typeof record.statusCode === 'number' && Number.isFinite(record.statusCode)) {
      result.status_code = record.statusCode
    }
  }

  return result
}

function emit(level: LogLevel, event: string, meta?: AllowedLogMeta): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event: sanitizeString('event', event),
    ...sanitizeLogMeta(meta as Record<string, unknown> | undefined),
  }
  const line = JSON.stringify(entry)
  if (level === 'error') {
    console.error(line)
  } else if (level === 'warn') {
    console.warn(line)
  } else {
    console.info(line)
  }
}

export const log = {
  info(event: string, meta?: AllowedLogMeta): void {
    emit('info', event, meta)
  },
  warn(event: string, meta?: AllowedLogMeta): void {
    emit('warn', event, meta)
  },
  error(event: string, meta?: AllowedLogMeta): void {
    emit('error', event, meta)
  },
}
