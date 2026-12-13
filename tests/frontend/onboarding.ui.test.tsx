import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => vi.fn(),
  }
})
import { LiquidChromeHeartBubble } from '../../src/components/ui/LiquidChromeHeartBubble'
import { LiquidChromeText } from '../../src/components/ui/LiquidChromeText'
import {
  LiquidSilkBackdropHost,
  LiquidSilkBackground,
} from '../../src/components/ui/LiquidSilkBackground'
import { PairingSuccessScene } from '../../src/components/ui/PairingSuccessScene'
import { AuthBurstHost } from '../../src/features/auth/components'
import { authTransitionStore } from '../../src/features/auth/store/authTransition'
import {
  AutoClaimSuccess,
  LinkStatusCard,
  NfcTapToPayRadar,
  PairingRitualScreen,
  PairingSettingsModal,
  PostAuthOnboarding,
  SwipeToStartControl,
  ViscousGlitterCrown,
} from '../../src/features/couple/components'
import { CouplePairedCelebrationOverlay } from '../../src/features/realtime/components/CouplePairedCelebrationOverlay'
import {
  applyPairedCoupleToCache,
  COUPLE_CURRENT_QUERY_KEY,
  coupleCurrentQueryKey,
  hasPairingCelebrationBeenShown,
  markPairingCelebrationShown,
  resetPairingCelebrationTracker,
} from '../../src/features/couple/hooks/useCouple'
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
    resetPairingCelebrationTracker()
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

    expect(liquidSilkBackdropStore.getSnapshot()).toMatchObject({
      isMounted: false,
      pulseActive: false,
    })

    // 1. Login screen acquires backdrop
    const releaseLogin = liquidSilkBackdropStore.acquire(false)
    expect(liquidSilkBackdropStore.getSnapshot()).toMatchObject({
      isMounted: true,
      pulseActive: false,
    })

    // 2. Route handoff: Login unmounts, Onboarding mounts 16ms later -> never drops isMounted!
    releaseLogin()
    vi.advanceTimersByTime(16)
    expect(liquidSilkBackdropStore.getSnapshot().isMounted).toBe(true)

    const releaseOnboarding = liquidSilkBackdropStore.acquire(true)
    vi.advanceTimersByTime(LIQUID_SILK_RELEASE_GRACE_MS + 50)
    expect(liquidSilkBackdropStore.getSnapshot()).toMatchObject({
      isMounted: true,
      pulseActive: true,
      elevated: false,
    })

    // 2b. Elevated celebration acquires root backdrop at z-[45] without duplicating WebGL
    const releaseElevated = liquidSilkBackdropStore.acquire(true, true)
    expect(liquidSilkBackdropStore.getSnapshot()).toMatchObject({
      isMounted: true,
      pulseActive: true,
      elevated: true,
    })
    releaseElevated()
    expect(liquidSilkBackdropStore.getSnapshot()).toMatchObject({
      isMounted: true,
      pulseActive: true,
      elevated: false,
    })

    // 3. Entering paired white Dashboard releases backdrop after grace window
    releaseOnboarding()
    expect(liquidSilkBackdropStore.getSnapshot().isMounted).toBe(true)
    vi.advanceTimersByTime(LIQUID_SILK_RELEASE_GRACE_MS)
    expect(liquidSilkBackdropStore.getSnapshot()).toMatchObject({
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
    expect(html).toContain('Solo falta conectar con tu pareja.')
    expect(html).toContain('Desliza para comenzar')
    expect(html).not.toContain('Hacerlo después')
  })

  it('renders PostAuthOnboarding dual pairing card (bracelet or digital code) on first step when myTagsCount is 0', () => {
    const html = renderToStaticMarkup(
      <PostAuthOnboarding
        displayName="Sofía Núñez"
        myTagsCount={0}
        initialStep="step_bracelet"
        onOpenDigitalCode={() => {}}
        onPostpone={() => {}}
      />
    )
    expect(html).toContain('Conecta tu espacio')
    expect(html).toContain('Elige cómo vincularte')
    expect(html).toContain('Vincular con pulsera')
    expect(html).toContain('Vincular con código')
    expect(html).toContain('¿Aún no tienes pulsera? Consíguela aquí')
    expect(html).toContain('Hacerlo después')
    expect(html).not.toContain('Paso 1 de 2')
  })

  it('renders NfcTapToPayRadar with top crystal visor, viscous glitter crown, contactless emblem, and close control only', async () => {
    expect(ViscousGlitterCrown).toBeDefined()
    expect(requiresExplicitGyroscopePermission()).toBe(false)
    await expect(requestGyroscopePermissionFromGesture()).resolves.toBe('unsupported')

    const html = renderToStaticMarkup(
      <NfcTapToPayRadar onClose={() => {}} />
    )
    expect(html).toContain('data-testid="nfc-tap-to-pay-radar"')
    expect(html).toContain('data-testid="nfc-crystal-visor"')
    expect(html).toContain('data-testid="viscous-glitter-crown"')
    expect(html).toContain('Acerca aquí tu pulsera')
    expect(html).toContain('Vincula tu pulsera')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('alt="LazUs"')
    expect(html).toContain('aria-label="Cerrar lector NFC y volver"')
    expect(html).not.toContain('Usar código digital')
    expect(html).not.toContain('Hacerlo después')
  })

  it('renders AutoClaimSuccess seamlessly in detecting visor phase and linked choreography phase', () => {
    const detectingHtml = renderToStaticMarkup(
      <AutoClaimSuccess
        phase="detecting"
        userName="Emilio García"
        onContinue={() => {}}
        onOpenDigitalCode={() => {}}
      />
    )
    expect(detectingHtml).toContain('data-testid="auto-claim-visor-scene"')
    expect(detectingHtml).toContain('data-phase="detecting"')
    expect(detectingHtml).toContain('data-stage="detecting"')
    expect(detectingHtml).toContain('data-testid="viscous-glitter-crown"')
    expect(detectingHtml).toContain('Acerca aquí tu pulsera')
    expect(detectingHtml).not.toContain('Vincular con código')

    const linkedHtml = renderToStaticMarkup(
      <AutoClaimSuccess
        phase="linked"
        userName="Emilio García"
        onContinue={() => {}}
        onOpenDigitalCode={() => {}}
      />
    )
    expect(linkedHtml).toContain('data-phase="linked"')
    expect(linkedHtml).toContain('data-stage="visor"')
    expect(linkedHtml).toContain('data-testid="viscous-glitter-crown"')
    expect(linkedHtml).not.toContain('Acerca aquí tu pulsera')
  })

  it('mounts PostAuthOnboarding directly on Paso 2 when initialStep="step_partner" is supplied', () => {
    const html = renderToStaticMarkup(
      <PostAuthOnboarding
        displayName="Sofía Núñez"
        myTagsCount={1}
        initialStep="step_partner"
        onOpenDigitalCode={() => {}}
        onPostpone={() => {}}
      />
    )
    expect(html).toContain('Último paso')
    expect(html).toContain('Vincula con tu pareja')
    expect(html).not.toContain('Desliza para comenzar')
    expect(html).not.toContain('Paso 1 de 2')
    expect(html).not.toContain('Paso 2 de 2')
  })

  it('renders LinkStatusCard variants with LiquidCrystalCard and contextual chrome CTAs', () => {
    const ownedUnpairedHtml = renderToStaticMarkup(
      <LinkStatusCard
        variant="owned_by_me"
        hasPartner={false}
        onPrimaryAction={() => {}}
      />
    )
    expect(ownedUnpairedHtml).toContain('data-variant="owned_by_me"')
    expect(ownedUnpairedHtml).toContain('Esta pulsera ya es tuya')
    expect(ownedUnpairedHtml).toContain('Vincular con mi pareja')
    expect(ownedUnpairedHtml).toContain('data-testid="liquid-crystal-card-webgl"')

    const errorHtml = renderToStaticMarkup(
      <LinkStatusCard
        variant="error"
        errorMessage="Sin conexión al servidor"
        onPrimaryAction={() => {}}
        onSecondaryAction={() => {}}
      />
    )
    expect(errorHtml).toContain('No se pudo vincular')
    expect(errorHtml).toContain('Sin conexión al servidor')
    expect(errorHtml).toContain('Reintentar')
    expect(errorHtml).toContain('Volver al inicio')

    const alreadyPairedHtml = renderToStaticMarkup(
      <LinkStatusCard variant="already_paired" onPrimaryAction={() => {}} />
    )
    expect(alreadyPairedHtml).toContain('Pulsera ya vinculada')

    const invalidHtml = renderToStaticMarkup(
      <LinkStatusCard variant="invalid" onPrimaryAction={() => {}} />
    )
    expect(invalidHtml).toContain('Enlace no disponible')
  })

  it('scopes couple current query key per userId to prevent stale bracelet cache leaking across accounts', () => {
    const keyUserA = coupleCurrentQueryKey('user-a')
    const keyUserB = coupleCurrentQueryKey('user-b')
    expect(keyUserA).toEqual([...COUPLE_CURRENT_QUERY_KEY, 'user-a'])
    expect(keyUserB).toEqual([...COUPLE_CURRENT_QUERY_KEY, 'user-b'])
    expect(keyUserA).not.toEqual(keyUserB)
    expect(coupleCurrentQueryKey(null)).toEqual(COUPLE_CURRENT_QUERY_KEY)
  })
})

describe('Hito 8 Fase 4 - Direct Step 2 Radar, Liquid Chrome Heart Ritual & Phased Fullscreen Celebration', () => {
  it('opens NfcTapToPayRadar directly in Paso 2 when initialNfcRadarOpen=true (zero double-click from AutoClaimSuccess)', () => {
    const html = renderToStaticMarkup(
      <PostAuthOnboarding
        displayName="Sofía Núñez"
        myTagsCount={1}
        initialStep="step_partner"
        initialNfcRadarOpen={true}
        onOpenDigitalCode={() => {}}
        onPostpone={() => {}}
      />
    )
    expect(html).toContain('data-testid="nfc-tap-to-pay-radar"')
    expect(html).toContain('Vincula con tu pareja')
    expect(html).toContain('Acerca aquí su pulsera')
    expect(html).not.toContain('Paso 2 de 2')
  })

  it('renders PairingRitualScreen with LiquidChromeHeartBubble, chrome partner first name, and no pill badges', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <PairingRitualScreen
          identifier="TAG-PARTNER-01"
          partnerName="Sofía Núñez"
          skipIntro={true}
          onSuccess={() => {}}
          onCancel={() => {}}
        />
      </QueryClientProvider>
    )

    expect(html).toContain('data-testid="pairing-ritual-screen"')
    expect(html).toContain('data-stage="ready"')
    expect(html).toContain('data-testid="liquid-chrome-heart-bubble"')
    expect(html).toContain('data-testid="liquid-crystal-card-webgl"')
    expect(html).toContain('Te vincularás con')
    expect(html).toContain('Sofía')
    expect(html).toContain('Aceptar y vincularnos')
    expect(html).toContain('Ahora no, volver a mi espacio')
    expect(html).not.toContain('Ritual de unión')
    expect(html).not.toContain('¿Deseas vincularte con')
  })

  it('renders LiquidChromeHeartBubble and PairingSuccessScene Phase 2 with animated chrome name and manual CTA', () => {
    const bubbleHtml = renderToStaticMarkup(<LiquidChromeHeartBubble size={92} />)
    expect(bubbleHtml).toContain('data-testid="liquid-chrome-heart-bubble"')

    const sceneHtml = renderToStaticMarkup(
      <PairingSuccessScene
        partnerFirstName="Emilio"
        burstMode="button_morph"
        burstAnchor={{ startCenterX: 195, startCenterY: 600, width: 300, height: 54 }}
        skipBurst={true}
        onContinue={() => {}}
      />
    )
    expect(sceneHtml).toContain('data-testid="pairing-success-scene"')
    expect(sceneHtml).toContain('data-stage="ready"')
    expect(sceneHtml).toContain('Ahora estás con')
    expect(sceneHtml).toContain('Emilio')
    expect(sceneHtml).toContain(
      'Su espacio privado ya está listo para sus retos diarios y recuerdos.'
    )
    expect(sceneHtml).toContain('Ir a nuestro espacio')
  })

  it('renders CouplePairedCelebrationOverlay interactively when active and inert when null', () => {
    const idleHtml = renderToStaticMarkup(
      <CouplePairedCelebrationOverlay celebration={null} />
    )
    expect(idleHtml).toContain('data-testid="couple-paired-celebration-overlay"')
    expect(idleHtml).toContain('aria-live="assertive"')
    expect(idleHtml).toContain('pointer-events-none')
    expect(idleHtml).not.toContain('Ir a nuestro espacio')

    const activeHtml = renderToStaticMarkup(
      <CouplePairedCelebrationOverlay
        celebration={{
          id: 1,
          coupleId: 'couple-123',
          partnerDisplayName: 'Emilio García',
          recipientUserId: 'user-a',
        }}
        skipBurst={true}
        onDismiss={() => {}}
      />
    )
    expect(activeHtml).toContain('pointer-events-auto')
    expect(activeHtml).toContain('Ahora estás con')
    expect(activeHtml).toContain('Emilio')
    expect(activeHtml).toContain('Ir a nuestro espacio')
  })

  it('hydrates couple cache immediately from PairCoupleResponse while preserving my_tags and deduplicates pairing celebration per coupleId', () => {
    const coupleId = 'couple-instant-001'
    const previous = {
      couple: null,
      partner: null,
      my_tags: [
        {
          id: 'tag-1',
          tag_identifier: 'NFC-MY-TAG',
          last_tapped_at: null,
        },
      ],
      stats: {
        revealed_activities_count: 0,
        memories_with_media_count: 0,
        affections_sent_count: 0,
        affections_received_count: 0,
      },
    }

    const hydrated = applyPairedCoupleToCache(previous, {
      status: 'success',
      couple_id: coupleId,
      partner: {
        id: 'user-partner-1',
        display_name: 'Sofía Núñez',
        avatar_url: null,
      },
    })

    expect(hydrated.couple?.id).toBe(coupleId)
    expect(hydrated.couple?.status).toBe('active')
    expect(hydrated.partner).toEqual({
      id: 'user-partner-1',
      display_name: 'Sofía Núñez',
      avatar_url: null,
    })
    expect(hydrated.my_tags).toEqual(previous.my_tags)

    expect(hasPairingCelebrationBeenShown(coupleId)).toBe(false)
    markPairingCelebrationShown(coupleId)
    expect(hasPairingCelebrationBeenShown(coupleId)).toBe(true)
    expect(hasPairingCelebrationBeenShown('couple-other-002')).toBe(false)
  })

  it('renders PairingSettingsModal with digital code controls and hardware flexibility note', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <PairingSettingsModal isOpen={true} onClose={() => {}} />
      </QueryClientProvider>
    )

    expect(html).toContain('Código digital')
    expect(html).toContain('Crear enlace o código')
    expect(html).toContain('¿Te pasaron un código?')
    expect(html).toContain('Unirme')
    expect(html).toContain('Nosotros → Ajustes')
  })
})
