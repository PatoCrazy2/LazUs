import { motion, useReducedMotion } from 'framer-motion'
import { KeyRound, X } from 'lucide-react'
import { memo, useId } from 'react'
import { useViscousGyroscope } from '../hooks/useViscousGyroscope'
import { ViscousGlitterCrown } from './ViscousGlitterCrown'

export interface NfcTapToPayRadarProps {
  /** Closes the active NFC reader view and returns to the decision step. */
  onClose: () => void
  /** Opens the digital fallback code modal (`LZ-XXXX`). */
  onOpenDigitalCode: () => void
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
 * Vector recreation of `desing-refs/tap-to-pay/Contactless Payment with Fitness Band.png`
 * floating directly without any pill or badge container.
 */
function ContactlessBraceletEmblem({ shouldReduceMotion }: ContactlessBraceletEmblemProps) {
  const phoneFadeId = useId()

  return (
    <div className="relative inline-flex items-center justify-center drop-shadow-[0_4px_14px_rgba(255,255,255,0.65)]">
      <svg
        viewBox="0 0 156 108"
        className="w-[118px] h-[82px] overflow-visible"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={phoneFadeId} x1="48" y1="42" x2="42" y2="106" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1F0F1E" stopOpacity="1" />
            <stop offset="76%" stopColor="#1F0F1E" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#1F0F1E" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Top bezel of smartphone */}
        <g transform="rotate(-6 52 78)">
          <path
            d="M20 104 L24 58 C25.2 46.8 33.8 39 45 39 L74 39 C85.2 39 93.8 46.8 95 58 L91 104"
            stroke={`url(#${phoneFadeId})`}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M25.5 103 L29.2 59.5 C30 50.8 36.6 44.5 45.4 44.5 L73.6 44.5 C82.4 44.5 89 50.8 89.8 59.5 L86.2 103"
            stroke={`url(#${phoneFadeId})`}
            strokeWidth="2.1"
            strokeLinecap="round"
          />

          {/* 4 Concentric Contactless NFC Wave Arcs */}
          {[
            { d: 'M46 79 C49.5 75.5 49.5 69.5 46 66', delay: 0 },
            { d: 'M52.5 83 C58 77.2 58 67.8 52.5 62', delay: 0.22 },
            { d: 'M59 87 C66.8 78.8 66.8 66.2 59 58', delay: 0.44 },
            { d: 'M65.5 91 C75.5 80.5 75.5 64.5 65.5 54', delay: 0.66 },
          ].map((arc, idx) => (
            <motion.path
              key={idx}
              d={arc.d}
              stroke={idx >= 2 ? '#D81B7A' : '#1F0F1E'}
              strokeWidth="3.1"
              strokeLinecap="round"
              animate={
                shouldReduceMotion
                  ? { opacity: 0.92 }
                  : { opacity: [0.32, 1, 0.32] }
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

        {/* 3 Proximity Tap Spark Lines */}
        <motion.g
          animate={
            shouldReduceMotion
              ? { opacity: 0.9 }
              : { opacity: [0.25, 1, 0.25], scale: [0.94, 1.04, 0.94] }
          }
          transition={
            shouldReduceMotion
              ? undefined
              : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{ transformOrigin: '68px 34px' }}
        >
          <line
            x1="56"
            y1="34"
            x2="64"
            y2="34"
            stroke="#D81B7A"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <line
            x1="59.5"
            y1="25.5"
            x2="66.5"
            y2="29.5"
            stroke="#1F0F1E"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <line
            x1="66.5"
            y1="19"
            x2="70.5"
            y2="26.2"
            stroke="#D81B7A"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </motion.g>

        {/* Approaching LazUs NFC Bracelet */}
        <motion.g
          animate={
            shouldReduceMotion
              ? { x: 0, y: 0 }
              : { x: [4.5, -2.5, 4.5], y: [-4, 2.5, -4] }
          }
          transition={
            shouldReduceMotion
              ? undefined
              : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }
          }
        >
          <path
            d="M97 16 C106 4 126 5 133 18 C139 29 133 52 123 67 L111 63 C119 49 124 31 120 22 C117 15 108 14 102 21"
            fill="rgba(255,255,255,0.75)"
            stroke="#1F0F1E"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {[27, 35, 43, 51].map((cy, idx) => (
            <circle
              key={idx}
              cx={126 - idx * 2.1}
              cy={cy}
              r="1.9"
              fill="#FFFFFF"
              stroke="#1F0F1E"
              strokeWidth="1.7"
            />
          ))}
          <path
            d="M95 57 L114 64 C117 65.5 117.5 70 114.5 72.5 C111.5 75 104 75 97 70"
            stroke="#1F0F1E"
            strokeWidth="2.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          <g transform="rotate(22 96 39)">
            <rect
              x="81"
              y="14"
              width="30"
              height="50"
              rx="15"
              fill="#FFFFFF"
              stroke="#1F0F1E"
              strokeWidth="3.1"
            />
            <rect
              x="85.2"
              y="18.2"
              width="21.6"
              height="41.6"
              rx="10.8"
              fill="rgba(255, 228, 242, 0.55)"
              stroke="#1F0F1E"
              strokeWidth="2"
            />
            <path
              d="M96 45.5 C91.2 42 89.8 37.8 91.6 34.8 C93 32.5 95.2 33.4 96 35.1 C96.8 33.4 99 32.5 100.4 34.8 C102.2 37.8 100.8 42 96 45.5 Z"
              fill="#FF2E93"
              stroke="#1F0F1E"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </g>
        </motion.g>
      </svg>
    </div>
  )
}

/**
 * Apple Tap-to-Pay inspired NFC reader scene with a full-screen pink liquid-glass pane
 * and visible specular glass edges sitting over the scene.
 * Only the top viscous glitter crown and contactless indicator animate.
 */
export const NfcTapToPayRadar = memo(function NfcTapToPayRadar({
  onClose,
  onOpenDigitalCode,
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
        background:
          'linear-gradient(180deg, #FFB8DC 0%, #FFD6EA 42%, #FFF0F7 100%)',
      }}
      className="fixed inset-0 z-20 flex flex-col justify-between overflow-hidden pt-safe pb-safe select-none text-[#1F0F1E]"
    >
      {/* Static soft pink light refraction pools behind the glass */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            'radial-gradient(75% 42% at 50% 48%, rgba(255, 46, 147, 0.18) 0%, rgba(255, 98, 176, 0.06) 55%, rgba(255, 255, 255, 0) 100%), radial-gradient(55% 32% at 18% 82%, rgba(255, 255, 255, 0.85) 0%, rgba(255, 255, 255, 0) 100%)',
        }}
      />

      {/* 1. Full-bleed top Viscous Pink Slime + Gyroscope Glitter Crown (the only moving background element) */}
      <ViscousGlitterCrown tiltRef={tiltRef} shouldReduceMotion={shouldReduceMotion} />

      {/* Glass Sheet Overlay sitting ABOVE the scene with visible specular glass edges & subtle frost */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-2 sm:inset-3 z-[5] rounded-[34px] border-[1.5px] border-white/85"
        style={{
          background:
            'linear-gradient(148deg, rgba(255,255,255,0.34) 0%, rgba(255,228,242,0.14) 36%, rgba(255,255,255,0.06) 64%, rgba(255,255,255,0.28) 100%)',
          backdropFilter: 'blur(4px) saturate(135%)',
          WebkitBackdropFilter: 'blur(4px) saturate(135%)',
          boxShadow:
            'inset 0 2px 3px rgba(255,255,255,0.95), inset 0 -2px 5px rgba(255,46,147,0.18), inset 1.5px 0 3px rgba(255,255,255,0.65), inset -1.5px 0 3px rgba(255,255,255,0.45), 0 14px 36px rgba(31,15,30,0.10)',
        }}
      >
        {/* Crisp top-edge glass bevel reflection */}
        <div
          className="absolute inset-x-5 top-0 h-[1.5px] rounded-full"
          style={{
            background:
              'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.98) 50%, rgba(255,255,255,0) 100%)',
          }}
        />
      </div>

      {/* 2. Top Contactless Indicator Zone */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.06, duration: 0.42, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[390px] mx-auto pt-7 px-6 flex flex-col items-center text-center gap-2"
      >
        <ContactlessBraceletEmblem shouldReduceMotion={shouldReduceMotion} />

        <p className="font-brand-tagline text-[17px] font-semibold tracking-[-0.015em] text-[#1F0F1E] drop-shadow-[0_1px_8px_rgba(255,255,255,0.85)]">
          {topPrompt}
        </p>
      </motion.div>

      {/* 3. Minimal Center Copy directly on the glass (no card, no badges, no logo) */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.12, duration: 0.44, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[300px] mx-auto px-6 my-auto text-center space-y-2.5"
      >
        <h2 className="font-brand-tagline text-[24px] font-semibold tracking-tight text-[#1F0F1E] drop-shadow-[0_1px_10px_rgba(255,255,255,0.7)]">
          {title}
        </h2>
        <p className="font-ui-soft text-[14.5px] leading-relaxed text-[#2A1829]/82">
          {instruction}
        </p>
      </motion.div>

      {/* 4. Bottom Close (`✕`) & Discreet Secondary Fallback Links */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.18, duration: 0.4, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[390px] mx-auto pb-7 px-6 flex flex-col items-center gap-3 text-center"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar lector NFC y volver"
          className="w-12 h-12 rounded-full bg-white/55 hover:bg-white/80 backdrop-blur-md border border-white/90 shadow-[inset_0_1px_2px_rgba(255,255,255,0.95),0_10px_24px_rgba(31,15,30,0.12)] flex items-center justify-center text-[#1F0F1E] active:scale-95 transition-all cursor-pointer"
        >
          <X className="w-5 h-5" strokeWidth={2.2} />
        </button>

        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px] font-medium text-[#2A1829]/80">
          <button
            type="button"
            onClick={onOpenDigitalCode}
            className="inline-flex items-center gap-1.5 hover:text-[#1F0F1E] underline underline-offset-4 transition-colors cursor-pointer py-1"
          >
            <KeyRound className="w-3.5 h-3.5" strokeWidth={2.1} />
            <span>Usar código digital</span>
          </button>

          {onPostpone && (
            <>
              <span aria-hidden="true" className="text-[#2A1829]/40">
                •
              </span>
              <button
                type="button"
                onClick={onPostpone}
                className="hover:text-[#1F0F1E] underline underline-offset-4 transition-colors cursor-pointer py-1"
              >
                Hacerlo después
              </button>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  )
})
