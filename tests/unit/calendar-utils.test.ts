import { describe, expect, it } from 'vitest'
import {
  buildCalendarCells,
  formatMonthTitle,
  formatShortDateEs,
  shiftMonth,
} from '../../src/features/activities/utils/calendar-utils'

describe('calendar-utils', () => {
  it('construye la grilla Lunes->Domingo alineada al primer día del mes', () => {
    // 2026-11-01 es domingo -> 6 celdas vacías al inicio (L-S) + 30 días = 36 -> +6 al final = 42
    const cells = buildCalendarCells('2026-11')
    expect(cells.length % 7).toBe(0)
    expect(cells.slice(0, 6).every((c) => c.date === null)).toBe(true)
    expect(cells[6]).toEqual({ key: '2026-11-01', date: '2026-11-01', dayNumber: 1 })
    expect(cells.filter((c) => c.date !== null)).toHaveLength(30)
  })

  it('navega entre meses cruzando límites de año', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  })

  it('formatea títulos de mes y fechas cortas en español', () => {
    expect(formatMonthTitle('2026-03')).toBe('Marzo 2026')
    expect(formatShortDateEs('2026-02-14')).toBe('14 feb 2026')
  })
})
