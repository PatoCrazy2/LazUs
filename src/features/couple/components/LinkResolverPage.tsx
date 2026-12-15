import { useNavigate, useParams } from '@tanstack/react-router'
import { motion, useReducedMotion } from 'framer-motion'
import { AlertCircle, ArrowLeft, Link2Off, RefreshCw, Sparkles } from 'lucide-react'
import { memo, useEffect, useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import lazusWordmark from '../../../assets/lazus-wordmark.webp'
import { LiquidCrystalCard } from '../../../components/ui/LiquidCrystalCard'
import { LiquidSilkBackground } from '../../../components/ui/LiquidSilkBackground'
import { extractFirstName } from '../../../lib/displayName'
import { useAuth } from '../../auth/hooks/useAuth'
import { useCouple, useResolveIdentifier } from '../hooks/useCouple'
import { requestGyroscopePermissionFromGesture } from '../hooks/useViscousGyroscope'
import { AutoClaimSuccess } from './AutoClaimSuccess'
import { ContactlessChromeWaves } from './NfcTapToPayRadar'
import { shouldRedirectOwnedLinkToTap } from './onboarding.utils'
import { PairingRitualScreen } from './PairingRitualScreen'

const EASE_SILK = [0.22, 1, 0.36, 1] as const

export type LinkStatusVariant = 'error' | 'owned_by_me' | 'already_paired' | 'invalid'

export interface LinkStatusCardProps {
  variant: LinkStatusVariant
  errorMessage?: string | null
  hasPartner?: boolean
  onPrimaryAction: () => void
  onSecondaryAction?: () => void
}

/**
 * Presentational liquid-crystal status screen for non-auto-claim link outcomes
 * (`error`, `owned_by_me`, `already_paired`, `invalid`), aligned with Auth & Paso 1.
 */
export const LinkStatusCard = memo(function LinkStatusCard({
  variant,
  errorMessage,
  hasPartner = false,
  onPrimaryAction,
  onSecondaryAction,
}: LinkStatusCardProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())

  const config = (() => {
    switch (variant) {
      case 'error':
        return {
          eyebrow: 'Error de conexión',
          title: 'No se pudo vincular',
          description:
            errorMessage || 'Ocurrió un error al verificar tu pulsera. Intenta de nuevo.',
          primaryLabel: 'Reintentar',
          secondaryLabel: 'Volver al inicio',
          icon: (
            <AlertCircle
              className="w-7 h-7 text-white drop-shadow-[0_1px_6px_rgba(255,255,255,0.68)]"
              strokeWidth={2}
            />
          ),
          primaryIcon: <RefreshCw className="w-4 h-4" strokeWidth={2.2} />,
        }
      case 'owned_by_me':
        return {
          eyebrow: 'Tu pulsera',
          title: 'Esta pulsera ya es tuya',
          description: hasPartner
            ? 'Ya está asociada a tu perfil y conectada a tu espacio compartido.'
            : 'Ya está asociada a tu cuenta. Ahora solo falta unirte con tu pareja.',
          primaryLabel: hasPartner ? 'Ir a mi espacio' : 'Vincular con mi pareja',
          secondaryLabel: null,
          icon: <ContactlessChromeWaves />,
          primaryIcon: hasPartner ? (
            <ArrowLeft className="w-4 h-4" strokeWidth={2.2} />
          ) : (
            <Sparkles className="w-4 h-4" strokeWidth={2.2} />
          ),
        }
      case 'already_paired':
        return {
          eyebrow: 'Pulsera en uso',
          title: 'Pulsera ya vinculada',
          description:
            'Esta pulsera ya pertenece a una pareja activa en LazUs y no puede reclamarse de nuevo.',
          primaryLabel: 'Ir a mi espacio',
          secondaryLabel: null,
          icon: (
            <Link2Off
              className="w-7 h-7 text-white drop-shadow-[0_1px_6px_rgba(255,255,255,0.68)]"
              strokeWidth={2}
            />
          ),
          primaryIcon: <ArrowLeft className="w-4 h-4" strokeWidth={2.2} />,
        }
      case 'invalid':
      default:
        return {
          eyebrow: 'Enlace no válido',
          title: 'Enlace no disponible',
          description:
            'El código o pulsera no existe o ha caducado. Verifica con tu pareja e intenta de nuevo.',
          primaryLabel: 'Ir a mi espacio',
          secondaryLabel: null,
          icon: (
            <AlertCircle
              className="w-7 h-7 text-white drop-shadow-[0_1px_6px_rgba(255,255,255,0.68)]"
              strokeWidth={2}
            />
          ),
          primaryIcon: <ArrowLeft className="w-4 h-4" strokeWidth={2.2} />,
        }
    }
  })()

  return (
    <div
      data-testid="link-status-screen"
      data-variant={variant}
      className="relative z-10 min-h-[100dvh] w-full flex flex-col justify-between overflow-x-hidden bg-transparent text-[#1F0F1E] select-none pt-safe pb-safe"
    >
      <LiquidSilkBackground />

      <main className="relative z-10 w-full max-w-[390px] mx-auto flex-1 flex flex-col justify-between px-5 py-8">
        <header className="flex justify-center pt-2">
          <img
            src={lazusWordmark}
            alt="LazUs"
            decoding="async"
            className="h-[34px] w-auto object-contain opacity-90 drop-shadow-[0_6px_12px_rgba(24,24,27,0.14)] pointer-events-none"
          />
        </header>

        <motion.section
          initial={shouldReduceMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={shouldReduceMotion ? { duration: 0 } : { duration: 0.36, ease: EASE_SILK }}
          className="flex-1 flex flex-col justify-center py-6"
        >
          <LiquidCrystalCard radius={34} className="my-auto px-6 py-8 text-center">
            <div className="space-y-5">
              <div className="liquid-crystal-tile w-[72px] h-[72px] mx-auto rounded-[22px] flex items-center justify-center">
                {config.icon}
              </div>

              <div className="space-y-2.5">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[#5C294A]">
                  {config.eyebrow}
                </p>
                <h1 className="font-brand-tagline text-[26px] font-bold tracking-[-0.02em] text-[#1D0E1B] leading-tight">
                  {config.title}
                </h1>
                <p className="font-ui-soft text-[14.5px] leading-[1.55] text-[#351B30]/88 max-w-[280px] mx-auto">
                  {config.description}
                </p>
              </div>

              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  onClick={onPrimaryAction}
                  className="relative w-full h-[54px] rounded-full overflow-hidden text-white text-[15.5px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer active:scale-[0.985] transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)]"
                >
                  <img
                    src={lazusChromeButton}
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                  />
                  <span className="relative z-10 flex items-center gap-2">
                    {config.primaryIcon}
                    <span>{config.primaryLabel}</span>
                  </span>
                </button>

                {config.secondaryLabel && onSecondaryAction && (
                  <button
                    type="button"
                    onClick={onSecondaryAction}
                    className="liquid-crystal-pill w-full h-[50px] rounded-full text-[#1D0E1B] text-[14.5px] font-semibold tracking-tight flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4 text-[#4B2340]" strokeWidth={2.1} />
                    <span>{config.secondaryLabel}</span>
                  </button>
                )}
              </div>
            </div>
          </LiquidCrystalCard>
        </motion.section>

        <div className="h-6" aria-hidden="true" />
      </main>
    </div>
  )
})

/**
 * LinkResolverPage: Maneja de forma continua y reactiva los 5 estados de resolución:
 * 1. 'unclaimed': Mantiene el visor NFC superior (35dvh) sin pantalla de carga genérica,
 *    auto-reclama silenciosamente y expande ese mismo visor a pantalla completa (`AutoClaimSuccess`)
 *    antes de avanzar al Paso 2 ("Vincula con tu pareja").
 * 2. 'ready_to_pair': Pulsera o invitación válida de la pareja -> despacha el Ritual de Unión.
 * 3. 'owned_by_me': Pulsera propia del usuario autenticado -> acceso directo al Paso 2 o espacio.
 * 4. 'already_paired': El tag ya pertenece a una pareja activa -> mensaje claro en tarjeta de cristal.
 * 5. 'invalid' / error: Enlace inválido o fallo de red -> tarjeta de cristal con reintento.
 */
export function LinkResolverPage() {
  const { identifier } = useParams({ from: '/link/$identifier' })
  const navigate = useNavigate()
  const { user, isAuthenticated, hasResolvedInitialAuth } = useAuth()
  const { partner, claimTag } = useCouple()

  const [hasAutoClaimed, setHasAutoClaimed] = useState(false)
  const [claimError, setClaimError] = useState<string | null>(null)

  // Consulta de resolución (/api/couple/resolve/:identifier)
  const {
    data: tagData,
    isLoading,
    error,
    refetch,
  } = useResolveIdentifier(identifier, {
    enabled: Boolean(identifier) && hasResolvedInitialAuth && isAuthenticated,
  })

  // 1. Redirección si no está autenticado (con search.redirect)
  useEffect(() => {
    if (hasResolvedInitialAuth && !isAuthenticated) {
      void navigate({
        to: '/register',
        search: { redirect: `/link/${identifier}` },
      })
    }
  }, [hasResolvedInitialAuth, isAuthenticated, identifier, navigate])

  // 2. Manejo automático de 'unclaimed': Auto-claim silencioso JIT
  useEffect(() => {
    if (
      isAuthenticated &&
      tagData &&
      tagData.state === 'unclaimed' &&
      !hasAutoClaimed &&
      !claimError
    ) {
      void claimTag(tagData.identifier)
        .then(() => {
          setHasAutoClaimed(true)
        })
        .catch((err: unknown) => {
          const message =
            err instanceof Error ? err.message : 'No se pudo reclamar la pulsera'
          setClaimError(message)
        })
    }
  }, [isAuthenticated, tagData, hasAutoClaimed, claimError, claimTag])

  const shouldRedirectOwnedTagToTap =
    isAuthenticated && shouldRedirectOwnedLinkToTap(tagData?.state, Boolean(partner))

  // 3. Respaldo inteligente: si la pulsera ya es propia y ya existe pareja activa,
  //    delegar al flujo diario /tap/:tagId (actividad / pulso / revelar)
  useEffect(() => {
    if (!shouldRedirectOwnedTagToTap || !tagData) return
    void navigate({
      to: '/tap/$tagId',
      params: { tagId: tagData.identifier },
      replace: true,
    })
  }, [shouldRedirectOwnedTagToTap, tagData, navigate])

  const handleGoToStepPartnerOrHome = () => {
    void navigate({
      to: '/',
      search: partner ? {} : { onboardingStep: 'step_partner' },
      replace: true,
    })
  }

  const handleOpenPartnerRadarFromAutoClaim = () => {
    void requestGyroscopePermissionFromGesture()
    void navigate({
      to: '/',
      search: partner ? {} : { onboardingStep: 'step_partner', openRadar: true },
      replace: true,
    })
  }

  const handleOpenDigitalCodeAtStepPartner = () => {
    void navigate({
      to: '/',
      search: partner ? {} : { onboardingStep: 'step_partner', openCode: true },
      replace: true,
    })
  }

  const handlePostponeToDashboard = () => {
    void navigate({
      to: '/',
      search: { postpone: true },
      replace: true,
    })
  }

  const handleGoHome = () => {
    void navigate({ to: '/', search: {} })
  }

  const handleRetry = () => {
    setClaimError(null)
    if (error) {
      void refetch()
    }
  }

  // Estado de error de red o backend
  if (error || claimError) {
    const resolvedErrorMessage =
      claimError ||
      (error instanceof Error ? error.message : 'Ocurrió un error al verificar la pulsera.')

    return (
      <LinkStatusCard
        variant="error"
        errorMessage={resolvedErrorMessage}
        onPrimaryAction={handleRetry}
        onSecondaryAction={handleGoHome}
      />
    )
  }

  // CASO 1 + Detección inicial sin pantalla de carga genérica:
  // Mantiene montado el mismo visor NFC (35dvh -> 100dvh) durante auth/resolve/claimTag
  // y lo expande en cuanto se completa el auto-claim (eliminando flashes intermedios).
  if (
    !hasResolvedInitialAuth ||
    !isAuthenticated ||
    isLoading ||
    tagData?.state === 'unclaimed'
  ) {
    const isLinked = tagData?.state === 'unclaimed' && hasAutoClaimed
    return (
      <AutoClaimSuccess
        phase={isLinked ? 'linked' : 'detecting'}
        userName={user?.displayName}
        onContinue={handleOpenPartnerRadarFromAutoClaim}
        onOpenDigitalCode={handleOpenDigitalCodeAtStepPartner}
        onPostpone={handlePostponeToDashboard}
      />
    )
  }

  // CASO 2: 'ready_to_pair' -> Mostrar pantalla completa del Ritual de Unión (Fase 4)
  if (tagData?.state === 'ready_to_pair') {
    return (
      <PairingRitualScreen
        identifier={tagData.identifier}
        partnerName={extractFirstName(tagData.owner?.display_name, 'tu pareja')}
        partnerAvatarUrl={tagData.owner?.avatar_url}
        onSuccess={() => void navigate({ to: '/', search: {} })}
        onCancel={() => void navigate({ to: '/', search: {} })}
      />
    )
  }

  // CASO 3: 'owned_by_me' -> Si ya tiene pareja, redirige a /tap/:tagId sin flash de tarjeta
  if (shouldRedirectOwnedTagToTap) {
    return (
      <div
        className="relative z-10 min-h-[100dvh] w-full bg-transparent select-none"
        aria-busy="true"
        aria-label="Conectando con tu espacio"
      >
        <LiquidSilkBackground />
      </div>
    )
  }

  if (tagData?.state === 'owned_by_me') {
    return (
      <LinkStatusCard
        variant="owned_by_me"
        hasPartner={Boolean(partner)}
        onPrimaryAction={handleGoToStepPartnerOrHome}
      />
    )
  }

  // CASO 4: 'already_paired' -> El tag ya pertenece a una pareja activa
  if (tagData?.state === 'already_paired') {
    return (
      <LinkStatusCard
        variant="already_paired"
        onPrimaryAction={handleGoHome}
      />
    )
  }

  // CASO 5: 'invalid' o cualquier otro estado no contemplado
  return (
    <LinkStatusCard
      variant="invalid"
      onPrimaryAction={handleGoHome}
    />
  )
}
