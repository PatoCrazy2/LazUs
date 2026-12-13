import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check, Loader2, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import {
  LiquidChromeBurstCanvas,
  type LiquidChromeAnchor,
} from '../../../components/ui/LiquidChromeBurstCanvas'
import { LiquidChromeHeartBubble } from '../../../components/ui/LiquidChromeHeartBubble'
import { LiquidChromeText } from '../../../components/ui/LiquidChromeText'
import { LiquidCrystalCard } from '../../../components/ui/LiquidCrystalCard'
import { LiquidSilkBackground } from '../../../components/ui/LiquidSilkBackground'
import { PairingSuccessScene } from '../../../components/ui/PairingSuccessScene'
import { useCouple } from '../hooks/useCouple'
import { useViscousGyroscope } from '../hooks/useViscousGyroscope'
import { extractFirstName } from './onboarding.utils'
import { ViscousGlitterCrown, type VisorBoxRect } from './ViscousGlitterCrown'

export interface PairingRitualScreenProps {
  identifier: string
  partnerName: string
  partnerAvatarUrl?: string | null
  /** Skips the visor-expand -> 3D chrome heart burst intro (useful for tests/reduced motion). */
  skipIntro?: boolean
  onSuccess: () => void
  onCancel: () => void
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const

// Mirror Paso 1 (AutoClaimSuccess) slow 2-stage visor choreography (ms)
const T_CENTER_MS = 950
const T_EXPAND_MS = 1200
const T_HEART_TRIGGER_MS = T_CENTER_MS + T_EXPAND_MS - 120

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
 * PairingRitualScreen: Pantalla a pantalla completa dedicada al "Ritual de Unión".
 * - Coreografía continua idéntica al Paso 1: visor NFC superior -> centro -> expansión fullscreen
 *   -> burbuja cromada 3D con corazón orgánico redondeado -> tarjeta liquid crystal de confirmación.
 * - Validación estricta online: deshabilita la acción si navigator.onLine === false.
 * - Invoca pair({ identifier, clientMutationId }) con UUIDv4 para garantizar idempotencia.
 * - Maneja 409 Conflict explícitamente y celebra con corazón cromado + nombre en LiquidChromeText.
 */
export function PairingRitualScreen({
  identifier,
  partnerName,
  skipIntro = false,
  onSuccess,
  onCancel,
}: PairingRitualScreenProps) {
  const { pair, isPairing, pairError, currentCoupleQuery } = useCouple()
  const shouldReduceMotion = Boolean(useReducedMotion())
  const { tiltRef } = useViscousGyroscope(!shouldReduceMotion)
  const partnerFirstName = extractFirstName(partnerName)

  // Detección reactiva de estado de conexión
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )
  const [isCelebrated, setIsCelebrated] = useState(false)
  const [celebrationAnchor, setCelebrationAnchor] = useState<LiquidChromeAnchor | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [introStage, setIntroStage] = useState<'visor' | 'heart_burst' | 'ready'>(
    skipIntro ? 'ready' : 'visor'
  )
  const [burstMounted, setBurstMounted] = useState(false)
  const [isBubbleDocked, setIsBubbleDocked] = useState(skipIntro)
  const [visorUnmounted, setVisorUnmounted] = useState(skipIntro)

  const boxRectRef = useRef<VisorBoxRect | null>(
    typeof window !== 'undefined'
      ? computeTopVisorRect(window.innerWidth, window.innerHeight)
      : { x: 6, y: 4, width: 378, height: 280, radius: 34 }
  )
  const bubbleSlotRef = useRef<HTMLDivElement | null>(null)
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null)
  // Llave de idempotencia estable por identificador: si la red falla tras commit en servidor,
  // el reintento devuelve 200 OK y dispara la celebración en lugar de 409 Conflict.
  const mutationIdRef = useRef<{ identifier: string; id: string } | null>(null)

  const effectiveStage = shouldReduceMotion || skipIntro ? 'ready' : introStage
  const showRestingBubble = shouldReduceMotion || skipIntro || isBubbleDocked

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

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // Slow 2-stage GPU visor choreography mirroring Paso 1 (AutoClaimSuccess)
  useEffect(() => {
    if (shouldReduceMotion || skipIntro || typeof window === 'undefined') return

    let rafId = 0
    let triggeredHeart = false
    const startTime = performance.now()

    const step = (now: number) => {
      const elapsed = Math.max(0, now - startTime)
      const w = window.innerWidth
      const h = window.innerHeight
      const topRect = computeTopVisorRect(w, h)
      const centerY = Math.max(0, (h - topRect.height) * 0.5)

      if (elapsed < T_CENTER_MS) {
        const uMove = easeInOutCubic(elapsed / T_CENTER_MS)
        boxRectRef.current = {
          x: topRect.x,
          y: topRect.y + (centerY - topRect.y) * uMove,
          width: topRect.width,
          height: topRect.height,
          radius: 34,
        }
      } else {
        const uExpand = easeInOutCubic((elapsed - T_CENTER_MS) / T_EXPAND_MS)
        boxRectRef.current = {
          x: topRect.x * (1 - uExpand),
          y: centerY * (1 - uExpand),
          width: topRect.width + (w - topRect.width) * uExpand,
          height: topRect.height + (h - topRect.height) * uExpand,
          radius: 34 * (1 - uExpand),
        }
      }

      if (!triggeredHeart && elapsed >= T_HEART_TRIGGER_MS) {
        triggeredHeart = true
        setIntroStage('heart_burst')
        setBurstMounted(true)
      }

      if (elapsed < T_CENTER_MS + T_EXPAND_MS) {
        rafId = window.requestAnimationFrame(step)
      } else {
        boxRectRef.current = { x: 0, y: 0, width: w, height: h, radius: 0 }
      }
    }

    rafId = window.requestAnimationFrame(step)
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [shouldReduceMotion, skipIntro])

  const getDockTarget = useCallback(() => {
    const el = bubbleSlotRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return {
      x: rect.left + rect.width * 0.5,
      y: rect.top + rect.height * 0.5,
      radius: rect.width * 0.435,
    }
  }, [])

  const handlePopStart = useCallback(() => {
    setIntroStage('ready')
  }, [])

  const handleDockArrive = useCallback(() => {
    setIsBubbleDocked(true)
  }, [])

  const handleBurstComplete = useCallback(() => {
    setIsBubbleDocked(true)
    setBurstMounted(false)
  }, [])

  const handleBurstFallback = useCallback(() => {
    setIsBubbleDocked(true)
    setBurstMounted(false)
    setIntroStage('ready')
  }, [])

  const handleConfirmPair = async () => {
    if (!isOnline || isPairing || isCelebrated) return
    setErrorMessage(null)

    try {
      if (!mutationIdRef.current || mutationIdRef.current.identifier !== identifier) {
        mutationIdRef.current = { identifier, id: crypto.randomUUID() }
      }
      const clientMutationId = mutationIdRef.current.id
      await pair({ identifier, clientMutationId })

      const rect = confirmBtnRef.current?.getBoundingClientRect()
      const w = typeof window !== 'undefined' ? window.innerWidth : 390
      const h = typeof window !== 'undefined' ? window.innerHeight : 844
      setCelebrationAnchor(
        rect && rect.width > 0 && rect.height > 0
          ? {
              startCenterX: rect.left + rect.width * 0.5,
              startCenterY: rect.top + rect.height * 0.5,
              width: rect.width,
              height: rect.height,
            }
          : {
              startCenterX: w * 0.5,
              startCenterY: h * 0.72,
              width: 300,
              height: 54,
            }
      )
      setIsCelebrated(true)
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status
      if (status === 409) {
        // Reconciliar estado actual por si la cuenta ya quedó vinculada desde otro dispositivo/pestaña
        void currentCoupleQuery.refetch()
        setErrorMessage(
          'No se pudo vincular: uno de los dos ya pertenece a una pareja activa en LazUs.'
        )
      } else {
        const message = err instanceof Error ? err.message : null
        setErrorMessage(
          message || 'Ocurrió un error al procesar la unión. Inténtalo de nuevo.'
        )
      }
    }
  }

  const showFullscreenSilk = effectiveStage === 'ready' || isCelebrated

  // Desmontar el contexto WebGL de ViscousGlitterCrown tras su fade-out (o al instante al celebrar)
  // para no mantener un contexto WebGL fullscreen invisible corriendo a 60 fps.
  useEffect(() => {
    if (!showFullscreenSilk || visorUnmounted || typeof window === 'undefined') return
    const timer = window.setTimeout(() => {
      setVisorUnmounted(true)
    }, isCelebrated ? 0 : 520)
    return () => window.clearTimeout(timer)
  }, [showFullscreenSilk, visorUnmounted, isCelebrated])

  const shouldRenderVisor = !skipIntro && !shouldReduceMotion && !visorUnmounted && !isCelebrated

  const resolvedError =
    errorMessage || (pairError instanceof Error ? pairError.message : null)

  return (
    <div
      data-testid="pairing-ritual-screen"
      data-stage={isCelebrated ? 'celebrated' : effectiveStage}
      className="fixed inset-0 z-20 flex flex-col overflow-x-hidden overflow-y-auto select-none text-[#1F0F1E]"
    >
      <LiquidSilkBackground pulseActive={true} />

      {/* Frosted smoked-plum dimmer behind the expanding visor until it fills the screen */}
      <div
        aria-hidden="true"
        style={{
          background:
            'linear-gradient(180deg, rgba(28, 12, 23, 0.72) 0%, rgba(22, 9, 18, 0.78) 55%, rgba(16, 7, 13, 0.84) 100%)',
          backdropFilter: 'blur(20px) saturate(115%)',
          WebkitBackdropFilter: 'blur(20px) saturate(115%)',
        }}
        className={`fixed inset-0 z-0 transition-opacity duration-500 ${
          showFullscreenSilk ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      />

      {/* Expanding NFC crystal visor (unmounted once faded out or celebrating to free GPU/WebGL) */}
      {shouldRenderVisor && (
        <div
          data-testid="pairing-ritual-expanding-visor"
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
      )}

      {/* 3D sculpted liquid-chrome organic heart bubble gliding seamlessly into its card slot */}
      {burstMounted && !shouldReduceMotion && (
        <LiquidChromeBurstCanvas
          anchor={centerAnchor}
          mode="center_heart"
          getDockTarget={getDockTarget}
          onPopStart={handlePopStart}
          onDockArrive={handleDockArrive}
          onBurstComplete={handleBurstComplete}
          onFallback={handleBurstFallback}
        />
      )}

      {/* Fullscreen phased celebration mounted immediately on frame 0 when pair() succeeds */}
      {isCelebrated && (
        <PairingSuccessScene
          key="pairing-celebration"
          partnerFirstName={partnerFirstName}
          burstMode="button_morph"
          burstAnchor={celebrationAnchor ?? centerAnchor}
          onContinue={onSuccess}
        />
      )}

      <AnimatePresence>
        {effectiveStage === 'ready' ? (
          <motion.main
            key="pairing-confirmation"
            initial={shouldReduceMotion ? false : { opacity: 0 }}
            animate={isCelebrated ? { opacity: 0 } : { opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : isCelebrated
                  ? { duration: 0.22, ease: 'easeOut' }
                  : { duration: 0.48, ease: EASE_SILK }
            }
            className={`relative z-20 w-full max-w-[390px] mx-auto min-h-[100dvh] flex flex-col justify-between px-5 py-8 pt-safe pb-safe ${
              isCelebrated ? 'pointer-events-none' : ''
            }`}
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
              <LiquidCrystalCard
                radius={34}
                paused={isCelebrated}
                className="my-auto px-6 py-8 text-center"
              >
                <div className="space-y-5">
                  <div
                    ref={bubbleSlotRef}
                    className={`w-[92px] h-[92px] mx-auto flex items-center justify-center ${
                      showRestingBubble ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    <LiquidChromeHeartBubble size={92} />
                  </div>

                  <div className="space-y-2">
                    <p className="font-brand-tagline text-[19px] font-semibold tracking-[-0.015em] text-[#1D0E1B]/88">
                      Te vincularás con
                    </p>

                    <motion.h1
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
                              opacity: { duration: 0.45, ease: EASE_SILK },
                              scale: {
                                delay: 0.45,
                                duration: 3.6,
                                repeat: Number.POSITIVE_INFINITY,
                                ease: 'easeInOut',
                              },
                              y: {
                                delay: 0.45,
                                duration: 3.6,
                                repeat: Number.POSITIVE_INFINITY,
                                ease: 'easeInOut',
                              },
                            }
                      }
                      className="w-full flex justify-center will-change-transform"
                    >
                      <LiquidChromeText text={partnerFirstName} />
                    </motion.h1>

                    <p className="font-ui-soft text-[14px] leading-[1.55] text-[#351B30]/88 max-w-[275px] mx-auto pt-1">
                      Al unirse, compartirán un espacio privado exclusivo para ambos con dinámicas
                      diarias, recuerdos y toques físicos.
                    </p>
                  </div>

                  {/* Error Feedback (409 Conflict / Network) */}
                  {resolvedError && (
                    <div
                      role="alert"
                      className="w-full p-3.5 rounded-[20px] bg-rose-500/12 backdrop-blur-md border border-rose-400/45 text-[#5C132D] text-[12.5px] font-ui-soft font-medium text-left space-y-1"
                    >
                      <p className="font-semibold text-[#4A0D23]">No se pudo completar el ritual</p>
                      <p>{resolvedError}</p>
                    </div>
                  )}

                  {/* Offline Warning Banner */}
                  {!isOnline && (
                    <div
                      role="alert"
                      className="w-full p-3.5 rounded-[20px] bg-amber-500/14 backdrop-blur-md border border-amber-400/50 text-[#522D0B] text-[12.5px] font-ui-soft flex items-center gap-2.5 text-left"
                    >
                      <WifiOff className="w-5 h-5 text-amber-700 shrink-0" />
                      <div>
                        <p className="font-semibold">Sin conexión a internet</p>
                        <p className="text-[#522D0B]/90 text-[12px]">
                          Necesitas conexión a internet para este ritual tan importante.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Primary Chrome CTA */}
                  <div className="pt-1">
                    <button
                      ref={confirmBtnRef}
                      type="button"
                      onClick={() => void handleConfirmPair()}
                      disabled={!isOnline || isPairing}
                      className={`relative w-full h-[54px] rounded-full overflow-hidden text-white text-[15.5px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-all drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)] disabled:opacity-55 disabled:cursor-not-allowed ${
                        isCelebrated ? 'opacity-0 pointer-events-none' : ''
                      }`}
                    >
                      <img
                        src={lazusChromeButton}
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                      />
                      <span className="relative z-10 flex items-center gap-2 whitespace-nowrap">
                        {isPairing ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-white" />
                            <span>Realizando unión...</span>
                          </>
                        ) : (
                          <>
                            <span>Aceptar y vincularnos</span>
                            <Check className="w-4 h-4 text-white/95" strokeWidth={2.5} />
                          </>
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              </LiquidCrystalCard>
            </section>

            {/* Discreet cancel link matching Paso 1 & 2 */}
            <div className="pt-4 pb-2 flex flex-col items-center gap-2 text-center">
              <button
                type="button"
                onClick={onCancel}
                disabled={isPairing}
                className="group inline-flex flex-col items-center gap-1.5 text-[14px] font-medium text-[#4E2340] hover:text-[#1D0E1B] transition-colors cursor-pointer py-1 disabled:opacity-50"
              >
                <span>Ahora no, volver a mi espacio</span>
                <span
                  aria-hidden="true"
                  className="w-full h-[2px] rounded-full bg-gradient-to-r from-[#FF8CC8]/55 via-white/90 to-[#FF8CC8]/55 shadow-[0_1px_6px_rgba(255,255,255,0.75)] group-hover:opacity-100 opacity-85 transition-opacity"
                />
              </button>
            </div>
          </motion.main>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
