import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  useNavigate,
  useRouterState,
  useSearch,
} from '@tanstack/react-router'
import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ensureStoragePersistence } from './db'
import { initPerfDiagnostics, recordStoragePersisted } from './lib/perfDiagnostics'
import lazusChromeAtlasSrc from './assets/lazus-chrome-atlas.webp'
import {
  AppShellContext,
  FloatingBottomNav,
  PwaUpdateToast,
  resolveTabDirection,
  type AppNavTab,
  type TabDirection,
} from './components/layout'
import { LiquidSilkBackdropHost, LiquidSilkBackground } from './components/ui'
import { FloatingHeartBurst, useSendAffection } from './features/affection'
import { AuthBurstHost } from './features/auth/components/AuthSubmitMorph'
import { UnverifiedEmailBanner } from './features/auth/components/UnverifiedEmailBanner'
import { useAuth } from './features/auth/hooks/useAuth'
import { authTransitionStore } from './features/auth/store/authTransition'
import { coupleApi } from './features/couple/api/couple.api'
import { coupleCurrentQueryKey, useCouple } from './features/couple/hooks/useCouple'
import { useNotificationNavigation } from './features/notifications/hooks/useNotificationNavigation'
import { parseNotificationRouterTarget } from './features/notifications/utils/swPushLogic'
import { AffectionHeartOverlay } from './features/realtime/components/AffectionHeartOverlay'
import { CouplePairedCelebrationOverlay } from './features/realtime/components/CouplePairedCelebrationOverlay'
import { useCoupleRealtime } from './features/realtime/hooks/useCoupleRealtime'
import type { AffectionPulse } from './features/realtime/realtime.context'
import { RealtimeProvider } from './features/realtime/RealtimeProvider'
import { preloadChromeAtlasImage } from './lib/chromeAtlasComposer'
import { extractFirstName } from './lib/displayName'
import { TodayPage } from './pages/TodayPage'
import {
  authenticatedLayoutRoute,
  authenticatedRoute,
  momentsRoute,
  router,
  usRoute,
  type AuthenticatedOnboardingStep,
  type TodayFromSource,
  type UsOpenModal,
} from './router'
import type { TapIntent } from '../shared'

// Secondary tabs & on-demand overlays loaded in independent chunks
const loadMomentsPage = () => import('./pages/MomentsPage')
const loadUsPage = () => import('./pages/UsPage')

const LazyMomentsPage = lazy(() =>
  loadMomentsPage().then((m) => ({ default: m.MomentsPage }))
)
const LazyUsPage = lazy(() => loadUsPage().then((m) => ({ default: m.UsPage })))
const LazyPostAuthOnboarding = lazy(() =>
  import('./features/couple/components/PostAuthOnboarding').then((m) => ({
    default: m.PostAuthOnboarding,
  }))
)
const LazyPairingSettingsModal = lazy(() =>
  import('./features/couple/components/PairingSettingsModal').then((m) => ({
    default: m.PairingSettingsModal,
  }))
)
const LazyPushSettingsModal = lazy(() =>
  import('./features/notifications/components/PushSettingsModal').then((m) => ({
    default: m.PushSettingsModal,
  }))
)

class LazyModalErrorBoundary extends Component<
  { children: ReactNode; onError?: () => void },
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch() {
    this.props.onError?.()
  }

  render() {
    if (this.state.hasError) {
      return null
    }
    return this.props.children
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
})

function resolveActiveTab(pathname: string): AppNavTab {
  if (pathname.startsWith('/moments')) return 'moments'
  if (pathname.startsWith('/us')) return 'us'
  return 'today'
}

interface RootSearchParams {
  tapIntent?: TapIntent
  onboardingStep?: AuthenticatedOnboardingStep
  openCode?: boolean
  openRadar?: boolean
  postpone?: boolean
  from?: TodayFromSource
  open?: UsOpenModal
}

/**
 * Guarded Layout Shell for authenticated users.
 * Keeps the Onboarding gate lightweight (no Push/Affection hooks mounted during post-burst reveal)
 * and renders `PairedAppShellContent` once paired or postponed.
 */
export function AuthenticatedAppShell() {
  const { user } = useAuth()
  const { partner, myTags, isLoadingCouple, currentCoupleQuery } = useCouple()
  const rootSearch = useSearch({ strict: false }) as RootSearchParams
  const { onboardingStep, openCode, openRadar, postpone, tapIntent, from, open } = rootSearch
  const navigate = useNavigate()

  const [isPairingModalOpen, setIsPairingModalOpen] = useState(Boolean(openCode))
  const [hasOpenedPairingModal, setHasOpenedPairingModal] = useState(Boolean(openCode))
  if (isPairingModalOpen && !hasOpenedPairingModal) {
    setHasOpenedPairingModal(true)
  }
  const [hasPostponedOnboarding, setHasPostponedOnboarding] = useState(Boolean(postpone))
  const [isHoldingForOAuthBurst, setIsHoldingForOAuthBurst] = useState(() =>
    authTransitionStore.hasPendingOAuthBurst()
  )
  const [enteredFromAuthBurst, setEnteredFromAuthBurst] = useState(() =>
    authTransitionStore.consumeRecentBurstPop()
  )
  const [latchedOnboardingStep, setLatchedOnboardingStep] = useState(onboardingStep)
  const [latchedOpenRadar, setLatchedOpenRadar] = useState(Boolean(openRadar))
  const oauthBurstStartedRef = useRef(false)

  // Tras regresar del callback de Google OAuth, disparar la gota -> burbuja cromada (center_check)
  // sobre el fondo seda continuo y revelar Onboarding / App exactamente en el frame T_POP.
  useEffect(() => {
    if (!isHoldingForOAuthBurst || oauthBurstStartedRef.current) return
    oauthBurstStartedRef.current = true
    authTransitionStore.clearPendingOAuthBurst()

    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 390
    const viewportH = typeof window !== 'undefined' ? window.innerHeight : 844
    const shouldReduceMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)

    authTransitionStore.startBurst({
      mode: 'center_check',
      anchor: {
        startCenterX: viewportW / 2,
        startCenterY: viewportH / 2,
        width: 84,
        height: 84,
      },
      shouldReduceMotion,
      onPop: () => {
        setEnteredFromAuthBurst(true)
        setIsHoldingForOAuthBurst(false)
      },
    })
  }, [isHoldingForOAuthBurst])

  useEffect(() => {
    if (!onboardingStep && !openCode && !openRadar && !postpone) return
    const capturedStep = onboardingStep
    const shouldOpenCode = Boolean(openCode)
    const shouldOpenRadar = Boolean(openRadar)
    const shouldPostpone = Boolean(postpone)
    void navigate({
      to: '/',
      search: tapIntent ? { tapIntent } : {},
      replace: true,
    }).then(() => {
      if (capturedStep) setLatchedOnboardingStep(capturedStep)
      if (shouldOpenCode) setIsPairingModalOpen(true)
      if (shouldOpenRadar) setLatchedOpenRadar(true)
      if (shouldPostpone) setHasPostponedOnboarding(true)
    })
  }, [onboardingStep, openCode, openRadar, postpone, tapIntent, navigate])

  return (
    <>
      {isHoldingForOAuthBurst || (!partner && isLoadingCouple && !hasPostponedOnboarding) ? (
        <div className="relative z-10 min-h-[100dvh] w-full bg-transparent" aria-busy="true">
          <LiquidSilkBackground />
        </div>
      ) : !partner && !hasPostponedOnboarding ? (
        <>
          <UnverifiedEmailBanner variant="floating" />
          <Suspense fallback={null}>
            <LazyPostAuthOnboarding
              displayName={user?.displayName}
              myTagsCount={myTags.length}
              initialStep={latchedOnboardingStep}
              initialNfcRadarOpen={latchedOpenRadar}
              enteredFromAuthBurst={enteredFromAuthBurst}
              onOpenDigitalCode={() => setIsPairingModalOpen(true)}
              onPostpone={() => setHasPostponedOnboarding(true)}
              onRefreshCouple={() => void currentCoupleQuery.refetch()}
            />
          </Suspense>
          {hasOpenedPairingModal && (
            <Suspense fallback={null}>
              <LazyPairingSettingsModal
                isOpen={isPairingModalOpen && !partner}
                onClose={() => setIsPairingModalOpen(false)}
              />
            </Suspense>
          )}
        </>
      ) : (
        <PairedAppShellContent
          tapIntent={tapIntent}
          fromSource={from}
          openModal={open}
          isPairingModalOpen={isPairingModalOpen}
          setIsPairingModalOpen={setIsPairingModalOpen}
        />
      )}
    </>
  )
}

interface PairedAppShellContentProps {
  tapIntent?: TapIntent
  fromSource?: TodayFromSource
  openModal?: UsOpenModal
  isPairingModalOpen: boolean
  setIsPairingModalOpen: (open: boolean) => void
}

function PairedAppShellContent({
  tapIntent,
  fromSource,
  openModal,
  isPairingModalOpen,
  setIsPairingModalOpen,
}: PairedAppShellContentProps) {
  const { partner } = useCouple()
  const { affectionPulse } = useCoupleRealtime()
  const {
    sendAffection,
    isSending: isSendingAffection,
    cooldownSeconds: affectionCooldownSeconds,
  } = useSendAffection()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()

  const [isPushModalOpen, setIsPushModalOpen] = useState(false)
  const [hasOpenedPushModal, setHasOpenedPushModal] = useState(false)
  if (isPushModalOpen && !hasOpenedPushModal) {
    setHasOpenedPushModal(true)
  }
  const [hasOpenedPairingModal, setHasOpenedPairingModal] = useState(isPairingModalOpen)
  if (isPairingModalOpen && !hasOpenedPairingModal) {
    setHasOpenedPairingModal(true)
  }
  const [sentBurstId, setSentBurstId] = useState<number | null>(null)
  const [notificationAffectionPulse, setNotificationAffectionPulse] =
    useState<AffectionPulse | null>(null)
  const [autoRevealLatched, setAutoRevealLatched] = useState(false)
  const activeTab = resolveActiveTab(pathname)
  const [tabTransition, setTabTransition] = useState<{
    tab: AppNavTab
    direction: TabDirection
    seq: number
  }>({
    tab: activeTab,
    direction: 0,
    seq: 0,
  })
  if (tabTransition.tab !== activeTab) {
    setTabTransition({
      tab: activeTab,
      direction: resolveTabDirection(tabTransition.tab, activeTab),
      seq: tabTransition.seq + 1,
    })
  }
  const [mountedTabs, setMountedTabs] = useState<{ moments: boolean; us: boolean }>({
    moments: activeTab === 'moments',
    us: activeTab === 'us',
  })
  if (activeTab === 'moments' && !mountedTabs.moments) {
    setMountedTabs((prev) => ({ ...prev, moments: true }))
  } else if (activeTab === 'us' && !mountedTabs.us) {
    setMountedTabs((prev) => ({ ...prev, us: true }))
  }
  const showMoments = mountedTabs.moments || activeTab === 'moments'
  const showUs = mountedTabs.us || activeTab === 'us'

  // Idle prefetch de pestañas secundarias tras montar TodayPage para conservar transiciones de 0 ms
  useEffect(() => {
    if (typeof window === 'undefined') return
    const prefetchSecondaryTabs = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return
      void loadMomentsPage().catch(() => undefined)
      void loadUsPage().catch(() => undefined)
    }
    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(prefetchSecondaryTabs, { timeout: 2500 })
      return () => {
        if (typeof window.cancelIdleCallback === 'function') {
          window.cancelIdleCallback(idleId)
        }
      }
    }
    const timerId = window.setTimeout(prefetchSecondaryTabs, 1200)
    return () => window.clearTimeout(timerId)
  }, [])

  useEffect(() => {
    if (!tapIntent) return

    const capturedIntent = tapIntent
    void navigate({
      to: '/',
      search: {},
      replace: true,
    }).then(() => {
      if (capturedIntent === 'affection_sent') {
        setSentBurstId(Date.now())
      } else if (capturedIntent === 'reveal') {
        setAutoRevealLatched(true)
      }
    })
  }, [tapIntent, navigate])

  useEffect(() => {
    if (activeTab !== 'today' || fromSource !== 'affection') return

    const shouldReduceMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)

    void navigate({
      to: '/',
      search: {},
      replace: true,
    }).then(() => {
      setNotificationAffectionPulse({
        id: Date.now(),
        eventType: 'heart_tap',
      })
      if (
        !shouldReduceMotion &&
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function'
      ) {
        try {
          navigator.vibrate(18)
        } catch {
          // Ignorar si el navegador bloquea vibración
        }
      }
    })
  }, [activeTab, fromSource, navigate])

  useEffect(() => {
    if (activeTab !== 'us' || openModal !== 'notifications') return

    void navigate({
      to: '/us',
      search: {},
      replace: true,
    }).then(() => {
      setIsPushModalOpen(true)
    })
  }, [activeTab, openModal, navigate])

  const effectiveAffectionPulse = useMemo(() => {
    if (!affectionPulse) return notificationAffectionPulse
    if (!notificationAffectionPulse) return affectionPulse
    return notificationAffectionPulse.id >= affectionPulse.id
      ? notificationAffectionPulse
      : affectionPulse
  }, [affectionPulse, notificationAffectionPulse])

  const handleSelectTab = (tab: AppNavTab) => {
    if (tab === activeTab) return
    if (tab === 'today') {
      void navigate({ to: '/', search: {} })
    } else if (tab === 'moments') {
      setMountedTabs((prev) => (prev.moments ? prev : { ...prev, moments: true }))
      void navigate({ to: '/moments', search: {} })
    } else {
      setMountedTabs((prev) => (prev.us ? prev : { ...prev, us: true }))
      void navigate({ to: '/us' })
    }
  }

  const [isBottomNavHidden, setBottomNavHidden] = useState(false)

  const shellContextValue = useMemo(
    () => ({
      activeTab,
      tabDirection: tabTransition.direction,
      tabTransitionSeq: tabTransition.seq,
      openPushModal: () => setIsPushModalOpen(true),
      openPairingModal: () => setIsPairingModalOpen(true),
      sendQuickAffection: (options?: { skipFloatingBurst?: boolean }) => {
        if (!options?.skipFloatingBurst) {
          setSentBurstId(Date.now())
        }
        void sendAffection('heart_tap')
      },
      isSendingAffection,
      affectionCooldownSeconds,
      autoRevealLatched: autoRevealLatched || tapIntent === 'reveal',
      setBottomNavHidden,
    }),
    [
      activeTab,
      tabTransition.direction,
      tabTransition.seq,
      setIsPairingModalOpen,
      sendAffection,
      isSendingAffection,
      affectionCooldownSeconds,
      autoRevealLatched,
      tapIntent,
    ]
  )

  const partnerFirstName = partner?.display_name
    ? extractFirstName(partner.display_name, '') || undefined
    : undefined

  return (
    <AppShellContext.Provider value={shellContextValue}>
      <div className="relative z-10 min-h-[100dvh] w-full pt-safe flex flex-col overflow-x-hidden bg-transparent text-[var(--brand-text)]">
        <LiquidSilkBackground />
        <AffectionHeartOverlay
          pulse={effectiveAffectionPulse}
          partnerName={partnerFirstName}
        />
        <FloatingHeartBurst burstId={sentBurstId} partnerName={partnerFirstName} />

        {/* Top Banner if email is not yet verified */}
        <UnverifiedEmailBanner />

        <main className="relative z-10 flex flex-col items-center px-5 pt-[18px] pb-[calc(7rem+env(safe-area-inset-bottom,0px))] max-w-md mx-auto w-full flex-1">
          <div className={activeTab === 'today' ? 'w-full flex-1 flex flex-col' : 'hidden'}>
            <TodayPage />
          </div>
          {showMoments && (
            <div className={activeTab === 'moments' ? 'w-full flex-1 flex flex-col' : 'hidden'}>
              <Suspense fallback={null}>
                <LazyMomentsPage />
              </Suspense>
            </div>
          )}
          {showUs && (
            <div className={activeTab === 'us' ? 'w-full flex-1 flex flex-col' : 'hidden'}>
              <Suspense fallback={null}>
                <LazyUsPage />
              </Suspense>
            </div>
          )}
          <Outlet />
        </main>

        <FloatingBottomNav
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          isHidden={isBottomNavHidden}
        />

        {/* Pairing Settings Modal (se cierra automáticamente al vincularse en tiempo real) */}
        {hasOpenedPairingModal && (
          <LazyModalErrorBoundary onError={() => setIsPairingModalOpen(false)}>
            <Suspense fallback={null}>
              <LazyPairingSettingsModal
                isOpen={isPairingModalOpen && !partner}
                onClose={() => setIsPairingModalOpen(false)}
              />
            </Suspense>
          </LazyModalErrorBoundary>
        )}

        {/* Push Notifications Settings Modal */}
        {hasOpenedPushModal && (
          <LazyModalErrorBoundary onError={() => setIsPushModalOpen(false)}>
            <Suspense fallback={null}>
              <LazyPushSettingsModal
                isOpen={isPushModalOpen}
                onClose={() => setIsPushModalOpen(false)}
                partnerName={partnerFirstName}
              />
            </Suspense>
          </LazyModalErrorBoundary>
        )}
      </div>
    </AppShellContext.Provider>
  )
}

// Assign layout and route placeholders (views stay mounted in PairedAppShellContent for 0ms tab switches)
const EmptyRouteSlot = () => null
authenticatedLayoutRoute.update({ component: AuthenticatedAppShell })
authenticatedRoute.update({ component: EmptyRouteSlot })
momentsRoute.update({ component: EmptyRouteSlot })
usRoute.update({ component: EmptyRouteSlot })

/**
 * AppRouter orchestrates router context injection and listens reactively to auth state.
 * Dispatches router.invalidate() whenever auth.isAuthenticated or auth.isLoading changes,
 * guaranteeing zero false redirects or bounces.
 */
export function AppRouter() {
  const auth = useAuth()
  const queryClientInstance = useQueryClient()

  // Deep-linking SPA desde notificaciones Push (habilitado solo tras resolver auth para no perder el buzón en arranque en frío)
  useNotificationNavigation(
    (targetUrl) => {
      const target = parseNotificationRouterTarget(targetUrl)
      if (target.to === '/moments') {
        void router.navigate({ to: '/moments', search: target.search })
      } else if (target.to === '/us') {
        void router.navigate({ to: '/us', search: target.search })
      } else {
        void router.navigate({ to: '/', search: target.search })
      }
    },
    { enabled: auth.hasResolvedInitialAuth && auth.isAuthenticated }
  )

  // Prefetch couple state & warm the 3D chrome WebP atlas immediately upon login/register 200 OK
  // (while the 2.62s liquid burst plays) so landing on `/` at T_POP has 0ms CPU/network stall.
  useEffect(() => {
    if (!auth.isAuthenticated || !auth.user?.id) return
    void queryClientInstance.prefetchQuery({
      queryKey: coupleCurrentQueryKey(auth.user.id),
      queryFn: () => coupleApi.getCurrentCouple(),
      staleTime: 5 * 60 * 1000,
    })
    preloadChromeAtlasImage(lazusChromeAtlasSrc)
  }, [auth.isAuthenticated, auth.user?.id, queryClientInstance])

  // Invariant 1.1: Reactively re-evaluate route guards when auth resolves or flips
  useEffect(() => {
    void router.invalidate()
  }, [auth.isAuthenticated, auth.hasResolvedInitialAuth, auth.isAuthTransitioning])

  return <RouterProvider router={router} context={{ auth }} />
}

/**
 * Root-level persistent host for realtime `couple_paired` celebrations.
 * Mounted once in `App.tsx` above the router so the partner sees the fullscreen celebration
 * whether they are waiting on `/`, `/link/:identifier` (AutoClaimSuccess), or inside a modal.
 */
function GlobalPairingCelebrationHost() {
  const { pairingCelebration, dismissPairingCelebration } = useCoupleRealtime()

  const handleDismiss = () => {
    dismissPairingCelebration()
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      void router.navigate({ to: '/', search: {}, replace: true })
    }
  }

  return (
    <CouplePairedCelebrationOverlay
      celebration={pairingCelebration}
      onDismiss={handleDismiss}
    />
  )
}

const LazyPerfDiagnosticsOverlay = lazy(
  () => import('./components/ui/PerfDiagnosticsOverlay')
)

export default function App() {
  const [perfEnabled, setPerfEnabled] = useState(() => initPerfDiagnostics())

  // Mobile resilience: request persistent storage for offline database integrity
  useEffect(() => {
    void ensureStoragePersistence()
      .then((persisted) => {
        recordStoragePersisted(persisted)
      })
      .catch(() => undefined)
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <RealtimeProvider>
        <LiquidSilkBackdropHost>
          <AppRouter />
          <AuthBurstHost />
          <GlobalPairingCelebrationHost />
          <PwaUpdateToast />
          {perfEnabled && (
            <Suspense fallback={null}>
              <LazyPerfDiagnosticsOverlay onClose={() => setPerfEnabled(false)} />
            </Suspense>
          )}
        </LiquidSilkBackdropHost>
      </RealtimeProvider>
    </QueryClientProvider>
  )
}
