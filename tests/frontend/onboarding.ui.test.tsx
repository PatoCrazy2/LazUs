import { renderToStaticMarkup } from 'react-dom/server'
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

  it('renders SwipeToStartControl with accessible role, label, WebGL canvas layer, and disabled contract', () => {
    const html = renderToStaticMarkup(
      <SwipeToStartControl label="Desliza para comenzar" onComplete={() => {}} />
    )
    expect(html).toContain('role="button"')
    expect(html).toContain('aria-label="Desliza para comenzar"')
    expect(html).toContain('data-testid="liquid-swipe-webgl"')
    expect(html).toContain('Desliza para comenzar')

    const disabledHtml = renderToStaticMarkup(
      <SwipeToStartControl label="Desliza para comenzar" disabled={true} onComplete={() => {}} />
    )
    expect(disabledHtml).toContain('aria-disabled="true"')
    expect(disabledHtml).toContain('tabindex="-1"')
  })

  it('renders PostAuthOnboarding Welcome cleanly without postpone link on first screen', () => {
    const html = renderToStaticMarkup(
      <PostAuthOnboarding
        displayName="Sofía Núñez"
        myTagsCount={0}
        onOpenDigitalCode={() => {}}
        onPostpone={() => {}}
      />
    )
    expect(html).toContain('Hola,')
    expect(html).toContain('Sofía')
    expect(html).toContain('Desliza para comenzar')
    expect(html).not.toContain('Hacerlo después')
  })
})
