import type {
  ActivityCategory,
  CollageMusicTrack,
  MonthlyCollageItem,
  WeeklyCollageHighlight,
  WeeklyCollageItem,
} from '../../../../shared'
import { silkThemeStore, type SilkThemePalette } from '../../../lib/silkThemeStore'
import { mediaApi } from '../api/media.api'
import {
  fetchPrivatePhotoBlob,
  getOrCreateSubjectCutout,
  type CutoutEdgeTouch,
} from '../cutout'
import {
  drawCategoryIconSticker,
  drawChromeHeartSticker,
  drawCollageBackdrop,
  drawCoverImage,
  drawDateStampSticker,
  drawDieCutPillSticker,
  drawDieCutSilhouette,
  drawGlossyPolaroid,
  drawSparkleSticker,
  drawWrappedText,
  getCollagePalette,
  type CollagePalette,
  type CollageTheme,
} from './collage-stickers'
import {
  computeMonthlyYopeWallSlots,
  planMonthlyYopeComposition,
  type MonthlyWallLayoutPrefs,
} from './yope-layout'

export type { CollageTheme }

export const COLLAGE_WIDTH = 1080
export const COLLAGE_HEIGHT = 1920

export interface CollageRenderOptions {
  myName?: string
  partnerName?: string
  theme?: CollageTheme
  silkPalette?: SilkThemePalette
  layoutPrefs?: MonthlyWallLayoutPrefs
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
  category?: ActivityCategory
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
 * Extrae hasta 4 entradas de foto de los highlights semanales con metadatos de fecha.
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
        caption: null,
        category: h.category,
      })
    }
    if (entries.length >= 4) break
    if (h.partner_media_key && h.partner_media_key.includes('/photo/')) {
      entries.push({
        mediaKey: h.partner_media_key,
        dateLabel,
        ownerName: h.partner_name,
        caption: null,
        category: h.category,
      })
    }
    if (entries.length >= 4) break
  }
  return entries
}

/**
 * Extrae el primer reto de música revelado con track disponible.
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
 * Extrae hasta `maxCount` categorías únicas presentes en la semana/mes para stickers de ícono.
 */
export function extractStickerCategories(
  highlights: WeeklyCollageHighlight[],
  topCategories?: Array<{ category: ActivityCategory; count: number }>,
  maxCount = 5
): ActivityCategory[] {
  const seen = new Set<ActivityCategory>()
  const result: ActivityCategory[] = []

  if (topCategories) {
    for (const stat of topCategories) {
      if (!seen.has(stat.category)) {
        seen.add(stat.category)
        result.push(stat.category)
      }
      if (result.length >= maxCount) return result
    }
  }

  for (const h of highlights) {
    if (!seen.has(h.category)) {
      seen.add(h.category)
      result.push(h.category)
    }
    if (result.length >= maxCount) return result
  }

  return result
}

/**
 * Calcula los slots curados edge-to-edge estilo Yope para el Mural Mensual (1 a 12 siluetas)
 * dentro del lienzo 1080×1920, garantizando superposición armónica a pantalla completa.
 */
export function computeMonthlyYopeSlots(photoCount: number): PolaroidSlot[] {
  const wallSlots = computeMonthlyYopeWallSlots(photoCount)
  const wallTopY = 205
  const wallHeight = 1430

  return wallSlots.map((slot) => ({
    cx: Math.round((slot.cxPct / 100) * COLLAGE_WIDTH),
    cy: Math.round(wallTopY + (slot.cyPct / 100) * wallHeight),
    width: Math.round((slot.widthPct / 100) * COLLAGE_WIDTH),
    height: Math.round((slot.maxHeightPct / 100) * wallHeight),
    angleDeg: slot.angleDeg,
    showTape: false,
    zOrder: slot.zOrder,
  }))
}

async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement | null> {
  if (typeof URL === 'undefined' || !URL.createObjectURL || typeof Image === 'undefined') {
    return null
  }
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

function drawCategoryIconRow(
  ctx: CanvasRenderingContext2D,
  categories: ActivityCategory[],
  centerY: number,
  radius: number,
  isNight: boolean
): void {
  if (categories.length === 0) return
  const spacing = Math.min(165, Math.floor(760 / Math.max(1, categories.length)))
  const startX = COLLAGE_WIDTH / 2 - ((categories.length - 1) * spacing) / 2
  const angles = [-8, 6, -5, 9, -7]

  categories.forEach((category, idx) => {
    const cx = startX + idx * spacing
    const cy = centerY + (idx % 2 === 0 ? -12 : 14)
    drawCategoryIconSticker(ctx, {
      cx,
      cy,
      category,
      radius,
      angleDeg: angles[idx % angles.length]!,
      isNight,
    })
  })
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
 * Renderiza el PNG 9:16 (1080×1920) del Álbum Semanal:
 * Polaroids brillantes juntas + stickers die-cut de ícono de categoría + sello de fecha + corazón cromado.
 * Sin respuestas de prompts ni bloques de texto largos.
 */
export async function renderWeeklyCollageCanvas(
  collage: WeeklyCollageItem,
  options: CollageRenderOptions = {}
): Promise<Blob> {
  const palette = getCollagePalette(options.silkPalette ?? silkThemeStore.getPalette())

  const canvas = document.createElement('canvas')
  canvas.width = COLLAGE_WIDTH
  canvas.height = COLLAGE_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('No se pudo inicializar Canvas 2D para generar el collage')
  }

  // 1. Fondo editorial Liquid Crystal
  drawCollageBackdrop(ctx, COLLAGE_WIDTH, COLLAGE_HEIGHT, palette)

  // 2. Cabecera minimalista + sello de fecha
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
  drawWrappedText(ctx, coupleTitle, padX, 190, 680, 64, 1)

  const rangeLabel = formatWeekRangeLabel(collage.week_start_date, collage.week_end_date)
  ctx.fillStyle = palette.mutedText
  ctx.font = '600 28px system-ui, -apple-system, sans-serif'
  ctx.fillText(rangeLabel, padX, 240)

  drawDateStampSticker(
    ctx,
    COLLAGE_WIDTH - 178,
    152,
    'SEMANA',
    formatShortDateLabel(collage.week_start_date).toUpperCase(),
    6,
    false,
    palette.accent,
    palette.blushBg
  )

  // 3. Cargar fotos privadas de R2
  const photoEntries = extractWeeklyPhotoEntries(collage)
  const loadedPhotoImages = await Promise.all(
    photoEntries.map((entry) => loadImageFromSignedMediaKey(entry.mediaKey))
  )
  const loadedPhotos = photoEntries
    .map((entry, idx) => ({ entry, image: loadedPhotoImages[idx] }))
    .filter((item): item is { entry: ExtractedPhotoEntry; image: HTMLImageElement } =>
      Boolean(item.image)
    )

  const categories = extractStickerCategories(collage.highlights, undefined, 5)

  // 4. Composición 100% visual (Polaroids + stickers die-cut de ícono de categoría)
  if (loadedPhotos.length === 0) {
    // Sin fotos: composición de stickers de íconos de categoría alrededor del corazón cromado
    drawChromeHeartSticker(ctx, COLLAGE_WIDTH / 2, 760, 145, -6, palette.isNight)
    drawSparkleSticker(ctx, COLLAGE_WIDTH / 2 + 230, 560, 56, 15, palette.isNight)
    drawSparkleSticker(ctx, COLLAGE_WIDTH / 2 - 235, 920, 44, -12, palette.isNight)
    drawCategoryIconRow(ctx, categories, 1160, 64, palette.isNight)
  } else if (loadedPhotos.length === 1) {
    const p = loadedPhotos[0]!
    drawGlossyPolaroid(ctx, {
      cx: COLLAGE_WIDTH / 2,
      cy: 845,
      width: 700,
      height: 840,
      angleDeg: -2.2,
      image: p.image,
      dateLabel: p.entry.dateLabel,
      showTape: true,
      tapeAngleDeg: 3.5,
      isNight: palette.isNight,
    })
    drawChromeHeartSticker(ctx, 175, 455, 74, -12, palette.isNight)
    drawSparkleSticker(ctx, COLLAGE_WIDTH - 165, 470, 46, 14, palette.isNight)
    drawCategoryIconRow(ctx, categories, 1470, 56, palette.isNight)
  } else if (loadedPhotos.length === 2) {
    const [p1, p2] = loadedPhotos
    drawGlossyPolaroid(ctx, {
      cx: 348,
      cy: 695,
      width: 495,
      height: 595,
      angleDeg: -5.0,
      image: p1!.image,
      dateLabel: p1!.entry.dateLabel,
      showTape: true,
      tapeAngleDeg: 4,
      isNight: palette.isNight,
    })
    drawGlossyPolaroid(ctx, {
      cx: 735,
      cy: 1030,
      width: 495,
      height: 595,
      angleDeg: 4.5,
      image: p2!.image,
      dateLabel: p2!.entry.dateLabel,
      showTape: true,
      tapeAngleDeg: -5,
      isNight: palette.isNight,
    })
    drawChromeHeartSticker(ctx, 845, 510, 74, 10, palette.isNight)
    drawSparkleSticker(ctx, 210, 1140, 46, -10, palette.isNight)
    drawCategoryIconRow(ctx, categories, 1520, 54, palette.isNight)
  } else {
    const slots = [
      { cx: 315, cy: 590, angleDeg: -4.8, showTape: true },
      { cx: 760, cy: 620, angleDeg: 4.2, showTape: true },
      { cx: 325, cy: 1110, angleDeg: 3.4, showTape: false },
      { cx: 755, cy: 1090, angleDeg: -4.0, showTape: true },
    ]
    loadedPhotos.slice(0, 4).forEach((p, idx) => {
      const slot = slots[idx]!
      drawGlossyPolaroid(ctx, {
        cx: slot.cx,
        cy: slot.cy,
        width: 445,
        height: 534,
        angleDeg: slot.angleDeg,
        image: p.image,
        dateLabel: p.entry.dateLabel,
        showTape: slot.showTape,
        isNight: palette.isNight,
      })
    })
    drawChromeHeartSticker(ctx, COLLAGE_WIDTH / 2, 855, 68, -8, palette.isNight)
    drawSparkleSticker(ctx, COLLAGE_WIDTH - 110, 345, 42, 14, palette.isNight)
    drawCategoryIconRow(ctx, categories, 1545, 52, palette.isNight)
  }

  // 5. Pill discreto de conteo y pie
  drawDieCutPillSticker(ctx, {
    cx: COLLAGE_WIDTH / 2,
    cy: 1715,
    text: `♥ ${collage.activities_count} ${collage.activities_count === 1 ? 'recuerdo' : 'recuerdos'}`,
    angleDeg: -1.8,
    bgStart: palette.silk.brandMagenta,
    bgEnd: palette.silk.brandPink,
    fontSize: 24,
    isNight: false,
  })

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
 * Renderiza el PNG 9:16 (1080×1920) del Mural Mensual tipo Yope (sin Polaroids):
 * Siluetas recortadas con contorno blanco die-cut encimadas edge-to-edge sobre la paleta activa
 * de `silkThemeStore` + sello del mes, corazón cromado y stickers die-cut de categorías.
 */
export async function renderMonthlyCollageCanvas(
  collage: MonthlyCollageItem,
  options: CollageRenderOptions = {}
): Promise<Blob> {
  const palette = getCollagePalette(options.silkPalette ?? silkThemeStore.getPalette())

  const canvas = document.createElement('canvas')
  canvas.width = COLLAGE_WIDTH
  canvas.height = COLLAGE_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('No se pudo inicializar Canvas 2D para generar el collage mensual')
  }

  // 1. Fondo editorial Liquid Silk sincronizado con el tema activo
  drawCollageBackdrop(ctx, COLLAGE_WIDTH, COLLAGE_HEIGHT, palette)

  // 2. Resolver hasta 12 recortes + versiones completas desde Dexie / cola secuencial (1 foto a la vez)
  const photoItems = collage.photos.slice(0, 12)
  const loadedEntries: Array<{
    id: string
    photo: MonthlyCollageItem['photos'][number]
    cutoutImage: HTMLImageElement
    fullImage: HTMLImageElement
    hasSilhouette: boolean
    coverage?: number
    touchesEdges: CutoutEdgeTouch
  }> = []

  for (let i = 0; i < photoItems.length; i++) {
    const photo = photoItems[i]!
    try {
      const cutout = await getOrCreateSubjectCutout({
        mediaKey: photo.media_key,
        loadSourceBlob: () => fetchPrivatePhotoBlob(photo.media_key),
      })
      const cutoutImage = await loadImageFromBlob(cutout.blob)
      if (!cutoutImage) continue

      const fullImage =
        cutout.fullBlob && cutout.fullBlob !== cutout.blob
          ? (await loadImageFromBlob(cutout.fullBlob)) ?? cutoutImage
          : cutoutImage

      loadedEntries.push({
        id: `${collage.id}-${i}-${photo.media_key}`,
        photo,
        cutoutImage,
        fullImage,
        hasSilhouette: cutout.mode === 'silhouette',
        coverage: cutout.coverage,
        touchesEdges: cutout.touchesEdges,
      })
    } catch {
      // Si una foto privada falla al descargarse, continuar con el resto del mural
    }
  }

  const categories = extractStickerCategories(collage.highlights, collage.top_categories, 5)

  // 3. Mosaico Yope en 2 capas sincronizado 1:1 con la vista en vivo:
  //    Capa base rectangular 100% cubierta + Siluetas frontales (Painter's Algorithm + anclaje de bordes)
  if (loadedEntries.length > 0) {
    const entryById = new Map(loadedEntries.map((e) => [e.id, e]))
    const placements = planMonthlyYopeComposition(
      loadedEntries.map((e) => ({
        id: e.id,
        mediaKey: e.photo.media_key,
        hasSilhouette: e.hasSilhouette,
        coverage: e.coverage ?? null,
        touchesEdges: e.touchesEdges,
      })),
      options.layoutPrefs
    )

    const wallTopY = 235
    const wallHeight = 1380
    const wallBottomY = wallTopY + wallHeight

    ctx.save()
    ctx.beginPath()
    ctx.rect(0, wallTopY, COLLAGE_WIDTH, wallHeight)
    ctx.clip()

    const ordered = [...placements].sort((a, b) => a.slot.zOrder - b.slot.zOrder)

    for (const placement of ordered) {
      const entry = entryById.get(placement.id)
      if (!entry) continue
      const { slot } = placement

      const boxW = Math.round((slot.widthPct / 100) * COLLAGE_WIDTH)
      const boxH = Math.round((slot.maxHeightPct / 100) * wallHeight)

      if (placement.renderMode === 'full') {
        const cx = Math.round((slot.cxPct / 100) * COLLAGE_WIDTH)
        const cy = Math.round(wallTopY + (slot.cyPct / 100) * wallHeight)
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate((slot.angleDeg * Math.PI) / 180)
        ctx.shadowColor = 'rgba(15, 23, 42, 0.22)'
        ctx.shadowBlur = 18
        ctx.shadowOffsetX = 0
        ctx.shadowOffsetY = 8
        drawCoverImage(ctx, entry.fullImage, -boxW / 2, -boxH / 2, boxW, boxH, 6)
        ctx.restore()
      } else {
        const img = entry.cutoutImage
        const natW = Math.max(1, img.naturalWidth || img.width)
        const natH = Math.max(1, img.naturalHeight || img.height)
        const scale = Math.min(boxW / natW, boxH / natH)
        const drawW = Math.round(natW * scale)
        const drawH = Math.round(natH * scale)

        let cx = Math.round((slot.cxPct / 100) * COLLAGE_WIDTH)
        let cy = Math.round(wallTopY + (slot.cyPct / 100) * wallHeight)
        const hasManualOffset = Boolean(options.layoutPrefs?.positionOffsets?.[entry.photo.media_key])

        // Mismo anclaje de bordes que MonthlyYopeWall para cero cortes flotando
        if (!hasManualOffset) {
          if (slot.anchor.startsWith('bottom') && entry.touchesEdges.bottom) {
            cy = Math.round(wallBottomY - drawH / 2 + 8)
          } else if (
            slot.anchor === 'right-edge' &&
            entry.touchesEdges.right &&
            !entry.touchesEdges.left
          ) {
            cx = Math.round(COLLAGE_WIDTH - drawW / 2 + 8)
          } else if (
            slot.anchor === 'left-edge' &&
            entry.touchesEdges.left &&
            !entry.touchesEdges.right
          ) {
            cx = Math.round(drawW / 2 - 8)
          }
        }

        drawDieCutSilhouette(ctx, {
          cx,
          cy,
          maxWidth: boxW,
          maxHeight: boxH,
          angleDeg: slot.angleDeg,
          image: img,
          borderWidth: 0,
        })
      }
    }

    ctx.restore()
  } else {
    drawChromeHeartSticker(ctx, COLLAGE_WIDTH / 2, 820, 150, -6, palette.isNight)
    drawSparkleSticker(ctx, COLLAGE_WIDTH / 2 + 230, 620, 56, 14, palette.isNight)
    drawSparkleSticker(ctx, COLLAGE_WIDTH / 2 - 230, 990, 44, -12, palette.isNight)
  }

  // 4. Velo superior e inferior suave para mantener legibilidad sobre siluetas edge-to-edge
  const topMist = ctx.createLinearGradient(0, 0, 0, 280)
  topMist.addColorStop(0, palette.bgStart)
  topMist.addColorStop(0.75, 'rgba(255, 255, 255, 0.72)')
  topMist.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = topMist
  ctx.fillRect(0, 0, COLLAGE_WIDTH, 280)

  const bottomMist = ctx.createLinearGradient(0, COLLAGE_HEIGHT - 340, 0, COLLAGE_HEIGHT)
  bottomMist.addColorStop(0, 'rgba(255, 255, 255, 0)')
  bottomMist.addColorStop(0.55, 'rgba(255, 255, 255, 0.76)')
  bottomMist.addColorStop(1, palette.bgEnd)
  ctx.fillStyle = bottomMist
  ctx.fillRect(0, COLLAGE_HEIGHT - 340, COLLAGE_WIDTH, 340)

  // 5. Cabecera del mes + sello postal die-cut
  const padX = 76
  ctx.fillStyle = palette.accent
  ctx.font = '700 24px system-ui, -apple-system, sans-serif'
  ctx.fillText('LAZUS · MURAL MENSUAL', padX, 114)

  const monthTitle = formatMonthLabel(collage.month_key)
  ctx.fillStyle = palette.primaryText
  ctx.font = '800 62px system-ui, -apple-system, sans-serif'
  drawWrappedText(ctx, monthTitle, padX, 184, 680, 68, 1)

  const coupleSubtitle =
    options.myName && options.partnerName
      ? `${options.myName} & ${options.partnerName}`
      : 'Nuestros recuerdos del mes'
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
    false,
    palette.accent,
    palette.blushBg
  )

  // 6. Detalles finales: corazón cromado + destellos + stickers die-cut de categoría + conteo
  drawChromeHeartSticker(ctx, 132, 1605, 72, -12, palette.isNight)
  drawSparkleSticker(ctx, COLLAGE_WIDTH - 108, 286, 40, 16, palette.isNight)
  drawCategoryIconRow(ctx, categories, 1615, 50, palette.isNight)

  const statsLabel =
    loadedEntries.length > 0
      ? `♥ ${collage.activities_count} recuerdos · ${loadedEntries.length} fotos`
      : `♥ ${collage.activities_count} recuerdos este mes`

  drawDieCutPillSticker(ctx, {
    cx: COLLAGE_WIDTH / 2,
    cy: 1740,
    text: statsLabel,
    angleDeg: -1.5,
    bgStart: palette.silk.brandMagenta,
    bgEnd: palette.silk.brandPink,
    fontSize: 25,
    isNight: false,
  })

  drawFooter(ctx, `Mural privado · ${monthTitle}`, palette)

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((out) => resolve(out), 'image/png')
  )
  canvas.width = 0
  canvas.height = 0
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
      // Si el share sheet falla (ej. NotAllowedError en iOS), caemos al fallback de descarga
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
