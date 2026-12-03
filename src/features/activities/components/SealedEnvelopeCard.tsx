import { motion, useReducedMotion } from 'framer-motion'
import type { ReactNode, RefObject } from 'react'
import { LiquidChromeHeartBubble } from '../../../components/ui'

export const ENVELOPE_SEAL_SIZE_PX = 84

export interface SealedEnvelopeCardProps {
  mode: 'waiting' | 'ready_to_open'
  partnerName: string
  /** Ref al slot del sello para que `LiquidChromeBurstCanvas` aterrice pixel-locked. */
  sealSlotRef?: RefObject<HTMLDivElement | null>
  /** Oculta el sello en reposo mientras la burbuja WebGL aún está planeando hacia él. */
  isSealVisible?: boolean
  onOpen?: () => void
  waitingFooterSlot?: ReactNode
}

/**
 * Sobre Liquid Glass sellado con `LiquidChromeHeartBubble` al centro como sello de lacre.
 * - En `waiting` (Estado B): oculta la respuesta propia hasta que la pareja responda.
 * - En `ready_to_open` (Estado C): tocar el sello de corazón abre el sobre para revelar ambas respuestas.
 */
export function SealedEnvelopeCard({
  mode,
  partnerName,
  sealSlotRef,
  isSealVisible = true,
  onOpen,
  waitingFooterSlot,
}: SealedEnvelopeCardProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const isReadyToOpen = mode === 'ready_to_open'

  return (
    <motion.div
      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: shouldReduceMotion ? 0.15 : 0.36, ease: 'easeOut' }}
      className="space-y-4"
    >
      {/* Cuerpo del sobre Liquid Glass */}
      <div
        data-testid="sealed-envelope"
        className="relative w-full aspect-[16/10] min-h-[208px] rounded-[24px] overflow-hidden border border-white/90 bg-gradient-to-b from-white/75 via-[#FFF0F8]/55 to-white/70 backdrop-blur-md shadow-[inset_0_2px_6px_rgba(255,255,255,0.96),inset_0_-3px_10px_rgba(255,180,220,0.32),0_18px_38px_-18px_rgba(154,28,96,0.28)] select-none"
      >
        {/* Geometría especular de las solapas del sobre */}
        <svg
          viewBox="0 0 320 200"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            <linearGradient id="lazus-envelope-flap" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
              <stop offset="58%" stopColor="#FFE6F3" stopOpacity="0.46" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.72" />
            </linearGradient>
            <linearGradient id="lazus-envelope-bottom" x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.52" />
              <stop offset="100%" stopColor="#FFD8EC" stopOpacity="0.14" />
            </linearGradient>
            <filter id="lazus-flap-shadow" x="-10%" y="-10%" width="120%" height="140%">
              <feDropShadow
                dx="0"
                dy="4"
                stdDeviation="4"
                floodColor="#9A1C60"
                floodOpacity="0.14"
              />
            </filter>
          </defs>

          {/* Pliegue inferior del sobre */}
          <path
            d="M 0 200 L 146 106 Q 160 98 174 106 L 320 200 Z"
            fill="url(#lazus-envelope-bottom)"
          />
          <path
            d="M 0 200 L 146 106 Q 160 98 174 106 L 320 200"
            fill="none"
            stroke="rgba(255,255,255,0.82)"
            strokeWidth="1.25"
          />

          {/* Solapa superior sellada */}
          <path
            d="M 0 0 L 320 0 L 320 12 L 174 110 Q 160 120 146 110 L 0 12 Z"
            fill="url(#lazus-envelope-flap)"
            filter="url(#lazus-flap-shadow)"
          />
          <path
            d="M 0 12 L 146 110 Q 160 120 174 110 L 320 12"
            fill="none"
            stroke="rgba(255,255,255,0.95)"
            strokeWidth="1.6"
          />
        </svg>

        {/* Destello superior interno de cristal */}
        <div
          aria-hidden="true"
          className="absolute inset-x-6 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-white to-transparent opacity-90 pointer-events-none"
        />

        {/* Slot central del sello de lacre cromado */}
        <div
          ref={sealSlotRef}
          style={{
            width: `${ENVELOPE_SEAL_SIZE_PX}px`,
            height: `${ENVELOPE_SEAL_SIZE_PX}px`,
          }}
          className="absolute left-1/2 top-[55%] -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
        >
          {isReadyToOpen && isSealVisible && !shouldReduceMotion && (
            <motion.span
              aria-hidden="true"
              className="absolute inset-[-8px] rounded-full bg-[radial-gradient(circle,rgba(255,46,147,0.34)_0%,rgba(255,98,176,0.12)_52%,transparent_74%)] pointer-events-none"
              animate={{ scale: [0.96, 1.12, 0.96], opacity: [0.65, 1, 0.65] }}
              transition={{ repeat: Infinity, duration: 2.1, ease: 'easeInOut' }}
            />
          )}

          {isReadyToOpen ? (
            <motion.button
              type="button"
              onClick={onOpen}
              aria-label="Tocar el sello para abrir el sobre y revelar respuestas"
              whileHover={shouldReduceMotion ? undefined : { scale: 1.05 }}
              whileTap={shouldReduceMotion ? undefined : { scale: 0.93 }}
              className={`relative rounded-full flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-magenta)]/70 transition-opacity duration-150 ${
                isSealVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              style={{
                width: `${ENVELOPE_SEAL_SIZE_PX}px`,
                height: `${ENVELOPE_SEAL_SIZE_PX}px`,
              }}
            >
              <LiquidChromeHeartBubble size={ENVELOPE_SEAL_SIZE_PX} />
            </motion.button>
          ) : (
            <div
              className={`relative flex items-center justify-center transition-opacity duration-150 ${
                isSealVisible ? 'opacity-100' : 'opacity-0'
              }`}
              style={{
                width: `${ENVELOPE_SEAL_SIZE_PX}px`,
                height: `${ENVELOPE_SEAL_SIZE_PX}px`,
              }}
            >
              <LiquidChromeHeartBubble size={ENVELOPE_SEAL_SIZE_PX} />
            </div>
          )}
        </div>
      </div>

      {/* Mensaje emocional debajo del sobre */}
      <div className="text-center space-y-1 px-2">
        {isReadyToOpen ? (
          <>
            <p className="font-brand-tagline text-[15px] font-bold text-[var(--brand-text)]">
              ¡Ambos completaron el reto de hoy!
            </p>
            <p className="font-ui-soft text-xs font-semibold text-[var(--brand-magenta)]">
              Toca el sello de corazón para abrir el sobre
            </p>
          </>
        ) : (
          <>
            <p className="font-brand-tagline text-[15px] font-bold text-[var(--brand-text)]">
              Tu respuesta está sellada
            </p>
            <p className="font-ui-soft text-xs leading-relaxed text-[var(--brand-text-muted)]/85">
              Esperando a <strong className="text-[var(--brand-text)]">{partnerName}</strong> para
              abrir el sobre y descubrir ambas respuestas juntas.
            </p>
          </>
        )}
      </div>

      {!isReadyToOpen && waitingFooterSlot}
    </motion.div>
  )
}
