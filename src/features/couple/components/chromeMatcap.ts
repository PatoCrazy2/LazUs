import lazusChromeMatcapSrc from '../../../assets/lazus-chrome-matcap.png'

export interface MatcapPixelBuffer {
  data: Uint8ClampedArray
  w: number
  h: number
}

let cachedMatcapPixels: MatcapPixelBuffer | null = null
let matcapLoading = false
const matcapWaiters = new Set<(buf: MatcapPixelBuffer) => void>()

export function getCachedMatcapPixels(): MatcapPixelBuffer | null {
  return cachedMatcapPixels
}

export function ensureMatcapPixels(onReady: (buf: MatcapPixelBuffer) => void): () => void {
  if (cachedMatcapPixels) {
    onReady(cachedMatcapPixels)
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
          cachedMatcapPixels = {
            data: offCtx.getImageData(0, 0, off.width, off.height).data,
            w: off.width,
            h: off.height,
          }
          for (const waiter of matcapWaiters) {
            waiter(cachedMatcapPixels)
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

export function sampleMatcapBilinear(
  matcap: MatcapPixelBuffer | null,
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
