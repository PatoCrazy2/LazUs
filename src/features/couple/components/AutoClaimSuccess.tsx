import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Sparkles, Ticket } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import {
  LiquidChromeBurstCanvas,
  type LiquidChromeAnchor,
} from '../../../components/ui/LiquidChromeBurstCanvas'
import { LiquidCrystalCard } from '../../../components/ui/LiquidCrystalCard'
import { LiquidSilkBackground } from '../../../components/ui/LiquidSilkBackground'
import { useViscousGyroscope } from '../hooks/useViscousGyroscope'
import { ContactlessChromeWaves } from './NfcTapToPayRadar'
import { ViscousGlitterCrown, type VisorBoxRect } from './ViscousGlitterCrown'

export interface AutoClaimSuccessProps {
  userName?: string | null
  /**
   * `'detecting'` keeps the top NFC crystal visor (`35dvh`, radius 34px) poised while
   * the virgin bracelet is verified/claimed; `'linked'` (default) runs the slow 2-stage
   * GPU choreography: glide visor to center -> expand fullscreen -> Login 3D chrome check burst
   * -> big white "Vinculación exitosa" hero -> manual Paso 2 card with 2 CTAs + "Hacerlo después".
   */
  phase?: 'detecting' | 'linked'
  /** Primary manual CTA: continue to Paso 2 ("Vincula con tu pareja"). */
  onContinue: () => void
  /** Secondary manual CTA: open digital code pairing flow (`LZ-XXXX`). */
  onOpenDigitalCode?: () => void
  /** Discreet bottom link to skip straight to the dashboard. */
  onPostpone?: () => void
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const

// Slow, deliberate visor & celebration timings (ms)
const T_CENTER_MS = 950 // Stage 1: top visor glides slowly down to vertical center (same size)
const T_EXPAND_MS = 1200 // Stage 2: centered visor expands slowly to full screen (radius 34 -> 0)
const T_CHECK_TRIGGER_MS = T_CENTER_MS + T_EXPAND_MS - 120 // Launch Login 3D chrome check right as expansion finishes
const T_SUCCESS_HERO_HOLD_MS = 1250 // Calm hold on big white "Vinculación exitosa" before revealing Paso 2 card

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

function computeTopVisorRect(w: number, h: number): VisorBoxRect {
  const padX = w >= 640 ? 10 : 6
  const topY = w >= 640 ? 6 : 4
  return {
    x: padX,
    y: topY,
    width: Math.max(1, w - padX * 2),
    height: Math.max(120, Math.round(h * 0.35)),
    radius: 34,
  }
}

/**
 * Celebración continua de Auto-claim:
 * 1. Mantiene el visor NFC arriba (`35dvh`) mientras detecta/reclama.
 * 2. Oculta ícono y texto NFC, baja el visor lento al centro conservando su tamaño,
 *    y después lo expande lento hasta cubrir toda la pantalla (60fps en GPU sin parpadeos).
 * 3. Dispara literalmente la misma animación 3D de palomita cromada + explosión del Login.
 * 4. Al explotar la burbuja, muestra instrucciones y los 2 botones manuales (Pareja / Código).
 */
export const AutoClaimSuccess = memo(function AutoClaimSuccess({
  phase = 'linked',
  onContinue,
  onOpenDigitalCode,
  onPostpone,
}: AutoClaimSuccessProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const { tiltRef } = useViscousGyroscope(!shouldReduceMotion)

  const [burstStage, setBurstStage] = useState<'visor' | 'check_burst' | 'success_hero' | 'ready'>(
    'visor'
  )
  const [burstMounted, setBurstMounted] = useState(false)

  const boxRectRef = useRef<VisorBoxRect | null>(
    typeof window !== 'undefined'
      ? computeTopVisorRect(window.innerWidth, window.innerHeight)
      : { x: 6, y: 4, width: 378, height: 280, radius: 34 }
  )

  const isLinked = phase === 'linked'
  const effectiveStage = !isLinked ? 'detecting' : shouldReduceMotion ? 'ready' : burstStage

  const centerAnchor = useMemo<LiquidChromeAnchor>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 390
    const h = typeof window !== 'undefined' ? window.innerHeight : 844
    return {
      startCenterX: w / 2,
      startCenterY: h / 2,
      width: 120,
      height: 54,
    }
  }, [])

  // Keep top visor rect synced on resize while in detecting phase
  useEffect(() => {
    if (typeof window === 'undefined' || isLinked) return
    const syncTop = () => {
      boxRectRef.current = computeTopVisorRect(window.innerWidth, window.innerHeight)
    }
    syncTop()
    window.addEventListener('resize', syncTop, { passive: true })
    return () => window.removeEventListener('resize', syncTop)
  }, [isLinked])

  // Drive slow 2-stage GPU visor choreography when phase flips to 'linked':
  // Stage 1 (0 -> 950ms): glide down to vertical center preserving exact visor dimensions
  // Stage 2 (950 -> 2150ms): expand slowly from center to fullscreen (radius 34px -> 0px)
  useEffect(() => {
    if (!isLinked || typeof window === 'undefined') return

    if (shouldReduceMotion) {
      boxRectRef.current = {
        x: 0,
        y: 0,
        width: window.innerWidth,
        height: window.innerHeight,
        radius: 0,
      }
      return
    }

    let rafId = 0
    let triggeredCheck = false
    const startTime = performance.now()

    const step = (now: number) => {
      const elapsed = Math.max(0, now - startTime)
      const w = window.innerWidth
      const h = window.innerHeight
      const topRect = computeTopVisorRect(w, h)
      const centerY = Math.max(0, (h - topRect.height) * 0.5)

      if (elapsed < T_CENTER_MS) {
        // Stage 1: Slow glide from top to center keeping exact NFC visor size
        const uMove = easeInOutCubic(elapsed / T_CENTER_MS)
        boxRectRef.current = {
          x: topRect.x,
          y: topRect.y + (centerY - topRect.y) * uMove,
          width: topRect.width,
          height: topRect.height,
          radius: 34,
        }
      } else {
        // Stage 2: Slow expansion from center to full viewport
        const uExpand = easeInOutCubic((elapsed - T_CENTER_MS) / T_EXPAND_MS)
        boxRectRef.current = {
          x: topRect.x * (1 - uExpand),
          y: centerY * (1 - uExpand),
          width: topRect.width + (w - topRect.width) * uExpand,
          height: topRect.height + (h - topRect.height) * uExpand,
          radius: 34 * (1 - uExpand),
        }
      }

      if (!triggeredCheck && elapsed >= T_CHECK_TRIGGER_MS) {
        triggeredCheck = true
        setBurstStage('check_burst')
        setBurstMounted(true)
      }

      if (elapsed < T_CENTER_MS + T_EXPAND_MS) {
        rafId = window.requestAnimationFrame(step)
      } else {
        // Lock fullscreen once expanded
        boxRectRef.current = { x: 0, y: 0, width: w, height: h, radius: 0 }
      }
    }

    rafId = window.requestAnimationFrame(step)
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [isLinked, shouldReduceMotion])

  const handlePopStart = useCallback(() => {
    setBurstStage('success_hero')
  }, [])

  const handleBurstComplete = useCallback(() => {
    setBurstMounted(false)
  }, [])

  const handleBurstFallback = useCallback(() => {
    setBurstMounted(false)
    setBurstStage('ready')
  }, [])

  // Hold big white "Vinculación exitosa" briefly over expanded silk, then reveal manual Paso 2 card
  useEffect(() => {
    if (effectiveStage !== 'success_hero' || typeof window === 'undefined') return
    const timerId = window.setTimeout(() => {
      setBurstStage('ready')
    }, T_SUCCESS_HERO_HOLD_MS)
    return () => window.clearTimeout(timerId)
  }, [effectiveStage])

  const showFullscreenSilk = effectiveStage === 'ready'

  return (
    <div
      data-testid="auto-claim-visor-scene"
      data-phase={phase}
      data-stage={effectiveStage}
      className="fixed inset-0 z-20 flex flex-col overflow-hidden select-none text-white"
    >
      {/* Keep shared LiquidSilkBackdropHost warm beneath the scene for zero-cut Step 2 handoff */}
      <LiquidSilkBackground pulseActive={isLinked} />

      {/* Frosted smoked-plum dimmer behind the visor until expansion covers the viewport */}
      <div
        aria-hidden="true"
        style={{
          background:
            'linear-gradient(180deg, rgba(28, 12, 23, 0.72) 0%, rgba(22, 9, 18, 0.78) 55%, rgba(16, 7, 13, 0.84) 100%)',
          backdropFilter: 'blur(20px) saturate(115%)',
          WebkitBackdropFilter: 'blur(20px) saturate(115%)',
        }}
        className={`absolute inset-0 z-0 transition-opacity duration-500 ${
          showFullscreenSilk ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      />

      {/* Single fixed full-viewport WebGL canvas driving the visor box via GPU uniforms (0 flicker) */}
      <div
        data-testid="auto-claim-expanding-visor"
        className={`fixed inset-0 z-10 pointer-events-none transition-opacity duration-500 ${
          showFullscreenSilk ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <ViscousGlitterCrown
          tiltRef={tiltRef}
          shouldReduceMotion={shouldReduceMotion}
          radius={showFullscreenSilk ? 0 : 34}
          boxRectRef={boxRectRef}
          fullViewportCanvas={true}
        />
      </div>

      {/* Top NFC indicator & prompt shown ONLY while detecting; fades out immediately on link */}
      <AnimatePresence>
        {!isLinked && (
          <motion.div
            key="visor-detecting-overlay"
            initial={shouldReduceMotion ? false : { opacity: 1 }}
            exit={{ opacity: 0, scale: 0.92 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="relative z-20 w-full px-1.5 sm:px-2.5 pt-1 sm:pt-1.5 pt-safe pointer-events-none"
          >
            <div className="w-full min-h-[35dvh] flex flex-col items-center justify-center text-center px-6 py-7 gap-2">
              <ContactlessChromeWaves />
              <p className="font-brand-tagline text-[16px] font-semibold tracking-[-0.015em] text-white drop-shadow-[0_2px_10px_rgba(145,25,90,0.38)]">
                Acerca aquí tu pulsera
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Stage 3: Exact same Login 3D sculpted liquid-chrome checkmark & soap-bubble pop */}
      {burstMounted && !shouldReduceMotion && (
        <LiquidChromeBurstCanvas
          anchor={centerAnchor}
          mode="center_check"
          onPopStart={handlePopStart}
          onBurstComplete={handleBurstComplete}
          onFallback={handleBurstFallback}
        />
      )}

      {/* Stage 3b: "¡Pulsera lista!" with crystal pill, soft rose-plum halo & blur-to-focus reveal */}
      <AnimatePresence>
        {effectiveStage === 'success_hero' && (
          <motion.div
            key="auto-claim-success-hero"
            initial={
              shouldReduceMotion
                ? false
                : { opacity: 0, scale: 0.9, filter: 'blur(10px)' }
            }
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={
              shouldReduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -14, scale: 0.96, filter: 'blur(6px)' }
            }
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : { duration: 0.44, ease: EASE_SILK }
            }
            className="fixed inset-0 z-20 flex flex-col items-center justify-center px-6 text-center pointer-events-none"
          >
            <div
              style={{
                background:
                  'radial-gradient(closest-side, rgba(132, 16, 78, 0.28) 0%, rgba(132, 16, 78, 0.08) 58%, rgba(132, 16, 78, 0) 100%)',
              }}
              className="flex flex-col items-center gap-3 px-8 py-10"
            >
              <h1 className="font-brand-tagline text-[38px] sm:text-[42px] leading-[1.06] font-bold tracking-[-0.028em] text-white drop-shadow-[0_6px_22px_rgba(110,12,68,0.48)]">
                ¡Pulsera lista!
              </h1>

              <p className="font-ui-soft text-[15px] font-medium text-white/92 drop-shadow-[0_2px_10px_rgba(110,12,68,0.36)]">
                Ya está conectada a ti
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Stage 4: Manual Paso 2 card blooming after "Vinculación exitosa" */}
      <AnimatePresence>
        {effectiveStage === 'ready' && (
          <motion.main
            key="auto-claim-ready"
            initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={
              shouldReduceMotion ? { duration: 0 } : { duration: 0.44, ease: EASE_SILK }
            }
            className="relative z-20 w-full max-w-[390px] mx-auto flex-1 flex flex-col justify-between px-5 py-8 pt-safe pb-safe text-[#1F0F1E]"
          >
            <header className="flex justify-center pt-2">
              <img
                src={lazusWordmark}
                alt="LazUs"
                decoding="async"
                className="h-[34px] w-auto object-contain opacity-90 drop-shadow-[0_6px_12px_rgba(24,24,27,0.14)] pointer-events-none"
              />
            </header>

            <section className="flex-1 flex flex-col justify-center py-6">
              <LiquidCrystalCard radius={34} className="my-auto px-6 py-8 text-center">
                <div className="space-y-5">
                  <div className="liquid-crystal-tile w-[68px] h-[68px] mx-auto rounded-[20px] flex items-center justify-center">
                    <img
                      src="/badge-96x96.png"
                      alt=""
                      aria-hidden="true"
                      decoding="async"
                      className="w-14 h-14 object-contain drop-shadow-[0_1px_6px_rgba(255,255,255,0.68)] pointer-events-none select-none"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[#5C294A]">
                      Paso 2 de 2
                    </p>
                    <h1 className="font-brand-tagline text-[26px] font-bold tracking-[-0.02em] text-[#1D0E1B] leading-tight">
                      Vincula con tu pareja
                    </h1>
                    <p className="font-ui-soft text-[14.5px] leading-[1.55] text-[#351B30]/88 max-w-[260px] mx-auto">
                      Acerca tu teléfono a su pulsera o usa un código digital.
                    </p>
                  </div>

                  <div className="space-y-3 pt-1">
                    <button
                      type="button"
                      onClick={onContinue}
                      className="relative w-full h-[52px] px-5 rounded-full overflow-hidden text-white text-[15px] font-semibold leading-none tracking-tight flex items-center justify-center cursor-pointer active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)]"
                    >
                      <img
                        src={lazusChromeButton}
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                      />
                      <span className="relative z-10 inline-flex items-center justify-center gap-2 whitespace-nowrap">
                        <Sparkles className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                        <span>Vincular pareja</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={onOpenDigitalCode ?? onContinue}
                      className="liquid-crystal-pill w-full h-[52px] px-5 rounded-full text-[#1D0E1B] text-[15px] font-semibold leading-none tracking-tight flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Ticket className="w-4 h-4 shrink-0 text-[#4B2340]" strokeWidth={2.1} />
                      <span>Vincular con código</span>
                    </button>
                  </div>
                </div>
              </LiquidCrystalCard>
            </section>

            {/* Discreet postpone link for quick navigation into the dashboard */}
            <div className="pt-4 pb-2 flex flex-col items-center gap-2 text-center">
              <button
                type="button"
                onClick={onPostpone ?? onContinue}
                className="group inline-flex flex-col items-center gap-1.5 text-[14px] font-medium text-[#4E2340] hover:text-[#1D0E1B] transition-colors cursor-pointer py-1"
              >
                <span>Hacerlo después</span>
                <span
                  aria-hidden="true"
                  className="w-full h-[2px] rounded-full bg-gradient-to-r from-[#FF8CC8]/55 via-white/90 to-[#FF8CC8]/55 shadow-[0_1px_6px_rgba(255,255,255,0.75)] group-hover:opacity-100 opacity-85 transition-opacity"
                />
              </button>
            </div>
          </motion.main>
        )}
      </AnimatePresence>
    </div>
  )
})
