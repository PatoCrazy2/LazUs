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
  qualityScore?: number
  touchesEdges: CutoutEdgeTouch
  durationMs?: number
}

export type CutoutExtractionOutcome =
  | {
      status: 'silhouette'
      result: CutoutExtractionResult
    }
  | {
      status: 'no_subject'
      durationMs?: number
    }
  | {
      status: 'transient_error'
      error: string
      durationMs?: number
    }

export interface CutoutExtractionOptions {
  /** Imagen HD (hasta 1080px) opcional para componer la máscara alfa generada a 600px. */
  highResSourceBlob?: Blob
  /** Dimensión máxima de exportación del recorte PNG final (por defecto 1080px). */
  renderMaxDimension?: number
  /** Indica que `blob` ya está acotado a la resolución de inferencia ONNX (evita doble downscale). */
  alreadyDownscaled?: boolean
}

export interface SubjectCutoutProvider {
  readonly id: string
  extractSubjectCutout(blob: Blob, options?: CutoutExtractionOptions): Promise<Blob | null>
  /**
   * Variante opcional que devuelve directamente el PNG recortado junto con sus
   * metadatos alfa ya evaluados (evita re-decodificar y barrer el PNG en el hilo principal).
   */
  extractSubjectCutoutDetailed?(
    blob: Blob,
    options?: CutoutExtractionOptions
  ): Promise<CutoutExtractionResult | null>
  /**
   * Variante que distingue explícitamente entre `silhouette`, `no_subject` (evaluado por reglas)
   * y `transient_error` (timeout/WASM/red/Worker), evitando persistir fallos transitorios en Dexie.
   */
  extractSubjectCutoutOutcome?(
    blob: Blob,
    options?: CutoutExtractionOptions
  ): Promise<CutoutExtractionOutcome>
}

export interface SubjectCutoutResult {
  mediaKey: string
  blob: Blob
  fullBlob?: Blob
  mode: CutoutMode
  width: number
  height: number
  coverage?: number
  qualityScore?: number
  touchesEdges: CutoutEdgeTouch
  fromCache: boolean
  inferenceDurationMs?: number
  /**
   * True cuando el recorte IA se difirió por presupuesto en dispositivo lento o por
   * un fallo transitorio del Worker (`transient_error`): no se persiste en Dexie y se
   * puede reintentar al tocar la foto.
   */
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
  qualityScore?: number
  blob: Blob | null
  width: number
  height: number
  touchesEdges: CutoutEdgeTouch
}

export interface CutoutMaskProcessingOptions {
  minCoverage?: number
  maxCoverage?: number
  minComponentAreaRatio?: number
  edgeTouchRatio?: number
  maxFourEdgeAvgContactRatio?: number
  maxUncertainRatio?: number
  maxPerimeterComplexity?: number
  /**
   * Omite la pasada 5×5 de descontaminación RGB en la máscara de baja resolución cuando
   * la composición HD posterior la ejecutará una sola vez sobre el recorte final.
   */
  skipEdgeDecontamination?: boolean
}

export interface CutoutMaskProcessingResult {
  valid: boolean
  coverage: number
  uncertainRatio: number
  perimeterComplexity: number
  qualityScore: number
  avgEdgeContactRatio: number
  occupiedCornersCount: number
  opaqueCount: number
  minX: number
  minY: number
  maxX: number
  maxY: number
  cropMinX: number
  cropMinY: number
  cropMaxX: number
  cropMaxY: number
  touchesEdges: CutoutEdgeTouch
  removedIslandsCount: number
}

export interface UniformBackgroundCutoutOptions extends CutoutMaskProcessingOptions {
  colorTolerance?: number
  cornerMaxStdDev?: number
  cornerPairMaxDist?: number
  featherRadius?: number
}

export interface UniformBackgroundCutoutResult extends CutoutMaskProcessingResult {
  matchedUniformBg: boolean
  matchedCornersCount: number
  bgColor?: [number, number, number]
}
