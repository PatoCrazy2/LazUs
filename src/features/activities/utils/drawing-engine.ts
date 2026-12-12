import { getStroke, type StrokeOptions } from 'perfect-freehand'
import {
  DRAWING_MAX_POINTS_PER_STROKE,
  DRAWING_MAX_STROKES,
  DRAWING_MAX_TOTAL_POINTS,
  type DrawingPayload,
  type DrawingPoint,
  type DrawingStroke,
} from '../../../../shared'

const DOT_VIRTUAL_ARC_LENGTH = 0.022
const DEFAULT_RADIAL_MIN_DIST = 0.003
const DEFAULT_RDP_EPSILON = 0.0022

export interface DrawingStrokeMetric {
  strokeIndex: number
  length: number
  cumulativeStart: number
  cumulativeEnd: number
  segmentLengths: number[]
}

export interface DrawingMetrics {
  totalLength: number
  strokeMetrics: DrawingStrokeMetric[]
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/**
 * Redondea un valor normalizado en [0..1] a 4 decimales (precisión sub-píxel en 4K
 * con ~60% menos bytes en JSON).
 */
export function quantizeUnit(value: number, decimals = 4): number {
  const factor = Math.pow(10, decimals)
  return Math.round(clampUnit(value) * factor) / factor
}

/**
 * Normaliza coordenadas CSS locales del lienzo al espacio agnóstico [0..1].
 */
export function normalizeDrawingPoint(
  localX: number,
  localY: number,
  canvasWidth: number,
  canvasHeight: number,
  pressure?: number
): DrawingPoint {
  const safeW = Math.max(1, canvasWidth)
  const safeH = Math.max(1, canvasHeight)
  const nx = quantizeUnit(localX / safeW, 4)
  const ny = quantizeUnit(localY / safeH, 4)

  if (typeof pressure === 'number' && Number.isFinite(pressure) && pressure > 0 && pressure !== 0.5) {
    return [nx, ny, quantizeUnit(pressure, 3)]
  }
  return [nx, ny]
}

function distSq(a: DrawingPoint, b: DrawingPoint): number {
  const dx = a[0] - b[0]
  const dy = a[1] - b[1]
  return dx * dx + dy * dy
}

function perpendicularDistanceSq(point: DrawingPoint, start: DrawingPoint, end: DrawingPoint): number {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-12) return distSq(point, start)

  const t = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / lenSq))
  const projX = start[0] + t * dx
  const projY = start[1] + t * dy
  const pdx = point[0] - projX
  const pdy = point[1] - projY
  return pdx * pdx + pdy * pdy
}

function simplifyRadial(points: readonly DrawingPoint[], minDist: number): DrawingPoint[] {
  if (points.length <= 2) return [...points]
  const minDistSq = minDist * minDist
  const result: DrawingPoint[] = [points[0]]
  let prev = points[0]

  for (let i = 1; i < points.length - 1; i++) {
    const curr = points[i]
    if (distSq(curr, prev) >= minDistSq) {
      result.push(curr)
      prev = curr
    }
  }

  const last = points[points.length - 1]
  if (result.length === 1 || distSq(last, result[result.length - 1]) > 1e-10) {
    result.push(last)
  }
  return result
}

function simplifyRdp(points: readonly DrawingPoint[], epsilon: number): DrawingPoint[] {
  if (points.length <= 2 || epsilon <= 0) return [...points]

  const epsSq = epsilon * epsilon
  const keep = new Uint8Array(points.length)
  keep[0] = 1
  keep[points.length - 1] = 1

  const stack: Array<[number, number]> = [[0, points.length - 1]]
  while (stack.length > 0) {
    const range = stack.pop()!
    const first = range[0]
    const last = range[1]
    let maxDistSq = 0
    let splitIdx = -1

    for (let i = first + 1; i < last; i++) {
      const dSq = perpendicularDistanceSq(points[i], points[first], points[last])
      if (dSq > maxDistSq) {
        maxDistSq = dSq
        splitIdx = i
      }
    }

    if (maxDistSq > epsSq && splitIdx !== -1) {
      keep[splitIdx] = 1
      if (splitIdx - first > 1) stack.push([first, splitIdx])
      if (last - splitIdx > 1) stack.push([splitIdx, last])
    }
  }

  const out: DrawingPoint[] = []
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push(points[i])
  }
  return out
}

function downsampleUniform(points: readonly DrawingPoint[], maxPoints: number): DrawingPoint[] {
  if (points.length <= maxPoints) return [...points]
  if (maxPoints <= 1) return [points[0]]
  const out: DrawingPoint[] = []
  const lastIdx = points.length - 1
  const step = lastIdx / (maxPoints - 1)
  for (let i = 0; i < maxPoints; i++) {
    const idx = i === maxPoints - 1 ? lastIdx : Math.round(i * step)
    out.push(points[idx])
  }
  return out
}

/**
 * Comprime una secuencia de puntos normalizados preservando curvas orgánicas
 * (pasada radial + Ramer-Douglas-Peucker + tope estricto de puntos por trazo).
 */
export function simplifyStrokePoints(
  points: readonly DrawingPoint[],
  options?: {
    minDist?: number
    epsilon?: number
    maxPoints?: number
  }
): DrawingPoint[] {
  if (points.length === 0) return []
  if (points.length === 1) return [points[0]]

  const minDist = options?.minDist ?? DEFAULT_RADIAL_MIN_DIST
  const epsilon = options?.epsilon ?? DEFAULT_RDP_EPSILON
  const maxPoints = options?.maxPoints ?? DRAWING_MAX_POINTS_PER_STROKE

  const radial = simplifyRadial(points, minDist)
  const rdp = simplifyRdp(radial, epsilon)
  return downsampleUniform(rdp, maxPoints)
}

export function countTotalDrawingPoints(strokes: readonly DrawingStroke[]): number {
  let total = 0
  for (const s of strokes) {
    total += s.points.length
  }
  return total
}

/**
 * Empaqueta los trazos en un `DrawingPayload` válido garantizando el límite
 * global de puntos (`DRAWING_MAX_TOTAL_POINTS`) para mantener payloads ligeros (3-12 KB).
 */
export function buildDrawingPayload(
  rawStrokes: readonly DrawingStroke[],
  aspectRatio = 1
): DrawingPayload | null {
  const trimmed = rawStrokes
    .filter((s) => s.points.length > 0)
    .slice(0, DRAWING_MAX_STROKES)
    .map((stroke) => ({
      ...stroke,
      points: simplifyStrokePoints(stroke.points),
    }))

  const hasPenStroke = trimmed.some((s) => s.tool === 'pen')
  if (!hasPenStroke) return null

  let strokes = trimmed
  let totalPoints = countTotalDrawingPoints(strokes)

  // Si un dibujo muy denso rebasa el presupuesto global, endurecer simplificación de forma progresiva
  if (totalPoints > DRAWING_MAX_TOTAL_POINTS) {
    const perStrokeBudget = Math.max(
      12,
      Math.floor(DRAWING_MAX_TOTAL_POINTS / Math.max(1, strokes.length))
    )
    strokes = strokes.map((stroke) => ({
      ...stroke,
      points: simplifyStrokePoints(stroke.points, {
        minDist: DEFAULT_RADIAL_MIN_DIST * 1.8,
        epsilon: DEFAULT_RDP_EPSILON * 2,
        maxPoints: Math.min(DRAWING_MAX_POINTS_PER_STROKE, perStrokeBudget),
      }),
    }))
    totalPoints = countTotalDrawingPoints(strokes)

    if (totalPoints > DRAWING_MAX_TOTAL_POINTS) {
      const hardCap = Math.max(4, Math.floor(DRAWING_MAX_TOTAL_POINTS / strokes.length))
      strokes = strokes.map((stroke) => ({
        ...stroke,
        points: downsampleUniform(stroke.points, hardCap),
      }))
    }
  }

  return {
    type: 'drawing',
    aspect_ratio: aspectRatio,
    strokes,
  }
}

/**
 * Calcula las longitudes de arco normalizadas de cada trazo para distribuir
 * el replay de manera uniforme independientemente de cuántos puntos tenga cada curva.
 */
export function computeDrawingMetrics(strokes: readonly DrawingStroke[]): DrawingMetrics {
  const strokeMetrics: DrawingStrokeMetric[] = []
  let cursor = 0

  for (let i = 0; i < strokes.length; i++) {
    const pts = strokes[i].points
    const segmentLengths: number[] = []
    let strokeLen = 0

    for (let j = 1; j < pts.length; j++) {
      const seg = Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1])
      segmentLengths.push(seg)
      strokeLen += seg
    }

    const effectiveLen = strokeLen > 1e-5 ? strokeLen : DOT_VIRTUAL_ARC_LENGTH
    const start = cursor
    cursor += effectiveLen

    strokeMetrics.push({
      strokeIndex: i,
      length: effectiveLen,
      cumulativeStart: start,
      cumulativeEnd: cursor,
      segmentLengths,
    })
  }

  return {
    totalLength: cursor,
    strokeMetrics,
  }
}

export const DRAWING_REPLAY_MIN_MS = 2800
export const DRAWING_REPLAY_MAX_MS = 5500

/**
 * Calcula una duración de replay adaptativa entre 2.8s (dibujo simple) y 5.5s (dibujo detallado)
 * a partir de la longitud de arco acumulada y el número de trazos.
 */
export function computeAdaptiveReplayDurationMs(
  metrics: DrawingMetrics,
  strokeCount: number
): number {
  const raw = 2400 + metrics.totalLength * 180 + Math.max(0, strokeCount) * 45
  return Math.round(Math.min(DRAWING_REPLAY_MAX_MS, Math.max(DRAWING_REPLAY_MIN_MS, raw)))
}

/**
 * Recorta los trazos del dibujo al instante exacto `progress` en [0..1],
 * interpolando linealmente el último segmento activo para un replay suave a 60/120 fps.
 */
export function sliceStrokesAtProgress(
  strokes: readonly DrawingStroke[],
  progress: number,
  precomputed?: DrawingMetrics
): DrawingStroke[] {
  const p = clampUnit(progress)
  if (p <= 0 || strokes.length === 0) return []
  if (p >= 1) return [...strokes]

  const metrics = precomputed ?? computeDrawingMetrics(strokes)
  if (metrics.totalLength <= 0) return [...strokes]

  const targetDist = p * metrics.totalLength
  const visible: DrawingStroke[] = []

  for (const metric of metrics.strokeMetrics) {
    if (targetDist <= metric.cumulativeStart) break

    const stroke = strokes[metric.strokeIndex]
    if (targetDist >= metric.cumulativeEnd || stroke.points.length <= 1) {
      visible.push(stroke)
      continue
    }

    const localTarget = targetDist - metric.cumulativeStart
    const partialPoints: DrawingPoint[] = [stroke.points[0]]
    let walked = 0

    for (let j = 0; j < metric.segmentLengths.length; j++) {
      const segLen = metric.segmentLengths[j]
      const nextPt = stroke.points[j + 1]

      if (walked + segLen <= localTarget) {
        partialPoints.push(nextPt)
        walked += segLen
      } else {
        const prevPt = stroke.points[j]
        const ratio = segLen > 1e-6 ? (localTarget - walked) / segLen : 1
        const ix = prevPt[0] + (nextPt[0] - prevPt[0]) * ratio
        const iy = prevPt[1] + (nextPt[1] - prevPt[1]) * ratio
        if (typeof prevPt[2] === 'number' || typeof nextPt[2] === 'number') {
          const p0 = prevPt[2] ?? 0.5
          const p1 = nextPt[2] ?? 0.5
          partialPoints.push([ix, iy, p0 + (p1 - p0) * ratio])
        } else {
          partialPoints.push([ix, iy])
        }
        break
      }
    }

    visible.push({
      ...stroke,
      points: partialPoints,
    })
    break
  }

  return visible
}

function getStrokePolygon(
  stroke: DrawingStroke,
  canvasWidth: number,
  canvasHeight: number,
  isLiveStroke: boolean
): number[][] {
  const scaledSize = Math.max(1.5, stroke.size * canvasWidth)
  let hasExplicitPressure = false
  const scaledPoints: number[][] = stroke.points.map((pt) => {
    if (typeof pt[2] === 'number') {
      hasExplicitPressure = true
      return [pt[0] * canvasWidth, pt[1] * canvasHeight, pt[2]]
    }
    return [pt[0] * canvasWidth, pt[1] * canvasHeight]
  })

  const isEraser = stroke.tool === 'eraser'
  const options: StrokeOptions = {
    size: isEraser ? scaledSize * 1.45 : scaledSize,
    thinning: isEraser ? 0.12 : 0.48,
    smoothing: 0.58,
    streamline: 0.52,
    simulatePressure: !hasExplicitPressure,
    last: !isLiveStroke,
    start: {
      cap: true,
      taper: isEraser ? 0 : Math.min(scaledSize * 0.65, 8),
    },
    end: {
      cap: true,
      taper: isEraser ? 0 : Math.min(scaledSize * 0.65, 8),
    },
  }

  return getStroke(scaledPoints, options)
}

function traceSmoothPolygon(ctx: CanvasRenderingContext2D, polygon: number[][]): void {
  const len = polygon.length
  if (len === 0) return

  if (len === 1) {
    ctx.beginPath()
    ctx.arc(polygon[0][0], polygon[0][1], 1, 0, Math.PI * 2)
    ctx.fill()
    return
  }

  ctx.beginPath()
  const firstMidX = (polygon[len - 1][0] + polygon[0][0]) * 0.5
  const firstMidY = (polygon[len - 1][1] + polygon[0][1]) * 0.5
  ctx.moveTo(firstMidX, firstMidY)

  for (let i = 0; i < len; i++) {
    const curr = polygon[i]
    const next = polygon[(i + 1) % len]
    const midX = (curr[0] + next[0]) * 0.5
    const midY = (curr[1] + next[1]) * 0.5
    ctx.quadraticCurveTo(curr[0], curr[1], midX, midY)
  }

  ctx.closePath()
  ctx.fill()
}

/**
 * Dibuja un único trazo vectorial en un contexto 2D usando `perfect-freehand`.
 * El borrador usa `destination-out` para preservar la transparencia del cristal.
 */
export function drawStrokeToContext(
  ctx: CanvasRenderingContext2D,
  stroke: DrawingStroke,
  canvasWidth: number,
  canvasHeight: number,
  isLiveStroke = false
): void {
  if (stroke.points.length === 0) return

  const polygon = getStrokePolygon(stroke, canvasWidth, canvasHeight, isLiveStroke)
  if (polygon.length === 0) return

  ctx.save()
  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = '#000000'
  } else {
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = stroke.color
  }
  traceSmoothPolygon(ctx, polygon)
  ctx.restore()
}

/**
 * Renderiza un dibujo completo (o parcial con `progress` en [0..1]) sobre un contexto 2D limpio.
 */
export function renderDrawingToContext(
  ctx: CanvasRenderingContext2D,
  strokes: readonly DrawingStroke[],
  canvasWidth: number,
  canvasHeight: number,
  progress = 1,
  precomputed?: DrawingMetrics
): void {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight)
  const visibleStrokes = progress >= 1 ? strokes : sliceStrokesAtProgress(strokes, progress, precomputed)

  for (let i = 0; i < visibleStrokes.length; i++) {
    const isActiveReplayTip = progress < 1 && i === visibleStrokes.length - 1
    drawStrokeToContext(ctx, visibleStrokes[i], canvasWidth, canvasHeight, isActiveReplayTip)
  }
}

/**
 * Rasteriza un `DrawingPayload` a PNG con fondo transparente (listo para stickers o compartir).
 */
export async function exportDrawingToPngBlob(
  payload: DrawingPayload,
  sizePx = 768
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const width = Math.max(64, Math.round(sizePx))
  const height = Math.max(64, Math.round(width / Math.max(0.5, payload.aspect_ratio || 1)))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  renderDrawingToContext(ctx, payload.strokes, width, height, 1)

  return await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png')
  })
}
