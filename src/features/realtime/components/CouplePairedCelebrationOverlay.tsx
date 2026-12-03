import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { LiquidChromeHeartBubble } from '../../../components/ui/LiquidChromeHeartBubble'
import { LiquidChromeText } from '../../../components/ui/LiquidChromeText'
import { LiquidCrystalCard } from '../../../components/ui/LiquidCrystalCard'
import type { PairingCelebration } from '../realtime.context'

interface CouplePairedCelebrationOverlayProps {
  celebration: PairingCelebration | null
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const

function extractPartnerFirstName(displayName?: string | null): string {
  const trimmed = (displayName ?? '').trim()
  if (!trimmed) return 'Amor'
  return trimmed.split(/\s+/)[0] || 'Amor'
}

export function CouplePairedCelebrationOverlay({
  celebration,
}: CouplePairedCelebrationOverlayProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const [dismissedId, setDismissedId] = useState<number | null>(null)

  useEffect(() => {
    if (!celebration) return
    const timer = setTimeout(() => {
      setDismissedId(celebration.id)
    }, 2800)
    return () => clearTimeout(timer)
  }, [celebration])

  const isVisible = celebration !== null && celebration.id !== dismissedId
  const partnerFirstName = extractPartnerFirstName(celebration?.partnerDisplayName)

  return (
    <div
      data-testid="couple-paired-celebration-overlay"
      className="fixed inset-0 pointer-events-none z-50 flex items-center justify-center px-6 overflow-hidden"
      aria-live="assertive"
    >
      <AnimatePresence>
        {isVisible && celebration ? (
          <motion.div
            key={celebration.id}
            initial={shouldReduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.35 }}
            className="fixed inset-0 flex items-center justify-center bg-[#2A1024]/34 backdrop-blur-md px-6"
          >
            {/* Ondas expansivas suaves en cristal y rosa perlado */}
            {!shouldReduceMotion && (
              <>
                <motion.div
                  initial={{ scale: 0.5, opacity: 0.65 }}
                  animate={{ scale: 2.35, opacity: 0 }}
                  transition={{ duration: 1.45, ease: 'easeOut' }}
                  className="absolute w-44 h-44 rounded-full border-2 border-white/60"
                />
                <motion.div
                  initial={{ scale: 0.5, opacity: 0.5 }}
                  animate={{ scale: 2.75, opacity: 0 }}
                  transition={{ duration: 1.75, delay: 0.18, ease: 'easeOut' }}
                  className="absolute w-44 h-44 rounded-full border border-[#FF8CC8]/55"
                />
              </>
            )}

            {/* Tarjeta central en cristal líquido con corazón cromado + nombre cromado */}
            <motion.div
              initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.86, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -12 }}
              transition={
                shouldReduceMotion
                  ? { duration: 0 }
                  : { duration: 0.42, ease: EASE_SILK }
              }
              className="relative w-full max-w-[348px]"
            >
              <LiquidCrystalCard radius={34} className="w-full px-6 py-7 text-center">
                <div className="space-y-3.5">
                  <LiquidChromeHeartBubble size={86} />

                  <div className="space-y-1.5">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[#5C294A]">
                      Vínculo confirmado
                    </p>

                    <p className="font-brand-tagline text-[18px] font-semibold tracking-[-0.015em] text-[#1D0E1B]/88">
                      ¡Ya estás con
                    </p>

                    <motion.h2
                      initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.84 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={
                        shouldReduceMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 230, damping: 20, mass: 0.85 }
                      }
                      className="w-full flex justify-center will-change-transform"
                    >
                      <LiquidChromeText text={partnerFirstName} />
                    </motion.h2>

                    <p className="font-ui-soft text-[13.5px] text-[#351B30]/86 leading-relaxed max-w-[260px] mx-auto pt-1">
                      Su espacio privado se activó al instante. El reto de hoy ya está listo.
                    </p>
                  </div>
                </div>
              </LiquidCrystalCard>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
