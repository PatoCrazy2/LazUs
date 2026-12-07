export type YopeSlotScale = 'hero' | 'medium' | 'accent'

export interface YopeWallSlot {
  /** Centro horizontal en porcentaje (0–100) del lienzo edge-to-edge */
  cxPct: number
  /** Centro vertical en porcentaje (0–100) del área visual del mural */
  cyPct: number
  /** Ancho máximo objetivo en porcentaje del ancho del lienzo (permite sangrado edge-to-edge) */
  widthPct: number
  /** Alto máximo objetivo en porcentaje del alto del área visual */
  maxHeightPct: number
  /** Rotación suave estilo collage editorial */
  angleDeg: number
  /** Orden de superposición dentro de su capa (mayor queda al frente) */
  zOrder: number
  /** Jerarquía visual para variar escalas (hero, medium, accent) */
  scale: YopeSlotScale
}

/**
 * Calcula una composición densa y multi-escala estilo Yope (1 a 12 fotos):
 * combina piezas Hero grandes, Medianas y Acento compactas con solapamiento real (20%–35%)
 * cubriendo edge-to-edge sin huecos de cuadrícula uniforme.
 *
 * Compartida entre el mural interactivo (`MonthlyYopeWall`) y el exportador PNG 9:16
 * (`renderMonthlyCollageCanvas`) para mantener fidelidad visual 1:1.
 */
export function computeMonthlyYopeWallSlots(photoCount: number): YopeWallSlot[] {
  const count = Math.max(0, Math.min(12, photoCount))
  if (count === 0) return []

  if (count === 1) {
    return [
      { cxPct: 50, cyPct: 50, widthPct: 84, maxHeightPct: 78, angleDeg: -1.8, zOrder: 1, scale: 'hero' },
    ]
  }

  if (count === 2) {
    return [
      { cxPct: 33, cyPct: 39, widthPct: 74, maxHeightPct: 60, angleDeg: -4.5, zOrder: 1, scale: 'hero' },
      { cxPct: 68, cyPct: 61, widthPct: 66, maxHeightPct: 54, angleDeg: 4.0, zOrder: 2, scale: 'medium' },
    ]
  }

  if (count === 3) {
    return [
      { cxPct: 26, cyPct: 31, widthPct: 64, maxHeightPct: 52, angleDeg: -5.2, zOrder: 1, scale: 'medium' },
      { cxPct: 76, cyPct: 35, widthPct: 58, maxHeightPct: 46, angleDeg: 4.8, zOrder: 2, scale: 'accent' },
      { cxPct: 48, cyPct: 67, widthPct: 76, maxHeightPct: 58, angleDeg: -1.8, zOrder: 3, scale: 'hero' },
    ]
  }

  if (count === 4) {
    return [
      { cxPct: 26, cyPct: 29, widthPct: 68, maxHeightPct: 52, angleDeg: -4.2, zOrder: 1, scale: 'hero' },
      { cxPct: 77, cyPct: 28, widthPct: 54, maxHeightPct: 44, angleDeg: 4.6, zOrder: 2, scale: 'medium' },
      { cxPct: 28, cyPct: 71, widthPct: 52, maxHeightPct: 44, angleDeg: 3.2, zOrder: 3, scale: 'accent' },
      { cxPct: 71, cyPct: 68, widthPct: 70, maxHeightPct: 54, angleDeg: -3.4, zOrder: 4, scale: 'hero' },
    ]
  }

  if (count <= 6) {
    const base: YopeWallSlot[] = [
      { cxPct: 24, cyPct: 24, widthPct: 64, maxHeightPct: 48, angleDeg: -4.8, zOrder: 1, scale: 'hero' },
      { cxPct: 78, cyPct: 24, widthPct: 56, maxHeightPct: 44, angleDeg: 4.2, zOrder: 2, scale: 'medium' },
      { cxPct: 22, cyPct: 64, widthPct: 56, maxHeightPct: 46, angleDeg: 3.6, zOrder: 3, scale: 'medium' },
      { cxPct: 80, cyPct: 66, widthPct: 58, maxHeightPct: 46, angleDeg: -4.2, zOrder: 4, scale: 'medium' },
      { cxPct: 51, cyPct: 46, widthPct: 66, maxHeightPct: 52, angleDeg: -1.6, zOrder: 6, scale: 'hero' },
      { cxPct: 50, cyPct: 82, widthPct: 46, maxHeightPct: 38, angleDeg: 2.8, zOrder: 5, scale: 'accent' },
    ]
    return base.slice(0, count)
  }

  if (count <= 9) {
    const base: YopeWallSlot[] = [
      { cxPct: 20, cyPct: 20, widthPct: 62, maxHeightPct: 46, angleDeg: -4.6, zOrder: 1, scale: 'hero' },
      { cxPct: 58, cyPct: 18, widthPct: 48, maxHeightPct: 36, angleDeg: 2.8, zOrder: 2, scale: 'accent' },
      { cxPct: 85, cyPct: 24, widthPct: 56, maxHeightPct: 44, angleDeg: 5.0, zOrder: 3, scale: 'medium' },
      { cxPct: 18, cyPct: 52, widthPct: 54, maxHeightPct: 42, angleDeg: 3.8, zOrder: 4, scale: 'medium' },
      { cxPct: 84, cyPct: 56, widthPct: 62, maxHeightPct: 46, angleDeg: -4.0, zOrder: 5, scale: 'hero' },
      { cxPct: 50, cyPct: 49, widthPct: 66, maxHeightPct: 50, angleDeg: -1.8, zOrder: 9, scale: 'hero' },
      { cxPct: 22, cyPct: 82, widthPct: 58, maxHeightPct: 42, angleDeg: -3.2, zOrder: 6, scale: 'medium' },
      { cxPct: 54, cyPct: 84, widthPct: 46, maxHeightPct: 36, angleDeg: 3.4, zOrder: 7, scale: 'accent' },
      { cxPct: 84, cyPct: 83, widthPct: 52, maxHeightPct: 38, angleDeg: -4.8, zOrder: 8, scale: 'medium' },
    ]
    return base.slice(0, count)
  }

  // 10 a 12 fotos: tapiz denso multi-escala estilo Yope (Hero + Medio + Acento con solapamiento real)
  const base12: YopeWallSlot[] = [
    // Fila superior (sangrado edge-to-edge con contraste de escala)
    { cxPct: 18, cyPct: 18, widthPct: 64, maxHeightPct: 46, angleDeg: -4.5, zOrder: 1, scale: 'hero' },
    { cxPct: 55, cyPct: 15, widthPct: 44, maxHeightPct: 34, angleDeg: 2.6, zOrder: 3, scale: 'accent' },
    { cxPct: 86, cyPct: 19, widthPct: 56, maxHeightPct: 42, angleDeg: 4.8, zOrder: 2, scale: 'medium' },

    // Banda media-alta (muy encimada)
    { cxPct: 16, cyPct: 44, widthPct: 54, maxHeightPct: 40, angleDeg: 3.8, zOrder: 4, scale: 'medium' },
    { cxPct: 51, cyPct: 40, widthPct: 68, maxHeightPct: 48, angleDeg: -2.0, zOrder: 11, scale: 'hero' },
    { cxPct: 86, cyPct: 45, widthPct: 58, maxHeightPct: 44, angleDeg: -4.2, zOrder: 5, scale: 'medium' },

    // Banda media-baja (cubre costuras entre filas)
    { cxPct: 22, cyPct: 68, widthPct: 60, maxHeightPct: 44, angleDeg: -3.8, zOrder: 6, scale: 'medium' },
    { cxPct: 54, cyPct: 66, widthPct: 46, maxHeightPct: 36, angleDeg: 2.4, zOrder: 12, scale: 'accent' },
    { cxPct: 84, cyPct: 69, widthPct: 50, maxHeightPct: 38, angleDeg: 4.2, zOrder: 7, scale: 'accent' },

    // Banda inferior (ancla visual con pieza Hero central-izquierda y acentos)
    { cxPct: 18, cyPct: 88, widthPct: 56, maxHeightPct: 40, angleDeg: 3.2, zOrder: 8, scale: 'medium' },
    { cxPct: 53, cyPct: 87, widthPct: 68, maxHeightPct: 46, angleDeg: -2.4, zOrder: 10, scale: 'hero' },
    { cxPct: 86, cyPct: 88, widthPct: 54, maxHeightPct: 38, angleDeg: -4.6, zOrder: 9, scale: 'medium' },
  ]

  return base12.slice(0, count)
}
