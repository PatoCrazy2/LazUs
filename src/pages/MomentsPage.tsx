import { useNavigate, useSearch } from '@tanstack/react-router'
import clsx from 'clsx'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { BookHeart, Images, Sparkles } from 'lucide-react'
import { useRef } from 'react'
import { useAppShell } from '../components/layout/AppShellContext'
import { ChromeButton, GlassPanel } from '../components/ui'
import { MomentsCalendar } from '../features/activities/components'
import { useCouple } from '../features/couple/hooks/useCouple'
import { MomentsGallery } from '../features/media'
import type { MomentsTab } from '../router'

export function MomentsPage() {
  const { partner } = useCouple()
  const { openPairingModal } = useAppShell()
  const { tab, month } = useSearch({ strict: false }) as { tab?: MomentsTab; month?: string }
  const navigate = useNavigate()
  const shouldReduceMotion = useReducedMotion()
  const lastMonthRef = useRef<string | undefined>(month)
  const lastBaseTabRef = useRef<'history' | 'album'>('history')

  const isLazUsMode = tab === 'lazus'
  if (tab === 'album' || tab === 'history') {
    lastBaseTabRef.current = tab
  }
  const activeTab: 'history' | 'album' =
    tab === 'album' ? 'album' : isLazUsMode ? lastBaseTabRef.current : 'history'

  const setActiveTab = (next: 'history' | 'album') => {
    lastBaseTabRef.current = next
    void navigate({
      to: '/moments',
      search: next === 'history' ? {} : { tab: 'album' },
      replace: true,
    })
  }

  const openLazUsMode = () => {
    const rememberedMonth = month ?? lastMonthRef.current
    if (month) {
      lastMonthRef.current = month
    }
    void navigate({
      to: '/moments',
      search: rememberedMonth ? { tab: 'lazus', month: rememberedMonth } : { tab: 'lazus' },
    })
  }

  const closeLazUsMode = () => {
    const targetTab = lastBaseTabRef.current
    void navigate({
      to: '/moments',
      search: targetTab === 'history' ? {} : { tab: 'album' },
      replace: true,
    })
  }

  const handleSelectMonth = (nextMonth: string) => {
    lastMonthRef.current = nextMonth
    void navigate({
      to: '/moments',
      search: { tab: 'lazus', month: nextMonth },
      replace: true,
    })
  }

  if (!partner) {
    return (
      <div className="w-full flex-1 flex flex-col justify-center">
        <GlassPanel radius={32} padding="lg" className="w-full text-center space-y-5 my-auto">
          <div className="space-y-2">
            <h1 className="font-brand-tagline text-[22px] font-bold tracking-[-0.02em] text-[var(--brand-text)]">
              Sus recuerdos vivirán aquí
            </h1>
            <p className="font-ui-soft text-sm leading-relaxed text-[var(--brand-text-muted)]/85">
              Vincula a tu pareja para empezar a guardar sus retos revelados, su álbum semanal y su
              mural LazUs.
            </p>
          </div>
          <ChromeButton onClick={openPairingModal}>Vincular pareja ahora</ChromeButton>
        </GlassPanel>
      </div>
    )
  }

  return (
    <div className="w-full space-y-3.5 text-left">
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-3 px-1">
          <h1 className="font-brand-tagline text-[24px] font-bold tracking-[-0.02em] leading-tight text-[var(--brand-text)] truncate">
            Nuestros momentos
          </h1>

          <ChromeButton
            type="button"
            size="sm"
            fullWidth={false}
            onClick={openLazUsMode}
            icon={<Sparkles className="w-3.5 h-3.5 shrink-0" />}
            aria-label="Abrir Modo LazUs"
            className="!h-[34px] !px-3.5 !text-xs shrink-0"
          >
            LazUs
          </ChromeButton>
        </div>

        <div
          role="tablist"
          aria-label="Secciones de Nuestros momentos"
          className="glass-chip rounded-full p-1 grid grid-cols-2 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={clsx(
              'inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-full text-xs font-ui-soft transition-all cursor-pointer',
              activeTab === 'history'
                ? 'bg-[var(--brand-blush)]/90 text-[var(--brand-magenta)] font-semibold shadow-2xs'
                : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)] font-medium'
            )}
          >
            <BookHeart className="w-3.5 h-3.5 shrink-0" />
            <span>Recuerdos</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'album'}
            onClick={() => setActiveTab('album')}
            className={clsx(
              'inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-full text-xs font-ui-soft transition-all cursor-pointer',
              activeTab === 'album'
                ? 'bg-[var(--brand-blush)]/90 text-[var(--brand-magenta)] font-semibold shadow-2xs'
                : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)] font-medium'
            )}
          >
            <Images className="w-3.5 h-3.5 shrink-0" />
            <span>Álbum</span>
          </button>
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeTab}
          initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
          transition={{ duration: shouldReduceMotion ? 0 : 0.18, ease: 'easeOut' }}
        >
          {activeTab === 'history' ? (
            <MomentsCalendar />
          ) : (
            <MomentsGallery mode="weekly" />
          )}
        </motion.div>
      </AnimatePresence>

      {isLazUsMode && (
        <div className="pt-2">
          <MomentsGallery
            mode="monthly"
            selectedMonthKey={month ?? null}
            onSelectMonthKey={handleSelectMonth}
          />
          <button type="button" onClick={closeLazUsMode} className="sr-only">
            Salir de Modo LazUs
          </button>
        </div>
      )}
    </div>
  )
}
