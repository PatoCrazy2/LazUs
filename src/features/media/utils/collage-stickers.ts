import { ACTIVITY_CATEGORY_META, type ActivityCategory } from '../../../../shared'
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
  const { sx, sy, sw, sh } = computeCoverSourceRect(img.width, img.height, w, h, focalY)

  ctx.save()
  drawRoundedRectPath(ctx, x, y, w, h, radius)
  ctx.clip()
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
  ctx.restore()
}

export function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): number {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return y

  let line = ''
  let currentY = y
  let lineCount = 0

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    const candidate = line ? `${line} ${word}` : word
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lineCount++
      if (lineCount >= maxLines) {
        let truncated = line
        while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
          truncated = truncated.slice(0, -1)
        }
        ctx.fillText(`${truncated}…`, x, currentY)
        return currentY + lineHeight
      }
      ctx.fillText(line, x, currentY)
      currentY += lineHeight
      line = word
    } else {
      line = candidate
    }
  }

  if (line) {
    ctx.fillText(line, x, currentY)
    currentY += lineHeight
  }
  return currentY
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

/**
 * Tira de cinta translúcida esmerilada (washi tape) para sujetar Polaroids y tarjetas.
 */
export function drawTranslucentTape(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  width: number,
  height: number,
  angleDeg: number,
  isNight: boolean
): void {
  ctx.save()
  ctx.translate(centerX, centerY)
  ctx.rotate((angleDeg * Math.PI) / 180)

  const hw = width / 2
  const hh = height / 2

  ctx.shadowColor = isNight ? 'rgba(0,0,0,0.35)' : 'rgba(15,23,42,0.12)'
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 3

  // Borde ligeramente rasgado en los extremos
  ctx.beginPath()
  ctx.moveTo(-hw + 3, -hh)
  ctx.lineTo(hw - 3, -hh)
  ctx.lineTo(hw, -hh * 0.35)
  ctx.lineTo(hw - 4, hh * 0.25)
  ctx.lineTo(hw - 1, hh)
  ctx.lineTo(-hw + 2, hh)
  ctx.lineTo(-hw - 2, hh * 0.2)
  ctx.lineTo(-hw + 2, -hh * 0.35)
  ctx.closePath()

  const tapeGrad = ctx.createLinearGradient(-hw, -hh, hw, hh)
  if (isNight) {
    tapeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.26)')
    tapeGrad.addColorStop(0.5, 'rgba(226, 232, 240, 0.16)')
    tapeGrad.addColorStop(1, 'rgba(255, 255, 255, 0.24)')
  } else {
    tapeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)')
    tapeGrad.addColorStop(0.45, 'rgba(241, 245, 249, 0.54)')
    tapeGrad.addColorStop(1, 'rgba(255, 255, 255, 0.68)')
  }
  ctx.fillStyle = tapeGrad
  ctx.fill()

  ctx.shadowColor = 'transparent'
  ctx.strokeStyle = isNight ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.85)'
  ctx.lineWidth = 1.2
  ctx.stroke()

  // Brillo fino en la cinta
  ctx.fillStyle = isNight ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.4)'
  ctx.fillRect(-hw + 10, -hh + 4, width - 20, 4)

  ctx.restore()
}

export interface GlossyPolaroidOptions {
  cx: number
  cy: number
  width: number
  height: number
  angleDeg: number
  image: HTMLImageElement
  caption?: string | null
  dateLabel?: string | null
  showTape?: boolean
  tapeAngleDeg?: number
  isNight?: boolean
}

/**
 * Dibuja un marco Polaroid en papel fotográfico blanco brillante inspirado en
 * `docs/references/Glossy White Polaroid Frame.png`: bordes suaves, pie ancho,
 * reflejo especular diagonal sutil, sombra realista y cinta translúcida opcional.
 */
export function drawGlossyPolaroid(
  ctx: CanvasRenderingContext2D,
  opts: GlossyPolaroidOptions
): void {
  const {
    cx,
    cy,
    width: w,
    height: h,
    angleDeg,
    image,
    caption,
    dateLabel,
    showTape = true,
    tapeAngleDeg = -angleDeg * 0.45 + 3,
    isNight = false,
  } = opts

  const radius = Math.max(10, Math.round(w * 0.036))
  const padSide = Math.round(w * 0.072)
  const padTop = Math.round(w * 0.072)
  const chinH = Math.round(h * 0.205)
  const photoW = w - padSide * 2
  const photoH = h - padTop - chinH

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)

  const x = -w / 2
  const y = -h / 2

  // 1. Sombra realista en 2 capas (contacto + ambiental)
  ctx.save()
  ctx.shadowColor = isNight ? 'rgba(0, 0, 0, 0.62)' : 'rgba(15, 23, 42, 0.22)'
  ctx.shadowBlur = Math.max(22, w * 0.075)
  ctx.shadowOffsetX = Math.sin((angleDeg * Math.PI) / 180) * 6
  ctx.shadowOffsetY = Math.max(12, w * 0.035)

  // Cuerpo de papel fotográfico blanco perlado
  const paperGrad = ctx.createLinearGradient(x, y, x + w, y + h)
  paperGrad.addColorStop(0, '#FFFFFF')
  paperGrad.addColorStop(0.55, '#F6F7FA')
  paperGrad.addColorStop(1, '#EAECEF')
  ctx.fillStyle = paperGrad
  drawRoundedRectPath(ctx, x, y, w, h, radius)
  ctx.fill()
  ctx.restore()

  // Bisel sutil del papel fotográfico
  ctx.save()
  drawRoundedRectPath(ctx, x, y, w, h, radius)
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.85)'
  ctx.lineWidth = Math.max(1.5, w * 0.004)
  ctx.stroke()

  // Borde especular interno superior-izquierdo
  drawRoundedRectPath(ctx, x + 2, y + 2, w - 4, h - 4, Math.max(6, radius - 2))
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)'
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.restore()

  // 2. Ventana de la foto con borde hundido realista
  const px = x + padSide
  const py = y + padTop
  const photoRadius = Math.max(4, Math.round(w * 0.012))

  drawCoverImage(ctx, image, px, py, photoW, photoH, photoRadius)

  // Sombra interior fina en el recorte de la fotografía
  ctx.save()
  drawRoundedRectPath(ctx, px, py, photoW, photoH, photoRadius)
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)'
  ctx.lineWidth = Math.max(1.5, w * 0.004)
  ctx.stroke()
  ctx.restore()

  // 3. Reflejo especular diagonal brillante (signature look de Glossy White Polaroid Frame.png)
  ctx.save()
  drawRoundedRectPath(ctx, x, y, w, h, radius)
  ctx.clip()

  // Haz diagonal superior derecho
  const sheen1 = ctx.createLinearGradient(x + w * 0.55, y, x + w * 1.05, y + h * 0.55)
  sheen1.addColorStop(0, 'rgba(255, 255, 255, 0)')
  sheen1.addColorStop(0.45, 'rgba(255, 255, 255, 0.34)')
  sheen1.addColorStop(0.55, 'rgba(255, 255, 255, 0.56)')
  sheen1.addColorStop(0.68, 'rgba(255, 255, 255, 0.14)')
  sheen1.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = sheen1
  ctx.fillRect(x, y, w, h)

  // Haz diagonal inferior derecho sobre el papel blanco (como en la referencia)
  const sheen2 = ctx.createLinearGradient(x + w * 0.48, y + h * 0.62, x + w * 1.02, y + h * 1.04)
  sheen2.addColorStop(0, 'rgba(255, 255, 255, 0)')
  sheen2.addColorStop(0.42, 'rgba(255, 255, 255, 0.12)')
  sheen2.addColorStop(0.55, 'rgba(255, 255, 255, 0.78)')
  sheen2.addColorStop(0.68, 'rgba(255, 255, 255, 0.16)')
  sheen2.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = sheen2
  ctx.fillRect(x, y, w, h)
  ctx.restore()

  // 4. Pie de foto manuscrito/editorial en el margen inferior
  const footerText = [dateLabel, caption].filter(Boolean).join(' · ')
  if (footerText && w >= 240) {
    const fontSize = Math.max(15, Math.min(24, Math.round(w * 0.044)))
    ctx.save()
    ctx.fillStyle = '#334155'
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    let clipped = footerText.trim()
    const maxTextW = photoW - 8
    while (clipped.length > 3 && ctx.measureText(clipped).width > maxTextW) {
      clipped = `${clipped.slice(0, -2)}…`
    }
    ctx.fillText(clipped, 0, y + h - chinH * 0.48)
    ctx.restore()
  }

  ctx.restore()

  // 5. Cinta translúcida en el borde superior (dibujada en coords globales para alinear sobre la foto)
  if (showTape) {
    const rad = (angleDeg * Math.PI) / 180
    const tapeOffsetY = -h / 2 + 4
    const tapeX = cx - Math.sin(rad) * tapeOffsetY
    const tapeY = cy + Math.cos(rad) * tapeOffsetY
    drawTranslucentTape(
      ctx,
      tapeX,
      tapeY,
      Math.max(82, Math.round(w * 0.31)),
      Math.max(24, Math.round(w * 0.072)),
      tapeAngleDeg,
      isNight
    )
  }
}

// ============================================================================
// Motor de Stickers Die-Cut con borde blanco grueso + sombra suave
// Inspirado en `docs/references/Glossy Chrome Heart Sticker.png`
// ============================================================================

function traceScallopedCirclePath(
  ctx: CanvasRenderingContext2D,
  radius: number,
  lobes = 10,
  amplitude = 0.085
): void {
  const steps = lobes * 16
  ctx.beginPath()
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2
    const r = radius * (1 + amplitude * Math.sin(theta * lobes))
    const px = Math.cos(theta) * r
    const py = Math.sin(theta) * r
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
}

function traceHeartPath(ctx: CanvasRenderingContext2D, size: number): void {
  const s = size
  ctx.beginPath()
  ctx.moveTo(0, s * 0.34)
  ctx.bezierCurveTo(s * 0.04, s * 0.14, s * 0.48, -s * 0.18, s * 0.56, -s * 0.18)
  ctx.bezierCurveTo(s * 0.92, -s * 0.18, s * 0.95, s * 0.34, s * 0.62, s * 0.62)
  ctx.bezierCurveTo(s * 0.34, s * 0.86, s * 0.1, s * 0.96, 0, s * 1.05)
  ctx.bezierCurveTo(-s * 0.1, s * 0.96, -s * 0.34, s * 0.86, -s * 0.62, s * 0.62)
  ctx.bezierCurveTo(-s * 0.95, s * 0.34, -s * 0.92, -s * 0.18, -s * 0.56, -s * 0.18)
  ctx.bezierCurveTo(-s * 0.48, -s * 0.18, -s * 0.04, s * 0.14, 0, s * 0.34)
  ctx.closePath()
}

function traceFourPointStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
): void {
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2
    const r = i % 2 === 0 ? outerR : innerR
    const x = cx + Math.cos(angle) * r
    const y = cy + Math.sin(angle) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

/**
 * Sticker icónico: Corazón Cromado Líquido dentro de domo metálico con recorte ondulado blanco.
 * Basado directamente en `docs/references/Glossy Chrome Heart Sticker.png`.
 */
export function drawChromeHeartSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angleDeg = 8,
  isNight = false
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)

  // 1. Respaldo die-cut blanco ondulado con sombra suave
  ctx.save()
  ctx.shadowColor = isNight ? 'rgba(0, 0, 0, 0.62)' : 'rgba(15, 23, 42, 0.26)'
  ctx.shadowBlur = radius * 0.36
  ctx.shadowOffsetY = radius * 0.12
  traceScallopedCirclePath(ctx, radius, 10, 0.07)
  const whiteGrad = ctx.createLinearGradient(-radius, -radius, radius, radius)
  whiteGrad.addColorStop(0, '#FFFFFF')
  whiteGrad.addColorStop(0.65, '#F4F6FA')
  whiteGrad.addColorStop(1, '#E2E8F0')
  ctx.fillStyle = whiteGrad
  ctx.fill()
  ctx.restore()

  // Borde fino brillante del vinilo blanco
  traceScallopedCirclePath(ctx, radius, 10, 0.07)
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'
  ctx.lineWidth = 2
  ctx.stroke()

  // 2. Domo metálico líquido (cromo plateado-azulado con reflejos profundos)
  const domeR = radius * 0.78
  ctx.save()
  ctx.beginPath()
  ctx.arc(0, 0, domeR, 0, Math.PI * 2)
  ctx.closePath()

  const domeGrad = ctx.createRadialGradient(
    -domeR * 0.25,
    -domeR * 0.38,
    domeR * 0.05,
    0,
    0,
    domeR * 1.05
  )
  domeGrad.addColorStop(0, '#FFFFFF')
  domeGrad.addColorStop(0.24, '#C7D8F4')
  domeGrad.addColorStop(0.48, '#3B4D75')
  domeGrad.addColorStop(0.68, '#131A2C')
  domeGrad.addColorStop(0.84, '#9DB4DF')
  domeGrad.addColorStop(0.95, '#EFF6FF')
  domeGrad.addColorStop(1, '#2B3A5C')
  ctx.fillStyle = domeGrad
  ctx.fill()

  ctx.clip()

  // Banda de horizonte líquido tipo cromo
  const bandGrad = ctx.createLinearGradient(-domeR, -domeR * 0.4, domeR, domeR * 0.6)
  bandGrad.addColorStop(0, 'rgba(255, 255, 255, 0.65)')
  bandGrad.addColorStop(0.32, 'rgba(147, 197, 253, 0.25)')
  bandGrad.addColorStop(0.55, 'rgba(15, 23, 42, 0.55)')
  bandGrad.addColorStop(0.82, 'rgba(224, 242, 254, 0.72)')
  bandGrad.addColorStop(1, 'rgba(255, 255, 255, 0.2)')
  ctx.fillStyle = bandGrad
  ctx.beginPath()
  ctx.ellipse(0, domeR * 0.1, domeR * 1.1, domeR * 0.48, -0.25, 0, Math.PI * 2)
  ctx.fill()

  // Brillo especular superior tipo cápsula de cristal
  const topHighlight = ctx.createRadialGradient(
    domeR * 0.14,
    -domeR * 0.56,
    2,
    domeR * 0.1,
    -domeR * 0.52,
    domeR * 0.55
  )
  topHighlight.addColorStop(0, 'rgba(255, 255, 255, 0.95)')
  topHighlight.addColorStop(0.45, 'rgba(224, 242, 254, 0.45)')
  topHighlight.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = topHighlight
  ctx.fillRect(-domeR, -domeR, domeR * 2, domeR * 2)

  // 3. Corazón 3D cromado en relieve al centro
  ctx.save()
  ctx.translate(0, -domeR * 0.36)
  const heartSize = domeR * 0.62

  // Sombra interior del relieve del corazón
  ctx.shadowColor = 'rgba(8, 12, 24, 0.72)'
  ctx.shadowBlur = domeR * 0.18
  ctx.shadowOffsetY = domeR * 0.08
  traceHeartPath(ctx, heartSize)
  const heartGrad = ctx.createLinearGradient(-heartSize, -heartSize * 0.2, heartSize, heartSize)
  heartGrad.addColorStop(0, '#FFFFFF')
  heartGrad.addColorStop(0.26, '#AFC7EE')
  heartGrad.addColorStop(0.52, '#1A243D')
  heartGrad.addColorStop(0.75, '#D4E4FC')
  heartGrad.addColorStop(1, '#31446D')
  ctx.fillStyle = heartGrad
  ctx.fill()

  // Contorno metálico brillante del corazón
  ctx.shadowColor = 'transparent'
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)'
  ctx.lineWidth = Math.max(2, radius * 0.032)
  ctx.stroke()

  // Destello interior del lóbulo izquierdo y derecho
  ctx.beginPath()
  ctx.ellipse(-heartSize * 0.32, heartSize * 0.12, heartSize * 0.18, heartSize * 0.08, -0.5, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.fill()

  ctx.beginPath()
  ctx.ellipse(heartSize * 0.28, heartSize * 0.38, heartSize * 0.2, heartSize * 0.07, -0.7, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(219, 234, 254, 0.65)'
  ctx.fill()
  ctx.restore()

  ctx.restore()

  // Aro exterior del domo cromado
  ctx.beginPath()
  ctx.arc(0, 0, domeR, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.lineWidth = Math.max(2, radius * 0.028)
  ctx.stroke()

  ctx.restore()
}

/**
 * Sticker die-cut tipo pill con borde blanco grueso (para frases cortas, rachas, fechas y categorías).
 */
export function drawDieCutPillSticker(
  ctx: CanvasRenderingContext2D,
  opts: {
    cx: number
    cy: number
    text: string
    angleDeg?: number
    bgStart?: string
    bgEnd?: string
    textColor?: string
    fontSize?: number
    isNight?: boolean
  }
): void {
  const {
    cx,
    cy,
    text,
    angleDeg = -4,
    bgStart = '#FF2E93',
    bgEnd = '#8B5CF6',
    textColor = '#FFFFFF',
    fontSize = 24,
    isNight = false,
  } = opts

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`

  const textW = ctx.measureText(text).width
  const padX = Math.round(fontSize * 0.95)
  const padY = Math.round(fontSize * 0.46)
  const innerW = textW + padX * 2
  const innerH = fontSize + padY * 2
  const borderW = Math.max(8, Math.round(fontSize * 0.34))
  const outerW = innerW + borderW * 2
  const outerH = innerH + borderW * 2

  // 1. Contorno blanco die-cut + sombra
  ctx.save()
  ctx.shadowColor = isNight ? 'rgba(0, 0, 0, 0.56)' : 'rgba(15, 23, 42, 0.22)'
  ctx.shadowBlur = 18
  ctx.shadowOffsetY = 6
  ctx.fillStyle = '#FFFFFF'
  drawRoundedRectPath(ctx, -outerW / 2, -outerH / 2, outerW, outerH, outerH / 2)
  ctx.fill()
  ctx.restore()

  // 2. Interior degradado glossy
  const grad = ctx.createLinearGradient(-innerW / 2, -innerH / 2, innerW / 2, innerH / 2)
  grad.addColorStop(0, bgStart)
  grad.addColorStop(1, bgEnd)
  ctx.fillStyle = grad
  drawRoundedRectPath(ctx, -innerW / 2, -innerH / 2, innerW, innerH, innerH / 2)
  ctx.fill()

  // Brillo superior glossy dentro del pill
  ctx.save()
  drawRoundedRectPath(ctx, -innerW / 2, -innerH / 2, innerW, innerH, innerH / 2)
  ctx.clip()
  const gloss = ctx.createLinearGradient(0, -innerH / 2, 0, 0)
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.42)')
  gloss.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = gloss
  ctx.fillRect(-innerW / 2, -innerH / 2, innerW, innerH / 2)
  ctx.restore()

  // 3. Texto centrado
  ctx.fillStyle = textColor
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 0, 1)

  ctx.restore()
}

/**
 * Sticker die-cut de chispas/estrellas cromadas con borde blanco grueso.
 */
export function drawSparkleSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angleDeg = 10,
  isNight = false
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)

  // Respaldo blanco die-cut grueso alrededor de la estrella
  ctx.save()
  ctx.shadowColor = isNight ? 'rgba(0,0,0,0.55)' : 'rgba(15,23,42,0.22)'
  ctx.shadowBlur = 16
  ctx.shadowOffsetY = 5
  traceFourPointStarPath(ctx, 0, 0, size * 1.22, size * 0.44)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineWidth = Math.max(8, size * 0.22)
  ctx.stroke()
  ctx.restore()

  // Estrella interior cromada rosa-lavanda
  traceFourPointStarPath(ctx, 0, 0, size, size * 0.28)
  const starGrad = ctx.createLinearGradient(-size, -size, size, size)
  starGrad.addColorStop(0, '#FFF1F7')
  starGrad.addColorStop(0.38, '#FF5CA8')
  starGrad.addColorStop(0.72, '#8B5CF6')
  starGrad.addColorStop(1, '#DBEAFE')
  ctx.fillStyle = starGrad
  ctx.fill()

  // Destello central blanco
  traceFourPointStarPath(ctx, -size * 0.08, -size * 0.08, size * 0.42, size * 0.12)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.fill()

  // Mini chispa satélite con borde blanco
  ctx.save()
  ctx.translate(size * 0.92, -size * 0.62)
  traceFourPointStarPath(ctx, 0, 0, size * 0.44, size * 0.17)
  ctx.fillStyle = '#FFFFFF'
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineWidth = Math.max(5, size * 0.14)
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.fill()

  traceFourPointStarPath(ctx, 0, 0, size * 0.34, size * 0.1)
  ctx.fillStyle = '#F59E0B'
  ctx.fill()
  ctx.restore()

  ctx.restore()
}

/**
 * Sticker die-cut circular de nota musical cromada.
 */
export function drawMusicNoteSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angleDeg = -10,
  isNight = false
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)

  // Respaldo blanco die-cut
  ctx.save()
  ctx.shadowColor = isNight ? 'rgba(0,0,0,0.56)' : 'rgba(15,23,42,0.24)'
  ctx.shadowBlur = 18
  ctx.shadowOffsetY = 6
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.restore()

  // Disco degradado iridiscente
  const innerR = radius * 0.82
  ctx.beginPath()
  ctx.arc(0, 0, innerR, 0, Math.PI * 2)
  const discGrad = ctx.createLinearGradient(-innerR, -innerR, innerR, innerR)
  discGrad.addColorStop(0, '#0EA5E9')
  discGrad.addColorStop(0.5, '#8B5CF6')
  discGrad.addColorStop(1, '#EC4899')
  ctx.fillStyle = discGrad
  ctx.fill()

  // Brillo superior
  ctx.save()
  ctx.beginPath()
  ctx.arc(0, 0, innerR, 0, Math.PI * 2)
  ctx.clip()
  ctx.fillStyle = 'rgba(255,255,255,0.28)'
  ctx.beginPath()
  ctx.ellipse(-innerR * 0.2, -innerR * 0.55, innerR * 0.78, innerR * 0.42, -0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Doble nota musical blanca nítida
  const s = innerR * 0.55
  ctx.fillStyle = '#FFFFFF'
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineWidth = Math.max(4, radius * 0.1)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  ctx.beginPath()
  ctx.moveTo(-s * 0.35, s * 0.42)
  ctx.lineTo(-s * 0.35, -s * 0.45)
  ctx.lineTo(s * 0.55, -s * 0.65)
  ctx.lineTo(s * 0.55, s * 0.25)
  ctx.stroke()

  ctx.beginPath()
  ctx.ellipse(-s * 0.52, s * 0.46, s * 0.24, s * 0.17, -0.35, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(s * 0.38, s * 0.28, s * 0.24, s * 0.17, -0.35, 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
}

/**
 * Sticker die-cut de cámara retro instantánea con lente cromado.
 */
export function drawCameraSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angleDeg = -8,
  isNight = false
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)

  const w = size * 1.45
  const h = size * 1.06
  const pad = Math.max(8, size * 0.18)

  // Respaldo blanco die-cut
  ctx.save()
  ctx.shadowColor = isNight ? 'rgba(0,0,0,0.56)' : 'rgba(15,23,42,0.22)'
  ctx.shadowBlur = 18
  ctx.shadowOffsetY = 6
  ctx.fillStyle = '#FFFFFF'
  drawRoundedRectPath(ctx, -w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2, h * 0.32)
  ctx.fill()
  ctx.restore()

  // Cuerpo rosa perlado
  const bodyGrad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2)
  bodyGrad.addColorStop(0, '#FFE4F0')
  bodyGrad.addColorStop(0.5, '#F9A8D4')
  bodyGrad.addColorStop(1, '#F472B6')
  ctx.fillStyle = bodyGrad
  drawRoundedRectPath(ctx, -w / 2, -h / 2, w, h, h * 0.24)
  ctx.fill()

  // Banda superior plateada
  ctx.fillStyle = 'rgba(255,255,255,0.68)'
  drawRoundedRectPath(ctx, -w / 2 + 4, -h / 2 + 4, w - 8, h * 0.28, h * 0.16)
  ctx.fill()

  // Visor flash
  ctx.fillStyle = '#FF2E93'
  ctx.beginPath()
  ctx.arc(w * 0.28, -h * 0.24, size * 0.09, 0, Math.PI * 2)
  ctx.fill()

  // Lente cromado central
  const lensR = h * 0.3
  ctx.beginPath()
  ctx.arc(0, h * 0.06, lensR + 4, 0, Math.PI * 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()

  const lensGrad = ctx.createRadialGradient(-lensR * 0.3, -lensR * 0.2, 2, 0, h * 0.06, lensR)
  lensGrad.addColorStop(0, '#93C5FD')
  lensGrad.addColorStop(0.45, '#1E293B')
  lensGrad.addColorStop(1, '#0F172A')
  ctx.beginPath()
  ctx.arc(0, h * 0.06, lensR, 0, Math.PI * 2)
  ctx.fillStyle = lensGrad
  ctx.fill()

  // Destello del lente
  ctx.beginPath()
  ctx.arc(-lensR * 0.28, h * 0.06 - lensR * 0.26, lensR * 0.22, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255,255,255,0.88)'
  ctx.fill()

  ctx.restore()
}

/**
 * Sticker die-cut de sello postal / fecha (ej. "DIC 2026" o "SEM 48").
 */
export function drawDateStampSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  topLabel: string,
  bottomLabel: string,
  angleDeg = 7,
  isNight = false,
  accentColor = '#FF2E93',
  blushBg = '#FFF5F9'
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)

  const w = 186
  const h = 92
  const pad = 10

  // Fondo blanco die-cut con sombra
  ctx.save()
  ctx.shadowColor = isNight ? 'rgba(0,0,0,0.56)' : 'rgba(15,23,42,0.22)'
  ctx.shadowBlur = 18
  ctx.shadowOffsetY = 6
  ctx.fillStyle = '#FFFFFF'
  drawRoundedRectPath(ctx, -w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2, 24)
  ctx.fill()
  ctx.restore()

  // Marco interior estilo sello de tinta moderna
  ctx.fillStyle = blushBg
  drawRoundedRectPath(ctx, -w / 2, -h / 2, w, h, 16)
  ctx.fill()

  ctx.strokeStyle = accentColor
  ctx.lineWidth = 3
  ctx.setLineDash([7, 5])
  drawRoundedRectPath(ctx, -w / 2 + 6, -h / 2 + 6, w - 12, h - 12, 12)
  ctx.stroke()
  ctx.setLineDash([])

  ctx.fillStyle = accentColor
  ctx.font = '800 18px system-ui, -apple-system, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(topLabel.toUpperCase(), 0, -15)

  ctx.fillStyle = '#18181B'
  ctx.font = '800 26px system-ui, -apple-system, sans-serif'
  ctx.fillText(bottomLabel, 0, 17)

  ctx.restore()
}

/**
 * Sticker die-cut de brújula cromada (para categoría Futuro / Juntos IRL / viajes).
 */
export function drawCompassSticker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angleDeg = 12,
  isNight = false
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)

  ctx.save()
  ctx.shadowColor = isNight ? 'rgba(0,0,0,0.56)' : 'rgba(15,23,42,0.22)'
  ctx.shadowBlur = 16
  ctx.shadowOffsetY = 5
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.restore()

  const innerR = radius * 0.8
  const bg = ctx.createLinearGradient(-innerR, -innerR, innerR, innerR)
  bg.addColorStop(0, '#E0F2FE')
  bg.addColorStop(0.5, '#38BDF8')
  bg.addColorStop(1, '#4F46E5')
  ctx.beginPath()
  ctx.arc(0, 0, innerR, 0, Math.PI * 2)
  ctx.fillStyle = bg
  ctx.fill()

  // Aguja de brújula
  const needle = innerR * 0.68
  ctx.beginPath()
  ctx.moveTo(0, -needle)
  ctx.lineTo(needle * 0.28, 0)
  ctx.lineTo(-needle * 0.28, 0)
  ctx.closePath()
  ctx.fillStyle = '#FF2E93'
  ctx.fill()

  ctx.beginPath()
  ctx.moveTo(0, needle)
  ctx.lineTo(needle * 0.28, 0)
  ctx.lineTo(-needle * 0.28, 0)
  ctx.closePath()
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()

  ctx.beginPath()
  ctx.arc(0, 0, needle * 0.16, 0, Math.PI * 2)
  ctx.fillStyle = '#1E293B'
  ctx.fill()

  ctx.restore()
}

/**
 * Sticker die-cut circular con ícono puro de la categoría (sin texto de respuestas),
 * contorno blanco grueso, sombra suave y disco glossy en el color de ACTIVITY_CATEGORY_META.
 */
export function drawCategoryIconSticker(
  ctx: CanvasRenderingContext2D,
  opts: {
    cx: number
    cy: number
    category: ActivityCategory
    radius?: number
    angleDeg?: number
    isNight?: boolean
  }
): void {
  const { cx, cy, category, radius = 48, angleDeg = -6, isNight = false } = opts
  const meta = ACTIVITY_CATEGORY_META[category]

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)

  // 1. Contorno blanco die-cut grueso + sombra suave
  ctx.save()
  ctx.shadowColor = isNight ? 'rgba(0,0,0,0.58)' : 'rgba(15,23,42,0.24)'
  ctx.shadowBlur = radius * 0.36
  ctx.shadowOffsetY = radius * 0.12
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.restore()

  // 2. Disco interior glossy en color de categoría
  const innerR = radius * 0.8
  ctx.beginPath()
  ctx.arc(0, 0, innerR, 0, Math.PI * 2)
  const bgGrad = ctx.createLinearGradient(-innerR, -innerR, innerR, innerR)
  bgGrad.addColorStop(0, meta.color)
  bgGrad.addColorStop(1, '#1E1B4B')
  ctx.fillStyle = bgGrad
  ctx.fill()

  // Reflejo glossy superior
  ctx.save()
  ctx.beginPath()
  ctx.arc(0, 0, innerR, 0, Math.PI * 2)
  ctx.clip()
  ctx.fillStyle = 'rgba(255,255,255,0.28)'
  ctx.beginPath()
  ctx.ellipse(-innerR * 0.18, -innerR * 0.56, innerR * 0.78, innerR * 0.42, -0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // 3. Ícono blanco geométrico nítido según categoría
  const s = innerR * 0.54
  ctx.fillStyle = '#FFFFFF'
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineWidth = Math.max(3.5, radius * 0.085)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  switch (category) {
    case 'romance':
    case 'gratitude': {
      ctx.save()
      ctx.translate(0, -s * 0.44)
      traceHeartPath(ctx, s * 0.92)
      ctx.fill()
      ctx.restore()
      break
    }
    case 'getting_to_know': {
      traceFourPointStarPath(ctx, 0, 0, s * 0.95, s * 0.32)
      ctx.fill()
      break
    }
    case 'music': {
      ctx.beginPath()
      ctx.moveTo(-s * 0.32, s * 0.42)
      ctx.lineTo(-s * 0.32, -s * 0.45)
      ctx.lineTo(s * 0.52, -s * 0.62)
      ctx.lineTo(s * 0.52, s * 0.24)
      ctx.stroke()
      ctx.beginPath()
      ctx.ellipse(-s * 0.48, s * 0.46, s * 0.22, s * 0.16, -0.3, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.ellipse(s * 0.36, s * 0.28, s * 0.22, s * 0.16, -0.3, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case 'memories': {
      // Reloj minimalista
      ctx.beginPath()
      ctx.arc(0, 0, s * 0.78, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, -s * 0.42)
      ctx.lineTo(0, 0)
      ctx.lineTo(s * 0.34, s * 0.2)
      ctx.stroke()
      break
    }
    case 'future': {
      // Brújula / rombo guía
      ctx.beginPath()
      ctx.arc(0, 0, s * 0.8, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, -s * 0.48)
      ctx.lineTo(s * 0.22, 0)
      ctx.lineTo(0, s * 0.48)
      ctx.lineTo(-s * 0.22, 0)
      ctx.closePath()
      ctx.fill()
      break
    }
    case 'life_values': {
      // Llama estilizada
      ctx.beginPath()
      ctx.moveTo(0, -s * 0.85)
      ctx.bezierCurveTo(s * 0.65, -s * 0.2, s * 0.72, s * 0.55, 0, s * 0.82)
      ctx.bezierCurveTo(-s * 0.72, s * 0.55, -s * 0.65, -s * 0.2, 0, -s * 0.85)
      ctx.closePath()
      ctx.fill()
      break
    }
    case 'play': {
      // Dado redondeado con puntos
      drawRoundedRectPath(ctx, -s * 0.68, -s * 0.68, s * 1.36, s * 1.36, s * 0.28)
      ctx.stroke()
      const dotR = s * 0.12
      for (const [dx, dy] of [
        [-s * 0.3, -s * 0.3],
        [0, 0],
        [s * 0.3, s * 0.3],
      ]) {
        ctx.beginPath()
        ctx.arc(dx!, dy!, dotR, 0, Math.PI * 2)
        ctx.fill()
      }
      break
    }
    case 'together_irl': {
      // Pin / ubicación de encuentro
      ctx.beginPath()
      ctx.arc(0, -s * 0.18, s * 0.48, Math.PI, 0)
      ctx.lineTo(0, s * 0.82)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.arc(0, -s * 0.18, s * 0.18, 0, Math.PI * 2)
      ctx.fillStyle = meta.color
      ctx.fill()
      break
    }
    case 'daily_checkin': {
      // Sol brillante
      ctx.beginPath()
      ctx.arc(0, 0, s * 0.38, 0, Math.PI * 2)
      ctx.fill()
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        ctx.beginPath()
        ctx.moveTo(Math.cos(a) * s * 0.58, Math.sin(a) * s * 0.58)
        ctx.lineTo(Math.cos(a) * s * 0.82, Math.sin(a) * s * 0.82)
        ctx.stroke()
      }
      break
    }
  }

  ctx.restore()
}

/**
 * Sticker die-cut para una categoría destacada del mes usando ACTIVITY_CATEGORY_META.
 */
export function drawCategoryDieCutSticker(
  ctx: CanvasRenderingContext2D,
  opts: {
    cx: number
    cy: number
    category: ActivityCategory
    count?: number
    angleDeg?: number
    isNight?: boolean
  }
): void {
  const meta = ACTIVITY_CATEGORY_META[opts.category]
  const label = opts.count ? `${meta.label} · ${opts.count}` : meta.label
  drawDieCutPillSticker(ctx, {
    cx: opts.cx,
    cy: opts.cy,
    text: `✦ ${label}`,
    angleDeg: opts.angleDeg ?? -3,
    bgStart: meta.color,
    bgEnd: '#1E1B4B',
    textColor: '#FFFFFF',
    fontSize: 22,
    isNight: opts.isNight,
  })
}

/**
 * Dibuja un disco de vinilo estilizado LazUs (usado como decoración de la tarjeta de música
 * o como fallback elegante cuando la carátula externa bloquea CORS).
 */
export function drawVinylDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.save()
  ctx.translate(cx, cy)

  // Cuerpo de vinilo oscuro
  const discGrad = ctx.createRadialGradient(-radius * 0.2, -radius * 0.2, 4, 0, 0, radius)
  discGrad.addColorStop(0, '#334155')
  discGrad.addColorStop(0.55, '#0F172A')
  discGrad.addColorStop(1, '#020617')
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.fillStyle = discGrad
  ctx.fill()

  // Surcos del vinilo
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)'
  ctx.lineWidth = 1.5
  for (let r = radius * 0.48; r < radius * 0.94; r += 8) {
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.stroke()
  }

  // Brillo diagonal sutil del vinilo
  ctx.save()
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.clip()
  const sheen = ctx.createLinearGradient(-radius, -radius, radius, radius)
  sheen.addColorStop(0, 'rgba(255,255,255,0)')
  sheen.addColorStop(0.45, 'rgba(255,255,255,0.16)')
  sheen.addColorStop(0.55, 'rgba(255,255,255,0)')
  ctx.fillStyle = sheen
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
  ctx.restore()

  // Etiqueta central rosa-violeta
  const labelR = radius * 0.36
  const labelGrad = ctx.createLinearGradient(-labelR, -labelR, labelR, labelR)
  labelGrad.addColorStop(0, '#FF2E93')
  labelGrad.addColorStop(1, '#8B5CF6')
  ctx.beginPath()
  ctx.arc(0, 0, labelR, 0, Math.PI * 2)
  ctx.fillStyle = labelGrad
  ctx.fill()

  // Orificio central
  ctx.beginPath()
  ctx.arc(0, 0, radius * 0.08, 0, Math.PI * 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()

  ctx.restore()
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
    shadowColor = 'rgba(15, 23, 42, 0.28)',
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
