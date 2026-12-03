import { motion, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import { memo, useEffect, useRef } from 'react'
import { useViscousGyroscope } from '../hooks/useViscousGyroscope'
import {
  ensureMatcapPixels,
  getCachedMatcapPixels,
  type MatcapPixelBuffer,
  sampleMatcapBilinear,
} from './chromeMatcap'
import { ViscousGlitterCrown } from './ViscousGlitterCrown'

export interface NfcTapToPayRadarProps {
  /** Closes the active NFC reader view and returns to the decision step. */
  onClose: () => void
  /** Customizes headline (reusable for Step 1 or Step 2). */
  title?: string
  /** Customizes short instruction text. */
  instruction?: string
  /** Top prompt under the contactless indicator. */
  topPrompt?: string
  /** Optional subtle realtime listening caption (used in Step 2). */
  realtimeStatusText?: string | null
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const

const CHROME_WAVES_CSS_W = 42
const CHROME_WAVES_CSS_H = 36

/**
 * Compact static 3-arc contactless NFC waves sculpted as 6x-supersampled 3D inflated tubes
 * sampled from `lazus-chrome-matcap.png` (razor-sharp even on 1x desktop monitors).
 */
export function ContactlessChromeWaves() {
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

      // Force >= 3x backing resolution + 2x2 internal SSAA (6x effective supersampling)
      const outDpr = Math.max(3, Math.min(4, Math.ceil(window.devicePixelRatio || 1)))
      const pw = Math.round(CHROME_WAVES_CSS_W * outDpr)
      const ph = Math.round(CHROME_WAVES_CSS_H * outDpr)
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }

      const imgData = ctx.createImageData(pw, ph)
      const out = imgData.data

      const cx = 4.8
      const cy = CHROME_WAVES_CSS_H * 0.5
      const arcs = [
        { r: 10.0, halfAng: 0.62 },
        { r: 17.5, halfAng: 0.64 },
        { r: 25.0, halfAng: 0.66 },
      ]
      const tubeRadius = 2.25
      const invR = 1 / tubeRadius
      const aaWidth = 0.45 / outDpr
      const subOffsets = [0.25, 0.75]

      for (let py = 0; py < ph; py++) {
        for (let px = 0; px < pw; px++) {
          let accR = 0
          let accG = 0
          let accB = 0
          let accA = 0

          for (let sy = 0; sy < 2; sy++) {
            const y = (py + subOffsets[sy]) / outDpr
            const dy = y - cy
            for (let sx = 0; sx < 2; sx++) {
              const x = (px + subOffsets[sx]) / outDpr
              const dx = x - cx
              const ang = Math.atan2(dy, dx)

              let bestDist = 1e9
              let bestVx = 0
              let bestVy = 0

              for (let i = 0; i < 3; i++) {
                const arc = arcs[i]
                const ca = Math.max(-arc.halfAng, Math.min(arc.halfAng, ang))
                const ax = cx + Math.cos(ca) * arc.r
                const ay = cy + Math.sin(ca) * arc.r
                const vx = x - ax
                const vy = y - ay
                const dist = Math.hypot(vx, vy)
                if (dist < bestDist) {
                  bestDist = dist
                  bestVx = vx
                  bestVy = vy
                }
              }

              if (bestDist >= tubeRadius + aaWidth) continue

              const a = Math.min(1, Math.max(0, (tubeRadius + aaWidth - bestDist) / (aaWidth * 2)))
              let nx = bestVx * invR
              let ny = bestVy * invR
              const len2 = nx * nx + ny * ny
              if (len2 > 1) {
                const invLen = 1 / Math.sqrt(len2)
                nx *= invLen
                ny *= invLen
              }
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
    <div className="relative inline-flex items-center justify-center drop-shadow-[0_4px_9px_rgba(24,8,28,0.28)]">
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{ width: `${CHROME_WAVES_CSS_W}px`, height: `${CHROME_WAVES_CSS_H}px` }}
        className="block pointer-events-none select-none"
      />
    </div>
  )
}

/**
 * Apple Tap-to-Pay inspired NFC reader scene over a frosted smoked-plum dimmer:
 * top full-width rounded crystal visor housing the viscous glitter crown & NFC indicator,
 * and clean white copy + close (`✕`) floating over the dimmed backdrop.
 */
export const NfcTapToPayRadar = memo(function NfcTapToPayRadar({
  onClose,
  title = 'Vincula tu pulsera',
  instruction = 'Toca el borde superior con tu pulsera para enlazarla a tu cuenta.',
  topPrompt = 'Acerca aquí tu pulsera',
  realtimeStatusText = null,
}: NfcTapToPayRadarProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const { tiltRef } = useViscousGyroscope(!shouldReduceMotion)

  return (
    <motion.div
      data-testid="nfc-tap-to-pay-radar"
      initial={shouldReduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.34, ease: EASE_SILK }}
      style={{
        background:
          'linear-gradient(180deg, rgba(28, 12, 23, 0.72) 0%, rgba(22, 9, 18, 0.78) 55%, rgba(16, 7, 13, 0.84) 100%)',
        backdropFilter: 'blur(20px) saturate(115%)',
        WebkitBackdropFilter: 'blur(20px) saturate(115%)',
      }}
      className="fixed inset-0 z-20 flex flex-col justify-between overflow-hidden pt-safe pb-safe select-none text-white"
    >
      {/* 1. Top Full-Width Crystal Visor (~35%) snug near the top NFC frame */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: -14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.06, duration: 0.44, ease: EASE_SILK }
        }
        className="relative z-10 w-full px-1.5 sm:px-2.5 pt-1 sm:pt-1.5"
      >
        <div
          data-testid="nfc-crystal-visor"
          className="relative w-full min-h-[35dvh] rounded-[34px] flex flex-col items-center justify-center text-center px-6 py-7 gap-2.5"
        >
          <ViscousGlitterCrown
            tiltRef={tiltRef}
            shouldReduceMotion={shouldReduceMotion}
            radius={34}
          />

          <div className="relative z-10 flex flex-col items-center gap-2">
            <ContactlessChromeWaves />
            <p className="font-brand-tagline text-[16px] font-semibold tracking-[-0.015em] text-white drop-shadow-[0_2px_10px_rgba(145,25,90,0.38)]">
              {topPrompt}
            </p>
          </div>
        </div>
      </motion.div>

      {/* 2. Fixed Editorial Title + Subtitle over Pure Black Backdrop */}
      <div className="relative z-10 w-full max-w-[320px] mx-auto px-5 my-auto text-center space-y-3">
        <h2 className="font-brand-tagline text-[36px] leading-[1.08] font-bold tracking-[-0.025em] text-white">
          {title}
        </h2>
        <p className="font-ui-soft text-[15px] font-medium leading-[1.5] text-white/75 max-w-[270px] mx-auto">
          {instruction}
        </p>
        {realtimeStatusText && (
          <div className="pt-1 flex items-center justify-center gap-2 text-[12.5px] font-ui-soft text-white/70">
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full bg-[#FF8CC8] animate-pulse shadow-[0_0_8px_rgba(255,140,200,0.85)]"
            />
            <span>{realtimeStatusText}</span>
          </div>
        )}
      </div>

      {/* 3. Bottom Crystal Close Bubble (`✕`) */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.18, duration: 0.4, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[390px] mx-auto pb-8 px-6 flex flex-col items-center text-center"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar lector NFC y volver"
          className="w-14 h-14 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/30 shadow-[inset_0_1px_2px_rgba(255,255,255,0.4),0_10px_24px_rgba(0,0,0,0.45)] flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer"
        >
          <X className="w-5 h-5" strokeWidth={2.3} />
        </button>
      </motion.div>
    </motion.div>
  )
})
