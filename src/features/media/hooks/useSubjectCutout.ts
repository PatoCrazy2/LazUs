import { useEffect, useState } from 'react'
import {
  fetchPrivatePhotoBlob,
  getOrCreateSubjectCutout,
  type CutoutEdgeTouch,
  type CutoutMode,
} from '../cutout'

export interface UseSubjectCutoutState {
  cutoutUrl: string | null
  fullUrl: string | null
  mode: CutoutMode | null
  hasSilhouette: boolean
  touchesEdges: CutoutEdgeTouch | null
  width: number | null
  height: number | null
  isLoading: boolean
  error: Error | null
}

/**
 * Hook React para resolver el recorte PNG transparente y la versión completa compacta
 * de una foto privada (`mediaKey`).
 *
 * - Lee primero de Dexie (carga instantánea y soporte offline sin pedir URL firmada).
 * - En miss de caché, encola el procesamiento secuencial (1 foto a la vez) y libera
 *   todos los ObjectURLs al desmontar para evitar fugas de memoria en iOS Safari.
 */
export function useSubjectCutout(
  mediaKey: string | null | undefined,
  options?: { enabled?: boolean; knownSignedUrl?: string | null }
): UseSubjectCutoutState {
  const enabled = (options?.enabled ?? true) && Boolean(mediaKey)
  const knownSignedUrl = options?.knownSignedUrl

  const [state, setState] = useState<UseSubjectCutoutState>({
    cutoutUrl: null,
    fullUrl: null,
    mode: null,
    hasSilhouette: false,
    touchesEdges: null,
    width: null,
    height: null,
    isLoading: enabled,
    error: null,
  })

  useEffect(() => {
    if (!enabled || !mediaKey) {
      return
    }

    let cancelled = false
    let createdCutoutUrl: string | null = null
    let createdFullUrl: string | null = null

    void getOrCreateSubjectCutout({
      mediaKey,
      loadSourceBlob: () => fetchPrivatePhotoBlob(mediaKey, knownSignedUrl),
    })
      .then((result) => {
        if (cancelled) return
        createdCutoutUrl = URL.createObjectURL(result.blob)
        createdFullUrl =
          result.fullBlob && result.fullBlob !== result.blob
            ? URL.createObjectURL(result.fullBlob)
            : createdCutoutUrl

        setState({
          cutoutUrl: createdCutoutUrl,
          fullUrl: createdFullUrl,
          mode: result.mode,
          hasSilhouette: result.mode === 'silhouette',
          touchesEdges: result.touchesEdges,
          width: result.width,
          height: result.height,
          isLoading: false,
          error: null,
        })
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setState({
          cutoutUrl: null,
          fullUrl: null,
          mode: null,
          hasSilhouette: false,
          touchesEdges: null,
          width: null,
          height: null,
          isLoading: false,
          error: err instanceof Error ? err : new Error('No se pudo procesar el recorte'),
        })
      })

    return () => {
      cancelled = true
      if (createdCutoutUrl) {
        URL.revokeObjectURL(createdCutoutUrl)
      }
      if (createdFullUrl && createdFullUrl !== createdCutoutUrl) {
        URL.revokeObjectURL(createdFullUrl)
      }
    }
  }, [enabled, mediaKey, knownSignedUrl])

  if (!enabled || !mediaKey) {
    return {
      cutoutUrl: null,
      fullUrl: null,
      mode: null,
      hasSilhouette: false,
      touchesEdges: null,
      width: null,
      height: null,
      isLoading: false,
      error: null,
    }
  }

  return state
}
