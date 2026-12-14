import { zValidator } from '@hono/zod-validator'
import type { z } from 'zod'

function extractSafeValidationMessage(
  issues: ReadonlyArray<{ code?: string; message?: string }>
): string {
  const first = issues[0]
  if (!first) {
    return 'Datos de entrada inválidos'
  }
  if (first.code === 'unrecognized_keys') {
    return 'Datos de entrada inválidos'
  }
  const message = first.message?.trim()
  if (!message || /^(Invalid input:|Expected )/i.test(message)) {
    return 'Datos de entrada inválidos'
  }
  return message
}

/**
 * Validador JSON basado en Zod con respuesta de error sanitizada.
 * Evita exponer el objeto crudo `ZodError` (`issues`, `code`, `expected`, regexes)
 * y responde siempre con el contrato uniforme `{ error: string }` (HTTP 400).
 */
export function jsonValidator<T extends z.ZodType>(schema: T) {
  return zValidator('json', schema, (result, c) => {
    if (!result.success) {
      return c.json(
        { error: extractSafeValidationMessage(result.error.issues) },
        400
      )
    }
  })
}
