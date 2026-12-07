import {
  ACTIVITY_CATEGORY_META,
  type CollageMusicTrack,
  type MonthlyCollageItem,
  type WeeklyCollageHighlight,
  type WeeklyCollageItem,
} from '../../../../shared'
import { mediaApi } from '../api/media.api'
import {
  drawCameraSticker,
  drawCategoryDieCutSticker,
  drawChromeHeartSticker,
  drawCollageBackdrop,
  drawCompassSticker,
  drawCoverImage,
  drawDateStampSticker,
  drawDieCutPillSticker,
  drawGlossyPolaroid,
  drawMusicNoteSticker,
  drawRoundedRectPath,
  drawSparkleSticker,
  drawTranslucentTape,
  drawVinylDisc,
  drawWrappedText,
  getCollagePalette,
  type CollagePalette,
  type CollageTheme,
} from './collage-stickers'

export type { CollageTheme }

export const COLLAGE_WIDTH = 1080
export const COLLAGE_HEIGHT = 1920

export interface CollageRenderOptions {
  myName?: string
  partnerName?: string
  theme?: CollageTheme
}

export interface PolaroidSlot {
  cx: number
  cy: number
  width: number
  height: number
  angleDeg: number
  showTape: boolean
  zOrder: number
}

export interface ExtractedPhotoEntry {
  mediaKey: string
  dateLabel: string
  ownerName?: string
  caption?: string | null
}

export interface FeaturedMusicEntry {
  track: CollageMusicTrack
  ownerName?: string
  prompt: string
  dateLabel: string
}

export function formatWeekRangeLabel(weekStartDate: string, weekEndDate: string): string {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number)
    if (!y || !m || !d) return iso
    const dt = new Date(Date.UTC(y, m - 1, d))
    return new Intl.DateTimeFormat('es-MX', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(dt)
  }
  return `${fmt(weekStartDate)} – ${fmt(weekEndDate)}`
}

export function formatShortDateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const dt = new Date(Date.UTC(y, m - 1, d))
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(dt)
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  if (!y || !m) return monthKey
  const dt = new Date(Date.UTC(y, m - 1, 1))
  const raw = new Intl.DateTimeFormat('es-MX', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt)
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

export function formatMonthStampParts(monthKey: string): { monthShort: string; year: string } {
  const [y, m] = monthKey.split('-').map(Number)
  if (!y || !m) return { monthShort: 'MES', year: monthKey }
  const dt = new Date(Date.UTC(y, m - 1, 1))
  const monthShort = new Intl.DateTimeFormat('es-MX', {
    month: 'short',
    timeZone: 'UTC',
  })
    .format(dt)
    .replace('.', '')
    .toUpperCase()
  return { monthShort, year: String(y) }
}

/**
 * Extrae hasta 4 entradas de foto de los highlights semanales con metadatos de pie de foto.
 */
export function extractWeeklyPhotoEntries(collage: WeeklyCollageItem): ExtractedPhotoEntry[] {
  const entries: ExtractedPhotoEntry[] = []
  for (const h of collage.highlights) {
    const dateLabel = formatShortDateLabel(h.logical_date)
    if (h.my_media_key && h.my_media_key.includes('/photo/')) {
      entries.push({
        mediaKey: h.my_media_key,
        dateLabel,
        ownerName: h.my_name,
        caption: h.my_name ?? null,
      })
    }
    if (entries.length >= 4) break
    if (h.partner_media_key && h.partner_media_key.includes('/photo/')) {
      entries.push({
        mediaKey: h.partner_media_key,
        dateLabel,
        ownerName: h.partner_name,
        caption: h.partner_name ?? null,
      })
    }
    if (entries.length >= 4) break
  }
  return entries
}

/**
 * Extrae el primer reto de música revelado con track disponible (ideal para semanas sin fotos).
 */
export function extractFeaturedMusicHighlight(
  highlights: WeeklyCollageHighlight[]
): FeaturedMusicEntry | null {
  for (const h of highlights) {
    if (h.my_music_track) {
      return {
        track: h.my_music_track,
        ownerName: h.my_name,
        prompt: h.prompt,
        dateLabel: formatShortDateLabel(h.logical_date),
      }
    }
    if (h.partner_music_track) {
      return {
        track: h.partner_music_track,
        ownerName: h.partner_name,
        prompt: h.prompt,
        dateLabel: formatShortDateLabel(h.logical_date),
      }
    }
  }
  return null
}

/**
 * Calcula los slots curados estilo Yope para el Collage Mensual (1 a 12 fotos)
 * dentro del lienzo 1080×1920, garantizando superposición armónica sin recortes feos.
 */
export function computeMonthlyYopeSlots(photoCount: number): PolaroidSlot[] {
  const count = Math.max(0, Math.min(12, photoCount))
  if (count === 0) return []

  if (count === 1) {
    return [{ cx: 540, cy: 650, width: 640, height: 760, angleDeg: -2.2, showTape: true, zOrder: 1 }]
  }

  if (count === 2) {
    return [
      { cx: 330, cy: 590, width: 455, height: 550, angleDeg: -5.2, showTape: true, zOrder: 1 },
      { cx: 740, cy: 660, width: 455, height: 550, angleDeg: 4.6, showTape: true, zOrder: 2 },
    ]
  }

  if (count === 3) {
    return [
      { cx: 295, cy: 525, width: 405, height: 488, angleDeg: -6.2, showTape: true, zOrder: 1 },
      { cx: 785, cy: 545, width: 405, height: 488, angleDeg: 5.4, showTape: true, zOrder: 2 },
      { cx: 540, cy: 860, width: 440, height: 528, angleDeg: -1.8, showTape: true, zOrder: 3 },
    ]
  }

  if (count === 4) {
    return [
      { cx: 315, cy: 505, width: 415, height: 500, angleDeg: -5.0, showTape: true, zOrder: 1 },
      { cx: 760, cy: 530, width: 415, height: 500, angleDeg: 4.5, showTape: false, zOrder: 2 },
      { cx: 325, cy: 965, width: 415, height: 500, angleDeg: 3.4, showTape: false, zOrder: 3 },
      { cx: 755, cy: 945, width: 415, height: 500, angleDeg: -4.2, showTape: true, zOrder: 4 },
    ]
  }

  if (count <= 6) {
    const base: PolaroidSlot[] = [
      { cx: 295, cy: 480, width: 390, height: 468, angleDeg: -6.0, showTape: true, zOrder: 1 },
      { cx: 775, cy: 495, width: 390, height: 468, angleDeg: 5.2, showTape: false, zOrder: 2 },
      { cx: 270, cy: 890, width: 380, height: 456, angleDeg: 4.0, showTape: false, zOrder: 3 },
      { cx: 790, cy: 905, width: 380, height: 456, angleDeg: -4.8, showTape: true, zOrder: 4 },
      { cx: 535, cy: 690, width: 410, height: 492, angleDeg: -1.6, showTape: true, zOrder: 6 },
      { cx: 540, cy: 1225, width: 405, height: 486, angleDeg: 2.8, showTape: false, zOrder: 5 },
    ]
    return base.slice(0, count)
  }

  if (count <= 9) {
    // Mosaico 3×3 Yope superpuesto
    const grid9: PolaroidSlot[] = [
      { cx: 230, cy: 455, width: 332, height: 400, angleDeg: -6.8, showTape: true, zOrder: 1 },
      { cx: 545, cy: 435, width: 338, height: 406, angleDeg: 2.5, showTape: false, zOrder: 3 },
      { cx: 855, cy: 465, width: 332, height: 400, angleDeg: 6.2, showTape: true, zOrder: 2 },

      { cx: 220, cy: 845, width: 334, height: 402, angleDeg: 4.6, showTape: false, zOrder: 4 },
      { cx: 540, cy: 830, width: 365, height: 438, angleDeg: -2.2, showTape: true, zOrder: 9 },
      { cx: 860, cy: 855, width: 334, height: 402, angleDeg: -5.4, showTape: false, zOrder: 5 },

      { cx: 235, cy: 1235, width: 332, height: 400, angleDeg: -4.2, showTape: false, zOrder: 6 },
      { cx: 545, cy: 1250, width: 342, height: 410, angleDeg: 3.1, showTape: true, zOrder: 8 },
      { cx: 850, cy: 1230, width: 332, height: 400, angleDeg: 5.5, showTape: false, zOrder: 7 },
    ]
    return grid9.slice(0, count)
  }

  // 10–12 fotos: Mosaico 3×4 denso estilo Yope con superposición orgánica
  const grid12: PolaroidSlot[] = [
    { cx: 225, cy: 420, width: 312, height: 374, angleDeg: -7.2, showTape: true, zOrder: 1 },
    { cx: 540, cy: 405, width: 318, height: 382, angleDeg: 2.2, showTape: false, zOrder: 3 },
    { cx: 855, cy: 425, width: 312, height: 374, angleDeg: 6.5, showTape: true, zOrder: 2 },

    { cx: 215, cy: 730, width: 314, height: 376, angleDeg: 4.8, showTape: false, zOrder: 4 },
    { cx: 540, cy: 715, width: 336, height: 404, angleDeg: -2.4, showTape: true, zOrder: 11 },
    { cx: 865, cy: 735, width: 314, height: 376, angleDeg: -5.6, showTape: false, zOrder: 5 },

    { cx: 220, cy: 1040, width: 314, height: 376, angleDeg: -5.2, showTape: false, zOrder: 6 },
    { cx: 540, cy: 1030, width: 332, height: 398, angleDeg: 3.4, showTape: false, zOrder: 12 },
    { cx: 860, cy: 1045, width: 314, height: 376, angleDeg: 5.1, showTape: true, zOrder: 7 },

    { cx: 230, cy: 1345, width: 312, height: 374, angleDeg: 3.8, showTape: false, zOrder: 8 },
    { cx: 545, cy: 1360, width: 320, height: 384, angleDeg: -3.0, showTape: true, zOrder: 10 },
    { cx: 850, cy: 1340, width: 312, height: 374, angleDeg: -6.2, showTape: false, zOrder: 9 },
  ]
  return grid12.slice(0, count)
}

async function loadImageFromSignedMediaKey(mediaKey: string): Promise<HTMLImageElement | null> {
  try {
    const { view_url } = await mediaApi.requestViewUrl(mediaKey)
    const isSameOrigin =
      typeof window !== 'undefined' && view_url.startsWith(window.location.origin)
    const res = await fetch(view_url, {
      credentials: isSameOrigin ? 'include' : 'omit',
    })
    if (!res.ok) return null
    const blob = await res.blob()
    const objectUrl = URL.createObjectURL(blob)

    return await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image()
      img.onload = () => {
        URL.revokeObjectURL(objectUrl)
        resolve(img)
      }
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl)
        resolve(null)
      }
      img.src = objectUrl
    })
  } catch {
    return null
  }
}

/**
 * Carga una carátula externa (ej. música) con `crossOrigin = 'anonymous'` y timeout corto.
 * Si el origen externo no permite CORS, devuelve `null` para evitar tainted canvas en `toBlob()`.
 */
async function loadExternalImageSafe(
  url: string | null | undefined,
  timeoutMs = 3500
): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return null

  return await new Promise<HTMLImageElement | null>((resolve) => {
    let settled = false
    const finish = (img: HTMLImageElement | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(img)
    }

    const timer = setTimeout(() => finish(null), timeoutMs)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => finish(img)
    img.onerror = () => finish(null)
    img.src = url
  })
}

/**
 * Dibuja una tarjeta musical destacada (carátula + vinilo saliendo + cinta translúcida),
 * ideal para semanas sin fotos o como acento scrapbook.
 */
function drawMusicVinylFeatureCard(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number
    y: number
    width: number
    height: number
    entry: FeaturedMusicEntry
    artwork: HTMLImageElement | null
    palette: CollagePalette
  }
): void {
  const { x, y, width, height, entry, artwork, palette } = opts
  const cx = x + width / 2
  const cy = y + height / 2

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((-1.3 * Math.PI) / 180)

  const rx = -width / 2
  const ry = -height / 2

  // Base tarjeta cristal / papel brillante
  ctx.save()
  ctx.shadowColor = palette.shadowColor
  ctx.shadowBlur = 32
  ctx.shadowOffsetY = 14
  ctx.fillStyle = palette.isNight ? '#1B1928' : '#FFFFFF'
  drawRoundedRectPath(ctx, rx, ry, width, height, 34)
  ctx.fill()
  ctx.restore()

  ctx.strokeStyle = palette.isNight ? 'rgba(255,255,255,0.16)' : 'rgba(226,232,240,0.9)'
  ctx.lineWidth = 2
  drawRoundedRectPath(ctx, rx, ry, width, height, 34)
  ctx.stroke()

  // Brillo especular diagonal sutil sobre la tarjeta
  ctx.save()
  drawRoundedRectPath(ctx, rx, ry, width, height, 34)
  ctx.clip()
  const sheen = ctx.createLinearGradient(rx + width * 0.5, ry, rx + width, ry + height)
  sheen.addColorStop(0, 'rgba(255,255,255,0)')
  sheen.addColorStop(0.5, palette.isNight ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.55)')
  sheen.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = sheen
  ctx.fillRect(rx, ry, width, height)
  ctx.restore()

  // Vinilo asomándose detrás de la portada
  const coverSize = height - 56
  const coverX = rx + 28
  const coverY = ry + 28
  drawVinylDisc(ctx, coverX + coverSize + 18, coverY + coverSize / 2, coverSize * 0.44)

  // Portada (artwork real si pasó CORS, o funda holográfica LazUs como fallback)
  if (artwork) {
    drawCoverImage(ctx, artwork, coverX, coverY, coverSize, coverSize, 22)
  } else {
    const sleeveGrad = ctx.createLinearGradient(
      coverX,
      coverY,
      coverX + coverSize,
      coverY + coverSize
    )
    sleeveGrad.addColorStop(0, '#FF2E93')
    sleeveGrad.addColorStop(0.52, '#8B5CF6')
    sleeveGrad.addColorStop(1, '#0EA5E9')
    ctx.fillStyle = sleeveGrad
    drawRoundedRectPath(ctx, coverX, coverY, coverSize, coverSize, 22)
    ctx.fill()
    drawVinylDisc(ctx, coverX + coverSize / 2, coverY + coverSize / 2, coverSize * 0.34)
  }

  // Borde brillante de la portada
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'
  ctx.lineWidth = 2
  drawRoundedRectPath(ctx, coverX, coverY, coverSize, coverSize, 22)
  ctx.stroke()

  // Textos de la canción
  const textX = coverX + coverSize + 92
  const textMaxW = rx + width - textX - 30

  ctx.fillStyle = palette.accent
  ctx.font = '700 21px system-ui, -apple-system, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(`SOUNDTRACK · ${entry.dateLabel.toUpperCase()}`, textX, ry + 66)

  ctx.fillStyle = palette.primaryText
  ctx.font = '800 36px system-ui, -apple-system, sans-serif'
  const afterTitleY = drawWrappedText(ctx, entry.track.title, textX, ry + 118, textMaxW, 44, 2)

  ctx.fillStyle = palette.mutedText
  ctx.font = '600 26px system-ui, -apple-system, sans-serif'
  drawWrappedText(
    ctx,
    entry.track.artist || 'Canción compartida',
    textX,
    afterTitleY + 4,
    textMaxW,
    34,
    1
  )

  if (entry.ownerName) {
    ctx.fillStyle = palette.accentSoft
    const tagText = `Dedicada por ${entry.ownerName}`
    ctx.font = '700 20px system-ui, -apple-system, sans-serif'
    const pillW = Math.min(textMaxW, ctx.measureText(tagText).width + 32)
    drawRoundedRectPath(ctx, textX, ry + height - 68, pillW, 38, 19)
    ctx.fill()

    ctx.fillStyle = palette.accent
    ctx.fillText(tagText, textX + 16, ry + height - 42)
  }

  ctx.restore()

  // Cinta translúcida sujetando la tarjeta arriba y sticker musical en esquina derecha
  drawTranslucentTape(ctx, cx - 24, y + 4, 150, 34, 4, palette.isNight)
  drawMusicNoteSticker(ctx, x + width - 22, y + 14, 48, 12, palette.isNight)
}

/**
 * Extrae nivel numérico (ej. "4/5" o "Nivel 5") para renderizar badges visuales de escala.
 */
function parseScaleScore(text: string | null | undefined): number | null {
  if (!text) return null
  const slashMatch = text.match(/(\d)\s*\/\s*5/)
  if (slashMatch) return Math.min(5, Math.max(1, Number(slashMatch[1])))
  const levelMatch = text.match(/Nivel\s+(\d)/i)
  if (levelMatch) return Math.min(5, Math.max(1, Number(levelMatch[1])))
  return null
}

/**
 * Tarjeta editorial scrapbook para citas, predicciones, escalas y elecciones.
 */
function drawHighlightScrapbookCard(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number
    y: number
    width: number
    height: number
    item: WeeklyCollageHighlight
    angleDeg: number
    palette: CollagePalette
  }
): void {
  const { x, y, width, height, item, angleDeg, palette } = opts
  const meta = ACTIVITY_CATEGORY_META[item.category]
  const cx = x + width / 2
  const cy = y + height / 2

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((angleDeg * Math.PI) / 180)

  const rx = -width / 2
  const ry = -height / 2

  // Cuerpo de tarjeta cristal con sombra suave
  ctx.save()
  ctx.shadowColor = palette.shadowColor
  ctx.shadowBlur = 24
  ctx.shadowOffsetY = 10
  ctx.fillStyle = palette.cardBg
  drawRoundedRectPath(ctx, rx, ry, width, height, 30)
  ctx.fill()
  ctx.restore()

  ctx.strokeStyle = palette.cardBorder
  ctx.lineWidth = 2
  drawRoundedRectPath(ctx, rx, ry, width, height, 30)
  ctx.stroke()

  // Banda superior izquierda con categoría + fecha
  const badgeText = `${meta.label} · ${formatShortDateLabel(item.logical_date)}`
  ctx.font = '700 19px system-ui, -apple-system, sans-serif'
  const badgeW = Math.min(width - 68, ctx.measureText(badgeText).width + 28)

  ctx.fillStyle = palette.isNight ? 'rgba(255,255,255,0.09)' : `${meta.color}18`
  drawRoundedRectPath(ctx, rx + 28, ry + 22, badgeW, 34, 17)
  ctx.fill()

  ctx.fillStyle = palette.isNight ? '#F8FAFC' : meta.color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(badgeText, rx + 42, ry + 39)

  // Prompt
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = palette.accent
  ctx.font = '700 24px system-ui, -apple-system, sans-serif'
  const afterPromptY = drawWrappedText(ctx, item.prompt, rx + 30, ry + 90, width - 60, 31, 2)

  // Contenido según response_type (badges visuales para scale / choice, citas para text / prediction)
  const contentTopY = Math.max(afterPromptY + 10, ry + 134)

  if (item.response_type === 'scale' || item.response_type === 'choice') {
    const entries = [
      item.my_content
        ? { name: item.my_name || 'Tú', value: item.my_content, highlight: true }
        : null,
      item.partner_content
        ? { name: item.partner_name || 'Pareja', value: item.partner_content, highlight: false }
        : null,
    ].filter((e): e is { name: string; value: string; highlight: boolean } => e !== null)

    const colGap = 18
    const colW = entries.length === 2 ? (width - 60 - colGap) / 2 : width - 60
    const pillH = Math.max(66, ry + height - contentTopY - 22)

    entries.forEach((entry, idx) => {
      const bx = rx + 30 + idx * (colW + colGap)
      const by = contentTopY

      ctx.fillStyle = entry.highlight
        ? palette.isNight
          ? 'rgba(255, 77, 166, 0.16)'
          : 'rgba(255, 46, 147, 0.08)'
        : palette.isNight
          ? 'rgba(139, 92, 246, 0.16)'
          : 'rgba(139, 92, 246, 0.08)'
      drawRoundedRectPath(ctx, bx, by, colW, pillH, 20)
      ctx.fill()

      ctx.fillStyle = palette.mutedText
      ctx.font = '700 18px system-ui, -apple-system, sans-serif'
      ctx.fillText(entry.name.toUpperCase(), bx + 18, by + 26)

      const score = item.response_type === 'scale' ? parseScaleScore(entry.value) : null
      if (score !== null) {
        for (let dot = 1; dot <= 5; dot++) {
          ctx.beginPath()
          ctx.arc(bx + 26 + (dot - 1) * 24, by + 50, 7, 0, Math.PI * 2)
          ctx.fillStyle =
            dot <= score
              ? entry.highlight
                ? '#FF2E93'
                : '#8B5CF6'
              : palette.isNight
                ? 'rgba(255,255,255,0.18)'
                : 'rgba(15,23,42,0.14)'
          ctx.fill()
        }
        ctx.fillStyle = palette.primaryText
        ctx.font = '700 21px system-ui, -apple-system, sans-serif'
        ctx.fillText(`${score}/5`, bx + 150, by + 57)
      } else {
        ctx.fillStyle = palette.primaryText
        ctx.font = '700 22px system-ui, -apple-system, sans-serif'
        drawWrappedText(ctx, entry.value, bx + 18, by + 54, colW - 36, 26, 2)
      }
    })
  } else {
    let lineY = contentTopY + 14
    ctx.font = '500 25px system-ui, -apple-system, sans-serif'

    if (item.my_content) {
      ctx.fillStyle = palette.primaryText
      const label = item.my_name ? `${item.my_name}: ` : 'Tú: '
      lineY = drawWrappedText(
        ctx,
        `${label}“${item.my_content}”`,
        rx + 30,
        lineY,
        width - 60,
        32,
        2
      )
      lineY += 6
    }

    if (item.partner_content && lineY < ry + height - 16) {
      ctx.fillStyle = palette.mutedText
      const label = item.partner_name ? `${item.partner_name}: ` : 'Pareja: '
      drawWrappedText(
        ctx,
        `${label}“${item.partner_content}”`,
        rx + 30,
        lineY,
        width - 60,
        32,
        2
      )
    }
  }

  ctx.restore()
}

function drawFooter(ctx: CanvasRenderingContext2D, label: string, palette: CollagePalette): void {
  ctx.save()
  ctx.fillStyle = palette.mutedText
  ctx.font = '600 23px system-ui, -apple-system, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(label, 76, COLLAGE_HEIGHT - 58)

  ctx.fillStyle = palette.accent
  ctx.textAlign = 'right'
  ctx.font = '800 23px system-ui, -apple-system, sans-serif'
  ctx.fillText('lazus.app', COLLAGE_WIDTH - 76, COLLAGE_HEIGHT - 58)
  ctx.restore()
}

/**
 * Renderiza el Collage Semanal 9:16 (1080×1920 PNG) — Scrapbook Polaroid:
 * - 1 o 2+ fotos: marcos Polaroid en papel fotográfico brillante con reflejo diagonal y cinta translúcida.
 * - 0 fotos: tarjeta musical con carátula/vinilo + tarjetas de citas/predicciones + badges de escala/elección.
 * - Stickers die-cut con borde blanco grueso y corazón cromado.
 */
export async function renderWeeklyCollageCanvas(
  collage: WeeklyCollageItem,
  options: CollageRenderOptions = {}
): Promise<Blob> {
  const theme = options.theme ?? 'light'
  const palette = getCollagePalette(theme)

  const canvas = document.createElement('canvas')
  canvas.width = COLLAGE_WIDTH
  canvas.height = COLLAGE_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('No se pudo inicializar Canvas 2D para generar el collage')
  }

  // 1. Fondo editorial Liquid Crystal
  drawCollageBackdrop(ctx, COLLAGE_WIDTH, COLLAGE_HEIGHT, palette)

  // 2. Cabecera editorial + sticker corazón cromado
  const padX = 76
  ctx.fillStyle = palette.accent
  ctx.font = '700 24px system-ui, -apple-system, sans-serif'
  ctx.fillText('LAZUS · ÁLBUM SEMANAL', padX, 118)

  const coupleTitle =
    options.myName && options.partnerName
      ? `${options.myName} & ${options.partnerName}`
      : 'Nuestra Semana'
  ctx.fillStyle = palette.primaryText
  ctx.font = '800 58px system-ui, -apple-system, sans-serif'
  drawWrappedText(ctx, coupleTitle, padX, 190, 720, 64, 1)

  const rangeLabel = formatWeekRangeLabel(collage.week_start_date, collage.week_end_date)
  ctx.fillStyle = palette.mutedText
  ctx.font = '600 28px system-ui, -apple-system, sans-serif'
  ctx.fillText(
    `${rangeLabel}  ·  ${collage.activities_count} ${
      collage.activities_count === 1 ? 'recuerdo revelado' : 'recuerdos revelados'
    }`,
    padX,
    240
  )

  drawChromeHeartSticker(ctx, COLLAGE_WIDTH - 138, 158, 72, 10, palette.isNight)

  // 3. Cargar fotos privadas (R2 signed URLs) y opcionalmente carátula musical (CORS-safe)
  const photoEntries = extractWeeklyPhotoEntries(collage)
  const featuredMusic = extractFeaturedMusicHighlight(collage.highlights)

  const [loadedPhotoImages, musicArtwork] = await Promise.all([
    Promise.all(photoEntries.map((entry) => loadImageFromSignedMediaKey(entry.mediaKey))),
    photoEntries.length === 0 && featuredMusic
      ? loadExternalImageSafe(featuredMusic.track.artwork_url)
      : Promise.resolve(null),
  ])

  const loadedPhotos = photoEntries
    .map((entry, idx) => ({ entry, image: loadedPhotoImages[idx] }))
    .filter((item): item is { entry: ExtractedPhotoEntry; image: HTMLImageElement } =>
      Boolean(item.image)
    )

  let cursorY = 294

  // 4. Composición visual según cantidad de fotos (0, 1, 2, 3-4)
  if (loadedPhotos.length === 0) {
    // 0 fotos: SIN Polaroids vacías -> tarjeta musical destacada (si hubo) + citas/badges + stickers
    if (featuredMusic) {
      drawMusicVinylFeatureCard(ctx, {
        x: padX,
        y: cursorY + 8,
        width: COLLAGE_WIDTH - padX * 2,
        height: 312,
        entry: featuredMusic,
        artwork: musicArtwork,
        palette,
      })
      cursorY += 362
    } else {
      // Sello editorial de cabecera cuando solo hay citas/escalas/elecciones
      drawDieCutPillSticker(ctx, {
        cx: 266,
        cy: cursorY + 38,
        text: '✦ nuestra semana juntos',
        angleDeg: -2.4,
        bgStart: '#FF2E93',
        bgEnd: '#8B5CF6',
        fontSize: 25,
        isNight: palette.isNight,
      })
      drawSparkleSticker(ctx, COLLAGE_WIDTH - 160, cursorY + 34, 42, 14, palette.isNight)
      cursorY += 102
    }
  } else if (loadedPhotos.length === 1) {
    const p = loadedPhotos[0]!
    drawGlossyPolaroid(ctx, {
      cx: COLLAGE_WIDTH / 2,
      cy: cursorY + 365,
      width: 620,
      height: 730,
      angleDeg: -2.1,
      image: p.image,
      dateLabel: p.entry.dateLabel,
      caption: p.entry.caption,
      showTape: true,
      tapeAngleDeg: 3.5,
      isNight: palette.isNight,
    })
    drawCameraSticker(ctx, 185, cursorY + 675, 44, -12, palette.isNight)
    drawSparkleSticker(ctx, COLLAGE_WIDTH - 168, cursorY + 125, 42, 14, palette.isNight)
    cursorY += 775
  } else if (loadedPhotos.length === 2) {
    const [p1, p2] = loadedPhotos
    drawGlossyPolaroid(ctx, {
      cx: 325,
      cy: cursorY + 295,
      width: 455,
      height: 545,
      angleDeg: -4.8,
      image: p1!.image,
      dateLabel: p1!.entry.dateLabel,
      caption: p1!.entry.caption,
      showTape: true,
      tapeAngleDeg: 4,
      isNight: palette.isNight,
    })
    drawGlossyPolaroid(ctx, {
      cx: 752,
      cy: cursorY + 330,
      width: 455,
      height: 545,
      angleDeg: 4.2,
      image: p2!.image,
      dateLabel: p2!.entry.dateLabel,
      caption: p2!.entry.caption,
      showTape: true,
      tapeAngleDeg: -5,
      isNight: palette.isNight,
    })
    drawSparkleSticker(ctx, 540, cursorY + 565, 38, -8, palette.isNight)
    drawCameraSticker(ctx, 140, cursorY + 555, 40, -14, palette.isNight)
    cursorY += 645
  } else {
    // 3 o 4 fotos: Cluster Polaroid 2×2 con inclinación orgánica y cinta translúcida
    const slots = [
      { cx: 315, cy: cursorY + 225, angleDeg: -4.6, showTape: true },
      { cx: 760, cy: cursorY + 245, angleDeg: 4.1, showTape: true },
      { cx: 322, cy: cursorY + 685, angleDeg: 3.2, showTape: false },
      { cx: 756, cy: cursorY + 675, angleDeg: -3.8, showTape: true },
    ]
    loadedPhotos.slice(0, 4).forEach((p, idx) => {
      const slot = slots[idx]!
      drawGlossyPolaroid(ctx, {
        cx: slot.cx,
        cy: slot.cy,
        width: 418,
        height: 494,
        angleDeg: slot.angleDeg,
        image: p.image,
        dateLabel: p.entry.dateLabel,
        caption: p.entry.caption,
        showTape: slot.showTape,
        isNight: palette.isNight,
      })
    })
    drawCameraSticker(ctx, 542, cursorY + 462, 42, -9, palette.isNight)
    drawSparkleSticker(ctx, COLLAGE_WIDTH - 112, cursorY + 900, 38, 12, palette.isNight)
    cursorY += 968
  }

  // 5. Tarjetas de mejores respuestas (texto, predicción, escala, elección)
  const cardHighlights = collage.highlights.filter((h) => {
    if (
      loadedPhotos.length === 0 &&
      featuredMusic &&
      h.response_type === 'music' &&
      (h.my_music_track?.title === featuredMusic.track.title ||
        h.partner_music_track?.title === featuredMusic.track.title)
    ) {
      return false
    }
    return Boolean(h.my_content || h.partner_content)
  })

  const maxCards =
    loadedPhotos.length >= 3
      ? 2
      : loadedPhotos.length === 2
        ? 3
        : loadedPhotos.length === 1
          ? 2
          : featuredMusic
            ? 4
            : 5
  const cardW = COLLAGE_WIDTH - padX * 2
  const cardH = loadedPhotos.length >= 3 ? 242 : 254

  let renderedCards = 0
  for (const item of cardHighlights.slice(0, maxCards)) {
    if (cursorY + cardH > COLLAGE_HEIGHT - 168) break
    drawHighlightScrapbookCard(ctx, {
      x: padX,
      y: cursorY,
      width: cardW,
      height: cardH,
      item,
      angleDeg: renderedCards % 2 === 0 ? -0.65 : 0.65,
      palette,
    })
    cursorY += cardH + 22
    renderedCards++
  }

  // 6. Stickers die-cut finales sobre el pie del scrapbook
  const stampY = Math.min(COLLAGE_HEIGHT - 135, Math.max(cursorY + 34, COLLAGE_HEIGHT - 165))
  drawDieCutPillSticker(ctx, {
    cx: 248,
    cy: stampY,
    text: `♥ ${collage.activities_count} ${collage.activities_count === 1 ? 'recuerdo' : 'recuerdos'}`,
    angleDeg: -3.2,
    bgStart: '#18181B',
    bgEnd: '#3F3F46',
    fontSize: 22,
    isNight: palette.isNight,
  })
  drawDateStampSticker(
    ctx,
    COLLAGE_WIDTH - 196,
    stampY - 8,
    'SEMANA',
    formatShortDateLabel(collage.week_start_date).toUpperCase(),
    5.5,
    palette.isNight
  )

  drawFooter(ctx, 'Guardado en privado · Álbum semanal', palette)

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((out) => resolve(out), 'image/png')
  )
  if (!blob) {
    throw new Error('No se pudo exportar la imagen PNG del collage semanal')
  }
  return blob
}

/**
 * Renderiza el Collage Mensual 9:16 (1080×1920 PNG) — Composición tipo Yope:
 * - Mosaico superpuesto de hasta 12 fotos del mes en marcos Polaroid de papel brillante.
 * - Stickers die-cut con borde blanco: corazón cromado, sello de mes, racha, categorías top y frase corta.
 * - Fallback editorial con música/citas si el mes no tuvo fotos.
 */
export async function renderMonthlyCollageCanvas(
  collage: MonthlyCollageItem,
  options: CollageRenderOptions = {}
): Promise<Blob> {
  const theme = options.theme ?? 'light'
  const palette = getCollagePalette(theme)

  const canvas = document.createElement('canvas')
  canvas.width = COLLAGE_WIDTH
  canvas.height = COLLAGE_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('No se pudo inicializar Canvas 2D para generar el collage mensual')
  }

  // 1. Fondo editorial Liquid Crystal
  drawCollageBackdrop(ctx, COLLAGE_WIDTH, COLLAGE_HEIGHT, palette)

  // 2. Cabecera del mes + sello postal die-cut
  const padX = 76
  ctx.fillStyle = palette.accent
  ctx.font = '700 24px system-ui, -apple-system, sans-serif'
  ctx.fillText('LAZUS · ÁLBUM MENSUAL', padX, 114)

  const monthTitle = formatMonthLabel(collage.month_key)
  ctx.fillStyle = palette.primaryText
  ctx.font = '800 62px system-ui, -apple-system, sans-serif'
  drawWrappedText(ctx, monthTitle, padX, 184, 700, 68, 1)

  const coupleSubtitle =
    options.myName && options.partnerName
      ? `${options.myName} & ${options.partnerName}  ·  ${collage.activities_count} recuerdos`
      : `${collage.activities_count} recuerdos revelados este mes`
  ctx.fillStyle = palette.mutedText
  ctx.font = '600 26px system-ui, -apple-system, sans-serif'
  ctx.fillText(coupleSubtitle, padX, 232)

  const stamp = formatMonthStampParts(collage.month_key)
  drawDateStampSticker(
    ctx,
    COLLAGE_WIDTH - 178,
    144,
    stamp.monthShort,
    stamp.year,
    6.5,
    palette.isNight
  )

  // 3. Cargar hasta 12 fotos privadas del mes en paralelo
  const photoItems = collage.photos.slice(0, 12)
  const featuredMusic = extractFeaturedMusicHighlight(collage.highlights)

  const [loadedPhotoImages, musicArtwork] = await Promise.all([
    Promise.all(photoItems.map((p) => loadImageFromSignedMediaKey(p.media_key))),
    photoItems.length === 0 && featuredMusic
      ? loadExternalImageSafe(featuredMusic.track.artwork_url)
      : Promise.resolve(null),
  ])

  const loadedPhotos = photoItems
    .map((photo, idx) => ({ photo, image: loadedPhotoImages[idx] }))
    .filter((entry): entry is { photo: MonthlyCollageItem['photos'][number]; image: HTMLImageElement } =>
      Boolean(entry.image)
    )

  // 4. Mosaico Yope o fallback editorial si el mes tuvo 0 fotos
  if (loadedPhotos.length > 0) {
    const slots = computeMonthlyYopeSlots(loadedPhotos.length)
    const paired = loadedPhotos
      .map((item, idx) => ({ item, slot: slots[idx]! }))
      .sort((a, b) => a.slot.zOrder - b.slot.zOrder)

    for (const { item, slot } of paired) {
      drawGlossyPolaroid(ctx, {
        cx: slot.cx,
        cy: slot.cy,
        width: slot.width,
        height: slot.height,
        angleDeg: slot.angleDeg,
        image: item.image,
        dateLabel: formatShortDateLabel(item.photo.logical_date),
        caption: loadedPhotos.length <= 6 ? item.photo.owner_name ?? null : null,
        showTape: slot.showTape,
        isNight: palette.isNight,
      })
    }

    // Si hay <= 4 fotos en el mes, aprovechar la zona media-inferior con 1-2 tarjetas destacadas
    if (loadedPhotos.length <= 4) {
      let extraY = loadedPhotos.length <= 2 ? 1050 : 1245
      const cardHighlights = collage.highlights
        .filter((h) => Boolean(h.my_content || h.partner_content))
        .slice(0, loadedPhotos.length <= 2 ? 2 : 1)

      cardHighlights.forEach((h, idx) => {
        if (extraY + 230 > 1525) return
        drawHighlightScrapbookCard(ctx, {
          x: padX,
          y: extraY,
          width: COLLAGE_WIDTH - padX * 2,
          height: 224,
          item: h,
          angleDeg: idx % 2 === 0 ? -0.7 : 0.7,
          palette,
        })
        extraY += 242
      })
    }
  } else {
    // Mes sin fotos: composición llena con música + mejores citas + stickers
    let cursorY = 290
    if (featuredMusic) {
      drawMusicVinylFeatureCard(ctx, {
        x: padX,
        y: cursorY,
        width: COLLAGE_WIDTH - padX * 2,
        height: 312,
        entry: featuredMusic,
        artwork: musicArtwork,
        palette,
      })
      cursorY += 352
    }

    const cardHighlights = collage.highlights
      .filter((h) => Boolean(h.my_content || h.partner_content))
      .slice(0, featuredMusic ? 3 : 4)

    cardHighlights.forEach((h, idx) => {
      if (cursorY + 245 > 1525) return
      drawHighlightScrapbookCard(ctx, {
        x: padX,
        y: cursorY,
        width: COLLAGE_WIDTH - padX * 2,
        height: 242,
        item: h,
        angleDeg: idx % 2 === 0 ? -0.8 : 0.8,
        palette,
      })
      cursorY += 264
    })
  }

  // 5. Capa de Stickers Die-Cut estilo Yope (corazón cromado, racha, top categorías, frase corta)
  drawChromeHeartSticker(ctx, 132, 1555, 76, -12, palette.isNight)
  drawSparkleSticker(ctx, COLLAGE_WIDTH - 108, 286, 40, 16, palette.isNight)

  // Racha / stats pill principal
  const statsLabel =
    loadedPhotos.length > 0
      ? `♥ ${collage.activities_count} recuerdos · ${loadedPhotos.length} fotos`
      : `♥ ${collage.activities_count} recuerdos este mes`

  drawDieCutPillSticker(ctx, {
    cx: 565,
    cy: 1595,
    text: statsLabel,
    angleDeg: -1.8,
    bgStart: '#FF2E93',
    bgEnd: '#8B5CF6',
    fontSize: 27,
    isNight: palette.isNight,
  })

  // Stickers die-cut de categorías destacadas del mes (hasta 3)
  const topCats = collage.top_categories.slice(0, 3)
  if (topCats.length > 0) {
    const catLayouts =
      topCats.length === 1
        ? [{ cx: 540, cy: 1705, angleDeg: 2.2 }]
        : topCats.length === 2
          ? [
              { cx: 340, cy: 1705, angleDeg: -3.4 },
              { cx: 745, cy: 1712, angleDeg: 3.1 },
            ]
          : [
              { cx: 245, cy: 1705, angleDeg: -4.2 },
              { cx: 550, cy: 1718, angleDeg: 1.6 },
              { cx: 845, cy: 1700, angleDeg: 4.0 },
            ]

    topCats.forEach((stat, idx) => {
      const pos = catLayouts[idx]!
      drawCategoryDieCutSticker(ctx, {
        cx: pos.cx,
        cy: pos.cy,
        category: stat.category,
        count: stat.count,
        angleDeg: pos.angleDeg,
        isNight: palette.isNight,
      })
    })
  } else {
    drawDieCutPillSticker(ctx, {
      cx: 540,
      cy: 1705,
      text: '✦ hecho por los dos',
      angleDeg: 2.1,
      bgStart: '#18181B',
      bgEnd: '#3F3F46',
      fontSize: 24,
      isNight: palette.isNight,
    })
  }

  // Sticker secundario según categoría dominante (brújula o cámara)
  const leadCategory = topCats[0]?.category
  if (leadCategory === 'future' || leadCategory === 'together_irl') {
    drawCompassSticker(ctx, COLLAGE_WIDTH - 122, 1565, 48, 12, palette.isNight)
  } else {
    drawCameraSticker(ctx, COLLAGE_WIDTH - 126, 1565, 42, 11, palette.isNight)
  }

  drawFooter(ctx, `Álbum privado · ${monthTitle}`, palette)

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((out) => resolve(out), 'image/png')
  )
  if (!blob) {
    throw new Error('No se pudo exportar la imagen PNG del collage mensual')
  }
  return blob
}

/**
 * Comparte el collage nativamente (Instagram Stories / WhatsApp) vía Web Share API Level 2
 * con fallback automático a descarga PNG en escritorio o navegadores sin soporte.
 */
export async function shareOrDownloadCollageImage(params: {
  blob: Blob
  filename: string
  title?: string
  text?: string
}): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([params.blob], params.filename, { type: params.blob.type || 'image/png' })

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: params.title ?? 'Nuestro Álbum · LazUs',
        text: params.text ?? 'Nuestros mejores momentos juntos ❤️',
      })
      return 'shared'
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled'
      }
      // Si el share sheet falla por otro motivo, caemos al fallback de descarga
    }
  }

  const url = URL.createObjectURL(params.blob)
  const link = document.createElement('a')
  link.href = url
  link.download = params.filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'downloaded'
}
