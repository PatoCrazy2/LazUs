import { motion, useReducedMotion } from 'framer-motion'
import { KeyRound, X } from 'lucide-react'
import { memo, useId } from 'react'
import lazusLogo from '../../../assets/lazus-logo.png'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import { useViscousGyroscope } from '../hooks/useViscousGyroscope'
import { ViscousGlitterCrown } from './ViscousGlitterCrown'

export interface NfcTapToPayRadarProps {
  /** Closes the active NFC reader view and returns to the decision step. */
  onClose: () => void
  /** Opens the digital fallback code modal (`LZ-XXXX`). */
  onOpenDigitalCode: () => void
  /** Optional discreet postpone callback if rendered standalone. */
  onPostpone?: () => void
  /** Customizes headline inside the central card (reusable for Step 1 or Step 2). */
  title?: string
  /** Customizes instruction body inside the central card. */
  instruction?: string
  /** Top prompt under the contactless indicator (defaults to "Acerca aquí tu pulsera"). */
  topPrompt?: string
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const

interface ContactlessBraceletEmblemProps {
  shouldReduceMotion: boolean
}

/**
 * Vector recreation of `desing-refs/tap-to-pay/Contactless Payment with Fitness Band.png`
 * framed inside a frosted pearl-glass medallion for crisp contrast over the glittering slime crown.
 */
function ContactlessBraceletEmblem({ shouldReduceMotion }: ContactlessBraceletEmblemProps) {
  const phoneFadeId = useId()

  return (
    <div className="relative inline-flex items-center justify-center px-5 py-2.5 rounded-[999px] bg-white/68 backdrop-blur-md border border-white/88 shadow-[0_12px_30px_rgba(216,27,122,0.18),inset_0_1px_2px_rgba(255,255,255,0.9)]">
      <svg
        viewBox="0 0 156 108"
        className="w-[116px] h-[80px] overflow-visible"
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

        {/* Top bezel of smartphone (tilted slightly like reference) */}
        <g transform="rotate(-6 52 78)">
          {/* Outer phone frame */}
          <path
            d="M20 104 L24 58 C25.2 46.8 33.8 39 45 39 L74 39 C85.2 39 93.8 46.8 95 58 L91 104"
            stroke={`url(#${phoneFadeId})`}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          {/* Inner screen bezel */}
          <path
            d="M25.5 103 L29.2 59.5 C30 50.8 36.6 44.5 45.4 44.5 L73.6 44.5 C82.4 44.5 89 50.8 89.8 59.5 L86.2 103"
            stroke={`url(#${phoneFadeId})`}
            strokeWidth="2.1"
            strokeLinecap="round"
          />

          {/* 4 Concentric Contactless NFC Wave Arcs inside top of screen */}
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

        {/* 3 Proximity Tap Spark Lines between phone top edge and bracelet */}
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

        {/* Approaching LazUs NFC Bracelet / Fitness Band (top-right) */}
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
          {/* Upper curved band arch & inner strap with adjustment holes */}
          <path
            d="M97 16 C106 4 126 5 133 18 C139 29 133 52 123 67 L111 63 C119 49 124 31 120 22 C117 15 108 14 102 21"
            fill="rgba(255,255,255,0.75)"
            stroke="#1F0F1E"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Strap holes along right band */}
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
          {/* Lower clasp loop */}
          <path
            d="M95 57 L114 64 C117 65.5 117.5 70 114.5 72.5 C111.5 75 104 75 97 70"
            stroke="#1F0F1E"
            strokeWidth="2.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Tilted Oval NFC Capsule Module */}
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
            {/* LazUs signature curved heart/capsule mark inside bracelet */}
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
 * Apple Tap-to-Pay inspired NFC reader scene adapted to LazUs visual identity:
 * 1. Full-bleed top `ViscousGlitterCrown` whose suspended glitter creeps slowly toward gyroscope tilt.
 * 2. Top contactless bracelet + phone indicator & "Acerca aquí tu pulsera" prompt.
 * 3. Centered `.glass-panel` card with LazUs brand lockup and clear instructions.
 * 4. Bottom circular `✕` close button + discreet digital fallback link (zero Web NFC API dependency).
 */
export const NfcTapToPayRadar = memo(function NfcTapToPayRadar({
  onClose,
  onOpenDigitalCode,
  onPostpone,
  title = 'Vincular tu pulsera',
  instruction = 'Mantén tu pulsera cerca del borde superior de tu teléfono hasta que aparezca la notificación del enlace y ábrela.',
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
      className="fixed inset-0 z-20 flex flex-col justify-between overflow-hidden pt-safe pb-safe select-none text-[#1F0F1E]"
    >
      {/* 1. Full-bleed top Viscous Pink Slime + Gyroscope Glitter Crown */}
      <ViscousGlitterCrown tiltRef={tiltRef} shouldReduceMotion={shouldReduceMotion} />

      {/* 2. Top Contactless Indicator Zone ("Hold Here" region at top of phone) */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.06, duration: 0.42, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[390px] mx-auto pt-5 px-5 flex flex-col items-center text-center gap-2.5"
      >
        <ContactlessBraceletEmblem shouldReduceMotion={shouldReduceMotion} />

        <p className="font-brand-tagline text-[17px] font-semibold tracking-[-0.015em] text-[#1F0F1E] px-3.5 py-1 rounded-full bg-white/55 backdrop-blur-sm border border-white/75 shadow-[0_4px_14px_rgba(31,15,30,0.08)]">
          {topPrompt}
        </p>
      </motion.div>

      {/* 3. Center `.glass-panel` Brand & Instructions Card (matching `distribucion.png`) */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.12, duration: 0.44, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[350px] mx-auto px-5 my-auto"
      >
        <div className="glass-panel rounded-[28px] bg-white/72 border border-white/88 shadow-[0_20px_44px_rgba(31,15,30,0.13)] px-6 py-6 text-center space-y-4">
          {/* LazUs Brand Lockup (Liquid Heart Icon + Wordmark) */}
          <div className="flex flex-col items-center gap-2">
            <div className="w-13 h-13 rounded-2xl overflow-hidden border border-white/90 bg-white/85 shadow-[0_8px_20px_rgba(255,46,147,0.18)] flex items-center justify-center">
              <img
                src={lazusLogo}
                alt=""
                aria-hidden="true"
                decoding="async"
                className="w-full h-full object-cover pointer-events-none"
              />
            </div>
            <img
              src={lazusWordmark}
              alt="LazUs"
              decoding="async"
              className="h-[26px] w-auto object-contain opacity-95 drop-shadow-[0_4px_10px_rgba(24,24,27,0.12)] pointer-events-none"
            />
          </div>

          <div className="space-y-2">
            <h2 className="font-brand-tagline text-[21px] font-semibold tracking-tight text-[#1F0F1E]">
              {title}
            </h2>
            <p className="font-ui-soft text-[14px] leading-relaxed text-[#2A1829]/82">
              {instruction}
            </p>
          </div>

          <div className="pt-1">
            <span className="inline-block rounded-full bg-[#FFE4F2]/75 border border-[#FF62B0]/25 px-3 py-1 text-[11.5px] font-medium text-[#7A2856]">
              En algunos Android el lector está al centro trasero
            </span>
          </div>
        </div>
      </motion.div>

      {/* 4. Bottom Close (`✕`) & Discreet Secondary Fallback Links */}
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          shouldReduceMotion ? { duration: 0 } : { delay: 0.18, duration: 0.4, ease: EASE_SILK }
        }
        className="relative z-10 w-full max-w-[390px] mx-auto pb-6 px-5 flex flex-col items-center gap-3 text-center"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar lector NFC y volver"
          className="w-12 h-12 rounded-full bg-white/68 hover:bg-white/90 backdrop-blur-md border border-white/88 shadow-[0_10px_24px_rgba(31,15,30,0.14)] flex items-center justify-center text-[#1F0F1E] active:scale-95 transition-all cursor-pointer"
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
