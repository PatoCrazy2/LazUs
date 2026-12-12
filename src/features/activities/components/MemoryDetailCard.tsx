import { ChevronLeft, ChevronRight, Loader2, RefreshCw, X } from 'lucide-react'
import { ACTIVITY_CATEGORY_META, type ActivityCalendarDay } from '../../../../shared'
import { CrystalPillButton, GlassPanel } from '../../../components/ui'
import { useActivityDetail } from '../hooks/useActivityDetail'
import { formatShortDateEs } from '../utils/calendar-utils'
import { CategoryBadge } from './CategoryBadge'
import { RevealedSubmissionsPair } from './RevealedSubmissionsPair'

export interface MemoryDetailCardProps {
  day: ActivityCalendarDay
  partnerName: string
  currentPosition?: number
  totalInMonth?: number
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
}

export function MemoryDetailCard({
  day,
  partnerName,
  currentPosition,
  totalInMonth,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
}: MemoryDetailCardProps) {
  const { activity, isLoading, error, refetch } = useActivityDetail(day.id)

  const category = activity?.category ?? day.category
  const occasion = activity?.occasion ?? day.occasion
  const meta = ACTIVITY_CATEGORY_META[category] ?? ACTIVITY_CATEGORY_META.getting_to_know

  return (
    <GlassPanel as="article" radius={28} padding="md" className="space-y-3.5 bg-white/90">
      <div className="flex items-center justify-between gap-2">
        <CategoryBadge category={category} occasion={occasion} />
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/75">
            {formatShortDateEs(day.logical_date)}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar recuerdo"
            className="glass-chip w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--brand-text-muted)] hover:text-[var(--brand-text)] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs font-ui-soft text-[var(--brand-text-muted)]/80">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-magenta)]" />
          <span>Cargando recuerdo...</span>
        </div>
      ) : error || !activity ? (
        <div className="py-4 text-center space-y-2.5">
          <p className="text-xs font-ui-soft text-rose-600">
            No pudimos cargar este recuerdo en este momento.
          </p>
          <CrystalPillButton
            variant="compact"
            onClick={() => void refetch()}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Reintentar
          </CrystalPillButton>
        </div>
      ) : (
        <>
          <p className="font-brand-tagline text-[15px] font-semibold text-[var(--brand-text)] leading-snug">
            {activity.prompt}
          </p>

          <RevealedSubmissionsPair
            responseType={activity.response_type}
            mySubmission={activity.my_submission}
            partnerSubmission={activity.partner_submission ?? null}
            partnerName={partnerName}
            accentColor={meta.color}
          />
        </>
      )}

      {(hasPrev || hasNext) && (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/60">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={onPrev}
            className="glass-chip inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-ui-soft font-medium text-[var(--brand-text)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-opacity"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Anterior</span>
          </button>

          {currentPosition !== undefined && totalInMonth !== undefined && (
            <span className="text-[11px] font-ui-soft font-semibold text-[var(--brand-text-muted)]/80 tabular-nums">
              {currentPosition} / {totalInMonth}
            </span>
          )}

          <button
            type="button"
            disabled={!hasNext}
            onClick={onNext}
            className="glass-chip inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-ui-soft font-medium text-[var(--brand-text)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-opacity"
          >
            <span>Siguiente</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </GlassPanel>
  )
}
