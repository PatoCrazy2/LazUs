import { memo, useEffect, useRef, useSyncExternalStore } from 'react'
import lazusChromeMatcapSrc from '../../assets/lazus-chrome-matcap.png'
import { getSilkThemeById, silkThemeStore, type RgbTuple } from '../../lib/silkThemeStore'

export interface LiquidChromeHeartBubbleProps {
  /** Visual diameter in CSS pixels (default 92). */
  size?: number
  /** Extra classes on the outer container. */
  className?: string
}

interface MatcapBuffer {
  data: Uint8ClampedArray
  w: number
  h: number
}

let cachedMatcap: MatcapBuffer | null = null
let matcapLoading = false
const matcapWaiters = new Set<(buf: MatcapBuffer) => void>()
const bubbleRenderCache = new Map<string, HTMLCanvasElement>()

function ensureHeartMatcap(onReady: (buf: MatcapBuffer) => void): () => void {
  if (cachedMatcap) {
    onReady(cachedMatcap)
    return () => {}
  }

  matcapWaiters.add(onReady)

  if (!matcapLoading && typeof Image !== 'undefined' && typeof document !== 'undefined') {
    matcapLoading = true
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      matcapLoading = false
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        const off = document.createElement('canvas')
        off.width = img.naturalWidth
        off.height = img.naturalHeight
        const offCtx = off.getContext('2d')
        if (offCtx) {
          offCtx.drawImage(img, 0, 0)
          cachedMatcap = {
            data: offCtx.getImageData(0, 0, off.width, off.height).data,
            w: off.width,
            h: off.height,
          }
          for (const waiter of matcapWaiters) {
            waiter(cachedMatcap)
          }
          matcapWaiters.clear()
        }
      }
    }
    img.onerror = () => {
      matcapLoading = false
    }
    img.src = lazusChromeMatcapSrc
  }

  return () => {
    matcapWaiters.delete(onReady)
  }
}

// Organic rounded LazUs heart loop matching public/badge-96x96.png
const HEART_POINTS: ReadonlyArray<readonly [number, number]> = [
  [0.03, -0.13],
  [0.24, -0.26],
  [0.42, -0.14],
  [0.39, 0.06],
  [0.17, 0.16],
  [0.03, 0.3],
  [-0.1, 0.35],
  [-0.27, 0.22],
  [-0.41, 0.04],
  [-0.4, -0.17],
  [-0.21, -0.29],
  [-0.05, -0.22],
]

function sdSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const pax = px - ax
  const pay = py - ay
  const bax = bx - ax
  const bay = by - ay
  const denom = Math.max(bax * bax + bay * bay, 0.0001)
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay) / denom))
  return Math.hypot(pax - bax * h, pay - bay * h)
}

function sdOrganicHeart(px: number, py: number): number {
  const n = HEART_POINTS.length
  let minD = 1e9
  const dists = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = HEART_POINTS[i]
    const b = HEART_POINTS[(i + 1) % n]
    const d = sdSegment(px, py, a[0], a[1], b[0], b[1])
    dists[i] = d
    if (d < minD) minD = d
  }
  const k = 0.034
  let sum = 0
  for (let i = 0; i < n; i++) {
    sum += Math.exp(-(dists[i] - minD) / k)
  }
  return Math.max(0, minD - k * Math.log(Math.max(sum, 0.0001)) + k * 0.693147)
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function evalBubbleField(qx: number, qy: number, baseR: number): number {
  return Math.hypot(qx, qy) - baseR
}

function evalBubbleHeight(qx: number, qy: number, baseR: number): number {
  const d = evalBubbleField(qx, qy, baseR)
  if (d >= 2.5) return 0

  const s = Math.min(1, Math.max(0, 1 + d / baseR))
  let h = Math.pow(Math.max(1 - s * s, 0.0015), 0.52) * baseR * 0.88

  const nqx = qx / baseR
  const nqy = qy / baseR
  const dc = sdOrganicHeart(nqx, nqy)
  const mask = smoothstep(0.96, 0.72, s)

  const sigmaRidge = 0.078
  const sigmaMoat = 0.152
  const ampRidge = 0.41 * baseR
  const ampMoat = 0.215 * baseR

  const ridge = ampRidge * Math.exp(-(dc * dc) / (2 * sigmaRidge * sigmaRidge))
  const moat = ampMoat * Math.exp(-(dc * dc) / (2 * sigmaMoat * sigmaMoat))
  h += (ridge - moat) * mask
  return h
}

function sampleMatcap(
  matcap: MatcapBuffer | null,
  nx: number,
  ny: number,
  nz: number,
  bounceTint: RgbTuple
): [number, number, number] {
  let r: number
  let g: number
  let b: number

  if (matcap) {
    const u = Math.min(0.995, Math.max(0.005, nx * 0.492 + 0.5)) * (matcap.w - 1)
    const v = Math.min(0.995, Math.max(0.005, ny * 0.492 + 0.5)) * (matcap.h - 1)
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
    const d = matcap.data

    const w00 = (1 - fx) * (1 - fy)
    const w10 = fx * (1 - fy)
    const w01 = (1 - fx) * fy
    const w11 = fx * fy

    r = (d[i00] * w00 + d[i10] * w10 + d[i01] * w01 + d[i11] * w11) / 255
    g = (d[i00 + 1] * w00 + d[i10 + 1] * w10 + d[i01 + 1] * w01 + d[i11 + 1] * w11) / 255
    b = (d[i00 + 2] * w00 + d[i10 + 2] * w10 + d[i01 + 2] * w01 + d[i11 + 2] * w11) / 255
  } else {
    const keyBox = Math.exp(-Math.pow((nx + 0.28) * 2.5, 2) - Math.pow((ny + 0.28) * 2.5, 2))
    const fillBox = Math.exp(-Math.pow((nx - 0.42) * 2.3, 2) - Math.pow((ny - 0.4) * 2.3, 2))
    const fres = Math.pow(1 - Math.min(1, Math.max(0, nz)), 2.8)
    const t1 = Math.min(1, fillBox * 0.9 + fres * 0.7)
    const t2 = Math.min(1, keyBox * 0.85 + fillBox * 0.45)
    const t3 = smoothstep(0.45, 0.92, keyBox)

    r = 0.018 + (0.24 - 0.018) * t1
    g = 0.035 + (0.41 - 0.035) * t1
    b = 0.078 + (0.68 - 0.078) * t1

    r += (0.68 - r) * t2
    g += (0.84 - g) * t2
    b += (0.99 - b) * t2

    r += (0.99 - r) * t3
    g += (0.995 - g) * t3
    b += (1 - b) * t3
  }

  // Theme-matched bottom-meniscus bounce so the chrome bubble sits naturally on liquid crystal
  const fresnel = Math.pow(1 - Math.min(1, Math.max(0, nz)), 3.6)
  const bounce = smoothstep(0.35, 0.96, ny) * fresnel * 0.16
  r = r + (bounceTint[0] - r) * bounce
  g = g + (bounceTint[1] - g) * bounce
  b = b + (bounceTint[2] - b) * bounce

  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)]
}

/**
 * 3D sculpted liquid-chrome bubble with the organic rounded LazUs heart embossed in relief
 * (sampled from `lazus-chrome-matcap.png` on a high-DPR 2D canvas so no extra WebGL context is needed).
 */
export const LiquidChromeHeartBubble = memo(function LiquidChromeHeartBubble({
  size = 92,
  className = '',
}: LiquidChromeHeartBubbleProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const themeId = useSyncExternalStore(
    silkThemeStore.subscribe,
    silkThemeStore.getThemeId,
    () => 'rose' as const
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    let cancelled = false
    const bounceTint = getSilkThemeById(themeId).c2

    const paint = (matcap: MatcapBuffer | null) => {
      if (cancelled) return
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const outDpr = Math.max(2, Math.min(3, Math.ceil(window.devicePixelRatio || 1)))
      const pw = Math.round(size * outDpr)
      const ph = Math.round(size * outDpr)
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }

      const cacheKey = `${size}:${outDpr}:${themeId}:${matcap ? 'matcap' : 'fallback'}`
      const cachedCanvas = bubbleRenderCache.get(cacheKey)
      if (cachedCanvas) {
        ctx.clearRect(0, 0, pw, ph)
        ctx.drawImage(cachedCanvas, 0, 0)
        return
      }

      const imgData = ctx.createImageData(pw, ph)
      const out = imgData.data
      const cx = size * 0.5
      const cy = size * 0.5
      const baseR = size * 0.435
      const aa = 1.0 / outDpr
      const eps = 0.72

      for (let py = 0; py < ph; py++) {
        const y = (py + 0.5) / outDpr
        const qy = y - cy
        for (let px = 0; px < pw; px++) {
          const x = (px + 0.5) / outDpr
          const qx = x - cx

          const d = evalBubbleField(qx, qy, baseR)
          if (d >= aa) continue

          const alpha = smoothstep(aa, -aa, d)
          const hx1 = evalBubbleHeight(qx + eps, qy, baseR)
          const hx0 = evalBubbleHeight(qx - eps, qy, baseR)
          const hy1 = evalBubbleHeight(qx, qy + eps, baseR)
          const hy0 = evalBubbleHeight(qx, qy - eps, baseR)
          const dhdx = (hx1 - hx0) / (2 * eps)
          const dhdy = (hy1 - hy0) / (2 * eps)

          const invLen = 1 / Math.hypot(-dhdx, -dhdy, 1)
          const nx = -dhdx * invLen
          const ny = -dhdy * invLen
          const nz = invLen

          const [r, g, b] = sampleMatcap(matcap, nx, ny, nz, bounceTint)
          const idx = (py * pw + px) * 4
          out[idx] = r
          out[idx + 1] = g
          out[idx + 2] = b
          out[idx + 3] = Math.round(alpha * 255)
        }
      }

      ctx.putImageData(imgData, 0, 0)

      const offscreen = document.createElement('canvas')
      offscreen.width = pw
      offscreen.height = ph
      offscreen.getContext('2d')?.drawImage(canvas, 0, 0)
      bubbleRenderCache.set(cacheKey, offscreen)
    }

    paint(cachedMatcap)
    const unsubscribe = ensureHeartMatcap((buf) => paint(buf))

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [size, themeId])

  return (
    <div
      data-testid="liquid-chrome-heart-bubble"
      aria-hidden="true"
      style={{ width: `${size}px`, height: `${size}px` }}
      className={`relative mx-auto inline-flex items-center justify-center drop-shadow-[0_14px_26px_rgba(32,12,34,0.28)] select-none pointer-events-none ${className}`}
    >
      <canvas
        ref={canvasRef}
        style={{ width: `${size}px`, height: `${size}px` }}
        className="block"
      />
    </div>
  )
})
