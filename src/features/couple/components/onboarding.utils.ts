import { extractFirstName as extractSharedFirstName } from '../../../lib/displayName'

export type OnboardingStep = 'welcome' | 'step_bracelet' | 'step_partner'

/**
 * Extracts a clean, friendly first name for the welcome liquid-chrome hero.
 */
export function extractFirstName(displayName?: string | null): string {
  return extractSharedFirstName(displayName, 'Amor')
}

/**
 * Determines the first pairing step after Welcome:
 * - No bracelet claimed yet -> Step 1 ("Vincula tu pulsera")
 * - Bracelet already claimed -> Step 2 ("Vincula con tu pareja")
 */
export function resolveInitialOnboardingStep(myTagsCount: number): 'step_bracelet' | 'step_partner' {
  return myTagsCount > 0 ? 'step_partner' : 'step_bracelet'
}

/**
 * Respaldo inteligente para pulseras grabadas con /link/:identifier:
 * si la pulsera ya es propia ('owned_by_me') y el usuario ya tiene pareja activa,
 * redirige al flujo diario /tap/:tagId (actividad / pulso / revelar).
 */
export function shouldRedirectOwnedLinkToTap(
  tagState?: string | null,
  hasPartner?: boolean
): boolean {
  return tagState === 'owned_by_me' && Boolean(hasPartner)
}
