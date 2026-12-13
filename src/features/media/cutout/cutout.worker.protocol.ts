import type { CutoutExtractionResult } from './subject-cutout.types'

export interface CutoutWorkerRequest {
  id: number
  blob: Blob
  maxDimension: number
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
