import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { motion, useReducedMotion } from 'framer-motion'
import { Eye, EyeOff, Lock, Mail } from 'lucide-react'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import { LoginInputSchema } from '../../../../shared'
import { AuthApiError } from '../api/auth.api'
import { useAuth } from '../hooks/useAuth'
import { useRetryAfterCountdown } from '../hooks/useRetryAfterCountdown'
import { authTransitionStore } from '../store/authTransition'
import { AUTH_MIN_SPLASH_MS, AuthSubmitMorph, type AuthSubmitPhase } from './AuthSubmitMorph'
import { GoogleAuthButton } from './GoogleAuthButton'

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  cancelled: 'Cancelaste el inicio de sesión con Google. Puedes intentarlo nuevamente cuando quieras.',
  unverified_email: 'Tu cuenta de Google debe tener un correo electrónico verificado para continuar.',
  expired: 'La solicitud con Google caducó. Por favor intenta iniciar sesión otra vez.',
  invalid_state: 'La verificación de seguridad con Google falló. Intenta nuevamente.',
  not_configured: 'El inicio de sesión con Google no está disponible en este momento.',
  failed: 'No pudimos completar el inicio de sesión con Google. Intenta nuevamente.',
}

export function LoginForm() {
  const { login, isLoggingIn, beginAuthTransition, finishAuthTransition } = useAuth()
  const navigate = useNavigate()
  const shouldReduceMotion = useReducedMotion()
  const search = useSearch({ strict: false }) as { redirect?: string; oauth_error?: string }
  const redirectTarget = search.redirect
  const oauthErrorMessage = search.oauth_error
    ? OAUTH_ERROR_MESSAGES[search.oauth_error] || OAUTH_ERROR_MESSAGES.failed
    : null

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitPhase, setSubmitPhase] = useState<AuthSubmitPhase>('idle')
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [dismissedOAuthError, setDismissedOAuthError] = useState(false)
  const isMountedRef = useRef(true)
  const visibleServerError = serverError ?? (dismissedOAuthError ? null : oauthErrorMessage)

  const { isRateLimited, formattedTime, startCountdown } = useRetryAfterCountdown()

  useEffect(() => {
    isMountedRef.current = true
    if (search.oauth_error) {
      authTransitionStore.clearPendingOAuthBurst()
    }
    return () => {
      isMountedRef.current = false
      finishAuthTransition()
    }
  }, [finishAuthTransition, search.oauth_error])

  const handleBurstComplete = useCallback(() => {
    finishAuthTransition()
    if (redirectTarget && redirectTarget.startsWith('/') && !redirectTarget.startsWith('//')) {
      window.location.href = redirectTarget
    } else {
      void navigate({ to: '/', replace: true })
    }
  }, [finishAuthTransition, navigate, redirectTarget])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isRateLimited || isLoggingIn || submitPhase !== 'idle') return

    setServerError(null)
    setDismissedOAuthError(true)
    setFieldErrors({})

    const validation = LoginInputSchema.safeParse({ email, password })
    if (!validation.success) {
      const issues = validation.error.flatten().fieldErrors
      setFieldErrors({
        email: issues.email?.[0],
        password: issues.password?.[0],
      })
      return
    }

    const startedAt = Date.now()
    beginAuthTransition()
    setSubmitPhase('loading')

    try {
      await login(validation.data)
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
      }
      if (err instanceof AuthApiError) {
        if (err.status === 429 && err.retryAfter) {
          startCountdown(err.retryAfter)
          setServerError(
            `Demasiados intentos de acceso. Por seguridad, espera ${err.retryAfter} segundos antes de volver a intentar.`
          )
          return
        }
        setServerError(err.message)
      } else {
        setServerError('No pudimos conectar con el servidor. Revisa tu conexión.')
      }
    }
  }

  const isBusy = isLoggingIn || submitPhase !== 'idle'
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
          <h1 className="sr-only">LazUs</h1>
          <img
            src={lazusWordmark}
            alt="LazUs"
            decoding="async"
            className="h-[64px] w-auto mx-auto object-contain drop-shadow-[0_10px_18px_rgba(24,24,27,0.18)] select-none pointer-events-none"
          />
          <p className="font-brand-tagline text-[15.5px] font-medium leading-snug text-[#1F0F1E]/90 tracking-[-0.01em]">
            El espacio compartido para los dos.
          </p>
          <p className="text-[12.5px] text-[#3A1E37]/80 leading-snug max-w-[300px] mx-auto">
            Aplicación privada para parejas: preguntas diarias, notas, recuerdos y mural mensual.
          </p>
        </div>
      </motion.section>

      {/* Formulario y Controles */}
      <section className="space-y-4 my-auto pt-1 pb-1">
        <div className="space-y-4 pt-1">
          <motion.div
            className={`space-y-4 ${isFadingOut ? 'pointer-events-none' : ''}`}
            animate={isFadingOut ? { opacity: 0, scale: 0.97 } : { opacity: 1, scale: 1 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
          >
            {/* Botón de Google */}
            <GoogleAuthButton redirect={redirectTarget} disabled={isBusy || isRateLimited} />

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
                  <p className="font-semibold">Acceso pausado por seguridad</p>
                  <p className="text-amber-800/90">
                    Podrás reintentar en <span className="font-mono font-bold">{formattedTime}</span>
                  </p>
                </div>
              </div>
            )}

            {/* Server Error Message */}
            {visibleServerError && !isRateLimited && (
              <div
                role="alert"
                className="p-3 rounded-[15px] bg-rose-500/10 border border-rose-500/20 text-rose-800 text-xs font-medium"
              >
                {visibleServerError}
              </div>
            )}
          </motion.div>

          {/* Campos de texto */}
          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
            <motion.div
              className={`space-y-3 ${isFadingOut ? 'pointer-events-none' : ''}`}
              animate={isFadingOut ? { opacity: 0, scale: 0.97 } : { opacity: 1, scale: 1 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
            >
              {/* Correo */}
              <div>
                <div
                  className={`bg-white/50 backdrop-blur-md border rounded-[15px] px-3.5 h-12 flex items-center gap-3 shadow-sm focus-within:border-[#18181B]/40 focus-within:bg-white transition-all ${
                    fieldErrors.email ? 'border-rose-500/60' : 'border-[#EAEAEA]/80'
                  }`}
                >
                  <Mail className="w-4 h-4 text-[#A1A1AA] flex-shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }))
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

              {/* Contraseña */}
              <div>
                <div
                  className={`bg-white/50 backdrop-blur-md border rounded-[15px] px-3.5 h-12 flex items-center gap-3 shadow-sm focus-within:border-[#18181B]/40 focus-within:bg-white transition-all ${
                    fieldErrors.password ? 'border-rose-500/60' : 'border-[#EAEAEA]/80'
                  }`}
                >
                  <Lock className="w-4 h-4 text-[#A1A1AA] flex-shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }))
                    }}
                    disabled={isBusy || isRateLimited}
                    placeholder="Tu contraseña"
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
              </div>

              <div className="flex justify-end pt-0.5">
                <Link
                  to="/forgot-password"
                  className="text-[12.5px] font-medium text-[#2A1829]/80 hover:text-[#2A1829] transition-colors"
                >
                  ¿Olvidaste tu contraseña?
                </Link>
              </div>
            </motion.div>

            {/* Botón Acceder (Liquid Chrome 3D Capsule -> Rising Checkmark Bubble -> Burst) */}
            <div className="pt-1.5">
              <AuthSubmitMorph
                phase={submitPhase}
                disabled={isRateLimited}
                idleLabel="Acceder"
                loadingLabel="Iniciando sesión..."
                rateLimitedLabel={isRateLimited ? `Espera ${formattedTime}` : undefined}
                onBurstComplete={handleBurstComplete}
              />
            </div>
          </form>
        </div>
      </section>

      {/* Footer */}
      <motion.footer
        className={`pt-2 pb-1 space-y-1.5 text-center ${isFadingOut ? 'pointer-events-none' : ''}`}
        animate={isFadingOut ? { opacity: 0, y: 10 } : { opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
      >
        <p className="text-[13.5px] text-[#2A1829]/80">
          ¿Aún no tienen su espacio?
          <Link
            to="/register"
            search={redirectTarget ? { redirect: redirectTarget } : undefined}
            className="font-semibold text-[#1F0F1E] hover:underline underline-offset-2 ml-1"
          >
            Crear cuenta
          </Link>
        </p>
        <p className="text-[11.5px] text-[#2A1829]/70 leading-relaxed">
          Al continuar aceptas las{' '}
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