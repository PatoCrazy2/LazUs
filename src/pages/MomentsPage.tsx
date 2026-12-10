import { useNavigate, useSearch } from '@tanstack/react-router'
import clsx from 'clsx'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { BookHeart, Images, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useAppShell } from '../components/layout/AppShellContext'
import { TabCascadeContainer, TabCascadeItem } from '../components/layout/TabCascade'
import {
  ChromeButton,
  GlassPanel,
  LiquidChromeBurstCanvas,
  type LiquidChromeAnchor,
} from '../components/ui'
import { MomentsCalendar } from '../features/activities/components'
import { useCouple } from '../features/couple/hooks/useCouple'
import { LazUsModeOverlay, MomentsGallery } from '../features/media'
import type { MomentsTab } from '../router'

export function MomentsPage() {
  const { partner } = useCouple()
  const { openPairingModal, setBottomNavHidden } = useAppShell()
  const { tab, month } = useSearch({ strict: false }) as { tab?: MomentsTab; month?: string }
  const navigate = useNavigate()
  const shouldReduceMotion = useReducedMotion()
  const lastMonthRef = useRef<string | undefined>(month)
  const lastBaseTabRef = useRef<'history' | 'album'>('history')
  const lazusButtonRef = useRef<HTMLButtonElement | null>(null)
  const [morphAnchor, setMorphAnchor] = useState<LiquidChromeAnchor | null>(null)
  const [originPoint, setOriginPoint] = useState<{ x: number; y: number } | null>(null)
  const [isExitingLazUs, setIsExitingLazUs] = useState(false)
  const [absorbPulse, setAbsorbPulse] = useState(0)

  const isLazUsMode = tab === 'lazus'
  const isMorphing = Boolean(morphAnchor)
  const hidePageForTransition = isMorphing || isLazUsMode || isExitingLazUs

  useEffect(() => {
    setBottomNavHidden(hidePageForTransition)
    return () => setBottomNavHidden(false)
  }, [hidePageForTransition, setBottomNavHidden])
  if (tab === 'album' || tab === 'history') {
    lastBaseTabRef.current = tab
  }
  const activeTab: 'history' | 'album' =
    tab === 'album' ? 'album' : isLazUsMode ? lastBaseTabRef.current : 'history'

  const setActiveTab = (next: 'history' | 'album') => {
    if (isMorphing) return
    lastBaseTabRef.current = next
    void navigate({
      to: '/moments',
      search: next === 'history' ? {} : { tab: 'album' },
      replace: true,
    })
  }

  const navigateToLazUs = () => {
    const rememberedMonth = month ?? lastMonthRef.current
    if (month) {
      lastMonthRef.current = month
    }
    void navigate({
      to: '/moments',
      search: rememberedMonth ? { tab: 'lazus', month: rememberedMonth } : { tab: 'lazus' },
    })
  }

  const openLazUsMode = () => {
    if (isMorphing || isLazUsMode) return

    const rect = lazusButtonRef.current?.getBoundingClientRect()
    if (shouldReduceMotion || !rect || rect.width <= 0 || rect.height <= 0) {
      setOriginPoint(null)
      navigateToLazUs()
      return
    }

    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    setOriginPoint({ x: cx, y: cy })
    setMorphAnchor({
      startCenterX: cx,
      startCenterY: cy,
      width: rect.width,
      height: rect.height,
    })
  }

  const closeLazUsMode = () => {
    setMorphAnchor(null)
    if (!shouldReduceMotion) {
      const rect = lazusButtonRef.current?.getBoundingClientRect()
      if (rect && rect.width > 0 && rect.height > 0) {
        setOriginPoint({
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        })
      }
      setIsExitingLazUs(true)
    } else {
      setOriginPoint(null)
    }
    const targetTab = lastBaseTabRef.current
    void navigate({
      to: '/moments',
      search: targetTab === 'history' ? {} : { tab: 'album' },
      replace: true,
    })
  }

  const handleLazUsExitComplete = () => {
    setIsExitingLazUs(false)
    setOriginPoint(null)
    if (!shouldReduceMotion) {
      setAbsorbPulse((n) => n + 1)
    }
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
      <TabCascadeContainer tab="moments" className="w-full flex-1 flex flex-col justify-center">
        <TabCascadeItem>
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
        </TabCascadeItem>
      </TabCascadeContainer>
    )
  }

  return (
    <TabCascadeContainer tab="moments" className="w-full space-y-3.5 text-left">
      <TabCascadeItem>
        <header className="flex items-center gap-2 px-1">
        <h1 className="sr-only">Nuestros momentos</h1>

        <div
          role="tablist"
          aria-label="Secciones de Nuestros momentos"
          className={clsx(
            'glass-chip flex-1 min-w-0 rounded-full p-1 grid grid-cols-2 gap-1 transition-opacity duration-250',
            hidePageForTransition && 'opacity-0 pointer-events-none'
          )}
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

        <motion.div
          key={absorbPulse}
          initial={absorbPulse > 0 && !shouldReduceMotion ? { scale: 0.88 } : false}
          animate={
            absorbPulse > 0 && !shouldReduceMotion
              ? { scale: [0.88, 1.1, 0.98, 1] }
              : { scale: 1 }
          }
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="shrink-0"
        >
          <ChromeButton
            ref={lazusButtonRef}
            type="button"
            size="sm"
            fullWidth={false}
            hiddenForMorph={hidePageForTransition}
            onClick={openLazUsMode}
            icon={<Sparkles className="w-3.5 h-3.5 shrink-0" />}
            aria-label="Abrir Modo LazUs"
            className="!h-[40px] !px-3.5 !text-xs shrink-0"
          >
            LazUs
          </ChromeButton>
        </motion.div>
        </header>
      </TabCascadeItem>

      <TabCascadeItem preserveBackdrop>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: hidePageForTransition ? 0 : 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.22, ease: 'easeOut' }}
            className={hidePageForTransition ? 'pointer-events-none' : undefined}
          >
            {activeTab === 'history' ? (
              <MomentsCalendar />
            ) : (
              <MomentsGallery mode="weekly" />
            )}
          </motion.div>
        </AnimatePresence>
      </TabCascadeItem>

      {morphAnchor && (
        <LiquidChromeBurstCanvas
          anchor={morphAnchor}
          mode="button_morph_in_place"
          className="z-[70]"
          onPopStart={navigateToLazUs}
          onBurstComplete={() => setMorphAnchor(null)}
          onFallback={() => {
            setMorphAnchor(null)
            navigateToLazUs()
          }}
        />
      )}

      <LazUsModeOverlay
        isOpen={isLazUsMode}
        onClose={closeLazUsMode}
        onExitComplete={handleLazUsExitComplete}
        selectedMonthKey={month ?? null}
        onSelectMonthKey={handleSelectMonth}
        originPoint={originPoint}
      />
    </TabCascadeContainer>
  )
}
