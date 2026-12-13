import type { LocalCutoutEdgeTouch, LocalCutoutMode } from '../../../db'

export type CutoutMode = LocalCutoutMode
export type CutoutEdgeTouch = LocalCutoutEdgeTouch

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
export interface CutoutExtractionResult {
  blob: Blob
  width: number
  height: number
  coverage: number
  touchesEdges: CutoutEdgeTouch
  durationMs?: number
}

export interface SubjectCutoutProvider {
  readonly id: string
  extractSubjectCutout(blob: Blob): Promise<Blob | null>
  /**
   * Variante opcional que devuelve directamente el PNG recortado junto con sus
   * metadatos alfa ya evaluados (evita re-decodificar y barrer el PNG en el hilo principal).
   */
  extractSubjectCutoutDetailed?(blob: Blob): Promise<CutoutExtractionResult | null>
}

export interface SubjectCutoutResult {
  mediaKey: string
  blob: Blob
  fullBlob?: Blob
  mode: CutoutMode
  width: number
  height: number
  coverage?: number
  touchesEdges: CutoutEdgeTouch
  fromCache: boolean
  inferenceDurationMs?: number
  /** True cuando el recorte IA se difirió por presupuesto en dispositivo lento (no se persiste en Dexie). */
  deferred?: boolean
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
  touchesEdges: CutoutEdgeTouch
}
