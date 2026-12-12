import type { CutoutEdgeTouch } from '../cutout'

/** Tope de fotos más recientes procesadas en el collage 9:16 y SubjectCutoutProvider (protección de memoria iOS Safari) */
export const MAX_MONTHLY_COLLAGE_PHOTOS = 14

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
  /** Orden de superposición (Painter's Algorithm: creciente de arriba hacia abajo) */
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
}

export interface YopePhotoMetaInput {
  id: string
  mediaKey: string
  hasSilhouette: boolean
  coverage?: number | null
  touchesEdges?: CutoutEdgeTouch | null
}

export interface PlannedYopePlacement {
  id: string
  mediaKey: string
  layer: YopeLayerRole
  renderMode: 'silhouette' | 'full'
  slot: YopeWallSlot
}

function rotateArray<T>(items: T[], offset: number): T[] {
  if (items.length <= 1) return [...items]
  const n = items.length
  const shift = ((offset % n) + n) % n
  return [...items.slice(shift), ...items.slice(0, shift)]
}

/**
 * Slots de tapiz base rectangular que garantizan cobertura del 100% del lienzo
 * sin dejar huecos vacíos entre fotos (con rotaciones sutiles y sangrado en bordes).
 */
function buildBackdropSlots(count: number, shuffleSeed: number): YopeWallSlot[] {
  if (count <= 0) return []

  const flip = shuffleSeed % 2 === 1 ? -1 : 1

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
        widthPct: 62,
        maxHeightPct: 58,
        angleDeg: -2.2 * flip,
        zOrder: 1,
        scale: 'medium',
        layer: 'backdrop',
        anchor: 'left-edge',
      },
      {
        cxPct: 75,
        cyPct: 26,
        widthPct: 62,
        maxHeightPct: 58,
        angleDeg: 2.0 * flip,
        zOrder: 2,
        scale: 'medium',
        layer: 'backdrop',
        anchor: 'right-edge',
      },
      {
        cxPct: 50,
        cyPct: 76,
        widthPct: 110,
        maxHeightPct: 56,
        angleDeg: -1.4 * flip,
        zOrder: 3,
        scale: 'hero',
        layer: 'backdrop',
        anchor: 'bottom-center',
      },
    ]
  }

  if (count <= 5) {
    // Mosaico asimétrico 2×2 (escalas variadas, costuras desfasadas, cobertura 100%)
    const base4: YopeWallSlot[] = [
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
    if (count === 5) {
      base4.push({
        cxPct: 52,
        cyPct: 48,
        widthPct: 52,
        maxHeightPct: 38,
        angleDeg: 4.2 * flip,
        zOrder: 5,
        scale: 'accent',
        layer: 'backdrop',
        anchor: 'center',
      })
    }
    return base4
  }

  // 6+ fotos de fondo: 4 plantillas editoriales asimétricas (mezcla de piezas altas, anchas y compactas, 100% cubierto)
  const variant = ((shuffleSeed % 4) + 4) % 4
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

  // Plantilla A: columna alta izq + panorámica sup der + bloque compacto medio-der + ancha inf izq
  const templateA: YopeWallSlot[] = [
    { cxPct: 21, cyPct: 23, widthPct: 60, maxHeightPct: 58, angleDeg: -3.4, zOrder: 1, scale: 'hero', layer: 'backdrop', anchor: 'left-edge' },
    { cxPct: 71, cyPct: 14, widthPct: 72, maxHeightPct: 38, angleDeg: 2.8, zOrder: 2, scale: 'medium', layer: 'backdrop', anchor: 'right-edge' },
    { cxPct: 77, cyPct: 42, widthPct: 60, maxHeightPct: 36, angleDeg: -4.1, zOrder: 3, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
    { cxPct: 30, cyPct: 61, widthPct: 68, maxHeightPct: 42, angleDeg: 2.4, zOrder: 4, scale: 'medium', layer: 'backdrop', anchor: 'left-edge' },
    { cxPct: 79, cyPct: 78, widthPct: 56, maxHeightPct: 56, angleDeg: 3.6, zOrder: 5, scale: 'hero', layer: 'backdrop', anchor: 'bottom-right' },
    { cxPct: 32, cyPct: 89, widthPct: 74, maxHeightPct: 34, angleDeg: -2.2, zOrder: 6, scale: 'medium', layer: 'backdrop', anchor: 'bottom-left' },
  ]

  // Plantilla B: cabecera panorámica + columna alta izq + bloque der + pie asimétrico
  const templateB: YopeWallSlot[] = [
    { cxPct: 50, cyPct: 15, widthPct: 108, maxHeightPct: 38, angleDeg: -1.8, zOrder: 1, scale: 'hero', layer: 'backdrop', anchor: 'top-center' },
    { cxPct: 22, cyPct: 50, widthPct: 58, maxHeightPct: 52, angleDeg: 3.2, zOrder: 2, scale: 'hero', layer: 'backdrop', anchor: 'left-edge' },
    { cxPct: 74, cyPct: 43, widthPct: 64, maxHeightPct: 36, angleDeg: -3.6, zOrder: 3, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
    { cxPct: 78, cyPct: 76, widthPct: 58, maxHeightPct: 58, angleDeg: 2.9, zOrder: 4, scale: 'hero', layer: 'backdrop', anchor: 'bottom-right' },
    { cxPct: 28, cyPct: 78, widthPct: 64, maxHeightPct: 36, angleDeg: -2.8, zOrder: 5, scale: 'medium', layer: 'backdrop', anchor: 'bottom-left' },
    { cxPct: 48, cyPct: 90, widthPct: 72, maxHeightPct: 32, angleDeg: 2.0, zOrder: 6, scale: 'accent', layer: 'backdrop', anchor: 'bottom-center' },
  ]

  const base6 =
    variant === 0
      ? templateA
      : variant === 1
        ? templateA.map(mirrorSlot)
        : variant === 2
          ? templateB
          : templateB.map(mirrorSlot)

  // Si el usuario alternó más de 6 fotos a "completa", agregar piezas rectangulares zine encima del tapiz (hasta 14)
  const extras: YopeWallSlot[] = [
    { cxPct: 50, cyPct: 33, widthPct: 52, maxHeightPct: 34, angleDeg: -3.2 * flip, zOrder: 7, scale: 'accent', layer: 'backdrop', anchor: 'center' },
    { cxPct: 48, cyPct: 66, widthPct: 52, maxHeightPct: 34, angleDeg: 2.8 * flip, zOrder: 8, scale: 'accent', layer: 'backdrop', anchor: 'center' },
    { cxPct: 22, cyPct: 36, widthPct: 46, maxHeightPct: 32, angleDeg: 3.4 * flip, zOrder: 9, scale: 'accent', layer: 'backdrop', anchor: 'left-edge' },
    { cxPct: 78, cyPct: 64, widthPct: 46, maxHeightPct: 32, angleDeg: -3.1 * flip, zOrder: 10, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
    { cxPct: 50, cyPct: 16, widthPct: 46, maxHeightPct: 30, angleDeg: 2.2 * flip, zOrder: 11, scale: 'accent', layer: 'backdrop', anchor: 'top-center' },
    { cxPct: 50, cyPct: 84, widthPct: 48, maxHeightPct: 32, angleDeg: -2.0 * flip, zOrder: 12, scale: 'accent', layer: 'backdrop', anchor: 'bottom-center' },
    { cxPct: 24, cyPct: 52, widthPct: 44, maxHeightPct: 30, angleDeg: -2.6 * flip, zOrder: 13, scale: 'accent', layer: 'backdrop', anchor: 'left-edge' },
    { cxPct: 76, cyPct: 48, widthPct: 44, maxHeightPct: 30, angleDeg: 2.6 * flip, zOrder: 14, scale: 'accent', layer: 'backdrop', anchor: 'right-edge' },
  ]

  return [...base6, ...extras].slice(0, count)
}

/**
 * Slots frontales de siluetas recortadas con posiciones horizontales escalonadas
 * para que las caras en el tercio superior nunca se tapen y los cortes rectos se anclen a bordes.
 */
function buildForegroundSlots(count: number, shuffleSeed: number): YopeWallSlot[] {
  if (count <= 0) return []

  const mirror = shuffleSeed % 2 === 1

  const flipX = (slot: YopeWallSlot): YopeWallSlot => {
    if (!mirror) return slot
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
      angleDeg: -slot.angleDeg,
      anchor: flippedAnchor,
    }
  }

  let templates: YopeWallSlot[]

  if (count === 1) {
    templates = [
      { cxPct: 50, cyPct: 80, widthPct: 72, maxHeightPct: 54, angleDeg: -1.5, zOrder: 20, scale: 'hero', layer: 'foreground', anchor: 'bottom-center' },
    ]
  } else if (count === 2) {
    templates = [
      { cxPct: 48, cyPct: 36, widthPct: 54, maxHeightPct: 42, angleDeg: -2.6, zOrder: 20, scale: 'medium', layer: 'foreground', anchor: 'center' },
      { cxPct: 54, cyPct: 82, widthPct: 68, maxHeightPct: 46, angleDeg: 1.8, zOrder: 21, scale: 'hero', layer: 'foreground', anchor: 'bottom-center' },
    ]
  } else if (count === 3) {
    templates = [
      { cxPct: 52, cyPct: 28, widthPct: 48, maxHeightPct: 38, angleDeg: -2.4, zOrder: 20, scale: 'medium', layer: 'foreground', anchor: 'top-center' },
      { cxPct: 84, cyPct: 58, widthPct: 44, maxHeightPct: 36, angleDeg: -3.2, zOrder: 21, scale: 'accent', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 36, cyPct: 82, widthPct: 68, maxHeightPct: 46, angleDeg: 1.4, zOrder: 22, scale: 'hero', layer: 'foreground', anchor: 'bottom-left' },
    ]
  } else if (count === 4) {
    templates = [
      { cxPct: 52, cyPct: 22, widthPct: 42, maxHeightPct: 32, angleDeg: -2.0, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'top-center' },
      { cxPct: 20, cyPct: 54, widthPct: 48, maxHeightPct: 38, angleDeg: 2.8, zOrder: 21, scale: 'medium', layer: 'foreground', anchor: 'left-edge' },
      { cxPct: 83, cyPct: 56, widthPct: 46, maxHeightPct: 38, angleDeg: -3.0, zOrder: 22, scale: 'medium', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 50, cyPct: 83, widthPct: 68, maxHeightPct: 46, angleDeg: -1.4, zOrder: 23, scale: 'hero', layer: 'foreground', anchor: 'bottom-center' },
    ]
  } else if (count === 5) {
    templates = [
      { cxPct: 50, cyPct: 16, widthPct: 40, maxHeightPct: 28, angleDeg: -1.8, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'top-center' },
      { cxPct: 48, cyPct: 45, widthPct: 56, maxHeightPct: 42, angleDeg: 1.5, zOrder: 21, scale: 'hero', layer: 'foreground', anchor: 'center' },
      { cxPct: 84, cyPct: 60, widthPct: 42, maxHeightPct: 34, angleDeg: -3.4, zOrder: 22, scale: 'accent', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 22, cyPct: 82, widthPct: 50, maxHeightPct: 42, angleDeg: 2.2, zOrder: 23, scale: 'medium', layer: 'foreground', anchor: 'bottom-left' },
      { cxPct: 65, cyPct: 84, widthPct: 62, maxHeightPct: 44, angleDeg: -1.6, zOrder: 24, scale: 'hero', layer: 'foreground', anchor: 'bottom-right' },
    ]
  } else {
    // 6+ siluetas frontales (hasta 14 si el usuario activó todo en silueta): escalonado anti-caras
    const base6: YopeWallSlot[] = [
      { cxPct: 50, cyPct: 15, widthPct: 38, maxHeightPct: 26, angleDeg: -2.0, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'top-center' },
      { cxPct: 19, cyPct: 42, widthPct: 44, maxHeightPct: 34, angleDeg: 3.0, zOrder: 21, scale: 'medium', layer: 'foreground', anchor: 'left-edge' },
      { cxPct: 54, cyPct: 46, widthPct: 52, maxHeightPct: 40, angleDeg: -1.5, zOrder: 22, scale: 'hero', layer: 'foreground', anchor: 'center' },
      { cxPct: 85, cyPct: 56, widthPct: 40, maxHeightPct: 34, angleDeg: -3.4, zOrder: 23, scale: 'accent', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 22, cyPct: 83, widthPct: 50, maxHeightPct: 40, angleDeg: 2.0, zOrder: 24, scale: 'medium', layer: 'foreground', anchor: 'bottom-left' },
      { cxPct: 66, cyPct: 85, widthPct: 62, maxHeightPct: 44, angleDeg: -1.4, zOrder: 25, scale: 'hero', layer: 'foreground', anchor: 'bottom-right' },
      // Extras si hay >6 siluetas (hasta 14)
      { cxPct: 82, cyPct: 24, widthPct: 38, maxHeightPct: 30, angleDeg: 3.4, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'right-edge' },
      { cxPct: 18, cyPct: 22, widthPct: 38, maxHeightPct: 30, angleDeg: -3.2, zOrder: 20, scale: 'accent', layer: 'foreground', anchor: 'left-edge' },
      { cxPct: 18, cyPct: 65, widthPct: 42, maxHeightPct: 32, angleDeg: -2.6, zOrder: 23, scale: 'accent', layer: 'foreground', anchor: 'left-edge' },
      { cxPct: 50, cyPct: 68, widthPct: 44, maxHeightPct: 34, angleDeg: 2.2, zOrder: 23, scale: 'accent', layer: 'foreground', anchor: 'center' },
      { cxPct: 84, cyPct: 82, widthPct: 42, maxHeightPct: 34, angleDeg: -2.8, zOrder: 25, scale: 'accent', layer: 'foreground', anchor: 'bottom-right' },
      { cxPct: 44, cyPct: 85, widthPct: 46, maxHeightPct: 36, angleDeg: 1.6, zOrder: 26, scale: 'medium', layer: 'foreground', anchor: 'bottom-center' },
      { cxPct: 34, cyPct: 32, widthPct: 38, maxHeightPct: 28, angleDeg: -2.4, zOrder: 21, scale: 'accent', layer: 'foreground', anchor: 'center' },
      { cxPct: 68, cyPct: 34, widthPct: 38, maxHeightPct: 28, angleDeg: 2.6, zOrder: 21, scale: 'accent', layer: 'foreground', anchor: 'center' },
    ]
    templates = base6.slice(0, count)
  }

  return templates.map(flipX)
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

    if (edges.bottom) {
      if (slot.anchor.startsWith('bottom')) score += 10
      else if (slot.anchor === 'center') score += 5 // La fila inferior cubre su base gracias a Painter's Algorithm
      else if (slot.anchor === 'top-center') score -= 4
    }

    if (freeFloating) {
      if (slot.anchor === 'top-center') score += 8
      else if (slot.anchor === 'center') score += 5
    }
  }

  // Ligero desempate determinista para que "Reordenar" varíe la ubicación sin romper el anclaje
  score += (((itemIndex + shuffleSeed * 3) % 5) * 0.25)
  return score
}

/**
 * Planifica la composición completa de 2 capas estilo Yope para 1 a 12 fotos:
 * 1. Garantiza un tapiz base rectangular que cubre el 100% del mural cuando hay >= 4 fotos.
 * 2. Empareja siluetas frontales con sus bordes cortados (`touchesEdges`) para anclarlas a bordes.
 * 3. Aplica Painter's Algorithm estricto (`zOrder` creciente de arriba hacia abajo) para nunca tapar caras.
 * 4. Soporta `shuffleSeed` (Reordenar) y `modeOverrides` (tocar foto para alternar silueta / completa).
 */
export function planMonthlyYopeComposition(
  rawItems: YopePhotoMetaInput[],
  prefs: MonthlyWallLayoutPrefs = { shuffleSeed: 0, modeOverrides: {} }
): PlannedYopePlacement[] {
  const items = rawItems.slice(0, MAX_MONTHLY_COLLAGE_PHOTOS)
  const count = items.length
  if (count === 0) return []

  const positionOffsets = prefs.positionOffsets ?? {}
  const applyOffset = (mediaKey: string, slot: YopeWallSlot): YopeWallSlot => {
    const offset = positionOffsets[mediaKey]
    if (!offset) return slot
    return {
      ...slot,
      cxPct: Math.max(4, Math.min(96, slot.cxPct + offset.dxPct)),
      cyPct: Math.max(4, Math.min(96, slot.cyPct + offset.dyPct)),
    }
  }

  // Con 1 a 3 fotos ("En progreso" al inicio del mes), mostrar grandes y solapadas sobre LiquidSilkBackground
  if (count <= 3) {
    const rotated = rotateArray(items, prefs.shuffleSeed)
    const earlySlots = computeMonthlyYopeWallSlots(count)
    const sortedSlots = [...earlySlots].sort((a, b) => a.cyPct - b.cyPct)

    const earlyPlacements = rotated.map((item, idx) => {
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
      const positionedSlot =
        renderMode === 'silhouette'
          ? applyOffset(item.mediaKey, { ...baseSlot, layer: 'foreground' })
          : { ...baseSlot, layer: 'backdrop' as const }

      return {
        id: item.id,
        mediaKey: item.mediaKey,
        layer: renderMode === 'full' ? ('backdrop' as const) : ('foreground' as const),
        renderMode,
        slot: positionedSlot,
      }
    })

    // Painter's Algorithm consistente también tras arrastre manual
    const earlyBackdrop = earlyPlacements
      .filter((p) => p.layer === 'backdrop')
      .sort((a, b) => a.slot.cyPct - b.slot.cyPct)
      .map((p, idx) => ({ ...p, slot: { ...p.slot, zOrder: 1 + idx } }))
    const earlyForeground = earlyPlacements
      .filter((p) => p.layer === 'foreground')
      .sort((a, b) => a.slot.cyPct - b.slot.cyPct)
      .map((p, idx) => ({ ...p, slot: { ...p.slot, zOrder: 20 + idx } }))

    return [...earlyBackdrop, ...earlyForeground]
  }

  // Objetivo de capa base para cobertura 100% sin huecos:
  // 4-5 fotos -> 2 base | 6-9 fotos -> 4 base | 10-12 fotos -> 6 base
  const targetBackdropCount = count <= 5 ? 2 : count <= 9 ? 4 : 6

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

  // 2. Completar el tapiz base al 100% enviando primero fotos cortadas arriba (`top`) o en 3+ bordes;
  //    el resto de siluetas limpias (personas, mascotas, manos, objetos) conservan el orden rotado
  //    por `shuffleSeed` para que al pulsar "Reordenar" roten libremente entre frente y fondo.
  const backdropPriorityTier = (item: YopePhotoMetaInput): number => {
    const e = item.touchesEdges
    if (!e) return 0
    const edgeCount = Number(e.top) + Number(e.right) + Number(e.bottom) + Number(e.left)
    if (e.top || edgeCount >= 3) return 1
    return 0
  }

  const sortedFlexible = [...flexibleSilhouettes].sort(
    (a, b) => backdropPriorityTier(b) - backdropPriorityTier(a)
  )

  for (const item of sortedFlexible) {
    if (backdropItems.length < targetBackdropCount) {
      backdropItems.push(item)
    } else {
      foregroundItems.push(item)
    }
  }

  // 3. Asignar slots del tapiz base (Painter's Algorithm: arriba -> abajo)
  const backdropSlots = buildBackdropSlots(backdropItems.length, prefs.shuffleSeed).sort(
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

  // 4. Emparejar siluetas frontales con sus slots óptimos según bordes cortados (`touchesEdges`)
  const fgSlots = buildForegroundSlots(foregroundItems.length, prefs.shuffleSeed)
  const availableSlotIndices = new Set<number>(fgSlots.map((_, idx) => idx))
  const assignedPairs: Array<{ item: YopePhotoMetaInput; slot: YopeWallSlot }> = []

  // Priorizar primero siluetas con restricción fuerte de borde (solo izq / solo der / abajo)
  const orderedFgItems = [...foregroundItems].sort((a, b) => {
    const constraintWeight = (e?: CutoutEdgeTouch | null) => {
      if (!e) return 0
      const sideOnly = (e.left && !e.right) || (e.right && !e.left) ? 2 : 0
      return sideOnly + (e.bottom ? 1 : 0)
    }
    return constraintWeight(b.touchesEdges) - constraintWeight(a.touchesEdges)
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
      assignedPairs.push({ item, slot: fgSlots[bestIdx]! })
    }
  })

  // 5. Aplicar desplazamientos manuales y luego ordenar con Painter's Algorithm estricto:
  // menor cyPct final (más arriba) SIEMPRE queda detrás de mayor cyPct final (más abajo) -> cero caras tapadas.
  const positionedForeground = assignedPairs
    .map(({ item, slot }) => ({
      item,
      slot: applyOffset(item.mediaKey, {
        ...slot,
        layer: 'foreground',
      }),
    }))
    .sort((a, b) => a.slot.cyPct - b.slot.cyPct)

  const foregroundPlacements: PlannedYopePlacement[] = positionedForeground.map(
    ({ item, slot }, idx) => ({
      id: item.id,
      mediaKey: item.mediaKey,
      layer: 'foreground',
      renderMode: 'silhouette',
      slot: {
        ...slot,
        zOrder: 20 + idx,
      },
    })
  )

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

  const targetBackdrop = count <= 5 ? 2 : count <= 9 ? 4 : 6
  const backdrop = buildBackdropSlots(targetBackdrop, 0)
  const foreground = buildForegroundSlots(count - targetBackdrop, 0)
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
