import clsx from 'clsx'
import {
  Bell,
  CalendarHeart,
  ChevronRight,
  CloudOff,
  Heart,
  Images,
  KeyRound,
  LogOut,
  Palette,
  Pencil,
  RefreshCw,
  Sparkles,
  User,
} from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useAppShell } from '../components/layout/AppShellContext'
import {
  ChromeButton,
  CrystalPillButton,
  CrystalTile,
  GlassPanel,
  LiquidChromeText,
} from '../components/ui'
import { useOutboxStatus } from '../db/useOutboxStatus'
import { EditDisplayNameModal } from '../features/auth/components'
import { useAuth } from '../features/auth/hooks/useAuth'
import {
  AnniversaryModal,
  NfcTagsModal,
} from '../features/couple/components'
import { formatRelativeTapTime } from '../features/couple/lib/formatRelativeTapTime'
import { useCouple } from '../features/couple/hooks/useCouple'
import { usePushNotifications } from '../features/notifications'
import { PartnerPresenceBadge } from '../features/realtime/components/PartnerPresenceBadge'
import { useCoupleRealtime } from '../features/realtime/hooks/useCoupleRealtime'
import {
  SILK_THEMES,
  getSilkThemeById,
  silkThemeStore,
  type SilkThemeId,
} from '../lib/silkThemeStore'

function extractFirstName(fullName?: string | null, fallback = 'Tú'): string {
  const trimmed = fullName?.trim()
  if (!trimmed) return fallback
  return trimmed.split(/\s+/)[0] || fallback
}

function computeDaysTogether(anniversaryDate?: string | null, createdAt?: string | null): number | null {
  const source = anniversaryDate || createdAt
  if (!source) return null

  const dateMatch = source.match(/^(\d{4})-(\d{2})-(\d{2})/)
  let start: Date
  if (dateMatch) {
    start = new Date(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]))
  } else {
    const parsed = new Date(source)
    if (Number.isNaN(parsed.getTime())) return null
    start = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate())
  }

  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.floor((today.getTime() - start.getTime()) / 86_400_000)
  if (diffDays < 0) return 1
  return Math.max(1, diffDays)
}

function getPushStatusBadge(uiState: string, isSubscribed: boolean) {
  if (isSubscribed) {
    return {
      label: 'Activos',
      className: 'bg-emerald-50/95 text-emerald-800 border-emerald-200/90',
    }
  }
  if (uiState === 'ios_needs_install') {
    return {
      label: 'Instalar en iOS',
      className: 'bg-white/90 text-[var(--brand-magenta)] border-white/95',
    }
  }
  if (uiState === 'denied') {
    return {
      label: 'Bloqueados',
      className: 'bg-rose-50/95 text-rose-800 border-rose-200/90',
    }
  }
  if (uiState === 'unsupported' || uiState === 'server_disabled') {
    return {
      label: 'No disponibles',
      className: 'bg-white/85 text-[var(--brand-text-muted)] border-white/95',
    }
  }
  return {
    label: 'Inactivos',
    className: 'bg-white/85 text-[var(--brand-text)] border-white/95',
  }
}

export function UsPage() {
  const {
    user,
    logout,
    isLoggingOut,
    updateProfile,
    isUpdatingProfile,
    updateProfileError,
  } = useAuth()
  const {
    couple,
    partner,
    myTags,
    stats,
    updateAnniversary,
    isUpdatingAnniversary,
    updateAnniversaryError,
  } = useCouple()
  const { isPartnerOnline } = useCoupleRealtime()
  const { isSubscribedOnDevice, uiState: pushUiState } = usePushNotifications()
  const { openPushModal, openPairingModal, sendQuickAffection, isSendingAffection } = useAppShell()
  const outbox = useOutboxStatus()

  const activeThemeId = useSyncExternalStore(
    silkThemeStore.subscribe,
    silkThemeStore.getThemeId,
    () => 'rose' as const
  )
  const activePalette = getSilkThemeById(activeThemeId)

  const [isAnniversaryOpen, setIsAnniversaryOpen] = useState(false)
  const [isNfcTagsOpen, setIsNfcTagsOpen] = useState(false)
  const [isEditNameOpen, setIsEditNameOpen] = useState(false)
  const [confirmingLogout, setConfirmingLogout] = useState(false)

  useEffect(() => {
    if (!confirmingLogout) return
    const timer = window.setTimeout(() => {
      setConfirmingLogout(false)
    }, 3500)
    return () => window.clearTimeout(timer)
  }, [confirmingLogout])

  const pushBadge = getPushStatusBadge(pushUiState, isSubscribedOnDevice)
  const myFirstName = extractFirstName(user?.displayName, 'Tú')
  const partnerFirstName = partner ? extractFirstName(partner.display_name, 'Pareja') : null

  const daysTogether = useMemo(
    () => computeDaysTogether(couple?.anniversary_date, couple?.created_at),
    [couple?.anniversary_date, couple?.created_at]
  )

  const latestTagTap = useMemo(() => {
    let latest: string | null = null
    let latestMs = -1
    for (const tag of myTags) {
      if (!tag.last_tapped_at) continue
      const ms = new Date(tag.last_tapped_at).getTime()
      if (!Number.isNaN(ms) && ms > latestMs) {
        latestMs = ms
        latest = tag.last_tapped_at
      }
    }
    return latest
  }, [myTags])

  const handleSelectTheme = (id: SilkThemeId) => {
    if (
      id !== activeThemeId &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        navigator.vibrate(6)
      } catch {
        // Ignorar si el navegador bloquea vibración
      }
    }
    silkThemeStore.setThemeId(id)
  }

  const handleLogoutClick = () => {
    if (!confirmingLogout) {
      setConfirmingLogout(true)
      return
    }
    setConfirmingLogout(false)
    void logout()
  }

  const silkAtmosphereRow = (
    <div className="px-5 py-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <CrystalTile size="sm">
            <Palette className="w-4 h-4 text-[var(--brand-magenta)]" />
          </CrystalTile>
          <div className="min-w-0">
            <p className="font-brand-tagline text-sm font-bold text-[var(--brand-text)]">
              Atmósfera de seda
            </p>
            <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
              {activePalette.label}
            </p>
          </div>
        </div>
      </div>

      <div
        role="radiogroup"
        aria-label="Seleccionar atmósfera de fondo"
        className="flex items-center justify-between gap-2 rounded-2xl border border-white/80 bg-white/55 px-3 py-2"
      >
        {SILK_THEMES.map((theme) => {
          const isSelected = theme.id === activeThemeId
          return (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={theme.label}
              title={theme.label}
              onClick={() => handleSelectTheme(theme.id)}
              className={clsx(
                'w-9 h-9 rounded-full p-[3px] cursor-pointer transition-transform duration-150 active:scale-90 flex items-center justify-center',
                isSelected
                  ? 'ring-2 ring-[var(--brand-magenta)] ring-offset-1 ring-offset-white/85 scale-105'
                  : 'opacity-85 hover:opacity-100 hover:scale-105'
              )}
            >
              <span
                aria-hidden="true"
                className="w-full h-full rounded-full block border border-white/90 shadow-xs"
                style={{ background: theme.swatchGradient }}
              />
            </button>
          )
        })}
      </div>
    </div>
  )

  return (
    <div className="w-full space-y-5 text-left">
      {/* Header consistente con Hoy y Momentos */}
      <header className="px-1 flex items-center justify-between gap-3 text-left">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-text-muted)]/80">
            Espacio privado
          </p>
          <h1 className="font-brand-tagline text-[24px] font-bold tracking-[-0.02em] leading-tight text-[var(--brand-text)]">
            Nosotros
          </h1>
        </div>
      </header>

      {partner ? (
        <>
          {/* Hero flotante sobre LiquidSilkBackground (sin tarjeta) */}
          <section
            aria-label="Resumen de pareja"
            className="flex flex-col items-center text-center pt-1 pb-2 space-y-3"
          >
            <LiquidChromeText
              text={`${myFirstName} & ${partnerFirstName}`}
              maxHeightPx={46}
              className="px-1"
            />

            {/* Píldora interactiva de presencia + días juntos */}
            <button
              type="button"
              onClick={() => setIsAnniversaryOpen(true)}
              aria-label={
                couple?.anniversary_date
                  ? 'Editar fecha de aniversario'
                  : 'Configurar fecha de aniversario'
              }
              className="glass-chip inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-ui-soft text-[var(--brand-text)] hover:bg-white/75 active:scale-[0.98] transition-all cursor-pointer"
            >
              <PartnerPresenceBadge isOnline={isPartnerOnline} />
              <span aria-hidden="true" className="w-1 h-1 rounded-full bg-[var(--brand-text-muted)]/40" />
              <span className="inline-flex items-center gap-1 font-medium">
                <CalendarHeart className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
                {daysTogether !== null
                  ? daysTogether === 1
                    ? '1 día juntos'
                    : `${daysTogether.toLocaleString('es-MX')} días juntos`
                  : 'Nuestra fecha'}
              </span>
              <Pencil className="w-3 h-3 text-[var(--brand-text-muted)]/75" />
            </button>

            {/* Acción táctil de latido + micro-estadísticas reveladas */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
              <CrystalPillButton
                variant="compact"
                disabled={isSendingAffection}
                loading={isSendingAffection}
                onClick={() => sendQuickAffection()}
                icon={
                  <Heart className="w-3.5 h-3.5 text-[var(--brand-magenta)] fill-[var(--brand-magenta)]" />
                }
              >
                Enviar latido
              </CrystalPillButton>

              {stats.revealed_activities_count > 0 && (
                <span className="glass-chip inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-ui-soft font-medium text-[var(--brand-text)]">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
                  <span>
                    {stats.revealed_activities_count}{' '}
                    {stats.revealed_activities_count === 1 ? 'reto' : 'retos'}
                  </span>
                </span>
              )}

              {stats.memories_with_media_count > 0 && (
                <span className="glass-chip inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-ui-soft font-medium text-[var(--brand-text)]">
                  <Images className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
                  <span>
                    {stats.memories_with_media_count}{' '}
                    {stats.memories_with_media_count === 1 ? 'momento' : 'momentos'}
                  </span>
                </span>
              )}
            </div>
          </section>

          {/* Tarjeta 1: Nuestro espacio (Pulseras NFC + Atmósfera de seda) */}
          <GlassPanel radius={28} padding="none" className="overflow-hidden">
            <button
              type="button"
              onClick={() => setIsNfcTagsOpen(true)}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-white/35 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <CrystalTile size="sm">
                  <Sparkles className="w-4 h-4 text-[var(--brand-magenta)]" />
                </CrystalTile>
                <div className="min-w-0">
                  <p className="font-brand-tagline text-sm font-bold text-[var(--brand-text)]">
                    Pulseras NFC
                  </p>
                  <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
                    {myTags.length === 0
                      ? 'Acerca una pulsera LazUs para vincularla'
                      : latestTagTap
                        ? `Último toque: ${formatRelativeTapTime(latestTagTap)}`
                        : 'Lista para usarse'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border bg-white/85 text-[var(--brand-text)] border-white/95">
                  {myTags.length}
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--brand-text-muted)]/60" />
              </div>
            </button>

            <div className="mx-5 border-t border-white/65" />

            {silkAtmosphereRow}
          </GlassPanel>
        </>
      ) : (
        /* Estado sin vincular centrado, consistente con Hoy y Momentos */
        <GlassPanel radius={32} padding="lg" className="text-center space-y-4">
          <div className="flex justify-center">
            <CrystalTile size="lg">
              <Heart className="w-6 h-6 text-[var(--brand-magenta)] fill-[var(--brand-magenta)]" />
            </CrystalTile>
          </div>
          <div className="space-y-1.5">
            <h2 className="font-brand-tagline text-lg font-bold tracking-[-0.02em] text-[var(--brand-text)]">
              Aún sin pareja vinculada
            </h2>
            <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/90 leading-relaxed max-w-[270px] mx-auto">
              Acerca tu móvil a una pulsera LazUs o usa un código digital para abrir su espacio
              privado.
            </p>
          </div>
          <div className="pt-1 flex justify-center">
            <ChromeButton
              size="sm"
              onClick={openPairingModal}
              icon={<KeyRound className="w-4 h-4 shrink-0" />}
            >
              Vincular pareja
            </ChromeButton>
          </div>
        </GlassPanel>
      )}

      {/* Tarjeta 2: Dispositivo y cuenta */}
      <GlassPanel radius={28} padding="none" className="overflow-hidden">
        {!partner && (
          <>
            {silkAtmosphereRow}
            <div className="mx-5 border-t border-white/65" />
          </>
        )}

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
              <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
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

        {outbox.totalCount > 0 && (
          <>
            <div className="mx-5 border-t border-white/65" />
            <div className="px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CrystalTile size="sm">
                  <CloudOff className="w-4 h-4 text-amber-600" />
                </CrystalTile>
                <div className="min-w-0">
                  <p className="font-brand-tagline text-sm font-bold text-[var(--brand-text)]">
                    Sincronización pendiente
                  </p>
                  <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
                    {!outbox.isOnline
                      ? `${outbox.totalCount} ${outbox.totalCount === 1 ? 'cambio' : 'cambios'} esperando conexión`
                      : outbox.failedCount > 0
                        ? `${outbox.pendingCount} en cola · ${outbox.failedCount} con error`
                        : `${outbox.pendingCount} ${outbox.pendingCount === 1 ? 'envío' : 'envíos'} en cola`}
                  </p>
                </div>
              </div>

              <CrystalPillButton
                variant="compact"
                loading={outbox.isRetrying}
                disabled={!outbox.isOnline || outbox.isRetrying || outbox.pendingCount === 0}
                onClick={() => void outbox.retryPending()}
                icon={<RefreshCw className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />}
              >
                Reintentar
              </CrystalPillButton>
            </div>
          </>
        )}

        <div className="mx-5 border-t border-white/65" />

        <div className="px-5 py-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <CrystalTile size="sm">
                <User className="w-4 h-4 text-[var(--brand-text-muted)]" />
              </CrystalTile>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p className="font-brand-tagline text-sm font-bold text-[var(--brand-text)] truncate">
                    {user?.displayName || 'Mi cuenta'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsEditNameOpen(true)}
                    aria-label="Editar nombre visible"
                    className="p-1 rounded-full text-[var(--brand-text-muted)]/75 hover:text-[var(--brand-magenta)] hover:bg-white/60 transition-colors cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
                  {user?.email || 'Sesión activa'}
                </p>
              </div>
            </div>

            <CrystalPillButton
              variant="compact"
              loading={isLoggingOut}
              onClick={handleLogoutClick}
              className={
                confirmingLogout
                  ? '!border-rose-300/90 !bg-rose-50/90 !text-rose-700'
                  : undefined
              }
              icon={<LogOut className="w-3.5 h-3.5 text-rose-600" />}
            >
              {confirmingLogout ? '¿Salir?' : 'Salir'}
            </CrystalPillButton>
          </div>

          {confirmingLogout && outbox.totalCount > 0 && (
            <p className="text-[11px] font-ui-soft text-amber-800 bg-amber-50/85 border border-amber-200/80 rounded-xl px-3 py-1.5">
              Tienes cambios pendientes por sincronizar en este dispositivo.
            </p>
          )}
        </div>
      </GlassPanel>

      {/* Modales de Nosotros */}
      <AnniversaryModal
        isOpen={isAnniversaryOpen}
        onClose={() => setIsAnniversaryOpen(false)}
        currentAnniversaryDate={couple?.anniversary_date}
        partnerName={partner?.display_name}
        onSave={updateAnniversary}
        isSaving={isUpdatingAnniversary}
        saveError={updateAnniversaryError}
      />

      <NfcTagsModal
        isOpen={isNfcTagsOpen}
        onClose={() => setIsNfcTagsOpen(false)}
        tags={myTags}
        partnerName={partner?.display_name}
      />

      <EditDisplayNameModal
        isOpen={isEditNameOpen}
        onClose={() => setIsEditNameOpen(false)}
        currentDisplayName={user?.displayName || ''}
        partnerFirstName={partnerFirstName}
        onSave={(displayName) => updateProfile({ displayName })}
        isSaving={isUpdatingProfile}
        saveError={updateProfileError}
      />
    </div>
  )
}
