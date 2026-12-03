import { BookHeart } from 'lucide-react'
import { ACTIVITY_CATEGORY_META } from '../../../../shared'
import { GlassPanel } from '../../../components/ui'
import { useCouple } from '../../couple/hooks/useCouple'
import { useActivityHistory } from '../hooks/useActivityHistory'
import { CategoryBadge } from './CategoryBadge'
import { SubmissionPreview } from './SubmissionPreview'

export function ActivityHistoryList() {
  const { partner } = useCouple()
  const { items, isLoading } = useActivityHistory()
  const partnerName = partner?.display_name || 'Tu pareja'

  return (
    <section className="w-full space-y-3 text-left">
      <div className="flex items-center gap-2 px-1">
        <BookHeart className="w-4 h-4 text-[var(--brand-magenta)]" />
        <h3 className="font-brand-tagline text-[15px] font-bold tracking-[-0.01em] text-[var(--brand-text)]">
          Recuerdos revelados
        </h3>
      </div>

      {isLoading ? (
        <GlassPanel
          radius={26}
          padding="md"
          className="text-xs font-ui-soft text-[var(--brand-text-muted)]/75"
        >
          Cargando historial...
        </GlassPanel>
      ) : items.length === 0 ? (
        <GlassPanel radius={26} padding="md" className="text-center space-y-1">
          <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
            Aún no hay recuerdos revelados
          </p>
          <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80">
            Cuando ambos completen su primer reto diario, aparecerá guardado aquí.
          </p>
        </GlassPanel>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const meta =
              ACTIVITY_CATEGORY_META[item.category] ?? ACTIVITY_CATEGORY_META.getting_to_know
            return (
              <GlassPanel
                key={item.id}
                as="article"
                radius={28}
                padding="md"
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <CategoryBadge category={item.category} occasion={item.occasion} />
                  <span className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/70">
                    {item.logical_date}
                  </span>
                </div>

                <p className="font-brand-tagline text-[15px] font-semibold text-[var(--brand-text)] leading-snug">
                  {item.prompt}
                </p>

                <div className="grid grid-cols-1 gap-2.5">
                  <SubmissionPreview
                    label="Tú"
                    submission={item.my_submission}
                    accentColor={meta.color}
                  />
                  <SubmissionPreview
                    label={partnerName}
                    submission={item.partner_submission}
                    accentColor={meta.color}
                  />
                </div>
              </GlassPanel>
            )
          })}
        </div>
      )}
    </section>
  )
}
