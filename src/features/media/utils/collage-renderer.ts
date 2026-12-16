import type { MonthlyCollageItem } from '../../../../shared'
import { recordExportPngMetric } from '../../../lib/perfDiagnostics'
import { silkThemeStore, type SilkThemePalette } from '../../../lib/silkThemeStore'
import { mediaApi } from '../api/media.api'
import {
  fetchPrivatePhotoBlob,
  getCachedSubjectCutout,
  getOrCreateSubjectCutout,
  runWithBoundedConcurrency,
  type CutoutEdgeTouch,
  type SubjectCutoutResult,
} from '../cutout'
import { muralPrefsStore } from '../store/mural-prefs.store'
import {
  PORTRAIT_BACKDROP_FOCAL_Y,
  drawCoverImage,
  drawDieCutSilhouette,
  drawObsidianSilkBackdrop,
  getCollagePalette,
  shouldUseUpperBackdropFocal,
  type CollageTheme,
} from './collage-stickers'
import {
  partitionPhotosIntoMuralBlocks,
  type MonthlyYopePhotoItem,
  type MuralBlock,
} from './mural-blocks'
import {
  computeMonthlyYopeWallSlots,
  planMonthlyYopeComposition,
  type MonthlyWallLayoutPrefs,
} from './yope-layout'

export type { CollageTheme }

export const COLLAGE_WIDTH = 1080
export const COLLAGE_HEIGHT = 1920

const MAX_PARALLEL_EXPORT_DOWNLOADS = 3

export interface ExportCanvasTarget {
  width: number
  height: number
  getContext(contextId: '2d'): CanvasRenderingContext2D | null
  encodePng(): Promise<Blob | null>
  release(): void
}

export interface CollageRenderDeps {
  getCachedCutout?: (mediaKey: string) => Promise<SubjectCutoutResult | null>
  requestViewUrls?: (mediaKeys: string[]) => Promise<{ items: Array<{ media_key: string; view_url: string }> }>
  resolveCutout?: (mediaKey: string, knownSignedUrl?: string | null) => Promise<SubjectCutoutResult>
  loadImageFromBlob?: (blob: Blob) => Promise<HTMLImageElement | null>
  createCanvas?: (width: number, height: number) => ExportCanvasTarget
  loadLayoutPrefs?: (monthKey: string, blockId: string) => Promise<MonthlyWallLayoutPrefs | null>
}

export interface CollageRenderOptions {
  myName?: string
  partnerName?: string
  theme?: CollageTheme
  silkPalette?: SilkThemePalette
  layoutPrefs?: MonthlyWallLayoutPrefs
  /** Bloque específico del mural continuo a exportar (8–10 fotos HD). Si se omite, exporta el bloque más reciente. */
  block?: Pick<MuralBlock, 'blockId' | 'photos' | 'dateRangeLabel'>
  /** Inyección opcional para pruebas unitarias sin DOM ni red */
  deps?: CollageRenderDeps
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
 * Calcula los slots curados edge-to-edge estilo Yope para el Mural LazUs (1 a 14 siluetas)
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

async function defaultLoadImageFromBlob(blob: Blob): Promise<HTMLImageElement | null> {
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

function createDefaultExportCanvas(width: number, height: number): ExportCanvasTarget {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return {
    get width() {
      return canvas.width
    },
    set width(v: number) {
      canvas.width = v
    },
    get height() {
      return canvas.height
    },
    set height(v: number) {
      canvas.height = v
    },
    getContext(contextId: '2d') {
      return canvas.getContext(contextId)
    },
    async encodePng() {
      return await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((out) => resolve(out), 'image/png')
      )
    },
    release() {
      canvas.width = 0
      canvas.height = 0
    },
  }
}

function mapCollagePhotosToWallItems(collage: MonthlyCollageItem): MonthlyYopePhotoItem[] {
  return collage.photos.map((p) => ({
    id: p.id ?? `${collage.month_key}-${p.media_key}`,
    mediaKey: p.media_key,
    dateLabel: formatShortDateLabel(p.logical_date),
    logicalDate: p.logical_date,
  }))
}

/**
 * Renderiza el PNG 9:16 HD (1080×1920) del bloque seleccionado del Mural LazUs:
 * - Usa las 8–10 fotos HD del bloque centrado (o el bloque más reciente si no se indica `options.block`).
 * - Firma en un solo lote (`mediaApi.requestViewUrls`) cualquier foto que aún no esté cacheada en Dexie.
 * - Aplica las `layoutPrefs` persistidas del bloque (`mural_wall_prefs`) y el mismo `focalY` de `backdrop`
 *   para lograr paridad visual 1:1 con el lienzo en pantalla.
 * - Libera el backing store del Canvas (`width = 0; height = 0`) en `finally` (protección iOS Safari Jetsam).
 */
export async function renderMonthlyCollageCanvas(
  collage: MonthlyCollageItem,
  options: CollageRenderOptions = {}
): Promise<Blob> {
  const exportStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const palette = getCollagePalette(options.silkPalette ?? silkThemeStore.getPalette())

  const getCachedCutout = options.deps?.getCachedCutout ?? getCachedSubjectCutout
  const requestViewUrls =
    options.deps?.requestViewUrls ?? ((keys: string[]) => mediaApi.requestViewUrls(keys))
  const resolveCutout =
    options.deps?.resolveCutout ??
    ((mediaKey: string, knownSignedUrl?: string | null) =>
      getOrCreateSubjectCutout({
        mediaKey,
        loadSourceBlob: () => fetchPrivatePhotoBlob(mediaKey, knownSignedUrl),
        priority: 'high',
        // Durante el tap de "Compartir" nunca bloquear >5s corriendo ONNX en vivo sobre fotos sin caché
        // (p. ej. fotos en modo 'full' o diferidas del tapiz): preserva Transient User Activation en iOS Safari
        // para abrir el Share Sheet nativo al primer toque y mantiene paridad 1:1 con lo visible en pantalla.
        shouldDeferInference: () => true,
      }))
  const loadImageFromBlob = options.deps?.loadImageFromBlob ?? defaultLoadImageFromBlob
  const createCanvas = options.deps?.createCanvas ?? createDefaultExportCanvas
  const loadLayoutPrefs =
    options.deps?.loadLayoutPrefs ??
    ((monthKey: string, blockId: string) => muralPrefsStore.loadPrefs(monthKey, blockId))

  // 1. Determinar el bloque objetivo (8–10 fotos HD) y sus layoutPrefs persistidas
  let targetBlockId: string | null = options.block?.blockId ?? null
  let targetPhotos: MonthlyYopePhotoItem[]

  if (options.block) {
    targetPhotos = [...options.block.photos]
  } else {
    const partitioned = partitionPhotosIntoMuralBlocks(mapCollagePhotosToWallItems(collage))
    const latestBlock = partitioned[0]
    targetBlockId = latestBlock?.blockId ?? null
    targetPhotos = latestBlock ? [...latestBlock.photos] : []
  }

  let effectiveLayoutPrefs: MonthlyWallLayoutPrefs | undefined = options.layoutPrefs
  if (!effectiveLayoutPrefs && targetBlockId) {
    effectiveLayoutPrefs = (await loadLayoutPrefs(collage.month_key, targetBlockId)) ?? undefined
  }

  // 2. Firmar en un solo lote las fotos del bloque que aún no estén en Dexie (0 firmas 1-a-1 secuenciales)
  const batchSignedUrls = new Map<string, string>()
  if (targetPhotos.length > 0) {
    const uncachedKeysSet = new Set<string>()
    for (const photo of targetPhotos) {
      const cachedCutout = await getCachedCutout(photo.mediaKey)
      if (!cachedCutout) {
        uncachedKeysSet.add(photo.mediaKey)
      }
    }
    const uncachedKeys = Array.from(uncachedKeysSet)
    if (uncachedKeys.length > 0) {
      try {
        const batch = await requestViewUrls(uncachedKeys)
        for (const item of batch.items) {
          batchSignedUrls.set(item.media_key, item.view_url)
        }
      } catch {
        // Si falla el lote, fetchPrivatePhotoBlob hará fallback individual
      }
    }
  }

  // 3. Resolver recortes HD del bloque con concurrencia de descarga acotada (= 3); ONNX permanece secuencial (= 1)
  const cutoutsByKey = new Map<string, SubjectCutoutResult>()
  await runWithBoundedConcurrency(
    targetPhotos,
    MAX_PARALLEL_EXPORT_DOWNLOADS,
    async (photo) => {
      try {
        const cutout = await resolveCutout(photo.mediaKey, batchSignedUrls.get(photo.mediaKey))
        cutoutsByKey.set(photo.mediaKey, cutout)
      } catch {
        // Si una foto privada falla al descargarse, continuar con el resto del bloque
      }
    }
  )

  const loadedEntries: Array<{
    id: string
    mediaKey: string
    cutoutImage: HTMLImageElement
    fullImage: HTMLImageElement
    hasSilhouette: boolean
    coverage?: number
    qualityScore?: number
    aspectRatio: number | null
    touchesEdges: CutoutEdgeTouch
  }> = []

  for (const photo of targetPhotos) {
    const cutout = cutoutsByKey.get(photo.mediaKey)
    if (!cutout) continue

    const cutoutImage = await loadImageFromBlob(cutout.blob)
    if (!cutoutImage) continue

    const fullImage =
      cutout.fullBlob && cutout.fullBlob !== cutout.blob
        ? (await loadImageFromBlob(cutout.fullBlob)) ?? cutoutImage
        : cutoutImage

    const natW = cutout.width || cutoutImage.naturalWidth || cutoutImage.width
    const natH = cutout.height || cutoutImage.naturalHeight || cutoutImage.height

    loadedEntries.push({
      id: photo.id,
      mediaKey: photo.mediaKey,
      cutoutImage,
      fullImage,
      hasSilhouette: cutout.mode === 'silhouette',
      coverage: cutout.coverage,
      qualityScore: cutout.qualityScore,
      aspectRatio: natW > 0 && natH > 0 ? natW / natH : null,
      touchesEdges: cutout.touchesEdges,
    })
  }

  // 4. Renderizar mosaico Yope 1080×1920 sobre Seda Obsidiana y liberar Canvas siempre en finally
  const canvas = createCanvas(COLLAGE_WIDTH, COLLAGE_HEIGHT)
  let blob: Blob | null = null
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('No se pudo inicializar Canvas 2D para generar el collage mensual')
    }

    drawObsidianSilkBackdrop(ctx, COLLAGE_WIDTH, COLLAGE_HEIGHT, palette)

    if (loadedEntries.length > 0) {
      const entryById = new Map(loadedEntries.map((e) => [e.id, e]))
      const placements = planMonthlyYopeComposition(
        loadedEntries.map((e) => ({
          id: e.id,
          mediaKey: e.mediaKey,
          hasSilhouette: e.hasSilhouette,
          coverage: e.coverage ?? null,
          qualityScore: e.qualityScore ?? null,
          aspectRatio: e.aspectRatio,
          touchesEdges: e.touchesEdges,
        })),
        effectiveLayoutPrefs ?? { shuffleSeed: 0, modeOverrides: {} }
      )

      const wallTopY = 0
      const wallHeight = COLLAGE_HEIGHT
      const wallBottomY = COLLAGE_HEIGHT
      const edgeBleedPx = Math.round(COLLAGE_WIDTH * 0.008)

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
          const imgW = entry.fullImage.naturalWidth || entry.fullImage.width || 1
          const imgH = entry.fullImage.naturalHeight || entry.fullImage.height || 1
          const imgRatio = imgW / Math.max(1, imgH)
          const boxRatio = boxW / Math.max(1, boxH)
          const focalY = shouldUseUpperBackdropFocal(imgRatio, boxRatio)
            ? PORTRAIT_BACKDROP_FOCAL_Y
            : 0.5

          ctx.save()
          ctx.translate(cx, cy)
          ctx.rotate((slot.angleDeg * Math.PI) / 180)
          ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'
          ctx.shadowBlur = 18
          ctx.shadowOffsetX = 0
          ctx.shadowOffsetY = 8
          drawCoverImage(ctx, entry.fullImage, -boxW / 2, -boxH / 2, boxW, boxH, 6, focalY)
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
          const hasManualOffset = Boolean(effectiveLayoutPrefs?.positionOffsets?.[entry.mediaKey])

          // Mismo anclaje de bordes que MuralBlockCanvas y mural-block-baker para paridad 1:1
          if (!hasManualOffset) {
            if (slot.anchor === 'top-center' && entry.touchesEdges.top && !entry.touchesEdges.bottom) {
              cy = Math.round(wallTopY + drawH / 2 - edgeBleedPx)
            } else if (slot.anchor.startsWith('bottom') && entry.touchesEdges.bottom) {
              cy = Math.round(wallBottomY - drawH / 2 + edgeBleedPx)
            } else if (
              slot.anchor === 'right-edge' &&
              entry.touchesEdges.right &&
              !entry.touchesEdges.left
            ) {
              cx = Math.round(COLLAGE_WIDTH - drawW / 2 + edgeBleedPx)
            } else if (
              slot.anchor === 'left-edge' &&
              entry.touchesEdges.left &&
              !entry.touchesEdges.right
            ) {
              cx = Math.round(drawW / 2 - edgeBleedPx)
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
            shadowColor: 'rgba(15, 23, 42, 0.30)',
          })
        }
      }

      ctx.restore()
    }

    blob = await canvas.encodePng()
  } finally {
    canvas.release()
  }

  if (!blob) {
    throw new Error('No se pudo exportar la imagen PNG del collage mensual')
  }
  recordExportPngMetric({
    durationMs: Math.max(
      0,
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - exportStartedAt
    ),
    blobBytes: blob.size,
    photoCount: targetPhotos.length,
  })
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
        title: params.title ?? 'Nuestro Mural · LazUs',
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
