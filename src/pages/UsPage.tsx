import { Bell, ChevronRight, Heart, KeyRound, LogOut, Sparkles, User } from 'lucide-react'
import { useAppShell } from '../components/layout/AppShellContext'
import { ChromeButton, CrystalPillButton, CrystalTile, GlassPanel } from '../components/ui'
import { useAuth } from '../features/auth/hooks/useAuth'
import { useCouple } from '../features/couple/hooks/useCouple'
import { usePushNotifications } from '../features/notifications'
import { PartnerPresenceBadge } from '../features/realtime/components/PartnerPresenceBadge'
import { useCoupleRealtime } from '../features/realtime/hooks/useCoupleRealtime'

function getPushStatusBadge(uiState: string, isSubscribed: boolean) {
  if (isSubscribed) {
    return {
      label: 'Activos',
      className: 'bg-emerald-50/90 text-emerald-700 border-emerald-200/80',
    }
  }
  if (uiState === 'ios_needs_install') {
    return {
      label: 'Instalar en iOS',
      className: 'bg-[var(--brand-blush)]/90 text-[var(--brand-magenta)] border-white/85',
    }
  }
  if (uiState === 'denied') {
    return {
      label: 'Bloqueados',
      className: 'bg-rose-50/90 text-rose-700 border-rose-200/80',
    }
  }
  if (uiState === 'unsupported' || uiState === 'server_disabled') {
    return {
      label: 'No disponibles',
      className: 'bg-white/75 text-[var(--brand-text-muted)]/75 border-white/85',
    }
  }
  return {
    label: 'Inactivos',
    className: 'bg-[var(--brand-blush)]/75 text-[var(--brand-text-muted)] border-white/85',
  }
}

export function UsPage() {
  const { user, logout, isLoggingOut } = useAuth()
  const { partner, myTags } = useCouple()
  const { isPartnerOnline } = useCoupleRealtime()
  const { isSubscribedOnDevice, uiState: pushUiState } = usePushNotifications()
  const { openPushModal, openPairingModal } = useAppShell()

  const pushBadge = getPushStatusBadge(pushUiState, isSubscribedOnDevice)

  return (
    <div className="w-full space-y-5 text-left">
      <h1 className="font-brand-tagline text-[24px] font-bold tracking-[-0.02em] leading-tight text-[var(--brand-text)] px-1">
        Nosotros
      </h1>

      {/* Tarjeta de Pareja */}
      <GlassPanel radius={28} padding="md" className="space-y-4">
        {partner ? (
          <>
            <div className="flex items-center gap-3">
              <CrystalTile size="md">
                <Heart className="w-5 h-5 text-[var(--brand-magenta)] fill-[var(--brand-magenta)]" />
              </CrystalTile>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-brand-tagline text-[17px] font-bold text-[var(--brand-text)] truncate">
                  {user?.displayName || 'Tú'} &amp; {partner.display_name}
                </p>
                <div className="flex items-center gap-1.5 text-xs font-ui-soft text-[var(--brand-text-muted)]/85">
                  <span>Espacio privado activo</span>
                  <PartnerPresenceBadge isOnline={isPartnerOnline} />
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/85 bg-white/60 px-3.5 py-2.5 space-y-1.5 text-xs font-ui-soft text-[var(--brand-text-muted)]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
                  <span>Pulseras NFC vinculadas</span>
                </span>
                <strong className="text-[var(--brand-text)] font-semibold">{myTags.length}</strong>
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--brand-text-muted)]/85">
                Toca tu pulsera para abrir la actividad diaria. Si ya contestaste y{' '}
                <strong className="text-[var(--brand-text)]">{partner.display_name}</strong> aún
                no, acercarla le enviará un latido.
              </p>
            </div>
          </>
        ) : (
          <div className="space-y-3 text-center py-1">
            <div className="space-y-1">
              <p className="font-brand-tagline text-base font-bold text-[var(--brand-text)]">
                Aún sin pareja vinculada
              </p>
              <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/85">
                Acerca tu móvil a una pulsera LazUs o usa un código digital para conectar.
              </p>
            </div>
            <ChromeButton
              size="sm"
              onClick={openPairingModal}
              icon={<KeyRound className="w-4 h-4 shrink-0" />}
            >
              Vincular pareja
            </ChromeButton>
          </div>
        )}
      </GlassPanel>

      {/* Tarjeta de Ajustes y Cuenta */}
      <GlassPanel radius={28} padding="none" className="divide-y divide-white/70 overflow-hidden">
        <button
          type="button"
          onClick={openPushModal}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-white/35 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <CrystalTile size="sm">
              <Bell className="w-4 h-4 text-[var(--brand-magenta)]" />
            </CrystalTile>
            <div className="min-w-0">
              <p className="font-brand-tagline text-sm font-bold text-[var(--brand-text)]">
                Avisos Privados
              </p>
              <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80 truncate">
                Notificaciones en este dispositivo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full border ${pushBadge.className}`}
            >
              {pushBadge.label}
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--brand-text-muted)]/60" />
          </div>
        </button>

        <div className="px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <CrystalTile size="sm">
              <User className="w-4 h-4 text-[var(--brand-text-muted)]" />
            </CrystalTile>
            <div className="min-w-0">
              <p className="font-brand-tagline text-sm font-bold text-[var(--brand-text)] truncate">
                {user?.displayName || 'Mi cuenta'}
              </p>
              <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80 truncate">
                {user?.email || 'Sesión activa'}
              </p>
            </div>
          </div>

          <CrystalPillButton
            variant="compact"
            loading={isLoggingOut}
            onClick={() => void logout()}
            icon={<LogOut className="w-3.5 h-3.5 text-rose-600" />}
          >
            Salir
          </CrystalPillButton>
        </div>
      </GlassPanel>
    </div>
  )
}
