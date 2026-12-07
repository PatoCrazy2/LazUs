import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Camera, Move, Share2, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChromeButton, LiquidSilkBackground } from '../../../components/ui'
import { useMonthlyCollages } from '../hooks/useMonthlyCollages'
import { MomentsGallery } from './MomentsGallery'

export const LAZUS_MURAL_ONBOARDED_KEY = 'lazus_mural_onboarded_v1'

/**
 * Forma líquida orgánica irregular (7 lóbulos asimétricos centrados en 0,0 con radio ~100)
 * para pintar y succionar la seda negra sin bordes circulares rígidos.
 */
const LIQUID_BLOB_PATH =
  'M 0 -106 C 34 -116, 66 -84, 92 -58 C 118 -32, 108 10, 94 46 C 80 82, 50 116, 10 104 C -30 92, -58 118, -86 86 C -114 54, -100 8, -108 -30 C -116 -68, -78 -100, -40 -104 C -22 -106, -14 -100, 0 -106 Z'

const CLOSE_SUCTION_BLOB_DELAY_MS = 220
const CLOSE_SUCTION_TOTAL_MS = 680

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
  const rawClipId = useId()
  const clipId = `lazus-liquid-clip-${rawClipId.replace(/[^a-zA-Z0-9_-]/g, '')}`

  const useLiquidPaint = Boolean(originPoint) && !shouldReduceMotion
  const [isBgPainted, setIsBgPainted] = useState<boolean>(() => !useLiquidPaint)
  const [isClosing, setIsClosing] = useState(false)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const onboardingTitle = isUnlockedHint ? 'Comparte tu mes' : 'Explora tu mes'
  const onboardingCta = isUnlockedHint ? 'Ver y compartir' : 'Explorar mural'

  const originX = originPoint?.x ?? (typeof window !== 'undefined' ? window.innerWidth - 48 : 320)
  const originY = originPoint?.y ?? 44
  const maxBlobScale =
    typeof window !== 'undefined'
      ? Math.ceil(Math.hypot(window.innerWidth, window.innerHeight) / 68) + 2
      : 22

  const handleRequestClose = useCallback(() => {
    if (isClosing) return
    if (shouldReduceMotion || !hasOnboarded) {
      onCloseRef.current()
      return
    }
    setIsClosing(true)
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      onCloseRef.current()
    }, CLOSE_SUCTION_TOTAL_MS)
  }, [isClosing, shouldReduceMotion, hasOnboarded])

  // Limpiar timer únicamente al desmontar el componente (nunca al cambiar isClosing)
  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleRequestClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [handleRequestClose])

  const shouldApplyBlobClip =
    !shouldReduceMotion && ((useLiquidPaint && !isBgPainted) || isClosing)

  return (
    <div className="fixed inset-0 z-50 h-[100dvh] w-full">
      {/* Máscara SVG líquida irregular fuera del div recortado para evitar auto-referencia en Safari/Chrome */}
      {!shouldReduceMotion && (
        <svg
          aria-hidden="true"
          className="pointer-events-none fixed left-0 top-0 h-0 w-0 overflow-hidden"
        >
          <defs>
            <clipPath id={clipId} clipPathUnits="userSpaceOnUse">
              <g transform={`translate(${originX} ${originY})`}>
                <motion.path
                  d={LIQUID_BLOB_PATH}
                  initial={
                    useLiquidPaint
                      ? { scale: 0.01, rotate: -34 }
                      : { scale: maxBlobScale, rotate: 0 }
                  }
                  animate={
                    isClosing
                      ? { scale: 0.01, rotate: 42 }
                      : { scale: maxBlobScale, rotate: 0 }
                  }
                  transition={
                    isClosing
                      ? {
                          duration: (CLOSE_SUCTION_TOTAL_MS - CLOSE_SUCTION_BLOB_DELAY_MS) / 1000,
                          delay: CLOSE_SUCTION_BLOB_DELAY_MS / 1000,
                          ease: [0.55, 0, 1, 0.45],
                        }
                      : {
                          duration: 0.7,
                          ease: [0.22, 1, 0.36, 1],
                        }
                  }
                  onAnimationComplete={() => {
                    if (!isClosing && !isBgPainted) {
                      setIsBgPainted(true)
                    }
                  }}
                />
              </g>
            </clipPath>
          </defs>
        </svg>
      )}

      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Modo LazUs"
        data-lazus-mode="true"
        data-lazus-painted={isBgPainted ? 'true' : 'false'}
        data-lazus-closing={isClosing ? 'true' : 'false'}
        style={shouldApplyBlobClip ? { clipPath: `url(#${clipId})` } : undefined}
        initial={
          useLiquidPaint || shouldReduceMotion
            ? false
            : { opacity: 0, scale: 0.985 }
        }
        animate={{ opacity: 1, scale: 1 }}
        exit={
          isClosing || shouldReduceMotion
            ? { opacity: 0, transition: { duration: 0.08 } }
            : { opacity: 0, scale: 0.96, transition: { duration: 0.22, ease: 'easeInOut' } }
        }
        transition={{ duration: shouldReduceMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="fixed inset-0 z-50 h-[100dvh] w-full overflow-hidden bg-[#07080D] text-white"
      >
        {/* Mismo shader WebGL de seda líquida (sincronizado con SILK_EPOCH_MS) en tonos negros exclusivos del Modo LazUs */}
        <LiquidSilkBackground standalone obsidianMode />

      <div className="relative z-10 h-full w-full">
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
                  onClick={handleRequestClose}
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
                  onCloseFullScreen={handleRequestClose}
                  revealReady={hasOnboarded && isBgPainted}
                  isClosing={isClosing}
                  suctionTarget={{ x: originX, y: originY }}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
    </div>
  )
}

export interface LazUsModeOverlayProps {
  isOpen: boolean
  onClose: () => void
  onExitComplete?: () => void
  selectedMonthKey?: string | null
  onSelectMonthKey?: (monthKey: string) => void
  originPoint?: { x: number; y: number } | null
  initialOnboarded?: boolean
}

export function LazUsModeOverlay({
  isOpen,
  onClose,
  onExitComplete,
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

  // Bloquear scroll del body mientras el Modo LazUs está abierto (Escape se maneja en LazUsModeOverlayContent)
  useEffect(() => {
    if (!isOpen) return

    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [isOpen])

  const handleCompleteOnboarding = () => {
    writeHasOnboarded()
    setHasOnboarded(true)
  }

  const content = (
    <AnimatePresence onExitComplete={onExitComplete}>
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
