import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import lazusChromeBurstSheet from '../../../assets/lazus-chrome-burst-sheet.webp'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'

export type AuthSubmitPhase = 'idle' | 'loading' | 'success'

interface AnchorGeometry {
  startCenterX: number
  startCenterY: number
  deltaX: number
  deltaY: number
  width: number
  height: number
}

/**
 * Minimum time (ms) the splash loader inside the button remains visible before
 * morphing into the liquid-chrome droplet, so fast responses still feel fluid.
 */
export const AUTH_MIN_SPLASH_MS = 320

const TOTAL_FRAMES = 12
const SPRITE_VIEWPORT_PX = 216

/**
 * Frame-by-frame timeline (ms from start of success choreography):
 *  0 -> 01: Tiny liquid-chrome droplet emerging as button contracts
 *  1 -> 02: Growing organic droplet rising toward viewport center
 *  2 -> 03: Smooth chrome bubble (no checkmark yet)
 *  3 -> 04: Subtle checkmark embossing from inside
 *  4 -> 05: Sharpening checkmark
 *  5 -> 06: Crisp 3D checkmark bubble (held ~220 ms at center)
 *  6 -> 07: Surface ripple
 *  7 -> 08: Pressurized wavy chrome bubble
 *  8 -> 09: Star-shaped tension spikes pulling outward
 *  9 -> 10: Center-outward rupture & splash (haptic pulse)
 * 10 -> 11: Expanding splash crown + 3D liquid-chrome droplets
 * 11 -> 12: Wide 3D splatter dispersing outward & dissolving cleanly
 */
const FRAME_TIMESTAMPS_MS: readonly number[] = [
  0, // Frame 0 (01)
  125, // Frame 1 (02)
  225, // Frame 2 (03)
  330, // Frame 3 (04)
  435, // Frame 4 (05)
  540, // Frame 5 (06 - held at center)
  760, // Frame 6 (07)
  845, // Frame 7 (08)
  930, // Frame 8 (09)
  1015, // Frame 9 (10 - burst!)
  1115, // Frame 10 (11)
  1225, // Frame 11 (12)
]

const CHOREOGRAPHY_DURATION_MS = 1410
const BURST_START_FRAME = 9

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
  const [frameIndex, setFrameIndex] = useState<number>(shouldReduceMotion ? 5 : 0)
  const [isRising, setIsRising] = useState<boolean>(false)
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
      const reducedTimer = setTimeout(completeOnce, 340)
      return () => clearTimeout(reducedTimer)
    }

    const timers: ReturnType<typeof setTimeout>[] = []

    // Begin gliding toward exact viewport center right as droplet forms
    timers.push(
      setTimeout(() => {
        setIsRising(true)
      }, 95)
    )

    // Schedule each of the 12 sprite frames deterministically
    for (let idx = 1; idx < FRAME_TIMESTAMPS_MS.length; idx++) {
      timers.push(
        setTimeout(() => {
          setFrameIndex(idx)
          if (idx === BURST_START_FRAME) {
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
              try {
                navigator.vibrate(22)
              } catch {
                // Ignore haptics errors on restricted contexts
              }
            }
          }
        }, FRAME_TIMESTAMPS_MS[idx])
      )
    }

    timers.push(setTimeout(completeOnce, CHOREOGRAPHY_DURATION_MS))

    return () => {
      for (const timer of timers) {
        clearTimeout(timer)
      }
    }
  }, [shouldReduceMotion])

  if (typeof document === 'undefined') {
    return null
  }

  const isBursting = frameIndex >= BURST_START_FRAME
  const isFinalDispersal = frameIndex === TOTAL_FRAMES - 1
  const spriteOffsetPct = (frameIndex * 100) / TOTAL_FRAMES

  return createPortal(
    <div
      className="fixed inset-0 z-50 pointer-events-none overflow-hidden select-none"
      role="status"
      aria-live="polite"
      aria-label="Autenticación completada"
    >
      {shouldReduceMotion ? (
        <div className="w-full h-full flex items-center justify-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: [0, 1, 0], scale: [0.92, 1, 1.04] }}
            transition={{ duration: 0.34, ease: 'easeOut' }}
            className="overflow-hidden"
            style={{ width: 156, height: 156 }}
          >
            <img
              src={lazusChromeBurstSheet}
              alt=""
              aria-hidden="true"
              className="h-full max-w-none select-none pointer-events-none"
              style={{
                width: `${TOTAL_FRAMES * 100}%`,
                transform: `translate3d(-${(5 * 100) / TOTAL_FRAMES}%, 0, 0)`,
              }}
            />
          </motion.div>
        </div>
      ) : (
        <motion.div
          style={{
            position: 'fixed',
            left: anchor.startCenterX,
            top: anchor.startCenterY,
          }}
          initial={{ x: 0, y: 0 }}
          animate={isRising ? { x: anchor.deltaX, y: anchor.deltaY } : { x: 0, y: 0 }}
          transition={{
            type: 'spring',
            stiffness: 150,
            damping: 19,
            mass: 0.85,
          }}
        >
          <div className="relative -translate-x-1/2 -translate-y-1/2 flex items-center justify-center">
            {/* Button capsule rapidly contracting into the center droplet */}
            <motion.div
              aria-hidden="true"
              className="absolute overflow-hidden rounded-full pointer-events-none"
              initial={{
                width: anchor.width,
                height: anchor.height,
                opacity: 1,
                scale: 1,
              }}
              animate={{
                width: 44,
                height: 44,
                opacity: 0,
                scale: 0.72,
              }}
              transition={{
                duration: 0.17,
                ease: [0.32, 0, 0.2, 1],
              }}
            >
              <img
                src={lazusChromeButton}
                alt=""
                className="w-full h-full object-fill"
              />
            </motion.div>

            {/* Subtle luminous aura behind the 3D chrome (no external shapes) */}
            <motion.div
              aria-hidden="true"
              className="absolute rounded-full pointer-events-none"
              style={{
                width: 150,
                height: 150,
                background:
                  'radial-gradient(circle, rgba(255,255,255,0.6) 0%, rgba(255,98,176,0.22) 52%, rgba(255,46,147,0) 74%)',
                filter: 'blur(16px)',
              }}
              initial={{ opacity: 0, scale: 0.3 }}
              animate={
                isFinalDispersal
                  ? { opacity: 0, scale: 1.9 }
                  : isBursting
                    ? { opacity: 0.75, scale: 1.45 }
                    : isRising
                      ? { opacity: 0.8, scale: 1.05 }
                      : { opacity: 0.45, scale: 0.5 }
              }
              transition={{ duration: 0.26, ease: 'easeOut' }}
            />

            {/* 12-frame 3D Liquid-Chrome Morph & Center-Outward Burst Sprite */}
            <motion.div
              className="relative overflow-hidden pointer-events-none"
              style={{
                width: SPRITE_VIEWPORT_PX,
                height: SPRITE_VIEWPORT_PX,
              }}
              initial={{ opacity: 0, scale: 0.72 }}
              animate={
                isFinalDispersal
                  ? { opacity: 0, scale: 1.24 }
                  : isBursting
                    ? { opacity: 1, scale: 1.1 }
                    : { opacity: 1, scale: 1 }
              }
              transition={
                isFinalDispersal
                  ? { duration: 0.19, ease: [0.16, 1, 0.3, 1] }
                  : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
              }
            >
              <img
                src={lazusChromeBurstSheet}
                alt=""
                aria-hidden="true"
                className="h-full max-w-none select-none pointer-events-none drop-shadow-[0_14px_26px_rgba(24,24,27,0.26)]"
                style={{
                  width: `${TOTAL_FRAMES * 100}%`,
                  transform: `translate3d(-${spriteOffsetPct}%, 0, 0)`,
                  willChange: 'transform',
                }}
              />
            </motion.div>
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
 * 3. `success`: Contracts into a tiny liquid-chrome droplet, rises to viewport center while
 *    inflating into a smooth bubble -> forming the 3D checkmark -> rupturing from the center
 *    outward via the 12-frame liquid-chrome sprite sheet over the same `AuthLiquidBackground`.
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

  // Preload 12-frame liquid-chrome sprite sheet so frame-0 is decoded before submit
  useEffect(() => {
    if (typeof Image === 'undefined') return
    const img = new Image()
    img.src = lazusChromeBurstSheet
  }, [])

  // Capture exact button geometry on form submit (covers click & Enter key cleanly)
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
