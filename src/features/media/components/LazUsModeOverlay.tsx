import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Camera, Move, Share2, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChromeButton } from '../../../components/ui'
import { liquidSilkBackdropStore } from '../../../lib/liquidSilkBackdropStore'
import { useMonthlyCollages } from '../hooks/useMonthlyCollages'
import { MomentsGallery } from './MomentsGallery'

export const LAZUS_MURAL_ONBOARDED_KEY = 'lazus_mural_onboarded_v1'

const LIQUID_PAINT_READY_MS = 540
const CLOSE_SHADER_SUCTION_DELAY_MS = 160
const CLOSE_SUCTION_TOTAL_MS = 660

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
  const [isClosing, setIsClosing] = useState(false)

  const paintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shaderSuctionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  const onboardingTitle = isUnlockedHint ? 'Comparte tu mes' : 'Explora tu mes'
  const onboardingCta = isUnlockedHint ? 'Ver y compartir' : 'Explorar mural'

  const originX = originPoint?.x ?? (typeof window !== 'undefined' ? window.innerWidth - 48 : 320)
  const originY = originPoint?.y ?? 44
  const originRef = useRef({ x: originX, y: originY })
  originRef.current = { x: originX, y: originY }

  // Activar el teñido de seda negra en el único WebGL raíz (60fps GPU, cero segundo canvas)
  useEffect(() => {
    liquidSilkBackdropStore.setObsidianMode(true, originRef.current, {
      instant: !useLiquidPaint,
    })

    if (useLiquidPaint) {
      paintTimerRef.current = setTimeout(() => {
        paintTimerRef.current = null
        setIsBgPainted(true)
      }, LIQUID_PAINT_READY_MS)
    }

    return () => {
      if (paintTimerRef.current !== null) {
        clearTimeout(paintTimerRef.current)
        paintTimerRef.current = null
      }
      if (shaderSuctionTimerRef.current !== null) {
        clearTimeout(shaderSuctionTimerRef.current)
        shaderSuctionTimerRef.current = null
      }
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
      // Salvaguarda al desmontar (ej. botón Atrás del navegador)
      liquidSilkBackdropStore.setObsidianMode(false, originRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleRequestClose = useCallback(() => {
    if (isClosing) return
    if (shouldReduceMotion || !hasOnboarded) {
      liquidSilkBackdropStore.setObsidianMode(false, originRef.current, {
        instant: Boolean(shouldReduceMotion),
      })
      onCloseRef.current()
      return
    }

    setIsClosing(true)
    shaderSuctionTimerRef.current = setTimeout(() => {
      shaderSuctionTimerRef.current = null
      liquidSilkBackdropStore.setObsidianMode(false, originRef.current)
    }, CLOSE_SHADER_SUCTION_DELAY_MS)

    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      onCloseRef.current()
    }, CLOSE_SUCTION_TOTAL_MS)
  }, [isClosing, shouldReduceMotion, hasOnboarded])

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

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Modo LazUs"
      data-lazus-mode="true"
      data-lazus-painted={isBgPainted ? 'true' : 'false'}
      data-lazus-closing={isClosing ? 'true' : 'false'}
      initial={false}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: shouldReduceMotion ? 0 : 0.14 } }}
      className="fixed inset-0 z-50 h-[100dvh] w-full overflow-hidden bg-transparent text-white"
    >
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
                      <Sparkles className="h-3 w-3 text-white" />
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
                        <strong className="font-semibold text-white">Crece foto a foto:</strong>{' '}
                        cada reto con foto revelado y cada momento que capturen se suma aquí
                        automáticamente.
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
                        <strong className="font-semibold text-white">Póster 9:16:</strong> a partir
                        de 2 fotos podrás guardarlo y compartirlo en cualquier momento tal cual lo
                        armaron.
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
  const { collages: monthlyCollages, currentMonthLock } = useMonthlyCollages({ enabled: isOpen })

  // Determinar si el mes activo está desbloqueado para elegir el título ("Comparte tu mes" vs "Explora tu mes")
  const selectedCollage = selectedMonthKey
    ? monthlyCollages.find((c) => c.month_key === selectedMonthKey)
    : undefined
  const isUnlockedHint = selectedCollage
    ? selectedCollage.is_unlocked
    : currentMonthLock
      ? currentMonthLock.is_unlocked
      : monthlyCollages.some((c) => c.is_unlocked)

  // Bloquear scroll del body mientras el Modo LazUs está abierto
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
