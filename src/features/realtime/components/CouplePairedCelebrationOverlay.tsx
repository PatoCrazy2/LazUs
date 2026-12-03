import { useMemo, useState } from 'react'
import type { LiquidChromeAnchor } from '../../../components/ui/LiquidChromeBurstCanvas'
import { PairingSuccessScene } from '../../../components/ui/PairingSuccessScene'
import type { PairingCelebration } from '../realtime.context'

interface CouplePairedCelebrationOverlayProps {
  celebration: PairingCelebration | null
  /** Clears the active pairing celebration in RealtimeProvider. */
  onDismiss?: () => void
  /** Optional prop to skip the WebGL burst intro (useful for tests). */
  skipBurst?: boolean
}

function extractPartnerFirstName(displayName?: string | null): string {
  const trimmed = (displayName ?? '').trim()
  if (!trimmed) return 'Amor'
  return trimmed.split(/\s+/)[0] || 'Amor'
}

export function CouplePairedCelebrationOverlay({
  celebration,
  onDismiss,
  skipBurst = false,
}: CouplePairedCelebrationOverlayProps) {
  const [dismissedId, setDismissedId] = useState<number | null>(null)

  const centerAnchor = useMemo<LiquidChromeAnchor>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 390
    const h = typeof window !== 'undefined' ? window.innerHeight : 844
    return {
      startCenterX: w * 0.5,
      startCenterY: h * 0.5,
      width: 120,
      height: 54,
    }
  }, [])

  const isVisible = celebration !== null && celebration.id !== dismissedId
  const partnerFirstName = extractPartnerFirstName(celebration?.partnerDisplayName)

  const handleDismiss = () => {
    if (celebration) {
      setDismissedId(celebration.id)
    }
    onDismiss?.()
  }

  return (
    <div
      data-testid="couple-paired-celebration-overlay"
      className={`fixed inset-0 z-50 overflow-hidden ${
        isVisible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      aria-live="assertive"
    >
      {isVisible && celebration ? (
        <PairingSuccessScene
          key={celebration.id}
          partnerFirstName={partnerFirstName}
          burstMode="center_check_synced"
          burstAnchor={centerAnchor}
          standaloneBackdrop={true}
          skipBurst={skipBurst}
          onContinue={handleDismiss}
        />
      ) : null}
    </div>
  )
}
