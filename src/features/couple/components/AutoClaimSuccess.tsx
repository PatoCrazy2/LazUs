import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { memo, useCallback, useEffect, useRef } from 'react'
import { LiquidSilkBackground } from '../../../components/ui/LiquidSilkBackground'
import { useViscousGyroscope } from '../hooks/useViscousGyroscope'
import {
  ensureMatcapPixels,
  getCachedMatcapPixels,
  type MatcapPixelBuffer,
  sampleMatcapBilinear,
} from './chromeMatcap'
import { ContactlessChromeWaves } from './NfcTapToPayRadar'
import { extractFirstName } from './onboarding.utils'
import { ViscousGlitterCrown } from './ViscousGlitterCrown'

export interface AutoClaimSuccessProps {
  userName?: string | null
  /**
   * `'detecting'` keeps the top NFC crystal visor (`35dvh`, radius 34px) poised while
   * the virgin bracelet is verified/claimed; `'linked'` (default) expands that same
   * WebGL visor to `100dvh` (`radius: 0`) and blooms the 3D sculpted chrome check.
   */
  phase?: 'detecting' | 'linked'
  /** Auto-advance delay in ms after entering `'linked'` (`0` disables auto-advance). */
  autoAdvanceMs?: number
  onContinue: () => void
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const
const DEFAULT_AUTO_ADVANCE_MS = 1900

const CHROME_CHECK_CSS_W = 86
const CHROME_CHECK_CSS_H = 86

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax
  const aby = by - ay
  const apx = px - ax
  const apy = py - ay
  const lenSq = abx * abx + aby * aby
  const t = lenSq > 0 ? Math.max(0, Math.min(1, (apx * abx + apy * aby) / lenSq)) : 0
  const qx = ax + abx * t
  const qy = ay + aby * t
  return Math.hypot(px - qx, py - qy)
}

function sdCheckSpine(x: number, y: number): number {
  // Balanced checkmark geometry in 86x86 CSS px space with liquid-metal smooth-min elbow
  const d1 = distToSegment(x, y, 22.0, 45.5, 37.2, 61.0)
  const d2 = distToSegment(x, y, 37.2, 61.0, 65.5, 26.5)
  const k = 2.1
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (d2 - d1)) / k))
  return d2 * (1 - h) + d1 * h - k * h * (1 - h)
}

/**
 * 6x-supersampled 3D sculpted liquid-chrome checkmark sampled from `lazus-chrome-matcap.png`
 * (matching the studio obsidian-steel-ice chrome of Auth & ContactlessChromeWaves).
 */
export function ChromeCheckEmblem() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    let cancelled = false

    const paint = (matcap: MatcapPixelBuffer | null) => {
      if (cancelled) return
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const outDpr = Math.max(3, Math.min(4, Math.ceil(window.devicePixelRatio || 1)))
      const pw = Math.round(CHROME_CHECK_CSS_W * outDpr)
      const ph = Math.round(CHROME_CHECK_CSS_H * outDpr)
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }

      const imgData = ctx.createImageData(pw, ph)
      const out = imgData.data

      const tubeRadius = 6.35
      const invR = 1 / tubeRadius
      const aaWidth = 0.48 / outDpr
      const eps = 0.22
      const subOffsets = [0.25, 0.75]

      for (let py = 0; py < ph; py++) {
        for (let px = 0; px < pw; px++) {
          let accR = 0
          let accG = 0
          let accB = 0
          let accA = 0

          for (let sy = 0; sy < 2; sy++) {
            const y = (py + subOffsets[sy]) / outDpr
            for (let sx = 0; sx < 2; sx++) {
              const x = (px + subOffsets[sx]) / outDpr
              const dist = sdCheckSpine(x, y)

              if (dist >= tubeRadius + aaWidth) continue

              const a = Math.min(1, Math.max(0, (tubeRadius + aaWidth - dist) / (aaWidth * 2)))

              let gx = 0
              let gy = 0
              if (dist > 0.002) {
                gx = sdCheckSpine(x + eps, y) - sdCheckSpine(x - eps, y)
                gy = sdCheckSpine(x, y + eps) - sdCheckSpine(x, y - eps)
                const gLen = Math.hypot(gx, gy)
                if (gLen > 1e-5) {
                  gx /= gLen
                  gy /= gLen
                }
              }

              const radialRatio = Math.min(1, dist * invR)
              const nx = gx * radialRatio
              const ny = gy * radialRatio
              const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, nx * nx + ny * ny)))
              const [r, g, b] = sampleMatcapBilinear(matcap, nx, ny, nz)

              accR += r * a
              accG += g * a
              accB += b * a
              accA += a
            }
          }

          if (accA <= 0.001) continue
          const outAlpha = accA * 0.25
          const invAccA = 1 / accA
          const idx = (py * pw + px) * 4
          out[idx] = Math.round(accR * invAccA)
          out[idx + 1] = Math.round(accG * invAccA)
          out[idx + 2] = Math.round(accB * invAccA)
          out[idx + 3] = Math.round(outAlpha * 255)
        }
      }

      ctx.putImageData(imgData, 0, 0)
    }

    paint(getCachedMatcapPixels())
    const unsubscribe = ensureMatcapPixels((buf) => paint(buf))

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  return (
    <div className="relative inline-flex items-center justify-center drop-shadow-[0_10px_20px_rgba(24,8,28,0.34)]">
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-testid="chrome-check-emblem"
        style={{ width: `${CHROME_CHECK_CSS_W}px`, height: `${CHROME_CHECK_CSS_H}px` }}
        className="block pointer-events-none select-none"
      />
    </div>
  )
}

/**
 * Celebración continua de Auto-claim:
 * El visor NFC superior (`35dvh`) se agranda hasta ocupar toda la pantalla (`100dvh`),
 * revela la palomita 3D cromada con "Pulsera vinculada" y avanza suavemente al Paso 2.
 */
export const AutoClaimSuccess = memo(function AutoClaimSuccess({
  userName,
  phase = 'linked',
  autoAdvanceMs = DEFAULT_AUTO_ADVANCE_MS,
  onContinue,
}: AutoClaimSuccessProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const { tiltRef } = useViscousGyroscope(!shouldReduceMotion)
  const hasContinuedRef = useRef(false)
  const hasVibratedRef = useRef(false)

  const isLinked = phase === 'linked'
  const hasCustomName = Boolean(userName && userName.trim() && userName.trim() !== 'ti')
  const firstName = hasCustomName ? extractFirstName(userName) : null

  const triggerContinue = useCallback(() => {
    if (hasContinuedRef.current) return
    hasContinuedRef.current = true
    onContinue()
  }, [onContinue])

  // Subtle haptic confirmation & timed auto-advance once the visor locks into 'linked'
  useEffect(() => {
    if (!isLinked) return

    if (!hasVibratedRef.current && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      hasVibratedRef.current = true
      try {
        const canVibrate =
          !('userActivation' in navigator) || Boolean(navigator.userActivation?.hasBeenActive)
        if (canVibrate) {
          navigator.vibrate([24, 44, 24])
        }
      } catch {
        // Ignore browser vibration restrictions silently
      }
    }

    if (autoAdvanceMs <= 0) return

    const delayMs = shouldReduceMotion ? Math.min(750, autoAdvanceMs) : autoAdvanceMs
    const timerId = window.setTimeout(() => {
      triggerContinue()
    }, delayMs)

    return () => {
      window.clearTimeout(timerId)
    }
  }, [isLinked, autoAdvanceMs, shouldReduceMotion, triggerContinue])

  return (
    <div
      data-testid="auto-claim-visor-scene"
      data-phase={phase}
      className="fixed inset-0 z-20 flex flex-col overflow-hidden select-none text-white"
    >
      {/* Keep shared LiquidSilkBackdropHost warm beneath the scene for zero-cut Step 2 handoff */}
      <LiquidSilkBackground pulseActive={isLinked} />

      {/* Frosted smoked-plum backdrop matching NfcTapToPayRadar while the visor is at 35dvh */}
      <div
        aria-hidden="true"
        style={{
          background:
            'linear-gradient(180deg, rgba(28, 12, 23, 0.72) 0%, rgba(22, 9, 18, 0.78) 55%, rgba(16, 7, 13, 0.84) 100%)',
          backdropFilter: 'blur(20px) saturate(115%)',
          WebkitBackdropFilter: 'blur(20px) saturate(115%)',
        }}
        className={`absolute inset-0 z-0 transition-opacity duration-500 ${
          isLinked ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      />

      {/* Single continuous NFC Crystal Visor expanding from 35dvh (top) -> 100dvh (full-screen) */}
      <motion.div
        data-testid="auto-claim-expanding-visor"
        initial={
          shouldReduceMotion
            ? false
            : {
                height: '35dvh',
                paddingTop: 6,
                paddingLeft: 8,
                paddingRight: 8,
              }
        }
        animate={
          isLinked
            ? {
                height: '100dvh',
                paddingTop: 0,
                paddingLeft: 0,
                paddingRight: 0,
              }
            : {
                height: '35dvh',
                paddingTop: 6,
                paddingLeft: 8,
                paddingRight: 8,
              }
        }
        transition={
          shouldReduceMotion
            ? { duration: 0 }
            : { duration: 0.66, ease: EASE_SILK }
        }
        className={`relative z-10 w-full flex flex-col ${
          isLinked ? 'pt-0' : 'pt-safe'
        }`}
      >
        <div
          onClick={isLinked ? triggerContinue : undefined}
          role={isLinked ? 'button' : undefined}
          tabIndex={isLinked ? 0 : undefined}
          aria-label={
            isLinked ? 'Pulsera vinculada. Toca para continuar con tu pareja' : undefined
          }
          onKeyDown={
            isLinked
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    triggerContinue()
                  }
                }
              : undefined
          }
          className={`relative w-full flex-1 flex flex-col items-center justify-center text-center px-6 overflow-hidden ${
            isLinked ? 'rounded-none cursor-pointer pt-safe pb-safe' : 'rounded-[34px]'
          }`}
        >
          <ViscousGlitterCrown
            tiltRef={tiltRef}
            shouldReduceMotion={shouldReduceMotion}
            radius={isLinked ? 0 : 34}
          />

          <AnimatePresence mode="wait">
            {!isLinked ? (
              <motion.div
                key="visor-detecting"
                initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: -8 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className="relative z-10 flex flex-col items-center gap-2"
              >
                <ContactlessChromeWaves />
                <p className="font-brand-tagline text-[16px] font-semibold tracking-[-0.015em] text-white drop-shadow-[0_2px_10px_rgba(145,25,90,0.38)]">
                  Acerca aquí tu pulsera
                </p>
              </motion.div>
            ) : (
              <motion.div
                key="visor-linked"
                initial={shouldReduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.32, delay: shouldReduceMotion ? 0 : 0.16 }}
                style={{
                  background:
                    'radial-gradient(closest-side, rgba(132, 16, 78, 0.20) 0%, rgba(132, 16, 78, 0) 100%)',
                }}
                className="relative z-10 flex flex-col items-center justify-center gap-6 px-6 py-10 max-w-[340px]"
              >
                {/* Convex Liquid Crystal Medallion + 3D Obsidian-Ice Chrome Check */}
                <motion.div
                  initial={shouldReduceMotion ? false : { scale: 0.56, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  transition={
                    shouldReduceMotion
                      ? { duration: 0 }
                      : { delay: 0.2, type: 'spring', stiffness: 290, damping: 20, mass: 0.85 }
                  }
                  className="liquid-crystal-tile w-[108px] h-[108px] rounded-[32px] flex items-center justify-center"
                >
                  <ChromeCheckEmblem />
                </motion.div>

                <motion.div
                  initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={
                    shouldReduceMotion
                      ? { duration: 0 }
                      : { delay: 0.3, duration: 0.44, ease: EASE_SILK }
                  }
                  className="space-y-2"
                >
                  <h2 className="font-brand-tagline text-[32px] leading-[1.1] font-bold tracking-[-0.025em] text-white drop-shadow-[0_3px_14px_rgba(118,14,72,0.42)]">
                    Pulsera vinculada
                  </h2>
                  <p className="font-ui-soft text-[15px] font-medium leading-relaxed text-white/90 drop-shadow-[0_2px_10px_rgba(118,14,72,0.34)]">
                    {firstName
                      ? `Ya está enlazada a tu cuenta, ${firstName}`
                      : 'Ya está enlazada a tu cuenta'}
                  </p>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  )
})
