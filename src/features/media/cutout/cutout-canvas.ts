import type {
  CompactImageBlob,
  CutoutEdgeTouch,
  CutoutMaskEvaluation,
} from './subject-cutout.types'

const EMPTY_EDGE_TOUCH: CutoutEdgeTouch = {
  top: false,
  right: false,
  bottom: false,
  left: false,
}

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
 * Redimensiona una foto a un lado máximo compacto (~600px) antes de pasarla al modelo
 * ONNX o al fallback orgánico, liberando los buffers inmediatamente.
 */
export async function downscaleImageBlob(
  blob: Blob,
  maxDimension: number = MAX_CUTOUT_DIMENSION
): Promise<CompactImageBlob> {
  if (!hasCanvasSupport()) {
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

  if (!hasCanvasSupport()) {
    return {
      valid: true,
      coverage: 0.5,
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

    let opaqueCount = 0
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1

    // Conteo de píxeles opacos en los 4 bordes originales para detectar cortes rectos
    const edgeBand = Math.max(2, Math.round(Math.min(width, height) * 0.012))
    let topEdgePixels = 0
    let bottomEdgePixels = 0
    let leftEdgePixels = 0
    let rightEdgePixels = 0

    for (let y = 0; y < height; y++) {
      const rowOffset = y * width * 4
      const onTop = y < edgeBand
      const onBottom = y >= height - edgeBand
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
          if (onTop) topEdgePixels += 1
          if (onBottom) bottomEdgePixels += 1
          if (x < edgeBand) leftEdgePixels += 1
          if (x >= width - edgeBand) rightEdgePixels += 1
        }
      }
    }

    ctx.putImageData(imageData, 0, 0)

    const totalPixels = width * height
    const coverage = totalPixels > 0 ? opaqueCount / totalPixels : 0

    const minHorizSpan = width * edgeBand * 0.1
    const minVertSpan = height * edgeBand * 0.1
    const touchesEdges: CutoutEdgeTouch = {
      top: topEdgePixels >= minHorizSpan,
      bottom: bottomEdgePixels >= minHorizSpan,
      left: leftEdgePixels >= minVertSpan,
      right: rightEdgePixels >= minVertSpan,
    }

    if (
      opaqueCount === 0 ||
      maxX < minX ||
      maxY < minY ||
      coverage < minCoverage ||
      coverage > maxCoverage
    ) {
      return { valid: false, coverage, blob: null, width: 0, height: 0, touchesEdges }
    }

    const boxW = maxX - minX + 1
    const boxH = maxY - minY + 1
    const pad = Math.max(4, Math.round(Math.max(boxW, boxH) * TRIM_PADDING_RATIO))

    // Si la silueta está cortada contra un borde original, no añadir margen transparente en ese lado
    // para que se pueda anclar limpia y pegada al borde del mural.
    const padTop = touchesEdges.top ? 0 : pad
    const padBottom = touchesEdges.bottom ? 0 : pad
    const padLeft = touchesEdges.left ? 0 : pad
    const padRight = touchesEdges.right ? 0 : pad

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
    const outCtx = outCanvas ? get2dContext(outCanvas) : null
    if (!outCanvas || !outCtx) {
      if (outCanvas) releaseCanvas(outCanvas)
      return { valid: true, coverage, blob: pngBlob, width, height, touchesEdges }
    }

    try {
      outCtx.imageSmoothingEnabled = true
      outCtx.imageSmoothingQuality = 'high'
      outCtx.drawImage(
        canvas,
        minX,
        minY,
        boxW,
        boxH,
        scaledPadLeft,
        scaledPadTop,
        scaledBoxW,
        scaledBoxH
      )
      const trimmed = await canvasToBlob(outCanvas, 'image/png')
      if (!trimmed) {
        return { valid: true, coverage, blob: pngBlob, width, height, touchesEdges }
      }
      return {
        valid: true,
        coverage,
        blob: trimmed,
        width: outW,
        height: outH,
        touchesEdges,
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

    const minHoriz = width * edgeBand * 0.08
    const minVert = height * edgeBand * 0.08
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
  maxDimension: number = MAX_CUTOUT_DIMENSION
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
