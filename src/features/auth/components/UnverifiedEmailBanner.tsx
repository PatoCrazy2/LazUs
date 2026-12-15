import { CheckCircle2, Loader2, Mail, Send } from 'lucide-react'
import { memo, useState } from 'react'
import { AuthApiError, authApi } from '../api/auth.api'
import { useAuth } from '../hooks/useAuth'
import { isTurnstileEnabled } from '../lib/turnstile'
import { TurnstileField } from './TurnstileField'

export interface UnverifiedEmailBannerProps {
  variant?: 'inline' | 'floating'
}

export const UnverifiedEmailBanner = memo(function UnverifiedEmailBanner({
  variant = 'inline',
}: UnverifiedEmailBannerProps) {
  const { user } = useAuth()
  const [isSending, setIsSending] = useState(false)
  const [hasSent, setHasSent] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const turnstileEnabled = isTurnstileEnabled()
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileResetSeq, setTurnstileResetSeq] = useState(0)

  // If email is verified or no user profile is loaded, omit banner
  if (!user || user.emailVerified) {
    return null
  }

  const handleResend = async () => {
    if (isSending || hasSent) return
    if (turnstileEnabled && !turnstileToken) {
      setSendError('Completa la verificación de seguridad e intenta de nuevo.')
      return
    }
    setIsSending(true)
    setSendError(null)

    try {
      await authApi.resendVerification({
        email: user.email,
        ...(turnstileToken ? { turnstileToken } : {}),
      })
      setHasSent(true)
    } catch (err: unknown) {
      if (turnstileEnabled) {
        setTurnstileToken(null)
        setTurnstileResetSeq((seq) => seq + 1)
      }
      if (err instanceof AuthApiError) {
        setSendError(err.message)
      } else {
        setSendError('Error al reenviar. Inténtalo más tarde.')
      }
    } finally {
      setIsSending(false)
    }
  }

  const wrapperClass =
    variant === 'floating'
      ? 'fixed top-[calc(env(safe-area-inset-top)+10px)] inset-x-0 z-30 px-4 pointer-events-none flex flex-col items-center'
      : 'w-full px-4 pt-2.5 pb-0.5 relative z-20 flex flex-col items-center'

  return (
    <aside
      role="status"
      aria-label="Aviso de verificación de correo"
      className={wrapperClass}
    >
      <div className="pointer-events-auto w-full max-w-md rounded-full border border-white/80 bg-white/58 px-3.5 py-1.5 shadow-[0_8px_24px_rgba(42,24,41,0.08)] backdrop-blur-md flex items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2 text-[#1F0F1E] min-w-0">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FFEAF4] text-[#C82874]">
            <Mail className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <span className="truncate font-ui-soft text-[12px] text-[#2A1829]/90">
            Verifica tu correo{' '}
            <span className="font-semibold text-[#1F0F1E] hidden sm:inline">({user.email})</span>
          </span>
        </div>

        <div className="shrink-0 flex items-center">
          {hasSent ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              ¡Enviado!
            </span>
          ) : (
            <button
              type="button"
              onClick={handleResend}
              disabled={isSending}
              className="rounded-full bg-[#C82874] hover:bg-[#B01F64] text-white px-3 py-1 text-[11px] font-semibold transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
            >
              {isSending ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Enviando...</span>
                </>
              ) : (
                <>
                  <Send className="w-3 h-3" />
                  <span>Reenviar</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {!hasSent && (
        <div className="pointer-events-auto mt-1">
          <TurnstileField onToken={setTurnstileToken} resetSeq={turnstileResetSeq} />
        </div>
      )}

      {sendError && (
        <div className="pointer-events-auto max-w-md mt-1.5 rounded-full bg-white/80 border border-rose-500/25 px-3 py-1 text-[10.5px] text-rose-700 text-center font-medium shadow-xs backdrop-blur-md">
          {sendError}
        </div>
      )}
    </aside>
  )
})
