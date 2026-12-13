import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from 'framer-motion'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { LiquidChromeHeartBubble } from '../../../components/ui'

export const ENVELOPE_SEAL_SIZE_PX = 84
export const ENVELOPE_HEIGHT_PX = 200
const LOCKED_HINT_MS = 2400

export interface SealedEnvelopeCardProps {
  mode: 'waiting' | 'ready_to_open'
  partnerName: string
  /** Ref al slot del sello para que `LiquidChromeBurstCanvas` aterrice pixel-locked. */
  sealSlotRef?: RefObject<HTMLDivElement | null>
  /** Oculta el sello en reposo mientras la burbuja WebGL aún está planeando hacia él. */
  isSealVisible?: boolean
  /** Estado `ready_to_open`: abre el sobre y revela ambas respuestas. */
  onOpen?: () => void
  /** Fuerza la visibilidad de la píldora (útil para pruebas deterministas). */
  lockedHintVisible?: boolean
}

/**
 * Sobre blanco esmerilado: la `LiquidCrystalCard` padre aporta el cristal líquido
 * blanco lechoso (`frosted`), y aquí se dibujan de borde a borde las 4 facetas en X,
 * las costuras blancas luminosas y el sello cromado centrado en la intersección.
 */
export function SealedEnvelopeCard({
  mode,
  partnerName,
  sealSlotRef,
  isSealVisible = true,
  onOpen,
  lockedHintVisible = false,
}: SealedEnvelopeCardProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const isReadyToOpen = mode === 'ready_to_open'

  const [internalHintVisible, setInternalHintVisible] = useState(false)
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shakeControls = useAnimationControls()

  useEffect(() => {
    return () => {
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current)
    }
  }, [])

  const handleLockedTap = useCallback(() => {
    if (!shouldReduceMotion) {
      void shakeControls.start({
        rotate: [0, -6, 6, -4, 3, 0],
        scale: [1, 0.97, 1],
        transition: { duration: 0.34, ease: 'easeInOut' },
      })
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(12)
    }

    setInternalHintVisible(true)
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current)
    hintTimerRef.current = setTimeout(() => setInternalHintVisible(false), LOCKED_HINT_MS)
  }, [shouldReduceMotion, shakeControls])

  const showLockedHint = Boolean(lockedHintVisible || internalHintVisible)
  const isReadySealActive = isReadyToOpen && isSealVisible
  const shouldVibrateReady = isReadySealActive && !shouldReduceMotion

  const sealStyle = {
    width: `${ENVELOPE_SEAL_SIZE_PX}px`,
    height: `${ENVELOPE_SEAL_SIZE_PX}px`,
  }

  const drawTransition = shouldReduceMotion
    ? { duration: 0 }
    : { duration: 0.5, ease: 'easeOut' as const, delay: 0.08 }

  return (
    <div
      data-testid="sealed-envelope"
      style={{ height: `${ENVELOPE_HEIGHT_PX}px` }}
      className="relative w-full rounded-[34px] overflow-hidden select-none"
    >
      {/* 4 facetas en X de esquina a esquina + líneas blancas nítidas */}
      <svg
        viewBox="0 0 320 200"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <defs>
          <linearGradient id="lazus-env-top-flap" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.40" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.10" />
          </linearGradient>
          <linearGradient id="lazus-env-bot-flap" x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.30" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.06" />
          </linearGradient>
          <filter id="lazus-env-flap-shadow" x="-10%" y="-10%" width="120%" height="140%">
            <feDropShadow
              dx="0"
              dy="3"
              stdDeviation="3.5"
              floodColor="#9A1C60"
              floodOpacity="0.12"
            />
          </filter>
        </defs>

        {/* Faceta inferior */}
        <motion.path
          d="M 0 200 L 160 100 L 320 200 Z"
          fill="url(#lazus-env-bot-flap)"
          initial={{ opacity: shouldReduceMotion ? 1 : 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: shouldReduceMotion ? 0 : 0.35 }}
        />

        {/* Faceta superior (solapa doblada encima) */}
        <motion.path
          d="M 0 0 L 320 0 L 160 102 Z"
          fill="url(#lazus-env-top-flap)"
          filter="url(#lazus-env-flap-shadow)"
          initial={{ opacity: shouldReduceMotion ? 1 : 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: shouldReduceMotion ? 0 : 0.35 }}
        />

        {/* Líneas blancas diagonales inferiores */}
        <motion.path
          d="M 0 200 L 160 100 L 320 200"
          fill="none"
          stroke="rgba(255,255,255,0.84)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          initial={{ pathLength: shouldReduceMotion ? 1 : 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ ...drawTransition, delay: shouldReduceMotion ? 0 : 0.18 }}
        />

        {/* Líneas blancas diagonales superiores (solapa principal) */}
        <motion.path
          d="M 0 0 L 160 102 L 320 0"
          fill="none"
          stroke="rgba(255,255,255,0.95)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          initial={{ pathLength: shouldReduceMotion ? 1 : 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={drawTransition}
        />
      </svg>

      {/* Slot central del sello de lacre cromado (intersección exacta de la X) */}
      <div
        ref={sealSlotRef}
        style={sealStyle}
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
      >
        {isReadyToOpen && isSealVisible && !shouldReduceMotion && (
          <motion.span
            aria-hidden="true"
            className="absolute inset-[-10px] rounded-full bg-[radial-gradient(circle,rgba(255,46,147,0.36)_0%,rgba(255,98,176,0.13)_52%,transparent_74%)] pointer-events-none"
            animate={{ scale: [0.96, 1.14, 0.96], opacity: [0.65, 1, 0.65] }}
            transition={{ repeat: Infinity, duration: 2.1, ease: 'easeInOut' }}
          />
        )}

        <motion.div style={sealStyle} animate={shakeControls}>
          <motion.button
            type="button"
            data-seal-ready={isReadySealActive ? 'true' : 'false'}
            onClick={isReadyToOpen ? onOpen : handleLockedTap}
            aria-label={
              isReadyToOpen
                ? 'Tocar el sello para abrir el sobre y revelar respuestas'
                : `El sobre se abrirá cuando ${partnerName} conteste`
            }
            animate={
              shouldVibrateReady
                ? {
                    rotate: [0, -6, 6, -4.5, 3, -1.5, 0],
                    scale: [1, 1.05, 1.03, 1.04, 1.01, 1, 1],
                  }
                : { rotate: 0, scale: 1 }
            }
            transition={
              shouldVibrateReady
                ? {
                    duration: 0.68,
                    repeat: Infinity,
                    repeatDelay: 2.1,
                    ease: 'easeInOut',
                  }
                : { duration: 0.18 }
            }
            whileHover={shouldReduceMotion ? undefined : { scale: 1.05 }}
            whileTap={shouldReduceMotion ? undefined : { scale: 0.94 }}
            className={`relative rounded-full flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-magenta)]/70 transition-opacity duration-150 ${
              isSealVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            style={sealStyle}
          >
            <LiquidChromeHeartBubble size={ENVELOPE_SEAL_SIZE_PX} />
          </motion.button>
        </motion.div>
      </div>

      {/* Píldora temporal animada solo con opacity + translateY (evita recomponer backdrop-filter) */}
      <AnimatePresence>
        {!isReadyToOpen && showLockedHint && (
          <motion.div
            key="locked-hint"
            role="status"
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="glass-chip absolute bottom-3 left-1/2 -translate-x-1/2 will-change-transform whitespace-nowrap max-w-[92%] truncate rounded-full px-4 py-2 text-xs font-semibold font-ui-soft text-[var(--brand-text)]"
          >
            Se abrirá cuando {partnerName} conteste
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
