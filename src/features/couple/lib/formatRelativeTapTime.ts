export function formatRelativeTapTime(isoDate: string | null): string {
  if (!isoDate) return 'Sin uso aún'
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) return 'Sin uso aún'

  const diffMs = Math.max(0, Date.now() - parsed.getTime())
  const diffMinutes = Math.floor(diffMs / 60_000)
  if (diffMinutes < 1) return 'Hace un momento'
  if (diffMinutes < 60) return `Hace ${diffMinutes} min`

  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) return `Hace ${diffHours} h`

  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Ayer'
  if (diffDays < 7) return `Hace ${diffDays} días`

  return parsed.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
}
