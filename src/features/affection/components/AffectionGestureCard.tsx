import { useReducedMotion } from 'framer-motion'
import { Heart } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ChromeButton,
  LiquidChromeBurstCanvas,
  type LiquidChromeAnchor,
} from '../../../components/ui'

export interface AffectionGestureCardProps {
  partnerName: string
  disabled?: boolean
  cooldownSeconds?: number
  onSend: () => void
}

type AffectionMorphPhase = 'idle' | 'loading' | 'morphing'

const AFFECTION_MIN_SHIMMER_MS = 220

function computeAnchorFromButton(buttonEl: HTMLButtonElement | null): LiquidChromeAnchor {
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 390
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 844
  const rect = buttonEl?.getBoundingClientRect()

  const width = rect && rect.width > 0 ? rect.width : Math.min(340, viewportW - 40)
  const height = rect && rect.height > 0 ? rect.height : 54
  const startCenterX = rect && rect.width > 0 ? rect.left + rect.width / 2 : viewportW / 2
  const startCenterY = rect && rect.height > 0 ? rect.top + rect.height / 2 : viewportH * 0.72

  return { startCenterX, startCenterY, width, height }
}

/**
 * Botón cromado con corazón blanco para enviar un latido de afecto.
 * Ejecuta la coreografía `button_morph_heart` sin docking para que la burbuja
 * con el corazón 3D suba al centro y explote en micro-rocío cromado.
 */
export function AffectionGestureCard({
  partnerName,
  disabled = false,
  cooldownSeconds = 0,
  onSend,
}: AffectionGestureCardProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const [phase, setPhase] = useState<AffectionMorphPhase>('idle')
  const [burstAnchor, setBurstAnchor] = useState<LiquidChromeAnchor | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const shimmerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (shimmerTimerRef.current) clearTimeout(shimmerTimerRef.current)
    }
  }, [])

  const resetToIdle = useCallback(() => {
    setPhase('idle')
    setBurstAnchor(null)
  }, [])

  const isCooldownActive = phase === 'idle' && cooldownSeconds > 0

  const handleClick = () => {
    if (disabled || phase !== 'idle' || isCooldownActive) return

    const anchor = computeAnchorFromButton(buttonRef.current)
    onSend()

    if (shouldReduceMotion || typeof document === 'undefined') {
      return
    }

    setPhase('loading')
    shimmerTimerRef.current = setTimeout(() => {
      setBurstAnchor(anchor)
      setPhase('morphing')
    }, AFFECTION_MIN_SHIMMER_MS)
  }

  return (
    <>
      <ChromeButton
        ref={buttonRef}
        onClick={handleClick}
        loading={phase === 'loading'}
        liquidShimmer
        hiddenForMorph={phase === 'morphing'}
        disabled={disabled || phase !== 'idle' || isCooldownActive}
        aria-label={`Enviar toque de afecto a ${partnerName}`}
        icon={<Heart className="w-4 h-4 text-white fill-white shrink-0" />}
      >
        {phase === 'loading'
          ? `Enviando latido a ${partnerName}...`
          : isCooldownActive
            ? `Latido enviado · ${cooldownSeconds}s`
            : `Enviar latido a ${partnerName}`}
      </ChromeButton>

      {typeof document !== 'undefined' &&
        phase === 'morphing' &&
        burstAnchor &&
        createPortal(
          <div
            className="fixed inset-0 z-50 pointer-events-none overflow-hidden select-none"
            role="status"
            aria-live="polite"
            aria-label={`Enviando latido a ${partnerName}`}
          >
            <LiquidChromeBurstCanvas
              anchor={burstAnchor}
              mode="button_morph_heart"
              onBurstComplete={resetToIdle}
              onFallback={resetToIdle}
            />
          </div>,
          document.body
        )}
    </>
  )
}
