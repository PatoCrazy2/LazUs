import { motion, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import { memo, useEffect, useRef } from 'react'
import lazusChromeMatcapSrc from '../../../assets/lazus-chrome-matcap.png'
import { useViscousGyroscope } from '../hooks/useViscousGyroscope'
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
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const

const CHROME_WAVES_CSS_W = 44
const CHROME_WAVES_CSS_H = 38

let cachedMatcapPixels: { data: Uint8ClampedArray; w: number; h: number } | null = null

function sampleMatcapBilinear(
  matcap: { data: Uint8ClampedArray; w: number; h: number } | null,
  nx: number,
  ny: number,
  nz: number
): [number, number, number] {
  if (matcap) {
    const u = Math.min(0.995, Math.max(0.005, nx * 0.49 + 0.5)) * (matcap.w - 1)
    const v = Math.min(0.995, Math.max(0.005, ny * 0.49 + 0.5)) * (matcap.h - 1)
    const x0 = Math.floor(u)
    const y0 = Math.floor(v)
    const x1 = Math.min(matcap.w - 1, x0 + 1)
    const y1 = Math.min(matcap.h - 1, y0 + 1)
    const fx = u - x0
    const fy = v - y0

    const i00 = (y0 * matcap.w + x0) * 4
    const i10 = (y0 * matcap.w + x1) * 4
    const i01 = (y1 * matcap.w + x0) * 4
    const i11 = (y1 * matcap.w + x1) * 4

    const r =
      (matcap.data[i00] * (1 - fx) + matcap.data[i10] * fx) * (1 - fy) +
      (matcap.data[i01] * (1 - fx) + matcap.data[i11] * fx) * fy
    const g =
      (matcap.data[i00 + 1] * (1 - fx) + matcap.data[i10 + 1] * fx) * (1 - fy) +
      (matcap.data[i01 + 1] * (1 - fx) + matcap.data[i11 + 1] * fx) * fy
    const b =
      (matcap.data[i00 + 2] * (1 - fx) + matcap.data[i10 + 2] * fx) * (1 - fy) +
      (matcap.data[i01 + 2] * (1 - fx) + matcap.data[i11 + 2] * fx) * fy
    return [r, g, b]
  }

  // Analytical studio obsidian-steel-ice chrome matching lazus-chrome-matcap.png before decode
  const keyBox = Math.exp(-Math.pow((nx + 0.28) * 2.5, 2) - Math.pow((ny + 0.28) * 2.5, 2))
  const fillBox = Math.exp(-Math.pow((nx - 0.42) * 2.3, 2) - Math.pow((ny - 0.4) * 2.3, 2))
  const fres = Math.pow(1 - Math.min(1, Math.max(0, nz)), 2.8)
  const t1 = Math.min(1, Math.max(0, fillBox * 0.9 + fres * 0.7))
  const t2 = Math.min(1, Math.max(0, keyBox * 0.85 + fillBox * 0.45))
  const t3 = keyBox <= 0.42 ? 0 : keyBox >= 0.9 ? 1 : (keyBox - 0.42) / 0.48
  const k3 = t3 * t3 * (3 - 2 * t3)

  let r = 4 + (61 - 4) * t1
  let g = 8 + (107 - 8) * t1
  let b = 18 + (179 - 18) * t1
  r += (179 - r) * t2
  g += (219 - g) * t2
  b += (255 - b) * t2
  r += (253 - r) * k3
  g += (254 - g) * k3
  b += (255 - b) * k3
  return [r, g, b]
}

/**
 * Compact static 3-arc contactless NFC waves sculpted as true 3D inflated tubes
 * sampled from `lazus-chrome-matcap.png` (exact same obsidian-steel-ice chrome as `LiquidChromeText`).
 */
function ContactlessChromeWaves() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    let cancelled = false

    const paint = (matcap: { data: Uint8ClampedArray; w: number; h: number } | null) => {
      if (cancelled) return
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const dpr = Math.min(window.devicePixelRatio || 1, 3)
      const pw = Math.round(CHROME_WAVES_CSS_W * dpr)
      const ph = Math.round(CHROME_WAVES_CSS_H * dpr)
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }

      const imgData = ctx.createImageData(pw, ph)
      const out = imgData.data

      // 3 concentric inflated chrome tubes centered visually inside 44x38 CSS box
      const cx = 5.2
      const cy = CHROME_WAVES_CSS_H * 0.5
      const arcs = [
        { r: 10.5, halfAng: 0.62 },
        { r: 18.2, halfAng: 0.64 },
        { r: 26.0, halfAng: 0.66 },
      ]
      const tubeRadius = 2.35
      const aaWidth = 0.65 / dpr

      for (let py = 0; py < ph; py++) {
        const y = (py + 0.5) / dpr
        for (let px = 0; px < pw; px++) {
          const x = (px + 0.5) / dpr

          let bestDist = 1e9
          let bestVx = 0
          let bestVy = 0

          const dx = x - cx
          const dy = y - cy
          const ang = Math.atan2(dy, dx)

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

          const alpha = Math.min(1, Math.max(0, (tubeRadius + aaWidth - bestDist) / (aaWidth * 2)))
          const invR = 1 / tubeRadius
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
          const idx = (py * pw + px) * 4
          out[idx] = Math.round(r)
          out[idx + 1] = Math.round(g)
          out[idx + 2] = Math.round(b)
          out[idx + 3] = Math.round(alpha * 255)
        }
      }

      ctx.putImageData(imgData, 0, 0)
    }

    paint(cachedMatcapPixels)

    if (!cachedMatcapPixels) {
      const img = new Image()
      img.decoding = 'async'
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          const off = document.createElement('canvas')
          off.width = img.naturalWidth
          off.height = img.naturalHeight
          const offCtx = off.getContext('2d')
          if (offCtx) {
            offCtx.drawImage(img, 0, 0)
            cachedMatcapPixels = {
              data: offCtx.getImageData(0, 0, off.width, off.height).data,
              w: off.width,
              h: off.height,
            }
            paint(cachedMatcapPixels)
          }
        }
      }
      img.src = lazusChromeMatcapSrc
    }

    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="relative inline-flex items-center justify-center drop-shadow-[0_5px_10px_rgba(24,8,28,0.28)]">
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
 * Apple Tap-to-Pay inspired NFC reader scene in Jewel Mode (deep rose-plum gradient):
 * top full-width rounded crystal visor housing the viscous glitter crown & NFC indicator,
 * and clean white copy + close (`✕`) + postpone link floating over the lower gradient.
 */
export const NfcTapToPayRadar = memo(function NfcTapToPayRadar({
  onClose,
  title = 'Vincula tu pulsera',
  instruction = 'Acércala al borde superior hasta que se abra el enlace.',
  topPrompt = 'Acerca aquí tu pulsera',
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
      {/* 1. Top Full-Width Crystal Visor (~34%) snug near the top NFC frame */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: -14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.06, duration: 0.44, ease: EASE_SILK }
        }
        className="relative z-10 w-full px-2.5 sm:px-3 pt-1.5 sm:pt-2"
      >
        <div
          data-testid="nfc-crystal-visor"
          className="relative w-full min-h-[34dvh] rounded-[34px] flex flex-col items-center justify-center text-center px-6 py-7 gap-2.5"
        >
          <ViscousGlitterCrown
            tiltRef={tiltRef}
            shouldReduceMotion={shouldReduceMotion}
            radius={34}
          />

          <div className="relative z-10 flex flex-col items-center gap-2">
            <ContactlessChromeWaves />
            <p className="font-brand-tagline text-[17px] font-semibold tracking-[-0.015em] text-white drop-shadow-[0_2px_10px_rgba(145,25,90,0.38)]">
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
