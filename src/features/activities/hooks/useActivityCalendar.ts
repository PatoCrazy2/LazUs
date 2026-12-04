import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/hooks/useAuth'
import { useCouple } from '../../couple/hooks/useCouple'
import { activitiesApi } from '../api/activities.api'

export const ACTIVITY_CALENDAR_QUERY_KEY = ['activities', 'calendar'] as const

const MONTH_FORMAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const MONTH_DEBOUNCE_MS = 150

function getCurrentLocalMonth(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

export function useActivityCalendar(month: string) {
  const { isAuthenticated } = useAuth()
  const { couple } = useCouple()
  const hasActiveCouple = couple?.status === 'active'
  const [debouncedMonth, setDebouncedMonth] = useState(month)

  useEffect(() => {
    if (month === debouncedMonth) return
    const timer = setTimeout(() => {
      setDebouncedMonth(month)
    }, MONTH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [month, debouncedMonth])

  const isPastMonth = debouncedMonth < getCurrentLocalMonth()

  const calendarQuery = useQuery({
    queryKey: [...ACTIVITY_CALENDAR_QUERY_KEY, debouncedMonth],
    enabled: isAuthenticated && hasActiveCouple && MONTH_FORMAT_RE.test(debouncedMonth),
    retry: false,
    staleTime: isPastMonth ? Number.POSITIVE_INFINITY : 5 * 60 * 1000,
    placeholderData: keepPreviousData,
    queryFn: () => activitiesApi.getCalendarMonth(debouncedMonth),
  })

  return {
    month: calendarQuery.data?.month ?? debouncedMonth,
    days: calendarQuery.data?.days ?? [],
    firstRevealedDate: calendarQuery.data?.first_revealed_date ?? null,
    latestRevealedDate: calendarQuery.data?.latest_revealed_date ?? null,
    isLoading: calendarQuery.isLoading,
    isFetching: calendarQuery.isFetching,
    error: calendarQuery.error,
    refetch: calendarQuery.refetch,
  }
}
