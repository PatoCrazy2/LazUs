import { describe, expect, it } from 'vitest'
import { LiquidChromeText } from '../../src/components/ui/LiquidChromeText'
import { LiquidSilkBackground } from '../../src/components/ui/LiquidSilkBackground'
import { PostAuthOnboarding, SwipeToStartControl } from '../../src/features/couple/components'
import {
  extractFirstName,
  resolveInitialOnboardingStep,
} from '../../src/features/couple/components/onboarding.utils'

describe('Hito 8 Fase 2 - Post-Auth Welcome & Onboarding Contracts', () => {
  it('exports shared visual primitives and onboarding components cleanly', () => {
    expect(LiquidSilkBackground).toBeDefined()
    expect(LiquidChromeText).toBeDefined()
    expect(SwipeToStartControl).toBeDefined()
    expect(PostAuthOnboarding).toBeDefined()
  })

  it('extracts the first name cleanly with accents, ñ, and safe fallback', () => {
    expect(extractFirstName('Emilio García')).toBe('Emilio')
    expect(extractFirstName('  Sofía   Núñez  ')).toBe('Sofía')
    expect(extractFirstName('José')).toBe('José')
    expect(extractFirstName('')).toBe('Amor')
    expect(extractFirstName('   ')).toBe('Amor')
    expect(extractFirstName(null)).toBe('Amor')
    expect(extractFirstName(undefined)).toBe('Amor')
  })

  it('routes to step_bracelet when user has 0 tags and skips to step_partner when user already claimed a tag', () => {
    expect(resolveInitialOnboardingStep(0)).toBe('step_bracelet')
    expect(resolveInitialOnboardingStep(1)).toBe('step_partner')
    expect(resolveInitialOnboardingStep(2)).toBe('step_partner')
  })
})
