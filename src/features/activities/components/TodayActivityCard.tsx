import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, Clock, Eye, Heart, Lock, Sparkles } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { ACTIVITY_CATEGORY_META } from '../../../../shared'
import {
  ChromeButton,
  CrystalPillButton,
  CrystalTile,
  GlassPanel,
  LiquidCrystalCard,
} from '../../../components/ui'
import { useCouple } from '../../couple/hooks/useCouple'
import { useTodayActivity } from '../hooks/useTodayActivity'
import { ActivityInputs } from './ActivityInputs'
import { CategoryBadge } from './CategoryBadge'
import { SubmissionPreview } from './SubmissionPreview'

export interface TodayActivityCardProps {
  autoReveal?: boolean
  onSendQuickAffection?: () => void
  isSendingAffection?: boolean
  waitingFooterSlot?: ReactNode
}

export function TodayActivityCard({
  autoReveal = false,
  onSendQuickAffection,
  isSendingAffection = false,
  waitingFooterSlot,
}: TodayActivityCardProps = {}) {
  const { partner } = useCouple()
  const { activity, isLoading, error, submitAnswer, isSubmitting, submitError } = useTodayActivity()
  const [hasTappedReveal, setHasTappedReveal] = useState(false)
  const isRevealedOpen = hasTappedReveal || autoReveal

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

  const isStateA = !activity.my_submission && activity.status === 'pending'
  const isStateB = Boolean(activity.my_submission) && activity.status === 'pending'
  const isStateC = activity.status === 'revealed'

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

  return (
    <LiquidCrystalCard radius={34} className="w-full p-5 sm:p-6 text-left">
      <section className="space-y-5">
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
                  <strong>{partnerName}</strong> ya respondió. Responde tú para revelar ambas.
                </span>
              </div>
            )}

            <ActivityInputs
              responseType={activity.response_type}
              promptConfig={activity.prompt_config}
              isSubmitting={isSubmitting}
              onSubmit={async ({ content, payload, media }) => {
                await submitAnswer({
                  activityId: activity.id,
                  content,
                  payload,
                  media,
                })
              }}
            />

            {submitError && (
              <p className="text-xs font-medium text-rose-700">
                {submitError instanceof Error ? submitError.message : 'Error al enviar respuesta'}
              </p>
            )}
          </div>
        )}

        {/* ESTADO B: Respuesta sellada, esperando a la pareja */}
        {isStateB && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            <div className="rounded-2xl border border-white/85 bg-white/65 backdrop-blur-sm p-4 flex items-start gap-3">
              <CrystalTile size="sm">
                <Clock className="w-4 h-4 text-[var(--brand-text)]" />
              </CrystalTile>
              <div className="space-y-0.5">
                <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
                  Respuesta guardada ❤️
                </p>
                <p className="font-ui-soft text-xs leading-relaxed text-[var(--brand-text-muted)]/85">
                  Estamos esperando a <strong className="text-[var(--brand-text)]">{partnerName}</strong>.
                  Cuando ambos terminen, podrán descubrir sus respuestas.
                </p>
              </div>
            </div>

            <SubmissionPreview
              label="Tu respuesta sellada"
              submission={activity.my_submission}
              accentColor={meta.color}
            />

            {onSendQuickAffection && (
              <CrystalPillButton
                fullWidth
                onClick={onSendQuickAffection}
                disabled={isSendingAffection}
                icon={
                  <Heart className="w-4 h-4 text-[var(--brand-magenta)] fill-[var(--brand-magenta)] shrink-0" />
                }
              >
                Enviar toque de afecto a {partnerName}
              </CrystalPillButton>
            )}

            {waitingFooterSlot}
          </motion.div>
        )}

        {/* ESTADO C: Ambos respondieron -> Botón "Tocar para revelar" o Vista Revelada */}
        {isStateC && (
          <AnimatePresence mode="wait">
            {!isRevealedOpen ? (
              <motion.div
                key="reveal-gate"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                className="rounded-2xl border border-white/85 bg-white/55 backdrop-blur-sm p-6 text-center space-y-4"
              >
                <CrystalTile size="lg" className="mx-auto">
                  <Lock className="w-7 h-7" style={{ color: meta.color }} />
                </CrystalTile>

                <div className="space-y-1">
                  <p className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
                    ¡Ambos completaron el reto de hoy!
                  </p>
                  <p className="font-ui-soft text-xs text-[var(--brand-text-muted)]/85">
                    Sus respuestas están listas para descubrirse juntas.
                  </p>
                </div>

                <ChromeButton
                  onClick={() => setHasTappedReveal(true)}
                  icon={<Eye className="w-4 h-4 shrink-0" />}
                >
                  Tocar para revelar
                </ChromeButton>
              </motion.div>
            ) : (
              <motion.div
                key="revealed-content"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                className="space-y-3"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Respuestas reveladas</span>
                </div>

                {predictionSummary && (
                  <div className="rounded-2xl border border-white/85 bg-[var(--brand-blush)]/65 px-3.5 py-2.5 text-xs text-[var(--brand-text)] font-ui-soft">
                    Puntaje de sincronía: <strong>{predictionSummary.score} / 2</strong> aciertos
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
          </AnimatePresence>
        )}
      </section>
    </LiquidCrystalCard>
  )
}
