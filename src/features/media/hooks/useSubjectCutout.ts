import { useEffect, useState } from 'react'
import {
  fetchPrivatePhotoBlob,
  getOrCreateSubjectCutout,
  type CutoutMode,
} from '../cutout'

export interface UseSubjectCutoutState {
  cutoutUrl: string | null
  mode: CutoutMode | null
  width: number | null
  height: number | null
  isLoading: boolean
  error: Error | null
}

/**
 * Hook React para resolver el recorte PNG transparente de una foto privada (`mediaKey`).
 *
 * - Lee primero de Dexie (carga instantánea y soporte offline sin pedir URL firmada).
 * - En miss de caché, encola el procesamiento secuencial (1 foto a la vez) y libera
 *   el ObjectURL al desmontar para evitar fugas de memoria en iOS Safari.
 */
export function useSubjectCutout(
  mediaKey: string | null | undefined,
  options?: { enabled?: boolean; knownSignedUrl?: string | null }
): UseSubjectCutoutState {
  const enabled = (options?.enabled ?? true) && Boolean(mediaKey)
  const knownSignedUrl = options?.knownSignedUrl

  const [state, setState] = useState<UseSubjectCutoutState>({
    cutoutUrl: null,
    mode: null,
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
    let createdObjectUrl: string | null = null

    void getOrCreateSubjectCutout({
      mediaKey,
      loadSourceBlob: () => fetchPrivatePhotoBlob(mediaKey, knownSignedUrl),
    })
      .then((result) => {
        if (cancelled) return
        createdObjectUrl = URL.createObjectURL(result.blob)
        setState({
          cutoutUrl: createdObjectUrl,
          mode: result.mode,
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
          mode: null,
          width: null,
          height: null,
          isLoading: false,
          error: err instanceof Error ? err : new Error('No se pudo procesar el recorte'),
        })
      })

    return () => {
      cancelled = true
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl)
      }
    }
  }, [enabled, mediaKey, knownSignedUrl])

  if (!enabled || !mediaKey) {
    return {
      cutoutUrl: null,
      mode: null,
      width: null,
      height: null,
      isLoading: false,
      error: null,
    }
  }

  return state
}
