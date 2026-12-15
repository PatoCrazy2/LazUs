/**
 * Extrae el primer nombre visible a partir de un nombre completo, evitando mostrar apellidos en la UI.
 */
export function extractFirstName(
  fullName?: string | null,
  fallback = 'Tu pareja'
): string {
  const trimmed = fullName?.trim()
  if (!trimmed) return fallback
  return trimmed.split(/\s+/)[0] || fallback
}
