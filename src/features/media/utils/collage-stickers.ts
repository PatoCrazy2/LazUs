import { getSilkThemeById, type RgbTuple, type SilkThemePalette } from '../../../lib/silkThemeStore'

export type CollageTheme = 'light' | 'night'

function rgbTupleToRgba(rgb: RgbTuple, alpha = 1): string {
  const r = Math.round(rgb[0] * 255)
  const g = Math.round(rgb[1] * 255)
  const b = Math.round(rgb[2] * 255)
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export interface CollagePalette {
  isNight: boolean
  bgStart: string
  bgMid: string
  bgEnd: string
  dotColor: string
  primaryText: string
  mutedText: string
  accent: string
  accentSoft: string
  blushBg: string
  cardBg: string
  cardBorder: string
  cardInnerHighlight: string
  shadowColor: string
  stickerShadow: string
  silk: SilkThemePalette
}

export function getCollagePalette(silkPalette?: SilkThemePalette): CollagePalette {
  const silk = silkPalette ?? getSilkThemeById('rose')
  return {
    isNight: false,
    bgStart: silk.themeColor,
    bgMid: rgbTupleToRgba(silk.c3, 1),
    bgEnd: rgbTupleToRgba(silk.c2, 1),
    dotColor: 'rgba(255, 255, 255, 0.28)',
    primaryText: '#18181B',
    mutedText: '#475569',
    accent: silk.brandMagenta,
    accentSoft: silk.brandBlush,
    blushBg: silk.brandBlush,
    cardBg: 'rgba(255, 255, 255, 0.88)',
    cardBorder: 'rgba(255, 255, 255, 0.96)',
    cardInnerHighlight: 'rgba(255, 255, 255, 0.45)',
    shadowColor: 'rgba(24, 24, 27, 0.16)',
    stickerShadow: 'rgba(24, 24, 27, 0.22)',
    silk,
  }
}

export function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

export const PORTRAIT_BACKDROP_FOCAL_Y = 0.24

/**
 * Determina si una foto vertical (retrato) se está encuadrando en un slot más ancho
 * donde un recorte vertical centrado cortaría cabezas/rostros.
 */
export function shouldUseUpperBackdropFocal(imgRatio: number, boxRatio: number): boolean {
  return (
    Number.isFinite(imgRatio) &&
    Number.isFinite(boxRatio) &&
    imgRatio > 0 &&
    imgRatio < 0.98 &&
    boxRatio > imgRatio * 1.05
  )
}

export function computeCoverSourceRect(
  imgWidth: number,
  imgHeight: number,
  boxWidth: number,
  boxHeight: number,
  focalY?: number
): { sx: number; sy: number; sw: number; sh: number; effectiveFocalY: number } {
  const safeImgW = Math.max(1, imgWidth)
  const safeImgH = Math.max(1, imgHeight)
  const imgRatio = safeImgW / safeImgH
  const boxRatio = Math.max(1, boxWidth) / Math.max(1, boxHeight)

  let sx = 0
  let sy = 0
  let sw = safeImgW
  let sh = safeImgH
  let effectiveFocalY = 0.5

  if (imgRatio > boxRatio) {
    sw = safeImgH * boxRatio
    sx = (safeImgW - sw) / 2
  } else {
    sh = safeImgW / boxRatio
    effectiveFocalY =
      typeof focalY === 'number' && Number.isFinite(focalY)
        ? Math.max(0, Math.min(1, focalY))
        : shouldUseUpperBackdropFocal(imgRatio, boxRatio)
          ? PORTRAIT_BACKDROP_FOCAL_Y
          : 0.5
    sy = (safeImgH - sh) * effectiveFocalY
  }

  return { sx, sy, sw, sh, effectiveFocalY }
}

export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  focalY?: number
): void {
  const imgW = img.naturalWidth || img.width
  const imgH = img.naturalHeight || img.height
  const { sx, sy, sw, sh } = computeCoverSourceRect(imgW, imgH, w, h, focalY)

  ctx.save()
  drawRoundedRectPath(ctx, x, y, w, h, radius)
  ctx.clip()
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
  ctx.restore()
}

/**
 * Fondo Liquid Silk dinámico sincronizado con el tema activo del usuario en `silkThemeStore`.
 */
export function drawCollageBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: CollagePalette
): void {
  const { c0, c1, c2, c3 } = palette.silk

  // Base seda diagonal usando c2 -> c1 -> c2 (igual que fallbackBackground del LiquidSilkBackground)
  const bg = ctx.createLinearGradient(0, 0, width, height)
  bg.addColorStop(0, rgbTupleToRgba(c3, 1))
  bg.addColorStop(0.45, rgbTupleToRgba(c2, 1))
  bg.addColorStop(1, rgbTupleToRgba(c1, 0.86))
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  // Pliegues suaves tipo seda líquida (crestas perladas c3 + valles c0/c1)
  const silkFolds = [
    { x: width * 0.2, y: height * 0.18, r: 780, inner: rgbTupleToRgba(c3, 0.92), mid: rgbTupleToRgba(c2, 0.52) },
    { x: width * 0.86, y: height * 0.36, r: 680, inner: rgbTupleToRgba(c1, 0.48), mid: rgbTupleToRgba(c0, 0.16) },
    { x: width * 0.78, y: height * 0.74, r: 760, inner: rgbTupleToRgba(c3, 0.88), mid: rgbTupleToRgba(c2, 0.48) },
    { x: width * 0.18, y: height * 0.88, r: 660, inner: rgbTupleToRgba(c0, 0.26), mid: rgbTupleToRgba(c1, 0.12) },
  ]

  for (const fold of silkFolds) {
    const grad = ctx.createRadialGradient(fold.x, fold.y, 40, fold.x, fold.y, fold.r)
    grad.addColorStop(0, fold.inner)
    grad.addColorStop(0.55, fold.mid)
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
  }

  // Velo perlado superior para garantizar legibilidad de la cabecera sobre cualquier tema
  const topVeil = ctx.createLinearGradient(0, 0, 0, 380)
  topVeil.addColorStop(0, 'rgba(255, 255, 255, 0.56)')
  topVeil.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = topVeil
  ctx.fillRect(0, 0, width, 380)
}

/**
 * Fondo Seda Obsidiana (negro profundo `#07080D` con resplandores suaves del tema activo)
 * compartido entre la exportación 9:16 del Modo LazUs y el horneado WebP de bloques del mural.
 */
export function drawObsidianSilkBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: CollagePalette
): void {
  ctx.fillStyle = '#07080D'
  ctx.fillRect(0, 0, width, height)

  const glowTop = ctx.createRadialGradient(
    width * 0.18,
    height * 0.12,
    0,
    width * 0.18,
    height * 0.12,
    width * 0.85
  )
  glowTop.addColorStop(0, `${palette.silk.brandMagenta}2A`)
  glowTop.addColorStop(1, 'rgba(7, 8, 13, 0)')
  ctx.fillStyle = glowTop
  ctx.fillRect(0, 0, width, height)

  const glowBottom = ctx.createRadialGradient(
    width * 0.86,
    height * 0.84,
    0,
    width * 0.86,
    height * 0.84,
    width * 0.8
  )
  glowBottom.addColorStop(0, `${palette.silk.brandPink}22`)
  glowBottom.addColorStop(1, 'rgba(7, 8, 13, 0)')
  ctx.fillStyle = glowBottom
  ctx.fillRect(0, 0, width, height)

  const silkFold = ctx.createLinearGradient(0, 0, width, height)
  silkFold.addColorStop(0, 'rgba(255, 255, 255, 0.04)')
  silkFold.addColorStop(0.45, 'rgba(255, 255, 255, 0)')
  silkFold.addColorStop(1, 'rgba(255, 255, 255, 0.025)')
  ctx.fillStyle = silkFold
  ctx.fillRect(0, 0, width, height)
}

export interface DieCutSilhouetteOptions {
  cx: number
  cy: number
  maxWidth: number
  maxHeight: number
  angleDeg: number
  image: HTMLImageElement
  borderWidth?: number
  borderColor?: string
  shadowColor?: string
}

/**
 * Dibuja una silueta PNG transparente estilo Yope (sin contorno blanco por defecto,
 * con sombra suave de profundidad) o con contorno blanco opcional si `borderWidth > 0`.
 */
export function drawDieCutSilhouette(
  ctx: CanvasRenderingContext2D,
  options: DieCutSilhouetteOptions
): void {
  const {
    cx,
    cy,
    maxWidth,
    maxHeight,
    angleDeg,
    image,
    borderWidth = 0,
    borderColor = '#FFFFFF',
    shadowColor = 'rgba(15, 23, 42, 0.30)',
  } = options

  const natW = Math.max(1, image.naturalWidth || image.width)
  const natH = Math.max(1, image.naturalHeight || image.height)

  // Ajustar proporcionalmente dentro del slot
  const innerMaxW = Math.max(40, maxWidth - borderWidth * 2)
  const innerMaxH = Math.max(40, maxHeight - borderWidth * 2)
  const scale = Math.min(innerMaxW / natW, innerMaxH / natH)
  const drawW = Math.max(1, Math.round(natW * scale))
  const drawH = Math.max(1, Math.round(natH * scale))

  if (borderWidth <= 0) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate((angleDeg * Math.PI) / 180)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.shadowColor = shadowColor
    ctx.shadowBlur = 24
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 12
    ctx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH)
    ctx.restore()
    return
  }

  const pad = Math.ceil(borderWidth + 4)
  const offW = drawW + pad * 2
  const offH = drawH + pad * 2

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = drawW
  maskCanvas.height = drawH
  const maskCtx = maskCanvas.getContext('2d')

  const stickerCanvas = document.createElement('canvas')
  stickerCanvas.width = offW
  stickerCanvas.height = offH
  const stickerCtx = stickerCanvas.getContext('2d')

  if (!maskCtx || !stickerCtx) {
    maskCanvas.width = 0
    maskCanvas.height = 0
    stickerCanvas.width = 0
    stickerCanvas.height = 0
    return
  }

  try {
    // 1. Generar silueta blanca sólida a partir del canal alfa del recorte
    maskCtx.imageSmoothingEnabled = true
    maskCtx.imageSmoothingQuality = 'high'
    maskCtx.drawImage(image, 0, 0, drawW, drawH)
    maskCtx.globalCompositeOperation = 'source-in'
    maskCtx.fillStyle = borderColor
    maskCtx.fillRect(0, 0, drawW, drawH)

    // 2. Dilatar el contorno blanco en 16 direcciones radiales para un borde die-cut uniforme
    stickerCtx.imageSmoothingEnabled = true
    stickerCtx.imageSmoothingQuality = 'high'
    const steps = 16
    for (let i = 0; i < steps; i++) {
      const theta = (i / steps) * Math.PI * 2
      const ox = Math.cos(theta) * borderWidth
      const oy = Math.sin(theta) * borderWidth
      stickerCtx.drawImage(maskCanvas, pad + ox, pad + oy)
    }
    // Anillo intermedio para evitar micro-huecos en bordes delgados
    const innerSteps = 8
    for (let i = 0; i < innerSteps; i++) {
      const theta = (i / innerSteps) * Math.PI * 2
      const ox = Math.cos(theta) * (borderWidth * 0.5)
      const oy = Math.sin(theta) * (borderWidth * 0.5)
      stickerCtx.drawImage(maskCanvas, pad + ox, pad + oy)
    }

    // 3. Estampar la silueta original a color encima del contorno blanco
    stickerCtx.drawImage(image, pad, pad, drawW, drawH)

    // 4. Pintar en el lienzo principal con rotación y sombra de elevación
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate((angleDeg * Math.PI) / 180)
    ctx.shadowColor = shadowColor
    ctx.shadowBlur = 28
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 14
    ctx.drawImage(stickerCanvas, -offW / 2, -offH / 2, offW, offH)
    ctx.restore()
  } finally {
    maskCanvas.width = 0
    maskCanvas.height = 0
    stickerCanvas.width = 0
    stickerCanvas.height = 0
  }
}
