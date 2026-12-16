import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, Mail, Send } from 'lucide-react'
import React, { useEffect, useRef, useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import { VerifyEmailInputSchema } from '../../../../shared'
import { AuthApiError, authApi } from '../api/auth.api'
import { AUTH_QUERY_KEY, useAuth } from '../hooks/useAuth'
import { isTurnstileEnabled } from '../lib/turnstile'
import { authStore } from '../store/auth.store'
import { TurnstileField } from './TurnstileField'

const AUTO_REDIRECT_DELAY_MS = 2000

export function VerifyEmailCard() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, isAuthenticated, hasResolvedInitialAuth } = useAuth()
  const search = useSearch({ strict: false }) as { token?: string }
  const token = search.token || ''

  const [hasFinishedVerify, setHasFinishedVerify] = useState(false)
  const [isVerified, setIsVerified] = useState(false)
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const hasTriggeredVerifyRef = useRef(false)

  // Resend state for expired or invalid token
  const [resendEmail, setResendEmail] = useState(user?.email || '')
  const [isResending, setIsResending] = useState(false)
  const [resendSuccess, setResendSuccess] = useState(false)
  const [resendError, setResendError] = useState<string | null>(null)
  const turnstileEnabled = isTurnstileEnabled()
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileResetSeq, setTurnstileResetSeq] = useState(0)

  const alreadyVerified = Boolean(isAuthenticated && user?.emailVerified)
  const tokenValidation = token ? VerifyEmailInputSchema.safeParse({ token }) : null
  const hasInvalidTokenFormat = Boolean(tokenValidation && !tokenValidation.success)

  const effectiveVerified = alreadyVerified || isVerified
  const effectiveError =
    verifyError ??
    (hasInvalidTokenFormat
      ? 'El enlace de verificación no contiene un formato de token válido.'
      : null)
  const effectiveVerifying =
    !effectiveVerified && !effectiveError && Boolean(token) && !hasFinishedVerify

  // Invariant 2.2: Ensure referrer policy is set to prevent email scanner token leakage
  useEffect(() => {
    let meta = document.querySelector('meta[name="referrer"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'referrer')
      meta.setAttribute('content', 'no-referrer')
      document.head.appendChild(meta)
    }
  }, [])

  // Auto-verify on mount via POST (protects against GET email prefetching while removing extra click)
  useEffect(() => {
    if (!hasResolvedInitialAuth || alreadyVerified || !token) return

    const validation = VerifyEmailInputSchema.safeParse({ token })
    if (!validation.success) return

    if (hasTriggeredVerifyRef.current) return
    hasTriggeredVerifyRef.current = true

    let cancelled = false

    void (async () => {
      try {
        await authApi.verifyEmail(validation.data)
        if (cancelled) return

        setIsVerified(true)

        if (isAuthenticated && user) {
          const verifiedUser = { ...user, emailVerified: true }
          await authStore.saveProfile(verifiedUser)
          queryClient.setQueryData(AUTH_QUERY_KEY, verifiedUser)
        }
        void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY })
      } catch (err: unknown) {
        if (cancelled) return
        if (err instanceof AuthApiError) {
          setVerifyError(err.message)
        } else {
          setVerifyError('No pudimos verificar tu correo. El enlace puede haber expirado.')
        }
      } finally {
        if (!cancelled) {
          setHasFinishedVerify(true)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [alreadyVerified, hasResolvedInitialAuth, isAuthenticated, queryClient, token, user])

  // Auto-redirect to / after 2s when verified with an active session
  useEffect(() => {
    if (!effectiveVerified || !isAuthenticated) return
    const timer = window.setTimeout(() => {
      void navigate({ to: '/', replace: true })
    }, AUTO_REDIRECT_DELAY_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [effectiveVerified, isAuthenticated, navigate])

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault()
    const targetEmail = isAuthenticated && user ? user.email : resendEmail
    if (!targetEmail || isResending) return

    if (turnstileEnabled && !turnstileToken) {
      setResendError('Completa la verificación de seguridad e intenta de nuevo.')
      return
    }

    setIsResending(true)
    setResendError(null)

    try {
      await authApi.resendVerification({
        email: targetEmail,
        ...(turnstileToken ? { turnstileToken } : {}),
      })
      setResendSuccess(true)
    } catch (err: unknown) {
      if (turnstileEnabled) {
        setTurnstileToken(null)
        setTurnstileResetSeq((seq) => seq + 1)
      }
      if (err instanceof AuthApiError) {
        setResendError(err.message)
      } else {
        setResendError('Error al solicitar un nuevo enlace. Intenta más tarde.')
      }
    } finally {
      setIsResending(false)
    }
  }

  return (
    <div className="w-full max-w-[390px] mx-auto flex-1 flex flex-col justify-between py-2">
      {/* Encabezado */}
      <section className="space-y-4">
        <div className="text-center pt-8 pb-3 space-y-1.5">
          <h1 className="font-brand-tagline text-[30px] leading-tight font-semibold tracking-tight text-[#1F0F1E]">
            Verificación de Correo
          </h1>
          <p className="font-brand-tagline text-[15px] font-medium text-[#1F0F1E]/85 tracking-[-0.01em]">
            Protegiendo la privacidad de su espacio
          </p>
        </div>
      </section>

      {/* Contenido principal */}
      <section className="space-y-4 my-auto pt-1 pb-1">
        {effectiveVerified ? (
          /* Case A: Success (immediate auto-verify complete) */
          <div className="text-center space-y-5 py-6 px-5 rounded-[26px] bg-white/65 backdrop-blur-xl border border-white/85 shadow-[0_14px_34px_rgba(42,24,41,0.1)]">
            <div className="w-14 h-14 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold text-[#18181B]">
                {alreadyVerified ? '¡Tu correo ya está verificado!' : '¡Correo verificado!'}
              </h2>
              <p className="text-[13.5px] text-[#3A1E37]/80 leading-relaxed">
                {isAuthenticated
                  ? 'Tu cuenta está lista. Redirigiendo a tu espacio...'
                  : 'Tu cuenta quedó validada. Ya puedes iniciar sesión.'}
              </p>
            </div>

            <div className="pt-1">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => void navigate({ to: '/', replace: true })}
                  className="relative w-full h-[54px] rounded-full text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 active:scale-[0.985] transition-transform cursor-pointer drop-shadow-[0_10px_22px_rgba(24,24,27,0.28)]"
                >
                  <img
                    src={lazusChromeButton}
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                  />
                  <span className="relative z-10 flex items-center gap-2">
                    <span>Ir a mi espacio</span>
                    <ArrowRight className="w-4 h-4 text-white/95" strokeWidth={2.2} />
                  </span>
                </button>
              ) : (
                <Link
                  to="/login"
                  className="relative w-full h-[54px] rounded-full text-white text-[15px] font-semibold tracking-tight inline-flex items-center justify-center gap-2 active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.28)]"
                >
                  <img
                    src={lazusChromeButton}
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                  />
                  <span className="relative z-10 inline-flex items-center gap-2">
                    <span>Iniciar sesión</span>
                    <ArrowRight className="w-4 h-4 text-white/95" strokeWidth={2.2} />
                  </span>
                </Link>
              )}
            </div>
          </div>
        ) : effectiveVerifying ? (
          /* Case B: Auto-verifying in progress */
          <div className="text-center space-y-4 py-8 px-5 rounded-[26px] bg-white/60 backdrop-blur-xl border border-white/80 shadow-[0_14px_34px_rgba(42,24,41,0.08)]">
            <div className="w-12 h-12 rounded-full bg-white/85 border border-white text-[var(--brand-magenta)] flex items-center justify-center mx-auto shadow-xs">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <div className="space-y-1">
              <h2 className="text-[16px] font-semibold text-[#1F0F1E]">
                Confirmando tu correo...
              </h2>
              <p className="text-[13px] text-[#3A1E37]/75">
                Solo tomará un instante.
              </p>
            </div>
          </div>
        ) : (
          /* Case C: Invalid, missing or expired token -> Recovery / Resend Flow */
          <div className="space-y-4 pt-1">
            <div className="flex items-start gap-3 p-3.5 rounded-[18px] bg-white/60 backdrop-blur-md border border-amber-500/25 text-amber-950 text-xs shadow-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <p className="font-semibold">
                  {!token ? 'Enlace incompleto' : 'Enlace expirado o inválido'}
                </p>
                <p className="text-amber-900/85 mt-0.5">
                  {effectiveError ||
                    (!token
                      ? 'No detectamos un token en la dirección del enlace.'
                      : 'Este enlace de verificación ya fue utilizado o ha caducado.')}
                </p>
              </div>
            </div>

            {resendSuccess ? (
              <div className="text-center space-y-3 py-5 px-4 rounded-[22px] bg-white/65 backdrop-blur-xl border border-white/85 shadow-sm">
                <div className="w-12 h-12 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <p className="text-[13.5px] text-[#3A1E37]/85">
                  Hemos enviado un nuevo enlace a tu correo. Revisa tu bandeja de entrada o spam.
                </p>
                {isAuthenticated && (
                  <Link
                    to="/"
                    className="inline-block text-[13px] text-[#1F0F1E] font-semibold hover:underline underline-offset-2"
                  >
                    Volver a mi espacio
                  </Link>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {resendError && (
                  <div className="p-3 rounded-[15px] bg-rose-500/10 border border-rose-500/20 text-rose-800 text-xs font-medium">
                    {resendError}
                  </div>
                )}

                {isAuthenticated && user ? (
                  /* Authenticated 1-click resend without typing email */
                  <div className="space-y-3 rounded-[22px] bg-white/55 backdrop-blur-xl border border-white/80 p-4 shadow-xs">
                    <p className="text-[13.5px] text-[#3A1E37]/85">
                      ¿Deseas que te enviemos un nuevo enlace a{' '}
                      <span className="font-semibold text-[#1F0F1E]">{user.email}</span>?
                    </p>
                    <TurnstileField onToken={setTurnstileToken} resetSeq={turnstileResetSeq} />
                    <button
                      type="button"
                      onClick={handleResend}
                      disabled={isResending}
                      className="relative w-full h-[54px] rounded-full text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 active:scale-[0.985] transition-transform cursor-pointer disabled:opacity-60 drop-shadow-[0_10px_22px_rgba(24,24,27,0.28)]"
                    >
                      <img
                        src={lazusChromeButton}
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                      />
                      <span className="relative z-10 flex items-center gap-2">
                        {isResending ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-white" />
                            <span>Enviando enlace...</span>
                          </>
                        ) : (
                          <>
                            <span>Reenviar nuevo enlace</span>
                            <Send className="w-4 h-4 text-white/95" strokeWidth={1.9} />
                          </>
                        )}
                      </span>
                    </button>
                    <div className="text-center pt-1">
                      <Link
                        to="/"
                        className="text-[13px] font-medium text-[#2A1829]/85 hover:text-[#1F0F1E] transition-colors"
                      >
                        Ir a mi espacio por ahora
                      </Link>
                    </div>
                  </div>
                ) : (
                  /* Unauthenticated resend: provide email field */
                  <form onSubmit={handleResend} className="space-y-3">
                    <p className="text-[13.5px] text-[#2A1829]/85">
                      Ingresa tu correo para recibir un nuevo enlace de activación:
                    </p>
                    <div className="bg-white/50 backdrop-blur-md border border-[#EAEAEA]/80 rounded-[15px] px-3.5 h-12 flex items-center gap-3 shadow-sm focus-within:border-[#18181B]/40 focus-within:bg-white transition-all">
                      <Mail
                        className="w-4 h-4 text-[#A1A1AA] flex-shrink-0"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                      <input
                        type="email"
                        required
                        value={resendEmail}
                        onChange={(e) => setResendEmail(e.target.value)}
                        placeholder="tu@correo.com"
                        className="w-full bg-transparent border-0 p-0 text-[14.5px] text-[#18181B] placeholder-[#A1A1AA] focus:ring-0 focus:outline-none"
                      />
                    </div>
                    <TurnstileField onToken={setTurnstileToken} resetSeq={turnstileResetSeq} />
                    <button
                      type="submit"
                      disabled={isResending || !resendEmail}
                      className="relative w-full h-[54px] rounded-full text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 active:scale-[0.985] transition-transform cursor-pointer disabled:opacity-60 drop-shadow-[0_10px_22px_rgba(24,24,27,0.28)]"
                    >
                      <img
                        src={lazusChromeButton}
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                      />
                      <span className="relative z-10 flex items-center gap-2">
                        {isResending ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-white" />
                            <span>Solicitando enlace...</span>
                          </>
                        ) : (
                          <>
                            <span>Enviar nuevo enlace</span>
                            <Send className="w-4 h-4 text-white/95" strokeWidth={1.9} />
                          </>
                        )}
                      </span>
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Footer */}
      <footer className="pt-2 pb-1 text-center">
        <Link
          to="/"
          className="text-[13.5px] font-medium text-[#2A1829]/85 hover:text-[#1F0F1E] transition-colors"
        >
          Volver a la aplicación
        </Link>
      </footer>
    </div>
  )
}
