import type { CompactImageBlob, CutoutMaskEvaluation } from './subject-cutout.types'

/**
 * Resolución máxima para segmentación client-side:
 * ~600px reduce drásticamente el consumo de RAM en iOS Safari (Jetsam)
 * y acelera la inferencia ONNX manteniendo buena nitidez para el mural.
 */
export const MAX_CUTOUT_DIMENSION = 600
export const MIN_MASK_COVERAGE = 0.05
export const MAX_MASK_COVERAGE = 0.92
const ALPHA_FOREGROUND_THRESHOLD = 128
const ALPHA_NOISE_CUTOFF = 42
const ALPHA_OPAQUE_RAMP_END = 220
const TRIM_PADDING_RATIO = 0.03

interface DecodedImageResource {
  source: CanvasImageSource
  width: number
  height: number
  release: () => void
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0
  canvas.height = 0
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality)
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
 * Redimensiona una foto a un lado máximo compacto (~600px) antes de pasarla al modelo
 * ONNX o al fallback orgánico, liberando los buffers inmediatamente.
 */
export async function downscaleImageBlob(
  blob: Blob,
  maxDimension: number = MAX_CUTOUT_DIMENSION
): Promise<CompactImageBlob> {
  if (typeof document === 'undefined') {
    return { blob, width: maxDimension, height: maxDimension }
  }

  const decoded = await decodeBlobToResource(blob)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return { blob, width: maxDimension, height: maxDimension }
  }

  try {
    const longestSide = Math.max(decoded.width, decoded.height)
    const scale = longestSide > maxDimension ? maxDimension / longestSide : 1
    const targetWidth = Math.max(1, Math.round(decoded.width * scale))
    const targetHeight = Math.max(1, Math.round(decoded.height * scale))

    if (scale === 1 && (blob.type === 'image/jpeg' || blob.type === 'image/png' || blob.type === 'image/webp')) {
      return { blob, width: targetWidth, height: targetHeight }
    }

    const canvas = document.createElement('canvas')
    canvas.width = targetWidth
    canvas.height = targetHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      releaseCanvas(canvas)
      return { blob, width: targetWidth, height: targetHeight }
    }

    try {
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(decoded.source, 0, 0, targetWidth, targetHeight)
      const resized = await canvasToBlob(canvas, 'image/jpeg', 0.88)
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
 * Evalúa la calidad de la máscara alfa de un recorte PNG:
 * - Si el sujeto ocupa < 5% (máscara vacía/fallida) o > 92% (paisaje/fondo sin recortar),
 *   se descarta para aplicar el fallback orgánico die-cut.
 * - Si es válido, recorta el exceso transparente dejando un margen pequeño (~6%)
 *   para que el contorno die-cut blanco abrace limpiamente la silueta.
 */
export async function validateAndTrimCutoutPng(
  pngBlob: Blob,
  options?: {
    minCoverage?: number
    maxCoverage?: number
    maxDimension?: number
  }
): Promise<CutoutMaskEvaluation> {
  const minCoverage = options?.minCoverage ?? MIN_MASK_COVERAGE
  const maxCoverage = options?.maxCoverage ?? MAX_MASK_COVERAGE
  const maxDimension = options?.maxDimension ?? MAX_CUTOUT_DIMENSION

  if (typeof document === 'undefined') {
    return { valid: true, coverage: 0.5, blob: pngBlob, width: maxDimension, height: maxDimension }
  }

  const decoded = await decodeBlobToResource(pngBlob)
  if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
    return { valid: false, coverage: 0, blob: null, width: 0, height: 0 }
  }

  const canvas = document.createElement('canvas')
  canvas.width = decoded.width
  canvas.height = decoded.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    decoded.release()
    releaseCanvas(canvas)
    return { valid: false, coverage: 0, blob: null, width: 0, height: 0 }
  }

  try {
    ctx.drawImage(decoded.source, 0, 0)
    const imageData = ctx.getImageData(0, 0, decoded.width, decoded.height)
    const { data, width, height } = imageData

    let opaqueCount = 0
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1

    for (let y = 0; y < height; y++) {
      const rowOffset = y * width * 4
      for (let x = 0; x < width; x++) {
        const alphaIdx = rowOffset + x * 4 + 3
        const rawAlpha = data[alphaIdx] ?? 0
        // Limpiar píxeles fantasma de alfa bajo para evitar halos borrosos en los bordes
        let cleanAlpha = rawAlpha
        if (rawAlpha < ALPHA_NOISE_CUTOFF) {
          cleanAlpha = 0
        } else if (rawAlpha < ALPHA_OPAQUE_RAMP_END) {
          cleanAlpha = Math.round(
            ((rawAlpha - ALPHA_NOISE_CUTOFF) / (ALPHA_OPAQUE_RAMP_END - ALPHA_NOISE_CUTOFF)) * 255
          )
        }
        data[alphaIdx] = cleanAlpha

        if (cleanAlpha >= ALPHA_FOREGROUND_THRESHOLD) {
          opaqueCount += 1
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }

    ctx.putImageData(imageData, 0, 0)

    const totalPixels = width * height
    const coverage = totalPixels > 0 ? opaqueCount / totalPixels : 0

    if (
      opaqueCount === 0 ||
      maxX < minX ||
      maxY < minY ||
      coverage < minCoverage ||
      coverage > maxCoverage
    ) {
      return { valid: false, coverage, blob: null, width: 0, height: 0 }
    }

    const boxW = maxX - minX + 1
    const boxH = maxY - minY + 1
    const pad = Math.max(8, Math.round(Math.max(boxW, boxH) * TRIM_PADDING_RATIO))

    const rawOutW = boxW + pad * 2
    const rawOutH = boxH + pad * 2
    const scale =
      Math.max(rawOutW, rawOutH) > maxDimension ? maxDimension / Math.max(rawOutW, rawOutH) : 1

    const outW = Math.max(1, Math.round(rawOutW * scale))
    const outH = Math.max(1, Math.round(rawOutH * scale))
    const scaledPad = Math.round(pad * scale)
    const scaledBoxW = Math.max(1, Math.round(boxW * scale))
    const scaledBoxH = Math.max(1, Math.round(boxH * scale))

    const outCanvas = document.createElement('canvas')
    outCanvas.width = outW
    outCanvas.height = outH
    const outCtx = outCanvas.getContext('2d')
    if (!outCtx) {
      releaseCanvas(outCanvas)
      return { valid: true, coverage, blob: pngBlob, width, height }
    }

    try {
      outCtx.imageSmoothingEnabled = true
      outCtx.imageSmoothingQuality = 'high'
      outCtx.drawImage(canvas, minX, minY, boxW, boxH, scaledPad, scaledPad, scaledBoxW, scaledBoxH)
      const trimmed = await canvasToBlob(outCanvas, 'image/png')
      if (!trimmed) {
        return { valid: true, coverage, blob: pngBlob, width, height }
      }
      return {
        valid: true,
        coverage,
        blob: trimmed,
        width: outW,
        height: outH,
      }
    } finally {
      releaseCanvas(outCanvas)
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
  ctx: CanvasRenderingContext2D,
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
  maxDimension: number = MAX_CUTOUT_DIMENSION
): Promise<CompactImageBlob> {
  if (typeof document === 'undefined') {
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

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    decoded.release()
    releaseCanvas(canvas)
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
