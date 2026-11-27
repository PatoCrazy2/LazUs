import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react'
import React, { useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import { LoginInputSchema } from '../../../../shared'
import { AuthApiError } from '../api/auth.api'
import { useAuth } from '../hooks/useAuth'
import { useRetryAfterCountdown } from '../hooks/useRetryAfterCountdown'
import { GoogleAuthButton } from './GoogleAuthButton'

export function LoginForm() {
  const { login, isLoggingIn } = useAuth()
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as { redirect?: string }
  const redirectTarget = search.redirect

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})
  const [serverError, setServerError] = useState<string | null>(null)

  const { isRateLimited, formattedTime, startCountdown } = useRetryAfterCountdown()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isRateLimited || isLoggingIn) return

    setServerError(null)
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

    try {
      await login(validation.data)
      if (redirectTarget && redirectTarget.startsWith('/')) {
        window.location.href = redirectTarget
      } else {
        void navigate({ to: '/' })
      }
    } catch (err: unknown) {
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

  return (
    <div className="font-ui-soft w-full max-w-[390px] mx-auto flex-1 flex flex-col justify-between py-2">
      {/* Encabezado Liquid Chrome */}
      <section className="space-y-4">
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
        </div>
      </section>

      {/* Formulario y Controles */}
      <section className="space-y-4 my-auto pt-1 pb-1">
        <div className="space-y-4 pt-1">
          {/* Botón de Google */}
          <GoogleAuthButton redirect={redirectTarget} disabled={isLoggingIn || isRateLimited} />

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
          {serverError && !isRateLimited && (
            <div
              role="alert"
              className="p-3 rounded-[15px] bg-rose-500/10 border border-rose-500/20 text-rose-800 text-xs font-medium"
            >
              {serverError}
            </div>
          )}

          {/* Campos de texto */}
          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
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
                  disabled={isLoggingIn || isRateLimited}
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
                  disabled={isLoggingIn || isRateLimited}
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

            {/* Botón Acceder (Liquid Chrome 3D Capsule) */}
            <div className="pt-1.5">
              <button
                type="submit"
                disabled={isLoggingIn || isRateLimited}
                className="relative w-full h-[54px] rounded-full text-white text-[15px] font-semibold tracking-tight flex items-center justify-center gap-2 active:scale-[0.985] transition-transform cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed drop-shadow-[0_10px_22px_rgba(24,24,27,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/85 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
              >
                <img
                  src={lazusChromeButton}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                />
                <span className="relative z-10 flex items-center justify-center gap-2">
                  {isLoggingIn ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                      <span>Iniciando sesión...</span>
                    </>
                  ) : isRateLimited ? (
                    <span>Espera {formattedTime}</span>
                  ) : (
                    <>
                      <span>Acceder</span>
                      <ArrowRight className="w-4 h-4 text-white/95" strokeWidth={2.2} />
                    </>
                  )}
                </span>
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Footer */}
      <footer className="pt-2 pb-1 space-y-1.5 text-center">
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
        <p className="text-[11.5px] text-[#2A1829]/70">
          Al continuar aceptas los{' '}
          <span className="underline underline-offset-2 hover:text-[#1F0F1E] cursor-pointer">
            Términos y Condiciones
          </span>
        </p>
      </footer>
    </div>
  )
}