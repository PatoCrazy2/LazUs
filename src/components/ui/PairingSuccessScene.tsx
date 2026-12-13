import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowRight } from 'lucide-react'
import { memo, useCallback, useEffect, useState } from 'react'
import lazusChromeButton from '../../assets/lazus-chrome-button.webp'
import lazusWordmark from '../../assets/lazus-wordmark.webp'
import {
  LiquidChromeBurstCanvas,
  type LiquidChromeAnchor,
} from './LiquidChromeBurstCanvas'
import { LiquidChromeText } from './LiquidChromeText'
import { LiquidSilkBackground } from './LiquidSilkBackground'

export interface PairingSuccessSceneProps {
  partnerFirstName: string
  /** `'button_morph'` for the confirming user, or `'center_check'` / `'center_check_synced'` for the realtime partner. */
  burstMode: 'button_morph' | 'center_check' | 'center_check_synced'
  burstAnchor: LiquidChromeAnchor
  /** Renders an inline silk backdrop at this z-index (prefer `elevateBackdrop` when mounted inside LiquidSilkBackdropHost). */
  standaloneBackdrop?: boolean
  /** Elevates the single persistent root WebGL silk backdrop above app chrome (z-[45]) without creating a second WebGL context. */
  elevateBackdrop?: boolean
  /** Skips the WebGL burst & hero hold (useful for tests or reduced motion). */
  skipBurst?: boolean
  onContinue: () => void
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const
const T_HERO_HOLD_MS = 1300

/**
 * Full-screen phased pairing celebration shared by both partners:
 * 1. Liquid-chrome checkmark burst (`button_morph` from CTA or `center_check` from center).
 * 2. Phase 1 hero over continuous LiquidSilkBackground ("¡Vínculo creado!" / "Todo está listo para los dos").
 * 3. Phase 2 full-screen editorial reveal ("Ahora estás con" + animated chrome partner name + "Ir a nuestro espacio").
 */
export const PairingSuccessScene = memo(function PairingSuccessScene({
  partnerFirstName,
  burstMode,
  burstAnchor,
  standaloneBackdrop = false,
  elevateBackdrop = false,
  skipBurst = false,
  onContinue,
}: PairingSuccessSceneProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const [stage, setStage] = useState<'burst' | 'hero' | 'ready'>(skipBurst ? 'ready' : 'burst')
  const [burstMounted, setBurstMounted] = useState(!skipBurst)

  const effectiveStage = shouldReduceMotion || skipBurst ? 'ready' : stage

  const handlePopStart = useCallback(() => {
    setStage('hero')
  }, [])

  const handleBurstComplete = useCallback(() => {
    setBurstMounted(false)
  }, [])

  const handleBurstFallback = useCallback(() => {
    setBurstMounted(false)
    setStage('ready')
  }, [])

  useEffect(() => {
    if (effectiveStage !== 'hero' || typeof window === 'undefined') return
    const timerId = window.setTimeout(() => {
      setStage('ready')
    }, T_HERO_HOLD_MS)
    return () => window.clearTimeout(timerId)
  }, [effectiveStage])

  return (
    <div
      data-testid="pairing-success-scene"
      data-stage={effectiveStage}
      className="fixed inset-0 z-50 min-h-[100dvh] w-full flex flex-col justify-between overflow-x-hidden bg-transparent text-[#1F0F1E] select-none pt-safe pb-safe"
    >
      <LiquidSilkBackground
        pulseActive={true}
        standalone={standaloneBackdrop}
        elevated={elevateBackdrop}
      />

      {/* 3D sculpted liquid-chrome checkmark burst (button_morph or center_check) */}
      {burstMounted && !shouldReduceMotion && (
        <LiquidChromeBurstCanvas
          anchor={burstAnchor}
          mode={burstMode}
          onPopStart={handlePopStart}
          onBurstComplete={handleBurstComplete}
          onFallback={handleBurstFallback}
        />
      )}

      {/* Phase 1: Full-screen white hero right after soap-bubble pop */}
      <AnimatePresence>
        {effectiveStage === 'hero' && (
          <motion.div
            key="pairing-success-hero"
            initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -14, scale: 0.97 }}
            transition={
              shouldReduceMotion ? { duration: 0 } : { duration: 0.42, ease: EASE_SILK }
            }
            className="fixed inset-0 z-20 flex flex-col items-center justify-center px-6 text-center pointer-events-none will-change-transform"
          >
            <div
              style={{
                background:
                  'radial-gradient(closest-side, rgba(132, 16, 78, 0.28) 0%, rgba(132, 16, 78, 0.08) 58%, rgba(132, 16, 78, 0) 100%)',
              }}
              className="flex flex-col items-center gap-3 px-8 py-10"
            >
              <h1 className="font-brand-tagline text-[38px] sm:text-[42px] leading-[1.06] font-bold tracking-[-0.028em] text-white drop-shadow-[0_6px_22px_rgba(110,12,68,0.48)]">
                ¡Vínculo creado!
              </h1>

              <p className="font-ui-soft text-[15px] font-medium text-white/92 drop-shadow-[0_2px_10px_rgba(110,12,68,0.36)]">
                Todo está listo para los dos
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Phase 2: Full-screen editorial reveal with animated chrome name & manual CTA */}
      <AnimatePresence>
        {effectiveStage === 'ready' && (
          <motion.main
            key="pairing-success-ready"
            initial={shouldReduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={
              shouldReduceMotion ? { duration: 0 } : { duration: 0.48, ease: EASE_SILK }
            }
            className="relative z-20 w-full max-w-[390px] mx-auto flex-1 flex flex-col justify-between px-5 py-8"
          >
            <motion.header
              initial={shouldReduceMotion ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                shouldReduceMotion
                  ? { duration: 0 }
                  : { delay: 0.1, duration: 0.44, ease: EASE_SILK }
              }
              className="flex justify-center pt-2"
            >
              <img
                src={lazusWordmark}
                alt="LazUs"
                decoding="async"
                className="h-[34px] w-auto object-contain opacity-90 drop-shadow-[0_6px_12px_rgba(24,24,27,0.14)] pointer-events-none"
              />
            </motion.header>

            <div className="my-auto text-center space-y-3 py-6">
              <motion.p
                initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  shouldReduceMotion
                    ? { duration: 0 }
                    : { delay: 0.14, duration: 0.44, ease: EASE_SILK }
                }
                className="font-brand-tagline text-[22px] font-medium tracking-[-0.015em] text-[#1F0F1E]/85"
              >
                Ahora estás con
              </motion.p>

              <motion.h2
                initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.82 }}
                animate={
                  shouldReduceMotion
                    ? { opacity: 1, scale: 1 }
                    : { opacity: 1, scale: [1, 1.022, 1], y: [0, -3, 0] }
                }
                transition={
                  shouldReduceMotion
                    ? { duration: 0 }
                    : {
                        opacity: { delay: 0.08, duration: 0.46, ease: EASE_SILK },
                        scale: {
                          delay: 0.54,
                          duration: 3.6,
                          repeat: Number.POSITIVE_INFINITY,
                          ease: 'easeInOut',
                        },
                        y: {
                          delay: 0.54,
                          duration: 3.6,
                          repeat: Number.POSITIVE_INFINITY,
                          ease: 'easeInOut',
                        },
                      }
                }
                className="w-full flex justify-center will-change-transform"
              >
                <LiquidChromeText text={partnerFirstName} />
              </motion.h2>

              <motion.p
                initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  shouldReduceMotion
                    ? { duration: 0 }
                    : { delay: 0.34, duration: 0.46, ease: EASE_SILK }
                }
                className="font-ui-soft text-[15px] leading-relaxed text-[#2A1829]/82 max-w-[290px] mx-auto pt-1"
              >
                Su espacio privado ya está listo para sus retos diarios y recuerdos.
              </motion.p>
            </div>

            <motion.div
              initial={shouldReduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                shouldReduceMotion
                  ? { duration: 0 }
                  : { delay: 0.48, duration: 0.48, ease: EASE_SILK }
              }
              className="pt-6 pb-2"
            >
              <button
                type="button"
                onClick={onContinue}
                className="relative w-full h-[54px] rounded-full overflow-hidden text-white text-[15.5px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)]"
              >
                <img
                  src={lazusChromeButton}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                />
                <span className="relative z-10 flex items-center gap-2 whitespace-nowrap">
                  <span>Ir a nuestro espacio</span>
                  <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={2.3} />
                </span>
              </button>
            </motion.div>
          </motion.main>
        )}
      </AnimatePresence>
    </div>
  )
})
