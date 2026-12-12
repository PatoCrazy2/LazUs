import type { Config } from '@imgly/background-removal'
import {
  downscaleImageBlob,
  MAX_CUTOUT_DIMENSION,
  validateAndTrimCutoutPng,
} from './cutout-canvas'
import type { SubjectCutoutProvider } from './subject-cutout.types'

const DEFAULT_SEGMENTATION_TIMEOUT_MS = 25_000

export type RemoveBackgroundFn = (image: Blob, config?: Config) => Promise<Blob>

export interface WebSubjectCutoutProviderOptions {
  maxDimension?: number
  timeoutMs?: number
  proxyToWorker?: boolean
  removeBackgroundFn?: RemoveBackgroundFn
  downscaleFn?: typeof downscaleImageBlob
  validateFn?: typeof validateAndTrimCutoutPng
  canRunCheck?: () => boolean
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
  private readonly timeoutMs: number
  private readonly proxyToWorker: boolean
  private readonly removeBackgroundFn?: RemoveBackgroundFn
  private readonly downscaleFn: typeof downscaleImageBlob
  private readonly validateFn: typeof validateAndTrimCutoutPng
  private readonly canRunCheck: () => boolean

  constructor(options: WebSubjectCutoutProviderOptions = {}) {
    this.maxDimension = options.maxDimension ?? MAX_CUTOUT_DIMENSION
    this.timeoutMs = options.timeoutMs ?? DEFAULT_SEGMENTATION_TIMEOUT_MS
    this.proxyToWorker = options.proxyToWorker ?? true
    this.removeBackgroundFn = options.removeBackgroundFn
    this.downscaleFn = options.downscaleFn ?? downscaleImageBlob
    this.validateFn = options.validateFn ?? validateAndTrimCutoutPng
    this.canRunCheck = options.canRunCheck ?? defaultCanRunWebSegmentation
  }

  async extractSubjectCutout(blob: Blob): Promise<Blob | null> {
    if (!this.canRunCheck()) {
      return null
    }

    try {
      const compact = await this.downscaleFn(blob, this.maxDimension)
      const removeBg = this.removeBackgroundFn ?? (await loadDefaultRemoveBackground())

      const config: Config = {
        model: 'isnet_quint8',
        device: 'cpu',
        rescale: true,
        proxyToWorker: this.proxyToWorker,
        debug: false,
        output: {
          format: 'image/png',
          quality: 0.9,
        },
      }

      const rawCutout = await withTimeout(removeBg(compact.blob, config), this.timeoutMs)
      if (!rawCutout || rawCutout.size === 0) {
        return null
      }

      const evaluated = await this.validateFn(rawCutout, {
        maxDimension: this.maxDimension,
      })

      if (!evaluated.valid || !evaluated.blob) {
        return null
      }

      return evaluated.blob
    } catch {
      // Degradar silenciosamente al fallback orgánico ante fallos WASM/red/OOM
      return null
    }
  }
}
