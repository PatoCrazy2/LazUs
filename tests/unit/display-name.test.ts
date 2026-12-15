import { describe, expect, it } from 'vitest'
import { extractFirstName } from '../../src/lib/displayName'

describe('extractFirstName', () => {
  it('devuelve únicamente el primer nombre sin apellidos', () => {
    expect(extractFirstName('Sofía Núñez')).toBe('Sofía')
    expect(extractFirstName('  Emilio   Escobedo García  ')).toBe('Emilio')
    expect(extractFirstName('Luz')).toBe('Luz')
  })

  it('usa el fallback por defecto o personalizado cuando el nombre está vacío', () => {
    expect(extractFirstName('')).toBe('Tu pareja')
    expect(extractFirstName('   ')).toBe('Tu pareja')
    expect(extractFirstName(null)).toBe('Tu pareja')
    expect(extractFirstName(undefined)).toBe('Tu pareja')
    expect(extractFirstName(null, 'Amor')).toBe('Amor')
    expect(extractFirstName('', 'tu pareja')).toBe('tu pareja')
  })
})
