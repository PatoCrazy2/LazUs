import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { CheckCircle2, Sparkles } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { ACTIVITY_CATEGORY_META } from '../../../../shared'
import {
  GlassPanel,
  LiquidChromeBurstCanvas,
  LiquidCrystalCard,
  type LiquidChromeAnchor,
  type LiquidChromeDockTarget,
} from '../../../components/ui'
import { useCouple } from '../../couple/hooks/useCouple'
import { useTodayActivity } from '../hooks/useTodayActivity'
import { ActivityInputs } from './ActivityInputs'
import { CategoryBadge } from './CategoryBadge'
import { ENVELOPE_SEAL_SIZE_PX, SealedEnvelopeCard } from './SealedEnvelopeCard'
import { SubmissionPreview } from './SubmissionPreview'

type SealingPhase = 'idle' | 'loading' | 'morphing' | 'docked'

const SEAL_MIN_SHIMMER_MS = 380
const LOCKED_HINT_MS = 2400

function computeAnchorFromButton(buttonEl: HTMLButtonElement | null): LiquidChromeAnchor {
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 390
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 844
  const rect = buttonEl?.getBoundingClientRect()

  const width = rect && rect.width > 0 ? rect.width : Math.min(340, viewportW - 48)
  const height = rect && rect.height > 0 ? rect.height : 54
  const startCenterX = rect && rect.width > 0 ? rect.left + rect.width / 2 : viewportW / 2
  const startCenterY = rect && rect.height > 0 ? rect.top + rect.height / 2 : viewportH * 0.65

  return { startCenterX, startCenterY, width, height }
}

/**
 * Anima la altura del contenedor hacia la altura medida de su contenido, de modo que la
 * `LiquidCrystalCard` (que lee su rect en cada frame) se comprime/expande de forma continua.
 */
function AnimatedHeight({ children }: { children: ReactNode }) {
  const innerRef = useRef<HTMLDivElement | null>(null)
  const [height, setHeight] = useState<number | 'auto'>('auto')
  const shouldReduceMotion = Boolean(useReducedMotion())

  useLayoutEffect(() => {
    const el = innerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    setHeight(el.getBoundingClientRect().height)
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.height
      if (typeof next === 'number' && next > 0) setHeight(next)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <motion.div
      initial={false}
      animate={{ height }}
      transition={
        shouldReduceMotion
          ? { duration: 0 }
          : { type: 'spring', stiffness: 150, damping: 24, mass: 0.9 }
      }
      className="overflow-hidden"
    >
      <div ref={innerRef}>{children}</div>
    </motion.div>
  )
}

export interface TodayActivityCardProps {
  autoReveal?: boolean
  waitingFooterSlot?: ReactNode
}

export function TodayActivityCard({
  autoReveal = false,
  waitingFooterSlot,
}: TodayActivityCardProps = {}) {
  const { partner } = useCouple()
  const { activity, isLoading, error, submitAnswer, isSubmitting, submitError } = useTodayActivity()
  const shouldReduceMotion = Boolean(useReducedMotion())

  const [hasTappedReveal, setHasTappedReveal] = useState(false)
  const [sealingPhase, setSealingPhase] = useState<SealingPhase>('idle')
  const [burstAnchor, setBurstAnchor] = useState<LiquidChromeAnchor | null>(null)
  const [isSealRevealed, setIsSealRevealed] = useState(true)
  const [lockedHintVisible, setLockedHintVisible] = useState(false)
  const [shakeTick, setShakeTick] = useState(0)

  const submitButtonRef = useRef<HTMLButtonElement | null>(null)
  const sealSlotRef = useRef<HTMLDivElement | null>(null)
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isRevealedOpen = hasTappedReveal || autoReveal

  useEffect(() => {
    return () => {
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current)
    }
  }, [])

  const handleLockedTap = useCallback(() => {
    setShakeTick((tick) => tick + 1)
    setLockedHintVisible(true)
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(12)
    }
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current)
    hintTimerRef.current = setTimeout(() => setLockedHintVisible(false), LOCKED_HINT_MS)
  }, [])

  const getDockTarget = useCallback((): LiquidChromeDockTarget | null => {
    const slot = sealSlotRef.current
    if (!slot) return null
    const rect = slot.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      radius: (rect.width || ENVELOPE_SEAL_SIZE_PX) * 0.435,
    }
  }, [])

  const handlePopStart = useCallback(() => {
    setSealingPhase('docked')
  }, [])

  const handleDockArrive = useCallback(() => {
    setIsSealRevealed(true)
  }, [])

  const handleBurstComplete = useCallback(() => {
    setSealingPhase('idle')
    setBurstAnchor(null)
    setIsSealRevealed(true)
  }, [])

  const handleWebGLFallback = useCallback(() => {
    setSealingPhase('idle')
    setBurstAnchor(null)
    setIsSealRevealed(true)
  }, [])

  if (isLoading) {
    return (
      <GlassPanel radius={34} padding="lg" className="w-full space-y-4 animate-pulse">
        <div className="h-5 w-28 bg-[var(--brand-blush)]/75 rounded-full" />
        <div className="h-7 w-3/4 bg-[var(--brand-blush)]/65 rounded-xl" />
        <div className="h-24 w-full bg-white/55 rounded-2xl" />
      </GlassPanel>
    )
  }

  if (error || !activity) {
    return (
      <GlassPanel radius={34} padding="lg" className="w-full text-center space-y-2">
        <p className="font-brand-tagline text-base font-semibold text-[var(--brand-text)]">
          No pudimos cargar el reto de hoy
        </p>
        <p className="font-ui-soft text-xs text-[var(--brand-text-muted)]/80">
          {error instanceof Error ? error.message : 'Verifica tu conexión e intenta nuevamente.'}
        </p>
      </GlassPanel>
    )
  }

  const meta = ACTIVITY_CATEGORY_META[activity.category] ?? ACTIVITY_CATEGORY_META.getting_to_know
  const partnerName = partner?.display_name || 'tu pareja'

  const isHoldingFormWhileSending = sealingPhase === 'loading'
  const isMorphingToEnvelope = sealingPhase === 'morphing' || sealingPhase === 'docked'

  const isStateA =
    (!activity.my_submission && activity.status === 'pending' && !isMorphingToEnvelope) ||
    isHoldingFormWhileSending
  const isStateB =
    !isHoldingFormWhileSending && Boolean(activity.my_submission) && activity.status === 'pending'
  const isStateC = !isHoldingFormWhileSending && activity.status === 'revealed'

  // La card se comprime en sobre en Estado B, en Estado C sin abrir y mientras la gota viaja.
  const isEnvelopeMode =
    !isHoldingFormWhileSending && (isMorphingToEnvelope || isStateB || (isStateC && !isRevealedOpen))
  const envelopeMode = activity.status === 'revealed' ? 'ready_to_open' : 'waiting'

  // Cálculo simple de coincidencia para tipo prediction al revelar
  const predictionSummary = (() => {
    if (!isStateC || activity.response_type !== 'prediction') return null
    const mine = activity.my_submission?.payload
    const theirs = activity.partner_submission?.payload
    if (mine?.type !== 'prediction' || theirs?.type !== 'prediction') return null

    const norm = (s: string) => s.trim().toLowerCase()
    const iGuessedRight = norm(mine.guessed_partner_answer) === norm(theirs.my_answer)
    const partnerGuessedRight = norm(theirs.guessed_partner_answer) === norm(mine.my_answer)
    const score = (iGuessedRight ? 1 : 0) + (partnerGuessedRight ? 1 : 0)

    return { score, iGuessedRight, partnerGuessedRight }
  })()

  const handleSubmitActivity = async (data: {
    content?: string
    payload?: Parameters<typeof submitAnswer>[0]['payload']
    media?: Parameters<typeof submitAnswer>[0]['media']
  }) => {
    const anchor = computeAnchorFromButton(submitButtonRef.current)
    const startedAt = Date.now()
    setSealingPhase('loading')

    try {
      await submitAnswer({
        activityId: activity.id,
        content: data.content,
        payload: data.payload,
        media: data.media,
      })

      if (shouldReduceMotion || typeof document === 'undefined') {
        setSealingPhase('idle')
        setIsSealRevealed(true)
        return
      }

      const elapsed = Date.now() - startedAt
      if (elapsed < SEAL_MIN_SHIMMER_MS) {
        await new Promise((resolve) => setTimeout(resolve, SEAL_MIN_SHIMMER_MS - elapsed))
      }

      setBurstAnchor(anchor)
      setIsSealRevealed(false)
      setSealingPhase('morphing')
    } catch {
      setSealingPhase('idle')
      setBurstAnchor(null)
      setIsSealRevealed(true)
    }
  }

  const showBurstPortal =
    typeof document !== 'undefined' && burstAnchor !== null && isMorphingToEnvelope

  return (
    <div className="w-full space-y-4">
      <LiquidCrystalCard radius={34} frosted={isEnvelopeMode} className="w-full text-left">
        <AnimatedHeight>
          <div className={isEnvelopeMode ? 'p-0' : 'p-5 sm:p-6'}>
            <AnimatePresence mode="wait" initial={false}>
              {isEnvelopeMode ? (
                <motion.div
                  key="envelope"
                  initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.3, delay: shouldReduceMotion ? 0 : 0.18 }}
                >
                  <SealedEnvelopeCard
                    mode={envelopeMode}
                    partnerName={partnerName}
                    sealSlotRef={sealSlotRef}
                    isSealVisible={isSealRevealed}
                    onOpen={() => setHasTappedReveal(true)}
                    onLockedTap={handleLockedTap}
                    lockedHintVisible={lockedHintVisible}
                    shakeTick={shakeTick}
                  />
                </motion.div>
              ) : (
                <motion.section
                  key="content"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: shouldReduceMotion ? 0 : 0.2 }}
                  className="space-y-5"
                >
                  {/* Encabezado: Categoría + Fecha */}
                  <div className="flex items-center justify-between gap-2">
                    <CategoryBadge category={activity.category} occasion={activity.occasion} />
                    <span className="font-ui-soft text-[11px] font-medium text-[var(--brand-text-muted)]/70">
                      {activity.logical_date}
                    </span>
                  </div>

                  {/* Prompt del día */}
                  <h2 className="font-brand-tagline text-[22px] sm:text-[24px] font-bold tracking-[-0.02em] text-[var(--brand-text)] leading-[1.25]">
                    {activity.prompt}
                  </h2>

                  {/* ESTADO A: Pendiente de responder */}
                  {isStateA && (
                    <div className="space-y-4">
                      {activity.partner_completed && (
                        <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-[var(--brand-blush)]/65 border border-white/85 text-xs text-[var(--brand-text)] font-ui-soft">
                          <Sparkles className="w-3.5 h-3.5 shrink-0 text-[var(--brand-magenta)]" />
                          <span>
                            <strong>{partnerName}</strong> ya respondió. Responde tú para abrir el
                            sobre juntos.
                          </span>
                        </div>
                      )}

                      <ActivityInputs
                        responseType={activity.response_type}
                        promptConfig={activity.prompt_config}
                        isSubmitting={isSubmitting || isHoldingFormWhileSending}
                        submitButtonRef={submitButtonRef}
                        onSubmit={handleSubmitActivity}
                      />

                      {submitError && (
                        <p className="text-xs font-medium text-rose-700">
                          {submitError instanceof Error
                            ? submitError.message
                            : 'Error al enviar respuesta'}
                        </p>
                      )}
                    </div>
                  )}

                  {/* ESTADO C abierto: ambas respuestas reveladas */}
                  {isStateC && isRevealedOpen && (
                    <motion.div
                      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: shouldReduceMotion ? 0.15 : 0.35, ease: 'easeOut' }}
                      className="space-y-3"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Sobre abierto · Respuestas reveladas</span>
                      </div>

                      {predictionSummary && (
                        <div className="rounded-2xl border border-white/85 bg-[var(--brand-blush)]/65 px-3.5 py-2.5 text-xs text-[var(--brand-text)] font-ui-soft">
                          Puntaje de sincronía: <strong>{predictionSummary.score} / 2</strong>{' '}
                          aciertos
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-3">
                        <SubmissionPreview
                          label="Tú"
                          submission={activity.my_submission}
                          accentColor={meta.color}
                        />
                        <SubmissionPreview
                          label={partnerName}
                          submission={activity.partner_submission}
                          accentColor={meta.color}
                        />
                      </div>
                    </motion.div>
                  )}
                </motion.section>
              )}
            </AnimatePresence>
          </div>
        </AnimatedHeight>
      </LiquidCrystalCard>

      {/* Invitación a activar avisos: debajo del sobre, solo mientras se espera a la pareja */}
      {isEnvelopeMode && envelopeMode === 'waiting' && waitingFooterSlot}

      {showBurstPortal &&
        burstAnchor &&
        createPortal(
          <div
            className="fixed inset-0 z-50 pointer-events-none overflow-hidden select-none"
            role="status"
            aria-live="polite"
            aria-label="Sellando respuesta en el sobre"
          >
            <LiquidChromeBurstCanvas
              anchor={burstAnchor}
              mode="button_morph_heart"
              getDockTarget={getDockTarget}
              onPopStart={handlePopStart}
              onDockArrive={handleDockArrive}
              onBurstComplete={handleBurstComplete}
              onFallback={handleWebGLFallback}
            />
          </div>,
          document.body
        )}
    </div>
  )
}
