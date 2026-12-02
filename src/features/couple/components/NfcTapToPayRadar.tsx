import { motion, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import { memo, useId } from 'react'
import bgVincularPulsera from '../../../assets/bg-vincular-pulsera.webp'
import { LiquidChromeText } from '../../../components/ui/LiquidChromeText'
import { useViscousGyroscope } from '../hooks/useViscousGyroscope'
import { ViscousGlitterCrown } from './ViscousGlitterCrown'

export interface NfcTapToPayRadarProps {
  /** Closes the active NFC reader view and returns to the decision step. */
  onClose: () => void
  /** Optional discreet postpone callback if rendered standalone. */
  onPostpone?: () => void
  /** Customizes headline (reusable for Step 1 or Step 2). */
  title?: string
  /** Customizes short instruction text. */
  instruction?: string
  /** Top prompt under the contactless indicator. */
  topPrompt?: string
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const

interface ContactlessBraceletEmblemProps {
  shouldReduceMotion: boolean
}

/**
 * Minimalist pure-white contactless NFC emblem:
 * clean smartphone top silhouette, 3 sequential wave arcs, and a simple
 * bracelet capsule gently approaching the top edge.
 */
function ContactlessBraceletEmblem({ shouldReduceMotion }: ContactlessBraceletEmblemProps) {
  const phoneFadeId = useId()

  return (
    <div className="relative inline-flex items-center justify-center drop-shadow-[0_2px_10px_rgba(145,25,90,0.36)]">
      <svg
        viewBox="0 0 144 96"
        className="w-[116px] h-[78px] overflow-visible"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={phoneFadeId} x1="48" y1="32" x2="44" y2="92" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="72%" stopColor="#FFFFFF" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Minimalist smartphone top bezel */}
        <g transform="rotate(-6 50 68)">
          <path
            d="M22 92 L25.5 48 C26.6 37.5 34.8 30 45.5 30 L72.5 30 C83.2 30 91.4 37.5 92.5 48 L89 92"
            stroke={`url(#${phoneFadeId})`}
            strokeWidth="2.5"
            strokeLinecap="round"
          />

          {/* 3 Concentric Contactless NFC Wave Arcs */}
          {[
            { d: 'M46 68 C49.4 64.5 49.4 58.5 46 55', delay: 0 },
            { d: 'M52.5 72 C57.8 66.2 57.8 56.8 52.5 51', delay: 0.24 },
            { d: 'M59 76 C66.4 68 66.4 55 59 47', delay: 0.48 },
          ].map((arc, idx) => (
            <motion.path
              key={idx}
              d={arc.d}
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              animate={
                shouldReduceMotion
                  ? { opacity: 0.9 }
                  : { opacity: [0.28, 1, 0.28] }
              }
              transition={
                shouldReduceMotion
                  ? undefined
                  : {
                      duration: 1.9,
                      repeat: Infinity,
                      delay: arc.delay,
                      ease: 'easeInOut',
                    }
              }
            />
          ))}
        </g>

        {/* Minimalist approaching bracelet capsule (pure white, no strap/details) */}
        <motion.g
          animate={
            shouldReduceMotion
              ? { x: 0, y: 0 }
              : { x: [5, -3, 5], y: [-4, 2.5, -4] }
          }
          transition={
            shouldReduceMotion
              ? undefined
              : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }
          }
        >
          <g transform="rotate(24 103 34)">
            <rect
              x="90"
              y="13"
              width="26"
              height="42"
              rx="13"
              fill="rgba(255,255,255,0.12)"
              stroke="#FFFFFF"
              strokeWidth="2.5"
            />
            <rect
              x="95"
              y="18.5"
              width="16"
              height="31"
              rx="8"
              stroke="#FFFFFF"
              strokeOpacity="0.6"
              strokeWidth="1.4"
            />
          </g>
        </motion.g>
      </svg>
    </div>
  )
}

/**
 * Apple Tap-to-Pay inspired NFC reader scene in Jewel Mode (deep rose-plum gradient):
 * top full-width rounded crystal visor housing the viscous glitter crown & NFC indicator,
 * and clean white copy + close (`✕`) + postpone link floating over the lower gradient.
 */
export const NfcTapToPayRadar = memo(function NfcTapToPayRadar({
  onClose,
  onPostpone,
  title = 'Vincular pulsera',
  instruction = 'Acércala al borde superior hasta que se abra el enlace.',
  topPrompt = 'Acerca aquí tu pulsera',
}: NfcTapToPayRadarProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const { tiltRef } = useViscousGyroscope(!shouldReduceMotion)

  return (
    <motion.div
      data-testid="nfc-tap-to-pay-radar"
      initial={shouldReduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.32, ease: EASE_SILK }}
      style={{
        backgroundColor: '#FFEBF5',
        backgroundImage: `url(${bgVincularPulsera})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
      className="fixed inset-0 z-20 flex flex-col justify-between overflow-hidden pt-safe pb-safe select-none text-[#1D0E1B]"
    >

      {/* 1. Top Full-Width Crystal Visor (~34%) snug near the top NFC frame */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: -14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.06, duration: 0.44, ease: EASE_SILK }
        }
        className="relative z-10 w-full px-2.5 sm:px-3 pt-1.5 sm:pt-2"
      >
        <div
          data-testid="nfc-crystal-visor"
          className="relative w-full min-h-[34dvh] rounded-[34px] flex flex-col items-center justify-center text-center px-6 py-7 gap-2.5"
        >
          <ViscousGlitterCrown
            tiltRef={tiltRef}
            shouldReduceMotion={shouldReduceMotion}
            radius={34}
          />

          <div className="relative z-10 flex flex-col items-center gap-2">
            <ContactlessBraceletEmblem shouldReduceMotion={shouldReduceMotion} />
            <p className="font-brand-tagline text-[17px] font-semibold tracking-[-0.015em] text-white drop-shadow-[0_2px_10px_rgba(145,25,90,0.38)]">
              {topPrompt}
            </p>
          </div>
        </div>
      </motion.div>

      {/* 2. 3D Liquid Chrome Title + Subtitle over the Pink Silk Backdrop */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.12, duration: 0.44, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[330px] mx-auto px-5 my-auto text-center space-y-3"
      >
        <h2 className="sr-only">{title}</h2>
        <div aria-hidden="true" className="flex flex-col items-center -space-y-1.5">
          {title
            .trim()
            .split(/\s+/)
            .map((word, idx) => (
              <LiquidChromeText key={`${word}-${idx}`} text={word} maxHeightPx={56} />
            ))}
        </div>
        <p className="font-ui-soft text-[15px] font-semibold leading-[1.45] text-[#7D3B5E] max-w-[270px] mx-auto">
          {instruction}
        </p>
      </motion.div>

      {/* 3. Bottom Crystal Close Bubble (`✕`) & Crystal Pill Postpone Button */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.18, duration: 0.4, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[390px] mx-auto pb-7 px-6 flex flex-col items-center gap-3.5 text-center"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar lector NFC y volver"
          className="w-14 h-14 rounded-full bg-white/55 hover:bg-white/75 backdrop-blur-md border border-white/90 shadow-[inset_0_2px_4px_rgba(255,255,255,0.98),inset_0_-2px_5px_rgba(235,106,181,0.18),0_10px_24px_rgba(173,51,117,0.14)] flex items-center justify-center text-[#8C3F68] active:scale-95 transition-all cursor-pointer"
        >
          <X className="w-5 h-5" strokeWidth={2.3} />
        </button>

        {onPostpone && (
          <button
            type="button"
            onClick={onPostpone}
            className="liquid-crystal-pill px-7 h-[42px] rounded-full text-[14.5px] font-semibold text-[#8C3F68] hover:text-[#6B2B4E] cursor-pointer"
          >
            Hacerlo después
          </button>
        )}
      </motion.div>
    </motion.div>
  )
})
