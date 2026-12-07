import { describe, expect, it } from 'vitest'
import {
  evaluateWeeklyPhotoCadence,
  getIsoDayOfWeek,
  getWeekStartMonday,
  type PastActivitySummary,
} from '../../server/features/activities/prompt-cadence'

describe('Cadencia semanal de prompts con foto (1 L-V + 1 S-D)', () => {
  it('calcula correctamente el día ISO y el lunes de la semana', () => {
    expect(getIsoDayOfWeek('2026-12-07')).toBe(1) // Lunes
    expect(getIsoDayOfWeek('2026-12-11')).toBe(5) // Viernes
    expect(getIsoDayOfWeek('2026-12-12')).toBe(6) // Sábado
    expect(getIsoDayOfWeek('2026-12-13')).toBe(7) // Domingo

    expect(getWeekStartMonday('2026-12-07')).toBe('2026-12-07')
    expect(getWeekStartMonday('2026-12-10')).toBe('2026-12-07')
    expect(getWeekStartMonday('2026-12-13')).toBe('2026-12-07')
  })

  it('fuerza foto el viernes si no hubo ninguna entre lunes y jueves', () => {
    const past: PastActivitySummary[] = [
      { promptId: 'p4', category: 'play', logicalDate: '2026-12-10', responseType: 'text_only' },
      { promptId: 'p3', category: 'music', logicalDate: '2026-12-09', responseType: 'music' },
      { promptId: 'p2', category: 'memories', logicalDate: '2026-12-08', responseType: 'choice' },
      { promptId: 'p1', category: 'gratitude', logicalDate: '2026-12-07', responseType: 'text_only' },
    ]

    expect(evaluateWeeklyPhotoCadence('2026-12-11', past, () => 0.99)).toBe('prefer')
  })

  it('evita foto entre semana una vez cubierta la cuota semanal', () => {
    const past: PastActivitySummary[] = [
      { promptId: 'p2', category: 'memories', logicalDate: '2026-12-09', responseType: 'text_only' },
      { promptId: 'p1', category: 'daily_checkin', logicalDate: '2026-12-08', responseType: 'photo_only' },
    ]

    expect(evaluateWeeklyPhotoCadence('2026-12-10', past, () => 0)).toBe('avoid')
    expect(evaluateWeeklyPhotoCadence('2026-12-11', past, () => 0)).toBe('avoid')
  })

  it('difiere la foto del sábado al domingo si el viernes ya fue de foto', () => {
    const pastWithFridayPhoto: PastActivitySummary[] = [
      { promptId: 'p5', category: 'romance', logicalDate: '2026-12-11', responseType: 'both' },
    ]

    // Sábado: evita foto para no tener 2 días seguidos
    expect(evaluateWeeklyPhotoCadence('2026-12-12', pastWithFridayPhoto, () => 0)).toBe('avoid')

    // Domingo: fuerza foto para cumplir la cuota del fin de semana
    const pastWithSaturdayText: PastActivitySummary[] = [
      { promptId: 'p6', category: 'play', logicalDate: '2026-12-12', responseType: 'text_only' },
      ...pastWithFridayPhoto,
    ]
    expect(evaluateWeeklyPhotoCadence('2026-12-13', pastWithSaturdayText, () => 0.99)).toBe('prefer')
  })

  it('evita foto el domingo si el sábado ya tuvo actividad con foto', () => {
    const pastWithSaturdayPhoto: PastActivitySummary[] = [
      { promptId: 'p6', category: 'together_irl', logicalDate: '2026-12-12', responseType: 'photo_only' },
    ]

    expect(evaluateWeeklyPhotoCadence('2026-12-13', pastWithSaturdayPhoto, () => 0)).toBe('avoid')
  })
})
