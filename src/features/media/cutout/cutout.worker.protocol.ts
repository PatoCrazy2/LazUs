import type { CutoutExtractionResult } from './subject-cutout.types'

export interface CutoutWorkerRequest {
  id: number
  blob: Blob
  /** Dimensión máxima de entrada a ONNX (por defecto 600px). */
  maxDimension: number
  /** Dimensión máxima del recorte HD compuesto (por defecto 1080px). */
  renderMaxDimension?: number
  /** Imagen fuente HD (hasta 1080px) opcional cuando `blob` ya viene a resolución de inferencia. */
  highResSourceBlob?: Blob
  /** Evita un segundo `downscaleImageBlob` dentro del worker cuando `blob` ya cabe en `maxDimension`. */
  alreadyDownscaled?: boolean
  publicPath?: string
}

export interface CutoutWorkerSuccessResponse {
  id: number
  ok: true
  result: CutoutExtractionResult | null
  durationMs: number
}

export interface CutoutWorkerErrorResponse {
  id: number
  ok: false
  error: string
  durationMs: number
}

export type CutoutWorkerResponse = CutoutWorkerSuccessResponse | CutoutWorkerErrorResponse

export interface CutoutWorkerLike {
  onmessage: ((event: MessageEvent<CutoutWorkerResponse>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: CutoutWorkerRequest): void
  terminate(): void
}
