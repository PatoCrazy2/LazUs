import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import { RouterProvider, useNavigate } from '@tanstack/react-router'
import { Bell, KeyRound, LogOut, Sparkles, User, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import lazusChromeAtlasSrc from './assets/lazus-chrome-atlas.webp'
import lazusWordmark from './assets/lazus-wordmark.webp'
import {
  ChromeButton,
  CrystalIconButton,
  GlassPanel,
  LiquidSilkBackdropHost,
  LiquidSilkBackground,
} from './components/ui'
import { ActivityHistoryList, TodayActivityCard } from './features/activities/components'
import { FloatingHeartBurst, useSendAffection } from './features/affection'
import { AuthBurstHost, UnverifiedEmailBanner } from './features/auth/components'
import { useAuth } from './features/auth/hooks/useAuth'
import { authTransitionStore } from './features/auth/store/authTransition'
import { coupleApi } from './features/couple/api/couple.api'
import { PairingSettingsModal, PostAuthOnboarding } from './features/couple/components'
import { coupleCurrentQueryKey, useCouple } from './features/couple/hooks/useCouple'
import { preloadChromeAtlasImage } from './lib/chromeAtlasComposer'
import { MomentsGallery } from './features/media'
import {
  ContextualPushPrompt,
  PushSettingsModal,
  usePushNotifications,
} from './features/notifications'
import { AffectionHeartOverlay } from './features/realtime/components/AffectionHeartOverlay'
import { CouplePairedCelebrationOverlay } from './features/realtime/components/CouplePairedCelebrationOverlay'
import { PartnerPresenceBadge } from './features/realtime/components/PartnerPresenceBadge'
import { useCoupleRealtime } from './features/realtime/hooks/useCoupleRealtime'
import { RealtimeProvider } from './features/realtime/RealtimeProvider'
import { authenticatedRoute, router } from './router'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
})

/**
 * Guarded Dashboard Page for authenticated users.
 * Keeps the Onboarding gate lightweight (no Push/Affection hooks mounted during post-burst reveal)
 * and renders `PairedDashboardContent` once paired or postponed.
 */
export function DashboardPage() {
  const { user } = useAuth()
  const { partner, myTags, isLoadingCouple, currentCoupleQuery } = useCouple()
  const { onboardingStep, openCode, openRadar, postpone, tapIntent } = authenticatedRoute.useSearch()
  const navigate = useNavigate()

  const [isPairingModalOpen, setIsPairingModalOpen] = useState(Boolean(openCode))
  const [hasPostponedOnboarding, setHasPostponedOnboarding] = useState(Boolean(postpone))
  const [enteredFromAuthBurst] = useState(() => authTransitionStore.consumeRecentBurstPop())
  const [latchedOnboardingStep, setLatchedOnboardingStep] = useState(onboardingStep)
  const [latchedOpenRadar, setLatchedOpenRadar] = useState(Boolean(openRadar))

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
      {!partner && isLoadingCouple && !hasPostponedOnboarding ? (
        <div className="relative z-10 min-h-[100dvh] w-full bg-transparent" aria-busy="true">
          <LiquidSilkBackground />
        </div>
      ) : !partner && !hasPostponedOnboarding ? (
        <>
          <PostAuthOnboarding
            displayName={user?.displayName}
            myTagsCount={myTags.length}
            initialStep={latchedOnboardingStep}
            initialNfcRadarOpen={latchedOpenRadar}
            enteredFromAuthBurst={enteredFromAuthBurst}
            onOpenDigitalCode={() => setIsPairingModalOpen(true)}
            onPostpone={() => setHasPostponedOnboarding(true)}
            onRefreshCouple={() => void currentCoupleQuery.refetch()}
          />
          <PairingSettingsModal
            isOpen={isPairingModalOpen && !partner}
            onClose={() => setIsPairingModalOpen(false)}
          />
        </>
      ) : (
        <PairedDashboardContent
          isPairingModalOpen={isPairingModalOpen}
          setIsPairingModalOpen={setIsPairingModalOpen}
        />
      )}
    </>
  )
}

interface PairedDashboardContentProps {
  isPairingModalOpen: boolean
  setIsPairingModalOpen: (open: boolean) => void
}

function PairedDashboardContent({
  isPairingModalOpen,
  setIsPairingModalOpen,
}: PairedDashboardContentProps) {
  const { user, logout, isLoggingOut } = useAuth()
  const { partner } = useCouple()
  const { isPartnerOnline, affectionPulse } = useCoupleRealtime()
  const { sendAffection, isSending: isSendingAffection } = useSendAffection()
  const { isSubscribedOnDevice, uiState: pushUiState } = usePushNotifications()
  const { tapIntent } = authenticatedRoute.useSearch()
  const navigate = useNavigate()

  const [isPushModalOpen, setIsPushModalOpen] = useState(false)
  const [sentBurstId, setSentBurstId] = useState<number | null>(null)
  const [autoRevealLatched, setAutoRevealLatched] = useState(false)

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

  const handleQuickAffection = () => {
    setSentBurstId(Date.now())
    void sendAffection('heart_tap')
  }

  return (
    <div className="relative z-10 min-h-[100dvh] w-full flex flex-col justify-between overflow-x-hidden bg-transparent text-[var(--brand-text)] pt-safe pb-safe">
      <LiquidSilkBackground />
      <AffectionHeartOverlay pulse={affectionPulse} partnerName={partner?.display_name} />
      <FloatingHeartBurst burstId={sentBurstId} partnerName={partner?.display_name} />

      {/* Top Banner if email is not yet verified */}
      <UnverifiedEmailBanner />

      <header className="w-full max-w-md mx-auto flex justify-between items-center px-5 py-3.5 border-b border-white/70 text-xs text-[var(--brand-text-muted)] relative z-10 bg-white/55 backdrop-blur-md">
        <img
          src={lazusWordmark}
          alt="LazUs"
          decoding="async"
          className="h-[26px] w-auto object-contain opacity-95 drop-shadow-[0_4px_10px_rgba(24,24,27,0.12)] select-none"
        />

        <div className="flex items-center gap-2">
          <CrystalIconButton
            size="sm"
            onClick={() => setIsPushModalOpen(true)}
            aria-label="Configurar notificaciones privadas"
            className="relative"
            title="Avisos Privados"
          >
            <Bell className="w-4 h-4" />
            {isSubscribedOnDevice && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500"
              />
            )}
            {(pushUiState === 'prompt' || pushUiState === 'ios_needs_install') && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--brand-magenta)]"
              />
            )}
          </CrystalIconButton>

          <CrystalIconButton
            size="sm"
            onClick={() => setIsPairingModalOpen(true)}
            aria-label="Vincular pareja o ver código"
            title="Vincular Pareja"
          >
            <KeyRound className="w-4 h-4" />
          </CrystalIconButton>

          <CrystalIconButton
            size="sm"
            onClick={() => void logout()}
            disabled={isLoggingOut}
            aria-label="Cerrar sesión"
            className="hover:text-rose-600"
          >
            <LogOut className="w-4 h-4" />
          </CrystalIconButton>
        </div>
      </header>

      <main className="relative z-10 flex flex-col items-center gap-6 px-5 py-6 max-w-md mx-auto w-full flex-1">
        {/* Saludo y estado de pareja */}
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <div className="glass-chip flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-[var(--brand-text-muted)] font-ui-soft">
            <User className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
            <span>
              Hola,{' '}
              <strong className="text-[var(--brand-text)] font-semibold">
                {user?.displayName || 'Amor'}
              </strong>
            </span>
          </div>

          {partner ? (
            <div className="glass-chip flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-[var(--brand-text-muted)] font-ui-soft">
              <Users className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
              <span>
                Con{' '}
                <strong className="text-[var(--brand-text)] font-semibold">
                  {partner.display_name}
                </strong>
              </span>
              <PartnerPresenceBadge isOnline={isPartnerOnline} />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsPairingModalOpen(true)}
              className="glass-chip flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--brand-magenta)] hover:brightness-105 transition-all cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Sin vincular • Toca aquí</span>
            </button>
          )}
        </div>

        {/* Protagonista: Reto de Hoy + Historial debajo */}
        {partner ? (
          <div className="w-full space-y-6">
            <TodayActivityCard
              autoReveal={autoRevealLatched || tapIntent === 'reveal'}
              onSendQuickAffection={handleQuickAffection}
              isSendingAffection={isSendingAffection}
              waitingFooterSlot={
                <ContextualPushPrompt
                  partnerName={partner.display_name}
                  variant="post_submission"
                />
              }
            />
            <MomentsGallery />
            <ActivityHistoryList />
          </div>
        ) : (
          <GlassPanel radius={32} padding="lg" className="w-full text-center space-y-5 my-auto">
            <div className="space-y-2">
              <h1 className="font-brand-tagline text-[22px] font-bold tracking-[-0.02em] text-[var(--brand-text)]">
                Vincula tu espacio compartido
              </h1>
              <p className="font-ui-soft text-sm leading-relaxed text-[var(--brand-text-muted)]/85">
                Acerca tu móvil a la pulsera NFC de tu pareja o genera un código digital para
                desbloquear las actividades diarias.
              </p>
            </div>

            <ChromeButton onClick={() => setIsPairingModalOpen(true)}>
              Vincular pareja ahora
            </ChromeButton>
          </GlassPanel>
        )}
      </main>

      {/* Pairing Settings Modal (se cierra automáticamente al vincularse en tiempo real) */}
      <PairingSettingsModal
        isOpen={isPairingModalOpen && !partner}
        onClose={() => setIsPairingModalOpen(false)}
      />

      {/* Push Notifications Settings Modal */}
      <PushSettingsModal
        isOpen={isPushModalOpen}
        onClose={() => setIsPushModalOpen(false)}
        partnerName={partner?.display_name}
      />
    </div>
  )
}

// Assign DashboardPage component to authenticatedRoute
authenticatedRoute.update({
  component: DashboardPage,
})

/**
 * AppRouter orchestrates router context injection and listens reactively to auth state.
 * Dispatches router.invalidate() whenever auth.isAuthenticated or auth.isLoading changes,
 * guaranteeing zero false redirects or bounces.
 */
export function AppRouter() {
  const auth = useAuth()
  const queryClientInstance = useQueryClient()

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

export default function App() {
  // Mobile resilience: request persistent storage for offline database integrity
  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'storage' in navigator && navigator.storage.persist) {
      void navigator.storage.persist()
    }
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <RealtimeProvider>
        <LiquidSilkBackdropHost>
          <AppRouter />
          <AuthBurstHost />
          <GlobalPairingCelebrationHost />
        </LiquidSilkBackdropHost>
      </RealtimeProvider>
    </QueryClientProvider>
  )
}

