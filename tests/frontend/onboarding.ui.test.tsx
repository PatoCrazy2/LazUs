import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LiquidChromeText } from '../../src/components/ui/LiquidChromeText'
import {
  LiquidSilkBackdropHost,
  LiquidSilkBackground,
} from '../../src/components/ui/LiquidSilkBackground'
import { AuthBurstHost } from '../../src/features/auth/components'
import { authTransitionStore } from '../../src/features/auth/store/authTransition'
import {
  NfcTapToPayRadar,
  PostAuthOnboarding,
  SwipeToStartControl,
  ViscousGlitterCrown,
} from '../../src/features/couple/components'
import {
  requestGyroscopePermissionFromGesture,
  requiresExplicitGyroscopePermission,
} from '../../src/features/couple/hooks/useViscousGyroscope'
import {
  extractFirstName,
  resolveInitialOnboardingStep,
} from '../../src/features/couple/components/onboarding.utils'
import {
  LIQUID_SILK_RELEASE_GRACE_MS,
  liquidSilkBackdropStore,
} from '../../src/lib/liquidSilkBackdropStore'

describe('Hito 8 Fase 2 - Post-Auth Welcome, Backdrop Continuity & Burst Handoff Contracts', () => {
  afterEach(() => {
    liquidSilkBackdropStore.reset()
    authTransitionStore.resetBurst()
    authTransitionStore.finish()
    vi.useRealTimers()
  })

  it('exports shared visual primitives, persistent hosts, and onboarding components cleanly', () => {
    expect(LiquidSilkBackground).toBeDefined()
    expect(LiquidSilkBackdropHost).toBeDefined()
    expect(AuthBurstHost).toBeDefined()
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

  it('keeps LiquidSilkBackdropHost continuously mounted across route handoffs within the grace window and releases afterwards', () => {
    vi.useFakeTimers()

    expect(liquidSilkBackdropStore.getSnapshot()).toEqual({
      isMounted: false,
      pulseActive: false,
    })

    // 1. Login screen acquires backdrop
    const releaseLogin = liquidSilkBackdropStore.acquire(false)
    expect(liquidSilkBackdropStore.getSnapshot()).toEqual({
      isMounted: true,
      pulseActive: false,
    })

    // 2. Route handoff: Login unmounts, Onboarding mounts 16ms later -> never drops isMounted!
    releaseLogin()
    vi.advanceTimersByTime(16)
    expect(liquidSilkBackdropStore.getSnapshot().isMounted).toBe(true)

    const releaseOnboarding = liquidSilkBackdropStore.acquire(true)
    vi.advanceTimersByTime(LIQUID_SILK_RELEASE_GRACE_MS + 50)
    expect(liquidSilkBackdropStore.getSnapshot()).toEqual({
      isMounted: true,
      pulseActive: true,
    })

    // 3. Entering paired white Dashboard releases backdrop after grace window
    releaseOnboarding()
    expect(liquidSilkBackdropStore.getSnapshot().isMounted).toBe(true)
    vi.advanceTimersByTime(LIQUID_SILK_RELEASE_GRACE_MS)
    expect(liquidSilkBackdropStore.getSnapshot()).toEqual({
      isMounted: false,
      pulseActive: false,
    })
  })

  it('orchestrates T_POP navigation beneath the evaporating mist and records recent pop once', () => {
    const onPop = vi.fn()
    const burstId = authTransitionStore.startBurst({
      anchor: { startCenterX: 195, startCenterY: 600, width: 340, height: 54 },
      shouldReduceMotion: false,
      onPop,
    })

    expect(authTransitionStore.getBurstSnapshot()?.id).toBe(burstId)
    expect(onPop).not.toHaveBeenCalled()

    // T_POP fires navigation immediately while keeping burst overlay alive for remaining micro-mist
    authTransitionStore.notifyBurstPop(burstId)
    expect(onPop).toHaveBeenCalledTimes(1)
    expect(authTransitionStore.getBurstSnapshot()?.id).toBe(burstId)
    expect(authTransitionStore.consumeRecentBurstPop()).toBe(true)
    expect(authTransitionStore.consumeRecentBurstPop()).toBe(false)

    // T_END unmounts burst overlay without double-invoking onPop
    authTransitionStore.completeBurst(burstId)
    expect(onPop).toHaveBeenCalledTimes(1)
    expect(authTransitionStore.getBurstSnapshot()).toBeNull()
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
        enteredFromAuthBurst={true}
        onOpenDigitalCode={() => {}}
        onPostpone={() => {}}
      />
    )
    expect(html).toContain('Hola,')
    expect(html).toContain('Sofía')
    expect(html).toContain('Desliza para comenzar')
    expect(html).not.toContain('Hacerlo después')
  })

  it('renders NfcTapToPayRadar with top crystal visor, viscous glitter crown, contactless emblem, and close/postpone controls without digital code', async () => {
    expect(ViscousGlitterCrown).toBeDefined()
    expect(requiresExplicitGyroscopePermission()).toBe(false)
    await expect(requestGyroscopePermissionFromGesture()).resolves.toBe('unsupported')

    const html = renderToStaticMarkup(
      <NfcTapToPayRadar
        onClose={() => {}}
        onPostpone={() => {}}
      />
    )
    expect(html).toContain('data-testid="nfc-tap-to-pay-radar"')
    expect(html).toContain('data-testid="nfc-crystal-visor"')
    expect(html).toContain('data-testid="viscous-glitter-crown"')
    expect(html).toContain('Acerca aquí tu pulsera')
    expect(html).toContain('Vincular pulsera')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('alt="LazUs"')
    expect(html).toContain('aria-label="Cerrar lector NFC y volver"')
    expect(html).not.toContain('Usar código digital')
    expect(html).toContain('Hacerlo después')
  })
})
