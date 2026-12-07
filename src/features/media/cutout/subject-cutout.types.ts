import type { LocalCutoutMode } from '../../../db'

export type CutoutMode = LocalCutoutMode

/**
 * Contrato desacoplado de extracción de silueta del sujeto principal.
 *
 * Diseñado para migración directa a app nativa:
 * - En PWA: `WebSubjectCutoutProvider` (@imgly/background-removal cuantizado)
 * - En app nativa futura (Capacitor): proveedor respaldado por Apple Vision
 *   (VNGenerateForegroundInstanceMaskRequest) / Google ML Kit Subject Segmentation.
 *
 * Debe devolver un `Blob` PNG con fondo transparente si detecta un sujeto válido,
 * o `null` si la imagen no tiene sujeto claro (ej. paisaje) o el motor falla.
 */
export interface SubjectCutoutProvider {
  readonly id: string
  extractSubjectCutout(blob: Blob): Promise<Blob | null>
}

export interface SubjectCutoutResult {
  mediaKey: string
  blob: Blob
  mode: CutoutMode
  width: number
  height: number
  fromCache: boolean
}

export interface CompactImageBlob {
  blob: Blob
  width: number
  height: number
}

export interface CutoutMaskEvaluation {
  valid: boolean
  coverage: number
  blob: Blob | null
  width: number
  height: number
}
