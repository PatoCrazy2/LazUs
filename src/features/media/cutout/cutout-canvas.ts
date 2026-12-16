import type {
  CompactImageBlob,
  CutoutEdgeTouch,
  CutoutMaskEvaluation,
  CutoutMaskProcessingOptions,
  CutoutMaskProcessingResult,
  UniformBackgroundCutoutOptions,
  UniformBackgroundCutoutResult,
} from './subject-cutout.types'

const EMPTY_EDGE_TOUCH: CutoutEdgeTouch = {
  top: false,
  right: false,
  bottom: false,
  left: false,
}

/**
 * Resolución máxima de inferencia ONNX client-side:
 * ~600px mantiene bajo el pico de RAM en iOS Safari (Jetsam) y acelera la segmentación.
 */
export const MAX_CUTOUT_INFERENCE_DIM = 600
/**
 * Resolución máxima de renderizado y exportación para `fullBlob` y siluetas HD compuestas.
 */
export const MAX_RENDER_DIMENSION = 1080
/** Alias retrocompatible para la dimensión máxima de inferencia ONNX. */
export const MAX_CUTOUT_DIMENSION = MAX_CUTOUT_INFERENCE_DIM

export const MIN_MASK_COVERAGE = 0.05
export const MAX_MASK_COVERAGE = 0.82
export const MIN_COMPONENT_AREA_RATIO = 0.03
export const EDGE_TOUCH_RATIO = 0.05
export const MAX_FOUR_EDGE_AVG_CONTACT_RATIO = 0.4
export const MAX_MASK_UNCERTAIN_RATIO = 0.56
export const MAX_PERIMETER_COMPLEXITY = 4.8

export const UNIFORM_BG_COLOR_TOLERANCE = 34
export const UNIFORM_BG_CORNER_MAX_STDDEV = 14
export const UNIFORM_BG_CORNER_PAIR_MAX_DIST = 26
export const UNIFORM_BG_FEATHER_RADIUS = 1.5

const CORNER_OCCUPIED_RATIO = 0.25
const SOLID_CORE_EXEMPTION_MIN_COVERAGE = 0.06
const SOLID_CORE_MAX_UNCERTAIN_RATIO = 0.72

const ALPHA_FOREGROUND_THRESHOLD = 128
const ALPHA_NOISE_CUTOFF = 42
const ALPHA_OPAQUE_RAMP_END = 220
const ALPHA_UNCERTAIN_MIN = 35
const ALPHA_UNCERTAIN_MAX = 215
const ALPHA_ERODED_CUTOFF = 24
const ALPHA_HD_RESAMPLE_CUTOFF = 16
const TRIM_PADDING_RATIO = 0.03
const MAX_HD_ASPECT_DIFF = 0.05

export interface DownscaleImageOptions {
  quality?: number
  preferWebP?: boolean
}

export interface DecodedImageResource {
  source: CanvasImageSource
  width: number
  height: number
  release: () => void
}

export interface PreparedInferenceRgba {
  rgbaBlob: Blob
  data: Uint8ClampedArray
  width: number
  height: number
  /** Recurso fuente decodificado (hasta 1080px) reutilizable sin segunda decodificación en composición HD */
  highResResource: DecodedImageResource | null
  release: () => void
}

type Any2dCanvas = HTMLCanvasElement | OffscreenCanvas
type Any2dContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

function hasCanvasSupport(): boolean {
  return typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined'
}

function create2dCanvas(width: number, height: number): Any2dCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      return new OffscreenCanvas(width, height)
    } catch {
      // Fallback a HTMLCanvasElement si el entorno restringe OffscreenCanvas
    }
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  }
  return null
}

function get2dContext(
  canvas: Any2dCanvas,
  options?: { willReadFrequently?: boolean }
): Any2dContext | null {
  return canvas.getContext('2d', options) as Any2dContext | null
}

function releaseCanvas(canvas: Any2dCanvas): void {
  canvas.width = 0
  canvas.height = 0
}

function isBlobOfMimeType(blob: Blob | null | undefined, expectedMime: string): boolean {
  if (!blob || blob.size <= 0) return false
  const normalized = (blob.type || '').toLowerCase().split(';')[0]?.trim()
  return normalized === expectedMime
}

let cachedCanvasWebPSupport: boolean | null = null

/**
 * Detecta una sola vez por sesión si el navegador realmente codifica `image/webp` en Canvas
 * usando un lienzo 1×1 (< 1 ms). Evita que iOS Safari codifique PNGs desechables de 1080px
 * o 780×1300 en cada foto/bloque antes de caer a `image/jpeg`.
 */
export async function supportsCanvasWebPEncoding(): Promise<boolean> {
  if (cachedCanvasWebPSupport !== null) {
    return cachedCanvasWebPSupport
  }
  if (!hasCanvasSupport()) {
    cachedCanvasWebPSupport = false
    return false
  }
  const probe = create2dCanvas(1, 1)
  if (!probe) {
    cachedCanvasWebPSupport = false
    return false
  }
  try {
    const blob = await canvasToBlob(probe, 'image/webp', 0.8)
    cachedCanvasWebPSupport = isBlobOfMimeType(blob, 'image/webp')
  } catch {
    cachedCanvasWebPSupport = false
  } finally {
    releaseCanvas(probe)
  }
  return cachedCanvasWebPSupport
}

/** Reinicia la caché de soporte WebP en Canvas (útil para tests unitarios). */
export function resetCanvasWebPEncodingCache(): void {
  cachedCanvasWebPSupport = null
}

function canvasToBlob(
  canvas: Any2dCanvas,
  mimeType: string,
  quality?: number
): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) {
    return canvas.convertToBlob({ type: mimeType, quality }).catch(() => null)
  }
  const htmlCanvas = canvas as HTMLCanvasElement
  return new Promise((resolve) => {
    try {
      htmlCanvas.toBlob((blob) => resolve(blob), mimeType, quality)
    } catch {
      resolve(null)
    }
  })
}

async function decodeBlobToResource(blob: Blob): Promise<DecodedImageResource | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob)
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => {
          try {
            bitmap.close()
          } catch {
            // Ignorar si ya estaba liberado
          }
        },
      }
    } catch {
      // Continuar con fallback HTMLImageElement
    }
  }

  if (typeof Image === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return null
  }

  const objectUrl = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('No se pudo decodificar la imagen'))
      el.src = objectUrl
    })

    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    return {
      source: img,
      width,
      height,
      release: () => {
        URL.revokeObjectURL(objectUrl)
      },
    }
  } catch {
    URL.revokeObjectURL(objectUrl)
    return null
  }
}

/**
 * Parsea dimensiones `{ width, height }` de un Blob crudo `image/x-rgba8;width=W;height=H`
 * usado por `@imgly/background-removal` para evitar codificación/decodificación PNG/JPEG intermedia.
 */
export function parseRawRgbaMimeDimensions(
  mimeType: string | undefined | null
): { width: number; height: number } | null {
  if (!mimeType) return null
  const [base, ...params] = mimeType.toLowerCase().split(';')
  if (base?.trim() !== 'image/x-rgba8') return null
  let width = 0
  let height = 0
  for (const part of params) {
    const [k, v] = part.split('=')
    const key = k?.trim()
    const num = Number.parseInt(v?.trim() ?? '', 10)
    if (key === 'width' && Number.isFinite(num) && num > 0) width = num
    if (key === 'height' && Number.isFinite(num) && num > 0) height = num
  }
  return width > 0 && height > 0 ? { width, height } : null
}

/**
 * Empaqueta un buffer RGBA8 en un Blob `image/x-rgba8;width=W;height=H` sin compresión codec.
 */
export function createRawRgbaBlob(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Blob {
  const copy = new Uint8Array(data.byteLength)
  copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  return new Blob([copy], { type: `image/x-rgba8;width=${width};height=${height}` })
}

/**
 * Decodifica una sola vez la imagen fuente en el Worker para producir:
 * 1) El buffer crudo `image/x-rgba8` acotado a `maxDimension` (600px) sin JPEG intermedio.
 * 2) El recurso HD decodificado (`highResResource`) reutilizable en la composición final 1080px.
 */
export async function prepareInferenceRgbaFromBlob(
  blob: Blob,
  maxDimension: number = MAX_CUTOUT_INFERENCE_DIM
): Promise<PreparedInferenceRgba | null> {
  if (!hasCanvasSupport()) return null

  const decoded = await decodeBlobToResource(blob)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return null
  }

  const longestSide = Math.max(decoded.width, decoded.height)
  const scale = longestSide > maxDimension ? maxDimension / longestSide : 1
  const targetWidth = Math.max(1, Math.round(decoded.width * scale))
  const targetHeight = Math.max(1, Math.round(decoded.height * scale))

  const canvas = create2dCanvas(targetWidth, targetHeight)
  const ctx = canvas ? get2dContext(canvas, { willReadFrequently: true }) : null
  if (!canvas || !ctx) {
    if (canvas) releaseCanvas(canvas)
    decoded.release()
    return null
  }

  let data: Uint8ClampedArray
  try {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(decoded.source, 0, 0, targetWidth, targetHeight)
    const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight)
    data = imageData.data
  } catch {
    decoded.release()
    return null
  } finally {
    releaseCanvas(canvas)
  }

  const rgbaBlob = createRawRgbaBlob(data, targetWidth, targetHeight)
  const hasHigherRes = decoded.width > targetWidth || decoded.height > targetHeight
  if (!hasHigherRes) {
    decoded.release()
  }

  let released = false
  return {
    rgbaBlob,
    data,
    width: targetWidth,
    height: targetHeight,
    highResResource: hasHigherRes ? decoded : null,
    release: () => {
      if (released) return
      released = true
      if (hasHigherRes) {
        decoded.release()
      }
    },
  }
}

/**
 * Redimensiona una foto al lado máximo indicado (600px para inferencia ONNX o 1080px para render HD),
 * liberando los buffers inmediatamente.
 */
export async function downscaleImageBlob(
  blob: Blob,
  maxDimension: number = MAX_CUTOUT_INFERENCE_DIM,
  options?: DownscaleImageOptions
): Promise<CompactImageBlob> {
  if (!hasCanvasSupport()) {
    return { blob, width: maxDimension, height: maxDimension }
  }

  const decoded = await decodeBlobToResource(blob)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return { blob, width: maxDimension, height: maxDimension }
  }

  const preferWebP = options?.preferWebP ?? false
  const quality = options?.quality ?? (preferWebP ? 0.86 : 0.88)

  try {
    const longestSide = Math.max(decoded.width, decoded.height)
    const scale = longestSide > maxDimension ? maxDimension / longestSide : 1
    const targetWidth = Math.max(1, Math.round(decoded.width * scale))
    const targetHeight = Math.max(1, Math.round(decoded.height * scale))

    const canKeepOriginal = preferWebP
      ? blob.type === 'image/webp' || blob.type === 'image/jpeg'
      : blob.type === 'image/jpeg' || blob.type === 'image/png' || blob.type === 'image/webp'

    if (scale === 1 && canKeepOriginal) {
      return { blob, width: targetWidth, height: targetHeight }
    }

    const canvas = create2dCanvas(targetWidth, targetHeight)
    const ctx = canvas ? get2dContext(canvas) : null
    if (!canvas || !ctx) {
      if (canvas) releaseCanvas(canvas)
      return { blob, width: targetWidth, height: targetHeight }
    }

    try {
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(decoded.source, 0, 0, targetWidth, targetHeight)

      let resized: Blob | null = null
      if (preferWebP && (await supportsCanvasWebPEncoding())) {
        const webp = await canvasToBlob(canvas, 'image/webp', quality)
        // iOS Safari devuelve `image/png` al pedir `image/webp`; validar MIME estricto y tamaño > 0
        if (webp && isBlobOfMimeType(webp, 'image/webp')) {
          resized = webp
        }
      }
      if (!resized) {
        const jpeg = await canvasToBlob(canvas, 'image/jpeg', quality)
        if (jpeg && jpeg.size > 0) {
          resized = jpeg
        }
      }

      return {
        blob: resized ?? blob,
        width: targetWidth,
        height: targetHeight,
      }
    } finally {
      releaseCanvas(canvas)
    }
  } finally {
    decoded.release()
  }
}

/**
 * Descontamina el color RGB de píxeles semitransparentes en el borde de la silueta
 * (`alpha ∈ [42, 220]` o `0 < alpha < 255`) tirando su color hacia los píxeles sólidos
 * del interior del sujeto en una ventana 5×5, para eliminar halos claros o verdosos
 * sobre Seda Obsidiana (`#07080D`). También limpia RGB en píxeles con alfa 0 para evitar
 * sangrado de color al reescalar con filtrado bilineal.
 */
export function decontaminateEdgePixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  alphaMask?: Uint8Array,
  rawAlphaMask?: Uint8Array,
  minAlphaCutoff: number = 0
): void {
  const radius = 2

  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const idx = row + x
      const p = idx * 4
      const rawCurrentAlpha = alphaMask ? alphaMask[idx]! : (data[p + 3] ?? 0)
      const alpha = rawCurrentAlpha < minAlphaCutoff ? 0 : rawCurrentAlpha

      if (alpha === 0) {
        data[p] = 0
        data[p + 1] = 0
        data[p + 2] = 0
        data[p + 3] = 0
        continue
      }

      const rawAlpha = rawAlphaMask ? rawAlphaMask[idx]! : alpha
      const inSemiTransparentBand =
        (rawAlpha >= ALPHA_NOISE_CUTOFF && rawAlpha <= ALPHA_OPAQUE_RAMP_END) ||
        (alpha > 0 && alpha < 255)

      if (!inSemiTransparentBand) {
        data[p + 3] = alpha
        continue
      }

      let rSum = 0
      let gSum = 0
      let bSum = 0
      let wSum = 0

      const yMin = Math.max(0, y - radius)
      const yMax = Math.min(height - 1, y + radius)
      const xMin = Math.max(0, x - radius)
      const xMax = Math.min(width - 1, x + radius)

      for (let ny = yMin; ny <= yMax; ny++) {
        const nRow = ny * width
        for (let nx = xMin; nx <= xMax; nx++) {
          const nIdx = nRow + nx
          const nAlpha = alphaMask ? alphaMask[nIdx]! : (data[nIdx * 4 + 3] ?? 0)
          const nRaw = rawAlphaMask ? rawAlphaMask[nIdx]! : nAlpha
          // Solo leer de píxeles genuinamente opacos e inmutables en esta pasada
          if (nAlpha !== 255 || nRaw < ALPHA_OPAQUE_RAMP_END) continue

          const dx = nx - x
          const dy = ny - y
          const distSq = dx * dx + dy * dy
          if (distSq === 0) continue

          const weight = 1 / distSq
          const np = nIdx * 4
          rSum += data[np]! * weight
          gSum += data[np + 1]! * weight
          bSum += data[np + 2]! * weight
          wSum += weight
        }
      }

      if (wSum > 0) {
        const fgR = rSum / wSum
        const fgG = gSum / wSum
        const fgB = bSum / wSum
        const trust = Math.min(alpha, rawAlpha) / 255
        const pull = trust <= 0.72 ? 0.92 : Math.max(0.45, 0.92 - ((trust - 0.72) / 0.28) * 0.47)
        data[p] = Math.round(data[p]! * (1 - pull) + fgR * pull)
        data[p + 1] = Math.round(data[p + 1]! * (1 - pull) + fgG * pull)
        data[p + 2] = Math.round(data[p + 2]! * (1 - pull) + fgB * pull)
      } else {
        const damp = 0.72 + 0.28 * (alpha / 255)
        data[p] = Math.round(data[p]! * damp)
        data[p + 1] = Math.round(data[p + 1]! * damp)
        data[p + 2] = Math.round(data[p + 2]! * damp)
      }

      data[p + 3] = alpha
    }
  }
}

/**
 * Procesa in-place un buffer RGBA de recorte ejecutando:
 * 1. Limpieza de ruido alfa (`< 42 -> 0`, rampa `[42, 220] -> 0..255`).
 * 2. Etiquetado de componentes conexos (4-vecinos) descartando islas `< 3%` del componente principal.
 * 3. Erosión suave de 1px en el contorno externo (respetando bordes reales del lienzo).
 * 4. Descontaminación de color en píxeles semitransparentes del borde.
 * 5. Recálculo de bounding box, cobertura y `touchesEdges` (umbral 5% y rechazo si toca los 4 bordes o > 82%).
 */
export function processCutoutMaskPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: CutoutMaskProcessingOptions
): CutoutMaskProcessingResult {
  const minCoverage = options?.minCoverage ?? MIN_MASK_COVERAGE
  const maxCoverage = options?.maxCoverage ?? MAX_MASK_COVERAGE
  const minComponentAreaRatio = options?.minComponentAreaRatio ?? MIN_COMPONENT_AREA_RATIO
  const edgeTouchRatio = options?.edgeTouchRatio ?? EDGE_TOUCH_RATIO
  const maxFourEdgeAvgContactRatio =
    options?.maxFourEdgeAvgContactRatio ?? MAX_FOUR_EDGE_AVG_CONTACT_RATIO
  const maxUncertainRatio = options?.maxUncertainRatio ?? MAX_MASK_UNCERTAIN_RATIO
  const maxPerimeterComplexity = options?.maxPerimeterComplexity ?? MAX_PERIMETER_COMPLEXITY

  const totalPixels = width * height
  if (width <= 0 || height <= 0 || data.length < totalPixels * 4) {
    return {
      valid: false,
      coverage: 0,
      uncertainRatio: 0,
      perimeterComplexity: 0,
      qualityScore: 0,
      avgEdgeContactRatio: 0,
      occupiedCornersCount: 0,
      opaqueCount: 0,
      minX: 0,
      minY: 0,
      maxX: -1,
      maxY: -1,
      cropMinX: 0,
      cropMinY: 0,
      cropMaxX: -1,
      cropMaxY: -1,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
      removedIslandsCount: 0,
    }
  }

  // 1. Limpieza inicial de ruido alfa + rampa monotónica
  const rawAlphaBuf = new Uint8Array(totalPixels)
  const cleanAlphaBuf = new Uint8Array(totalPixels)

  for (let i = 0; i < totalPixels; i++) {
    const raw = data[i * 4 + 3] ?? 0
    rawAlphaBuf[i] = raw
    if (raw < ALPHA_NOISE_CUTOFF) {
      cleanAlphaBuf[i] = 0
    } else if (raw < ALPHA_OPAQUE_RAMP_END) {
      cleanAlphaBuf[i] = Math.round(
        ((raw - ALPHA_NOISE_CUTOFF) / (ALPHA_OPAQUE_RAMP_END - ALPHA_NOISE_CUTOFF)) * 255
      )
    } else {
      cleanAlphaBuf[i] = 255
    }
  }

  // 2. Componentes conexos (4-vecinos) para eliminar islas aisladas < 3% del componente principal
  const labels = new Int32Array(totalPixels)
  const stack = new Int32Array(totalPixels)
  const componentSizes: number[] = [0]
  let maxComponentSize = 0

  for (let i = 0; i < totalPixels; i++) {
    if (cleanAlphaBuf[i] === 0 || labels[i] !== 0) continue

    const label = componentSizes.length
    let top = 0
    stack[top++] = i
    labels[i] = label
    let size = 0

    while (top > 0) {
      const cur = stack[--top]!
      size += 1
      const x = cur % width
      const y = (cur - x) / width

      if (x > 0) {
        const nb = cur - 1
        if (cleanAlphaBuf[nb]! > 0 && labels[nb] === 0) {
          labels[nb] = label
          stack[top++] = nb
        }
      }
      if (x + 1 < width) {
        const nb = cur + 1
        if (cleanAlphaBuf[nb]! > 0 && labels[nb] === 0) {
          labels[nb] = label
          stack[top++] = nb
        }
      }
      if (y > 0) {
        const nb = cur - width
        if (cleanAlphaBuf[nb]! > 0 && labels[nb] === 0) {
          labels[nb] = label
          stack[top++] = nb
        }
      }
      if (y + 1 < height) {
        const nb = cur + width
        if (cleanAlphaBuf[nb]! > 0 && labels[nb] === 0) {
          labels[nb] = label
          stack[top++] = nb
        }
      }
    }

    componentSizes.push(size)
    if (size > maxComponentSize) {
      maxComponentSize = size
    }
  }

  const minKeepSize = maxComponentSize * minComponentAreaRatio
  const keepComponent = new Uint8Array(componentSizes.length)
  let removedIslandsCount = 0

  for (let l = 1; l < componentSizes.length; l++) {
    if ((componentSizes[l] ?? 0) >= minKeepSize) {
      keepComponent[l] = 1
    } else {
      removedIslandsCount += 1
    }
  }

  if (removedIslandsCount > 0) {
    for (let i = 0; i < totalPixels; i++) {
      const lbl = labels[i]!
      if (lbl !== 0 && keepComponent[lbl] === 0) {
        cleanAlphaBuf[i] = 0
      }
    }
  }

  // 3. Erosión suave de 1px en el contorno externo (sin erosionar los 4 bordes del lienzo)
  const erodedAlphaBuf = new Uint8Array(totalPixels)

  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const idx = row + x
      const a = cleanAlphaBuf[idx]!
      if (a === 0) {
        erodedAlphaBuf[idx] = 0
        continue
      }

      let minNeighbor = 255
      let sumNeighbor = 0
      let neighborCount = 0

      if (x > 0) {
        const nb = cleanAlphaBuf[idx - 1]!
        if (nb < minNeighbor) minNeighbor = nb
        sumNeighbor += nb
        neighborCount += 1
      }
      if (x + 1 < width) {
        const nb = cleanAlphaBuf[idx + 1]!
        if (nb < minNeighbor) minNeighbor = nb
        sumNeighbor += nb
        neighborCount += 1
      }
      if (y > 0) {
        const nb = cleanAlphaBuf[idx - width]!
        if (nb < minNeighbor) minNeighbor = nb
        sumNeighbor += nb
        neighborCount += 1
      }
      if (y + 1 < height) {
        const nb = cleanAlphaBuf[idx + width]!
        if (nb < minNeighbor) minNeighbor = nb
        sumNeighbor += nb
        neighborCount += 1
      }

      if (minNeighbor === 0 && neighborCount > 0) {
        const avgNeighbor = sumNeighbor / neighborCount
        const eroded = Math.round((a * avgNeighbor * 0.85) / 255)
        erodedAlphaBuf[idx] = eroded < ALPHA_ERODED_CUTOFF ? 0 : eroded
      } else if (a < 255 && minNeighbor < a) {
        erodedAlphaBuf[idx] = Math.round(a * 0.8 + minNeighbor * 0.2)
      } else {
        erodedAlphaBuf[idx] = a
      }
    }
  }

  // 4. Descontaminación de color en bordes semitransparentes y escritura de alfa depurado
  if (options?.skipEdgeDecontamination) {
    for (let i = 0; i < totalPixels; i++) {
      const alpha = erodedAlphaBuf[i]!
      const p = i * 4
      if (alpha === 0) {
        data[p] = 0
        data[p + 1] = 0
        data[p + 2] = 0
        data[p + 3] = 0
      } else {
        data[p + 3] = alpha
      }
    }
  } else {
    decontaminateEdgePixels(data, width, height, erodedAlphaBuf, rawAlphaBuf)
  }

  // 5. Recálculo de bounding box, cobertura, `touchesEdges`, esquinas y métricas geométricas de calidad
  let opaqueCount = 0
  let solidCoreCount = 0
  let boundaryPixels = 0
  let activeRawCount = 0
  let uncertainRawCount = 0
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  let cropMinX = width
  let cropMinY = height
  let cropMaxX = -1
  let cropMaxY = -1

  const edgeBand = Math.max(2, Math.round(Math.min(width, height) * 0.012))
  const cornerPatch = Math.max(4, Math.round(Math.min(width, height) * 0.08))
  let topEdgePixels = 0
  let bottomEdgePixels = 0
  let leftEdgePixels = 0
  let rightEdgePixels = 0
  let tlCornerOpaque = 0
  let trCornerOpaque = 0
  let blCornerOpaque = 0
  let brCornerOpaque = 0

  for (let y = 0; y < height; y++) {
    const row = y * width
    const onTop = y < edgeBand
    const onBottom = y >= height - edgeBand
    const inTopCornerY = y < cornerPatch
    const inBottomCornerY = y >= height - cornerPatch
    for (let x = 0; x < width; x++) {
      const idx = row + x
      const lbl = labels[idx]!
      const keptOrUnlabeled = lbl === 0 || keepComponent[lbl] === 1
      const rawA = rawAlphaBuf[idx]!
      if (keptOrUnlabeled && rawA >= ALPHA_UNCERTAIN_MIN) {
        activeRawCount += 1
        if (rawA <= ALPHA_UNCERTAIN_MAX) {
          uncertainRawCount += 1
        }
      }

      const alpha = erodedAlphaBuf[idx]!
      if (alpha > 0) {
        if (x < cropMinX) cropMinX = x
        if (x > cropMaxX) cropMaxX = x
        if (y < cropMinY) cropMinY = y
        if (y > cropMaxY) cropMaxY = y
      }
      if (alpha === 255 && keptOrUnlabeled && rawA >= ALPHA_OPAQUE_RAMP_END) {
        solidCoreCount += 1
      }
      if (alpha >= ALPHA_FOREGROUND_THRESHOLD) {
        opaqueCount += 1
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        if (onTop) topEdgePixels += 1
        if (onBottom) bottomEdgePixels += 1
        if (x < edgeBand) leftEdgePixels += 1
        if (x >= width - edgeBand) rightEdgePixels += 1

        if (inTopCornerY) {
          if (x < cornerPatch) tlCornerOpaque += 1
          if (x >= width - cornerPatch) trCornerOpaque += 1
        }
        if (inBottomCornerY) {
          if (x < cornerPatch) blCornerOpaque += 1
          if (x >= width - cornerPatch) brCornerOpaque += 1
        }

        // Contar píxel de frontera interior (al menos un 4-vecino dentro del lienzo es transparente)
        const isBoundary =
          (x > 0 && erodedAlphaBuf[idx - 1]! < ALPHA_FOREGROUND_THRESHOLD) ||
          (x + 1 < width && erodedAlphaBuf[idx + 1]! < ALPHA_FOREGROUND_THRESHOLD) ||
          (y > 0 && erodedAlphaBuf[idx - width]! < ALPHA_FOREGROUND_THRESHOLD) ||
          (y + 1 < height && erodedAlphaBuf[idx + width]! < ALPHA_FOREGROUND_THRESHOLD)
        if (isBoundary) {
          boundaryPixels += 1
        }
      }
    }
  }

  const coverage = totalPixels > 0 ? opaqueCount / totalPixels : 0
  const solidCoreCoverage = totalPixels > 0 ? solidCoreCount / totalPixels : 0
  const uncertainRatio = activeRawCount > 0 ? uncertainRawCount / activeRawCount : 0
  const perimeterComplexity =
    opaqueCount > 0 ? boundaryPixels / (4 * Math.sqrt(opaqueCount)) : 0

  const horizBandArea = Math.max(1, width * edgeBand)
  const vertBandArea = Math.max(1, height * edgeBand)
  const minHorizSpan = horizBandArea * edgeTouchRatio
  const minVertSpan = vertBandArea * edgeTouchRatio
  const touchesEdges: CutoutEdgeTouch = {
    top: topEdgePixels >= minHorizSpan,
    bottom: bottomEdgePixels >= minHorizSpan,
    left: leftEdgePixels >= minVertSpan,
    right: rightEdgePixels >= minVertSpan,
  }

  const avgEdgeContactRatio = Number(
    (
      (topEdgePixels / horizBandArea +
        bottomEdgePixels / horizBandArea +
        leftEdgePixels / vertBandArea +
        rightEdgePixels / vertBandArea) /
      4
    ).toFixed(4)
  )

  const cornerPatchArea = Math.max(1, cornerPatch * cornerPatch)
  const occupiedCornersCount =
    Number(tlCornerOpaque / cornerPatchArea >= CORNER_OCCUPIED_RATIO) +
    Number(trCornerOpaque / cornerPatchArea >= CORNER_OCCUPIED_RATIO) +
    Number(blCornerOpaque / cornerPatchArea >= CORNER_OCCUPIED_RATIO) +
    Number(brCornerOpaque / cornerPatchArea >= CORNER_OCCUPIED_RATIO)

  const touchesAllFourEdges =
    touchesEdges.top && touchesEdges.bottom && touchesEdges.left && touchesEdges.right
  // Permitir círculos/estrellas/retratos centrados que rozan los 4 bordes con esquinas despejadas
  // y contacto promedio acotado; rechazar solo si >=2 esquinas están ocupadas o el contacto supera 40%
  const rejectedByFourEdges =
    touchesAllFourEdges &&
    (occupiedCornersCount >= 2 || avgEdgeContactRatio > maxFourEdgeAvgContactRatio)

  // Exención controlada para objetos luminosos con halo suave (ej. estrella brillante sobre negro)
  // que conservan un núcleo opaco sólido claramente definido
  const hasSolidCoreExemption =
    options?.maxUncertainRatio === undefined &&
    uncertainRatio > maxUncertainRatio &&
    uncertainRatio <= SOLID_CORE_MAX_UNCERTAIN_RATIO &&
    solidCoreCoverage >= SOLID_CORE_EXEMPTION_MIN_COVERAGE
  const passesCertainty = uncertainRatio <= maxUncertainRatio || hasSolidCoreExemption

  const valid =
    opaqueCount > 0 &&
    maxX >= minX &&
    maxY >= minY &&
    coverage >= minCoverage &&
    coverage <= maxCoverage &&
    !rejectedByFourEdges &&
    passesCertainty &&
    perimeterComplexity <= maxPerimeterComplexity

  let qualityScore = 0
  if (valid) {
    const certaintyDenom = hasSolidCoreExemption
      ? SOLID_CORE_MAX_UNCERTAIN_RATIO
      : maxUncertainRatio
    const certaintyScore = Math.max(
      0,
      Math.min(1, 1 - uncertainRatio / Math.max(0.1, certaintyDenom))
    )
    const compactnessDenom = Math.max(0.5, maxPerimeterComplexity - 1.2)
    const compactnessScore = Math.max(
      0,
      Math.min(1, 1 - Math.max(0, perimeterComplexity - 1.2) / compactnessDenom)
    )
    const edgeCount =
      Number(touchesEdges.top) +
      Number(touchesEdges.right) +
      Number(touchesEdges.bottom) +
      Number(touchesEdges.left)
    const edgeScore =
      edgeCount === 0 ? 1 : edgeCount === 1 ? 0.78 : edgeCount === 2 ? 0.52 : 0.25

    let coverageScore = 1
    if (coverage < 0.12) {
      coverageScore = 0.45 + ((coverage - minCoverage) / Math.max(0.01, 0.12 - minCoverage)) * 0.55
    } else if (coverage > 0.65) {
      coverageScore =
        1 - ((coverage - 0.65) / Math.max(0.01, maxCoverage - 0.65)) * 0.55
    }
    coverageScore = Math.max(0.45, Math.min(1, coverageScore))

    const rawQuality =
      certaintyScore * 0.35 +
      compactnessScore * 0.25 +
      edgeScore * 0.25 +
      coverageScore * 0.15
    qualityScore = Number(Math.max(0, Math.min(1, rawQuality)).toFixed(4))
  }

  return {
    valid,
    coverage,
    uncertainRatio,
    perimeterComplexity,
    qualityScore,
    avgEdgeContactRatio,
    occupiedCornersCount,
    opaqueCount,
    minX,
    minY,
    maxX,
    maxY,
    cropMinX,
    cropMinY,
    cropMaxX,
    cropMaxY,
    touchesEdges,
    removedIslandsCount,
  }
}

/**
 * Evalúa y limpia la máscara alfa de un recorte PNG:
 * - Descarta islas aisladas (< 3% del componente principal), erosiona suavemente 1px el borde
 *   y descontamina halos claros/verdosos sobre Seda Obsidiana.
 * - Si el sujeto ocupa < 5%, supera 82% o toca los 4 bordes simultáneamente, se marca inválido
 *   para degradar limpiamente a `backdrop`.
 * - Si se provee `highResSourceBlob` (hasta 1080px), compone la máscara alfa depurada y suavizada
 *   sobre la imagen HD para máxima nitidez sin subir la resolución de inferencia ONNX (600px).
 * - Decisión de sombra: el PNG se exporta sin sombra pre-horneada para evitar dobles sombras en
 *   `collage-renderer.ts` / baking WebP, mantener `touchesEdges` al ras sin padding y preservar
 *   hitboxes exactos (la sombra CSS en DOM se reserva solo para arrastre activo).
 */
export async function validateAndTrimCutoutPng(
  pngBlob: Blob,
  options?: {
    minCoverage?: number
    maxCoverage?: number
    maxDimension?: number
    highResSourceBlob?: Blob
    minComponentAreaRatio?: number
    edgeTouchRatio?: number
    maxUncertainRatio?: number
    maxPerimeterComplexity?: number
  }
): Promise<CutoutMaskEvaluation> {
  const minCoverage = options?.minCoverage ?? MIN_MASK_COVERAGE
  const maxCoverage = options?.maxCoverage ?? MAX_MASK_COVERAGE
  const maxDimension = options?.maxDimension ?? MAX_RENDER_DIMENSION

  if (!hasCanvasSupport()) {
    return {
      valid: true,
      coverage: 0.5,
      qualityScore: 0.5,
      blob: pngBlob,
      width: maxDimension,
      height: maxDimension,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  const decoded = await decodeBlobToResource(pngBlob)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return {
      valid: false,
      coverage: 0,
      qualityScore: 0,
      blob: null,
      width: 0,
      height: 0,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  const canvas = create2dCanvas(decoded.width, decoded.height)
  const ctx = canvas ? get2dContext(canvas, { willReadFrequently: true }) : null
  if (!canvas || !ctx) {
    decoded.release()
    if (canvas) releaseCanvas(canvas)
    return {
      valid: false,
      coverage: 0,
      qualityScore: 0,
      blob: null,
      width: 0,
      height: 0,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  try {
    ctx.drawImage(decoded.source, 0, 0)
    const imageData = ctx.getImageData(0, 0, decoded.width, decoded.height)
    const { data, width, height } = imageData

    const willAttemptHd = Boolean(
      options?.highResSourceBlob && maxDimension > Math.max(width, height)
    )
    const processed = processCutoutMaskPixels(data, width, height, {
      minCoverage,
      maxCoverage,
      minComponentAreaRatio: options?.minComponentAreaRatio,
      edgeTouchRatio: options?.edgeTouchRatio,
      maxUncertainRatio: options?.maxUncertainRatio,
      maxPerimeterComplexity: options?.maxPerimeterComplexity,
      skipEdgeDecontamination: willAttemptHd,
    })

    if (!processed.valid) {
      return {
        valid: false,
        coverage: processed.coverage,
        qualityScore: 0,
        blob: null,
        width: 0,
        height: 0,
        touchesEdges: processed.touchesEdges,
      }
    }

    ctx.putImageData(imageData, 0, 0)

    return await trimAndComposeCutoutCanvas(canvas, width, height, processed, {
      maxDimension,
      highResSourceBlob: options?.highResSourceBlob,
      fallbackBlob: pngBlob,
      needsFallbackDecontamination: willAttemptHd,
    })
  } finally {
    decoded.release()
    releaseCanvas(canvas)
  }
}

/**
 * Fast-path Zero-PNG para el Worker dedicado:
 * Consume directamente el `Blob` crudo `image/x-rgba8` (ej. 1024×1024 con `rescale: false`),
 * reescala el canal alfa en Canvas nativo (C++/GPU) a `targetWidth × targetHeight`,
 * aplica las mismas reglas de `processCutoutMaskPixels` omitiendo la descontaminación RGB
 * redundante en baja resolución y compone sobre `preDecodedHighRes` (0 re-decode de 1080px).
 */
export async function validateAndTrimCutoutRawRgba(
  rawMaskBlob: Blob,
  targetRgba: Uint8ClampedArray,
  targetWidth: number,
  targetHeight: number,
  options?: {
    minCoverage?: number
    maxCoverage?: number
    maxDimension?: number
    highResSourceBlob?: Blob
    preDecodedHighRes?: DecodedImageResource | null
    minComponentAreaRatio?: number
    edgeTouchRatio?: number
    maxUncertainRatio?: number
    maxPerimeterComplexity?: number
  }
): Promise<CutoutMaskEvaluation> {
  const minCoverage = options?.minCoverage ?? MIN_MASK_COVERAGE
  const maxCoverage = options?.maxCoverage ?? MAX_MASK_COVERAGE
  const maxDimension = options?.maxDimension ?? MAX_RENDER_DIMENSION

  const maskDims = parseRawRgbaMimeDimensions(rawMaskBlob.type)
  const totalTargetPixels = targetWidth * targetHeight
  if (
    !maskDims ||
    !hasCanvasSupport() ||
    targetWidth <= 0 ||
    targetHeight <= 0 ||
    targetRgba.length < totalTargetPixels * 4
  ) {
    return {
      valid: false,
      coverage: 0,
      qualityScore: 0,
      blob: null,
      width: 0,
      height: 0,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  const maskBytes = new Uint8ClampedArray(await rawMaskBlob.arrayBuffer())
  if (maskBytes.length < maskDims.width * maskDims.height * 4) {
    return {
      valid: false,
      coverage: 0,
      qualityScore: 0,
      blob: null,
      width: 0,
      height: 0,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  // Trabajar sobre copia limpia para preservar `targetRgba` intacto si se requiere fallback posterior
  const rgba = new Uint8ClampedArray(targetRgba.subarray(0, totalTargetPixels * 4))

  if (maskDims.width === targetWidth && maskDims.height === targetHeight) {
    for (let i = 0; i < totalTargetPixels; i++) {
      rgba[i * 4 + 3] = maskBytes[i * 4 + 3]!
    }
  } else {
    const srcCanvas = create2dCanvas(maskDims.width, maskDims.height)
    const dstCanvas = create2dCanvas(targetWidth, targetHeight)
    const srcCtx = srcCanvas ? get2dContext(srcCanvas) : null
    const dstCtx = dstCanvas ? get2dContext(dstCanvas, { willReadFrequently: true }) : null

    if (!srcCanvas || !dstCanvas || !srcCtx || !dstCtx) {
      if (srcCanvas) releaseCanvas(srcCanvas)
      if (dstCanvas) releaseCanvas(dstCanvas)
      return {
        valid: false,
        coverage: 0,
        qualityScore: 0,
        blob: null,
        width: 0,
        height: 0,
        touchesEdges: { ...EMPTY_EDGE_TOUCH },
      }
    }

    try {
      const srcImgData = srcCtx.createImageData(maskDims.width, maskDims.height)
      srcImgData.data.set(maskBytes.subarray(0, maskDims.width * maskDims.height * 4))
      srcCtx.putImageData(srcImgData, 0, 0)

      dstCtx.imageSmoothingEnabled = true
      dstCtx.imageSmoothingQuality = 'high'
      dstCtx.drawImage(srcCanvas, 0, 0, maskDims.width, maskDims.height, 0, 0, targetWidth, targetHeight)
      const scaledAlphaData = dstCtx.getImageData(0, 0, targetWidth, targetHeight).data

      for (let i = 0; i < totalTargetPixels; i++) {
        rgba[i * 4 + 3] = scaledAlphaData[i * 4 + 3]!
      }
    } finally {
      releaseCanvas(srcCanvas)
      releaseCanvas(dstCanvas)
    }
  }

  const willAttemptHd = Boolean(
    (options?.preDecodedHighRes || options?.highResSourceBlob) &&
      maxDimension > Math.max(targetWidth, targetHeight)
  )
  const processed = processCutoutMaskPixels(rgba, targetWidth, targetHeight, {
    minCoverage,
    maxCoverage,
    minComponentAreaRatio: options?.minComponentAreaRatio,
    edgeTouchRatio: options?.edgeTouchRatio,
    maxUncertainRatio: options?.maxUncertainRatio,
    maxPerimeterComplexity: options?.maxPerimeterComplexity,
    skipEdgeDecontamination: willAttemptHd,
  })

  if (!processed.valid) {
    return {
      valid: false,
      coverage: processed.coverage,
      qualityScore: 0,
      blob: null,
      width: 0,
      height: 0,
      touchesEdges: processed.touchesEdges,
    }
  }

  const workCanvas = create2dCanvas(targetWidth, targetHeight)
  const workCtx = workCanvas ? get2dContext(workCanvas) : null
  if (!workCanvas || !workCtx) {
    if (workCanvas) releaseCanvas(workCanvas)
    return {
      valid: false,
      coverage: processed.coverage,
      qualityScore: 0,
      blob: null,
      width: 0,
      height: 0,
      touchesEdges: processed.touchesEdges,
    }
  }

  try {
    const workImgData = workCtx.createImageData(targetWidth, targetHeight)
    workImgData.data.set(rgba)
    workCtx.putImageData(workImgData, 0, 0)

    return await trimAndComposeCutoutCanvas(workCanvas, targetWidth, targetHeight, processed, {
      maxDimension,
      highResSourceBlob: options?.highResSourceBlob,
      preDecodedHighRes: options?.preDecodedHighRes,
      needsFallbackDecontamination: willAttemptHd,
    })
  } finally {
    releaseCanvas(workCanvas)
  }
}

async function trimAndComposeCutoutCanvas(
  canvas: Any2dCanvas,
  width: number,
  height: number,
  processed: CutoutMaskProcessingResult,
  options: {
    maxDimension: number
    highResSourceBlob?: Blob
    preDecodedHighRes?: DecodedImageResource | null
    fallbackBlob?: Blob
    needsFallbackDecontamination?: boolean
  }
): Promise<CutoutMaskEvaluation> {
  const {
    maxDimension,
    highResSourceBlob,
    preDecodedHighRes,
    fallbackBlob,
    needsFallbackDecontamination = false,
  } = options
  const { touchesEdges, coverage, qualityScore } = processed
  const cropMinX = processed.cropMinX <= processed.cropMaxX ? processed.cropMinX : processed.minX
  const cropMinY = processed.cropMinY <= processed.cropMaxY ? processed.cropMinY : processed.minY
  const cropMaxX = processed.cropMinX <= processed.cropMaxX ? processed.cropMaxX : processed.maxX
  const cropMaxY = processed.cropMinY <= processed.cropMaxY ? processed.cropMaxY : processed.maxY

  const boxW = cropMaxX - cropMinX + 1
  const boxH = cropMaxY - cropMinY + 1
  const pad = Math.max(4, Math.round(Math.max(boxW, boxH) * TRIM_PADDING_RATIO))

  // Si la silueta está cortada contra un borde original, no añadir margen transparente en ese lado
  // para que se pueda anclar limpia y pegada al borde del mural.
  const padTop = touchesEdges.top ? 0 : pad
  const padBottom = touchesEdges.bottom ? 0 : pad
  const padLeft = touchesEdges.left ? 0 : pad
  const padRight = touchesEdges.right ? 0 : pad

  // Intentar composición HD cuando existe una imagen fuente de mayor resolución que la máscara (hasta 1080px)
  let hdDecoded: DecodedImageResource | null = null
  let ownsHdDecoded = false
  if (maxDimension > Math.max(width, height)) {
    const maskAspect = width / height
    if (preDecodedHighRes && preDecodedHighRes.width > 0 && preDecodedHighRes.height > 0) {
      const hdAspect = preDecodedHighRes.width / preDecodedHighRes.height
      const hasHigherResolution =
        preDecodedHighRes.width > width || preDecodedHighRes.height > height
      if (hasHigherResolution && Math.abs(hdAspect - maskAspect) <= MAX_HD_ASPECT_DIFF) {
        hdDecoded = preDecodedHighRes
      }
    }
    if (!hdDecoded && highResSourceBlob) {
      const candidate = await decodeBlobToResource(highResSourceBlob)
      if (candidate && candidate.width > 0 && candidate.height > 0) {
        const hdAspect = candidate.width / candidate.height
        const hasHigherResolution = candidate.width > width || candidate.height > height
        if (hasHigherResolution && Math.abs(hdAspect - maskAspect) <= MAX_HD_ASPECT_DIFF) {
          hdDecoded = candidate
          ownsHdDecoded = true
        } else {
          candidate.release()
        }
      }
    }
  }

  if (hdDecoded) {
    try {
      const ratioX = hdDecoded.width / width
      const ratioY = hdDecoded.height / height

      const hdMinX = cropMinX * ratioX
      const hdMinY = cropMinY * ratioY
      const hdBoxW = boxW * ratioX
      const hdBoxH = boxH * ratioY
      const hdPadLeft = padLeft * ratioX
      const hdPadRight = padRight * ratioX
      const hdPadTop = padTop * ratioY
      const hdPadBottom = padBottom * ratioY

      const rawOutW = hdBoxW + hdPadLeft + hdPadRight
      const rawOutH = hdBoxH + hdPadTop + hdPadBottom
      const outScale =
        Math.max(rawOutW, rawOutH) > maxDimension ? maxDimension / Math.max(rawOutW, rawOutH) : 1

      const outW = Math.max(1, Math.round(rawOutW * outScale))
      const outH = Math.max(1, Math.round(rawOutH * outScale))
      const dstX = Math.round(hdPadLeft * outScale)
      const dstY = Math.round(hdPadTop * outScale)
      const dstW = Math.max(1, Math.min(outW - dstX, Math.round(hdBoxW * outScale)))
      const dstH = Math.max(1, Math.min(outH - dstY, Math.round(hdBoxH * outScale)))

      const outCanvas = create2dCanvas(outW, outH)
      const outCtx = outCanvas ? get2dContext(outCanvas, { willReadFrequently: true }) : null
      if (outCanvas && outCtx) {
        try {
          outCtx.imageSmoothingEnabled = true
          outCtx.imageSmoothingQuality = 'high'
          // 1. Pintar recorte nítido RGB desde la foto HD (hasta 1080px)
          outCtx.drawImage(hdDecoded.source, hdMinX, hdMinY, hdBoxW, hdBoxH, dstX, dstY, dstW, dstH)
          // 2. Aplicar máscara alfa depurada reescalada con suavizado de alta calidad
          outCtx.globalCompositeOperation = 'destination-in'
          outCtx.drawImage(canvas, cropMinX, cropMinY, boxW, boxH, dstX, dstY, dstW, dstH)
          outCtx.globalCompositeOperation = 'source-over'

          // 3. Descontaminar borde semitransparente ya compuesto en HD para evitar halo en #07080D
          try {
            const outImg = outCtx.getImageData(0, 0, outW, outH)
            decontaminateEdgePixels(
              outImg.data,
              outW,
              outH,
              undefined,
              undefined,
              ALPHA_HD_RESAMPLE_CUTOFF
            )
            outCtx.putImageData(outImg, 0, 0)
          } catch {
            // Mantener composición HD incluso si el entorno restringe lectura de ImageData
          }

          const hdBlob = await canvasToBlob(outCanvas, 'image/png')
          if (hdBlob) {
            return {
              valid: true,
              coverage,
              qualityScore,
              blob: hdBlob,
              width: outW,
              height: outH,
              touchesEdges,
            }
          }
        } finally {
          releaseCanvas(outCanvas)
        }
      } else if (outCanvas) {
        releaseCanvas(outCanvas)
      }
    } finally {
      if (ownsHdDecoded) {
        hdDecoded.release()
      }
    }
  }

  const rawOutW = boxW + padLeft + padRight
  const rawOutH = boxH + padTop + padBottom
  const scale =
    Math.max(rawOutW, rawOutH) > maxDimension ? maxDimension / Math.max(rawOutW, rawOutH) : 1

  const outW = Math.max(1, Math.round(rawOutW * scale))
  const outH = Math.max(1, Math.round(rawOutH * scale))
  const scaledPadLeft = Math.round(padLeft * scale)
  const scaledPadTop = Math.round(padTop * scale)
  const scaledBoxW = Math.max(1, Math.round(boxW * scale))
  const scaledBoxH = Math.max(1, Math.round(boxH * scale))

  const outCanvas = create2dCanvas(outW, outH)
  const outCtx = outCanvas
    ? get2dContext(
        outCanvas,
        needsFallbackDecontamination ? { willReadFrequently: true } : undefined
      )
    : null
  if (!outCanvas || !outCtx) {
    if (outCanvas) releaseCanvas(outCanvas)
    if (!fallbackBlob) {
      return {
        valid: false,
        coverage: 0,
        qualityScore: 0,
        blob: null,
        width: 0,
        height: 0,
        touchesEdges: { ...EMPTY_EDGE_TOUCH },
      }
    }
    return { valid: true, coverage, qualityScore, blob: fallbackBlob, width, height, touchesEdges }
  }

  try {
    outCtx.imageSmoothingEnabled = true
    outCtx.imageSmoothingQuality = 'high'
    outCtx.drawImage(
      canvas,
      cropMinX,
      cropMinY,
      boxW,
      boxH,
      scaledPadLeft,
      scaledPadTop,
      scaledBoxW,
      scaledBoxH
    )
    if (needsFallbackDecontamination) {
      try {
        const outImg = outCtx.getImageData(0, 0, outW, outH)
        decontaminateEdgePixels(outImg.data, outW, outH)
        outCtx.putImageData(outImg, 0, 0)
      } catch {
        // Ignorar si el entorno restringe lectura de ImageData
      }
    }
    const trimmed = await canvasToBlob(outCanvas, 'image/png')
    if (!trimmed) {
      if (!fallbackBlob) {
        return {
          valid: false,
          coverage: 0,
          qualityScore: 0,
          blob: null,
          width: 0,
          height: 0,
          touchesEdges: { ...EMPTY_EDGE_TOUCH },
        }
      }
      return { valid: true, coverage, qualityScore, blob: fallbackBlob, width, height, touchesEdges }
    }
    return {
      valid: true,
      coverage,
      qualityScore,
      blob: trimmed,
      width: outW,
      height: outH,
      touchesEdges,
    }
  } finally {
    releaseCanvas(outCanvas)
  }
}

interface CornerSampleStats {
  r: number
  g: number
  b: number
  stdDev: number
  flat: boolean
}

function sampleCornerPatch(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  patchSize: number,
  maxStdDev: number
): CornerSampleStats {
  let rSum = 0
  let gSum = 0
  let bSum = 0
  const count = patchSize * patchSize

  for (let dy = 0; dy < patchSize; dy++) {
    const row = (y0 + dy) * width
    for (let dx = 0; dx < patchSize; dx++) {
      const p = (row + x0 + dx) * 4
      rSum += data[p] ?? 0
      gSum += data[p + 1] ?? 0
      bSum += data[p + 2] ?? 0
    }
  }

  const rMean = rSum / count
  const gMean = gSum / count
  const bMean = bSum / count

  let sqDiffSum = 0
  for (let dy = 0; dy < patchSize; dy++) {
    const row = (y0 + dy) * width
    for (let dx = 0; dx < patchSize; dx++) {
      const p = (row + x0 + dx) * 4
      const dr = (data[p] ?? 0) - rMean
      const dg = (data[p + 1] ?? 0) - gMean
      const db = (data[p + 2] ?? 0) - bMean
      sqDiffSum += dr * dr + dg * dg + db * db
    }
  }

  const stdDev = Math.sqrt(sqDiffSum / (count * 3))
  return {
    r: rMean,
    g: gMean,
    b: bMean,
    stdDev,
    flat: stdDev <= maxStdDev,
  }
}

function rgbDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2
  const dg = g1 - g2
  const db = b1 - b2
  return Math.sqrt(dr * dr + dg * dg + db * db)
}

function emptyUniformBgResult(
  matchedUniformBg: boolean,
  matchedCornersCount: number,
  bgColor?: [number, number, number]
): UniformBackgroundCutoutResult {
  return {
    valid: false,
    coverage: 0,
    uncertainRatio: 0,
    perimeterComplexity: 0,
    qualityScore: 0,
    avgEdgeContactRatio: 0,
    occupiedCornersCount: 0,
    opaqueCount: 0,
    minX: 0,
    minY: 0,
    maxX: -1,
    maxY: -1,
    cropMinX: 0,
    cropMinY: 0,
    cropMaxX: -1,
    cropMaxY: -1,
    touchesEdges: { ...EMPTY_EDGE_TOUCH },
    removedIslandsCount: 0,
    matchedUniformBg,
    matchedCornersCount,
    ...(bgColor ? { bgColor } : {}),
  }
}

/**
 * Fallback rápido in-place sobre un buffer RGBA cuando ONNX falla o rechaza gráficos 2D /
 * objetos luminosos sobre fondo uniforme (ej. CD sobre blanco `#FFFFFF` o estrella brillante sobre negro `#000000`):
 * 1. Verifica que al menos 3 de las 4 esquinas compartan un color plano de baja varianza.
 * 2. Ejecuta flood-fill conectado desde los 4 bordes (preservando brillos internos del mismo color).
 * 3. Aplica feather suave de `1.5 px` y pasa el resultado por `processCutoutMaskPixels` (componentes
 *    conexos, descontaminación de halo sobre Seda Obsidiana y métricas de calidad).
 */
export function extractUniformBackgroundCutoutPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: UniformBackgroundCutoutOptions
): UniformBackgroundCutoutResult {
  const totalPixels = width * height
  if (width < 8 || height < 8 || data.length < totalPixels * 4) {
    return emptyUniformBgResult(false, 0)
  }

  const colorTolerance = options?.colorTolerance ?? UNIFORM_BG_COLOR_TOLERANCE
  const cornerMaxStdDev = options?.cornerMaxStdDev ?? UNIFORM_BG_CORNER_MAX_STDDEV
  const cornerPairMaxDist = options?.cornerPairMaxDist ?? UNIFORM_BG_CORNER_PAIR_MAX_DIST
  const featherRadius = Math.max(1, options?.featherRadius ?? UNIFORM_BG_FEATHER_RADIUS)

  const patchSize = Math.max(3, Math.min(12, Math.round(Math.min(width, height) * 0.05)))
  const corners: CornerSampleStats[] = [
    sampleCornerPatch(data, width, 0, 0, patchSize, cornerMaxStdDev),
    sampleCornerPatch(data, width, width - patchSize, 0, patchSize, cornerMaxStdDev),
    sampleCornerPatch(data, width, 0, height - patchSize, patchSize, cornerMaxStdDev),
    sampleCornerPatch(
      data,
      width,
      width - patchSize,
      height - patchSize,
      patchSize,
      cornerMaxStdDev
    ),
  ]

  const flatCorners = corners.filter((c) => c.flat)
  if (flatCorners.length < 3) {
    return emptyUniformBgResult(false, flatCorners.length)
  }

  let bestCluster: CornerSampleStats[] = []
  for (const seed of flatCorners) {
    const cluster = flatCorners.filter(
      (c) => rgbDist(seed.r, seed.g, seed.b, c.r, c.g, c.b) <= cornerPairMaxDist
    )
    if (cluster.length > bestCluster.length) {
      bestCluster = cluster
    }
  }

  if (bestCluster.length < 3) {
    return emptyUniformBgResult(false, bestCluster.length)
  }

  const bgR = bestCluster.reduce((acc, c) => acc + c.r, 0) / bestCluster.length
  const bgG = bestCluster.reduce((acc, c) => acc + c.g, 0) / bestCluster.length
  const bgB = bestCluster.reduce((acc, c) => acc + c.b, 0) / bestCluster.length
  const bgColor: [number, number, number] = [Math.round(bgR), Math.round(bgG), Math.round(bgB)]

  // Flood-fill 4-vecinos conectado desde todos los píxeles de borde compatibles con el fondo uniforme
  const isBg = new Uint8Array(totalPixels)
  const stack = new Int32Array(totalPixels)
  let top = 0
  const tolSq = colorTolerance * colorTolerance

  const trySeed = (idx: number) => {
    if (isBg[idx] !== 0) return
    const p = idx * 4
    const dr = (data[p] ?? 0) - bgR
    const dg = (data[p + 1] ?? 0) - bgG
    const db = (data[p + 2] ?? 0) - bgB
    if (dr * dr + dg * dg + db * db <= tolSq) {
      isBg[idx] = 1
      stack[top++] = idx
    }
  }

  for (let x = 0; x < width; x++) {
    trySeed(x)
    trySeed((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(y * width)
    trySeed(y * width + (width - 1))
  }

  let bgCount = 0
  while (top > 0) {
    const cur = stack[--top]!
    bgCount += 1
    const x = cur % width
    const y = (cur - x) / width

    if (x > 0) trySeed(cur - 1)
    if (x + 1 < width) trySeed(cur + 1)
    if (y > 0) trySeed(cur - width)
    if (y + 1 < height) trySeed(cur + width)
  }

  const bgRatio = bgCount / totalPixels
  if (bgRatio < 0.08 || bgRatio > 0.96) {
    return emptyUniformBgResult(true, bestCluster.length, bgColor)
  }

  // Feather suave de 1.5 px en la frontera entre fondo conectado y sujeto
  const checkDiagonals = featherRadius > 1
  const checkDist2 = featherRadius > Math.SQRT2

  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const idx = row + x
      const p = idx * 4

      if (isBg[idx] === 1) {
        data[p + 3] = 0
        continue
      }

      let minDist = Infinity
      if (
        (x > 0 && isBg[idx - 1] === 1) ||
        (x + 1 < width && isBg[idx + 1] === 1) ||
        (y > 0 && isBg[idx - width] === 1) ||
        (y + 1 < height && isBg[idx + width] === 1)
      ) {
        minDist = 1
      } else if (
        checkDiagonals &&
        ((x > 0 && y > 0 && isBg[idx - width - 1] === 1) ||
          (x + 1 < width && y > 0 && isBg[idx - width + 1] === 1) ||
          (x > 0 && y + 1 < height && isBg[idx + width - 1] === 1) ||
          (x + 1 < width && y + 1 < height && isBg[idx + width + 1] === 1))
      ) {
        minDist = Math.SQRT2
      } else if (
        checkDist2 &&
        ((x > 1 && isBg[idx - 2] === 1) ||
          (x + 2 < width && isBg[idx + 2] === 1) ||
          (y > 1 && isBg[idx - width * 2] === 1) ||
          (y + 2 < height && isBg[idx + width * 2] === 1))
      ) {
        minDist = 2
      }

      if (minDist < featherRadius) {
        const spatialAlpha = (minDist / featherRadius) * 255
        if (minDist === 1) {
          const dist = rgbDist(data[p] ?? 0, data[p + 1] ?? 0, data[p + 2] ?? 0, bgR, bgG, bgB)
          const contrastRatio = Math.min(1, Math.max(0, (dist - colorTolerance) / 36))
          const feathered = Math.round(spatialAlpha * (0.55 + 0.45 * contrastRatio))
          data[p + 3] = Math.max(72, Math.min(215, feathered))
        } else {
          data[p + 3] = Math.max(180, Math.min(255, Math.round(spatialAlpha)))
        }
      } else {
        data[p + 3] = 255
      }
    }
  }

  const processed = processCutoutMaskPixels(data, width, height, options)
  return {
    ...processed,
    matchedUniformBg: true,
    matchedCornersCount: bestCluster.length,
    bgColor,
  }
}

/**
 * Ejecuta el fallback de fondo uniforme (flood-fill desde esquinas + feather 1.5px + composición HD)
 * sobre un Blob de imagen ya reducido a resolución de inferencia (<= 600px, cero RAM extra).
 */
export async function extractUniformBackgroundCutout(
  sourceBlob: Blob,
  options?: UniformBackgroundCutoutOptions & {
    maxDimension?: number
    highResSourceBlob?: Blob
  }
): Promise<CutoutMaskEvaluation> {
  const maxDimension = options?.maxDimension ?? MAX_RENDER_DIMENSION

  if (!hasCanvasSupport()) {
    return {
      valid: false,
      coverage: 0,
      qualityScore: 0,
      blob: null,
      width: 0,
      height: 0,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  const decoded = await decodeBlobToResource(sourceBlob)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return {
      valid: false,
      coverage: 0,
      qualityScore: 0,
      blob: null,
      width: 0,
      height: 0,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  const canvas = create2dCanvas(decoded.width, decoded.height)
  const ctx = canvas ? get2dContext(canvas, { willReadFrequently: true }) : null
  if (!canvas || !ctx) {
    decoded.release()
    if (canvas) releaseCanvas(canvas)
    return {
      valid: false,
      coverage: 0,
      qualityScore: 0,
      blob: null,
      width: 0,
      height: 0,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  try {
    ctx.drawImage(decoded.source, 0, 0)
    const imageData = ctx.getImageData(0, 0, decoded.width, decoded.height)
    const { data, width, height } = imageData

    const processed = extractUniformBackgroundCutoutPixels(data, width, height, options)
    if (!processed.valid) {
      return {
        valid: false,
        coverage: processed.coverage,
        qualityScore: 0,
        blob: null,
        width: 0,
        height: 0,
        touchesEdges: processed.touchesEdges,
      }
    }

    ctx.putImageData(imageData, 0, 0)

    return await trimAndComposeCutoutCanvas(canvas, width, height, processed, {
      maxDimension,
      highResSourceBlob: options?.highResSourceBlob,
    })
  } finally {
    decoded.release()
    releaseCanvas(canvas)
  }
}

/**
 * Inspecciona rápidamente un PNG ya recortado para conocer dimensiones, cobertura alfa y qué bordes toca.
 */
export async function inspectCutoutPngMetadata(
  pngBlob: Blob,
  fallbackDimension: number = MAX_CUTOUT_DIMENSION
): Promise<{ width: number; height: number; coverage: number; touchesEdges: CutoutEdgeTouch }> {
  if (!hasCanvasSupport()) {
    return {
      width: fallbackDimension,
      height: fallbackDimension,
      coverage: 0.5,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  const decoded = await decodeBlobToResource(pngBlob)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return {
      width: fallbackDimension,
      height: fallbackDimension,
      coverage: 0.5,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  const canvas = create2dCanvas(decoded.width, decoded.height)
  const ctx = canvas ? get2dContext(canvas, { willReadFrequently: true }) : null
  if (!canvas || !ctx) {
    decoded.release()
    if (canvas) releaseCanvas(canvas)
    return {
      width: decoded.width,
      height: decoded.height,
      coverage: 0.5,
      touchesEdges: { ...EMPTY_EDGE_TOUCH },
    }
  }

  try {
    ctx.drawImage(decoded.source, 0, 0)
    const { data, width, height } = ctx.getImageData(0, 0, decoded.width, decoded.height)
    const edgeBand = Math.max(2, Math.round(Math.min(width, height) * 0.015))
    let opaquePx = 0
    let topPx = 0
    let bottomPx = 0
    let leftPx = 0
    let rightPx = 0

    for (let y = 0; y < height; y++) {
      const rowOffset = y * width * 4
      for (let x = 0; x < width; x++) {
        if ((data[rowOffset + x * 4 + 3] ?? 0) >= ALPHA_FOREGROUND_THRESHOLD) {
          opaquePx += 1
          if (y < edgeBand) topPx += 1
          if (y >= height - edgeBand) bottomPx += 1
          if (x < edgeBand) leftPx += 1
          if (x >= width - edgeBand) rightPx += 1
        }
      }
    }

    const minHoriz = width * edgeBand * EDGE_TOUCH_RATIO
    const minVert = height * edgeBand * EDGE_TOUCH_RATIO
    const totalPx = Math.max(1, width * height)
    return {
      width,
      height,
      coverage: opaquePx / totalPx,
      touchesEdges: {
        top: topPx >= minHoriz,
        bottom: bottomPx >= minHoriz,
        left: leftPx >= minVert,
        right: rightPx >= minVert,
      },
    }
  } finally {
    decoded.release()
    releaseCanvas(canvas)
  }
}

/**
 * Hash determinista simple (FNV-1a 32-bit) para elegir una forma orgánica
 * consistente por `seedKey` (mediaKey).
 */
export function hashSeedKey(seedKey: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * Traza un contorno orgánico cerrado suave (tipo sticker die-cut / pebble)
 * centrado en (cx, cy) con radios (rx, ry) y ligera asimetría controlada por `variant`.
 */
export function traceOrganicBlobPath(
  ctx: Any2dContext,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  variant: number
): void {
  const presets: Array<[number, number, number, number, number, number, number, number]> = [
    [0.98, 1.03, 0.96, 1.02, 0.99, 0.95, 1.03, 0.97],
    [1.02, 0.96, 1.01, 0.98, 0.96, 1.03, 0.97, 1.01],
    [0.96, 1.01, 1.03, 0.95, 1.02, 0.98, 0.96, 1.02],
    [1.01, 0.99, 0.95, 1.03, 0.98, 1.01, 1.02, 0.96],
  ]
  const radialFactors = presets[Math.abs(variant) % presets.length]!
  const count = radialFactors.length

  const pts: Array<{ x: number; y: number }> = []
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2
    const f = radialFactors[i]!
    // Mezcla suave tipo squircle (exponente 0.86) para aprovechar mejor el encuadre de la foto
    const cosA = Math.cos(angle)
    const sinA = Math.sin(angle)
    const sx = Math.sign(cosA) * Math.pow(Math.abs(cosA), 0.82)
    const sy = Math.sign(sinA) * Math.pow(Math.abs(sinA), 0.82)
    pts.push({
      x: cx + sx * rx * f,
      y: cy + sy * ry * f,
    })
  }

  ctx.beginPath()
  for (let i = 0; i < count; i++) {
    const curr = pts[i]!
    const next = pts[(i + 1) % count]!
    const midX = (curr.x + next.x) / 2
    const midY = (curr.y + next.y) / 2
    if (i === 0) {
      const prev = pts[count - 1]!
      ctx.moveTo((prev.x + curr.x) / 2, (prev.y + curr.y) / 2)
    }
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY)
  }
  ctx.closePath()
}

/**
 * Fallback limpio para paisajes, escenas sin sujeto aislado o dispositivos
 * donde la segmentación WASM no esté disponible.
 * Produce una foto rectangular sin marco (con esquinas mínimamente suavizadas)
 * que funciona como capa base del mural estilo Yope detrás de las siluetas recortadas.
 */
export async function createOrganicDieCutFallback(
  sourceBlob: Blob,
  _seedKey: string,
  maxDimension: number = MAX_RENDER_DIMENSION
): Promise<CompactImageBlob> {
  if (!hasCanvasSupport()) {
    return { blob: sourceBlob, width: maxDimension, height: maxDimension }
  }

  const decoded = await decodeBlobToResource(sourceBlob)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return { blob: sourceBlob, width: maxDimension, height: maxDimension }
  }

  const longestSide = Math.max(decoded.width, decoded.height)
  const scale = longestSide > maxDimension ? maxDimension / longestSide : 1
  const outW = Math.max(120, Math.round(decoded.width * scale))
  const outH = Math.max(120, Math.round(decoded.height * scale))

  const canvas = create2dCanvas(outW, outH)
  const ctx = canvas ? get2dContext(canvas) : null
  if (!canvas || !ctx) {
    decoded.release()
    if (canvas) releaseCanvas(canvas)
    return { blob: sourceBlob, width: outW, height: outH }
  }

  try {
    const r = Math.min(8, Math.round(Math.min(outW, outH) * 0.015))
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(r, 0)
    ctx.arcTo(outW, 0, outW, outH, r)
    ctx.arcTo(outW, outH, 0, outH, r)
    ctx.arcTo(0, outH, 0, 0, r)
    ctx.arcTo(0, 0, outW, 0, r)
    ctx.closePath()
    ctx.clip()

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(decoded.source, 0, 0, outW, outH)
    ctx.restore()

    const outBlob = await canvasToBlob(canvas, 'image/png')
    return {
      blob: outBlob ?? sourceBlob,
      width: outW,
      height: outH,
    }
  } finally {
    decoded.release()
    releaseCanvas(canvas)
  }
}

/**
 * Obtiene las dimensiones (ancho y alto) de un Blob de imagen de forma segura.
 */
export async function readImageBlobDimensions(
  blob: Blob,
  fallbackDimension: number = MAX_CUTOUT_DIMENSION
): Promise<{ width: number; height: number }> {
  const decoded = await decodeBlobToResource(blob)
  if (!decoded) {
    return { width: fallbackDimension, height: fallbackDimension }
  }
  try {
    return {
      width: decoded.width > 0 ? decoded.width : fallbackDimension,
      height: decoded.height > 0 ? decoded.height : fallbackDimension,
    }
  } finally {
    decoded.release()
  }
}
