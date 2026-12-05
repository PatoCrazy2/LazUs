export const WEEKDAY_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const

const MONTHS_ES_LONG = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const

const MONTHS_ES_SHORT = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const

export interface CalendarCell {
  key: string
  date: string | null
  dayNumber: number | null
}

export function getCurrentLocalMonth(now: Date = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

export function getTodayLocalDate(now: Date = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function parseMonthParts(month: string): { year: number; monthIndex: number } {
  const [yStr, mStr] = month.split('-')
  const year = Number(yStr)
  const monthIndex = Number(mStr) - 1
  return {
    year: Number.isFinite(year) ? year : new Date().getFullYear(),
    monthIndex: Number.isFinite(monthIndex) && monthIndex >= 0 && monthIndex <= 11 ? monthIndex : 0,
  }
}

export function shiftMonth(month: string, delta: number): string {
  const { year, monthIndex } = parseMonthParts(month)
  const date = new Date(year, monthIndex + delta, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function formatMonthTitle(month: string): string {
  const { year, monthIndex } = parseMonthParts(month)
  return `${MONTHS_ES_LONG[monthIndex]} ${year}`
}

export function formatShortDateEs(logicalDate: string): string {
  const [yStr, mStr, dStr] = logicalDate.split('-')
  const year = Number(yStr)
  const monthIndex = Number(mStr) - 1
  const day = Number(dStr)
  if (!Number.isFinite(year) || !Number.isFinite(day) || monthIndex < 0 || monthIndex > 11) {
    return logicalDate
  }
  return `${day} ${MONTHS_ES_SHORT[monthIndex]} ${year}`
}

export function formatEditorialMonthDay(logicalDate: string): string {
  const [, mStr, dStr] = logicalDate.split('-')
  const monthIndex = Number(mStr) - 1
  const day = Number(dStr)
  if (!Number.isFinite(day) || monthIndex < 0 || monthIndex > 11) {
    return logicalDate
  }
  const monthShort = MONTHS_ES_SHORT[monthIndex]
  const capitalized = monthShort.charAt(0).toUpperCase() + monthShort.slice(1)
  return `${capitalized}, ${String(day).padStart(2, '0')}`
}

/**
 * Construye las celdas del mes en formato Lunes -> Domingo usando fechas locales puras.
 */
export function buildCalendarCells(month: string): CalendarCell[] {
  const { year, monthIndex } = parseMonthParts(month)
  const firstOfMonth = new Date(year, monthIndex, 1)
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()

  // getDay(): 0 = Domingo ... 6 = Sábado -> convertir a 0 = Lunes ... 6 = Domingo
  const leadingEmpty = (firstOfMonth.getDay() + 6) % 7
  const cells: CalendarCell[] = []

  for (let i = 0; i < leadingEmpty; i++) {
    cells.push({ key: `${month}-pad-start-${i}`, date: null, dayNumber: null })
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${month}-${String(day).padStart(2, '0')}`
    cells.push({ key: date, date, dayNumber: day })
  }

  const trailingEmpty = (7 - (cells.length % 7)) % 7
  for (let i = 0; i < trailingEmpty; i++) {
    cells.push({ key: `${month}-pad-end-${i}`, date: null, dayNumber: null })
  }

  return cells
}
