import type { ActivityResponseType } from '../../../shared'

export type PhotoCadencePreference = 'prefer' | 'avoid' | 'neutral'

export interface PastActivitySummary {
  promptId: string | null
  category: string
  logicalDate: string
  responseType: ActivityResponseType
}

const PHOTO_RESPONSE_TYPES: ReadonlySet<ActivityResponseType> = new Set(['photo_only', 'both'])

export function isPhotoResponseType(responseType: ActivityResponseType): boolean {
  return PHOTO_RESPONSE_TYPES.has(responseType)
}

/**
 * Devuelve el día de la semana ISO (1 = Lunes ... 7 = Domingo) para una fecha YYYY-MM-DD.
 */
export function getIsoDayOfWeek(logicalDate: string): number {
  const [y, m, d] = logicalDate.split('-').map(Number)
  if (!y || !m || !d) return 1
  const dt = new Date(Date.UTC(y, m - 1, d))
  const jsDay = dt.getUTCDay() // 0 = Domingo, 1 = Lunes ... 6 = Sábado
  return jsDay === 0 ? 7 : jsDay
}

/**
 * Devuelve la fecha YYYY-MM-DD del lunes de la semana a la que pertenece `logicalDate`.
 */
export function getWeekStartMonday(logicalDate: string): string {
  const [y, m, d] = logicalDate.split('-').map(Number)
  if (!y || !m || !d) return logicalDate
  const isoDay = getIsoDayOfWeek(logicalDate)
  const dt = new Date(Date.UTC(y, m - 1, d - (isoDay - 1)))
  return dt.toISOString().slice(0, 10)
}

/**
 * Evalúa si hoy conviene priorizar o evitar un prompt con foto (`photo_only` o `both`)
 * para garantizar ~2 actividades con foto por semana:
 * - 1 entre semana (Lunes a Viernes)
 * - 1 en fin de semana (Sábado o Domingo)
 * evitando días consecutivos con foto cuando aún hay margen en la ventana.
 */
export function evaluateWeeklyPhotoCadence(
  logicalDate: string,
  pastActivities: PastActivitySummary[],
  randomFn: () => number = Math.random
): PhotoCadencePreference {
  const isoDay = getIsoDayOfWeek(logicalDate)
  const weekStart = getWeekStartMonday(logicalDate)
  const isWeekend = isoDay >= 6

  let weekdayPhotoCount = 0
  let weekendPhotoCount = 0

  for (const act of pastActivities) {
    if (act.logicalDate < weekStart || act.logicalDate >= logicalDate) continue
    if (!isPhotoResponseType(act.responseType)) continue

    const actDay = getIsoDayOfWeek(act.logicalDate)
    if (actDay <= 5) {
      weekdayPhotoCount += 1
    } else {
      weekendPhotoCount += 1
    }
  }

  const mostRecent = pastActivities[0]
  const yesterdayWasPhoto = mostRecent ? isPhotoResponseType(mostRecent.responseType) : false

  if (!isWeekend) {
    // Entre semana (Lunes = 1 ... Viernes = 5)
    if (weekdayPhotoCount >= 1) {
      return 'avoid'
    }
    if (isoDay === 5) {
      // Último día hábil de la semana sin foto aún: forzar foto
      return 'prefer'
    }
    if (yesterdayWasPhoto) {
      return 'avoid'
    }
    const remainingWeekdays = 6 - isoDay // Lun=5, Mar=4, Mié=3, Jue=2
    return randomFn() < 1 / remainingWeekdays ? 'prefer' : 'neutral'
  }

  // Fin de semana (Sábado = 6, Domingo = 7)
  if (weekendPhotoCount >= 1) {
    return 'avoid'
  }
  if (isoDay === 7) {
    // Domingo sin foto de fin de semana: forzar foto
    return 'prefer'
  }
  // Sábado: si el viernes hubo foto, diferir al domingo para no encimarlas
  if (yesterdayWasPhoto) {
    return 'avoid'
  }
  return randomFn() < 0.5 ? 'prefer' : 'neutral'
}
