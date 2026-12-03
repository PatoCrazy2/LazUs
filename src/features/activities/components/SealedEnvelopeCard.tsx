import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import type { RefObject } from 'react'
import { LiquidChromeHeartBubble } from '../../../components/ui'

export const ENVELOPE_SEAL_SIZE_PX = 84
export const ENVELOPE_HEIGHT_PX = 196

export interface SealedEnvelopeCardProps {
  mode: 'waiting' | 'ready_to_open'
  partnerName: string
  /** Ref al slot del sello para que `LiquidChromeBurstCanvas` aterrice pixel-locked. */
  sealSlotRef?: RefObject<HTMLDivElement | null>
  /** Oculta el sello en reposo mientras la burbuja WebGL aún está planeando hacia él. */
  isSealVisible?: boolean
  /** Estado `ready_to_open`: abre el sobre y revela ambas respuestas. */
  onOpen?: () => void
  /** Estado `waiting`: el usuario tocó el sello pero la pareja aún no responde. */
  onLockedTap?: () => void
  /** Muestra la píldora temporal "Se abrirá cuando [pareja] conteste". */
  lockedHintVisible?: boolean
  /** Incrementa en cada toque bloqueado para re-disparar la sacudida del sello. */
  shakeTick?: number
}

/**
 * Contenido del sobre Liquid Glass. NO dibuja fondo propio: el cristal lo aporta la
 * `LiquidCrystalCard` padre, que se comprime hasta convertirse en el sobre.
 * Solo contiene la solapa trazada con líneas de luz y el sello de corazón cromado.
 */
export function SealedEnvelopeCard({
  mode,
  partnerName,
  sealSlotRef,
  isSealVisible = true,
  onOpen,
  onLockedTap,
  lockedHintVisible = false,
  shakeTick = 0,
}: SealedEnvelopeCardProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const isReadyToOpen = mode === 'ready_to_open'

  const sealStyle = {
    width: `${ENVELOPE_SEAL_SIZE_PX}px`,
    height: `${ENVELOPE_SEAL_SIZE_PX}px`,
  }

  const drawTransition = shouldReduceMotion
    ? { duration: 0 }
    : { duration: 0.55, ease: 'easeOut' as const, delay: 0.1 }

  return (
    <div
      data-testid="sealed-envelope"
      style={{ height: `${ENVELOPE_HEIGHT_PX}px` }}
      className="relative w-full select-none"
    >
      {/* Solapa y pliegues: solo líneas de luz sobre el cristal líquido (sin relleno) */}
      <svg
        viewBox="0 0 320 196"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
      >
        <defs>
          <linearGradient id="lazus-fold-light" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.25" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.25" />
          </linearGradient>
          <linearGradient id="lazus-fold-rose" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF62B0" stopOpacity="0.05" />
            <stop offset="50%" stopColor="#FF2E93" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#FF62B0" stopOpacity="0.05" />
          </linearGradient>
        </defs>

        {/* Relieve sutil del pliegue (sombra rosada bajo la línea de luz) */}
        <motion.path
          d="M 16 24 L 150 112 Q 160 118 170 112 L 304 24"
          fill="none"
          stroke="url(#lazus-fold-rose)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          style={{ filter: 'blur(2.5px)' }}
          initial={{ pathLength: shouldReduceMotion ? 1 : 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={drawTransition}
        />
        <motion.path
          d="M 16 182 L 120 112 M 304 182 L 200 112"
          fill="none"
          stroke="url(#lazus-fold-rose)"
          strokeWidth="4"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          style={{ filter: 'blur(2px)' }}
          initial={{ pathLength: shouldReduceMotion ? 1 : 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 0.8 }}
          transition={{ ...drawTransition, delay: shouldReduceMotion ? 0 : 0.25 }}
        />

        {/* Línea de luz principal de la solapa */}
        <motion.path
          d="M 16 22 L 150 110 Q 160 116 170 110 L 304 22"
          fill="none"
          stroke="url(#lazus-fold-light)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          initial={{ pathLength: shouldReduceMotion ? 1 : 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={drawTransition}
        />
        {/* Pliegues inferiores */}
        <motion.path
          d="M 16 180 L 120 110 M 304 180 L 200 110"
          fill="none"
          stroke="url(#lazus-fold-light)"
          strokeWidth="1.3"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          initial={{ pathLength: shouldReduceMotion ? 1 : 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 0.75 }}
          transition={{ ...drawTransition, delay: shouldReduceMotion ? 0 : 0.25 }}
        />
      </svg>

      {/* Slot central del sello de lacre cromado (vértice de la solapa) */}
      <div
        ref={sealSlotRef}
        style={sealStyle}
        className="absolute left-1/2 top-[57%] -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
      >
        {isReadyToOpen && isSealVisible && !shouldReduceMotion && (
          <motion.span
            aria-hidden="true"
            className="absolute inset-[-10px] rounded-full bg-[radial-gradient(circle,rgba(255,46,147,0.36)_0%,rgba(255,98,176,0.13)_52%,transparent_74%)] pointer-events-none"
            animate={{ scale: [0.96, 1.14, 0.96], opacity: [0.65, 1, 0.65] }}
            transition={{ repeat: Infinity, duration: 2.1, ease: 'easeInOut' }}
          />
        )}

        <motion.div
          key={shakeTick}
          style={sealStyle}
          animate={
            shakeTick > 0 && !shouldReduceMotion
              ? { rotate: [0, -6, 6, -4, 3, 0], scale: [1, 0.97, 1] }
              : { rotate: 0 }
          }
          transition={{ duration: 0.34, ease: 'easeInOut' }}
        >
          <motion.button
            type="button"
            onClick={isReadyToOpen ? onOpen : onLockedTap}
            aria-label={
              isReadyToOpen
                ? 'Tocar el sello para abrir el sobre y revelar respuestas'
                : `El sobre se abrirá cuando ${partnerName} conteste`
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

      {/* Píldora temporal que avisa que aún no se puede abrir */}
      <AnimatePresence>
        {!isReadyToOpen && lockedHintVisible && (
          <motion.div
            key="locked-hint"
            role="status"
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="glass-chip absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap max-w-[92%] truncate rounded-full px-4 py-2 text-xs font-semibold font-ui-soft text-[var(--brand-text)]"
          >
            Se abrirá cuando {partnerName} conteste
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
