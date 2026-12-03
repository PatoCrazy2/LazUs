import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ShoppingBag, Sparkles, Ticket } from 'lucide-react'
import { useEffect, useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import { LiquidChromeText } from '../../../components/ui/LiquidChromeText'
import { LiquidCrystalCard } from '../../../components/ui/LiquidCrystalCard'
import { LiquidSilkBackground } from '../../../components/ui/LiquidSilkBackground'
import { useCoupleRealtime } from '../../realtime/hooks/useCoupleRealtime'
import { requestGyroscopePermissionFromGesture } from '../hooks/useViscousGyroscope'
import { NfcTapToPayRadar } from './NfcTapToPayRadar'
import {
  extractFirstName,
  resolveInitialOnboardingStep,
  type OnboardingStep,
} from './onboarding.utils'
import { SwipeToStartControl } from './SwipeToStartControl'

/**
 * Clean 3-arc contactless NFC waves icon (standard 3 concentric arcs).
 */
function ContactlessWavesIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M8.5 17.6C10.2 15.6 10.2 12.4 8.5 10.4"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M13.2 20.4C16.4 16.9 16.4 11.1 13.2 7.6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M17.9 23.2C22.6 18.1 22.6 9.9 17.9 4.8"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

export interface PostAuthOnboardingProps {
  displayName?: string | null
  myTagsCount: number
  /** Optional starting step (e.g. `'step_partner'` when returning from AutoClaimSuccess). */
  initialStep?: OnboardingStep
  /** Opens the NFC Tap-to-Pay radar immediately on mount (e.g. from AutoClaimSuccess Step 2 CTA). */
  initialNfcRadarOpen?: boolean
  /** True when arriving right on the Login/Register soap-bubble pop frame (`T_POP`). */
  enteredFromAuthBurst?: boolean
  onOpenDigitalCode: () => void
  onPostpone: () => void
  /** Optional callback to refresh couple/tags state when returning to focus from an external NFC tab. */
  onRefreshCouple?: () => void
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const
const BRACELET_STORE_URL =
  import.meta.env.VITE_BRACELET_STORE_URL || 'https://lazus.app/pulseras'

/**
 * Post-Auth Onboarding Orchestrator mounted on `/` over the persistent
 * `LiquidSilkBackdropHost` when the authenticated user has no partner yet.
 * Covers both Email/Password (blooming directly out of the Phase 1 pop) and Google OAuth returns.
 */
export function PostAuthOnboarding({
  displayName,
  myTagsCount,
  initialStep,
  initialNfcRadarOpen = false,
  enteredFromAuthBurst = false,
  onOpenDigitalCode,
  onPostpone,
  onRefreshCouple,
}: PostAuthOnboardingProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const { connectionStatus } = useCoupleRealtime()
  const [step, setStep] = useState<OnboardingStep>(initialStep ?? 'welcome')
  const [isNfcRadarOpen, setIsNfcRadarOpen] = useState(Boolean(initialNfcRadarOpen))
  const firstName = extractFirstName(displayName)

  // Auto-advance from Step 1 to Step 2 as soon as a claimed bracelet is detected
  const effectiveStep: OnboardingStep =
    step === 'step_bracelet' && myTagsCount > 0 ? 'step_partner' : step
  const showNfcRadar =
    (effectiveStep === 'step_bracelet' || effectiveStep === 'step_partner') && isNfcRadarOpen
  const isListeningRealtime = effectiveStep === 'step_partner' && connectionStatus === 'connected'

  useEffect(() => {
    if (initialNfcRadarOpen) {
      setIsNfcRadarOpen(true)
    }
  }, [initialNfcRadarOpen])

  useEffect(() => {
    if (
      (effectiveStep !== 'step_bracelet' && effectiveStep !== 'step_partner') ||
      !onRefreshCouple ||
      typeof window === 'undefined'
    ) {
      return
    }

    const handleReturnToFocus = () => {
      if (typeof document !== 'undefined' && document.hidden) return
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return
      onRefreshCouple()
    }

    window.addEventListener('focus', handleReturnToFocus)
    document.addEventListener('visibilitychange', handleReturnToFocus)

    return () => {
      window.removeEventListener('focus', handleReturnToFocus)
      document.removeEventListener('visibilitychange', handleReturnToFocus)
    }
  }, [effectiveStep, onRefreshCouple])

  const handleSwipeComplete = () => {
    setStep(resolveInitialOnboardingStep(myTagsCount))
  }

  const handleOpenNfcRadar = () => {
    // Triggered synchronously inside user gesture so iOS 13+ allows DeviceOrientationEvent
    void requestGyroscopePermissionFromGesture()
    setIsNfcRadarOpen(true)
  }

  // Choreographed stagger timings: when arriving from the bubble pop, the 3D name blooms
  // immediately at t=0 out of the burst center, followed smoothly by Hola/wordmark -> subtitle -> swipe.
  const greetingDelay = shouldReduceMotion ? 0 : enteredFromAuthBurst ? 0.26 : 0.16
  const subtitleDelay = shouldReduceMotion ? 0 : enteredFromAuthBurst ? 0.46 : 0.32
  const swipeDelay = shouldReduceMotion ? 0 : enteredFromAuthBurst ? 0.68 : 0.48

  return (
    <div className="relative z-10 min-h-[100dvh] w-full flex flex-col justify-between overflow-x-hidden bg-transparent text-[#1F0F1E] select-none pt-safe pb-safe">
      <LiquidSilkBackground />

      <main className="relative z-10 w-full max-w-[390px] mx-auto flex-1 flex flex-col justify-between px-5 py-8">
        {/* Discreet top wordmark hidden while the full-bleed Tap-to-Pay crown is active */}
        {!showNfcRadar && (
          <motion.header
            initial={shouldReduceMotion ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : { delay: greetingDelay, duration: 0.46, ease: EASE_SILK }
            }
            className="flex justify-center pt-2"
          >
            <img
              src={lazusWordmark}
              alt="LazUs"
              decoding="async"
              className="h-[34px] w-auto object-contain opacity-90 drop-shadow-[0_6px_12px_rgba(24,24,27,0.14)] pointer-events-none"
            />
          </motion.header>
        )}

        <AnimatePresence mode="wait">
          {effectiveStep === 'welcome' ? (
            <motion.section
              key="welcome"
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -14 }}
              transition={{ duration: 0.28, ease: 'easeOut' }}
              className="flex-1 flex flex-col justify-between py-6"
            >
              {/* Centered hero greeting: 3D Liquid Chrome Name blooms first from the burst center */}
              <div className="my-auto text-center space-y-3">
                <motion.p
                  initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={
                    shouldReduceMotion
                      ? { duration: 0 }
                      : { delay: greetingDelay, duration: 0.44, ease: EASE_SILK }
                  }
                  className="font-brand-tagline text-[22px] font-medium tracking-[-0.015em] text-[#1F0F1E]/85"
                >
                  Hola,
                </motion.p>

                <motion.h1
                  initial={
                    shouldReduceMotion
                      ? false
                      : enteredFromAuthBurst
                        ? { opacity: 0, scale: 0.76 }
                        : { opacity: 0, scale: 0.88 }
                  }
                  animate={{ opacity: 1, scale: 1 }}
                  transition={
                    shouldReduceMotion
                      ? { duration: 0 }
                      : enteredFromAuthBurst
                        ? { type: 'spring', stiffness: 230, damping: 21, mass: 0.85 }
                        : { duration: 0.46, ease: EASE_SILK }
                  }
                  className="w-full flex justify-center will-change-transform"
                >
                  <LiquidChromeText text={firstName} />
                </motion.h1>

                <motion.p
                  initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={
                    shouldReduceMotion
                      ? { duration: 0 }
                      : { delay: subtitleDelay, duration: 0.46, ease: EASE_SILK }
                  }
                  className="font-ui-soft text-[15px] leading-relaxed text-[#2A1829]/80 max-w-[290px] mx-auto pt-1"
                >
                  El espacio íntimo para los dos está listo. Solo falta conectar sus pulseras.
                </motion.p>
              </div>

              {/* Bottom Swipe-to-Start fading & gliding in last (no postpone link on Welcome per design) */}
              <motion.div
                initial={shouldReduceMotion ? false : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  shouldReduceMotion
                    ? { duration: 0 }
                    : { delay: swipeDelay, duration: 0.52, ease: EASE_SILK }
                }
                className="pt-6 pb-2"
              >
                <SwipeToStartControl
                  label="Desliza para comenzar"
                  deferWebGLMs={enteredFromAuthBurst ? 340 : 0}
                  onComplete={handleSwipeComplete}
                />
              </motion.div>
            </motion.section>
          ) : showNfcRadar ? (
            <NfcTapToPayRadar
              key="nfc-radar"
              onClose={() => setIsNfcRadarOpen(false)}
              title={
                effectiveStep === 'step_partner' ? 'Vincula con tu pareja' : 'Vincula tu pulsera'
              }
              instruction={
                effectiveStep === 'step_partner'
                  ? 'Toca el borde superior con la pulsera de tu pareja para unir su espacio.'
                  : 'Toca el borde superior con tu pulsera para enlazarla a tu cuenta.'
              }
              topPrompt={
                effectiveStep === 'step_partner'
                  ? 'Acerca aquí su pulsera'
                  : 'Acerca aquí tu pulsera'
              }
              realtimeStatusText={
                isListeningRealtime ? 'Escuchando si tu pareja vincula primero' : null
              }
            />
          ) : (
            <motion.section
              key={effectiveStep}
              initial={shouldReduceMotion ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -14 }}
              transition={{ duration: 0.32, ease: 'easeOut' }}
              className="flex-1 flex flex-col justify-between py-6"
            >
              <LiquidCrystalCard radius={34} className="my-auto px-6 py-8 text-center">
                <div className="space-y-5">
                  <div className="liquid-crystal-tile w-[68px] h-[68px] mx-auto rounded-[20px] flex items-center justify-center">
                    {effectiveStep === 'step_bracelet' ? (
                      <ContactlessWavesIcon className="w-9 h-9 text-white drop-shadow-[0_1px_6px_rgba(255,255,255,0.68)]" />
                    ) : (
                      <img
                        src="/badge-96x96.png"
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        className="w-14 h-14 object-contain drop-shadow-[0_1px_6px_rgba(255,255,255,0.68)] pointer-events-none select-none"
                      />
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[#5C294A]">
                      {effectiveStep === 'step_bracelet' ? 'Paso 1 de 2' : 'Paso 2 de 2'}
                    </p>
                    <h1 className="font-brand-tagline text-[26px] font-bold tracking-[-0.02em] text-[#1D0E1B]">
                      {effectiveStep === 'step_bracelet'
                        ? 'Vincula tu pulsera'
                        : 'Vincula con tu pareja'}
                    </h1>
                    <p className="font-ui-soft text-[14.5px] leading-[1.55] text-[#351B30]/88 max-w-[260px] mx-auto">
                      {effectiveStep === 'step_bracelet'
                        ? 'Activa tu pulsera física LazUs acercándola a tu teléfono para empezar.'
                        : 'Acerca tu teléfono a su pulsera o usa un código digital.'}
                    </p>
                    {isListeningRealtime && (
                      <div
                        data-testid="step-partner-realtime-status"
                        className="flex items-center justify-center gap-2 pt-0.5 text-[12px] font-ui-soft font-medium text-[#5C294A]/85"
                      >
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full bg-[#D81B7A] animate-pulse shadow-[0_0_8px_rgba(216,27,122,0.55)]"
                        />
                        <span>Escuchando en tiempo real</span>
                      </div>
                    )}
                  </div>

                  {effectiveStep === 'step_bracelet' ? (
                    <div className="space-y-3 pt-1">
                      <button
                        type="button"
                        onClick={handleOpenNfcRadar}
                        className="relative w-full h-[54px] rounded-full overflow-hidden text-white text-[15.5px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)]"
                      >
                        <img
                          src={lazusChromeButton}
                          alt=""
                          aria-hidden="true"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                        />
                        <span className="relative z-10 flex items-center gap-2">
                          <ContactlessWavesIcon className="w-[19px] h-[19px] text-white" />
                          <span>Vincular pulsera</span>
                        </span>
                      </button>

                      <a
                        href={BRACELET_STORE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="liquid-crystal-pill w-full h-[50px] rounded-full text-[#1D0E1B] text-[14.5px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ShoppingBag className="w-4 h-4 text-[#4B2340]" strokeWidth={2.1} />
                        <span>Conseguir pulsera</span>
                      </a>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-1">
                      <button
                        type="button"
                        onClick={handleOpenNfcRadar}
                        className="relative w-full h-[54px] rounded-full overflow-hidden text-white text-[15.5px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)]"
                      >
                        <img
                          src={lazusChromeButton}
                          alt=""
                          aria-hidden="true"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                        />
                        <span className="relative z-10 flex items-center gap-2 whitespace-nowrap">
                          <Sparkles className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                          <span>Vincular con tu pareja</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={onOpenDigitalCode}
                        className="liquid-crystal-pill w-full h-[50px] rounded-full text-[#1D0E1B] text-[14.5px] font-semibold tracking-tight flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Ticket className="w-4 h-4 shrink-0 text-[#4B2340]" strokeWidth={2.1} />
                        <span>Vincular con código</span>
                      </button>
                    </div>
                  )}
                </div>
              </LiquidCrystalCard>

              {/* Secondary discreet link reserved for step 1+ */}
              <div className="pt-4 pb-2 flex flex-col items-center gap-2 text-center">
                <button
                  type="button"
                  onClick={onPostpone}
                  className="group inline-flex flex-col items-center gap-1.5 text-[14px] font-medium text-[#4E2340] hover:text-[#1D0E1B] transition-colors cursor-pointer py-1"
                >
                  <span>Hacerlo después</span>
                  <span
                    aria-hidden="true"
                    className="w-full h-[2px] rounded-full bg-gradient-to-r from-[#FF8CC8]/55 via-white/90 to-[#FF8CC8]/55 shadow-[0_1px_6px_rgba(255,255,255,0.75)] group-hover:opacity-100 opacity-85 transition-opacity"
                  />
                </button>
              </div>
            </motion.section>
          )}
        </AnimatePresence>
      </main>
    </div>
  )
}
