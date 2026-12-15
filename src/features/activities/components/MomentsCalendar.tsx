import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarHeart, ChevronDown, ChevronLeft, ChevronRight, Loader2, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ActivityCalendarDay } from '../../../../shared'
import { CrystalPillButton, GlassPanel, VolumetricChromeHeart } from '../../../components/ui'
import { useLockBodyScroll } from '../../../hooks/useLockBodyScroll'
import { extractFirstName } from '../../../lib/displayName'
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
  const partnerName = extractFirstName(partner?.display_name, 'Tu pareja')

  const currentMonth = useMemo(() => getCurrentLocalMonth(), [])
  const todayDate = useMemo(() => getTodayLocalDate(), [])

  const [visibleMonth, setVisibleMonth] = useState<string>(currentMonth)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [canScrollModalDown, setCanScrollModalDown] = useState(false)
  const modalScrollRef = useRef<HTMLDivElement | null>(null)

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

  useLockBodyScroll(Boolean(selectedDay))

  useEffect(() => {
    if (!selectedDay) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedDate(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedDay])

  useEffect(() => {
    const el = modalScrollRef.current
    if (!selectedDay || !el) {
      setCanScrollModalDown(false)
      return
    }

    const updateScrollCue = () => {
      setCanScrollModalDown(el.scrollHeight - el.clientHeight - el.scrollTop > 12)
    }

    updateScrollCue()
    el.addEventListener('scroll', updateScrollCue, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollCue) : null
    ro?.observe(el)

    return () => {
      el.removeEventListener('scroll', updateScrollCue)
      ro?.disconnect()
    }
  }, [selectedDay])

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

  const handleJumpToCurrentMonth = () => {
    setVisibleMonth(currentMonth)
    setSelectedDate(null)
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
    <section className="w-full space-y-3 text-left" aria-labelledby="moments-calendar-heading">
      <h2 id="moments-calendar-heading" className="sr-only">
        Recuerdos revelados
      </h2>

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

          <div className="flex flex-col items-center gap-0.5">
            <div className="flex items-center gap-1.5">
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
            <div className="flex items-center gap-2">
              {days.length > 0 && (
                <span className="text-[11px] font-ui-soft font-medium text-[var(--brand-text-muted)]/80">
                  {days.length} {days.length === 1 ? 'recuerdo revelado' : 'recuerdos revelados'}
                </span>
              )}
              {visibleMonth !== currentMonth && (
                <button
                  type="button"
                  onClick={handleJumpToCurrentMonth}
                  className="text-[10px] font-ui-soft font-semibold text-[var(--brand-magenta)] bg-[var(--brand-blush)]/85 hover:bg-[var(--brand-blush)] px-2 py-0.5 rounded-full transition-colors cursor-pointer"
                >
                  Hoy
                </button>
              )}
            </div>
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
            className="grid grid-cols-7 gap-y-1.5 gap-x-0.5 sm:gap-y-2 sm:gap-x-1 place-items-center"
          >
            {cells.map((cell) => {
              if (!cell.date || cell.dayNumber === null) {
                return <div key={cell.key} className="w-10 h-10 sm:w-11 sm:h-11" aria-hidden="true" />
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
                      'relative w-10 h-10 sm:w-11 sm:h-11 inline-flex items-center justify-center text-xs font-ui-soft font-bold text-white select-none transition-transform duration-150 cursor-pointer active:scale-95',
                      isSelected &&
                        'scale-[1.12] drop-shadow-[0_0_12px_rgba(255,46,147,0.75)]'
                    )}
                  >
                    <VolumetricChromeHeart
                      size={42}
                      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none select-none"
                    />
                    <span className="relative z-10 -translate-y-[1.5px] drop-shadow-[0_1px_2.5px_rgba(0,0,0,0.72)]">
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
                    'w-9 h-9 sm:w-10 sm:h-10 rounded-full inline-flex items-center justify-center text-xs font-ui-soft select-none transition-colors',
                    isToday
                      ? 'border border-[var(--brand-magenta)]/45 bg-[var(--brand-blush)]/75 text-[var(--brand-magenta)] font-semibold'
                      : 'text-[var(--brand-text-muted)]/55 font-medium hover:bg-[var(--brand-blush)]/55 hover:text-[var(--brand-magenta)]'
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
                    : 'Toca un corazón cromado para revivir ese recuerdo'}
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

      {/* Detalle bajo demanda sobre el calendario (solo se consulta /results cuando hay un día seleccionado) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {selectedDay && (
              <motion.div
                key="memory-detail-overlay"
                role="dialog"
                aria-modal="true"
                aria-label={`Recuerdo del ${formatShortDateEs(selectedDay.logical_date)}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                onClick={() => setSelectedDate(null)}
                className="fixed inset-0 z-40 flex items-center justify-center p-5 bg-[var(--brand-text)]/20 backdrop-blur-xs"
              >
                <motion.div
                  ref={modalScrollRef}
                  key={selectedDay.id}
                  initial={{ opacity: 0, scale: 0.95, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 6 }}
                  transition={{ duration: 0.2, ease: 'easeOut' }}
                  onClick={(e) => e.stopPropagation()}
                  className="relative w-full max-w-md max-h-[82dvh] overflow-y-auto no-scrollbar rounded-[28px]"
                >
                  <MemoryDetailCard
                    day={selectedDay}
                    partnerName={partnerName}
                    currentPosition={selectedIndex >= 0 ? selectedIndex + 1 : undefined}
                    totalInMonth={days.length > 0 ? days.length : undefined}
                    hasPrev={selectedIndex > 0}
                    hasNext={selectedIndex >= 0 && selectedIndex < days.length - 1}
                    onPrev={handlePrevMemory}
                    onNext={handleNextMemory}
                    onClose={() => setSelectedDate(null)}
                  />
                  {canScrollModalDown && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none sticky bottom-0 inset-x-0 flex justify-center pb-2 pt-5 bg-gradient-to-t from-white/95 via-white/70 to-transparent"
                    >
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/90 border border-white px-2.5 py-0.5 text-[10px] font-ui-soft font-semibold text-[var(--brand-magenta)] shadow-xs">
                        <ChevronDown className="w-3 h-3" />
                        <span>Desliza para ver más</span>
                      </span>
                    </div>
                  )}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </section>
  )
}
