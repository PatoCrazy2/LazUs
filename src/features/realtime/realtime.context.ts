import { createContext } from 'react'
import { LazusPushSignalMessageSchema, type SafeRealtimeEvent } from '../../../shared'
import type { RealtimeConnectionStatus } from './realtime.client'

export interface AffectionPulse {
  id: number
  eventType: string
}

export interface PairingCelebration {
  id: number
  coupleId: string
  partnerDisplayName: string
  recipientUserId?: string
}

export interface CoupleRealtimeContextValue {
  connectionStatus: RealtimeConnectionStatus
  isPartnerOnline: boolean
  affectionPulse: AffectionPulse | null
  pairingCelebration: PairingCelebration | null
  dismissPairingCelebration: () => void
}

export const DEFAULT_REALTIME_CONTEXT: CoupleRealtimeContextValue = {
  connectionStatus: 'disconnected',
  isPartnerOnline: false,
  affectionPulse: null,
  pairingCelebration: null,
  dismissPairingCelebration: () => {},
}

export const CoupleRealtimeContext = createContext<CoupleRealtimeContextValue>(
  DEFAULT_REALTIME_CONTEXT
)

export interface RealtimeDomainHandlers {
  setPartnerOnline: (online: boolean) => void
  invalidateTodayActivity: () => void
  invalidateActivityHistory: () => void
  invalidateMonthlyCollages?: () => void
  invalidateCoupleState?: () => void
  triggerAffection: (eventType: string) => void
  triggerPairingCelebration?: (coupleId: string, partnerDisplayName: string) => void
  vibrate?: (pattern: number[]) => void
}

export const AFFECTION_VIBRATION_PATTERN = [40, 60, 40]
export const PAIRING_VIBRATION_PATTERN = [60, 50, 100]

function triggerHaptics(pattern: number[], customVibrate?: (pattern: number[]) => void): void {
  if (customVibrate) {
    customVibrate(pattern)
    return
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(pattern)
  }
}

export function shouldRecoverPairingCelebration(params: {
  hadResolvedUnpairedForUser: boolean
  coupleId: string | null
  hasAlreadyCelebrated: boolean
}): boolean {
  return (
    params.hadResolvedUnpairedForUser &&
    Boolean(params.coupleId) &&
    !params.hasAlreadyCelebrated
  )
}

export function handleRealtimeDomainEvent(
  event: SafeRealtimeEvent,
  handlers: RealtimeDomainHandlers
): void {
  switch (event.type) {
    case 'partner_online':
      handlers.setPartnerOnline(true)
      return
    case 'partner_offline':
      handlers.setPartnerOnline(false)
      return
    case 'partner_submission_completed':
      handlers.invalidateTodayActivity()
      return
    case 'activity_ready_to_reveal':
      handlers.invalidateTodayActivity()
      handlers.invalidateActivityHistory()
      handlers.invalidateMonthlyCollages?.()
      return
    case 'mural_photo_added':
      handlers.invalidateMonthlyCollages?.()
      return
    case 'affection_received':
      triggerHaptics(AFFECTION_VIBRATION_PATTERN, handlers.vibrate)
      handlers.triggerAffection(event.eventType)
      return
    case 'couple_paired':
      triggerHaptics(PAIRING_VIBRATION_PATTERN, handlers.vibrate)
      handlers.invalidateCoupleState?.()
      handlers.invalidateTodayActivity()
      handlers.triggerPairingCelebration?.(event.coupleId, event.partnerDisplayName)
      return
  }
}

/**
 * Reconcilia estado local cuando el Service Worker informa la llegada de un push Zero-Leak
 * (`LAZUS_PUSH_SIGNAL`), actuando como respaldo si el WebSocket estaba reconectando en móvil.
 */
export function handleServiceWorkerPushSignal(
  rawData: unknown,
  handlers: Pick<
    RealtimeDomainHandlers,
    | 'invalidateTodayActivity'
    | 'invalidateActivityHistory'
    | 'invalidateMonthlyCollages'
    | 'invalidateCoupleState'
  >
): boolean {
  const parsed = LazusPushSignalMessageSchema.safeParse(rawData)
  if (!parsed.success) return false

  switch (parsed.data.tag) {
    case 'lazus-daily-activity':
      handlers.invalidateTodayActivity()
      handlers.invalidateActivityHistory()
      return true
    case 'lazus-mural':
      handlers.invalidateMonthlyCollages?.()
      return true
    case 'lazus-anniversary':
      handlers.invalidateCoupleState?.()
      return true
    default:
      return true
  }
}
