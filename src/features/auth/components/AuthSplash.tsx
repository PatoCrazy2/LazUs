import { memo } from 'react'
import { motion } from 'framer-motion'
import lazusLogo from '../../../assets/lazus-logo.png'
import { AuthLiquidBackground } from './AuthLiquidBackground'

/**
 * High-performance anti-flicker splash screen rendered during initial authentication
 * resolution (checking Dexie local profile & background session sync).
 */
export const AuthSplash = memo(function AuthSplash() {
  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col items-center justify-between overflow-hidden bg-transparent text-[#18181B] select-none pt-safe pb-safe">
      <AuthLiquidBackground pulseActive={true} />

      <main className="relative z-10 my-auto flex flex-col items-center gap-6 px-6 text-center">
        {/* Soft pulsing liquid-glass emblem */}
        <motion.div
          animate={{ scale: [1, 1.045, 1], opacity: [0.94, 1, 0.94] }}
          transition={{ repeat: Infinity, duration: 2.2, ease: 'easeInOut' }}
          className="relative"
        >
          <div className="w-24 h-24 rounded-[28px] overflow-hidden bg-white/55 backdrop-blur-md border border-white/80 shadow-[0_14px_34px_-10px_rgba(255,46,147,0.32)]">
            <img
              src={lazusLogo}
              alt="LazUs"
              decoding="async"
              className="w-full h-full object-cover"
            />
          </div>
        </motion.div>

        <div className="space-y-1.5">
          <h1 className="text-[34px] leading-tight font-bold tracking-tight text-[#18181B]">
            LazUs
          </h1>
          <p className="text-[14px] font-medium text-[#27272A]/85 tracking-normal">
            El espacio compartido para los dos.
          </p>
        </div>

        {/* Subtle brand loader bar */}
        <div className="w-36 h-1.5 bg-white/45 rounded-full overflow-hidden mt-3 border border-white/70 backdrop-blur-sm">
          <motion.div
            className="h-full bg-gradient-to-r from-[#FF62B0] via-[#FF2E93] to-[#FF62B0] rounded-full"
            animate={{ x: ['-100%', '100%'] }}
            transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
          />
        </div>
      </main>
    </div>
  )
})
