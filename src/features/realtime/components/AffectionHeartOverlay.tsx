import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Heart } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  LiquidChromeBurstCanvas,
  type LiquidChromeAnchor,
} from '../../../components/ui'
import type { AffectionPulse } from '../realtime.context'

interface AffectionHeartOverlayProps {
  pulse: AffectionPulse | null
  partnerName?: string
}

function getCenterAnchor(): LiquidChromeAnchor {
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 390
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 844
  return {
    startCenterX: viewportW / 2,
    startCenterY: viewportH / 2,
    width: 96,
    height: 96,
  }
}

export function AffectionHeartOverlay({ pulse, partnerName }: AffectionHeartOverlayProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const [dismissedId, setDismissedId] = useState<number | null>(null)
  const [failedPulseId, setFailedPulseId] = useState<number | null>(null)

  const useStaticFallback = shouldReduceMotion || (pulse !== null && failedPulseId === pulse.id)
  const anchor = useMemo(() => (pulse ? getCenterAnchor() : null), [pulse])

  const dismissCurrent = useCallback(() => {
    if (pulse) {
      setDismissedId(pulse.id)
    }
  }, [pulse])

  useEffect(() => {
    if (!pulse || !useStaticFallback) return
    const timer = setTimeout(() => {
      setDismissedId(pulse.id)
    }, 1900)
    return () => clearTimeout(timer)
  }, [pulse, useStaticFallback])

  const isVisible = pulse !== null && pulse.id !== dismissedId
  const message = partnerName
    ? `${partnerName} te envió un latido ❤️`
    : 'Tu pareja te envió un latido ❤️'

  return (
    <div
      className="fixed inset-0 pointer-events-none z-50 overflow-hidden select-none"
      aria-live="polite"
    >
      <AnimatePresence>
        {isVisible && pulse ? (
          <motion.div
            key={pulse.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="relative w-full h-full flex items-center justify-center"
          >
            {useStaticFallback || !anchor ? (
              <motion.div
                initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.72, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 1.08, y: -24 }}
                transition={{ duration: 0.4, ease: 'easeOut' }}
                className="flex flex-col items-center gap-3"
              >
                <div className="relative flex items-center justify-center w-20 h-20 rounded-full bg-rose-50/90 border border-rose-200/80 shadow-lg shadow-rose-500/15 backdrop-blur-md">
                  <Heart className="w-10 h-10 text-[var(--brand-magenta)] fill-[var(--brand-magenta)]" />
                </div>
                <div className="glass-chip px-3.5 py-1.5 rounded-full text-xs font-semibold font-ui-soft text-[var(--brand-text)]">
                  {message}
                </div>
              </motion.div>
            ) : (
              <>
                <LiquidChromeBurstCanvas
                  anchor={anchor}
                  mode="center_heart"
                  onBurstComplete={dismissCurrent}
                  onFallback={() => setFailedPulseId(pulse.id)}
                />
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.35, delay: 0.35 }}
                  className="glass-chip absolute top-[calc(50%+82px)] px-4 py-1.5 rounded-full text-xs font-semibold font-ui-soft text-[var(--brand-text)]"
                >
                  {message}
                </motion.div>
              </>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
