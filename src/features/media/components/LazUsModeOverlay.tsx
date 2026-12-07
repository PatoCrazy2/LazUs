import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Camera, Move, Share2, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChromeButton } from '../../../components/ui'
import { silkThemeStore } from '../../../lib/silkThemeStore'
import { useMonthlyCollages } from '../hooks/useMonthlyCollages'
import { MomentsGallery } from './MomentsGallery'

export const LAZUS_MURAL_ONBOARDED_KEY = 'lazus_mural_onboarded_v1'

const SILK_GRAIN_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.85'/%3E%3C/svg%3E\")"

function readHasOnboarded(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return false
    }
    return window.localStorage.getItem(LAZUS_MURAL_ONBOARDED_KEY) === '1'
  } catch {
    return false
  }
}

function writeHasOnboarded(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      window.localStorage.setItem(LAZUS_MURAL_ONBOARDED_KEY, '1')
    }
  } catch {
    // Ignorar errores de almacenamiento privado (ej. Safari Private Mode)
  }
}

export interface LazUsModeOverlayContentProps {
  onClose: () => void
  selectedMonthKey?: string | null
  onSelectMonthKey?: (monthKey: string) => void
  originPoint?: { x: number; y: number } | null
  hasOnboarded: boolean
  isUnlockedHint: boolean
  onCompleteOnboarding: () => void
  children?: React.ReactNode
}

export function LazUsModeOverlayContent({
  onClose,
  selectedMonthKey = null,
  onSelectMonthKey,
  originPoint = null,
  hasOnboarded,
  isUnlockedHint,
  onCompleteOnboarding,
  children,
}: LazUsModeOverlayContentProps) {
  const shouldReduceMotion = useReducedMotion()
  const useLiquidPaint = Boolean(originPoint) && !shouldReduceMotion
  const [isBgPainted, setIsBgPainted] = useState<boolean>(() => !useLiquidPaint)
  const palette = silkThemeStore.getPalette()
  const onboardingTitle = isUnlockedHint ? 'Comparte tu mes' : 'Explora tu mes'
  const onboardingCta = isUnlockedHint ? 'Ver y compartir' : 'Explorar mural'

  const originX = originPoint?.x ?? 0
  const originY = originPoint?.y ?? 0

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Modo LazUs"
      data-lazus-mode="true"
      data-lazus-painted={isBgPainted ? 'true' : 'false'}
      initial={
        useLiquidPaint
          ? { clipPath: `circle(0px at ${originX}px ${originY}px)`, opacity: 1 }
          : shouldReduceMotion
            ? false
            : { opacity: 0, scale: 0.985 }
      }
      animate={
        useLiquidPaint
          ? { clipPath: `circle(155vmax at ${originX}px ${originY}px)`, opacity: 1 }
          : { opacity: 1, scale: 1 }
      }
      exit={
        shouldReduceMotion
          ? { opacity: 0 }
          : { opacity: 0, scale: 0.985, transition: { duration: 0.24, ease: 'easeInOut' } }
      }
      transition={
        useLiquidPaint
          ? { duration: 0.64, ease: [0.22, 1, 0.36, 1] }
          : { duration: shouldReduceMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }
      }
      onAnimationComplete={() => {
        if (!isBgPainted) {
          setIsBgPainted(true)
        }
      }}
      className="fixed inset-0 z-50 h-[100dvh] w-full overflow-hidden bg-[#07080D] text-white"
    >
      {/* Fondo Seda Obsidiana con pliegues tenues del tema activo + textura orgánica */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(80% 55% at 18% 12%, ${palette.brandMagenta}26 0%, transparent 62%), radial-gradient(75% 55% at 86% 84%, ${palette.brandPink}20 0%, transparent 64%), linear-gradient(155deg, rgba(255,255,255,0.045) 0%, rgba(7,8,13,0) 42%, rgba(255,255,255,0.025) 100%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.055] mix-blend-overlay"
        style={{ backgroundImage: SILK_GRAIN_DATA_URI, backgroundSize: '180px 180px' }}
      />

      {/* Onda sutil de líquido negro expandiéndose desde la gota explotada */}
      {useLiquidPaint && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-full border border-white/15"
          style={{
            left: originX,
            top: originY,
            width: 48,
            height: 48,
            marginLeft: -24,
            marginTop: -24,
            boxShadow: `0 0 60px 24px ${palette.brandMagenta}33, inset 0 0 28px rgba(0,0,0,0.85)`,
          }}
          initial={{ scale: 0.4, opacity: 0.9 }}
          animate={{ scale: 42, opacity: 0 }}
          transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
        />
      )}

      <AnimatePresence mode="wait" initial={false}>
        {!hasOnboarded ? (
          isBgPainted ? (
            <motion.div
              key="lazus-onboarding"
              data-lazus-onboarding="true"
              initial={shouldReduceMotion ? false : { opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.97 }}
              transition={{ duration: shouldReduceMotion ? 0 : 0.28, ease: 'easeOut' }}
              className="relative z-10 flex h-full w-full flex-col items-center justify-center px-6 py-[calc(1.5rem+env(safe-area-inset-top,0px))]"
            >
              <button
                type="button"
                onClick={onClose}
                aria-label="Salir del modo LazUs"
                className="absolute right-4 top-[calc(0.75rem+env(safe-area-inset-top,0px))] inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/12 text-white/90 backdrop-blur-xl transition-all hover:bg-white/20 active:scale-95 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="w-full max-w-sm rounded-[32px] border border-white/18 bg-white/[0.08] p-6 text-left shadow-[0_24px_64px_rgba(0,0,0,0.55)] backdrop-blur-2xl space-y-5">
                <div className="space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-ui-soft font-semibold tracking-wide text-white/85">
                    <Sparkles className="h-3 w-3 text-[var(--brand-pink)]" />
                    <span>MODO LAZUS</span>
                  </span>
                  <h2 className="font-brand-tagline text-[24px] font-bold tracking-[-0.02em] text-white">
                    {onboardingTitle}
                  </h2>
                </div>

                <ul className="space-y-3.5 text-xs font-ui-soft leading-relaxed text-white/80">
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white">
                      <Camera className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      <strong className="font-semibold text-white">Crece foto a foto:</strong> cada
                      reto con foto revelado del mes se suma aquí automáticamente.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white">
                      <Move className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      <strong className="font-semibold text-white">Acomódalo a tu gusto:</strong>{' '}
                      arrastra las siluetas o toca cualquier foto para alternar entre recorte y
                      completa.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white">
                      <Share2 className="h-3.5 w-3.5" />
                    </span>
                    <span>
                      <strong className="font-semibold text-white">Póster 9:16:</strong> al cierre
                      del mes podrás guardarlo y compartirlo tal cual lo armaron.
                    </span>
                  </li>
                </ul>

                <ChromeButton type="button" size="sm" onClick={onCompleteOnboarding}>
                  {onboardingCta}
                </ChromeButton>
              </div>
            </motion.div>
          ) : null
        ) : (
          <motion.div
            key="lazus-wall-stage"
            initial={shouldReduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: isBgPainted ? 1 : 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.24 }}
            className="relative z-10 h-full w-full"
          >
            {children ?? (
              <MomentsGallery
                mode="monthly"
                selectedMonthKey={selectedMonthKey}
                onSelectMonthKey={onSelectMonthKey}
                isFullScreen
                onCloseFullScreen={onClose}
                revealReady={hasOnboarded && isBgPainted}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

export interface LazUsModeOverlayProps {
  isOpen: boolean
  onClose: () => void
  selectedMonthKey?: string | null
  onSelectMonthKey?: (monthKey: string) => void
  originPoint?: { x: number; y: number } | null
  initialOnboarded?: boolean
}

export function LazUsModeOverlay({
  isOpen,
  onClose,
  selectedMonthKey = null,
  onSelectMonthKey,
  originPoint = null,
  initialOnboarded,
}: LazUsModeOverlayProps) {
  const [hasOnboarded, setHasOnboarded] = useState<boolean>(() =>
    initialOnboarded !== undefined ? initialOnboarded : readHasOnboarded()
  )
  const { collages: monthlyCollages, currentMonthLock } = useMonthlyCollages()

  // Determinar si el mes activo está desbloqueado para elegir el título ("Comparte tu mes" vs "Explora tu mes")
  const selectedCollage = selectedMonthKey
    ? monthlyCollages.find((c) => c.month_key === selectedMonthKey)
    : undefined
  const isUnlockedHint = selectedCollage
    ? selectedCollage.is_unlocked
    : currentMonthLock
      ? currentMonthLock.is_unlocked
      : monthlyCollages.some((c) => c.is_unlocked)

  // Bloquear scroll del body y cerrar con Escape mientras el Modo LazUs está abierto
  useEffect(() => {
    if (!isOpen) return

    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen, onClose])

  const handleCompleteOnboarding = () => {
    writeHasOnboarded()
    setHasOnboarded(true)
  }

  const content = (
    <AnimatePresence>
      {isOpen && (
        <LazUsModeOverlayContent
          onClose={onClose}
          selectedMonthKey={selectedMonthKey}
          onSelectMonthKey={onSelectMonthKey}
          originPoint={originPoint}
          hasOnboarded={hasOnboarded}
          isUnlockedHint={isUnlockedHint}
          onCompleteOnboarding={handleCompleteOnboarding}
        />
      )}
    </AnimatePresence>
  )

  if (typeof document === 'undefined') {
    return content
  }

  return createPortal(content, document.body)
}
