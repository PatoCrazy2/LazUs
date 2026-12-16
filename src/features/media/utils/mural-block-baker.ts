import { db, type LocalMuralBakedBlock } from '../../../db'
import { recordBakeMetric } from '../../../lib/perfDiagnostics'
import { silkThemeStore, type SilkThemePalette } from '../../../lib/silkThemeStore'
import { mediaApi } from '../api/media.api'
import {
  createCutoutSessionBudget,
  downscaleImageBlob,
  fetchPrivatePhotoBlob,
  getCachedSubjectCutout,
  getOrCreateSubjectCutout,
  MAX_RENDER_DIMENSION,
  prioritizeMuralCutoutKeys,
  runWithBoundedConcurrency,
  SLOW_DEVICE_MAX_AUTO_SILHOUETTES,
  supportsCanvasWebPEncoding,
  type CutoutEdgeTouch,
  type CutoutQueuePriority,
  type SubjectCutoutResult,
} from '../cutout'
import {
  PORTRAIT_BACKDROP_FOCAL_Y,
  drawCollageBackdrop,
  drawCoverImage,
  drawDieCutSilhouette,
  drawObsidianSilkBackdrop,
  getCollagePalette,
  shouldUseUpperBackdropFocal,
} from './collage-stickers'
import {
  computeMuralBlockSignatureHash,
  type MonthlyYopePhotoItem,
  type MuralBlockSurface,
} from './mural-blocks'
import {
  getTargetBackdropCount,
  MURAL_CANVAS_ASPECT_RATIO,
  planMonthlyYopeComposition,
  type MonthlyWallLayoutPrefs,
} from './yope-layout'

/** Ancho canónico del bloque horneado WebP (~780 px para nitidez retina 2x móvil y bajo consumo RAM) */
export const BAKED_BLOCK_WIDTH = 780
/** Alto exacto `9:15` del bloque horneado WebP (780 / (9/15) = 1300) */
export const BAKED_BLOCK_HEIGHT = Math.round(BAKED_BLOCK_WIDTH / MURAL_CANVAS_ASPECT_RATIO)
/** Calidad WebP equilibrada para bloques cerrados del mural */
export const BAKED_BLOCK_WEBP_QUALITY = 0.82
/** Calidad JPEG para navegadores sin encoder WebP en Canvas (ej. iOS Safari) */
export const BAKED_BLOCK_JPEG_QUALITY = 0.82
/** Umbral de inferencia ONNX en bloques cerrados para diferir fotos de tapiz (`backdrop`) en dispositivos lentos */
export const BAKED_BLOCK_SLOW_INFERENCE_MS = 5_000
/** Límite máximo de bloques WebP retenidos en Dexie con política LRU */
export const MAX_BAKED_BLOCKS = 24

const MAX_PARALLEL_BAKE_DOWNLOADS = 3

export interface BakeCanvasTarget {
  width: number
  height: number
  getContext(contextId: '2d'): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  encodeWebP(quality: number): Promise<Blob | null>
  release(): void
}

export interface BakedBlockLoadResult {
  record: LocalMuralBakedBlock
  fromCache: boolean
}

export interface BakeMuralBlockParams {
  monthKey: string
  blockId: string
  photos: readonly MonthlyYopePhotoItem[]
  layoutPrefs?: MonthlyWallLayoutPrefs | null
  surface?: MuralBlockSurface
  silkPalette?: SilkThemePalette
  width?: number
  height?: number
  quality?: number
  signal?: AbortSignal
  /**
   * Callback progresivo opcional (ej. `MuralBlockBakedView`): cuando faltan recortes en Dexie,
   * emite primero una vista estática rápida (~1–2 s) usando los recortes cacheados + fotos
   * completas descargadas en paralelo, sin bloquear la UI en "Preparando..." mientras ONNX
   * termina en segundo plano. No se persiste en `db.mural_baked_blocks`.
   */
  onPreviewReady?: (preview: { blob: Blob; width: number; height: number }) => void
  /** Prioridad en la cola secuencial ONNX para fotos sin recorte en caché (default `'low'`). */
  cutoutPriority?: CutoutQueuePriority
  /** Activa presupuesto adaptativo compartido para diferir fotos de tapiz en dispositivos lentos. */
  useAdaptiveBudget?: boolean
  /** Inyección opcional para tests unitarios sin DOM/red */
  deps?: {
    getCachedCutout?: (mediaKey: string) => Promise<SubjectCutoutResult | null>
    fetchSourceBlob?: (mediaKey: string, knownSignedUrl?: string | null) => Promise<Blob>
    resolveCutout?: (
      mediaKey: string,
      knownSignedUrl?: string | null,
      preloadedSourceBlob?: Blob
    ) => Promise<SubjectCutoutResult>
    loadImageFromBlob?: (blob: Blob) => Promise<HTMLImageElement | null>
    createCanvas?: (width: number, height: number) => BakeCanvasTarget
    now?: () => number
  }
}

function hasIndexedDbSupport(): boolean {
  return typeof indexedDB !== 'undefined'
}

function isBlobOfMimeType(blob: Blob | null | undefined, expectedMime: string): boolean {
  if (!blob || blob.size <= 0) return false
  const normalized = (blob.type || '').toLowerCase().split(';')[0]?.trim()
  return normalized === expectedMime
}

/**
 * Codifica un Canvas a `image/webp` verificando estrictamente `blob.type === 'image/webp'`.
 * En iOS Safari / WebKit, `canvas.toBlob('image/webp')` y `convertToBlob({ type: 'image/webp' })`
 * degradan silenciosamente a `image/png` (~2 MB) en lugar de devolver `null`; en ese caso cae
 * al encoder `image/jpeg` acelerado por hardware (~150–260 KB).
 */
export async function encodeCanvasWithWebPFallback(
  encode: (mimeType: 'image/webp' | 'image/jpeg', quality: number) => Promise<Blob | null>,
  quality: number,
  options?: { skipWebP?: boolean }
): Promise<Blob | null> {
  let webp: Blob | null = null
  if (!options?.skipWebP) {
    webp = await encode('image/webp', quality).catch(() => null)
    if (webp && isBlobOfMimeType(webp, 'image/webp')) {
      return webp
    }
  }

  const jpegQuality = Math.min(BAKED_BLOCK_JPEG_QUALITY, Math.max(0.5, quality))
  const jpeg = await encode('image/jpeg', jpegQuality).catch(() => null)
  if (jpeg && jpeg.size > 0) {
    return jpeg
  }

  return webp && webp.size > 0 ? webp : null
}

export function buildBakedBlockKey(monthKey: string, blockId: string): string {
  return `${monthKey}:${blockId}`
}

/**
 * Lee un bloque WebP horneado desde `db.mural_baked_blocks`.
 * Si el `signatureHash` no coincide, lo considera obsoleto y devuelve `null` para disparar re-horneado.
 * En acierto de caché actualiza `updatedAt` (LRU).
 */
export async function getBakedMuralBlock(
  monthKey: string,
  blockId: string,
  expectedSignatureHash: string,
  now: () => number = Date.now
): Promise<LocalMuralBakedBlock | null> {
  if (!hasIndexedDbSupport()) return null
  const key = buildBakedBlockKey(monthKey, blockId)

  try {
    const existing = await db.mural_baked_blocks.get(key)
    if (!existing) return null
    if (existing.signatureHash !== expectedSignatureHash) {
      return null
    }
    // Auto-sanar bloques PNG (~2 MB) cacheados previamente en iOS Safari por fallback silencioso de WebKit
    if (!existing.blob || existing.blob.size === 0 || isBlobOfMimeType(existing.blob, 'image/png')) {
      return null
    }
    const touchedAt = now()
    // Actualizar timestamp LRU en segundo plano sin bloquear el pintado
    void db.mural_baked_blocks.update(key, { updatedAt: touchedAt }).catch(() => undefined)
    return {
      ...existing,
      updatedAt: touchedAt,
    }
  } catch {
    return null
  }
}

/**
 * Poda LRU de `db.mural_baked_blocks` conservando como máximo `maxEntries` bloques más recientes.
 */
export async function pruneBakedMuralBlocks(
  maxEntries: number = MAX_BAKED_BLOCKS
): Promise<number> {
  if (!hasIndexedDbSupport()) return 0
  const cap = Math.max(0, Math.floor(maxEntries))

  try {
    const all = await db.mural_baked_blocks.orderBy('updatedAt').toArray()
    if (all.length <= cap) return 0
    const excess = all.slice(0, all.length - cap)
    const keysToDelete = excess.map((entry) => entry.key)
    await db.mural_baked_blocks.bulkDelete(keysToDelete)
    return keysToDelete.length
  } catch {
    return 0
  }
}

/**
 * Persiste un bloque WebP horneado en `db.mural_baked_blocks` y aplica poda LRU (`MAX_BAKED_BLOCKS = 24`).
 */
export async function saveBakedMuralBlock(
  entry: Omit<LocalMuralBakedBlock, 'key' | 'updatedAt'> & { updatedAt?: number },
  maxEntries: number = MAX_BAKED_BLOCKS
): Promise<LocalMuralBakedBlock> {
  const record: LocalMuralBakedBlock = {
    key: buildBakedBlockKey(entry.monthKey, entry.blockId),
    monthKey: entry.monthKey,
    blockId: entry.blockId,
    signatureHash: entry.signatureHash,
    blob: entry.blob,
    width: entry.width,
    height: entry.height,
    updatedAt: entry.updatedAt ?? Date.now(),
  }

  if (hasIndexedDbSupport()) {
    try {
      await db.mural_baked_blocks.put(record)
      await pruneBakedMuralBlocks(maxEntries)
    } catch {
      // Nunca interrumpir el render del mural si IndexedDB está restringida (ej. modo privado Safari)
    }
  }

  return record
}

/**
 * Elimina un bloque horneado puntual de Dexie (por ejemplo al invalidar manualmente).
 */
export async function invalidateBakedMuralBlock(
  monthKey: string,
  blockId: string
): Promise<void> {
  if (!hasIndexedDbSupport()) return
  try {
    await db.mural_baked_blocks.delete(buildBakedBlockKey(monthKey, blockId))
  } catch {
    // Ignorar errores de almacenamiento local
  }
}

export function createDefaultBakeCanvas(width: number, height: number): BakeCanvasTarget {
  if (typeof document !== 'undefined') {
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
      async encodeWebP(quality: number) {
        const canEncodeWebP = await supportsCanvasWebPEncoding()
        return await encodeCanvasWithWebPFallback(
          (mimeType, q) =>
            new Promise<Blob | null>((resolve) => {
              try {
                canvas.toBlob((out) => resolve(out), mimeType, q)
              } catch {
                resolve(null)
              }
            }),
          quality,
          { skipWebP: !canEncodeWebP }
        )
      },
      release() {
        canvas.width = 0
        canvas.height = 0
      },
    }
  }

  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height)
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
      async encodeWebP(quality: number) {
        const canEncodeWebP = await supportsCanvasWebPEncoding()
        return await encodeCanvasWithWebPFallback(
          (mimeType, q) => canvas.convertToBlob({ type: mimeType, quality: q }),
          quality,
          { skipWebP: !canEncodeWebP }
        )
      },
      release() {
        canvas.width = 0
        canvas.height = 0
      },
    }
  }

  throw new Error('No hay soporte de Canvas 2D ni OffscreenCanvas disponible para hornear bloques')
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

interface InFlightBakePreview {
  blob: Blob
  width: number
  height: number
}

interface InFlightBakeSubscriber {
  signal?: AbortSignal
  onPreviewReady?: (preview: InFlightBakePreview) => void
}

interface InFlightBakeEntry {
  promise: Promise<BakedBlockLoadResult>
  subscribers: Set<InFlightBakeSubscriber>
  latestPreview: InFlightBakePreview | null
}

const inFlightBakes = new Map<string, InFlightBakeEntry>()

function awaitFlightForSubscriber(
  flight: InFlightBakeEntry,
  subscriber: InFlightBakeSubscriber
): Promise<BakedBlockLoadResult> {
  const signal = subscriber.signal
  if (signal?.aborted) {
    flight.subscribers.delete(subscriber)
    return Promise.reject(new DOMException('Baking cancelado al salir del viewport', 'AbortError'))
  }

  return new Promise<BakedBlockLoadResult>((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      flight.subscribers.delete(subscriber)
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort)
      }
    }
    const onAbort = signal
      ? () => {
          if (settled) return
          settled = true
          cleanup()
          reject(new DOMException('Baking cancelado al salir del viewport', 'AbortError'))
        }
      : null

    if (signal && onAbort) {
      signal.addEventListener('abort', onAbort, { once: true })
    }

    flight.promise.then(
      (result) => {
        if (settled) return
        settled = true
        cleanup()
        resolve(result)
      },
      (err) => {
        if (settled) return
        settled = true
        cleanup()
        reject(err)
      }
    )
  })
}

const EMPTY_BAKE_EDGE_TOUCH: CutoutEdgeTouch = {
  top: false,
  right: false,
  bottom: false,
  left: false,
}

interface LoadedBakeEntry {
  id: string
  mediaKey: string
  cutoutImage: HTMLImageElement
  fullImage: HTMLImageElement
  hasSilhouette: boolean
  coverage?: number
  qualityScore?: number
  aspectRatio: number | null
  touchesEdges: CutoutEdgeTouch
}

async function rasterizeMuralBlockToBlob(params: {
  photos: readonly MonthlyYopePhotoItem[]
  cutoutsByKey: ReadonlyMap<string, SubjectCutoutResult>
  layoutPrefs?: MonthlyWallLayoutPrefs | null
  surface: MuralBlockSurface
  silkPalette: SilkThemePalette
  width: number
  height: number
  quality: number
  loadImageFromBlob: (blob: Blob) => Promise<HTMLImageElement | null>
  createCanvas: (width: number, height: number) => BakeCanvasTarget
  throwIfAborted: () => void
}): Promise<Blob> {
  const {
    photos,
    cutoutsByKey,
    layoutPrefs,
    surface,
    silkPalette,
    width,
    height,
    quality,
    loadImageFromBlob,
    createCanvas,
    throwIfAborted,
  } = params

  const loadedEntries: LoadedBakeEntry[] = []
  for (const photo of photos) {
    throwIfAborted()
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

  if (loadedEntries.length === 0 && photos.length > 0) {
    throw new Error('No se pudieron cargar imágenes para hornear el bloque del mural')
  }

  throwIfAborted()

  const canvas = createCanvas(width, height)
  let blob: Blob | null = null
  try {
    const rawCtx = canvas.getContext('2d')
    if (!rawCtx) {
      throw new Error('No se pudo inicializar Canvas 2D para hornear el bloque del mural')
    }
    const ctx = rawCtx as CanvasRenderingContext2D
    const palette = getCollagePalette(silkPalette)

    if (surface === 'obsidian') {
      drawObsidianSilkBackdrop(ctx, width, height, palette)
    } else {
      drawCollageBackdrop(ctx, width, height, palette)
    }

    if (loadedEntries.length > 0) {
      const entryById = new Map(loadedEntries.map((entry) => [entry.id, entry]))
      const placements = planMonthlyYopeComposition(
        loadedEntries.map((entry) => ({
          id: entry.id,
          mediaKey: entry.mediaKey,
          hasSilhouette: entry.hasSilhouette,
          coverage: entry.coverage ?? null,
          qualityScore: entry.qualityScore ?? null,
          aspectRatio: entry.aspectRatio,
          touchesEdges: entry.touchesEdges,
        })),
        layoutPrefs ?? { shuffleSeed: 0, modeOverrides: {} }
      )

      const ordered = [...placements].sort((a, b) => a.slot.zOrder - b.slot.zOrder)
      const edgeBleedPx = Math.round(width * 0.008)

      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, width, height)
      ctx.clip()

      for (const placement of ordered) {
        const entry = entryById.get(placement.id)
        if (!entry) continue
        const { slot } = placement

        const boxW = Math.round((slot.widthPct / 100) * width)
        const boxH = Math.round((slot.maxHeightPct / 100) * height)

        if (placement.renderMode === 'full') {
          const cx = Math.round((slot.cxPct / 100) * width)
          const cy = Math.round((slot.cyPct / 100) * height)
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
          ctx.shadowColor = 'rgba(0, 0, 0, 0.32)'
          ctx.shadowBlur = 14
          ctx.shadowOffsetX = 0
          ctx.shadowOffsetY = 6
          drawCoverImage(ctx, entry.fullImage, -boxW / 2, -boxH / 2, boxW, boxH, 4, focalY)
          ctx.restore()
        } else {
          const img = entry.cutoutImage
          const natW = Math.max(1, img.naturalWidth || img.width)
          const natH = Math.max(1, img.naturalHeight || img.height)
          const scale = Math.min(boxW / natW, boxH / natH)
          const drawW = Math.round(natW * scale)
          const drawH = Math.round(natH * scale)

          let cx = Math.round((slot.cxPct / 100) * width)
          let cy = Math.round((slot.cyPct / 100) * height)
          const hasManualOffset = Boolean(layoutPrefs?.positionOffsets?.[entry.mediaKey])

          if (!hasManualOffset) {
            if (
              slot.anchor === 'top-center' &&
              entry.touchesEdges.top &&
              !entry.touchesEdges.bottom
            ) {
              cy = Math.round(drawH / 2 - edgeBleedPx)
            } else if (slot.anchor.startsWith('bottom') && entry.touchesEdges.bottom) {
              cy = Math.round(height - drawH / 2 + edgeBleedPx)
            } else if (
              slot.anchor === 'right-edge' &&
              entry.touchesEdges.right &&
              !entry.touchesEdges.left
            ) {
              cx = Math.round(width - drawW / 2 + edgeBleedPx)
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

    blob = await canvas.encodeWebP(quality)
  } finally {
    // Liberar inmediatamente la memoria del backing store del canvas en iOS Safari (Jetsam)
    canvas.release()
  }

  if (!blob) {
    throw new Error('No se pudo codificar la imagen WebP del bloque horneado')
  }

  return blob
}

/**
 * Resuelve un bloque cerrado del mural:
 * 1. Busca primero en `db.mural_baked_blocks` por `monthKey:blockId` y `signatureHash` exacto
 *    (0 llamadas ONNX, 0 descargas de red, 0 Canvas si coincide).
 * 2. Si no existe o cambió `signatureHash`:
 *    - Si se proporciona `onPreviewReady` y faltan recortes en Dexie, emite primero un bloque
 *      estático rápido (~1–2 s) con los recortes cacheados + fotos descargadas en paralelo,
 *      evitando bloquear la UI en "Preparando..." durante la cola ONNX.
 *    - Resuelve los recortes faltantes priorizando slots `foreground` con baja prioridad (`low`)
 *      y presupuesto adaptativo compartido, rasteriza a WebP/JPEG ~780×1300 liberando el Canvas
 *      en `finally`, y guarda el resultado definitivo en `db.mural_baked_blocks` (LRU 24).
 */
export async function bakeOrLoadMuralBlock(
  params: BakeMuralBlockParams
): Promise<BakedBlockLoadResult> {
  const surface: MuralBlockSurface = params.surface ?? 'obsidian'
  const silkPalette = params.silkPalette ?? silkThemeStore.getPalette()
  const width = params.width ?? BAKED_BLOCK_WIDTH
  const height = params.height ?? BAKED_BLOCK_HEIGHT
  const quality = params.quality ?? BAKED_BLOCK_WEBP_QUALITY
  const now = params.deps?.now ?? Date.now
  const cutoutPriority: CutoutQueuePriority = params.cutoutPriority ?? 'low'
  const useAdaptiveBudget = params.useAdaptiveBudget ?? false

  const signatureHash = computeMuralBlockSignatureHash(params.photos, params.layoutPrefs, {
    surface,
    themeId: silkPalette.id,
  })

  const cacheLookupStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()

  // 1. Acierto de caché en Dexie -> 0 ONNX, 0 red, 0 Canvas
  const cached = await getBakedMuralBlock(params.monthKey, params.blockId, signatureHash, now)
  if (cached) {
    recordBakeMetric({
      durationMs: Math.max(
        0,
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - cacheLookupStartedAt
      ),
      fromCache: true,
      blobBytes: cached.blob.size,
      mimeType: cached.blob.type,
      photoCount: params.photos.length,
    })
    return { record: cached, fromCache: true }
  }

  const dedupeKey = `${buildBakedBlockKey(params.monthKey, params.blockId)}:${signatureHash}`
  const subscriber: InFlightBakeSubscriber = {
    signal: params.signal,
    onPreviewReady: params.onPreviewReady,
  }

  const existingFlight = inFlightBakes.get(dedupeKey)
  if (existingFlight) {
    if (params.signal?.aborted) {
      throw new DOMException('Baking cancelado al salir del viewport', 'AbortError')
    }
    existingFlight.subscribers.add(subscriber)
    if (existingFlight.latestPreview && subscriber.onPreviewReady) {
      try {
        subscriber.onPreviewReady(existingFlight.latestPreview)
      } catch {
        // Nunca interrumpir la suscripción al vuelo compartido si falla el callback de preview
      }
    }
    return await awaitFlightForSubscriber(existingFlight, subscriber)
  }

  const subscribers = new Set<InFlightBakeSubscriber>([subscriber])
  const flightEntry: InFlightBakeEntry = {
    promise: Promise.resolve() as unknown as Promise<BakedBlockLoadResult>,
    subscribers,
    latestPreview: null,
  }

  const isFlightAborted = (): boolean => {
    if (flightEntry.subscribers.size === 0) return true
    for (const sub of flightEntry.subscribers) {
      if (!sub.signal?.aborted) return false
    }
    return true
  }

  const bakePromise = (async (): Promise<BakedBlockLoadResult> => {
    const throwIfAborted = () => {
      if (isFlightAborted()) {
        throw new DOMException('Baking cancelado al salir del viewport', 'AbortError')
      }
    }

    throwIfAborted()

    const getCachedCutout = params.deps?.getCachedCutout ?? getCachedSubjectCutout
    const fetchSourceBlob = params.deps?.fetchSourceBlob ?? fetchPrivatePhotoBlob
    const loadImageFromBlob = params.deps?.loadImageFromBlob ?? defaultLoadImageFromBlob
    const createCanvas = params.deps?.createCanvas ?? createDefaultBakeCanvas

    const targetBackdrop = getTargetBackdropCount(params.photos.length)
    const foregroundTarget = Math.max(1, params.photos.length - targetBackdrop)
    const maxSlowSilhouettes = Math.min(SLOW_DEVICE_MAX_AUTO_SILHOUETTES, foregroundTarget)
    const blockBudget = useAdaptiveBudget
      ? createCutoutSessionBudget({
          slowThresholdMs: BAKED_BLOCK_SLOW_INFERENCE_MS,
          maxAutoSilhouettes: maxSlowSilhouettes,
        })
      : null

    let cachedSilhouettesCount = 0
    const shouldDeferPhoto = (mediaKey: string): boolean => {
      if (params.layoutPrefs?.modeOverrides?.[mediaKey] === 'full') {
        return true
      }
      if (!blockBudget) return false
      if (!blockBudget.isSlowDevice()) return false
      return cachedSilhouettesCount + blockBudget.getAutoComputedCount() >= maxSlowSilhouettes
    }

    const resolveCutout =
      params.deps?.resolveCutout ??
      ((mediaKey: string, knownSignedUrl?: string | null, preloadedSourceBlob?: Blob) =>
        getOrCreateSubjectCutout({
          mediaKey,
          loadSourceBlob: () =>
            preloadedSourceBlob
              ? Promise.resolve(preloadedSourceBlob)
              : fetchSourceBlob(mediaKey, knownSignedUrl),
          priority: cutoutPriority,
          ...(blockBudget || params.layoutPrefs?.modeOverrides?.[mediaKey] === 'full'
            ? {
                shouldDeferInference: () => shouldDeferPhoto(mediaKey),
                onInferenceCompleted: (durationMs) => {
                  blockBudget?.recordInference(durationMs)
                },
              }
            : {}),
        }))

    const cutoutsByKey = new Map<string, SubjectCutoutResult>()
    const downloadedSourcesByKey = new Map<string, Blob>()
    const batchSignedUrls = new Map<string, string>()

    const canInspectCache = !params.deps?.resolveCutout || Boolean(params.deps?.getCachedCutout)
    const uncachedPhotos: MonthlyYopePhotoItem[] = []

    if (canInspectCache && params.photos.length > 0) {
      for (const photo of params.photos) {
        throwIfAborted()
        const cachedCutout = await getCachedCutout(photo.mediaKey)
        if (cachedCutout) {
          cutoutsByKey.set(photo.mediaKey, cachedCutout)
          if (cachedCutout.mode === 'silhouette') {
            cachedSilhouettesCount += 1
          }
        } else {
          uncachedPhotos.push(photo)
        }
      }

      if (!params.deps?.fetchSourceBlob && !params.deps?.resolveCutout && uncachedPhotos.length > 1) {
        try {
          const batch = await mediaApi.requestViewUrls(uncachedPhotos.map((p) => p.mediaKey))
          for (const item of batch.items) {
            batchSignedUrls.set(item.media_key, item.view_url)
          }
        } catch {
          // Si falla el lote, fetchPrivatePhotoBlob hará fallback individual
        }
      }
    }

    throwIfAborted()

    // 2. Fase rápida opcional: si faltan recortes y algún suscriptor acepta preview progresivo,
    //    descargar las fotos faltantes en paralelo (=3) y emitir un bloque estático inmediato (~1–2 s)
    const hasPreviewListener = Array.from(flightEntry.subscribers).some((s) =>
      Boolean(s.onPreviewReady)
    )
    if (hasPreviewListener && uncachedPhotos.length > 0) {
      const previewCutoutsByKey = new Map<string, SubjectCutoutResult>(cutoutsByKey)

      await runWithBoundedConcurrency(
        uncachedPhotos,
        MAX_PARALLEL_BAKE_DOWNLOADS,
        async (photo) => {
          if (isFlightAborted()) return
          try {
            const rawBlob = await fetchSourceBlob(
              photo.mediaKey,
              batchSignedUrls.get(photo.mediaKey)
            )
            const compact = await downscaleImageBlob(rawBlob, MAX_RENDER_DIMENSION, {
              quality: 0.86,
              preferWebP: true,
            })
            downloadedSourcesByKey.set(photo.mediaKey, compact.blob)
            previewCutoutsByKey.set(photo.mediaKey, {
              mediaKey: photo.mediaKey,
              blob: compact.blob,
              fullBlob: compact.blob,
              mode: 'organic_fallback',
              width: compact.width,
              height: compact.height,
              coverage: 1,
              touchesEdges: { ...EMPTY_BAKE_EDGE_TOUCH },
              fromCache: false,
              deferred: true,
            })
          } catch {
            // Si falla una descarga puntual, continuar con el resto del preview
          }
        }
      )

      throwIfAborted()

      if (previewCutoutsByKey.size > 0) {
        try {
          const previewBlob = await rasterizeMuralBlockToBlob({
            photos: params.photos,
            cutoutsByKey: previewCutoutsByKey,
            layoutPrefs: params.layoutPrefs,
            surface,
            silkPalette,
            width,
            height,
            quality,
            loadImageFromBlob,
            createCanvas,
            throwIfAborted,
          })
          const previewPayload: InFlightBakePreview = { blob: previewBlob, width, height }
          flightEntry.latestPreview = previewPayload
          for (const sub of flightEntry.subscribers) {
            if (!sub.signal?.aborted && sub.onPreviewReady) {
              try {
                sub.onPreviewReady(previewPayload)
              } catch {
                // Ignorar errores de callback de preview en un suscriptor puntual
              }
            }
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw err
          }
          // Nunca abortar el horneado definitivo si falla el preview provisional
        }
      }
    }

    throwIfAborted()

    // 3. Resolver recortes faltantes priorizando slots frontales; ONNX sigue secuencial (= 1)
    const pendingToResolve = canInspectCache ? uncachedPhotos : [...params.photos]
    const orderedKeys = prioritizeMuralCutoutKeys(pendingToResolve.map((p) => p.mediaKey))
    const photoByKey = new Map(pendingToResolve.map((p) => [p.mediaKey, p]))
    const orderedPendingPhotos = orderedKeys
      .map((key) => photoByKey.get(key))
      .filter((p): p is MonthlyYopePhotoItem => Boolean(p))

    // Si ya se descargaron los Blobs en la fase de preview, recorrer secuencialmente en orden prioritario
    // para respetar el orden exacto de presupuesto y permitir abortar de inmediato al salir del viewport.
    if (downloadedSourcesByKey.size > 0) {
      for (const photo of orderedPendingPhotos) {
        throwIfAborted()
        try {
          const cutout = await resolveCutout(
            photo.mediaKey,
            batchSignedUrls.get(photo.mediaKey),
            downloadedSourcesByKey.get(photo.mediaKey)
          )
          cutoutsByKey.set(photo.mediaKey, cutout)
        } catch {
          // Si falla una foto puntual, usar su foto completa ya descargada si existe
          const fallbackBlob = downloadedSourcesByKey.get(photo.mediaKey)
          if (fallbackBlob) {
            cutoutsByKey.set(photo.mediaKey, {
              mediaKey: photo.mediaKey,
              blob: fallbackBlob,
              fullBlob: fallbackBlob,
              mode: 'organic_fallback',
              width: MAX_RENDER_DIMENSION,
              height: MAX_RENDER_DIMENSION,
              coverage: 1,
              touchesEdges: { ...EMPTY_BAKE_EDGE_TOUCH },
              fromCache: false,
              deferred: true,
            })
          }
        }
      }
    } else {
      await runWithBoundedConcurrency(
        orderedPendingPhotos,
        MAX_PARALLEL_BAKE_DOWNLOADS,
        async (photo) => {
          if (isFlightAborted()) return
          try {
            const cutout = await resolveCutout(photo.mediaKey, batchSignedUrls.get(photo.mediaKey))
            cutoutsByKey.set(photo.mediaKey, cutout)
          } catch {
            // Si falla una foto puntual, continuar horneando el resto del bloque sin romper el mural
          }
        }
      )
    }

    throwIfAborted()

    // 4. Rasterizar bloque 9:15 definitivo (midiendo solo rasterización + codificación + guardado Dexie)
    const rasterizeStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const blob = await rasterizeMuralBlockToBlob({
      photos: params.photos,
      cutoutsByKey,
      layoutPrefs: params.layoutPrefs,
      surface,
      silkPalette,
      width,
      height,
      quality,
      loadImageFromBlob,
      createCanvas,
      throwIfAborted,
    })

    const record = await saveBakedMuralBlock(
      {
        monthKey: params.monthKey,
        blockId: params.blockId,
        signatureHash,
        blob,
        width,
        height,
        updatedAt: now(),
      },
      MAX_BAKED_BLOCKS
    )

    recordBakeMetric({
      durationMs: Math.max(
        0,
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - rasterizeStartedAt
      ),
      fromCache: false,
      blobBytes: blob.size,
      mimeType: blob.type,
      photoCount: params.photos.length,
    })

    return { record, fromCache: false }
  })()

  flightEntry.promise = bakePromise.finally(() => {
    if (inFlightBakes.get(dedupeKey) === flightEntry) {
      inFlightBakes.delete(dedupeKey)
    }
  })

  inFlightBakes.set(dedupeKey, flightEntry)
  return await awaitFlightForSubscriber(flightEntry, subscriber)
}

/**
 * Limpia el registro en memoria de horneados en vuelo (solo para tests).
 */
export function clearInFlightMuralBakes(): void {
  inFlightBakes.clear()
}
