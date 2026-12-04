import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { BookHeart, CalendarHeart, ChevronLeft, ChevronRight, Loader2, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { ActivityCalendarDay } from '../../../../shared'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import { CrystalPillButton, GlassPanel } from '../../../components/ui'
import { useCouple } from '../../couple/hooks/useCouple'
import { useActivityCalendar } from '../hooks/useActivityCalendar'
import {
  WEEKDAY_LABELS,
  buildCalendarCells,
  formatMonthTitle,
  formatShortDateEs,
  getCurrentLocalMonth,
  getTodayLocalDate,
  shiftMonth,
} from '../utils/calendar-utils'
import { MemoryDetailCard } from './MemoryDetailCard'

export function MomentsCalendar() {
  const { partner } = useCouple()
  const partnerName = partner?.display_name || 'Tu pareja'

  const currentMonth = useMemo(() => getCurrentLocalMonth(), [])
  const todayDate = useMemo(() => getTodayLocalDate(), [])

  const [visibleMonth, setVisibleMonth] = useState<string>(currentMonth)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)

  const { days, firstRevealedDate, latestRevealedDate, isLoading, isFetching, error, refetch } =
    useActivityCalendar(visibleMonth)

  const cells = useMemo(() => buildCalendarCells(visibleMonth), [visibleMonth])

  const dayByDate = useMemo(() => {
    const map = new Map<string, ActivityCalendarDay>()
    for (const d of days) {
      map.set(d.logical_date, d)
    }
    return map
  }, [days])

  const selectedDay = selectedDate ? (dayByDate.get(selectedDate) ?? null) : null
  const selectedIndex = selectedDay ? days.findIndex((d) => d.id === selectedDay.id) : -1

  const canGoNextMonth = visibleMonth < currentMonth
  const earliestMonth = firstRevealedDate ? firstRevealedDate.slice(0, 7) : null
  const canGoPrevMonth = !earliestMonth || visibleMonth > earliestMonth

  const handleChangeMonth = (delta: number) => {
    setVisibleMonth((prev) => shiftMonth(prev, delta))
    setSelectedDate(null)
  }

  const handleJumpToLatest = () => {
    if (!latestRevealedDate) return
    const targetMonth = latestRevealedDate.slice(0, 7)
    setVisibleMonth(targetMonth)
    setSelectedDate(latestRevealedDate)
  }

  const handleSelectDay = (day: ActivityCalendarDay) => {
    setSelectedDate((prev) => (prev === day.logical_date ? null : day.logical_date))
  }

  const handlePrevMemory = () => {
    if (selectedIndex > 0) {
      setSelectedDate(days[selectedIndex - 1].logical_date)
    }
  }

  const handleNextMemory = () => {
    if (selectedIndex >= 0 && selectedIndex < days.length - 1) {
      setSelectedDate(days[selectedIndex + 1].logical_date)
    }
  }

  const hasAnyMemoriesEver = Boolean(latestRevealedDate)

  return (
    <section className="w-full space-y-3.5 text-left">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <BookHeart className="w-4 h-4 text-[var(--brand-magenta)]" />
          <h3 className="font-brand-tagline text-[15px] font-bold tracking-[-0.01em] text-[var(--brand-text)]">
            Recuerdos revelados
          </h3>
        </div>

        {days.length > 0 && (
          <span className="glass-chip px-2.5 py-0.5 rounded-full text-[11px] font-ui-soft font-medium text-[var(--brand-text-muted)]">
            {days.length} {days.length === 1 ? 'recuerdo' : 'recuerdos'}
          </span>
        )}
      </div>

      <GlassPanel radius={30} padding="md" className="space-y-4">
        {/* Header de navegación mensual */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label="Mes anterior"
            disabled={!canGoPrevMonth}
            onClick={() => handleChangeMonth(-1)}
            className="glass-chip w-9 h-9 rounded-full inline-flex items-center justify-center text-[var(--brand-text)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer active:scale-95 transition-transform"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2">
            <span className="font-brand-tagline text-[16px] font-bold tracking-[-0.01em] text-[var(--brand-text)]">
              {formatMonthTitle(visibleMonth)}
            </span>
            {isFetching && (
              <Loader2
                aria-label="Actualizando mes"
                className="w-3.5 h-3.5 animate-spin text-[var(--brand-magenta)]"
              />
            )}
          </div>

          <button
            type="button"
            aria-label="Mes siguiente"
            disabled={!canGoNextMonth}
            onClick={() => handleChangeMonth(1)}
            className="glass-chip w-9 h-9 rounded-full inline-flex items-center justify-center text-[var(--brand-text)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer active:scale-95 transition-transform"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Cabecera de días de la semana (L - D) */}
        <div className="grid grid-cols-7 gap-1 text-center" aria-hidden="true">
          {WEEKDAY_LABELS.map((label) => (
            <span
              key={label}
              className="text-[11px] font-ui-soft font-semibold uppercase tracking-wide text-[var(--brand-text-muted)]/60 py-1"
            >
              {label}
            </span>
          ))}
        </div>

        {/* Grilla mensual */}
        {error ? (
          <div className="py-5 text-center space-y-2.5">
            <p className="text-xs font-ui-soft text-rose-600">
              No se pudo cargar el calendario de recuerdos.
            </p>
            <CrystalPillButton variant="compact" onClick={() => void refetch()}>
              Reintentar
            </CrystalPillButton>
          </div>
        ) : (
          <div
            role="grid"
            aria-label={`Calendario de ${formatMonthTitle(visibleMonth)}`}
            className="grid grid-cols-7 gap-y-2 gap-x-1 place-items-center"
          >
            {cells.map((cell) => {
              if (!cell.date || cell.dayNumber === null) {
                return <div key={cell.key} className="w-9 h-9" aria-hidden="true" />
              }

              const revealed = dayByDate.get(cell.date)
              const isSelected = Boolean(revealed && selectedDate === cell.date)
              const isToday = cell.date === todayDate

              if (revealed) {
                return (
                  <button
                    key={cell.key}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`Ver recuerdo del ${formatShortDateEs(cell.date)}`}
                    onClick={() => handleSelectDay(revealed)}
                    className={clsx(
                      'relative w-9 h-9 rounded-full overflow-hidden inline-flex items-center justify-center text-xs font-ui-soft font-bold text-white select-none transition-transform duration-150 cursor-pointer active:scale-95',
                      'chrome-orb-day',
                      isSelected && 'chrome-orb-day-selected scale-[1.07]'
                    )}
                  >
                    <img
                      src={lazusChromeButton}
                      alt=""
                      aria-hidden="true"
                      decoding="async"
                      className="absolute inset-0 w-full h-full object-cover opacity-90 pointer-events-none select-none"
                    />
                    <span className="relative z-10 drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]">
                      {cell.dayNumber}
                    </span>
                  </button>
                )
              }

              return (
                <div
                  key={cell.key}
                  aria-label={isToday ? `Hoy, ${formatShortDateEs(cell.date)}` : undefined}
                  className={clsx(
                    'w-9 h-9 rounded-full inline-flex items-center justify-center text-xs font-ui-soft select-none',
                    isToday
                      ? 'border border-[var(--brand-magenta)]/45 bg-[var(--brand-blush)]/50 text-[var(--brand-magenta)] font-semibold'
                      : 'text-[var(--brand-text-muted)]/55 font-medium'
                  )}
                >
                  {cell.dayNumber}
                </div>
              )
            })}
          </div>
        )}

        {/* Pie contextual del calendario */}
        {!error && (
          <div className="pt-2 border-t border-white/65">
            {isLoading && days.length === 0 ? (
              <p className="text-center text-xs font-ui-soft text-[var(--brand-text-muted)]/75 py-1">
                Cargando calendario...
              </p>
            ) : !hasAnyMemoriesEver ? (
              <div className="text-center space-y-1 py-1">
                <p className="font-brand-tagline text-xs font-semibold text-[var(--brand-text)]">
                  Aún no hay recuerdos revelados
                </p>
                <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/80 leading-relaxed">
                  Cuando ambos completen su primer reto diario, este calendario empezará a
                  iluminarse.
                </p>
              </div>
            ) : days.length === 0 ? (
              <div className="flex flex-col items-center gap-2.5 py-1 text-center">
                <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/85">
                  Sin recuerdos revelados en este mes.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {firstRevealedDate && (
                    <span className="glass-chip inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-ui-soft text-[var(--brand-text-muted)]">
                      <CalendarHeart className="w-3 h-3 text-[var(--brand-magenta)]" />
                      <span>Primer recuerdo: {formatShortDateEs(firstRevealedDate)}</span>
                    </span>
                  )}
                  <CrystalPillButton
                    variant="compact"
                    onClick={handleJumpToLatest}
                    icon={<Sparkles className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />}
                  >
                    Ir al último recuerdo
                  </CrystalPillButton>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-ui-soft text-[var(--brand-text-muted)]/80">
                <span>
                  {selectedDay
                    ? `Viendo ${formatShortDateEs(selectedDay.logical_date)}`
                    : 'Toca un círculo cromado para revivir ese recuerdo'}
                </span>
                {firstRevealedDate && (
                  <span className="text-[var(--brand-text-muted)]/70">
                    Primer recuerdo: {formatShortDateEs(firstRevealedDate)}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </GlassPanel>

      {/* Detalle bajo demanda (solo se consulta /results cuando hay un día seleccionado) */}
      <AnimatePresence mode="wait">
        {selectedDay && (
          <motion.div
            key={selectedDay.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <MemoryDetailCard
              day={selectedDay}
              partnerName={partnerName}
              hasPrev={selectedIndex > 0}
              hasNext={selectedIndex >= 0 && selectedIndex < days.length - 1}
              onPrev={handlePrevMemory}
              onNext={handleNextMemory}
              onClose={() => setSelectedDate(null)}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
