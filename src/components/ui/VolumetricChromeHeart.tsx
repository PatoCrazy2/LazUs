import { memo, useEffect, useRef, useSyncExternalStore } from 'react'
import lazusChromeButtonSrc from '../../assets/lazus-chrome-button.webp'
import { getSilkThemeById, silkThemeStore, type RgbTuple } from '../../lib/silkThemeStore'

export interface VolumetricChromeHeartProps {
  /** Visual size in CSS pixels (default 40). */
  size?: number
  /** Extra classes on the canvas element. */
  className?: string
}

interface TextureBuffer {
  data: Uint8ClampedArray
  w: number
  h: number
}

let cachedButtonTex: TextureBuffer | null = null
let texLoading = false
const texWaiters = new Set<(buf: TextureBuffer) => void>()
const heartRenderCache = new Map<string, HTMLCanvasElement>()

function ensureChromeButtonTexture(onReady: (buf: TextureBuffer) => void): () => void {
  if (cachedButtonTex) {
    onReady(cachedButtonTex)
    return () => {}
  }

  texWaiters.add(onReady)

  if (!texLoading && typeof Image !== 'undefined' && typeof document !== 'undefined') {
    texLoading = true
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      texLoading = false
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        const off = document.createElement('canvas')
        off.width = img.naturalWidth
        off.height = img.naturalHeight
        const offCtx = off.getContext('2d')
        if (offCtx) {
          offCtx.drawImage(img, 0, 0)
          cachedButtonTex = {
            data: offCtx.getImageData(0, 0, off.width, off.height).data,
            w: off.width,
            h: off.height,
          }
          for (const waiter of texWaiters) {
            waiter(cachedButtonTex)
          }
          texWaiters.clear()
        }
      }
    }
    img.onerror = () => {
      texLoading = false
    }
    img.src = lazusChromeButtonSrc
  }

  return () => {
    texWaiters.delete(onReady)
  }
}

function dot2(x: number, y: number): number {
  return x * x + y * y
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

/**
 * Signed distance to a plump, softly rounded heart centered near the origin.
 * Returns negative inside the heart, positive outside.
 */
function sdPlumpHeart(nx: number, ny: number): number {
  // Convert screen-space (y down) to heart-space (y up, bottom tip at y=0, top lobes ~1.05)
  const ax = Math.abs(nx * 1.18)
  const y = -ny * 1.18 + 0.56

  let d: number
  if (y + ax > 1.0) {
    d = Math.sqrt(dot2(ax - 0.25, y - 0.75)) - Math.SQRT2 / 4.0
  } else {
    const t = 0.5 * Math.max(ax + y, 0.0)
    const d1 = dot2(ax, y - 1.0)
    const d2 = dot2(ax - t, y - t)
    d = Math.sqrt(Math.min(d1, d2)) * Math.sign(ax - y)
  }
  // Softly round the silhouette so the tip feels like molten liquid chrome
  return d - 0.035
}

/**
 * Inflated 3D pillow heightfield inside the heart silhouette.
 */
function evalHeartHeight(nx: number, ny: number): number {
  const d = sdPlumpHeart(nx, ny)
  if (d >= 0) return 0
  // Normalize interior depth (max interior depth is ~0.41)
  const u = clamp01(-d / 0.41)
  // Plump dome profile: steep glossy bevel near edges, full rounded belly across lobes
  const dome = Math.pow(1 - Math.pow(1 - u, 2.25), 0.56)
  return dome * 0.48
}

function sampleBilinear(
  tex: TextureBuffer,
  uNorm: number,
  vNorm: number
): [number, number, number] {
  const u = clamp01(uNorm) * (tex.w - 1)
  const v = clamp01(vNorm) * (tex.h - 1)
  const x0 = Math.floor(u)
  const y0 = Math.floor(v)
  const x1 = Math.min(tex.w - 1, x0 + 1)
  const y1 = Math.min(tex.h - 1, y0 + 1)
  const fx = u - x0
  const fy = v - y0

  const i00 = (y0 * tex.w + x0) * 4
  const i10 = (y0 * tex.w + x1) * 4
  const i01 = (y1 * tex.w + x0) * 4
  const i11 = (y1 * tex.w + x1) * 4
  const d = tex.data

  const w00 = (1 - fx) * (1 - fy)
  const w10 = fx * (1 - fy)
  const w01 = (1 - fx) * fy
  const w11 = fx * fy

  return [
    (d[i00] * w00 + d[i10] * w10 + d[i01] * w01 + d[i11] * w11) / 255,
    (d[i00 + 1] * w00 + d[i10 + 1] * w10 + d[i01 + 1] * w01 + d[i11 + 1] * w11) / 255,
    (d[i00 + 2] * w00 + d[i10 + 2] * w10 + d[i01 + 2] * w01 + d[i11 + 2] * w11) / 255,
  ]
}

function shadeHeartPixel(
  tex: TextureBuffer | null,
  nx: number,
  ny: number,
  nz: number,
  pxNorm: number,
  pyNorm: number,
  bounceTint: RgbTuple
): [number, number, number] {
  let r: number
  let g: number
  let b: number

  if (tex) {
    // Warp the login chrome button texture by the 3D surface normal for real curved metallic reflection
    const u = 0.5 + pxNorm * 0.22 + nx * 0.34
    const v = 0.5 + pyNorm * 0.24 + ny * 0.34
    const sampled = sampleBilinear(tex, u, v)
    r = sampled[0]
    g = sampled[1]
    b = sampled[2]
  } else {
    // Metallic obsidian-silver fallback before webp finishes decoding
    const base = 0.14 + 0.32 * Math.max(0, nz)
    r = base * 0.95
    g = base * 0.97
    b = base * 1.06
  }

  // 3D studio key light (upper-left) for crisp puffy volume across both lobes
  const lx = -0.46
  const ly = -0.56
  const lz = 0.69
  const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz)

  // Blinn-Phong specular highlight (sharp glossy chrome glint)
  const hx = lx
  const hy = ly
  const hz = lz + 1.0
  const hLen = Math.hypot(hx, hy, hz) || 1
  const ndoth = Math.max(0, (nx * hx + ny * hy + nz * hz) / hLen)
  const specBroad = Math.pow(ndoth, 14) * 0.28
  const specSharp = Math.pow(ndoth, 58) * 0.62

  // Rim / Fresnel edge reflection for glass-chrome separation
  const fresnel = Math.pow(1 - clamp01(nz), 2.7)
  const rimHighlight = fresnel * 0.34

  // Subtle depth shading (slightly richer near lower curvature, brighter on raised belly)
  const volumeShade = 0.78 + 0.34 * ndotl
  r = r * volumeShade + specBroad + specSharp + rimHighlight * 0.92
  g = g * volumeShade + specBroad + specSharp + rimHighlight * 0.95
  b = b * volumeShade + specBroad + specSharp + rimHighlight * 1.0

  // Theme-matched ambient bounce along the lower rim so chrome sits naturally on the active silk backdrop
  const bounce = smoothstep(0.25, 0.95, ny) * fresnel * 0.24
  r = r + (bounceTint[0] - r) * bounce
  g = g + (bounceTint[1] - g) * bounce
  b = b + (bounceTint[2] - b) * bounce

  return [
    Math.round(clamp01(r) * 255),
    Math.round(clamp01(g) * 255),
    Math.round(clamp01(b) * 255),
  ]
}

/**
 * 3D volumetric liquid-chrome heart shaded with the login button texture (`lazus-chrome-button.webp`)
 * and cached once per `(size, dpr)` on an offscreen 2D canvas for 60fps rendering across calendar grids.
 */
export const VolumetricChromeHeart = memo(function VolumetricChromeHeart({
  size = 40,
  className = '',
}: VolumetricChromeHeartProps) {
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

    const paint = (tex: TextureBuffer | null) => {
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

      const cacheKey = `${size}:${outDpr}:${themeId}:${tex ? 'chrome-btn' : 'fallback'}`
      const cached = heartRenderCache.get(cacheKey)
      if (cached) {
        ctx.clearRect(0, 0, pw, ph)
        ctx.drawImage(cached, 0, 0)
        return
      }

      const imgData = ctx.createImageData(pw, ph)
      const pixels = imgData.data
      const halfW = pw * 0.5
      const halfH = ph * 0.5
      const scale = Math.min(pw, ph) * 0.48
      const eps = 1.15 / scale
      const aaWidth = 1.35 / scale

      for (let py = 0; py < ph; py++) {
        const ny = (py + 0.5 - halfH) / scale
        for (let px = 0; px < pw; px++) {
          const nx = (px + 0.5 - halfW) / scale
          const d = sdPlumpHeart(nx, ny)
          const idx = (py * pw + px) * 4

          if (d >= aaWidth) {
            // Soft ambient drop shadow slightly below the heart
            const dShadow = sdPlumpHeart(nx, ny - 0.08)
            if (dShadow < 0.16) {
              const shadowAlpha = (1 - smoothstep(-0.02, 0.16, dShadow)) * 0.28
              pixels[idx] = 24
              pixels[idx + 1] = 16
              pixels[idx + 2] = 28
              pixels[idx + 3] = Math.round(shadowAlpha * 255)
            }
            continue
          }

          const alpha = 1 - smoothstep(-aaWidth, aaWidth, d)
          if (alpha <= 0.002) continue

          // Finite-difference 3D surface normal from inflated heart heightfield
          const hx1 = evalHeartHeight(nx + eps, ny)
          const hx0 = evalHeartHeight(nx - eps, ny)
          const hy1 = evalHeartHeight(nx, ny + eps)
          const hy0 = evalHeartHeight(nx, ny - eps)

          const gx = (hx1 - hx0) / (2 * eps)
          const gy = (hy1 - hy0) / (2 * eps)
          const normLen = Math.hypot(gx, gy, 1.0) || 1
          const normalX = -gx / normLen
          const normalY = -gy / normLen
          const normalZ = 1.0 / normLen

          const [r, g, b] = shadeHeartPixel(tex, normalX, normalY, normalZ, nx, ny, bounceTint)
          pixels[idx] = r
          pixels[idx + 1] = g
          pixels[idx + 2] = b
          pixels[idx + 3] = Math.round(alpha * 255)
        }
      }

      const off = document.createElement('canvas')
      off.width = pw
      off.height = ph
      const offCtx = off.getContext('2d')
      if (offCtx) {
        offCtx.putImageData(imgData, 0, 0)
        heartRenderCache.set(cacheKey, off)
        ctx.clearRect(0, 0, pw, ph)
        ctx.drawImage(off, 0, 0)
      } else {
        ctx.putImageData(imgData, 0, 0)
      }
    }

    paint(cachedButtonTex)
    const unsubscribe = ensureChromeButtonTexture((buf) => {
      paint(buf)
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [size, themeId])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="volumetric-chrome-heart"
      style={{ width: `${size}px`, height: `${size}px` }}
      className={className}
    />
  )
})
