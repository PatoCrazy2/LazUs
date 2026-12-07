import { db } from '../../../db'
import { mediaApi } from '../api/media.api'
import {
  createOrganicDieCutFallback,
  downscaleImageBlob,
  inspectCutoutPngMetadata,
  MAX_CUTOUT_DIMENSION,
  readImageBlobDimensions,
} from './cutout-canvas'
import type {
  CutoutEdgeTouch,
  SubjectCutoutProvider,
  SubjectCutoutResult,
} from './subject-cutout.types'

const DEFAULT_EDGE_TOUCH: CutoutEdgeTouch = {
  top: false,
  right: false,
  bottom: false,
  left: false,
}
import { WebSubjectCutoutProvider } from './web-subject-cutout.provider'

export const MAX_CACHED_CUTOUTS = 48

/**
 * Cola estrictamente secuencial (concurrencia = 1) para evitar procesar
 * múltiples recortes ONNX/Canvas simultáneamente y prevenir picos de RAM en iOS Safari.
 */
export class SequentialCutoutQueue {
  private tail: Promise<unknown> = Promise.resolve()

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task)
    this.tail = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }
}

const defaultProvider = new WebSubjectCutoutProvider()
let activeProvider: SubjectCutoutProvider = defaultProvider
const cutoutQueue = new SequentialCutoutQueue()
const inFlightByMediaKey = new Map<string, Promise<SubjectCutoutResult>>()

/**
 * Permite reemplazar el motor de recorte global en arranque
 * (ej. Capacitor + Apple Vision / ML Kit en futura app nativa, o mocks en pruebas).
 */
export function setSubjectCutoutProvider(provider: SubjectCutoutProvider): void {
  activeProvider = provider
}

export function getSubjectCutoutProvider(): SubjectCutoutProvider {
  return activeProvider
}

export function resetSubjectCutoutProvider(): void {
  activeProvider = defaultProvider
}

/**
 * Descarga el blob privado de una foto desde R2 usando URL firmada efímera.
 */
export async function fetchPrivatePhotoBlob(
  mediaKey: string,
  knownSignedUrl?: string | null
): Promise<Blob> {
  const url = knownSignedUrl || (await mediaApi.requestViewUrl(mediaKey)).view_url
  const isSameOrigin = typeof window !== 'undefined' && url.startsWith(window.location.origin)

  const response = await fetch(url, {
    credentials: isSameOrigin ? 'include' : 'omit',
    mode: isSameOrigin ? 'same-origin' : 'cors',
  })

  if (!response.ok) {
    throw new Error(`No se pudo descargar la foto privada (${response.status})`)
  }

  return await response.blob()
}

export async function getCachedSubjectCutout(
  mediaKey: string
): Promise<SubjectCutoutResult | null> {
  try {
    const cached = await db.subject_cutouts.get(mediaKey)
    if (!cached || !cached.blob || cached.blob.size === 0) {
      return null
    }
    return {
      mediaKey: cached.mediaKey,
      blob: cached.blob,
      fullBlob: cached.fullBlob ?? cached.blob,
      mode: cached.mode,
      width: cached.width,
      height: cached.height,
      coverage: cached.coverage,
      touchesEdges: cached.touchesEdges ?? { ...DEFAULT_EDGE_TOUCH },
      fromCache: true,
    }
  } catch {
    return null
  }
}

async function evictOldestCutoutsIfNeeded(maxEntries: number = MAX_CACHED_CUTOUTS): Promise<void> {
  try {
    const total = await db.subject_cutouts.count()
    if (total <= maxEntries) return

    const excess = total - maxEntries
    const oldest = await db.subject_cutouts.orderBy('createdAt').limit(excess).primaryKeys()
    if (oldest.length > 0) {
      await db.subject_cutouts.bulkDelete(oldest)
    }
  } catch {
    // Nunca interrumpir el flujo visual si la poda LRU falla
  }
}

export interface GetOrCreateSubjectCutoutParams {
  mediaKey: string
  loadSourceBlob: () => Promise<Blob>
  provider?: SubjectCutoutProvider
  createFallback?: typeof createOrganicDieCutFallback
  readDimensions?: typeof readImageBlobDimensions
  queue?: SequentialCutoutQueue
  forceRecompute?: boolean
  maxCachedEntries?: number
}

/**
 * Obtiene el recorte PNG transparente desde caché local (Dexie) o lo procesa
 * de 1 foto en 1, guardando el resultado en IndexedDB para carga instantánea.
 * Si el proveedor devuelve `null` o falla, aplica el fallback orgánico die-cut.
 */
export async function getOrCreateSubjectCutout(
  params: GetOrCreateSubjectCutoutParams
): Promise<SubjectCutoutResult> {
  const {
    mediaKey,
    loadSourceBlob,
    provider,
    createFallback = createOrganicDieCutFallback,
    readDimensions = readImageBlobDimensions,
    queue = cutoutQueue,
    forceRecompute = false,
    maxCachedEntries = MAX_CACHED_CUTOUTS,
  } = params

  if (!forceRecompute) {
    const cached = await getCachedSubjectCutout(mediaKey)
    if (cached) {
      return cached
    }
  }

  const existingInFlight = !forceRecompute ? inFlightByMediaKey.get(mediaKey) : undefined
  if (existingInFlight) {
    return existingInFlight
  }

  const workPromise = queue
    .enqueue(async (): Promise<SubjectCutoutResult> => {
      // Re-verificar caché justo al obtener el turno en la cola
      if (!forceRecompute) {
        const cachedWhileWaiting = await getCachedSubjectCutout(mediaKey)
        if (cachedWhileWaiting) {
          return cachedWhileWaiting
        }
      }

      const sourceBlob = await loadSourceBlob()
      const compactFull = await downscaleImageBlob(sourceBlob, MAX_CUTOUT_DIMENSION)
      const selectedProvider = provider ?? activeProvider

      let extractedBlob: Blob | null = null
      try {
        extractedBlob = await selectedProvider.extractSubjectCutout(compactFull.blob)
      } catch {
        extractedBlob = null
      }

      let finalBlob: Blob
      let mode: SubjectCutoutResult['mode']
      let width: number
      let height: number
      let coverage: number | undefined
      let touchesEdges: CutoutEdgeTouch = { ...DEFAULT_EDGE_TOUCH }

      if (extractedBlob && extractedBlob.size > 0) {
        if (params.readDimensions) {
          const dims = await readDimensions(extractedBlob, MAX_CUTOUT_DIMENSION)
          width = dims.width
          height = dims.height
        } else {
          const meta = await inspectCutoutPngMetadata(extractedBlob, MAX_CUTOUT_DIMENSION)
          width = meta.width
          height = meta.height
          coverage = meta.coverage
          touchesEdges = meta.touchesEdges
        }
        finalBlob = extractedBlob
        mode = 'silhouette'
      } else {
        const fallback = await createFallback(sourceBlob, mediaKey, MAX_CUTOUT_DIMENSION)
        finalBlob = fallback.blob
        mode = 'organic_fallback'
        width = fallback.width
        height = fallback.height
        coverage = 1
      }

      try {
        await db.subject_cutouts.put({
          mediaKey,
          blob: finalBlob,
          fullBlob: compactFull.blob,
          mode,
          width,
          height,
          coverage,
          touchesEdges,
          createdAt: Date.now(),
        })
        await evictOldestCutoutsIfNeeded(maxCachedEntries)
      } catch {
        // Si IndexedDB está llena o en modo privado estricto, devolver igualmente el recorte en memoria
      }

      return {
        mediaKey,
        blob: finalBlob,
        fullBlob: compactFull.blob,
        mode,
        width,
        height,
        coverage,
        touchesEdges,
        fromCache: false,
      }
    })
    .finally(() => {
      inFlightByMediaKey.delete(mediaKey)
    })

  if (!forceRecompute) {
    inFlightByMediaKey.set(mediaKey, workPromise)
  }

  return workPromise
}

export async function clearSubjectCutoutCache(): Promise<void> {
  await db.subject_cutouts.clear()
}
