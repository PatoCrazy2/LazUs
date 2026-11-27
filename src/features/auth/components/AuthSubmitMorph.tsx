import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import lazusChromeCheckmark from '../../../assets/lazus-chrome-checkmark.webp'

export type AuthSubmitPhase = 'idle' | 'loading' | 'success'

type ChoreographyStage = 'morph' | 'rise' | 'burst'

interface AnchorGeometry {
  startCenterX: number
  startCenterY: number
  deltaX: number
  deltaY: number
  width: number
  height: number
}

interface BurstDroplet {
  id: number
  x: number
  y: number
  size: number
  delay: number
  variant: 'chrome' | 'pink' | 'pearl'
}

const BURST_DROPLETS: readonly BurstDroplet[] = [
  { id: 0, x: 0, y: -116, size: 12, delay: 0.0, variant: 'chrome' },
  { id: 1, x: 64, y: -96, size: 9, delay: 0.02, variant: 'pink' },
  { id: 2, x: 112, y: -42, size: 13, delay: 0.01, variant: 'chrome' },
  { id: 3, x: 122, y: 22, size: 8, delay: 0.03, variant: 'pearl' },
  { id: 4, x: 88, y: 84, size: 11, delay: 0.015, variant: 'pink' },
  { id: 5, x: 30, y: 114, size: 9, delay: 0.035, variant: 'chrome' },
  { id: 6, x: -34, y: 112, size: 12, delay: 0.01, variant: 'pearl' },
  { id: 7, x: -92, y: 80, size: 10, delay: 0.025, variant: 'chrome' },
  { id: 8, x: -124, y: 18, size: 13, delay: 0.005, variant: 'pink' },
  { id: 9, x: -108, y: -48, size: 9, delay: 0.03, variant: 'chrome' },
  { id: 10, x: -62, y: -98, size: 11, delay: 0.015, variant: 'pearl' },
  { id: 11, x: 20, y: -76, size: 7, delay: 0.04, variant: 'pink' },
]

const DROPLET_BACKGROUNDS: Record<BurstDroplet['variant'], string> = {
  chrome: 'radial-gradient(circle at 30% 28%, #FFFFFF 0%, #BFDBFE 38%, #334155 82%, #0F172A 100%)',
  pink: 'radial-gradient(circle at 30% 28%, #FFFFFF 0%, #FF85C2 42%, #FF2E93 100%)',
  pearl: 'radial-gradient(circle at 32% 30%, #FFFFFF 0%, #FFE4F2 55%, #C4B5FD 100%)',
}

/**
 * Minimum time (ms) the splash loader inside the button remains visible before
 * morphing into the checkmark bubble, so ultra-fast responses still feel fluid.
 */
export const AUTH_MIN_SPLASH_MS = 320

function computeAnchorFromButton(buttonEl: HTMLButtonElement | null): AnchorGeometry {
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
    deltaX: viewportW / 2 - startCenterX,
    deltaY: viewportH / 2 - startCenterY,
    width,
    height,
  }
}

interface AuthBurstOverlayProps {
  anchor: AnchorGeometry
  shouldReduceMotion: boolean
  onBurstComplete: () => void
}

function AuthBurstOverlay({
  anchor,
  shouldReduceMotion,
  onBurstComplete,
}: AuthBurstOverlayProps) {
  const [stage, setStage] = useState<ChoreographyStage>('morph')
  const onBurstCompleteRef = useRef(onBurstComplete)
  const hasCompletedRef = useRef(false)

  useEffect(() => {
    onBurstCompleteRef.current = onBurstComplete
  }, [onBurstComplete])

  useEffect(() => {
    const completeOnce = () => {
      if (hasCompletedRef.current) return
      hasCompletedRef.current = true
      onBurstCompleteRef.current()
    }

    if (shouldReduceMotion) {
      const reducedTimer = setTimeout(completeOnce, 320)
      return () => clearTimeout(reducedTimer)
    }

    const riseTimer = setTimeout(() => {
      setStage('rise')
    }, 240)

    const burstTimer = setTimeout(() => {
      setStage('burst')
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(18)
        } catch {
          // Ignore haptics errors on restricted contexts
        }
      }
    }, 740)

    const doneTimer = setTimeout(completeOnce, 1140)

    return () => {
      clearTimeout(riseTimer)
      clearTimeout(burstTimer)
      clearTimeout(doneTimer)
    }
  }, [shouldReduceMotion])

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
      {shouldReduceMotion ? (
        <div className="w-full h-full flex items-center justify-center">
          <motion.img
            src={lazusChromeCheckmark}
            alt=""
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: [0, 1, 0], scale: [0.9, 1, 1.05] }}
            transition={{ duration: 0.32, ease: 'easeOut' }}
            className="w-24 h-24 object-contain drop-shadow-[0_14px_28px_rgba(24,24,27,0.28)]"
          />
        </div>
      ) : (
        <motion.div
          style={{
            position: 'fixed',
            left: anchor.startCenterX,
            top: anchor.startCenterY,
          }}
          initial={{ x: 0, y: 0 }}
          animate={stage === 'morph' ? { x: 0, y: 0 } : { x: anchor.deltaX, y: anchor.deltaY }}
          transition={{
            type: 'spring',
            stiffness: 175,
            damping: 20,
            mass: 0.85,
          }}
        >
          <div className="relative -translate-x-1/2 -translate-y-1/2 flex items-center justify-center">
            {/* Soft iridescent rose-chrome ambient halo */}
            <motion.div
              aria-hidden="true"
              className="absolute rounded-full pointer-events-none"
              style={{
                width: 124,
                height: 124,
                background:
                  'radial-gradient(circle, rgba(255,255,255,0.72) 0%, rgba(255,98,176,0.34) 48%, rgba(255,46,147,0) 74%)',
                filter: 'blur(12px)',
              }}
              initial={{ opacity: 0, scale: 0.5 }}
              animate={
                stage === 'morph'
                  ? { opacity: 0.65, scale: 0.85 }
                  : stage === 'rise'
                    ? { opacity: 0.95, scale: 1.2 }
                    : { opacity: 0, scale: 2.35 }
              }
              transition={{ duration: stage === 'burst' ? 0.36 : 0.42, ease: 'easeOut' }}
            />

            {/* Morphing capsule -> 3D liquid-chrome checkmark bubble */}
            <motion.div
              className="relative flex items-center justify-center overflow-visible"
              initial={{
                width: anchor.width,
                height: anchor.height,
                scale: 1,
                opacity: 1,
              }}
              animate={
                stage === 'morph'
                  ? {
                      width: 88,
                      height: 88,
                      scale: 1,
                      opacity: 1,
                      rotate: 0,
                    }
                  : stage === 'rise'
                    ? {
                        width: 96,
                        height: 96,
                        scale: 1.18,
                        opacity: 1,
                        rotate: [0, -3.5, 2.5, 0],
                      }
                    : {
                        width: 96,
                        height: 96,
                        scale: [1.18, 1.02, 1.72],
                        opacity: [1, 1, 0],
                        rotate: 0,
                      }
              }
              transition={
                stage === 'morph'
                  ? { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                  : stage === 'rise'
                    ? { duration: 0.48, ease: [0.22, 1, 0.36, 1] }
                    : { duration: 0.34, times: [0, 0.24, 1], ease: [0.16, 1, 0.3, 1] }
              }
            >
              {/* Fading capsule skin during initial contraction */}
              <motion.img
                src={lazusChromeButton}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-fill rounded-full"
                initial={{ opacity: 1 }}
                animate={{ opacity: 0 }}
                transition={{ duration: 0.17, ease: 'easeOut' }}
              />

              {/* Emerging 3D liquid-chrome checkmark bubble */}
              <motion.img
                src={lazusChromeCheckmark}
                alt=""
                aria-hidden="true"
                className="relative z-10 w-full h-full object-contain drop-shadow-[0_14px_28px_rgba(24,24,27,0.3)]"
                initial={{ opacity: 0, scale: 0.68 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.22, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
              />
            </motion.div>

            {/* Specular shockwave rings + liquid droplets on burst */}
            {stage === 'burst' && (
              <>
                <motion.div
                  aria-hidden="true"
                  className="absolute w-24 h-24 rounded-full border-2 border-white/90 shadow-[0_0_24px_rgba(255,255,255,0.65)]"
                  initial={{ scale: 0.55, opacity: 0.92 }}
                  animate={{ scale: 2.75, opacity: 0 }}
                  transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                />
                <motion.div
                  aria-hidden="true"
                  className="absolute w-24 h-24 rounded-full border border-[#FF2E93]/75"
                  initial={{ scale: 0.5, opacity: 0.78 }}
                  animate={{ scale: 3.15, opacity: 0 }}
                  transition={{ duration: 0.42, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
                />

                {BURST_DROPLETS.map((droplet) => (
                  <motion.span
                    key={droplet.id}
                    aria-hidden="true"
                    className="absolute rounded-full shadow-[0_4px_12px_rgba(24,24,27,0.18)]"
                    style={{
                      width: droplet.size,
                      height: droplet.size,
                      background: DROPLET_BACKGROUNDS[droplet.variant],
                    }}
                    initial={{ x: 0, y: 0, scale: 0.35, opacity: 0.98 }}
                    animate={{
                      x: droplet.x,
                      y: droplet.y,
                      scale: [0.35, 1.15, 0],
                      opacity: [0.98, 0.92, 0],
                    }}
                    transition={{
                      duration: 0.38,
                      delay: droplet.delay,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                  />
                ))}
              </>
            )}
          </div>
        </motion.div>
      )}
    </div>,
    document.body
  )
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
 * Liquid-Chrome Auth Submit Button & Post-Auth Celebration Choreography:
 * 1. `idle`: 3D liquid-chrome capsule button (`lazus-chrome-button.webp`).
 * 2. `loading`: Liquid splash sweep + luminous brand progress bar inside the capsule.
 * 3. `success`: Morphs into the 3D liquid-chrome checkmark bubble (`lazus-chrome-checkmark.webp`),
 *    glides smoothly to viewport center, and bursts into specular rings + droplets over the
 *    exact same `AuthLiquidBackground`.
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
  const [anchor, setAnchor] = useState<AnchorGeometry>(() => computeAnchorFromButton(null))

  // Preload 3D liquid-chrome checkmark WebP so morph frame-0 is instantaneous
  useEffect(() => {
    if (typeof Image === 'undefined') return
    const img = new Image()
    img.src = lazusChromeCheckmark
  }, [])

  // Capture exact button geometry on form submit (covers click & Enter key without setState-in-effect)
  useEffect(() => {
    const form = buttonRef.current?.form
    if (!form) return

    const captureAnchor = () => {
      setAnchor(computeAnchorFromButton(buttonRef.current))
    }

    form.addEventListener('submit', captureAnchor, { capture: true })
    return () => {
      form.removeEventListener('submit', captureAnchor, { capture: true })
    }
  }, [])

  const isLoading = phase === 'loading'
  const isSuccess = phase === 'success'

  return (
    <>
      <button
        ref={buttonRef}
        type="submit"
        disabled={disabled || phase !== 'idle'}
        aria-busy={isLoading}
        className={`relative w-full h-[54px] rounded-full overflow-hidden text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 transition-all cursor-pointer disabled:cursor-not-allowed drop-shadow-[0_10px_22px_rgba(24,24,27,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/85 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent ${
          isSuccess
            ? 'opacity-0 pointer-events-none'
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
                  'linear-gradient(105deg, transparent 15%, rgba(255,255,255,0.42) 50%, rgba(255,98,176,0.24) 68%, transparent 88%)',
              }}
              initial={{ x: '-140%' }}
              animate={{ x: '280%' }}
              transition={{
                repeat: Infinity,
                duration: 1.05,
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
                  duration: 1.0,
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
              transition={{ repeat: Infinity, duration: 1.1, ease: 'easeInOut' }}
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

      {isSuccess && (
        <AuthBurstOverlay
          anchor={anchor}
          shouldReduceMotion={shouldReduceMotion}
          onBurstComplete={onBurstComplete}
        />
      )}
    </>
  )
}
