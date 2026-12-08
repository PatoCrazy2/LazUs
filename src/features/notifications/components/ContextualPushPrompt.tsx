import { Bell, CheckCircle2, X } from 'lucide-react'
import { useState } from 'react'
import {
  ChromeButton,
  CrystalIconButton,
  CrystalPillButton,
  CrystalTile,
  GlassPanel,
} from '../../../components/ui'
import { usePushNotifications } from '../hooks/usePushNotifications'
import { IosStandaloneInstallGuide } from './IosStandaloneInstallGuide'

export interface ContextualPushPromptProps {
  partnerName?: string
  variant?: 'post_submission' | 'dashboard_soft'
}

const DISMISS_SESSION_KEY = 'lazus_push_soft_ask_dismissed'

function readInitialDismissed(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DISMISS_SESSION_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Tarjeta Contextual Soft-Ask:
 * - Aparece en el momento de mayor intención emocional (tras enviar la respuesta del día mientras
 *   esperas a tu pareja, o como invitación suave descartable).
 * - Si detecta iOS Safari fuera de modo standalone, despliega automáticamente la guía de 2 pasos
 *   en lugar de pedir permisos nativos.
 */
export function ContextualPushPrompt({
  partnerName,
  variant = 'post_submission',
}: ContextualPushPromptProps) {
  const {
    uiState,
    subscribe,
    isSubscribing,
    subscribeError,
  } = usePushNotifications()

  const [isDismissed, setIsDismissed] = useState<boolean>(readInitialDismissed)
  const [justActivated, setJustActivated] = useState(false)

  const handleDismiss = () => {
    setIsDismissed(true)
    try {
      sessionStorage.setItem(DISMISS_SESSION_KEY, '1')
    } catch {
      // Ignorar si sessionStorage está restringido
    }
  }

  if (justActivated) {
    return (
      <GlassPanel
        variant="subtle"
        radius={18}
        padding="sm"
        className="w-full flex items-center gap-2.5 text-xs font-ui-soft text-emerald-800 border-emerald-200/80"
      >
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>¡Listo! Te avisaremos en cuanto haya novedades en su espacio.</span>
      </GlassPanel>
    )
  }

  if (
    isDismissed ||
    uiState === 'loading' ||
    uiState === 'subscribed' ||
    uiState === 'unsupported' ||
    uiState === 'server_disabled' ||
    uiState === 'denied'
  ) {
    return null
  }

  const displayPartner = partnerName || 'tu pareja'

  if (uiState === 'ios_needs_install') {
    return (
      <div className="relative w-full">
        <div className="absolute -top-2.5 -right-2.5 z-20">
          <CrystalIconButton
            size="sm"
            onClick={handleDismiss}
            aria-label="Cerrar sugerencia de instalación"
            className="w-7 h-7 rounded-full shadow-sm"
          >
            <X className="w-3.5 h-3.5" />
          </CrystalIconButton>
        </div>
        <IosStandaloneInstallGuide compact />
      </div>
    )
  }

  const headline =
    variant === 'post_submission'
      ? `¿Te avisamos cuando ${displayPartner} responda?`
      : `Recibe los toques y respuestas de ${displayPartner} al instante`

  const subtitle =
    variant === 'post_submission'
      ? 'Activa los avisos privados para descubrir sus respuestas juntos sin tener que revisar la app.'
      : 'Avisos 100% privados (nunca mostramos el contenido en la pantalla de bloqueo).'

  return (
    <div className="relative w-full">
      <div className="absolute -top-2.5 -right-2.5 z-20">
        <CrystalIconButton
          size="sm"
          onClick={handleDismiss}
          aria-label="Cerrar sugerencia de avisos"
          className="w-7 h-7 rounded-full shadow-sm"
        >
          <X className="w-3.5 h-3.5" />
        </CrystalIconButton>
      </div>

      <GlassPanel
        variant="subtle"
        radius={20}
        padding="sm"
        className="w-full space-y-3 text-left"
      >
        <div className="flex items-start gap-2.5 pr-2">
        <CrystalTile size="sm">
          <Bell className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
        </CrystalTile>
        <div className="space-y-0.5">
          <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
            {headline}
          </p>
          <p className="text-[11.5px] font-ui-soft text-[var(--brand-text-muted)]/85 leading-relaxed">
            {subtitle}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <ChromeButton
          size="sm"
          fullWidth={false}
          className="flex-1"
          loading={isSubscribing}
          icon={<Bell className="w-3.5 h-3.5 shrink-0" />}
          onClick={async () => {
            try {
              await subscribe()
              setJustActivated(true)
            } catch {
              // Error gestionado por subscribeError
            }
          }}
        >
          {isSubscribing ? 'Activando...' : 'Activar avisos'}
        </ChromeButton>

        <CrystalPillButton variant="compact" onClick={handleDismiss}>
          Ahora no
        </CrystalPillButton>
      </div>

        {subscribeError && (
          <p className="text-[11px] font-medium text-rose-700">
            {subscribeError instanceof Error
              ? subscribeError.message
              : 'No se pudieron activar los avisos'}
          </p>
        )}
      </GlassPanel>
    </div>
  )
}
