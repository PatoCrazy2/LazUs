import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { motion, useReducedMotion } from 'framer-motion'
import { Check, Eye, EyeOff, Lock, Mail, User, X } from 'lucide-react'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import { RegisterInputSchema, sanitizeInternalRedirect } from '../../../../shared'
import { AuthApiError } from '../api/auth.api'
import { useAuth } from '../hooks/useAuth'
import { useRetryAfterCountdown } from '../hooks/useRetryAfterCountdown'
import { AUTH_MIN_SPLASH_MS, AuthSubmitMorph, type AuthSubmitPhase } from './AuthSubmitMorph'
import { GoogleAuthButton } from './GoogleAuthButton'
import { TurnstileField } from './TurnstileField'
import { isTurnstileEnabled } from '../lib/turnstile'

export function RegisterForm() {
  const { register, isRegistering, beginAuthTransition, finishAuthTransition } = useAuth()
  const navigate = useNavigate()
  const shouldReduceMotion = useReducedMotion()
  const search = useSearch({ strict: false }) as { redirect?: string }
  const redirectTarget = search.redirect

  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitPhase, setSubmitPhase] = useState<AuthSubmitPhase>('idle')

  const [fieldErrors, setFieldErrors] = useState<{
    displayName?: string
    email?: string
    password?: string
  }>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const turnstileEnabled = isTurnstileEnabled()
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileResetSeq, setTurnstileResetSeq] = useState(0)
  const isMountedRef = useRef(true)

  const { isRateLimited, formattedTime, startCountdown } = useRetryAfterCountdown()

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      finishAuthTransition()
    }
  }, [finishAuthTransition])

  const handleBurstComplete = useCallback(() => {
    finishAuthTransition()
    const safeRedirect = sanitizeInternalRedirect(redirectTarget)
    if (safeRedirect) {
      window.location.href = safeRedirect
    } else {
      void navigate({ to: '/', replace: true })
    }
  }, [finishAuthTransition, navigate, redirectTarget])

  // Real-time password criteria
  const hasMinLength = password.length >= 8
  const hasLetter = /[A-Za-z]/.test(password)
  const hasNumber = /\d/.test(password)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isRateLimited || isRegistering || submitPhase !== 'idle') return

    setServerError(null)
    setFieldErrors({})

    const validation = RegisterInputSchema.safeParse({
      displayName,
      email,
      password,
      ...(turnstileToken ? { turnstileToken } : {}),
    })
    if (!validation.success) {
      const issues = validation.error.flatten().fieldErrors
      setFieldErrors({
        displayName: issues.displayName?.[0],
        email: issues.email?.[0],
        password: issues.password?.[0],
      })
      return
    }

    if (turnstileEnabled && !turnstileToken) {
      setServerError('Completa la verificación de seguridad e intenta de nuevo.')
      return
    }

    const startedAt = Date.now()
    beginAuthTransition()
    setSubmitPhase('loading')

    try {
      await register(validation.data)
      if (!shouldReduceMotion) {
        const remainingSplashMs = AUTH_MIN_SPLASH_MS - (Date.now() - startedAt)
        if (remainingSplashMs > 0) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, remainingSplashMs)
          })
        }
      }
      if (isMountedRef.current) {
        setSubmitPhase('success')
      }
    } catch (err: unknown) {
      finishAuthTransition()
      if (isMountedRef.current) {
        setSubmitPhase('idle')
        if (turnstileEnabled) {
          setTurnstileToken(null)
          setTurnstileResetSeq((seq) => seq + 1)
        }
      }
      if (err instanceof AuthApiError) {
        if (err.status === 429 && err.retryAfter) {
          startCountdown(err.retryAfter)
          setServerError(
            `Demasiadas solicitudes de registro. Por seguridad, espera ${err.retryAfter} segundos.`
          )
          return
        }
        setServerError(err.message)
      } else {
        setServerError('No pudimos conectar con el servidor. Revisa tu conexión.')
      }
    }
  }

  const isBusy = isRegistering || submitPhase !== 'idle'
  const isFadingOut = submitPhase === 'success'

  return (
    <div className="font-ui-soft w-full max-w-[390px] mx-auto flex-1 flex flex-col justify-between py-2">
      {/* Encabezado Liquid Chrome */}
      <motion.section
        className="space-y-4"
        animate={isFadingOut ? { opacity: 0, y: -10, scale: 0.97 } : { opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: 'easeOut' }}
      >
        <div className="text-center pt-8 pb-3 space-y-2">
          <h1 className="sr-only">Crea tu cuenta en LazUs</h1>
          <img
            src={lazusWordmark}
            alt="LazUs"
            decoding="async"
            className="h-[64px] w-auto mx-auto object-contain drop-shadow-[0_10px_18px_rgba(24,24,27,0.18)] select-none pointer-events-none"
          />
          <p className="font-brand-tagline text-[15.5px] font-medium leading-snug text-[#1F0F1E]/90 tracking-[-0.01em]">
            El espacio compartido para los dos comienza aquí.
          </p>
        </div>
      </motion.section>

      {/* Formulario */}
      <section className="space-y-4 my-auto pt-1 pb-1">
        <div className="space-y-4 pt-1">
          <motion.div
            className={`space-y-4 ${isFadingOut ? 'pointer-events-none' : ''}`}
            animate={isFadingOut ? { opacity: 0, scale: 0.97 } : { opacity: 1, scale: 1 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
          >
            {/* Botón de Google */}
            <GoogleAuthButton
              label="Registrarse con Google"
              redirect={redirectTarget}
              disabled={isBusy || isRateLimited}
            />

            {/* Separador "o" */}
            <div className="relative py-0.5 flex items-center justify-center">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-white/60" />
              </div>
              <span className="relative bg-white/85 backdrop-blur-sm px-2.5 py-0.5 rounded-md text-[12px] text-[#5C3D58] font-medium shadow-xs">
                o
              </span>
            </div>

            {/* 429 Rate Limit Warning Banner */}
            {isRateLimited && (
              <div
                role="alert"
                className="p-3.5 rounded-[15px] bg-amber-500/10 border border-amber-500/20 text-amber-900 text-xs flex items-center gap-2.5 animate-pulse"
              >
                <Lock className="w-4 h-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">Registro pausado por seguridad</p>
                  <p className="text-amber-800/90">
                    Podrás volver a intentar en <span className="font-mono font-bold">{formattedTime}</span>
                  </p>
                </div>
              </div>
            )}

            {/* Server Error Message */}
            {serverError && !isRateLimited && (
              <div
                role="alert"
                className="p-3 rounded-[15px] bg-rose-500/10 border border-rose-500/20 text-rose-800 text-xs font-medium"
              >
                {serverError}
              </div>
            )}
          </motion.div>

          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
            <motion.div
              className={`space-y-3 ${isFadingOut ? 'pointer-events-none' : ''}`}
              animate={isFadingOut ? { opacity: 0, scale: 0.97 } : { opacity: 1, scale: 1 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
            >
              {/* Display Name Field */}
              <div>
                <div
                  className={`bg-white/50 backdrop-blur-md border rounded-[15px] px-3.5 h-12 flex items-center gap-3 shadow-sm focus-within:border-[#18181B]/40 focus-within:bg-white transition-all ${
                    fieldErrors.displayName ? 'border-rose-500/60' : 'border-[#EAEAEA]/80'
                  }`}
                >
                  <User className="w-4 h-4 text-[#A1A1AA] flex-shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <input
                    id="register-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value)
                      if (fieldErrors.displayName) {
                        setFieldErrors((prev) => ({ ...prev, displayName: undefined }))
                      }
                    }}
                    disabled={isBusy || isRateLimited}
                    placeholder="Tu nombre"
                    className="w-full bg-transparent border-0 p-0 text-[14.5px] text-[#18181B] placeholder-[#A1A1AA] focus:ring-0 focus:outline-none disabled:opacity-50"
                  />
                </div>
                {fieldErrors.displayName && (
                  <p className="text-rose-600 text-xs mt-1 pl-1 font-medium">{fieldErrors.displayName}</p>
                )}
              </div>

              {/* Email Field */}
              <div>
                <div
                  className={`bg-white/50 backdrop-blur-md border rounded-[15px] px-3.5 h-12 flex items-center gap-3 shadow-sm focus-within:border-[#18181B]/40 focus-within:bg-white transition-all ${
                    fieldErrors.email ? 'border-rose-500/60' : 'border-[#EAEAEA]/80'
                  }`}
                >
                  <Mail className="w-4 h-4 text-[#A1A1AA] flex-shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <input
                    id="register-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (fieldErrors.email) {
                        setFieldErrors((prev) => ({ ...prev, email: undefined }))
                      }
                    }}
                    disabled={isBusy || isRateLimited}
                    placeholder="tu@correo.com"
                    className="w-full bg-transparent border-0 p-0 text-[14.5px] text-[#18181B] placeholder-[#A1A1AA] focus:ring-0 focus:outline-none disabled:opacity-50"
                  />
                </div>
                {fieldErrors.email && (
                  <p className="text-rose-600 text-xs mt-1 pl-1 font-medium">{fieldErrors.email}</p>
                )}
              </div>

              {/* Password Field */}
              <div>
                <div
                  className={`bg-white/50 backdrop-blur-md border rounded-[15px] px-3.5 h-12 flex items-center gap-3 shadow-sm focus-within:border-[#18181B]/40 focus-within:bg-white transition-all ${
                    fieldErrors.password ? 'border-rose-500/60' : 'border-[#EAEAEA]/80'
                  }`}
                >
                  <Lock className="w-4 h-4 text-[#A1A1AA] flex-shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <input
                    id="register-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }))
                      }
                    }}
                    disabled={isBusy || isRateLimited}
                    placeholder="Crea una contraseña"
                    className="w-full bg-transparent border-0 p-0 text-[14.5px] text-[#18181B] placeholder-[#A1A1AA] focus:ring-0 focus:outline-none disabled:opacity-50"
                  />
                  {/* Control interactivo con contraste WCAG 1.4.11 (>= 3:1) */}
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                    className="text-[#71717A] hover:text-[#18181B] focus:text-[#18181B] p-1 transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" strokeWidth={1.8} />
                    ) : (
                      <Eye className="w-4 h-4" strokeWidth={1.8} />
                    )}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="text-rose-600 text-xs mt-1 pl-1 font-medium">{fieldErrors.password}</p>
                )}

                {/* Password strength checklist (Stitch light style) */}
                <div className="mt-2.5 p-3 rounded-[15px] bg-white/60 backdrop-blur-sm border border-[#EAEAEA]/80 space-y-1.5 text-[11.5px]">
                  <div className="flex items-center gap-1.5">
                    {hasMinLength ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <X className="w-3.5 h-3.5 text-[#A1A1AA]" />
                    )}
                    <span className={hasMinLength ? 'text-emerald-800 font-medium' : 'text-[#71717A]'}>
                      Al menos 8 caracteres
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {hasLetter ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <X className="w-3.5 h-3.5 text-[#A1A1AA]" />
                    )}
                    <span className={hasLetter ? 'text-emerald-800 font-medium' : 'text-[#71717A]'}>
                      Al menos una letra
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {hasNumber ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <X className="w-3.5 h-3.5 text-[#A1A1AA]" />
                    )}
                    <span className={hasNumber ? 'text-emerald-800 font-medium' : 'text-[#71717A]'}>
                      Al menos un número
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Invisible-by-default anti-bot verification (renders only if VITE_TURNSTILE_SITE_KEY is set) */}
            <TurnstileField onToken={setTurnstileToken} resetSeq={turnstileResetSeq} />

            {/* Submit Button (Liquid Chrome 3D Capsule -> Rising Checkmark Bubble -> Burst) */}
            <div className="pt-1.5">
              <AuthSubmitMorph
                phase={submitPhase}
                disabled={isRateLimited}
                idleLabel="Crear cuenta"
                loadingLabel="Creando tu cuenta..."
                rateLimitedLabel={isRateLimited ? `Espera ${formattedTime}` : undefined}
                onBurstComplete={handleBurstComplete}
              />
            </div>
          </form>
        </div>
      </section>

      {/* Switch to Login */}
      <motion.footer
        className={`pt-2 pb-1 space-y-1.5 text-center ${isFadingOut ? 'pointer-events-none' : ''}`}
        animate={isFadingOut ? { opacity: 0, y: 10 } : { opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
      >
        <p className="text-[13.5px] text-[#2A1829]/80">
          ¿Ya tienes una cuenta?
          <Link
            to="/login"
            search={redirectTarget ? { redirect: redirectTarget } : undefined}
            className="font-semibold text-[#1F0F1E] hover:underline underline-offset-2 ml-1"
          >
            Iniciar sesión
          </Link>
        </p>
        <p className="text-[11.5px] text-[#2A1829]/70 leading-relaxed">
          Al crear cuenta aceptas las{' '}
          <Link to="/terms" className="underline underline-offset-2 hover:text-[#1F0F1E]">
            Condiciones del Servicio
          </Link>{' '}
          y la{' '}
          <Link to="/privacy" className="underline underline-offset-2 hover:text-[#1F0F1E]">
            Política de Privacidad
          </Link>
          .
        </p>
      </motion.footer>
    </div>
  )
}