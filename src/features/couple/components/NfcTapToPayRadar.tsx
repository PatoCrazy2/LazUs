import { motion, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import { memo, useId } from 'react'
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
    <div className="relative inline-flex items-center justify-center drop-shadow-[0_2px_12px_rgba(255,255,255,0.45)]">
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
        background: 'linear-gradient(180deg, #5C173C 0%, #2C0C20 48%, #160711 100%)',
      }}
      className="fixed inset-0 z-20 flex flex-col justify-between overflow-hidden pt-safe pb-safe select-none text-white"
    >
      {/* Subtle magenta aura behind the top crystal visor */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            'radial-gradient(85% 40% at 50% 18%, rgba(255, 46, 147, 0.24) 0%, rgba(255, 46, 147, 0.05) 55%, rgba(22, 7, 17, 0) 100%)',
        }}
      />

      {/* 1. Top Full-Width Crystal Visor (~34-38%) with Viscous Glitter Crown behind + NFC Indicator */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: -14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.06, duration: 0.44, ease: EASE_SILK }
        }
        className="relative z-10 w-full px-2.5 sm:px-3 pt-2.5 sm:pt-3"
      >
        <div
          data-testid="nfc-crystal-visor"
          className="relative w-full min-h-[34dvh] rounded-[34px] overflow-hidden border border-white/40 flex flex-col items-center justify-center text-center px-6 py-7 gap-2.5"
          style={{
            background:
              'linear-gradient(155deg, rgba(255,255,255,0.22) 0%, rgba(255,214,234,0.08) 45%, rgba(255,255,255,0.16) 100%)',
            boxShadow:
              'inset 0 2px 3px rgba(255,255,255,0.85), inset 0 -2px 6px rgba(255,46,147,0.25), 0 20px 46px rgba(10,2,8,0.55)',
          }}
        >
          <ViscousGlitterCrown tiltRef={tiltRef} shouldReduceMotion={shouldReduceMotion} />

          {/* Crisp top-edge specular crystal bevel */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-[1.5px] z-10 rounded-full"
            style={{
              background:
                'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.95) 50%, rgba(255,255,255,0) 100%)',
            }}
          />

          <div className="relative z-10 flex flex-col items-center gap-2">
            <ContactlessBraceletEmblem shouldReduceMotion={shouldReduceMotion} />
            <p className="font-brand-tagline text-[17px] font-semibold tracking-[-0.015em] text-white drop-shadow-[0_2px_10px_rgba(20,5,14,0.65)]">
              {topPrompt}
            </p>
          </div>
        </div>
      </motion.div>

      {/* 2. Clean Center Copy over the Deep Rose-Plum Gradient */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.12, duration: 0.44, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[290px] mx-auto px-6 my-auto text-center space-y-2.5"
      >
        <h2 className="font-brand-tagline text-[25px] font-bold tracking-[-0.02em] text-white">
          {title}
        </h2>
        <p className="font-ui-soft text-[14.5px] leading-[1.55] text-white/75">
          {instruction}
        </p>
      </motion.div>

      {/* 3. Bottom Close (`✕`) & Postpone Link */}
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
          className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/35 shadow-[inset_0_1px_2px_rgba(255,255,255,0.45),0_12px_28px_rgba(0,0,0,0.35)] flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer"
        >
          <X className="w-5 h-5" strokeWidth={2.2} />
        </button>

        {onPostpone && (
          <button
            type="button"
            onClick={onPostpone}
            className="group inline-flex flex-col items-center gap-1.5 text-[14px] font-medium text-white/75 hover:text-white transition-colors cursor-pointer py-1"
          >
            <span>Hacerlo después</span>
            <span
              aria-hidden="true"
              className="w-full h-[2px] rounded-full bg-gradient-to-r from-[#FF8CC8]/45 via-white/85 to-[#FF8CC8]/45 shadow-[0_1px_8px_rgba(255,140,200,0.45)] group-hover:opacity-100 opacity-80 transition-opacity"
            />
          </button>
        )}
      </motion.div>
    </motion.div>
  )
})
