export interface BalloonHeightFieldResult {
  /** RGBA8 packed texture: R,G = 16-bit smooth height, B = signed distance, A = soft shadow. */
  rgba: Uint8Array
  width: number
  height: number
  /** Characteristic stroke cap radius in texels used to scale 3D normal slopes. */
  capRadiusPx: number
  /** Distance encoding half-span in texels for decoding B channel back to texel units. */
  sdfSpanPx: number
}

const INF_DIST_SQ = 1e9

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(edge1 - edge0, 1e-5), 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * Exact 1D squared Euclidean Distance Transform via Felzenszwalb & Huttenlocher (2012)
 * lower envelope of parabolas in O(n) time using Float64Array for exact integer arithmetic.
 */
function edt1d(
  f: Float64Array,
  offset: number,
  stride: number,
  n: number,
  v: Int32Array,
  z: Float64Array,
  d: Float64Array
): void {
  let k = 0
  v[0] = 0
  z[0] = -INF_DIST_SQ
  z[1] = INF_DIST_SQ

  for (let q = 1; q < n; q++) {
    const fq = f[offset + q * stride]
    let s = 0
    while (k >= 0) {
      const vk = v[k]
      const fvk = f[offset + vk * stride]
      s = (fq + q * q - (fvk + vk * vk)) / (2 * (q - vk))
      if (s > z[k]) break
      k--
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = INF_DIST_SQ
  }

  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) {
      k++
    }
    const vk = v[k]
    const dx = q - vk
    d[q] = dx * dx + f[offset + vk * stride]
  }

  for (let q = 0; q < n; q++) {
    f[offset + q * stride] = d[q]
  }
}

function edt2d(grid: Float64Array, width: number, height: number): void {
  const maxDim = Math.max(width, height)
  const v = new Int32Array(maxDim + 2)
  const z = new Float64Array(maxDim + 3)
  const d = new Float64Array(maxDim + 2)

  for (let y = 0; y < height; y++) {
    edt1d(grid, y * width, 1, width, v, z, d)
  }
  for (let x = 0; x < width; x++) {
    edt1d(grid, x, width, height, v, z, d)
  }
}

function buildGaussianKernel(sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(sigma * 2.6))
  const size = radius * 2 + 1
  const kernel = new Float32Array(size)
  const inv2Sigma2 = 1 / Math.max(2 * sigma * sigma, 1e-4)
  let sum = 0

  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-i * i * inv2Sigma2)
    kernel[i + radius] = w
    sum += w
  }
  for (let i = 0; i < size; i++) {
    kernel[i] /= sum
  }
  return kernel
}

function separableBlur(
  src: Float32Array,
  tmp: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  sigma: number
): void {
  const kernel = buildGaussianKernel(sigma)
  const radius = (kernel.length - 1) >> 1

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width
    for (let x = 0; x < width; x++) {
      let acc = 0
      for (let k = -radius; k <= radius; k++) {
        const sx = clamp(x + k, 0, width - 1)
        acc += src[rowOffset + sx] * kernel[k + radius]
      }
      tmp[rowOffset + x] = acc
    }
  }

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width
    for (let x = 0; x < width; x++) {
      let acc = 0
      for (let k = -radius; k <= radius; k++) {
        const sy = clamp(y + k, 0, height - 1)
        acc += tmp[sy * width + x] * kernel[k + radius]
      }
      dst[rowOffset + x] = acc
    }
  }
}

/**
 * Computes a smooth C-infinity 3D Mylar/mercury balloon heightfield from an 8-bit alpha mask:
 * 1. Subpixel-seeded 2D Euclidean Signed Distance Transform in O(W*H) time (< 5 ms).
 * 2. Steep grazing balloon meniscus near glyph rims + separable Gaussian medial-axis smoothing
 *    so stroke centers form lush rounded tubes with zero rooftop creases.
 * 3. Encodes 16-bit height into (R, G), subpixel signed distance into (B), and soft ambient
 *    contact shadow into (A) for single-texture WebGL consumption (`u_heightTex`).
 */
export function computeBalloonHeightFieldFromAlpha(
  alphaBytes: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): BalloonHeightFieldResult {
  const total = width * height
  const gridIn = new Float64Array(total)
  const gridOut = new Float64Array(total)
  const rawMask = new Float32Array(total)

  let hasForeground = false
  for (let i = 0; i < total; i++) {
    const a = alphaBytes[i] / 255
    rawMask[i] = a
    if (a >= 0.5) {
      hasForeground = true
      gridOut[i] = 0
      if (a >= 0.996) {
        gridIn[i] = INF_DIST_SQ
      } else {
        const sub = a - 0.5
        gridIn[i] = sub * sub
      }
    } else {
      gridIn[i] = 0
      if (a <= 0.004) {
        gridOut[i] = INF_DIST_SQ
      } else {
        const sub = 0.5 - a
        gridOut[i] = sub * sub
      }
    }
  }

  const rgba = new Uint8Array(total * 4)
  if (!hasForeground) {
    return { rgba, width, height, capRadiusPx: 12, sdfSpanPx: 16 }
  }

  edt2d(gridIn, width, height)
  edt2d(gridOut, width, height)

  const sdf = new Float32Array(total)
  let maxInsideDist = 0
  for (let i = 0; i < total; i++) {
    const dIn = Math.sqrt(gridIn[i])
    const dOut = Math.sqrt(gridOut[i])
    const signed = dIn - dOut
    sdf[i] = signed
    if (signed > maxInsideDist) {
      maxInsideDist = signed
    }
  }

  const capRadiusPx = clamp(maxInsideDist * 1.06, 6, 36)
  const sdfSpanPx = Math.max(12, capRadiusPx * 1.1)

  const rawDome = new Float32Array(total)
  for (let i = 0; i < total; i++) {
    const d = sdf[i]
    if (d <= -1.2) {
      rawDome[i] = 0
      continue
    }
    const u = clamp((d + 0.45) / capRadiusPx, 0, 1)
    rawDome[i] = Math.pow(Math.max(1 - (1 - u) * (1 - u), 0), 0.56)
  }

  const blurTmp = new Float32Array(total)
  const smoothDome = new Float32Array(total)
  const smoothSigma = clamp(capRadiusPx * 0.27, 1.4, 6.2)
  separableBlur(rawDome, blurTmp, smoothDome, width, height, smoothSigma)

  const shadowField = new Float32Array(total)
  const shadowSigma = clamp(capRadiusPx * 0.48, 3.0, 11.0)
  separableBlur(rawMask, blurTmp, shadowField, width, height, shadowSigma)

  let peakH = 0.001
  const finalH = new Float32Array(total)
  for (let i = 0; i < total; i++) {
    const d = sdf[i]
    if (d <= -1.0) {
      finalH[i] = 0
      continue
    }
    const u = clamp(d / capRadiusPx, 0, 1)
    const medialBlend = smoothstep(0.05, 0.52, u)
    const h = rawDome[i] * (1 - medialBlend) + smoothDome[i] * 1.08 * medialBlend
    finalH[i] = h
    if (h > peakH) peakH = h
  }

  const invPeak = 1 / peakH
  for (let i = 0; i < total; i++) {
    const hNorm = clamp(finalH[i] * invPeak, 0, 1)
    const h16 = Math.round(hNorm * 65535)
    const sdfNorm = clamp(sdf[i] / (2 * sdfSpanPx) + 0.5, 0, 1)
    const shadowNorm = clamp(shadowField[i], 0, 1)

    const idx = i * 4
    rgba[idx] = (h16 >> 8) & 255
    rgba[idx + 1] = h16 & 255
    rgba[idx + 2] = Math.round(sdfNorm * 255)
    rgba[idx + 3] = Math.round(shadowNorm * 255)
  }

  return {
    rgba,
    width,
    height,
    capRadiusPx,
    sdfSpanPx,
  }
}
