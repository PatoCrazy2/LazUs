import { db } from '../../../db'
import { recordCutoutMetric } from '../../../lib/perfDiagnostics'
import { mediaApi } from '../api/media.api'
import {
  createOrganicDieCutFallback,
  downscaleImageBlob,
  inspectCutoutPngMetadata,
  MAX_CUTOUT_INFERENCE_DIM,
  MAX_RENDER_DIMENSION,
  readImageBlobDimensions,
} from './cutout-canvas'
import type {
  CutoutEdgeTouch,
  CutoutExtractionOptions,
  CutoutExtractionOutcome,
  CutoutExtractionResult,
  SubjectCutoutProvider,
  SubjectCutoutResult,
} from './subject-cutout.types'

const DEFAULT_EDGE_TOUCH: CutoutEdgeTouch = {
  top: false,
  right: false,
  bottom: false,
  left: false,
}
import { isSlowCutoutDeviceDetected, recordCutoutInferenceDuration } from './cutout-budget'
import {
  supportsDedicatedCutoutWorker,
  WebSubjectCutoutProvider,
} from './web-subject-cutout.provider'

export const MAX_CACHED_CUTOUTS = 48
export const DEFAULT_PREWARM_DELAY_MS = 1_500

export type CutoutQueuePriority = 'high' | 'normal' | 'low'

const CUTOUT_PRIORITY_RANK: Record<CutoutQueuePriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
}

/**
 * Cola estrictamente secuencial (concurrencia = 1) con soporte de prioridad
 * (`high` para bloque `live` / export PNG / demanda manual, `low` para refinamiento
 * de bloques cerrados y prewarm) para proteger la RAM en iOS Safari sin bloquear la vista activa.
 */
export class SequentialCutoutQueue {
  private running = false
  private readonly pending: Array<{
    priority: number
    run: () => void
  }> = []

  enqueue<T>(task: () => Promise<T>, priority: CutoutQueuePriority = 'normal'): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const rank = CUTOUT_PRIORITY_RANK[priority] ?? CUTOUT_PRIORITY_RANK.normal
      const entry = {
        priority: rank,
        run: () => {
          Promise.resolve()
            .then(task)
            .then(resolve, reject)
            .finally(() => {
              this.running = false
              this.drainNext()
            })
        },
      }

      // Mantener prioridad ascendente y orden FIFO estricto dentro del mismo nivel
      let insertAt = this.pending.length
      for (let i = 0; i < this.pending.length; i++) {
        if (rank < this.pending[i]!.priority) {
          insertAt = i
          break
        }
      }
      this.pending.splice(insertAt, 0, entry)

      if (!this.running) {
        this.drainNext()
      }
    })
  }

  private drainNext(): void {
    if (this.running) return
    const next = this.pending.shift()
    if (!next) return
    this.running = true
    next.run()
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
      qualityScore: cached.qualityScore,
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
  onSourceReady?: (info: { fullBlob: Blob }) => void
  provider?: SubjectCutoutProvider
  createFallback?: typeof createOrganicDieCutFallback
  readDimensions?: typeof readImageBlobDimensions
  queue?: SequentialCutoutQueue
  forceRecompute?: boolean
  maxCachedEntries?: number
  /** Prioridad en la cola secuencial ONNX (`high` > `normal` > `low`). */
  priority?: CutoutQueuePriority
  /** Si retorna true, omite la inferencia ONNX y devuelve la foto completa sin escribir en Dexie. */
  shouldDeferInference?: () => boolean
  /** Notifica la duración real de la inferencia recién ejecutada para el presupuesto adaptativo. */
  onInferenceCompleted?: (durationMs: number | undefined) => void
}

/**
 * Ejecuta tareas asíncronas sobre una lista con concurrencia máxima acotada
 * (útil para descargas paralelas en red manteniendo la cola ONNX en concurrencia = 1).
 */
export async function runWithBoundedConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return
  const limit = Math.max(1, Math.min(concurrency, items.length))
  let nextIndex = 0

  const runners = Array.from({ length: limit }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++
      await worker(items[idx]!)
    }
  })

  await Promise.all(runners)
}

/**
 * Obtiene el recorte PNG transparente desde caché local (Dexie) o descarga la foto
 * (disparando `onSourceReady` apenas está lista para render progresivo) y encola
 * únicamente la inferencia ONNX de 1 foto en 1 para proteger la RAM en iOS Safari.
 * Si el proveedor devuelve `null` o falla, aplica el fallback orgánico die-cut.
 */
export async function getOrCreateSubjectCutout(
  params: GetOrCreateSubjectCutoutParams
): Promise<SubjectCutoutResult> {
  const {
    mediaKey,
    loadSourceBlob,
    onSourceReady,
    provider,
    createFallback = createOrganicDieCutFallback,
    readDimensions = readImageBlobDimensions,
    queue = cutoutQueue,
    forceRecompute = false,
    maxCachedEntries = MAX_CACHED_CUTOUTS,
    priority = 'normal',
    shouldDeferInference,
    onInferenceCompleted,
  } = params

  if (!forceRecompute) {
    const cached = await getCachedSubjectCutout(mediaKey)
    if (cached) {
      recordCutoutMetric({
        durationMs: 0,
        mode: cached.mode,
        fromCache: true,
        deferred: false,
      })
      return cached
    }
  }

  // Fast-path: si el caller ya decidió diferir ONNX (ej. export PNG durante "Compartir" en iOS
  // para no superar la ventana de 5s de navigator.share), no hacer fila en `cutoutQueue` ni
  // esperar un recorte en vuelo en `inFlightByMediaKey`.
  if (!forceRecompute && shouldDeferInference?.()) {
    const sourceBlob = await loadSourceBlob()
    const fullRender = await downscaleImageBlob(sourceBlob, MAX_RENDER_DIMENSION, {
      quality: 0.86,
      preferWebP: true,
    })

    if (onSourceReady) {
      try {
        onSourceReady({ fullBlob: fullRender.blob })
      } catch {
        // Nunca interrumpir el flujo si el callback de preview falla
      }
    }

    recordCutoutMetric({
      durationMs: 0,
      mode: 'organic_fallback',
      fromCache: false,
      deferred: true,
    })

    return {
      mediaKey,
      blob: fullRender.blob,
      fullBlob: fullRender.blob,
      mode: 'organic_fallback',
      width: fullRender.width,
      height: fullRender.height,
      coverage: 1,
      touchesEdges: { ...DEFAULT_EDGE_TOUCH },
      fromCache: false,
      deferred: true,
    }
  }

  const existingInFlight = !forceRecompute ? inFlightByMediaKey.get(mediaKey) : undefined
  if (existingInFlight) {
    return existingInFlight
  }

  const workPromise = (async (): Promise<SubjectCutoutResult> => {
    // 1. Descarga + downscale HD (hasta 1080px WebP/JPEG @ 0.86) fuera de la cola ONNX
    //    para permitir preview progresivo nítido inmediato y reutilizarlo al componer la máscara
    const sourceBlob = await loadSourceBlob()
    const fullRender = await downscaleImageBlob(sourceBlob, MAX_RENDER_DIMENSION, {
      quality: 0.86,
      preferWebP: true,
    })

    if (onSourceReady) {
      try {
        onSourceReady({ fullBlob: fullRender.blob })
      } catch {
        // Nunca interrumpir el flujo de recorte si el callback de preview falla
      }
    }

    // 2. Inferencia ONNX estrictamente secuencial (concurrencia = 1) a 600px respetando prioridad
    return await queue.enqueue(async (): Promise<SubjectCutoutResult> => {
      // Re-verificar caché justo al obtener el turno en la cola
      if (!forceRecompute) {
        const cachedWhileWaiting = await getCachedSubjectCutout(mediaKey)
        if (cachedWhileWaiting) {
          recordCutoutMetric({
            durationMs: 0,
            mode: cachedWhileWaiting.mode,
            fromCache: true,
            deferred: false,
          })
          return cachedWhileWaiting
        }
      }

      // Presupuesto adaptativo: si el dispositivo lento agotó su cupo automático, devolver foto
      // completa sin correr ONNX ni marcarla como paisaje permanente en Dexie.
      if (shouldDeferInference?.()) {
        recordCutoutMetric({
          durationMs: 0,
          mode: 'organic_fallback',
          fromCache: false,
          deferred: true,
        })
        return {
          mediaKey,
          blob: fullRender.blob,
          fullBlob: fullRender.blob,
          mode: 'organic_fallback',
          width: fullRender.width,
          height: fullRender.height,
          coverage: 1,
          touchesEdges: { ...DEFAULT_EDGE_TOUCH },
          fromCache: false,
          deferred: true,
        }
      }

      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()

      const selectedProvider = provider ?? activeProvider
      const isWithinInferenceDim =
        Math.max(fullRender.width, fullRender.height) <= MAX_CUTOUT_INFERENCE_DIM
      const extractionOptions: CutoutExtractionOptions = {
        renderMaxDimension: MAX_RENDER_DIMENSION,
        alreadyDownscaled: isWithinInferenceDim,
      }

      let detailedResult: CutoutExtractionResult | null = null
      let extractedBlob: Blob | null = null
      let transientError = false
      let outcomeDurationMs: number | undefined

      try {
        if (selectedProvider.extractSubjectCutoutOutcome) {
          const outcome: CutoutExtractionOutcome =
            await selectedProvider.extractSubjectCutoutOutcome(fullRender.blob, extractionOptions)
          if (outcome.status === 'silhouette') {
            detailedResult = outcome.result
            extractedBlob = outcome.result.blob
            outcomeDurationMs = outcome.result.durationMs
          } else if (outcome.status === 'transient_error') {
            transientError = true
            outcomeDurationMs = outcome.durationMs
          } else {
            outcomeDurationMs = outcome.durationMs
          }
        } else if (selectedProvider.extractSubjectCutoutDetailed) {
          detailedResult = await selectedProvider.extractSubjectCutoutDetailed(
            fullRender.blob,
            extractionOptions
          )
          extractedBlob = detailedResult?.blob ?? null
          outcomeDurationMs = detailedResult?.durationMs
        } else {
          extractedBlob = await selectedProvider.extractSubjectCutout(
            fullRender.blob,
            extractionOptions
          )
        }
      } catch {
        transientError = true
        detailedResult = null
        extractedBlob = null
      }

      // Ante un fallo transitorio (timeout, error WASM/red, terminación del Worker),
      // NO envenenar Dexie grabando `organic_fallback` permanente: devolver `deferred: true`
      // para permitir reintento al tocar la foto o al volver a abrir el mural.
      if (transientError) {
        const elapsedMs =
          outcomeDurationMs ??
          Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt)
        recordCutoutMetric({
          durationMs: elapsedMs,
          mode: 'organic_fallback',
          fromCache: false,
          deferred: true,
        })
        return {
          mediaKey,
          blob: fullRender.blob,
          fullBlob: fullRender.blob,
          mode: 'organic_fallback',
          width: fullRender.width,
          height: fullRender.height,
          coverage: 1,
          touchesEdges: { ...DEFAULT_EDGE_TOUCH },
          fromCache: false,
          inferenceDurationMs: outcomeDurationMs,
          deferred: true,
        }
      }

      let finalBlob: Blob
      let mode: SubjectCutoutResult['mode']
      let width: number
      let height: number
      let coverage: number | undefined
      let qualityScore: number | undefined
      let touchesEdges: CutoutEdgeTouch = { ...DEFAULT_EDGE_TOUCH }
      let inferenceDurationMs: number | undefined = outcomeDurationMs

      if (detailedResult && detailedResult.blob.size > 0) {
        finalBlob = detailedResult.blob
        mode = 'silhouette'
        width = detailedResult.width
        height = detailedResult.height
        coverage = detailedResult.coverage
        qualityScore = detailedResult.qualityScore
        touchesEdges = detailedResult.touchesEdges ?? { ...DEFAULT_EDGE_TOUCH }
        inferenceDurationMs = detailedResult.durationMs
      } else if (extractedBlob && extractedBlob.size > 0) {
        if (params.readDimensions) {
          const dims = await readDimensions(extractedBlob, MAX_RENDER_DIMENSION)
          width = dims.width
          height = dims.height
        } else {
          const meta = await inspectCutoutPngMetadata(extractedBlob, MAX_RENDER_DIMENSION)
          width = meta.width
          height = meta.height
          coverage = meta.coverage
          touchesEdges = meta.touchesEdges
        }
        finalBlob = extractedBlob
        mode = 'silhouette'
      } else {
        const fallback = await createFallback(fullRender.blob, mediaKey, MAX_RENDER_DIMENSION)
        finalBlob = fallback.blob
        mode = 'organic_fallback'
        width = fallback.width
        height = fallback.height
        coverage = 1
        qualityScore = 0
      }

      recordCutoutInferenceDuration(inferenceDurationMs)
      onInferenceCompleted?.(inferenceDurationMs)

      try {
        await db.subject_cutouts.put({
          mediaKey,
          blob: finalBlob,
          fullBlob: fullRender.blob,
          mode,
          width,
          height,
          coverage,
          qualityScore,
          touchesEdges,
          createdAt: Date.now(),
        })
        await evictOldestCutoutsIfNeeded(maxCachedEntries)
      } catch {
        // Si IndexedDB está llena o en modo privado estricto, devolver igualmente el recorte en memoria
      }

      const finalDurationMs =
        inferenceDurationMs ??
        Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt)
      recordCutoutMetric({
        durationMs: finalDurationMs,
        mode,
        fromCache: false,
        deferred: false,
      })

      return {
        mediaKey,
        blob: finalBlob,
        fullBlob: fullRender.blob,
        mode,
        width,
        height,
        coverage,
        qualityScore,
        touchesEdges,
        fromCache: false,
        inferenceDurationMs,
      }
    }, priority)
  })().finally(() => {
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

export interface PrewarmSubjectCutoutOptions {
  delayMs?: number
  provider?: SubjectCutoutProvider
  queue?: SequentialCutoutQueue
  canPrewarm?: () => boolean
}

function defaultCanPrewarmCutout(): boolean {
  if (!supportsDedicatedCutoutWorker()) {
    return false
  }
  if (isSlowCutoutDeviceDetected()) {
    return false
  }
  if (typeof navigator !== 'undefined') {
    const navWithMem = navigator as Navigator & { deviceMemory?: number }
    if (typeof navWithMem.deviceMemory === 'number' && navWithMem.deviceMemory < 2) {
      return false
    }
  }
  return true
}

function scheduleAfterDelayAndIdle(delayMs: number, task: () => void): void {
  const runWhenIdle = () => {
    const win =
      typeof window !== 'undefined'
        ? (window as Window & {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
          })
        : undefined
    if (win && typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(() => task(), { timeout: 2_000 })
      return
    }
    task()
  }

  if (delayMs <= 0) {
    runWhenIdle()
    return
  }

  setTimeout(runWhenIdle, delayMs)
}

/**
 * Pre-calcula silenciosamente en segundo plano el recorte de una foto recién subida usando
 * el Blob ya presente en memoria (cero descarga extra desde R2), tras un respiro inicial
 * para no competir con la cámara ni las animaciones post-envío.
 */
export function prewarmSubjectCutout(
  mediaKey: string,
  sourceBlob: Blob,
  options?: PrewarmSubjectCutoutOptions
): Promise<SubjectCutoutResult | null> {
  if (!mediaKey || !sourceBlob || sourceBlob.size === 0) {
    return Promise.resolve(null)
  }

  const canRun = options?.canPrewarm ?? defaultCanPrewarmCutout
  if (!canRun()) {
    return Promise.resolve(null)
  }

  const delayMs = options?.delayMs ?? DEFAULT_PREWARM_DELAY_MS

  return new Promise<SubjectCutoutResult | null>((resolve) => {
    scheduleAfterDelayAndIdle(delayMs, () => {
      void getOrCreateSubjectCutout({
        mediaKey,
        loadSourceBlob: () => Promise.resolve(sourceBlob),
        provider: options?.provider,
        queue: options?.queue,
        priority: 'low',
      })
        .then((result) => resolve(result))
        .catch(() => resolve(null))
    })
  })
}
