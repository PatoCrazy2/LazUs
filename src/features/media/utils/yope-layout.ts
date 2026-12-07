export interface YopeWallSlot {
  /** Centro horizontal en porcentaje (0–100) del lienzo edge-to-edge */
  cxPct: number
  /** Centro vertical en porcentaje (0–100) del área visual del mural */
  cyPct: number
  /** Ancho máximo objetivo en porcentaje del ancho del lienzo (permite sangrado edge-to-edge) */
  widthPct: number
  /** Alto máximo objetivo en porcentaje del alto del área visual */
  maxHeightPct: number
  /** Rotación suave estilo sticker */
  angleDeg: number
  /** Orden de superposición (mayor queda al frente) */
  zOrder: number
}

/**
 * Calcula una composición curada estilo Yope para 1 a 12 siluetas recortadas,
 * encimadas y cubriendo edge-to-edge el ancho completo de la pantalla/lienzo.
 *
 * Compartida entre el mural interactivo (`MonthlyYopeWall`) y el exportador PNG 9:16
 * (`renderMonthlyCollageCanvas`) para garantizar fidelidad visual 1:1.
 */
export function computeMonthlyYopeWallSlots(photoCount: number): YopeWallSlot[] {
  const count = Math.max(0, Math.min(12, photoCount))
  if (count === 0) return []

  if (count === 1) {
    return [{ cxPct: 50, cyPct: 51, widthPct: 78, maxHeightPct: 72, angleDeg: -2.2, zOrder: 1 }]
  }

  if (count === 2) {
    return [
      { cxPct: 30, cyPct: 36, widthPct: 64, maxHeightPct: 54, angleDeg: -6.2, zOrder: 1 },
      { cxPct: 71, cyPct: 62, widthPct: 66, maxHeightPct: 56, angleDeg: 5.4, zOrder: 2 },
    ]
  }

  if (count === 3) {
    return [
      { cxPct: 24, cyPct: 30, widthPct: 58, maxHeightPct: 46, angleDeg: -7.0, zOrder: 1 },
      { cxPct: 77, cyPct: 34, widthPct: 58, maxHeightPct: 46, angleDeg: 6.2, zOrder: 2 },
      { cxPct: 50, cyPct: 68, widthPct: 66, maxHeightPct: 50, angleDeg: -2.4, zOrder: 3 },
    ]
  }

  if (count === 4) {
    return [
      { cxPct: 23, cyPct: 28, widthPct: 58, maxHeightPct: 44, angleDeg: -6.5, zOrder: 1 },
      { cxPct: 77, cyPct: 30, widthPct: 58, maxHeightPct: 44, angleDeg: 5.5, zOrder: 2 },
      { cxPct: 25, cyPct: 71, widthPct: 58, maxHeightPct: 44, angleDeg: 4.2, zOrder: 3 },
      { cxPct: 75, cyPct: 69, widthPct: 60, maxHeightPct: 46, angleDeg: -4.8, zOrder: 4 },
    ]
  }

  if (count <= 6) {
    const base: YopeWallSlot[] = [
      { cxPct: 21, cyPct: 24, widthPct: 54, maxHeightPct: 40, angleDeg: -7.2, zOrder: 1 },
      { cxPct: 79, cyPct: 26, widthPct: 54, maxHeightPct: 40, angleDeg: 6.4, zOrder: 2 },
      { cxPct: 20, cyPct: 60, widthPct: 54, maxHeightPct: 40, angleDeg: 4.8, zOrder: 3 },
      { cxPct: 81, cyPct: 62, widthPct: 54, maxHeightPct: 40, angleDeg: -5.6, zOrder: 4 },
      { cxPct: 50, cyPct: 45, widthPct: 56, maxHeightPct: 44, angleDeg: -1.8, zOrder: 6 },
      { cxPct: 50, cyPct: 81, widthPct: 56, maxHeightPct: 40, angleDeg: 3.2, zOrder: 5 },
    ]
    return base.slice(0, count)
  }

  if (count <= 9) {
    const base: YopeWallSlot[] = [
      { cxPct: 16, cyPct: 18, widthPct: 48, maxHeightPct: 34, angleDeg: -7.4, zOrder: 1 },
      { cxPct: 52, cyPct: 16, widthPct: 48, maxHeightPct: 34, angleDeg: 3.4, zOrder: 2 },
      { cxPct: 86, cyPct: 20, widthPct: 48, maxHeightPct: 34, angleDeg: 6.8, zOrder: 3 },
      { cxPct: 14, cyPct: 49, widthPct: 48, maxHeightPct: 35, angleDeg: 5.2, zOrder: 4 },
      { cxPct: 86, cyPct: 51, widthPct: 48, maxHeightPct: 35, angleDeg: -5.4, zOrder: 5 },
      { cxPct: 50, cyPct: 48, widthPct: 54, maxHeightPct: 38, angleDeg: -2.0, zOrder: 9 },
      { cxPct: 18, cyPct: 81, widthPct: 48, maxHeightPct: 34, angleDeg: -4.8, zOrder: 6 },
      { cxPct: 52, cyPct: 82, widthPct: 48, maxHeightPct: 34, angleDeg: 4.0, zOrder: 7 },
      { cxPct: 85, cyPct: 80, widthPct: 48, maxHeightPct: 34, angleDeg: -6.2, zOrder: 8 },
    ]
    return base.slice(0, count)
  }

  // 10 a 12 siluetas: tapiz Yope edge-to-edge completo cubriendo toda la pantalla
  const base12: YopeWallSlot[] = [
    { cxPct: 14, cyPct: 14, widthPct: 46, maxHeightPct: 30, angleDeg: -7.5, zOrder: 1 },
    { cxPct: 50, cyPct: 12, widthPct: 46, maxHeightPct: 30, angleDeg: 2.8, zOrder: 2 },
    { cxPct: 86, cyPct: 15, widthPct: 46, maxHeightPct: 30, angleDeg: 6.8, zOrder: 3 },
    { cxPct: 12, cyPct: 38, widthPct: 46, maxHeightPct: 31, angleDeg: 5.4, zOrder: 4 },
    { cxPct: 88, cyPct: 40, widthPct: 46, maxHeightPct: 31, angleDeg: -5.8, zOrder: 5 },
    { cxPct: 49, cyPct: 36, widthPct: 52, maxHeightPct: 34, angleDeg: -2.4, zOrder: 11 },
    { cxPct: 14, cyPct: 63, widthPct: 46, maxHeightPct: 31, angleDeg: -5.2, zOrder: 6 },
    { cxPct: 86, cyPct: 65, widthPct: 46, maxHeightPct: 31, angleDeg: 4.8, zOrder: 7 },
    { cxPct: 51, cyPct: 62, widthPct: 52, maxHeightPct: 34, angleDeg: 2.2, zOrder: 12 },
    { cxPct: 16, cyPct: 86, widthPct: 46, maxHeightPct: 30, angleDeg: 4.2, zOrder: 8 },
    { cxPct: 50, cyPct: 88, widthPct: 48, maxHeightPct: 30, angleDeg: -3.4, zOrder: 9 },
    { cxPct: 85, cyPct: 86, widthPct: 46, maxHeightPct: 30, angleDeg: -6.0, zOrder: 10 },
  ]

  return base12.slice(0, count)
}
