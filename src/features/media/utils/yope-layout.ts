import type { CutoutEdgeTouch } from '../cutout'

/** Tope de fotos más recientes procesadas en el collage 9:16 y SubjectCutoutProvider (protección de memoria iOS Safari) */
export const MAX_MONTHLY_COLLAGE_PHOTOS = 14

/** Tope óptimo de fotos por bloque continuo del mural (3–4 backdrop + 4–6 foreground) */
export const MAX_PHOTOS_PER_MURAL_BLOCK = 10

/** Relación de aspecto canónica del lienzo de un bloque del mural (aspect-[9/15]) */
export const MURAL_CANVAS_ASPECT_RATIO = 9 / 15

/** Margen superior mínimo (% del alto del lienzo) para siluetas frontales libres (evita cortar cabezas) */
export const FOREGROUND_SAFE_TOP_MARGIN_PCT = 7

export type YopeScalePreset = 'S' | 'M' | 'L'

export const YOPE_SCALE_PRESETS: Record<YopeScalePreset, number> = {
  S: 0.82,
  M: 1,
  L: 1.22,
}

export const YOPE_SCALE_CYCLE_ORDER: readonly YopeScalePreset[] = ['M', 'L', 'S']

export function getScalePresetLabel(scale?: number | null): YopeScalePreset {
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return 'M'
  if (scale <= 0.9) return 'S'
  if (scale >= 1.1) return 'L'
  return 'M'
}

export function getNextScalePreset(currentScale?: number | null): {
  preset: YopeScalePreset
  value: number
} {
  const current = getScalePresetLabel(currentScale)
  const idx = YOPE_SCALE_CYCLE_ORDER.indexOf(current)
  const nextPreset = YOPE_SCALE_CYCLE_ORDER[(idx + 1) % YOPE_SCALE_CYCLE_ORDER.length]!
  return {
    preset: nextPreset,
    value: YOPE_SCALE_PRESETS[nextPreset],
  }
}

export type YopeSlotScale = 'hero' | 'medium' | 'accent'
export type YopeLayerRole = 'backdrop' | 'foreground'
export type YopeSlotAnchor =
  | 'center'
  | 'top-center'
  | 'left-edge'
  | 'right-edge'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'

export interface YopeWallSlot {
  /** Centro horizontal en porcentaje (0–100) del lienzo edge-to-edge */
  cxPct: number
  /** Centro vertical en porcentaje (0–100) del área visual del mural */
  cyPct: number
  /** Ancho objetivo en porcentaje del ancho del lienzo */
  widthPct: number
  /** Alto objetivo en porcentaje del alto del área visual */
  maxHeightPct: number
  /** Rotación suave estilo collage editorial */
  angleDeg: number
  /** Orden de superposición (Painter's Algorithm: creciente de arriba hacia abajo, o elevación manual) */
  zOrder: number
  /** Jerarquía visual (hero, medium, accent) */
  scale: YopeSlotScale
  /** Capa del mural: tapiz base rectangular o silueta frontal */
  layer: YopeLayerRole
  /** Anclaje de borde para evitar cortes flotando al aire */
  anchor: YopeSlotAnchor
}

export interface YopePositionOffset {
  dxPct: number
  dyPct: number
}

export interface MonthlyWallLayoutPrefs {
  shuffleSeed: number
  /** Overrides manuales del usuario al tocar fotos: mediaKey -> 'silhouette' | 'full' */
  modeOverrides: Record<string, 'silhouette' | 'full'>
  /** Desplazamientos manuales en porcentaje del lienzo al arrastrar siluetas: mediaKey -> { dxPct, dyPct } */
  positionOffsets?: Record<string, YopePositionOffset>
  /** Elevación manual de profundidad tras arrastrar/seleccionar: mediaKey -> rango creciente */
  zOrderOverrides?: Record<string, number>
  /** Escala manual por silueta (ej. 0.82 = S, 1 = M, 1.22 = L): mediaKey -> multiplicador */
  scaleOverrides?: Record<string, number>
}

export interface YopePhotoMetaInput {
  id: string
  mediaKey: string
  hasSilhouette: boolean
  coverage?: number | null
  qualityScore?: number | null
  /** Relación de aspecto real del recorte/foto (width / height) */
  aspectRatio?: number | null
  touchesEdges?: CutoutEdgeTouch | null
}

export interface PlannedYopePlacement {
  id: string
  mediaKey: string
  layer: YopeLayerRole
  renderMode: 'silhouette' | 'full'
  slot: YopeWallSlot
}

export interface ForegroundCollisionStats {
  maxPairwiseOverlapRatio: number
  maxUpperThirdOverlapRatio: number
  hasUpperThirdOcclusion: boolean
}

function rotateArray<T>(items: T[], offset: number): T[] {
  if (items.length <= 1) return [...items]
  const n = items.length
  const shift = ((offset % n) + n) % n
  return [...items.slice(shift), ...items.slice(0, shift)]
}

/**
 * Número objetivo de piezas en tapiz base para cobertura 100% sin huecos:
 * - 1–3 fotos -> 0 (sobre Liquid Silk)
 * - 4–5 fotos -> 2 base + 2–3 frontales
 * - 6–10 fotos -> 4 base + 2–6 frontales (bloque óptimo de 8–10 fotos: 4 base + 4–6 frontales)
 * - 11–14 fotos -> 6 base + 5–8 frontales
 */
export function getTargetBackdropCount(photoCount: number): number {
  if (photoCount <= 3) return 0
  if (photoCount <= 5) return 2
  if (photoCount <= MAX_PHOTOS_PER_MURAL_BLOCK) return 4
  return 6
}

/**
 * Factor de escala adaptativa proporcional a `1 / √N` a partir de `N >= 6`
 * para evitar encimamiento agresivo cuando el bloque se llena (8–10+ fotos).
 */
export function computeAdaptiveDensityScale(totalPhotos: number): number {
  if (totalPhotos < 6) return 1
  return Math.max(0.58, Math.min(1, Math.sqrt(5.2 / totalPhotos)))
}

/**
 * Evalúa qué tan apta es una foto para estar en capa frontal (`foreground`).
 * Prioriza 0 bordes tocados + mayor `qualityScore`; sacrifica al `backdrop` primero
 * paisajes (`!hasSilhouette`), luego cortes superiores / 3+ bordes, luego 2 bordes y menor calidad.
 */
export function scoreForegroundSuitability(item: YopePhotoMetaInput): number {
  if (!item.hasSilhouette) return -100

  const e = item.touchesEdges
  const edgeCount = e
    ? Number(e.top) + Number(e.right) + Number(e.bottom) + Number(e.left)
    : 0
  const quality =
    typeof item.qualityScore === 'number' && Number.isFinite(item.qualityScore)
      ? Math.max(0, Math.min(1, item.qualityScore))
      : 0.65

  let edgeAdjust = 0.25 // 0 bordes tocados = silueta flotante más limpia
  if (e?.top || edgeCount >= 3) {
    edgeAdjust = -2.0
  } else if (edgeCount === 2) {
    edgeAdjust = -0.55
  } else if (edgeCount === 1) {
    edgeAdjust = -0.22
  }

  return Number((quality + edgeAdjust).toFixed(4))
}

/**
 * Ajusta las dimensiones porcentuales de un slot frontal a la relación de aspecto real
 * del recorte PNG (`width / height`), eliminando áreas muertas transparentes en el hitbox.
 */
export function fitSlotDimensionsToAspectRatio(
  widthPct: number,
  maxHeightPct: number,
  aspectRatio: number | null | undefined,
  canvasAspectRatio: number = MURAL_CANVAS_ASPECT_RATIO
): { widthPct: number; maxHeightPct: number } {
  if (
    typeof aspectRatio !== 'number' ||
    !Number.isFinite(aspectRatio) ||
    aspectRatio <= 0 ||
    canvasAspectRatio <= 0
  ) {
    return {
      widthPct: Number(widthPct.toFixed(2)),
      maxHeightPct: Number(maxHeightPct.toFixed(2)),
    }
  }

  const clampedAspect = Math.max(0.35, Math.min(2.8, aspectRatio))
  const boxVisualAspect = (widthPct * canvasAspectRatio) / Math.max(1, maxHeightPct)

  let fittedW = widthPct
  let fittedH = maxHeightPct

  if (boxVisualAspect > clampedAspect) {
    fittedW = (maxHeightPct * clampedAspect) / canvasAspectRatio
  } else {
    fittedH = (widthPct * canvasAspectRatio) / clampedAspect
  }

  return {
    widthPct: Number(Math.max(14, Math.min(92, fittedW)).toFixed(2)),
    maxHeightPct: Number(Math.max(12, Math.min(82, fittedH)).toFixed(2)),
  }
}

function applyManualScale(
  widthPct: number,
  maxHeightPct: number,
  scaleOverride?: number
): { widthPct: number; maxHeightPct: number } {
  if (typeof scaleOverride !== 'number' || !Number.isFinite(scaleOverride) || scaleOverride === 1) {
    return { widthPct, maxHeightPct }
  }
  const clampedScale = Math.max(0.65, Math.min(1.45, scaleOverride))
  let nextW = widthPct * clampedScale
  let nextH = maxHeightPct * clampedScale
  const overflowCap = Math.min(1, 90 / Math.max(1, nextW), 80 / Math.max(1, nextH))
  nextW *= overflowCap
  nextH *= overflowCap
  return {
    widthPct: Number(Math.max(12, nextW).toFixed(2)),
    maxHeightPct: Number(Math.max(10, nextH).toFixed(2)),
  }
}

/**
 * Slots de tapiz base rectangular que garantizan cobertura del 100% del lienzo
 * sin dejar huecos vacíos entre fotos.
 * Cuando `totalPhotos >= 6`, usa piezas compactas (30%–52% de ancho) en mosaico denso estilo Yope.
 */
function buildBackdropSlots(
  count: number,
  shuffleSeed: number,
  totalPhotos: number = count
): YopeWallSlot[] {
  if (count <= 0) return []

  const flip = shuffleSeed % 2 === 1 ? -1 : 1
  const denseMosaic = totalPhotos >= 6

  if (count === 1) {
    return [
      {
        cxPct: 50,
        cyPct: 50,
        widthPct: 108,
        maxHeightPct: 108,
        angleDeg: -1.2 * flip,
        zOrder: 1,
        scale: 'hero',
        layer: 'backdrop',
        anchor: 'center',
      },
    ]
  }

  if (count === 2) {
    return [
      {
        cxPct: 50,
        cyPct: 26,
        widthPct: 110,
        maxHeightPct: 58,
        angleDeg: -1.8 * flip,
        zOrder: 1,
        scale: 'hero',
        layer: 'backdrop',
        anchor: 'top-center',
      },
      {
        cxPct: 50,
        cyPct: 75,
        widthPct: 110,
        maxHeightPct: 58,
        angleDeg: 1.6 * flip,
        zOrder: 2,
        scale: 'hero',
        layer: 'backdrop',
        anchor: 'bottom-center',
      },
    ]
  }

  if (count === 3) {
    return [
      {
        cxPct: 25,
        cyPct: 26,
        widthPct: denseMosaic ? 52 : 62,
        maxHeightPct: 56,
        angleDeg: -2.0 * flip,
        zOrder: 1,
        scale: 'medium',
        layer: 'backdrop',
        anchor: 'left-edge',
      },
      {
        cxPct: 75,
        cyPct: 26,
        widthPct: denseMosaic ? 52 : 62,
        maxHeightPct: 56,
        angleDeg: 2.0 * flip,
        zOrder: 2,
        scale: 'medium',
        layer: 'backdrop',
        anchor: 'right-edge',
      },
      {
        cxPct: 50,
        cyPct: 76,
        widthPct: 108,
        maxHeightPct: 54,
        angleDeg: -1.4 * flip,
        zOrder: 3,
        scale: 'hero',
        layer: 'backdrop',
        anchor: 'bottom-center',
      },
    ]
  }

  if (count === 4) {
    // Mosaico 2×2 edge-to-edge: compacto (52% ancho) cuando el bloque tiene >= 6 fotos
    return denseMosaic
      ? [
          {
            cxPct: 25,
            cyPct: 25,
            widthPct: 52,
            maxHeightPct: 54,
            angleDeg: -2.0 * flip,
            zOrder: 1,
            scale: 'hero',
            layer: 'backdrop',
            anchor: 'left-edge',
          },
          {
            cxPct: 75,
            cyPct: 22,
            widthPct: 52,
            maxHeightPct: 48,
            angleDeg: 2.2 * flip,
            zOrder: 2,
            scale: 'medium',
            layer: 'backdrop',
            anchor: 'right-edge',
          },
          {
            cxPct: 25,
            cyPct: 76,
            widthPct: 52,
            maxHeightPct: 52,
            angleDeg: 1.8 * flip,
            zOrder: 3,
            scale: 'medium',
            layer: 'backdrop',
            anchor: 'bottom-left',
          },
          {
            cxPct: 75,
            cyPct: 73,
            widthPct: 52,
            maxHeightPct: 58,
            angleDeg: -1.8 * flip,
            zOrder: 4,
            scale: 'hero',
            layer: 'backdrop',
            anchor: 'bottom-right',
          },
        ]
      : [
          {
            cxPct: 26,
            cyPct: 28,
            widthPct: 68,
            maxHeightPct: 64,
            angleDeg: -3.2 * flip,
            zOrder: 1,
            scale: 'hero',
            layer: 'backdrop',
            anchor: 'left-edge',
          },
          {
            cxPct: 78,
            cyPct: 21,
            widthPct: 58,
            maxHeightPct: 52,
            angleDeg: 3.6 * flip,
            zOrder: 2,
            scale: 'medium',
            layer: 'backdrop',
            anchor: 'right-edge',
          },
          {
            cxPct: 23,
            cyPct: 77,
            widthPct: 60,
            maxHeightPct: 54,
            angleDeg: 2.8 * flip,
            zOrder: 3,
            scale: 'medium',
            layer: 'backdrop',
            anchor: 'bottom-left',
          },
          {
            cxPct: 74,
            cyPct: 72,
            widthPct: 68,
            maxHeightPct: 66,
            angleDeg: -2.6 * flip,
            zOrder: 4,
            scale: 'hero',
            layer: 'backdrop',
            anchor: 'bottom-right',
          },
        ]
  }

  const mirrorSlot = (slot: YopeWallSlot): YopeWallSlot => ({
    ...slot,
    cxPct: 100 - slot.cxPct,
    angleDeg: -slot.angleDeg,
    anchor:
      slot.anchor === 'left-edge'
        ? 'right-edge'
        : slot.anchor === 'right-edge'
          ? 'left-edge'
          : slot.anchor === 'bottom-left'
            ? 'bottom-right'
            : slot.anchor === 'bottom-right'
              ? 'bottom-left'
              : slot.anchor,
  })

  if (count === 5) {
    // Retícula asimétrica edge-to-edge (2 izq + 3 der) sin rectángulos flotando en el centro
    const base5: YopeWallSlot[] = [
      { cxPct: 25, cyPct: 26, widthPct: 52, maxHeightPct: 56, angleDeg: -1.6, zOrder: 1, scale: 'hero', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 17, widthPct: 52, maxHeightPct: 37, angleDeg: 1.6, zOrder: 2, scale: 'medium', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 75, cyPct: 50, widthPct: 51, maxHeightPct: 34, angleDeg: -1.5, zOrder: 3, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 77, widthPct: 52, maxHeightPct: 50, angleDeg: 1.5, zOrder: 4, scale: 'medium', layer: 'backdrop', anchor: 'bottom-left' },
      { cxPct: 75, cyPct: 83, widthPct: 52, maxHeightPct: 38, angleDeg: 1.4, zOrder: 5, scale: 'medium', layer: 'backdrop', anchor: 'bottom-right' },
    ]
    return flip === -1 ? base5.map(mirrorSlot) : base5
  }

  // 6+ fotos de fondo: retícula asimétrica edge-to-edge (2×3 / 2×4 / 2×N) sin piezas flotantes centrales
  const variant = ((shuffleSeed % 4) + 4) % 4

  if (count === 6) {
    // Plantilla A (2×3 asimétrica edge-to-edge, 6 tamaños únicos, anchos 51%–52%, cobertura 100%)
    const templateA: YopeWallSlot[] = [
      { cxPct: 25, cyPct: 21, widthPct: 52, maxHeightPct: 45, angleDeg: -1.6, zOrder: 1, scale: 'hero', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 16, widthPct: 52, maxHeightPct: 35, angleDeg: 1.6, zOrder: 2, scale: 'medium', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 75, cyPct: 48, widthPct: 51, maxHeightPct: 33, angleDeg: -1.5, zOrder: 3, scale: 'medium', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 55, widthPct: 51, maxHeightPct: 28, angleDeg: 1.5, zOrder: 4, scale: 'accent', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 81, widthPct: 52, maxHeightPct: 42, angleDeg: 1.4, zOrder: 5, scale: 'hero', layer: 'backdrop', anchor: 'bottom-right' },
      { cxPct: 25, cyPct: 84, widthPct: 52, maxHeightPct: 36, angleDeg: -1.4, zOrder: 6, scale: 'medium', layer: 'backdrop', anchor: 'bottom-left' },
    ]

    // Plantilla B (2×3 ritmo alterno edge-to-edge, 6 tamaños únicos, anchos 50%–52%, cobertura 100%)
    const templateB: YopeWallSlot[] = [
      { cxPct: 24, cyPct: 17, widthPct: 50, maxHeightPct: 37, angleDeg: -1.5, zOrder: 1, scale: 'medium', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 23, widthPct: 52, maxHeightPct: 49, angleDeg: 1.5, zOrder: 2, scale: 'hero', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 24, cyPct: 52, widthPct: 51, maxHeightPct: 39, angleDeg: 1.4, zOrder: 3, scale: 'hero', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 60, widthPct: 52, maxHeightPct: 30, angleDeg: -1.6, zOrder: 4, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 24, cyPct: 85, widthPct: 50, maxHeightPct: 33, angleDeg: -1.6, zOrder: 5, scale: 'accent', layer: 'backdrop', anchor: 'bottom-left' },
      { cxPct: 75, cyPct: 86, widthPct: 52, maxHeightPct: 31, angleDeg: 1.4, zOrder: 6, scale: 'medium', layer: 'backdrop', anchor: 'bottom-right' },
    ]

    return variant === 0
      ? templateA
      : variant === 1
        ? templateA.map(mirrorSlot)
        : variant === 2
          ? templateB
          : templateB.map(mirrorSlot)
  }

  if (count === 7) {
    // Retícula asimétrica 3 izq + 4 der edge-to-edge (cero piezas flotantes centrales)
    const base7: YopeWallSlot[] = [
      { cxPct: 75, cyPct: 13, widthPct: 52, maxHeightPct: 29, angleDeg: 1.5, zOrder: 1, scale: 'medium', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 18, widthPct: 52, maxHeightPct: 39, angleDeg: -1.6, zOrder: 2, scale: 'hero', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 38, widthPct: 51, maxHeightPct: 27, angleDeg: -1.4, zOrder: 3, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 51, widthPct: 51, maxHeightPct: 35, angleDeg: 1.4, zOrder: 4, scale: 'medium', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 63, widthPct: 52, maxHeightPct: 28, angleDeg: 1.6, zOrder: 5, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 84, widthPct: 52, maxHeightPct: 36, angleDeg: -1.5, zOrder: 6, scale: 'hero', layer: 'backdrop', anchor: 'bottom-left' },
      { cxPct: 75, cyPct: 87, widthPct: 51, maxHeightPct: 29, angleDeg: -1.4, zOrder: 7, scale: 'medium', layer: 'backdrop', anchor: 'bottom-right' },
    ]
    return flip === -1 ? base7.map(mirrorSlot) : base7
  }

  if (count === 8) {
    // Retícula asimétrica 2×4 edge-to-edge (cero piezas flotantes centrales)
    const template8A: YopeWallSlot[] = [
      { cxPct: 75, cyPct: 12, widthPct: 51, maxHeightPct: 27, angleDeg: 1.5, zOrder: 1, scale: 'medium', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 14, widthPct: 52, maxHeightPct: 31, angleDeg: -1.5, zOrder: 2, scale: 'hero', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 36, widthPct: 52, maxHeightPct: 26, angleDeg: -1.4, zOrder: 3, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 41, widthPct: 51, maxHeightPct: 28, angleDeg: 1.4, zOrder: 4, scale: 'medium', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 62, widthPct: 51, maxHeightPct: 30, angleDeg: 1.6, zOrder: 5, scale: 'hero', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 65, widthPct: 52, maxHeightPct: 25, angleDeg: -1.6, zOrder: 6, scale: 'accent', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 25, cyPct: 88, widthPct: 51, maxHeightPct: 27, angleDeg: 1.4, zOrder: 7, scale: 'medium', layer: 'backdrop', anchor: 'bottom-left' },
      { cxPct: 75, cyPct: 88, widthPct: 52, maxHeightPct: 28, angleDeg: -1.4, zOrder: 8, scale: 'medium', layer: 'backdrop', anchor: 'bottom-right' },
    ]
    const template8B: YopeWallSlot[] = [
      { cxPct: 25, cyPct: 13, widthPct: 52, maxHeightPct: 29, angleDeg: -1.4, zOrder: 1, scale: 'medium', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 16, widthPct: 51, maxHeightPct: 34, angleDeg: 1.5, zOrder: 2, scale: 'hero', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 39, widthPct: 51, maxHeightPct: 29, angleDeg: 1.5, zOrder: 3, scale: 'medium', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 45, widthPct: 52, maxHeightPct: 28, angleDeg: -1.4, zOrder: 4, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 64, widthPct: 52, maxHeightPct: 26, angleDeg: -1.5, zOrder: 5, scale: 'accent', layer: 'backdrop', anchor: 'left-edge' },
      { cxPct: 75, cyPct: 69, widthPct: 51, maxHeightPct: 25, angleDeg: 1.6, zOrder: 6, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
      { cxPct: 25, cyPct: 88, widthPct: 51, maxHeightPct: 28, angleDeg: 1.4, zOrder: 7, scale: 'hero', layer: 'backdrop', anchor: 'bottom-left' },
      { cxPct: 75, cyPct: 89, widthPct: 52, maxHeightPct: 26, angleDeg: -1.5, zOrder: 8, scale: 'medium', layer: 'backdrop', anchor: 'bottom-right' },
    ]
    return variant === 0
      ? template8A
      : variant === 1
        ? template8A.map(mirrorSlot)
        : variant === 2
          ? template8B
          : template8B.map(mirrorSlot)
  }

  // 9–14 fotos en backdrop (si el usuario alterna casi todo a "completa"): retícula 2×N escalonada edge-to-edge
  const leftRows = Math.ceil(count / 2)
  const rightRows = Math.floor(count / 2)
  const dynamicSlots: YopeWallSlot[] = []

  const buildColumn = (col: 'left' | 'right', rows: number) => {
    const cxPct = col === 'left' ? 25 : 75
    const weights = Array.from({ length: rows }, (_, r) => {
      const wave = ((r + (col === 'right' ? 1 : 0)) % 3) * 0.14
      return 0.9 + wave
    })
    const weightSum = weights.reduce((acc, w) => acc + w, 0)
    let cursorY = 0
    for (let r = 0; r < rows; r++) {
      const span = (weights[r]! / weightSum) * 100
      const cyPct = Number((cursorY + span / 2).toFixed(2))
      const maxHeightPct = Number(Math.min(44, span + 3).toFixed(2))
      cursorY += span
      const isLast = r === rows - 1
      const anchor: YopeSlotAnchor =
        col === 'left'
          ? isLast
            ? 'bottom-left'
            : 'left-edge'
          : isLast
            ? 'bottom-right'
            : 'right-edge'
      dynamicSlots.push({
        cxPct,
        cyPct,
        widthPct: r % 2 === 0 ? 52 : 51,
        maxHeightPct,
        angleDeg: ((r + (col === 'left' ? 0 : 1)) % 2 === 0 ? -1.4 : 1.4),
        zOrder: 1,
        scale: span >= 26 ? 'hero' : span >= 20 ? 'medium' : 'accent',
        layer: 'backdrop',
        anchor,
      })
    }
  }

  buildColumn('left', leftRows)
  buildColumn('right', rightRows)

  const oriented = flip === -1 ? dynamicSlots.map(mirrorSlot) : dynamicSlots
  return oriented
    .sort((a, b) => a.cyPct - b.cyPct)
    .map((slot, idx) => ({ ...slot, zOrder: idx + 1 }))
}

/**
 * Slots frontales de siluetas recortadas con partición por celdas escalonadas y escala adaptativa
 * proporcional a `1 / √N` a partir de `N >= 6`, protegiendo rostros y anclando cortes rectos.
 */
function buildForegroundSlots(
  count: number,
  shuffleSeed: number,
  totalPhotos: number = count
): YopeWallSlot[] {
  if (count <= 0) return []

  const mirror = shuffleSeed % 2 === 1
  const densityScale = computeAdaptiveDensityScale(totalPhotos)

  const transformSlot = (slot: YopeWallSlot): YopeWallSlot => {
    const scaledWidth = Math.max(22, Number((slot.widthPct * densityScale).toFixed(2)))
    const scaledHeight = Math.max(18, Number((slot.maxHeightPct * densityScale).toFixed(2)))
    if (!mirror) {
      return {
        ...slot,
        widthPct: scaledWidth,
        maxHeightPct: scaledHeight,
      }
    }
    const flippedAnchor: YopeSlotAnchor =
      slot.anchor === 'left-edge'
        ? 'right-edge'
        : slot.anchor === 'right-edge'
          ? 'left-edge'
          : slot.anchor === 'bottom-left'
            ? 'bottom-right'
            : slot.anchor === 'bottom-right'
              ? 'bottom-left'
              : slot.anchor
    return {
      ...slot,
      cxPct: 100 - slot.cxPct,
      widthPct: scaledWidth,
      maxHeightPct: scaledHeight,
      angleDeg: -slot.angleDeg,
      anchor: flippedAnchor,
    }
  }

  let templates: YopeWallSlot[]

  if (count === 1) {
    templates = [
      { cxPct: 50, cyPct: 78, widthPct: 68, maxHeightPct: 50, angleDeg: -1.5, zOrder: 20, scale: 'hero', layer: 'foreground', anchor: 'bottom-center' },
    ]
  } else if (count === 2) {
    templates = [
      { cxPct: 48, cyPct: 32, widthPct: 52, maxHeightPct: 40, angleDeg: -2.4, zOrder: 20, scale: 'medium', layer: 'foreground', anchor: 'top-center' },
      { cxPct: 54, cyPct: 79, widthPct: 64, maxHeightPct: 44, angleDeg: 1.8, zOrder: 21, scale: 'hero', layer: 'foreground', anchor: 'bottom-center' },
    ]
  } else if (count === 3) {
    templates = [
      { cxPct: 50, cyPct: 25, widthPct: 46, maxHeightPct: 34, angleDeg: -2.2, zOrder: 20, scale: 'medium', layer: 'foreground', anchor: 'top-center' },
      { cxPct: 82, cyPct: 55, widthPct: 44, maxHeightPct: 34, angleDeg: -3.0, zOrder: 21, scale: 'accent', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 32, cyPct: 81, widthPct: 62, maxHeightPct: 42, angleDeg: 1.4, zOrder: 22, scale: 'hero', layer: 'foreground', anchor: 'bottom-left' },
    ]
  } else if (count === 4) {
    templates = [
      { cxPct: 50, cyPct: 23, widthPct: 44, maxHeightPct: 30, angleDeg: -2.0, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'top-center' },
      { cxPct: 20, cyPct: 50, widthPct: 46, maxHeightPct: 34, angleDeg: 2.6, zOrder: 21, scale: 'medium', layer: 'foreground', anchor: 'left-edge' },
      { cxPct: 82, cyPct: 53, widthPct: 46, maxHeightPct: 34, angleDeg: -2.8, zOrder: 22, scale: 'medium', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 50, cyPct: 83, widthPct: 62, maxHeightPct: 40, angleDeg: -1.4, zOrder: 23, scale: 'hero', layer: 'foreground', anchor: 'bottom-center' },
    ]
  } else if (count === 5) {
    templates = [
      { cxPct: 26, cyPct: 22, widthPct: 42, maxHeightPct: 28, angleDeg: -2.2, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'top-center' },
      { cxPct: 76, cyPct: 23, widthPct: 42, maxHeightPct: 28, angleDeg: 2.4, zOrder: 21, scale: 'accent', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 48, cyPct: 52, widthPct: 50, maxHeightPct: 34, angleDeg: 1.4, zOrder: 22, scale: 'hero', layer: 'foreground', anchor: 'center' },
      { cxPct: 22, cyPct: 82, widthPct: 48, maxHeightPct: 36, angleDeg: 2.0, zOrder: 23, scale: 'medium', layer: 'foreground', anchor: 'bottom-left' },
      { cxPct: 74, cyPct: 83, widthPct: 54, maxHeightPct: 38, angleDeg: -1.6, zOrder: 24, scale: 'hero', layer: 'foreground', anchor: 'bottom-right' },
    ]
  } else {
    // 6+ siluetas frontales: partición limpia en celdas 3×3 escalonadas con margen superior seguro (>= 7%)
    const baseGrid: YopeWallSlot[] = [
      // Fila superior (protegiendo cabezas contra el borde superior)
      { cxPct: 50, cyPct: 21, widthPct: 42, maxHeightPct: 26, angleDeg: -1.8, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'top-center' },
      // Fila media (izq, centro, der)
      { cxPct: 19, cyPct: 47, widthPct: 44, maxHeightPct: 31, angleDeg: 2.6, zOrder: 21, scale: 'medium', layer: 'foreground', anchor: 'left-edge' },
      { cxPct: 52, cyPct: 51, widthPct: 48, maxHeightPct: 33, angleDeg: -1.5, zOrder: 22, scale: 'hero', layer: 'foreground', anchor: 'center' },
      { cxPct: 83, cyPct: 49, widthPct: 42, maxHeightPct: 31, angleDeg: -2.8, zOrder: 23, scale: 'accent', layer: 'foreground', anchor: 'right-edge' },
      // Fila inferior (izq, der)
      { cxPct: 24, cyPct: 83, widthPct: 48, maxHeightPct: 35, angleDeg: 2.0, zOrder: 24, scale: 'medium', layer: 'foreground', anchor: 'bottom-left' },
      { cxPct: 74, cyPct: 84, widthPct: 54, maxHeightPct: 36, angleDeg: -1.4, zOrder: 25, scale: 'hero', layer: 'foreground', anchor: 'bottom-right' },
      // Extras bien repartidos para 7–14 siluetas (si el usuario activa todo en silueta)
      { cxPct: 82, cyPct: 22, widthPct: 38, maxHeightPct: 26, angleDeg: 2.8, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 18, cyPct: 22, widthPct: 38, maxHeightPct: 26, angleDeg: -2.8, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'left-edge' },
      { cxPct: 50, cyPct: 83, widthPct: 42, maxHeightPct: 31, angleDeg: 1.5, zOrder: 25, scale: 'medium', layer: 'foreground', anchor: 'bottom-center' },
      { cxPct: 19, cyPct: 66, widthPct: 38, maxHeightPct: 27, angleDeg: -2.2, zOrder: 23, scale: 'accent', layer: 'foreground', anchor: 'left-edge' },
      { cxPct: 82, cyPct: 67, widthPct: 38, maxHeightPct: 27, angleDeg: 2.2, zOrder: 23, scale: 'accent', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 50, cyPct: 67, widthPct: 40, maxHeightPct: 27, angleDeg: -1.6, zOrder: 24, scale: 'accent', layer: 'foreground', anchor: 'center' },
      { cxPct: 34, cyPct: 35, widthPct: 36, maxHeightPct: 25, angleDeg: -2.2, zOrder: 21, scale: 'accent', layer: 'foreground', anchor: 'center' },
      { cxPct: 67, cyPct: 36, widthPct: 36, maxHeightPct: 25, angleDeg: 2.4, zOrder: 21, scale: 'accent', layer: 'foreground', anchor: 'center' },
    ]
    templates = baseGrid.slice(0, count)
  }

  return templates.map(transformSlot)
}

function scoreForegroundMatch(
  item: YopePhotoMetaInput,
  slot: YopeWallSlot,
  itemIndex: number,
  shuffleSeed: number
): number {
  const edges = item.touchesEdges
  let score = 0

  if (edges) {
    const rightOnly = edges.right && !edges.left
    const leftOnly = edges.left && !edges.right
    const freeFloating = !edges.bottom && !edges.left && !edges.right && !edges.top

    if (rightOnly && slot.anchor === 'right-edge') score += 12
    if (rightOnly && slot.anchor === 'left-edge') score -= 6

    if (leftOnly && slot.anchor === 'left-edge') score += 12
    if (leftOnly && slot.anchor === 'right-edge') score -= 6

    if (edges.top && !edges.bottom) {
      if (slot.anchor === 'top-center') score += 12
      else if (slot.anchor.startsWith('bottom')) score -= 6
    }

    if (edges.bottom) {
      if (slot.anchor.startsWith('bottom')) score += 10
      else if (slot.anchor === 'center') score += 5
      else if (slot.anchor === 'top-center') score -= 4
    }

    if (freeFloating) {
      if (slot.anchor === 'top-center') score += 8
      else if (slot.anchor === 'center') score += 5
    }
  }

  // Las siluetas más limpias (mayor qualityScore) reciben preferencia en slots protagonistas (hero/center)
  if (typeof item.qualityScore === 'number' && Number.isFinite(item.qualityScore)) {
    if (slot.scale === 'hero') score += item.qualityScore * 3.5
    else if (slot.scale === 'medium') score += item.qualityScore * 1.5
  }

  // Ligero desempate determinista para que "Reordenar" varíe la ubicación sin romper el anclaje
  score += ((itemIndex + shuffleSeed * 3) % 5) * 0.25
  return score
}

interface RelaxNode {
  item: YopePhotoMetaInput
  slot: YopeWallSlot
  cx: number
  cy: number
  w: number
  h: number
  canMoveX: boolean
  canMoveY: boolean
  minCx: number
  maxCx: number
  minCy: number
  maxCy: number
}

const COLLISION_RELAXATION_ITERATIONS = 10
const TARGET_MAX_GENERAL_OVERLAP = 0.14
const FACE_ZONE_HEIGHT_RATIO = 1 / 3
const FACE_PROTECTION_WEIGHT = 2.0

/**
 * Ejecuta 10 iteraciones ligeras de relajación anti-colisión sobre siluetas frontales:
 * - Respeta límites del lienzo y anclajes de borde (`bottom`, `left-edge`, `right-edge`).
 * - Protege con peso doble (`2x`) el tercio superior (zona de rostros) para que ninguna silueta
 *   tape la cara de otra.
 * - Acota el solapamiento general entre siluetas al rango objetivo (~15–20%).
 */
function relaxForegroundPairs(
  pairs: Array<{ item: YopePhotoMetaInput; slot: YopeWallSlot }>
): Array<{ item: YopePhotoMetaInput; slot: YopeWallSlot }> {
  if (pairs.length === 0) return pairs

  const nodes: RelaxNode[] = pairs.map(({ item, slot }) => {
    const w = slot.widthPct
    const h = slot.maxHeightPct
    const touchesTop = Boolean(item.touchesEdges?.top)
    const touchesBottom = Boolean(item.touchesEdges?.bottom)
    const touchesLeft = Boolean(item.touchesEdges?.left)
    const touchesRight = Boolean(item.touchesEdges?.right)

    const pinnedTop = slot.anchor === 'top-center' && touchesTop && !touchesBottom
    const pinnedBottom = slot.anchor.startsWith('bottom') && touchesBottom
    const pinnedLeft = slot.anchor === 'left-edge' && touchesLeft && !touchesRight
    const pinnedRight = slot.anchor === 'right-edge' && touchesRight && !touchesLeft

    const minCx = Math.min(50, w / 2 + 2)
    const maxCx = Math.max(50, 100 - w / 2 - 2)
    // Margen superior seguro (>= 7%) para siluetas libres evitando rebanar cabezas contra el borde superior
    const minCy = pinnedTop
      ? Math.min(50, h / 2)
      : Math.min(50, h / 2 + FOREGROUND_SAFE_TOP_MARGIN_PCT)
    const maxCy = Math.max(50, 100 - h / 2 - 2)

    let cx = Math.max(minCx, Math.min(maxCx, slot.cxPct))
    let cy = Math.max(minCy, Math.min(maxCy, slot.cyPct))

    if (pinnedTop) {
      cy = Math.min(maxCy, h / 2)
    } else if (pinnedBottom) {
      cy = Math.max(minCy, 100 - h / 2)
    }
    if (pinnedLeft) {
      cx = Math.min(maxCx, w / 2)
    } else if (pinnedRight) {
      cx = Math.max(minCx, 100 - w / 2)
    }

    return {
      item,
      slot,
      cx,
      cy,
      w,
      h,
      canMoveX: !pinnedLeft && !pinnedRight,
      canMoveY: !pinnedBottom && !pinnedTop,
      minCx,
      maxCx,
      minCy,
      maxCy,
    }
  })

  if (nodes.length <= 1) {
    return nodes.map((n) => ({
      item: n.item,
      slot: {
        ...n.slot,
        cxPct: Number(n.cx.toFixed(2)),
        cyPct: Number(n.cy.toFixed(2)),
      },
    }))
  }

  for (let iter = 0; iter < COLLISION_RELAXATION_ITERATIONS; iter++) {
    const fx = new Array<number>(nodes.length).fill(0)
    const fy = new Array<number>(nodes.length).fill(0)
    let hadPush = false

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]!
      const ax1 = a.cx - a.w / 2
      const ax2 = a.cx + a.w / 2
      const ay1 = a.cy - a.h / 2
      const ay2 = a.cy + a.h / 2
      const aFaceY2 = ay1 + a.h * FACE_ZONE_HEIGHT_RATIO
      const areaA = Math.max(1, a.w * a.h)

      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]!
        const bx1 = b.cx - b.w / 2
        const bx2 = b.cx + b.w / 2
        const by1 = b.cy - b.h / 2
        const by2 = b.cy + b.h / 2
        const bFaceY2 = by1 + b.h * FACE_ZONE_HEIGHT_RATIO
        const areaB = Math.max(1, b.w * b.h)

        const ox = Math.min(ax2, bx2) - Math.max(ax1, bx1)
        const oy = Math.min(ay2, by2) - Math.max(ay1, by1)
        if (ox <= 0 || oy <= 0) continue

        const overlapRatio = (ox * oy) / Math.min(areaA, areaB)

        // Verificar invasión del tercio superior (zona habitual de rostros) en cualquiera de ambas piezas
        const faceAOx = Math.min(ax2, bx2) - Math.max(ax1, bx1)
        const faceAOy = Math.min(aFaceY2, by2) - Math.max(ay1, by1)
        const faceBOy = Math.min(bFaceY2, ay2) - Math.max(by1, ay1)
        const hasFaceConflictA = faceAOx > 0 && faceAOy > 0
        const hasFaceConflictB = faceAOx > 0 && faceBOy > 0
        const hasFaceConflict = hasFaceConflictA || hasFaceConflictB

        if (!hasFaceConflict && overlapRatio <= TARGET_MAX_GENERAL_OVERLAP) {
          continue
        }

        const weight = hasFaceConflict ? FACE_PROTECTION_WEIGHT : 1.0
        const excessFactor = hasFaceConflict
          ? 1.0
          : Math.max(0.25, (overlapRatio - 0.11) / Math.max(0.01, overlapRatio))

        const targetOx = hasFaceConflict ? ox + 1.5 : ox * excessFactor + 0.8
        const faceOyNeeded = Math.max(
          hasFaceConflictA ? faceAOy : 0,
          hasFaceConflictB ? faceBOy : 0
        )
        const targetOy = hasFaceConflict
          ? Math.min(oy, faceOyNeeded) + 1.5
          : oy * excessFactor + 0.8

        const dx = b.cx - a.cx
        const dy = b.cy - a.cy
        const dirX = Math.abs(dx) > 0.25 ? Math.sign(dx) : (i + j) % 2 === 0 ? 1 : -1
        const dirY = Math.abs(dy) > 0.25 ? Math.sign(dy) : i < j ? 1 : -1

        const pairCanMoveX = a.canMoveX || b.canMoveX
        const pairCanMoveY = a.canMoveY || b.canMoveY

        let pushX = 0
        let pushY = 0

        if (pairCanMoveX && !pairCanMoveY) {
          pushX = dirX * targetOx * 0.72 * weight
        } else if (!pairCanMoveX && pairCanMoveY) {
          pushY = dirY * targetOy * 0.72 * weight
        } else if (pairCanMoveX && pairCanMoveY) {
          const normX = targetOx / Math.max(1, Math.min(a.w, b.w))
          const normY = targetOy / Math.max(1, Math.min(a.h, b.h))
          if (normX <= normY) {
            pushX = dirX * targetOx * 0.68 * weight
            pushY = dirY * targetOy * 0.28 * weight
          } else {
            pushY = dirY * targetOy * 0.68 * weight
            pushX = dirX * targetOx * 0.28 * weight
          }
        }

        if (pushX !== 0) {
          hadPush = true
          if (a.canMoveX && b.canMoveX) {
            fx[i]! -= pushX * 0.5
            fx[j]! += pushX * 0.5
          } else if (a.canMoveX) {
            fx[i]! -= pushX
          } else if (b.canMoveX) {
            fx[j]! += pushX
          }
        }

        if (pushY !== 0) {
          hadPush = true
          if (a.canMoveY && b.canMoveY) {
            fy[i]! -= pushY * 0.5
            fy[j]! += pushY * 0.5
          } else if (a.canMoveY) {
            fy[i]! -= pushY
          } else if (b.canMoveY) {
            fy[j]! += pushY
          }
        }
      }
    }

    if (!hadPush) break

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]!
      const stepX = Math.max(-10, Math.min(10, fx[i]! * 0.55))
      const stepY = Math.max(-10, Math.min(10, fy[i]! * 0.55))
      if (n.canMoveX) {
        n.cx = Math.max(n.minCx, Math.min(n.maxCx, n.cx + stepX))
      }
      if (n.canMoveY) {
        n.cy = Math.max(n.minCy, Math.min(n.maxCy, n.cy + stepY))
      }
    }
  }

  return nodes.map((n) => ({
    item: n.item,
    slot: {
      ...n.slot,
      cxPct: Number(n.cx.toFixed(2)),
      cyPct: Number(n.cy.toFixed(2)),
    },
  }))
}

/**
 * Calcula métricas de solapamiento entre siluetas frontales (útil para verificación de calidad y tests).
 */
export function computeForegroundCollisionStats(
  placements: PlannedYopePlacement[]
): ForegroundCollisionStats {
  const fgs = placements.filter((p) => p.layer === 'foreground')
  let maxPairwiseOverlapRatio = 0
  let maxUpperThirdOverlapRatio = 0

  for (let i = 0; i < fgs.length; i++) {
    const a = fgs[i]!.slot
    const ax1 = a.cxPct - a.widthPct / 2
    const ax2 = a.cxPct + a.widthPct / 2
    const ay1 = a.cyPct - a.maxHeightPct / 2
    const ay2 = a.cyPct + a.maxHeightPct / 2
    const areaA = Math.max(1, a.widthPct * a.maxHeightPct)
    const aFaceY2 = ay1 + a.maxHeightPct * FACE_ZONE_HEIGHT_RATIO
    const aFaceArea = Math.max(1, a.widthPct * (a.maxHeightPct * FACE_ZONE_HEIGHT_RATIO))

    for (let j = i + 1; j < fgs.length; j++) {
      const b = fgs[j]!.slot
      const bx1 = b.cxPct - b.widthPct / 2
      const bx2 = b.cxPct + b.widthPct / 2
      const by1 = b.cyPct - b.maxHeightPct / 2
      const by2 = b.cyPct + b.maxHeightPct / 2
      const areaB = Math.max(1, b.widthPct * b.maxHeightPct)
      const bFaceY2 = by1 + b.maxHeightPct * FACE_ZONE_HEIGHT_RATIO
      const bFaceArea = Math.max(1, b.widthPct * (b.maxHeightPct * FACE_ZONE_HEIGHT_RATIO))

      const ox = Math.min(ax2, bx2) - Math.max(ax1, bx1)
      const oy = Math.min(ay2, by2) - Math.max(ay1, by1)
      if (ox <= 0 || oy <= 0) continue

      const pairRatio = (ox * oy) / Math.min(areaA, areaB)
      if (pairRatio > maxPairwiseOverlapRatio) {
        maxPairwiseOverlapRatio = pairRatio
      }

      // Evaluar si la pieza de mayor zOrder invade el tercio superior de la pieza detrás
      if (b.zOrder > a.zOrder) {
        const fOy = Math.min(aFaceY2, by2) - Math.max(ay1, by1)
        if (fOy > 0) {
          const faceRatio = (ox * fOy) / aFaceArea
          if (faceRatio > maxUpperThirdOverlapRatio) {
            maxUpperThirdOverlapRatio = faceRatio
          }
        }
      } else if (a.zOrder > b.zOrder) {
        const fOy = Math.min(bFaceY2, ay2) - Math.max(by1, ay1)
        if (fOy > 0) {
          const faceRatio = (ox * fOy) / bFaceArea
          if (faceRatio > maxUpperThirdOverlapRatio) {
            maxUpperThirdOverlapRatio = faceRatio
          }
        }
      }
    }
  }

  return {
    maxPairwiseOverlapRatio: Number(maxPairwiseOverlapRatio.toFixed(4)),
    maxUpperThirdOverlapRatio: Number(maxUpperThirdOverlapRatio.toFixed(4)),
    hasUpperThirdOcclusion: maxUpperThirdOverlapRatio > 0.05,
  }
}

export interface BalancedModeToggleResult {
  modeOverrides: Record<string, 'silhouette' | 'full'>
  promotedMediaKey: string | null
  demotedMediaKey: string | null
}

/**
 * Swap inteligente de equilibrio al alternar una foto entre silueta frontal y tapiz base:
 * - Al bajar una silueta frontal a `full` (`backdrop`), promueve automáticamente al frente
 *   la mejor silueta guardada en `backdrop` (0 bordes + mayor `qualityScore`).
 * - Al subir una foto del fondo a `silhouette`, baja al fondo la silueta frontal más cortada
 *   o de menor `qualityScore` cuando se requiere mantener el tapiz base cubierto sin huecos.
 */
export function computeBalancedModeToggle(params: {
  items: YopePhotoMetaInput[]
  currentPlacements: PlannedYopePlacement[]
  currentOverrides: Record<string, 'silhouette' | 'full'>
  targetMediaKey: string
  currentMode: 'silhouette' | 'full'
}): BalancedModeToggleResult {
  const { items, currentPlacements, currentOverrides, targetMediaKey, currentMode } = params
  const nextMode: 'silhouette' | 'full' = currentMode === 'silhouette' ? 'full' : 'silhouette'
  const nextOverrides: Record<string, 'silhouette' | 'full'> = {
    ...currentOverrides,
    [targetMediaKey]: nextMode,
  }

  if (items.length <= 3) {
    return {
      modeOverrides: nextOverrides,
      promotedMediaKey: nextMode === 'silhouette' ? targetMediaKey : null,
      demotedMediaKey: nextMode === 'full' ? targetMediaKey : null,
    }
  }

  const itemByKey = new Map(items.map((item) => [item.mediaKey, item]))

  if (nextMode === 'full') {
    // Bajar silueta frontal a backdrop -> promover la mejor silueta disponible en backdrop
    const backdropSilhouetteCandidates = currentPlacements
      .filter((p) => p.layer === 'backdrop' && p.mediaKey !== targetMediaKey)
      .map((p) => itemByKey.get(p.mediaKey))
      .filter((item): item is YopePhotoMetaInput => Boolean(item && item.hasSilhouette))

    if (backdropSilhouetteCandidates.length > 0) {
      backdropSilhouetteCandidates.sort(
        (a, b) => scoreForegroundSuitability(b) - scoreForegroundSuitability(a)
      )
      const best = backdropSilhouetteCandidates[0]!
      nextOverrides[best.mediaKey] = 'silhouette'
      return {
        modeOverrides: nextOverrides,
        promotedMediaKey: best.mediaKey,
        demotedMediaKey: targetMediaKey,
      }
    }

    return {
      modeOverrides: nextOverrides,
      promotedMediaKey: null,
      demotedMediaKey: targetMediaKey,
    }
  }

  // Subir foto de backdrop a foreground -> si el tapiz quedaría debajo del objetivo, bajar la silueta frontal menos apta
  const targetBackdropCount = getTargetBackdropCount(items.length)
  const currentBackdropCount = currentPlacements.filter((p) => p.layer === 'backdrop').length

  if (currentBackdropCount - 1 < targetBackdropCount) {
    const foregroundCandidates = currentPlacements
      .filter((p) => p.layer === 'foreground' && p.mediaKey !== targetMediaKey)
      .map((p) => itemByKey.get(p.mediaKey))
      .filter((item): item is YopePhotoMetaInput => Boolean(item))

    if (foregroundCandidates.length > 0) {
      foregroundCandidates.sort(
        (a, b) => scoreForegroundSuitability(a) - scoreForegroundSuitability(b)
      )
      const worst = foregroundCandidates[0]!
      nextOverrides[worst.mediaKey] = 'full'
      return {
        modeOverrides: nextOverrides,
        promotedMediaKey: targetMediaKey,
        demotedMediaKey: worst.mediaKey,
      }
    }
  }

  return {
    modeOverrides: nextOverrides,
    promotedMediaKey: targetMediaKey,
    demotedMediaKey: null,
  }
}

function assignForegroundZOrders(
  positioned: Array<{ item: YopePhotoMetaInput; slot: YopeWallSlot }>,
  zOrderOverrides: Record<string, number>
): PlannedYopePlacement[] {
  const withoutOverride = positioned
    .filter(({ item }) => {
      const rank = zOrderOverrides[item.mediaKey]
      return typeof rank !== 'number' || !Number.isFinite(rank) || rank <= 0
    })
    .sort((a, b) => a.slot.cyPct - b.slot.cyPct)

  const withOverride = positioned
    .filter(({ item }) => {
      const rank = zOrderOverrides[item.mediaKey]
      return typeof rank === 'number' && Number.isFinite(rank) && rank > 0
    })
    .sort((a, b) => {
      const rankDiff = (zOrderOverrides[a.item.mediaKey] ?? 0) - (zOrderOverrides[b.item.mediaKey] ?? 0)
      if (rankDiff !== 0) return rankDiff
      return a.slot.cyPct - b.slot.cyPct
    })

  const ordered = [...withoutOverride, ...withOverride]
  return ordered.map(({ item, slot }, idx) => ({
    id: item.id,
    mediaKey: item.mediaKey,
    layer: 'foreground',
    renderMode: 'silhouette',
    slot: {
      ...slot,
      layer: 'foreground',
      zOrder: 20 + idx,
    },
  }))
}

/**
 * Planifica la composición completa de 2 capas estilo Yope para 1 a 14 fotos (óptimo 8–10 por bloque):
 * 1. Garantiza un tapiz base rectangular que cubre el 100% del mural cuando hay >= 4 fotos.
 * 2. Prioriza en `foreground` siluetas sin bordes cortados y con mayor `qualityScore`.
 * 3. Aplica escala adaptativa `1 / √N` (desde `N >= 6`), ajuste de caja por `aspectRatio` real
 *    y 10 iteraciones de relajación anti-colisión protegiendo el tercio superior (rostros).
 * 4. Soporta `shuffleSeed`, `modeOverrides`, `positionOffsets`, `zOrderOverrides` y `scaleOverrides`.
 */
export function planMonthlyYopeComposition(
  rawItems: YopePhotoMetaInput[],
  prefs: MonthlyWallLayoutPrefs = { shuffleSeed: 0, modeOverrides: {} }
): PlannedYopePlacement[] {
  const items = rawItems.slice(0, MAX_MONTHLY_COLLAGE_PHOTOS)
  const count = items.length
  if (count === 0) return []

  const positionOffsets = prefs.positionOffsets ?? {}
  const zOrderOverrides = prefs.zOrderOverrides ?? {}
  const scaleOverrides = prefs.scaleOverrides ?? {}

  const applyOffset = (mediaKey: string, slot: YopeWallSlot): YopeWallSlot => {
    const offset = positionOffsets[mediaKey]
    if (!offset) return slot
    return {
      ...slot,
      cxPct: Math.max(4, Math.min(96, slot.cxPct + offset.dxPct)),
      cyPct: Math.max(4, Math.min(96, slot.cyPct + offset.dyPct)),
    }
  }

  const fitForegroundSlot = (item: YopePhotoMetaInput, slot: YopeWallSlot): YopeWallSlot => {
    const fitted = fitSlotDimensionsToAspectRatio(
      slot.widthPct,
      slot.maxHeightPct,
      item.aspectRatio
    )
    const scaled = applyManualScale(
      fitted.widthPct,
      fitted.maxHeightPct,
      scaleOverrides[item.mediaKey]
    )
    return {
      ...slot,
      widthPct: scaled.widthPct,
      maxHeightPct: scaled.maxHeightPct,
    }
  }

  // Con 1 a 3 fotos ("En progreso" al inicio del mes), mostrar grandes y solapadas sobre LiquidSilkBackground
  if (count <= 3) {
    const rotated = rotateArray(items, prefs.shuffleSeed)
    const earlySlots = computeMonthlyYopeWallSlots(count)
    const sortedSlots = [...earlySlots].sort((a, b) => a.cyPct - b.cyPct)

    const earlyBackdrop: PlannedYopePlacement[] = []
    const earlyForegroundPairs: Array<{ item: YopePhotoMetaInput; slot: YopeWallSlot }> = []

    rotated.forEach((item, idx) => {
      const override = prefs.modeOverrides[item.mediaKey]
      const renderMode: 'silhouette' | 'full' =
        override === 'full'
          ? 'full'
          : override === 'silhouette' && item.hasSilhouette
            ? 'silhouette'
            : item.hasSilhouette
              ? 'silhouette'
              : 'full'
      const baseSlot = sortedSlots[idx]!
      if (renderMode === 'full') {
        earlyBackdrop.push({
          id: item.id,
          mediaKey: item.mediaKey,
          layer: 'backdrop',
          renderMode: 'full',
          slot: { ...baseSlot, layer: 'backdrop' },
        })
      } else {
        const fittedSlot = fitForegroundSlot(item, { ...baseSlot, layer: 'foreground' })
        const touchesTop = Boolean(item.touchesEdges?.top)
        const safeMinCy = touchesTop
          ? fittedSlot.maxHeightPct / 2
          : Math.min(50, fittedSlot.maxHeightPct / 2 + FOREGROUND_SAFE_TOP_MARGIN_PCT)
        const safeSlot: YopeWallSlot = {
          ...fittedSlot,
          cyPct: Number(Math.max(safeMinCy, fittedSlot.cyPct).toFixed(2)),
        }
        earlyForegroundPairs.push({
          item,
          slot: applyOffset(item.mediaKey, safeSlot),
        })
      }
    })

    const orderedBackdrop = earlyBackdrop
      .sort((a, b) => a.slot.cyPct - b.slot.cyPct)
      .map((p, idx) => ({ ...p, slot: { ...p.slot, zOrder: 1 + idx } }))

    const orderedForeground = assignForegroundZOrders(earlyForegroundPairs, zOrderOverrides)
    return [...orderedBackdrop, ...orderedForeground]
  }

  const targetBackdropCount = getTargetBackdropCount(count)
  const rotated = rotateArray(items, prefs.shuffleSeed)
  const backdropItems: YopePhotoMetaInput[] = []
  const foregroundItems: YopePhotoMetaInput[] = []
  const flexibleSilhouettes: YopePhotoMetaInput[] = []

  // 1. Separar overrides explícitos y fotos sin silueta (paisajes/escenas van a capa base)
  for (const item of rotated) {
    const override = prefs.modeOverrides[item.mediaKey]
    if (override === 'full') {
      backdropItems.push(item)
    } else if (override === 'silhouette' && item.hasSilhouette) {
      foregroundItems.push(item)
    } else if (!item.hasSilhouette) {
      backdropItems.push(item)
    } else {
      flexibleSilhouettes.push(item)
    }
  }

  // 2. Completar el tapiz base sacrificando primero las siluetas menos aptas
  //    (cortes superiores / 3+ bordes, luego 2 bordes, luego menor qualityScore),
  //    preservando rotación por `shuffleSeed` entre siluetas de puntaje equivalente.
  const sortedFlexible = [...flexibleSilhouettes].sort(
    (a, b) => scoreForegroundSuitability(a) - scoreForegroundSuitability(b)
  )

  for (const item of sortedFlexible) {
    if (backdropItems.length < targetBackdropCount) {
      backdropItems.push(item)
    } else {
      foregroundItems.push(item)
    }
  }

  // 3. Asignar slots del tapiz base (Painter's Algorithm: arriba -> abajo)
  const backdropSlots = buildBackdropSlots(backdropItems.length, prefs.shuffleSeed, count).sort(
    (a, b) => a.cyPct - b.cyPct
  )
  const backdropPlacements: PlannedYopePlacement[] = backdropItems.map((item, idx) => {
    const slot = backdropSlots[idx]!
    return {
      id: item.id,
      mediaKey: item.mediaKey,
      layer: 'backdrop',
      renderMode: 'full',
      slot: {
        ...slot,
        layer: 'backdrop',
        zOrder: 1 + idx,
      },
    }
  })

  // 4. Emparejar siluetas frontales con sus slots óptimos según bordes cortados y qualityScore
  const fgSlots = buildForegroundSlots(foregroundItems.length, prefs.shuffleSeed, count)
  const availableSlotIndices = new Set<number>(fgSlots.map((_, idx) => idx))
  const assignedPairs: Array<{ item: YopePhotoMetaInput; slot: YopeWallSlot }> = []

  // Priorizar primero siluetas con restricción fuerte de borde (solo izq / solo der / arriba / abajo)
  // y después las de mayor qualityScore para ocupar los mejores slots centrales/hero
  const orderedFgItems = [...foregroundItems].sort((a, b) => {
    const constraintWeight = (e?: CutoutEdgeTouch | null) => {
      if (!e) return 0
      const sideOnly = (e.left && !e.right) || (e.right && !e.left) ? 2 : 0
      const topOnly = e.top && !e.bottom ? 2 : 0
      return sideOnly + topOnly + (e.bottom ? 1 : 0)
    }
    const edgeDiff = constraintWeight(b.touchesEdges) - constraintWeight(a.touchesEdges)
    if (edgeDiff !== 0) return edgeDiff
    return scoreForegroundSuitability(b) - scoreForegroundSuitability(a)
  })

  orderedFgItems.forEach((item, itemIdx) => {
    let bestIdx = -1
    let bestScore = -Infinity
    for (const slotIdx of availableSlotIndices) {
      const candidate = fgSlots[slotIdx]!
      const score = scoreForegroundMatch(item, candidate, itemIdx, prefs.shuffleSeed)
      if (score > bestScore) {
        bestScore = score
        bestIdx = slotIdx
      }
    }
    if (bestIdx !== -1) {
      availableSlotIndices.delete(bestIdx)
      assignedPairs.push({
        item,
        slot: fitForegroundSlot(item, fgSlots[bestIdx]!),
      })
    }
  })

  // 5. Relajación anti-colisión (10 iteraciones protegiendo tercio superior y respetando bordes)
  const relaxedPairs = relaxForegroundPairs(assignedPairs)

  // 6. Aplicar desplazamientos manuales y asignar zOrder (Painter's Algorithm + elevación manual)
  const positionedForeground = relaxedPairs.map(({ item, slot }) => ({
    item,
    slot: applyOffset(item.mediaKey, {
      ...slot,
      layer: 'foreground',
    }),
  }))

  const foregroundPlacements = assignForegroundZOrders(positionedForeground, zOrderOverrides)

  return [...backdropPlacements, ...foregroundPlacements]
}

/**
 * Helper compatible para obtener los slots curados de 1 a 14 fotos (usado por `computeMonthlyYopeSlots` y tests).
 */
export function computeMonthlyYopeWallSlots(photoCount: number): YopeWallSlot[] {
  const count = Math.max(0, Math.min(MAX_MONTHLY_COLLAGE_PHOTOS, photoCount))
  if (count === 0) return []

  if (count === 1) {
    return [
      {
        cxPct: 50,
        cyPct: 52,
        widthPct: 82,
        maxHeightPct: 76,
        angleDeg: -1.8,
        zOrder: 20,
        scale: 'hero',
        layer: 'foreground',
        anchor: 'center',
      },
    ]
  }

  if (count === 2) {
    return [
      {
        cxPct: 35,
        cyPct: 36,
        widthPct: 70,
        maxHeightPct: 56,
        angleDeg: -4.0,
        zOrder: 20,
        scale: 'hero',
        layer: 'foreground',
        anchor: 'top-center',
      },
      {
        cxPct: 65,
        cyPct: 68,
        widthPct: 68,
        maxHeightPct: 54,
        angleDeg: 3.4,
        zOrder: 21,
        scale: 'hero',
        layer: 'foreground',
        anchor: 'bottom-center',
      },
    ]
  }

  if (count === 3) {
    return [
      {
        cxPct: 28,
        cyPct: 28,
        widthPct: 62,
        maxHeightPct: 48,
        angleDeg: -4.4,
        zOrder: 20,
        scale: 'medium',
        layer: 'foreground',
        anchor: 'left-edge',
      },
      {
        cxPct: 74,
        cyPct: 38,
        widthPct: 56,
        maxHeightPct: 46,
        angleDeg: 4.0,
        zOrder: 21,
        scale: 'medium',
        layer: 'foreground',
        anchor: 'right-edge',
      },
      {
        cxPct: 48,
        cyPct: 74,
        widthPct: 74,
        maxHeightPct: 54,
        angleDeg: -1.6,
        zOrder: 22,
        scale: 'hero',
        layer: 'foreground',
        anchor: 'bottom-center',
      },
    ]
  }

  const targetBackdrop = getTargetBackdropCount(count)
  const backdrop = buildBackdropSlots(targetBackdrop, 0, count)
  const foreground = buildForegroundSlots(count - targetBackdrop, 0, count)
  return [...backdrop, ...foreground]
}

/**
 * Calcula los delays escalonados de entrada foto por foto para el Mural Mensual:
 * 1. Tapiz base (`renderMode === 'full'`) de abajo hacia arriba (`cyPct` descendente).
 * 2. Siluetas frontales (`renderMode !== 'full'`) de arriba hacia abajo (`cyPct` ascendente).
 */
export function computeMonthlyWallRevealDelays(
  placements: PlannedYopePlacement[]
): Map<string, number> {
  const map = new Map<string, number>()
  const stepForIndex = (idx: number): number => {
    if (idx === 0) return 0
    if (idx === 1) return 0.22
    if (idx === 2) return 0.42
    if (idx === 3) return 0.6
    return Number((0.6 + (idx - 3) * 0.13).toFixed(4))
  }

  const backdropsBottomUp = placements
    .filter((p) => p.renderMode === 'full')
    .sort((a, b) => b.slot.cyPct - a.slot.cyPct)
  backdropsBottomUp.forEach((p, idx) => {
    map.set(p.id, stepForIndex(idx))
  })

  const lastBackdropDelay =
    backdropsBottomUp.length > 0 ? stepForIndex(backdropsBottomUp.length - 1) : -0.18
  const fgStartOffset = lastBackdropDelay + 0.18

  const foregroundsTopDown = placements
    .filter((p) => p.renderMode !== 'full')
    .sort((a, b) => a.slot.cyPct - b.slot.cyPct)
  foregroundsTopDown.forEach((p, idx) => {
    map.set(p.id, Number((fgStartOffset + stepForIndex(idx)).toFixed(4)))
  })

  return map
}
