import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { CreateMuralPhotoResponse } from '../../../../shared'
import { mediaApi } from '../api/media.api'
import { prewarmSubjectCutout } from '../cutout'
import { compressImageToWebP } from '../utils/image-compressor'
import { MONTHLY_COLLAGES_QUERY_KEY } from '../query-keys'

export interface UploadMuralPhotoParams {
  file: Blob
  caption?: string | null
  clientMutationId?: string
}

/**
 * Sube una foto espontánea ("Capturar momento") directamente a R2 privado
 * (compresión cliente WebP/JPEG + presigned URL sin proxy en Workers)
 * y la registra con idempotencia en `mural_photos`, invalidando el Mural Mensual.
 */
export function useUploadMuralPhoto() {
  const queryClient = useQueryClient()

  const mutation = useMutation<CreateMuralPhotoResponse, Error, UploadMuralPhotoParams>({
    mutationFn: async ({ file, caption, clientMutationId }) => {
      // 1. Compresión cliente a Full HD WebP (fallback JPEG) para proteger ancho de banda y memoria
      const compressed = await compressImageToWebP(file, {
        maxDimension: 1920,
        quality: 0.85,
      })

      // 2. Subida directa del navegador a Cloudflare R2 privado (cero proxy)
      const { mediaKey } = await mediaApi.uploadMediaDirect({
        kind: 'photo',
        blob: compressed.blob,
        contentType: compressed.contentType,
      })

      // 3. Registro idempotente en PostgreSQL + emisión Realtime/Push en backend
      const mutationId = clientMutationId ?? crypto.randomUUID()
      const created = await mediaApi.createMuralPhoto({
        media_key: mediaKey,
        caption: caption ?? null,
        client_mutation_id: mutationId,
      })

      await queryClient.invalidateQueries({ queryKey: MONTHLY_COLLAGES_QUERY_KEY })

      // Pre-recorte silencioso en segundo plano (Worker) con el Blob ya en memoria
      void prewarmSubjectCutout(mediaKey, compressed.blob)

      return created
    },
  })

  return {
    uploadMuralPhoto: mutation.mutateAsync,
    isUploading: mutation.isPending,
    error: mutation.error,
    reset: mutation.reset,
  }
}
