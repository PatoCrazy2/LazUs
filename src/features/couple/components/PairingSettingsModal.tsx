import { useNavigate } from '@tanstack/react-router'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Check, Clock, Copy, Loader2, Mail, X } from 'lucide-react'
import { useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import { LiquidCrystalCard } from '../../../components/ui/LiquidCrystalCard'
import { useCouple } from '../hooks/useCouple'

interface PairingSettingsModalProps {
  isOpen: boolean
  onClose: () => void
}

const EASE_SILK = [0.22, 1, 0.36, 1] as const

/**
 * PairingSettingsModal: Centro de códigos digitales de respaldo (`LZ-XXXX`) en cristal líquido.
 * Permite:
 * 1. Generar un código temporal de 24 h con copia rápida.
 * 2. Canjear un código compartido por la pareja para redirigir a `/link/:code`.
 */
export function PairingSettingsModal({ isOpen, onClose }: PairingSettingsModalProps) {
  const navigate = useNavigate()
  const shouldReduceMotion = Boolean(useReducedMotion())
  const { createInviteCode, isCreatingInviteCode } = useCouple()

  const [generatedCode, setGeneratedCode] = useState<string | null>(null)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const [inputCode, setInputCode] = useState('')
  const [inputError, setInputError] = useState<string | null>(null)

  const handleClose = () => {
    setGenerateError(null)
    setInputError(null)
    onClose()
  }

  const handleGenerateCode = async () => {
    setGenerateError(null)
    try {
      const data = await createInviteCode()
      setGeneratedCode(data.invitation_code)
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo generar el código. Verifica tu conexión e intenta de nuevo.'
      setGenerateError(message)
    }
  }

  const handleCopy = async () => {
    if (!generatedCode) return
    const shareText = `¡Únete a mi espacio íntimo en LazUs! Usa este código de invitación: ${generatedCode} o entra en: ${window.location.origin}/link/${generatedCode}`
    try {
      await navigator.clipboard.writeText(shareText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setGenerateError('No se pudo copiar al portapapeles. Puedes copiar el código manualmente.')
    }
  }

  const handleRedeemCode = (e: React.FormEvent) => {
    e.preventDefault()
    const cleanCode = inputCode.trim().toUpperCase()
    if (!cleanCode) return

    if (!cleanCode.startsWith('LZ-') || cleanCode.length < 5) {
      setInputError('El código debe empezar con LZ- (ej. LZ-AB12)')
      return
    }

    setInputError(null)
    onClose()
    void navigate({
      to: '/link/$identifier',
      params: { identifier: cleanCode },
    })
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={shouldReduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          onClick={handleClose}
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#2A1024]/28 backdrop-blur-md select-none"
        >
          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            transition={
              shouldReduceMotion ? { duration: 0 } : { duration: 0.3, ease: EASE_SILK }
            }
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[372px]"
          >
            <LiquidCrystalCard radius={34} className="w-full px-6 py-6 text-[#1D0E1B]">
              <div className="space-y-5">
                {/* Header */}
                <div className="flex items-center justify-between">
                  <h2 className="font-brand-tagline text-[20px] font-bold tracking-[-0.02em] text-[#1D0E1B]">
                    Código digital
                  </h2>

                  <button
                    type="button"
                    onClick={handleClose}
                    aria-label="Cerrar"
                    className="w-9 h-9 rounded-full bg-white/40 hover:bg-white/65 border border-white/80 flex items-center justify-center text-[#351B30] transition-colors cursor-pointer active:scale-95"
                  >
                    <X className="w-4 h-4" strokeWidth={2.2} />
                  </button>
                </div>

                {/* Sección 1: Generar Código */}
                <div className="space-y-2.5">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#5C294A]">
                    Invita a tu pareja
                  </p>

                  {generatedCode ? (
                    <div className="rounded-[22px] bg-white/32 backdrop-blur-md border border-white/75 p-4 text-center space-y-3 shadow-[inset_0_1px_2px_rgba(255,255,255,0.8)]">
                      <p className="text-[24px] font-mono font-bold tracking-[0.08em] text-[#1D0E1B]">
                        {generatedCode}
                      </p>

                      <div className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-[#4E2340]/85">
                        <Clock className="w-3.5 h-3.5 text-[#D81B7A]" />
                        <span>Válido 24 h</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCopy()}
                        className="liquid-crystal-pill w-full h-[44px] rounded-full text-[13.5px] font-semibold text-[#1D0E1B] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {copied ? (
                          <>
                            <Check className="w-4 h-4 text-emerald-700" strokeWidth={2.3} />
                            <span className="text-emerald-800">¡Copiado!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-[#4B2340]" strokeWidth={2.1} />
                            <span>Copiar invitación</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleGenerateCode()}
                      disabled={isCreatingInviteCode}
                      className="relative w-full h-[52px] rounded-full overflow-hidden text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-all drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)] disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      <img
                        src={lazusChromeButton}
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                      />
                      <span className="relative z-10 flex items-center gap-2">
                        {isCreatingInviteCode ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-white" />
                            <span>Generando...</span>
                          </>
                        ) : (
                          <>
                            <Mail className="w-4 h-4 text-white" strokeWidth={2.1} />
                            <span>Generar código</span>
                          </>
                        )}
                      </span>
                    </button>
                  )}

                  {generateError && (
                    <p role="alert" className="text-rose-800 text-[12px] text-center font-ui-soft font-medium">
                      {generateError}
                    </p>
                  )}
                </div>

                {/* Separador sutil */}
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-px bg-gradient-to-r from-transparent via-white/75 to-white/75" />
                  <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5C294A]/75">
                    o
                  </span>
                  <div className="flex-1 h-px bg-gradient-to-l from-transparent via-white/75 to-white/75" />
                </div>

                {/* Sección 2: Canjear Código */}
                <div className="space-y-2.5">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#5C294A]">
                    ¿Tienes un código?
                  </p>

                  <form onSubmit={handleRedeemCode} className="space-y-2.5">
                    <input
                      type="text"
                      placeholder="LZ-XXXXXX"
                      value={inputCode}
                      onChange={(e) => {
                        setInputCode(e.target.value.toUpperCase())
                        if (inputError) setInputError(null)
                      }}
                      maxLength={10}
                      className="w-full h-[48px] px-4 rounded-full bg-white/40 backdrop-blur-md border border-white/80 text-center text-[15px] font-mono font-semibold tracking-[0.12em] text-[#1D0E1B] placeholder:text-[#5C294A]/45 focus:outline-none focus:border-white focus:bg-white/60 transition-all uppercase shadow-[inset_0_1px_3px_rgba(255,255,255,0.75)]"
                    />

                    {inputError && (
                      <p className="text-rose-700 text-[12px] text-center font-medium">
                        {inputError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={!inputCode.trim()}
                      className="relative w-full h-[52px] rounded-full overflow-hidden text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-all drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)] disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      <img
                        src={lazusChromeButton}
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                      />
                      <span className="relative z-10 flex items-center gap-2">
                        <span>Unirme</span>
                        <ArrowRight className="w-4 h-4" strokeWidth={2.3} />
                      </span>
                    </button>
                  </form>
                </div>
              </div>
            </LiquidCrystalCard>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
