import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ACTIVITY_CALENDAR_QUERY_KEY } from '../activities/hooks/useActivityCalendar'
import { ACTIVITY_HISTORY_QUERY_KEY } from '../activities/hooks/useActivityHistory'
import { TODAY_ACTIVITY_QUERY_KEY } from '../activities/hooks/useTodayActivity'
import { AUTH_QUERY_KEY, useAuth } from '../auth/hooks/useAuth'
import {
  COUPLE_CURRENT_QUERY_KEY,
  hasPairingCelebrationBeenShown,
  markPairingCelebrationShown,
  useCouple,
} from '../couple/hooks/useCouple'
import { MONTHLY_COLLAGES_QUERY_KEY, WEEKLY_COLLAGES_QUERY_KEY } from '../media/query-keys'
import { CoupleRealtimeClient, type RealtimeConnectionStatus } from './realtime.client'
import {
  type AffectionPulse,
  CoupleRealtimeContext,
  handleRealtimeDomainEvent,
  handleServiceWorkerPushSignal,
  PAIRING_VIBRATION_PATTERN,
  type PairingCelebration,
  shouldRecoverPairingCelebration,
} from './realtime.context'

const UNPAIRED_RECONCILE_THROTTLE_MS = 2_000
const ACTIVE_COUPLE_RECONCILE_THROTTLE_MS = 2_000

interface RealtimeProviderProps {
  children: ReactNode
}

export function RealtimeProvider({ children }: RealtimeProviderProps) {
  const queryClient = useQueryClient()
  const { isAuthenticated, user } = useAuth()
  const { couple, partner, currentCoupleQuery } = useCouple()
  const coupleId = couple?.status === 'active' ? couple.id : null

  // Clave determinista de sala: evita condiciones de carrera al pasar de user:<id> -> couple:<id>
  const roomKey = isAuthenticated
    ? coupleId
      ? `couple:${coupleId}`
      : user?.id
        ? `user:${user.id}`
        : null
    : null

  const [rawStatus, setRawStatus] = useState<RealtimeConnectionStatus>('disconnected')
  const [rawPartnerOnline, setRawPartnerOnline] = useState(false)
  const [affectionPulse, setAffectionPulse] = useState<AffectionPulse | null>(null)
  const [pairingCelebration, setPairingCelebration] = useState<PairingCelebration | null>(null)

  const hadResolvedUnpairedUserIdRef = useRef<string | null>(null)
  const lastUnpairedReconcileAtRef = useRef(0)
  const lastActiveCoupleReconcileAtRef = useRef(0)

  const dismissPairingCelebration = useCallback(() => {
    setPairingCelebration(null)
  }, [])

  const currentUserId = user?.id ?? null

  const triggerUniquePairingCelebration = useCallback(
    (pairedCoupleId: string, partnerDisplayName: string) => {
      if (!currentUserId || hasPairingCelebrationBeenShown(pairedCoupleId)) {
        return
      }
      markPairingCelebrationShown(pairedCoupleId)
      setPairingCelebration({
        id: Date.now(),
        coupleId: pairedCoupleId,
        partnerDisplayName,
        recipientUserId: currentUserId,
      })
    },
    [currentUserId]
  )

  const reconcileUnpairedCouple = useCallback(() => {
    if (!isAuthenticated || !currentUserId || coupleId !== null) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    const now = Date.now()
    if (now - lastUnpairedReconcileAtRef.current < UNPAIRED_RECONCILE_THROTTLE_MS) return
    lastUnpairedReconcileAtRef.current = now
    void queryClient.invalidateQueries({ queryKey: COUPLE_CURRENT_QUERY_KEY })
  }, [isAuthenticated, currentUserId, coupleId, queryClient])

  const reconcileActiveCoupleData = useCallback(() => {
    if (!isAuthenticated || !currentUserId || coupleId === null) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    const now = Date.now()
    if (now - lastActiveCoupleReconcileAtRef.current < ACTIVE_COUPLE_RECONCILE_THROTTLE_MS) return
    lastActiveCoupleReconcileAtRef.current = now
    void queryClient.invalidateQueries({ queryKey: TODAY_ACTIVITY_QUERY_KEY })
  }, [isAuthenticated, currentUserId, coupleId, queryClient])

  // Registrar estado autoritativo sin pareja para detectar transición unpaired -> paired
  // (p. ej. el invitador que salió a WhatsApp a mandar el código y perdió el evento WS efímero).
  useEffect(() => {
    if (!isAuthenticated || !currentUserId) {
      hadResolvedUnpairedUserIdRef.current = null
      return
    }

    if (
      hadResolvedUnpairedUserIdRef.current !== null &&
      hadResolvedUnpairedUserIdRef.current !== currentUserId
    ) {
      hadResolvedUnpairedUserIdRef.current = null
    }

    if (currentCoupleQuery.isSuccess && coupleId === null) {
      hadResolvedUnpairedUserIdRef.current = currentUserId
      return
    }

    if (coupleId !== null && hadResolvedUnpairedUserIdRef.current === currentUserId) {
      const recoveredCoupleId = coupleId
      const recoveredPartnerName = partner?.display_name || 'Tu pareja'
      hadResolvedUnpairedUserIdRef.current = null

      void queryClient.invalidateQueries({ queryKey: TODAY_ACTIVITY_QUERY_KEY })

      if (
        shouldRecoverPairingCelebration({
          hadResolvedUnpairedForUser: true,
          coupleId: recoveredCoupleId,
          hasAlreadyCelebrated: hasPairingCelebrationBeenShown(recoveredCoupleId),
        })
      ) {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(PAIRING_VIBRATION_PATTERN)
        }
        queueMicrotask(() => {
          triggerUniquePairingCelebration(recoveredCoupleId, recoveredPartnerName)
        })
      }
    }
  }, [
    isAuthenticated,
    currentUserId,
    currentCoupleQuery.isSuccess,
    coupleId,
    partner?.display_name,
    queryClient,
    triggerUniquePairingCelebration,
  ])

  // Reconciliar pareja al volver de segundo plano / recuperar red mientras aún no existe pareja activa
  useEffect(() => {
    if (!isAuthenticated || !currentUserId || coupleId !== null) return
    if (typeof window === 'undefined' || typeof document === 'undefined') return

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        reconcileUnpairedCouple()
      }
    }
    const handleOnline = () => {
      reconcileUnpairedCouple()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('online', handleOnline)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('online', handleOnline)
    }
  }, [isAuthenticated, currentUserId, coupleId, reconcileUnpairedCouple])

  // Reconciliar reto diario al volver de segundo plano / recuperar red / foco en móvil (Android Chrome PWA)
  useEffect(() => {
    if (!isAuthenticated || !currentUserId || coupleId === null) return
    if (typeof window === 'undefined' || typeof document === 'undefined') return

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        reconcileActiveCoupleData()
      }
    }
    const handleResume = () => {
      reconcileActiveCoupleData()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleResume)
    window.addEventListener('pageshow', handleResume)
    window.addEventListener('online', handleResume)

    const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined
    const handleSwMessage = (event: MessageEvent) => {
      handleServiceWorkerPushSignal(event.data, {
        invalidateTodayActivity: () => {
          void queryClient.invalidateQueries({ queryKey: TODAY_ACTIVITY_QUERY_KEY })
        },
        invalidateActivityHistory: () => {
          void queryClient.invalidateQueries({ queryKey: ACTIVITY_HISTORY_QUERY_KEY })
          void queryClient.invalidateQueries({ queryKey: ACTIVITY_CALENDAR_QUERY_KEY })
          void queryClient.invalidateQueries({ queryKey: WEEKLY_COLLAGES_QUERY_KEY })
          void queryClient.invalidateQueries({ queryKey: MONTHLY_COLLAGES_QUERY_KEY })
        },
        invalidateMonthlyCollages: () => {
          void queryClient.invalidateQueries({ queryKey: MONTHLY_COLLAGES_QUERY_KEY })
        },
        invalidateCoupleState: () => {
          void queryClient.invalidateQueries({ queryKey: COUPLE_CURRENT_QUERY_KEY })
          void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY })
        },
      })
    }
    sw?.addEventListener('message', handleSwMessage)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleResume)
      window.removeEventListener('pageshow', handleResume)
      window.removeEventListener('online', handleResume)
      sw?.removeEventListener('message', handleSwMessage)
    }
  }, [isAuthenticated, currentUserId, coupleId, queryClient, reconcileActiveCoupleData])

  useEffect(() => {
    if (!roomKey) {
      return
    }

    let hasConnectedOnce = false

    const client = new CoupleRealtimeClient({
      onStatusChange: (status) => {
        setRawStatus(status)
        if (status === 'disconnected') {
          setRawPartnerOnline(false)
        } else if (status === 'connected') {
          if (hasConnectedOnce) {
            if (coupleId === null) {
              reconcileUnpairedCouple()
            } else {
              reconcileActiveCoupleData()
            }
          }
          hasConnectedOnce = true
        }
      },
      onEvent: (event) => {
        handleRealtimeDomainEvent(event, {
          setPartnerOnline: setRawPartnerOnline,
          invalidateTodayActivity: () => {
            void queryClient.invalidateQueries({ queryKey: TODAY_ACTIVITY_QUERY_KEY })
          },
          invalidateActivityHistory: () => {
            void queryClient.invalidateQueries({ queryKey: ACTIVITY_HISTORY_QUERY_KEY })
            void queryClient.invalidateQueries({ queryKey: ACTIVITY_CALENDAR_QUERY_KEY })
            void queryClient.invalidateQueries({ queryKey: WEEKLY_COLLAGES_QUERY_KEY })
            void queryClient.invalidateQueries({ queryKey: MONTHLY_COLLAGES_QUERY_KEY })
          },
          invalidateMonthlyCollages: () => {
            void queryClient.invalidateQueries({ queryKey: MONTHLY_COLLAGES_QUERY_KEY })
          },
          invalidateCoupleState: () => {
            void queryClient.invalidateQueries({ queryKey: COUPLE_CURRENT_QUERY_KEY })
            void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY })
          },
          triggerAffection: (eventType) => {
            setAffectionPulse({ id: Date.now(), eventType })
          },
          triggerPairingCelebration: (pairedCoupleId, partnerDisplayName) => {
            triggerUniquePairingCelebration(pairedCoupleId, partnerDisplayName)
          },
        })
      },
    })

    client.start()
    return () => {
      client.stop()
    }
  }, [
    roomKey,
    coupleId,
    queryClient,
    reconcileUnpairedCouple,
    reconcileActiveCoupleData,
    triggerUniquePairingCelebration,
  ])

  const activePairingCelebration =
    isAuthenticated &&
    currentUserId !== null &&
    pairingCelebration !== null &&
    pairingCelebration.recipientUserId === currentUserId
      ? pairingCelebration
      : null

  const value = useMemo(
    () => ({
      connectionStatus: roomKey ? rawStatus : ('disconnected' as const),
      isPartnerOnline: coupleId !== null ? rawPartnerOnline : false,
      affectionPulse: coupleId !== null ? affectionPulse : null,
      pairingCelebration: activePairingCelebration,
      dismissPairingCelebration,
    }),
    [
      roomKey,
      rawStatus,
      coupleId,
      rawPartnerOnline,
      affectionPulse,
      activePairingCelebration,
      dismissPairingCelebration,
    ]
  )

  return <CoupleRealtimeContext.Provider value={value}>{children}</CoupleRealtimeContext.Provider>
}
