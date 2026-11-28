export interface BalloonHeightFieldResult {
  /**
   * RGBA8 packed normal + crisp Retina alpha texture (`u_normalTex`):
   * - R: smooth 3D surface normal Nx mapped from [-1, 1] -> [0, 255]
   * - G: smooth 3D surface normal Ny mapped from [-1, 1] -> [0, 255]
   * - B: exact high-resolution Canvas 2D anti-aliased silhouette alpha [0, 255]
   * - A: soft Gaussian-diffused ambient contact shadow field [0, 255]
   */
  rgba: Uint8Array
  width: number
  height: number
  /** Characteristic stroke cap radius in texels used to scale 3D balloon inflation. */
  capRadiusPx: number
  /** Distance encoding half-span in texels retained for diagnostics/compatibility. */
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
  const radius = Math.max(1, Math.ceil(sigma * 2.5))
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
 * Computes a high-definition 3D liquid-balloon chrome normal map + Retina silhouette mask
 * from an 8-bit Canvas 2D alpha mask:
 * 1. Exact subpixel-seeded 2D Euclidean Signed Distance Transform in O(W*H).
 * 2. True semicircular Mylar/mercury tube height profile blended smoothly across the medial axis
 *    in Float32 precision (zero 8-bit quantization banding or rooftop bevel creases).
 * 3. Rotationally isotropic 3x3 Sobel normal extraction in Float32, packed into RGBA8:
 *    - R, G: smooth unit surface normal (Nx, Ny) in [0, 255] for hardware gl.LINEAR filtering
 *    - B: exact Canvas 2D Retina anti-aliased glyph alpha (razor-sharp edges)
 *    - A: diffused ambient contact shadow field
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
    // Neutral flat normal (0, 0, 1) encoded as (128, 128), zero alpha & zero shadow
    for (let i = 0; i < total; i++) {
      const idx = i * 4
      rgba[idx] = 128
      rgba[idx + 1] = 128
    }
    return { rgba, width, height, capRadiusPx: 14, sdfSpanPx: 16 }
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

  // Characteristic stroke half-width in texels (scales smoothly from 3x Retina strokes)
  const capRadiusPx = clamp(maxInsideDist * 1.04, 8, 52)
  const sdfSpanPx = Math.max(12, capRadiusPx * 1.1)

  // Sculpt semicircular balloon dome with steep grazing meniscus extending slightly past d = 0
  // so anti-aliased edge pixels still receive valid outward-tilting rim normals.
  const rawDome = new Float32Array(total)
  for (let i = 0; i < total; i++) {
    const d = sdf[i]
    if (d <= -1.6) {
      rawDome[i] = 0
      continue
    }
    const u = clamp((d + 1.35) / (capRadiusPx + 1.35), 0, 1)
    // True cylindrical/spherical balloon cross-section: sqrt(2u - u^2)
    rawDome[i] = Math.pow(Math.max(1 - (1 - u) * (1 - u), 0), 0.52)
  }

  // Smooth the interior medial-axis ridge into a lush round liquid-mercury pillow
  const blurTmp = new Float32Array(total)
  const smoothDome = new Float32Array(total)
  const smoothSigma = clamp(capRadiusPx * 0.24, 1.8, 8.5)
  separableBlur(rawDome, blurTmp, smoothDome, width, height, smoothSigma)

  // Soft ambient contact shadow field for floating depth over LiquidSilkBackground
  const shadowField = new Float32Array(total)
  const shadowSigma = clamp(capRadiusPx * 0.42, 3.5, 13.5)
  separableBlur(rawMask, blurTmp, shadowField, width, height, shadowSigma)

  // Combine crisp rim meniscus with pillow-smoothed interior crown
  let peakH = 0.001
  const heightPx = new Float32Array(total)
  for (let i = 0; i < total; i++) {
    const d = sdf[i]
    if (d <= -1.5) {
      heightPx[i] = 0
      continue
    }
    const u = clamp(d / capRadiusPx, 0, 1)
    const medialBlend = smoothstep(0.06, 0.48, u)
    const h = rawDome[i] * (1 - medialBlend) + smoothDome[i] * 1.06 * medialBlend
    heightPx[i] = h
    if (h > peakH) peakH = h
  }

  // Scale normalized height into physical 3D relief depth (high slope -> dramatic chrome reflections)
  const reliefDepthPx = (capRadiusPx * 1.62) / peakH
  for (let i = 0; i < total; i++) {
    heightPx[i] *= reliefDepthPx
  }

  // Extract rotationally isotropic 3x3 Sobel normals in Float32 & pack with Retina alpha + shadow
  for (let y = 0; y < height; y++) {
    const ym = y > 0 ? y - 1 : 0
    const yp = y + 1 < height ? y + 1 : height - 1
    const rowM = ym * width
    const row0 = y * width
    const rowP = yp * width

    for (let x = 0; x < width; x++) {
      const xm = x > 0 ? x - 1 : 0
      const xp = x + 1 < width ? x + 1 : width - 1

      const hTL = heightPx[rowM + xm]
      const hTC = heightPx[rowM + x]
      const hTR = heightPx[rowM + xp]
      const hML = heightPx[row0 + xm]
      const hMR = heightPx[row0 + xp]
      const hBL = heightPx[rowP + xm]
      const hBC = heightPx[rowP + x]
      const hBR = heightPx[rowP + xp]

      // Normalized Sobel derivative (dividing by 8 gives exact pixel-unit slope dh/dx, dh/dy)
      const dhdx = (hTR + 2 * hMR + hBR - (hTL + 2 * hML + hBL)) * 0.125
      const dhdy = (hBL + 2 * hBC + hBR - (hTL + 2 * hTC + hTR)) * 0.125

      const nxRaw = -dhdx
      const nyRaw = -dhdy
      const invLen = 1 / Math.hypot(nxRaw, nyRaw, 1)
      const nx = nxRaw * invLen
      const ny = nyRaw * invLen

      const i = row0 + x
      const idx = i * 4
      rgba[idx] = Math.round(clamp(nx * 0.5 + 0.5, 0, 1) * 255)
      rgba[idx + 1] = Math.round(clamp(ny * 0.5 + 0.5, 0, 1) * 255)
      rgba[idx + 2] = alphaBytes[i]
      rgba[idx + 3] = Math.round(clamp(shadowField[i], 0, 1) * 255)
    }
  }

  return {
    rgba,
    width,
    height,
    capRadiusPx,
    sdfSpanPx,
  }
}
