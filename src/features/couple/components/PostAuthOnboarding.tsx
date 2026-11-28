import { AnimatePresence, motion } from 'framer-motion'
import { KeyRound, Nfc, Sparkles } from 'lucide-react'
import { useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import { LiquidChromeText } from '../../../components/ui/LiquidChromeText'
import { LiquidSilkBackground } from '../../../components/ui/LiquidSilkBackground'
import {
  extractFirstName,
  resolveInitialOnboardingStep,
  type OnboardingStep,
} from './onboarding.utils'
import { SwipeToStartControl } from './SwipeToStartControl'

export interface PostAuthOnboardingProps {
  displayName?: string | null
  myTagsCount: number
  onOpenDigitalCode: () => void
  onPostpone: () => void
}

/**
 * Post-Auth Onboarding Orchestrator mounted on `/` over the continuous
 * `LiquidSilkBackground` when the authenticated user has no partner yet.
 * Covers both Email/Password (after the Phase 1 burst) and Google OAuth returns.
 */
export function PostAuthOnboarding({
  displayName,
  myTagsCount,
  onOpenDigitalCode,
  onPostpone,
}: PostAuthOnboardingProps) {
  const [step, setStep] = useState<OnboardingStep>('welcome')
  const firstName = extractFirstName(displayName)

  const handleSwipeComplete = () => {
    setStep(resolveInitialOnboardingStep(myTagsCount))
  }

  return (
    <div className="relative min-h-[100dvh] w-full flex flex-col justify-between overflow-x-hidden bg-[#FF9ED2] text-[#1F0F1E] select-none pt-safe pb-safe">
      <LiquidSilkBackground />

      <main className="relative z-10 w-full max-w-[390px] mx-auto flex-1 flex flex-col justify-between px-5 py-8">
        {/* Discreet top wordmark so the user's liquid-chrome name remains the hero */}
        <header className="flex justify-center pt-2">
          <img
            src={lazusWordmark}
            alt="LazUs"
            decoding="async"
            className="h-[34px] w-auto object-contain opacity-90 drop-shadow-[0_6px_12px_rgba(24,24,27,0.14)] pointer-events-none"
          />
        </header>

        <AnimatePresence mode="wait">
          {step === 'welcome' ? (
            <motion.section
              key="welcome"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.34, ease: 'easeOut' }}
              className="flex-1 flex flex-col justify-between py-6"
            >
              {/* Centered hero greeting */}
              <div className="my-auto text-center space-y-3">
                <p className="font-brand-tagline text-[22px] font-medium tracking-[-0.015em] text-[#1F0F1E]/85">
                  Hola,
                </p>

                <h1 className="w-full flex justify-center">
                  <LiquidChromeText text={firstName} />
                </h1>

                <p className="font-ui-soft text-[15px] leading-relaxed text-[#2A1829]/80 max-w-[290px] mx-auto pt-1">
                  El espacio íntimo para los dos está listo. Solo falta conectar sus pulseras.
                </p>
              </div>

              {/* Clean bottom Swipe-to-Start (no postpone link on Welcome per design) */}
              <div className="pt-6 pb-2">
                <SwipeToStartControl label="Desliza para comenzar" onComplete={handleSwipeComplete} />
              </div>
            </motion.section>
          ) : (
            <motion.section
              key={step}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.32, ease: 'easeOut' }}
              className="flex-1 flex flex-col justify-between py-6"
            >
              <div className="my-auto rounded-[28px] bg-white/55 backdrop-blur-xl border border-white/80 shadow-[0_18px_40px_rgba(31,15,30,0.12)] p-6 text-center space-y-5">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-[#FF62B0]/20 to-[#FF2E93]/10 border border-white/80 flex items-center justify-center text-[#1F0F1E]">
                  {step === 'step_bracelet' ? (
                    <Nfc className="w-7 h-7 text-[#D81B7A]" strokeWidth={1.9} />
                  ) : (
                    <Sparkles className="w-7 h-7 text-[#D81B7A]" strokeWidth={1.9} />
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#8E3568]">
                    {step === 'step_bracelet' ? 'Paso 1 de 2' : 'Paso 2 de 2'}
                  </p>
                  <h1 className="font-brand-tagline text-[24px] font-semibold tracking-tight text-[#1F0F1E]">
                    {step === 'step_bracelet' ? 'Vincula tu pulsera' : 'Vincula con tu pareja'}
                  </h1>
                  <p className="font-ui-soft text-[14px] leading-relaxed text-[#2A1829]/80">
                    {step === 'step_bracelet'
                      ? 'Acerca tu teléfono a tu pulsera LazUs NFC para registrarla automáticamente a tu cuenta.'
                      : 'Acerca tu teléfono a la pulsera de tu pareja o comparte un código digital para unir su espacio.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onOpenDigitalCode}
                  className="relative w-full h-[54px] rounded-full overflow-hidden text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)]"
                >
                  <img
                    src={lazusChromeButton}
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                  />
                  <span className="relative z-10 flex items-center gap-2">
                    <KeyRound className="w-4 h-4" strokeWidth={2.2} />
                    <span>{step === 'step_bracelet' ? 'Usar código digital' : 'Vincular con código'}</span>
                  </span>
                </button>
              </div>

              {/* Secondary discreet link reserved for step 2+ */}
              <div className="pt-4 pb-2 flex flex-col items-center gap-2 text-center">
                <button
                  type="button"
                  onClick={onPostpone}
                  className="text-[13px] font-medium text-[#2A1829]/75 hover:text-[#1F0F1E] underline underline-offset-4 transition-colors cursor-pointer py-1"
                >
                  Hacerlo después
                </button>
              </div>
            </motion.section>
          )}
        </AnimatePresence>
      </main>
    </div>
  )
}
