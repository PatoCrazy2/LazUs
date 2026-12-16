import { useNavigate } from '@tanstack/react-router'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Check, Clock, Copy, Link2, Loader2, Share2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import { CrystalIconButton, LiquidCrystalCard } from '../../../components/ui'
import { useLockBodyScroll } from '../../../hooks/useLockBodyScroll'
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
  useLockBodyScroll(isOpen)
  const navigate = useNavigate()
  const shouldReduceMotion = Boolean(useReducedMotion())
  const { createInviteCode, isCreatingInviteCode } = useCouple()

  const [generatedCode, setGeneratedCode] = useState<string | null>(null)
  const [copiedTarget, setCopiedTarget] = useState<'link' | 'code' | null>(null)
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const [inputCode, setInputCode] = useState('')
  const [inputError, setInputError] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  const handleGenerateCode = async () => {
    try {
      const data = await createInviteCode()
      setGeneratedCode(data.invitation_code)
    } catch {
      // Ignorar o mostrar feedback
    }
  }

  const markCopied = (target: 'link' | 'code') => {
    setCopiedTarget(target)
    setTimeout(() => {
      setCopiedTarget((current) => (current === target ? null : current))
    }, 2000)
  }

  const handleCopyCode = async () => {
    if (!generatedCode) return
    await navigator.clipboard.writeText(generatedCode)
    markCopied('code')
  }

  const handleCopyLink = async () => {
    if (!generatedCode) return
    const shareUrl = `${window.location.origin}/link/${generatedCode}`
    await navigator.clipboard.writeText(shareUrl)
    markCopied('link')
  }

  const handleShareLink = async () => {
    if (!generatedCode) return
    const shareUrl = `${window.location.origin}/link/${generatedCode}`
    if (!canNativeShare) {
      await handleCopyLink()
      return
    }
    try {
      await navigator.share({
        title: 'LazUs — Únete a nuestro espacio',
        text: 'Toca este enlace para vincularte conmigo en LazUs:',
        url: shareUrl,
      })
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return
      }
      await handleCopyLink()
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
          onClick={onClose}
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
            className="relative w-full max-w-[372px]"
          >
            <div className="absolute -top-2.5 -right-2.5 z-20">
              <CrystalIconButton
                size="sm"
                onClick={onClose}
                aria-label="Cerrar"
                className="w-8 h-8 rounded-full shadow-sm"
              >
                <X className="w-4 h-4" />
              </CrystalIconButton>
            </div>

            <LiquidCrystalCard radius={34} frosted className="w-full px-6 py-6 text-[#1D0E1B]">
              <div className="space-y-5">
                {/* Header */}
                <div className="flex items-center justify-between">
                  <h2 className="font-brand-tagline text-[20px] font-bold tracking-[-0.02em] text-[#1D0E1B]">
                    Código digital
                  </h2>
                </div>

                {/* Sección 1: Generar Código */}
                <div className="space-y-2.5">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#5C294A]">
                    Invita a tu pareja
                  </p>

                  {generatedCode ? (
                    <div className="rounded-[22px] bg-white/32 backdrop-blur-md border border-white/75 p-4 text-center space-y-3 shadow-[inset_0_1px_2px_rgba(255,255,255,0.8)]">
                      {/* Acción principal: Enlace directo para unirse */}
                      <button
                        type="button"
                        onClick={() => void handleShareLink()}
                        className="relative w-full h-[48px] rounded-full overflow-hidden text-white text-[14.5px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.22)]"
                      >
                        <img
                          src={lazusChromeButton}
                          alt=""
                          aria-hidden="true"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                        />
                        <span className="relative z-10 flex items-center gap-2">
                          {copiedTarget === 'link' ? (
                            <>
                              <Check className="w-4 h-4 text-emerald-300" strokeWidth={2.4} />
                              <span>¡Enlace copiado!</span>
                            </>
                          ) : canNativeShare ? (
                            <>
                              <Share2 className="w-4 h-4 text-white" strokeWidth={2.1} />
                              <span>Compartir enlace para unirse</span>
                            </>
                          ) : (
                            <>
                              <Link2 className="w-4 h-4 text-white" strokeWidth={2.1} />
                              <span>Copiar enlace para unirse</span>
                            </>
                          )}
                        </span>
                      </button>

                      {/* Respaldo compacto: solo el código LZ-XXXXXX */}
                      <div className="pt-1 flex items-center justify-between gap-2 rounded-2xl bg-white/40 border border-white/75 px-3.5 py-2.5">
                        <div className="text-left min-w-0">
                          <p
                            data-testid="generated-invite-code"
                            className="text-[18px] font-mono font-bold tracking-[0.08em] text-[#1D0E1B] leading-tight"
                          >
                            {generatedCode}
                          </p>
                          <div className="flex items-center gap-1 text-[11px] font-medium text-[#4E2340]/80 mt-0.5">
                            <Clock className="w-3 h-3 text-[#D81B7A]" />
                            <span>Válido 24 h</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleCopyCode()}
                          aria-label="Copiar código"
                          className="liquid-crystal-pill h-[36px] px-3 rounded-full text-[12.5px] font-semibold text-[#1D0E1B] flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                        >
                          {copiedTarget === 'code' ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" strokeWidth={2.3} />
                              <span className="text-emerald-800">¡Código copiado!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-[#4B2340]" strokeWidth={2.1} />
                              <span>Copiar código</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleGenerateCode()}
                      disabled={isCreatingInviteCode}
                      className="relative w-full h-[52px] rounded-full overflow-hidden text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)] disabled:cursor-not-allowed"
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
                            <Link2 className="w-4 h-4 text-white" strokeWidth={2.1} />
                            <span>Crear enlace o código</span>
                          </>
                        )}
                      </span>
                    </button>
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
                    ¿Te pasaron un código?
                  </p>

                  <form onSubmit={handleRedeemCode} className="space-y-2.5">
                    <input
                      type="text"
                      placeholder="LZ-XXXXXXXX"
                      value={inputCode}
                      onChange={(e) => {
                        setInputCode(e.target.value.toUpperCase())
                        if (inputError) setInputError(null)
                      }}
                      maxLength={16}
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
                      className="relative w-full h-[52px] rounded-full overflow-hidden text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)] disabled:cursor-not-allowed"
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

                <p className="text-[11.5px] leading-relaxed text-center text-[#4E2340]/80 pt-0.5">
                  ¿Tienes o consigues pulseras después? Podrás vincularlas en cualquier momento desde{' '}
                  <span className="font-semibold text-[#1D0E1B]/85">Nosotros → Ajustes</span>.
                </p>
              </div>
            </LiquidCrystalCard>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
