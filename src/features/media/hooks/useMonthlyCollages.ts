import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { MonthlyCollageItem } from '../../../../shared'
import { extractFirstName } from '../../../lib/displayName'
import { useAuth } from '../../auth/hooks/useAuth'
import { useCouple } from '../../couple/hooks/useCouple'
import { mediaApi } from '../api/media.api'
import { MONTHLY_COLLAGES_QUERY_KEY } from '../query-keys'
import {
  renderMonthlyCollageCanvas,
  type CollageTheme,
} from '../utils/collage-renderer'

export { MONTHLY_COLLAGES_QUERY_KEY }

export interface UseMonthlyCollagesOptions {
  enabled?: boolean
}

export function useMonthlyCollages(options?: UseMonthlyCollagesOptions) {
  const queryClient = useQueryClient()
  const { isAuthenticated, user } = useAuth()
  const { couple, partner } = useCouple()
  const hasActiveCouple = couple?.status === 'active'
  const isEnabled = options?.enabled ?? true

  const collagesQuery = useQuery({
    queryKey: MONTHLY_COLLAGES_QUERY_KEY,
    enabled: isEnabled && isAuthenticated && hasActiveCouple,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => await mediaApi.listMonthlyCollages(),
  })

  const renderMutation = useMutation({
    mutationFn: async (params: { collage: MonthlyCollageItem; theme?: CollageTheme }) => {
      // 1. Renderizar mosaico Yope 1080×1920 en Canvas 2D del navegador ($0 CPU en Workers)
      const blob = await renderMonthlyCollageCanvas(params.collage, {
        myName: user?.displayName ? extractFirstName(user.displayName, '') || undefined : undefined,
        partnerName: partner?.display_name
          ? extractFirstName(partner.display_name, '') || undefined
          : undefined,
        theme: params.theme ?? 'light',
      })

      // 2. Subida directa a R2 privado
      const { mediaKey } = await mediaApi.uploadMediaDirect({
        kind: 'collage',
        blob,
        contentType: 'image/png',
        collageId: params.collage.id,
      })

      // 3. Sellar en PostgreSQL (monthly_collages) respetando ventana de desbloqueo
      const saved = await mediaApi.saveRenderedMonthlyCollage(params.collage.id, mediaKey)
      await queryClient.invalidateQueries({ queryKey: MONTHLY_COLLAGES_QUERY_KEY })

      return {
        blob,
        collage: saved.collage,
      }
    },
  })

  return {
    collages: collagesQuery.data?.items ?? [],
    currentMonthLock: collagesQuery.data?.current_month_lock ?? null,
    isLoading: collagesQuery.isLoading,
    error: collagesQuery.error,
    renderMonthlyCollage: renderMutation.mutateAsync,
    isRendering: renderMutation.isPending,
    renderError: renderMutation.error,
  }
}
