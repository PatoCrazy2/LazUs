import type { Config } from '@imgly/background-removal'
import {
  downscaleImageBlob,
  extractUniformBackgroundCutout,
  MAX_CUTOUT_INFERENCE_DIM,
  MAX_RENDER_DIMENSION,
  validateAndTrimCutoutPng,
} from './cutout-canvas'
import type { CutoutWorkerLike, CutoutWorkerResponse } from './cutout.worker.protocol'
import type {
  CutoutEdgeTouch,
  CutoutExtractionOptions,
  CutoutExtractionOutcome,
  CutoutExtractionResult,
  SubjectCutoutProvider,
} from './subject-cutout.types'

const DEFAULT_SEGMENTATION_TIMEOUT_MS = 25_000
/** Mantiene el Worker ONNX caliente 30s entre bloques para evitar cold starts de ~17s en iOS Safari */
export const DEFAULT_WORKER_IDLE_TERMINATE_MS = 30_000

const EMPTY_EDGE_TOUCH: CutoutEdgeTouch = {
  top: false,
  right: false,
  bottom: false,
  left: false,
}

export type RemoveBackgroundFn = (image: Blob, config?: Config) => Promise<Blob>

export interface WebSubjectCutoutProviderOptions {
  /** Resolución máxima para inferencia ONNX (por defecto 600px). */
  maxDimension?: number
  /** Resolución máxima para composición HD del recorte final (por defecto 1080px). */
  renderMaxDimension?: number
  timeoutMs?: number
  proxyToWorker?: boolean
  useDedicatedWorker?: boolean
  idleTerminateMs?: number
  createWorker?: () => CutoutWorkerLike
  publicPath?: string
  removeBackgroundFn?: RemoveBackgroundFn
  downscaleFn?: typeof downscaleImageBlob
  validateFn?: typeof validateAndTrimCutoutPng
  uniformBgFallbackFn?: typeof extractUniformBackgroundCutout
  canRunCheck?: () => boolean
}

export function supportsDedicatedCutoutWorker(): boolean {
  return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
}

export const SEGMENTATION_ASSETS_ROUTE_PREFIX = '/api/assets/segmentation/'

export function resolveSegmentationPublicPath(overridePath?: string): string | undefined {
  if (overridePath && overridePath.trim().length > 0) {
    return overridePath.endsWith('/') ? overridePath : `${overridePath}/`
  }

  const envPath =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
          ?.VITE_SEGMENTATION_PUBLIC_PATH
      : undefined
  if (envPath && envPath.trim().length > 0) {
    return envPath.endsWith('/') ? envPath : `${envPath}/`
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${SEGMENTATION_ASSETS_ROUTE_PREFIX}`
  }

  return undefined
}

function defaultCanRunWebSegmentation(): boolean {
  if (typeof WebAssembly === 'undefined') {
    return false
  }
  // En dispositivos muy limitados (< 2 GB RAM cuando el navegador expone deviceMemory),
  // evitar cargar el modelo ONNX/WASM y usar directamente el fallback orgánico die-cut.
  if (typeof navigator !== 'undefined') {
    const navWithMem = navigator as Navigator & { deviceMemory?: number }
    if (typeof navWithMem.deviceMemory === 'number' && navWithMem.deviceMemory < 2) {
      return false
    }
  }
  return true
}

let cachedRemoveBackground: RemoveBackgroundFn | null = null

async function loadDefaultRemoveBackground(): Promise<RemoveBackgroundFn> {
  if (cachedRemoveBackground) return cachedRemoveBackground
  const mod = await import('@imgly/background-removal')
  const fn: RemoveBackgroundFn = (image, config) => mod.removeBackground(image, config)
  cachedRemoveBackground = fn
  return fn
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('cutout_timeout'))
    }, timeoutMs)

    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/**
 * Proveedor Web (PWA) de recorte de silueta basado en `@imgly/background-removal`
 * con modelo cuantizado ligero (`isnet_quint8`) ejecutado en CPU/WASM.
 *
 * - Carga dinámica (lazy import) para no engordar el bundle principal.
 * - Redimensiona previamente a ~600px para proteger la memoria de iOS Safari.
 * - Valida cobertura alfa para detectar paisajes / máscaras vacías y devolver `null`,
 *   activando automáticamente el fallback orgánico die-cut.
 */
export class WebSubjectCutoutProvider implements SubjectCutoutProvider {
  readonly id = 'web-imgly-isnet-quint8'

  private readonly maxDimension: number
  private readonly renderMaxDimension: number
  private readonly timeoutMs: number
  private readonly proxyToWorker: boolean
  private readonly useDedicatedWorker: boolean
  private readonly idleTerminateMs: number
  private readonly createWorkerFn?: () => CutoutWorkerLike
  private readonly hasCustomInlineOverrides: boolean
  private readonly publicPath?: string
  private readonly removeBackgroundFn?: RemoveBackgroundFn
  private readonly downscaleFn: typeof downscaleImageBlob
  private readonly validateFn: typeof validateAndTrimCutoutPng
  private readonly uniformBgFallbackFn: typeof extractUniformBackgroundCutout
  private readonly canRunCheck: () => boolean

  private worker: CutoutWorkerLike | null = null
  private nextRequestId = 1
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private readonly pendingRequests = new Map<
    number,
    {
      resolve: (value: CutoutExtractionOutcome) => void
      timer: ReturnType<typeof setTimeout>
      startedAt: number
    }
  >()

  constructor(options: WebSubjectCutoutProviderOptions = {}) {
    this.maxDimension = options.maxDimension ?? MAX_CUTOUT_INFERENCE_DIM
    this.renderMaxDimension = options.renderMaxDimension ?? MAX_RENDER_DIMENSION
    this.timeoutMs = options.timeoutMs ?? DEFAULT_SEGMENTATION_TIMEOUT_MS
    this.proxyToWorker = options.proxyToWorker ?? true
    this.useDedicatedWorker = options.useDedicatedWorker ?? true
    this.idleTerminateMs = options.idleTerminateMs ?? DEFAULT_WORKER_IDLE_TERMINATE_MS
    this.createWorkerFn = options.createWorker
    this.hasCustomInlineOverrides = Boolean(
      options.removeBackgroundFn ||
        options.downscaleFn ||
        options.validateFn ||
        options.uniformBgFallbackFn
    )
    this.publicPath = options.publicPath
    this.removeBackgroundFn = options.removeBackgroundFn
    this.downscaleFn = options.downscaleFn ?? downscaleImageBlob
    this.validateFn = options.validateFn ?? validateAndTrimCutoutPng
    this.uniformBgFallbackFn = options.uniformBgFallbackFn ?? extractUniformBackgroundCutout
    this.canRunCheck = options.canRunCheck ?? defaultCanRunWebSegmentation
  }

  private shouldRunInWorker(): boolean {
    if (!this.useDedicatedWorker) return false
    if (this.createWorkerFn) return true
    if (this.hasCustomInlineOverrides) return false
    return supportsDedicatedCutoutWorker()
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
  }

  private scheduleIdleTerminate(): void {
    this.clearIdleTimer()
    if (!this.worker || this.pendingRequests.size > 0 || this.idleTerminateMs <= 0) {
      return
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      if (this.pendingRequests.size === 0) {
        this.terminateWorker()
      }
    }, this.idleTerminateMs)
  }

  private terminateWorker(abortReason?: string): void {
    this.clearIdleTimer()
    if (this.worker) {
      const current = this.worker
      this.worker = null
      current.onmessage = null
      current.onerror = null
      try {
        current.terminate()
      } catch {
        // Ignorar si ya estaba terminado
      }
    }

    if (this.pendingRequests.size > 0) {
      const reason = abortReason || 'cutout_worker_terminated'
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      for (const [, pending] of this.pendingRequests) {
        clearTimeout(pending.timer)
        pending.resolve({
          status: 'transient_error',
          error: reason,
          durationMs: Math.max(0, Math.round(now - pending.startedAt)),
        })
      }
      this.pendingRequests.clear()
    }
  }

  private ensureWorker(): CutoutWorkerLike {
    if (this.worker) {
      return this.worker
    }

    const instance: CutoutWorkerLike = this.createWorkerFn
      ? this.createWorkerFn()
      : (new Worker(new URL('./cutout.worker.ts', import.meta.url), {
          type: 'module',
        }) as unknown as CutoutWorkerLike)

    instance.onmessage = (event: MessageEvent<CutoutWorkerResponse>) => {
      const data = event.data
      if (!data || typeof data.id !== 'number') return
      const pending = this.pendingRequests.get(data.id)
      if (!pending) return

      this.pendingRequests.delete(data.id)
      clearTimeout(pending.timer)

      if (data.ok) {
        if (data.result) {
          pending.resolve({
            status: 'silhouette',
            result: data.result,
          })
        } else {
          pending.resolve({
            status: 'no_subject',
            durationMs: data.durationMs,
          })
        }
      } else {
        pending.resolve({
          status: 'transient_error',
          error: data.error || 'cutout_worker_error',
          durationMs: data.durationMs,
        })
      }

      if (this.pendingRequests.size === 0) {
        this.scheduleIdleTerminate()
      }
    }

    instance.onerror = () => {
      this.terminateWorker('cutout_worker_error')
    }

    this.worker = instance
    return instance
  }

  private runInDedicatedWorker(
    blob: Blob,
    options?: CutoutExtractionOptions
  ): Promise<CutoutExtractionOutcome> {
    this.clearIdleTimer()
    let worker: CutoutWorkerLike
    try {
      worker = this.ensureWorker()
    } catch (err) {
      return Promise.resolve({
        status: 'transient_error',
        error: err instanceof Error ? err.message : 'cutout_worker_init_failed',
      })
    }

    const id = this.nextRequestId++
    const resolvedPublicPath = resolveSegmentationPublicPath(this.publicPath)
    const renderMaxDimension = options?.renderMaxDimension ?? this.renderMaxDimension
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()

    return new Promise<CutoutExtractionOutcome>((resolve) => {
      const timer = setTimeout(() => {
        if (!this.pendingRequests.has(id)) return
        this.terminateWorker('cutout_timeout')
      }, this.timeoutMs)

      this.pendingRequests.set(id, { resolve, timer, startedAt })

      try {
        worker.postMessage({
          id,
          blob,
          maxDimension: this.maxDimension,
          renderMaxDimension,
          ...(options?.highResSourceBlob ? { highResSourceBlob: options.highResSourceBlob } : {}),
          ...(options?.alreadyDownscaled ? { alreadyDownscaled: true } : {}),
          publicPath: resolvedPublicPath,
        })
      } catch (err) {
        this.pendingRequests.delete(id)
        clearTimeout(timer)
        this.terminateWorker('cutout_post_message_failed')
        resolve({
          status: 'transient_error',
          error: err instanceof Error ? err.message : 'cutout_post_message_failed',
        })
      }
    })
  }

  private async runInlineExtraction(
    blob: Blob,
    options?: CutoutExtractionOptions
  ): Promise<CutoutExtractionOutcome> {
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const elapsedMs = () =>
      Math.max(
        0,
        Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt)
      )

    const renderMaxDimension = options?.renderMaxDimension ?? this.renderMaxDimension
    const highResSourceBlob =
      options?.highResSourceBlob ?? (options?.alreadyDownscaled ? undefined : blob)

    let inferenceBlob: Blob | null = null

    const tryUniformBgFallback = async (): Promise<CutoutExtractionOutcome | null> => {
      if (!inferenceBlob) return null
      try {
        const uniformEval = await this.uniformBgFallbackFn(inferenceBlob, {
          maxDimension: renderMaxDimension,
          ...(highResSourceBlob ? { highResSourceBlob } : {}),
        })
        if (uniformEval.valid && uniformEval.blob) {
          const durationMs = elapsedMs()
          return {
            status: 'silhouette',
            result: {
              blob: uniformEval.blob,
              width: uniformEval.width,
              height: uniformEval.height,
              coverage: uniformEval.coverage,
              qualityScore: uniformEval.qualityScore,
              touchesEdges: uniformEval.touchesEdges ?? { ...EMPTY_EDGE_TOUCH },
              durationMs,
            },
          }
        }
      } catch {
        // Ignorar errores del fallback de fondo uniforme
      }
      return null
    }

    try {
      const compact = options?.alreadyDownscaled
        ? { blob, width: this.maxDimension, height: this.maxDimension }
        : await this.downscaleFn(blob, this.maxDimension)
      inferenceBlob = compact.blob

      const removeBg = this.removeBackgroundFn ?? (await loadDefaultRemoveBackground())
      const resolvedPublicPath = resolveSegmentationPublicPath(this.publicPath)

      const config: Config = {
        model: 'isnet_quint8',
        device: 'cpu',
        rescale: true,
        proxyToWorker: this.proxyToWorker,
        debug: false,
        ...(resolvedPublicPath
          ? {
              publicPath: resolvedPublicPath,
              fetchArgs: { credentials: 'same-origin' as RequestCredentials },
            }
          : {}),
        output: {
          format: 'image/png',
          quality: 0.9,
        },
      }

      const rawCutout = await withTimeout(removeBg(compact.blob, config), this.timeoutMs)
      const evaluated =
        rawCutout && rawCutout.size > 0
          ? await this.validateFn(rawCutout, {
              maxDimension: renderMaxDimension,
              ...(highResSourceBlob ? { highResSourceBlob } : {}),
            })
          : null

      if (!evaluated || !evaluated.valid || !evaluated.blob) {
        const uniformOutcome = await tryUniformBgFallback()
        if (uniformOutcome) return uniformOutcome
        return {
          status: 'no_subject',
          durationMs: elapsedMs(),
        }
      }

      const durationMs = elapsedMs()
      return {
        status: 'silhouette',
        result: {
          blob: evaluated.blob,
          width: evaluated.width,
          height: evaluated.height,
          coverage: evaluated.coverage,
          qualityScore: evaluated.qualityScore,
          touchesEdges: evaluated.touchesEdges ?? { ...EMPTY_EDGE_TOUCH },
          durationMs,
        },
      }
    } catch (error) {
      const uniformOutcome = await tryUniformBgFallback()
      if (uniformOutcome) return uniformOutcome
      return {
        status: 'transient_error',
        error: error instanceof Error ? error.message : 'cutout_inline_error',
        durationMs: elapsedMs(),
      }
    }
  }

  async extractSubjectCutoutOutcome(
    blob: Blob,
    options?: CutoutExtractionOptions
  ): Promise<CutoutExtractionOutcome> {
    if (!this.canRunCheck()) {
      return { status: 'no_subject' }
    }

    if (this.shouldRunInWorker()) {
      return await this.runInDedicatedWorker(blob, options)
    }
    return await this.runInlineExtraction(blob, options)
  }

  async extractSubjectCutoutDetailed(
    blob: Blob,
    options?: CutoutExtractionOptions
  ): Promise<CutoutExtractionResult | null> {
    const outcome = await this.extractSubjectCutoutOutcome(blob, options)
    return outcome.status === 'silhouette' ? outcome.result : null
  }

  async extractSubjectCutout(
    blob: Blob,
    options?: CutoutExtractionOptions
  ): Promise<Blob | null> {
    const detailed = await this.extractSubjectCutoutDetailed(blob, options)
    return detailed?.blob ?? null
  }

  /**
   * Termina el Web Worker dedicado inmediatamente y libera memoria del runtime ONNX.
   */
  dispose(): void {
    this.terminateWorker()
  }
}
