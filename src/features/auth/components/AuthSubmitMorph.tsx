import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Check } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import { authTransitionStore, type ActiveAuthBurst } from '../store/authTransition'
import { LiquidChromeBurstCanvas, type LiquidChromeAnchor } from './LiquidChromeBurstCanvas'

export type AuthSubmitPhase = 'idle' | 'loading' | 'success'

/**
 * Minimum time (ms) the splash loader inside the button remains visible before
 * melting into the liquid-chrome droplet, so fast responses still feel fluid.
 */
export const AUTH_MIN_SPLASH_MS = 400

function computeAnchorFromButton(buttonEl: HTMLButtonElement | null): LiquidChromeAnchor {
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 390
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 844
  const rect = buttonEl?.getBoundingClientRect()

  const width = rect && rect.width > 0 ? rect.width : Math.min(358, viewportW - 32)
  const height = rect && rect.height > 0 ? rect.height : 54
  const startCenterX = rect && rect.width > 0 ? rect.left + rect.width / 2 : viewportW / 2
  const startCenterY = rect && rect.height > 0 ? rect.top + rect.height / 2 : viewportH * 0.72

  return {
    startCenterX,
    startCenterY,
    width,
    height,
  }
}

interface AuthBurstOverlayProps {
  burst: ActiveAuthBurst
}

function AuthBurstOverlay({ burst }: AuthBurstOverlayProps) {
  const [useStaticFallback, setUseStaticFallback] = useState(burst.shouldReduceMotion)

  const handlePopStart = useCallback(() => {
    authTransitionStore.notifyBurstPop(burst.id)
  }, [burst.id])

  const handleBurstComplete = useCallback(() => {
    authTransitionStore.completeBurst(burst.id)
  }, [burst.id])

  const handleWebGLFallback = useCallback(() => {
    setUseStaticFallback(true)
  }, [])

  useEffect(() => {
    if (!useStaticFallback) return
    const timer = setTimeout(() => {
      authTransitionStore.completeBurst(burst.id)
    }, 380)
    return () => clearTimeout(timer)
  }, [useStaticFallback, burst.id])

  if (typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 pointer-events-none overflow-hidden select-none"
      role="status"
      aria-live="polite"
      aria-label="Autenticación completada"
    >
      {useStaticFallback ? (
        <div className="w-full h-full flex items-center justify-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.88 }}
            animate={{ opacity: [0, 1, 0], scale: [0.88, 1.02, 1.08] }}
            transition={{ duration: 0.38, ease: 'easeOut' }}
            className="w-20 h-20 rounded-full bg-gradient-to-br from-slate-200 via-slate-800 to-slate-950 border border-white/60 shadow-[0_14px_30px_rgba(24,24,27,0.3)] flex items-center justify-center"
          >
            <Check className="w-9 h-9 text-white" strokeWidth={2.6} />
          </motion.div>
        </div>
      ) : (
        <LiquidChromeBurstCanvas
          anchor={burst.anchor}
          mode={burst.mode}
          onPopStart={handlePopStart}
          onBurstComplete={handleBurstComplete}
          onFallback={handleWebGLFallback}
        />
      )}
    </div>,
    document.body
  )
}

/**
 * Root-level persistent host for the Auth Liquid Chrome Burst overlay.
 * Mounted once in `App.tsx` so navigating from `/login` -> `/` at the exact `T_POP` frame
 * allows the capillary rupture & chrome micro-mist to finish evaporating smoothly ON TOP
 * of `PostAuthOnboarding` as the user's 3D name blooms from the center.
 */
export function AuthBurstHost() {
  const activeBurst = useSyncExternalStore(
    authTransitionStore.subscribeBurst,
    authTransitionStore.getBurstSnapshot,
    () => null
  )

  if (!activeBurst) return null
  return <AuthBurstOverlay key={activeBurst.id} burst={activeBurst} />
}

export interface AuthSubmitMorphProps {
  phase: AuthSubmitPhase
  disabled?: boolean
  idleLabel: string
  loadingLabel: string
  rateLimitedLabel?: string
  onBurstComplete: () => void
}

/**
 * Liquid-Chrome Auth Submit Button & Post-Auth Real-Time 3D Sculpted WebGL Choreography:
 * 1. `idle`: 3D liquid-chrome capsule button (`lazus-chrome-button.webp`).
 * 2. `loading`: Liquid splash sweep + luminous brand progress bar inside the capsule.
 * 3. `success`: Dispatches the fullscreen WebGL 3D sculpted burst to `<AuthBurstHost />`
 *    so the route handoff occurs cleanly at `T_POP` beneath the evaporating micro-mist.
 */
export function AuthSubmitMorph({
  phase,
  disabled = false,
  idleLabel,
  loadingLabel,
  rateLimitedLabel,
  onBurstComplete,
}: AuthSubmitMorphProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const anchorRef = useRef<LiquidChromeAnchor>(computeAnchorFromButton(null))
  const onCompleteRef = useRef(onBurstComplete)
  const hasDispatchedBurstRef = useRef(false)

  useEffect(() => {
    onCompleteRef.current = onBurstComplete
  }, [onBurstComplete])

  // Capture exact button geometry on form submit (covers click & Enter key cleanly)
  useEffect(() => {
    const form = buttonRef.current?.form
    if (!form) return

    const captureAnchor = () => {
      anchorRef.current = computeAnchorFromButton(buttonRef.current)
    }

    form.addEventListener('submit', captureAnchor, { capture: true })
    return () => {
      form.removeEventListener('submit', captureAnchor, { capture: true })
    }
  }, [])

  const isLoading = phase === 'loading'
  const isSuccess = phase === 'success'

  useEffect(() => {
    if (!isSuccess) {
      hasDispatchedBurstRef.current = false
      return
    }
    if (hasDispatchedBurstRef.current) return
    hasDispatchedBurstRef.current = true

    const liveAnchor = computeAnchorFromButton(buttonRef.current)
    anchorRef.current = liveAnchor

    authTransitionStore.startBurst({
      anchor: liveAnchor,
      shouldReduceMotion,
      onPop: () => onCompleteRef.current(),
    })
  }, [isSuccess, shouldReduceMotion])

  return (
    <button
      ref={buttonRef}
      type="submit"
      disabled={disabled || phase !== 'idle'}
      aria-busy={isLoading}
      className={`relative w-full h-[54px] rounded-full overflow-hidden text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 transition-all cursor-pointer disabled:cursor-not-allowed drop-shadow-[0_10px_22px_rgba(24,24,27,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/85 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent ${
        isSuccess
          ? 'opacity-0 pointer-events-none duration-0'
          : isLoading
            ? 'scale-[0.99] opacity-95'
            : 'active:scale-[0.985] disabled:opacity-60'
      }`}
    >
      <img
        src={lazusChromeButton}
        alt=""
        aria-hidden="true"
        decoding="async"
        className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
      />

      {/* Splash loader shimmer & luminous liquid progress bar inside the button */}
      {isLoading && (
        <>
          <motion.span
            aria-hidden="true"
            className="absolute inset-y-0 w-1/2 pointer-events-none"
            style={{
              background:
                'linear-gradient(105deg, transparent 12%, rgba(255,255,255,0.46) 48%, rgba(255,112,184,0.28) 68%, transparent 88%)',
            }}
            initial={{ x: '-140%' }}
            animate={{ x: '280%' }}
            transition={{
              repeat: Infinity,
              duration: 1.0,
              ease: 'easeInOut',
            }}
          />

          <span
            aria-hidden="true"
            className="absolute bottom-[5px] left-6 right-6 h-[3px] rounded-full bg-white/25 overflow-hidden pointer-events-none"
          >
            <motion.span
              className="block h-full w-2/3 rounded-full bg-gradient-to-r from-[#FF62B0] via-white to-[#FF2E93]"
              initial={{ x: '-110%' }}
              animate={{ x: '170%' }}
              transition={{
                repeat: Infinity,
                duration: 0.95,
                ease: 'easeInOut',
              }}
            />
          </span>
        </>
      )}

      <span className="relative z-10 flex items-center justify-center gap-2">
        {isLoading ? (
          <motion.span
            animate={{ opacity: [0.82, 1, 0.82] }}
            transition={{ repeat: Infinity, duration: 1.05, ease: 'easeInOut' }}
          >
            {loadingLabel}
          </motion.span>
        ) : rateLimitedLabel ? (
          <span>{rateLimitedLabel}</span>
        ) : (
          <>
            <span>{idleLabel}</span>
            <ArrowRight className="w-4 h-4 text-white/95" strokeWidth={2.2} />
          </>
        )}
      </span>
    </button>
  )
}
