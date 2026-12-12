import { useNavigate, useSearch } from '@tanstack/react-router'
import clsx from 'clsx'
import { motion, useReducedMotion } from 'framer-motion'
import { Sparkles } from 'lucide-react'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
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
import type { MomentsTab } from '../router'

const LazyLazUsModeOverlay = lazy(() =>
  import('../features/media/mural-overlay').then((m) => ({
    default: m.LazUsModeOverlay,
  }))
)

export function MomentsPage() {
  const { partner } = useCouple()
  const { openPairingModal, setBottomNavHidden } = useAppShell()
  const { tab, month } = useSearch({ strict: false }) as { tab?: MomentsTab; month?: string }
  const navigate = useNavigate()
  const shouldReduceMotion = useReducedMotion()
  const lastMonthRef = useRef<string | undefined>(month)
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
    void navigate({
      to: '/moments',
      search: {},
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
                Vincula a tu pareja para empezar a guardar sus retos revelados y su mural LazUs del
                mes.
              </p>
            </div>
            <ChromeButton onClick={openPairingModal}>Vincular pareja ahora</ChromeButton>
          </GlassPanel>
        </TabCascadeItem>
      </TabCascadeContainer>
    )
  }

  return (
    <TabCascadeContainer tab="moments" className="w-full space-y-4 text-left">
      <h1 className="sr-only">Nuestros momentos</h1>

      <TabCascadeItem preserveBackdrop>
        <div
          className={clsx(
            'transition-opacity duration-250',
            hidePageForTransition && 'opacity-0 pointer-events-none'
          )}
        >
          <MomentsCalendar />
        </div>
      </TabCascadeItem>

      {/* Zona del pulgar: botón cromado LazUs para abrir el Mural Mensual */}
      <TabCascadeItem>
        <div
          className={clsx(
            'pt-1 pb-2 flex justify-center transition-opacity duration-250',
            hidePageForTransition && 'opacity-0 pointer-events-none'
          )}
        >
          <motion.div
            key={absorbPulse}
            initial={absorbPulse > 0 && !shouldReduceMotion ? { scale: 0.88 } : false}
            animate={
              absorbPulse > 0 && !shouldReduceMotion
                ? { scale: [0.88, 1.1, 0.98, 1] }
                : { scale: 1 }
            }
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-[260px]"
          >
            <ChromeButton
              ref={lazusButtonRef}
              type="button"
              size="md"
              fullWidth
              hiddenForMorph={hidePageForTransition}
              onClick={openLazUsMode}
              icon={<Sparkles className="w-4 h-4 shrink-0" />}
              aria-label="Abrir Modo LazUs"
            >
              LazUs
            </ChromeButton>
          </motion.div>
        </div>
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

      {(isMorphing || isLazUsMode || isExitingLazUs) && (
        <Suspense fallback={null}>
          <LazyLazUsModeOverlay
            isOpen={isLazUsMode}
            onClose={closeLazUsMode}
            onExitComplete={handleLazUsExitComplete}
            selectedMonthKey={month ?? null}
            onSelectMonthKey={handleSelectMonth}
            originPoint={originPoint}
          />
        </Suspense>
      )}
    </TabCascadeContainer>
  )
}
