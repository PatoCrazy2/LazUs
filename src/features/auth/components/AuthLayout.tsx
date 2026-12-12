import { Link, Outlet } from '@tanstack/react-router'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Heart, Image, Info, Lock, Sparkles, X } from 'lucide-react'
import React, { memo, useEffect, useState } from 'react'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import { AuthLiquidBackground } from './AuthLiquidBackground'

interface AuthLayoutProps {
  children?: React.ReactNode
}

/**
 * Visual shell for all authentication surfaces (Login, Register, Forgot Password, Reset Password, Verify Email).
 * Bundles the full-saturation WebGL liquid silk background, fluid AnimatePresence transitions,
 * native safe-area insets (pt-safe, pb-safe), an A11y polite announcer region,
 * and a discreet info trigger explaining LazUs without cluttering the auth hero.
 */
export const AuthLayout = memo(function AuthLayout({ children }: AuthLayoutProps) {
  const [isAboutOpen, setIsAboutOpen] = useState(false)
  const shouldReduceMotion = useReducedMotion()

  useEffect(() => {
    if (!isAboutOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsAboutOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isAboutOpen])

  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col justify-between overflow-x-hidden bg-transparent text-[#18181B] select-none pt-safe pb-safe">
      {/* Full-saturation WebGL liquid silk background (persisted via root host) */}
      <AuthLiquidBackground />

      {/* Discreet Liquid Crystal info button (floating, zero impact on hero vertical centering) */}
      <button
        type="button"
        onClick={() => setIsAboutOpen(true)}
        aria-label="Qué es LazUs"
        title="¿Qué es LazUs?"
        className="fixed top-[calc(env(safe-area-inset-top)+14px)] right-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/55 text-[#3A1E37]/80 backdrop-blur-md shadow-[0_6px_18px_rgba(42,24,41,0.1)] transition-all hover:bg-white/80 hover:text-[#1F0F1E] active:scale-95 cursor-pointer"
      >
        <Info className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
      </button>

      {/* Accessibility live region for screen readers announcing view updates */}
      <div aria-live="polite" className="sr-only" role="status" />

      {/* Main interactive area with responsive mobile container */}
      <main className="relative z-10 w-full flex-1 flex flex-col items-center justify-center px-4 py-4 max-w-[390px] mx-auto">
        <AnimatePresence mode="wait">
          <motion.div
            key={typeof window !== 'undefined' ? window.location.pathname : 'auth-page'}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.28, ease: 'easeInOut' }}
            className="w-full flex justify-center"
          >
            {children ? children : <Outlet />}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Liquid Crystal "Qué es LazUs" Modal */}
      <AnimatePresence>
        {isAboutOpen && (
          <motion.div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-[#1F0F1E]/25 backdrop-blur-sm"
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setIsAboutOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="about-lazus-title"
              onClick={(e) => e.stopPropagation()}
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.97 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="relative w-full max-w-[368px] rounded-[28px] border border-white/90 bg-white/85 p-6 text-left shadow-[0_24px_60px_rgba(42,24,41,0.2)] backdrop-blur-2xl select-text"
            >
              <button
                type="button"
                onClick={() => setIsAboutOpen(false)}
                aria-label="Cerrar"
                className="absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-full border border-white/80 bg-white/70 text-[#3A1E37]/75 transition-colors hover:bg-white hover:text-[#1F0F1E] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="space-y-1.5 pr-8">
                <img
                  src={lazusWordmark}
                  alt="LazUs"
                  className="h-7 w-auto object-contain"
                />
                <h2
                  id="about-lazus-title"
                  className="font-brand-tagline text-[17px] font-bold tracking-[-0.015em] text-[#1F0F1E]"
                >
                  Un espacio privado solo para dos
                </h2>
                <p className="text-[12.5px] leading-relaxed text-[#3A1E37]/80">
                  LazUs es una app privada para parejas pensada para conectar un poco cada día, sin
                  feeds públicos ni ruido.
                </p>
              </div>

              <div className="mt-4 space-y-2.5">
                <div className="flex items-start gap-3 rounded-[18px] border border-white/85 bg-white/65 p-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FFEAF4] text-[#C82874]">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-[#1F0F1E]">
                      Preguntas diarias con revelación mutua
                    </p>
                    <p className="text-[11.5px] leading-snug text-[#3A1E37]/75">
                      Cada uno responde en secreto y se descubren solo cuando ambos terminan.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-[18px] border border-white/85 bg-white/65 p-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1ECFF] text-[#6D3FD6]">
                    <Image className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-[#1F0F1E]">
                      Recuerdos y mural mensual vivo
                    </p>
                    <p className="text-[11.5px] leading-snug text-[#3A1E37]/75">
                      Comparte fotos, notas de voz, dibujos y construye un mural juntos cada mes.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-[18px] border border-white/85 bg-white/65 p-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E9FBF3] text-[#158057]">
                    <Lock className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold text-[#1F0F1E]">
                      Privacidad real entre ustedes
                    </p>
                    <p className="text-[11.5px] leading-snug text-[#3A1E37]/75">
                      Tus fotos y recuerdos se guardan en bóveda privada, sin publicidad ni venta de
                      datos.
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#1F0F1E]/8 pt-3.5 text-[11.5px]">
                <div className="flex items-center gap-3 text-[#3A1E37]/80">
                  <Link
                    to="/privacy"
                    onClick={() => setIsAboutOpen(false)}
                    className="font-medium underline underline-offset-2 hover:text-[#1F0F1E]"
                  >
                    Privacidad
                  </Link>
                  <Link
                    to="/terms"
                    onClick={() => setIsAboutOpen(false)}
                    className="font-medium underline underline-offset-2 hover:text-[#1F0F1E]"
                  >
                    Condiciones
                  </Link>
                </div>
                <span className="inline-flex items-center gap-1 text-[#C82874] font-medium">
                  <Heart className="h-3 w-3 fill-current" />
                  lazus.app
                </span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
})
