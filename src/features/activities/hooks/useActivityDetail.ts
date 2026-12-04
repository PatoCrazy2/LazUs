import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../auth/hooks/useAuth'
import { useCouple } from '../../couple/hooks/useCouple'
import { activitiesApi } from '../api/activities.api'

export const ACTIVITY_DETAIL_QUERY_KEY = ['activities', 'detail'] as const

export function useActivityDetail(activityId: string | null) {
  const { isAuthenticated } = useAuth()
  const { couple } = useCouple()
  const hasActiveCouple = couple?.status === 'active'

  const detailQuery = useQuery({
    queryKey: [...ACTIVITY_DETAIL_QUERY_KEY, activityId],
    enabled: isAuthenticated && hasActiveCouple && Boolean(activityId),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: () => activitiesApi.getActivityResults(activityId!),
  })

  return {
    activity: detailQuery.data ?? null,
    isLoading: detailQuery.isLoading,
    isFetching: detailQuery.isFetching,
    error: detailQuery.error,
    refetch: detailQuery.refetch,
  }
}
