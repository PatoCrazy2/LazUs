import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useState } from 'react'
import { db } from './index'

export interface OutboxStatusSummary {
  pendingCount: number
  failedCount: number
  totalCount: number
  isOnline: boolean
  isRetrying: boolean
  retryPending: () => Promise<void>
}

/**
 * Observa en tiempo real la cola Outbox de Dexie (`pending` y `failed_permanent`)
 * y el estado de red del navegador sin acoplar features entre sí.
 */
export function useOutboxStatus(): OutboxStatusSummary {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  )
  const [isRetrying, setIsRetrying] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  const counts = useLiveQuery(
    async () => {
      const items = await db.outbox.toArray()
      let pendingCount = 0
      let failedCount = 0
      for (const item of items) {
        if (item.status === 'failed_permanent') {
          failedCount += 1
        } else {
          pendingCount += 1
        }
      }
      return { pendingCount, failedCount }
    },
    [],
    { pendingCount: 0, failedCount: 0 }
  )

  const retryPending = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    setIsRetrying(true)
    try {
      const now = Date.now()
      await db.outbox
        .where('status')
        .equals('pending')
        .modify({ next_retry_at: now })

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('online'))
      }
    } finally {
      setIsRetrying(false)
    }
  }, [])

  return {
    pendingCount: counts.pendingCount,
    failedCount: counts.failedCount,
    totalCount: counts.pendingCount + counts.failedCount,
    isOnline,
    isRetrying,
    retryPending,
  }
}
