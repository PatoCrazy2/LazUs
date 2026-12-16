import { useNavigate, useSearch } from '@tanstack/react-router'
import clsx from 'clsx'
import { useReducedMotion } from 'framer-motion'
import {
  ChevronRight,
  Heart,
  HeartHandshake,
  KeyRound,
  Pencil,
  Settings,
  Sparkles,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useAppShell } from '../components/layout/AppShellContext'
import { TabCascadeContainer, TabCascadeItem } from '../components/layout/TabCascade'
import { UsSettingsModal } from '../components/layout/UsSettingsModal'
import {
  ChromeButton,
  ChromeDaysSticker,
  CrystalTile,
  GlassPanel,
  LiquidChromeText,
  LiquidCrystalCard,
  LiquidGlassDroplet,
} from '../components/ui'
import { useOutboxStatus } from '../db/useOutboxStatus'
import { extractFirstName } from '../lib/displayName'
import { usePwaInstall } from '../lib/pwaInstallStore'
import { EditDisplayNameModal } from '../features/auth/components/EditDisplayNameModal'
import { useAuth } from '../features/auth/hooks/useAuth'
import { AnniversaryModal } from '../features/couple/components/AnniversaryModal'
import { NfcTagsModal } from '../features/couple/components/NfcTagsModal'
import { useCouple } from '../features/couple/hooks/useCouple'
import { formatRelativeTapTime } from '../features/couple/lib/formatRelativeTapTime'
import { usePushNotifications } from '../features/notifications/hooks/usePushNotifications'
import { PartnerPresenceBadge } from '../features/realtime/components/PartnerPresenceBadge'
import { useCoupleRealtime } from '../features/realtime/hooks/useCoupleRealtime'
import {
  SILK_THEMES,
  getSilkThemeById,
  silkThemeStore,
  type SilkThemeId,
} from '../lib/silkThemeStore'
import type { UsFocusTarget } from '../router'

interface CoupleTimeSummary {
  daysTogether: number
  formattedStartDate: string
  daysUntilNextAnniversary: number | null
}

function parseLocalStartDate(source?: string | null): Date | null {
  if (!source) return null
  const dateMatch = source.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (dateMatch) {
    return new Date(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]))
  }
  const parsed = new Date(source)
  if (Number.isNaN(parsed.getTime())) return null
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate())
}

function computeCoupleTimeSummary(
  anniversaryDate?: string | null,
  createdAt?: string | null
): CoupleTimeSummary | null {
  const start = parseLocalStartDate(anniversaryDate || createdAt)
  if (!start) return null

  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.floor((today.getTime() - start.getTime()) / 86_400_000)
  const daysTogether = diffDays < 0 ? 1 : Math.max(1, diffDays)

  const formattedStartDate = start.toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

  let daysUntilNextAnniversary: number | null = null
  if (anniversaryDate) {
    const startMonth = start.getMonth()
    const startDay = start.getDate()
    let nextYear = today.getFullYear()
    let nextAnniversary = new Date(nextYear, startMonth, startDay)
    if (nextAnniversary.getTime() < today.getTime()) {
      nextYear += 1
      nextAnniversary = new Date(nextYear, startMonth, startDay)
    }
    daysUntilNextAnniversary = Math.round(
      (nextAnniversary.getTime() - today.getTime()) / 86_400_000
    )
  }

  return {
    daysTogether,
    formattedStartDate,
    daysUntilNextAnniversary,
  }
}

function formatNextAnniversaryCopy(daysUntil: number | null): string | null {
  if (daysUntil === null) return null
  if (daysUntil === 0) return '¡Hoy celebran su aniversario!'
  if (daysUntil === 1) return 'Mañana es su aniversario'
  return `Faltan ${daysUntil} días para su aniversario`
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
  const { canInstall: canInstallApp, isPrompting: isInstallingApp, promptInstall } = usePwaInstall()
  const { activeTab, openPushModal, openPairingModal } = useAppShell()
  const outbox = useOutboxStatus()
  const navigate = useNavigate()
  const shouldReduceMotion = Boolean(useReducedMotion())
  const { focus: focusTarget } = useSearch({ strict: false }) as { focus?: UsFocusTarget }
  const anniversarySectionRef = useRef<HTMLElement | null>(null)
  const [isAnniversaryHighlighted, setIsAnniversaryHighlighted] = useState(false)

  useEffect(() => {
    if (activeTab !== 'us' || focusTarget !== 'anniversary') return

    void navigate({
      to: '/us',
      search: {},
      replace: true,
    }).then(() => {
      requestAnimationFrame(() => {
        anniversarySectionRef.current?.scrollIntoView({
          behavior: shouldReduceMotion ? 'auto' : 'smooth',
          block: 'center',
        })
      })
      if (!shouldReduceMotion) {
        setIsAnniversaryHighlighted(true)
      }
    })
  }, [activeTab, focusTarget, navigate, shouldReduceMotion])

  useEffect(() => {
    if (!isAnniversaryHighlighted) return
    const timer = setTimeout(() => setIsAnniversaryHighlighted(false), 1400)
    return () => clearTimeout(timer)
  }, [isAnniversaryHighlighted])

  const activeThemeId = useSyncExternalStore(
    silkThemeStore.subscribe,
    silkThemeStore.getThemeId,
    () => 'rose' as const
  )
  const activePalette = getSilkThemeById(activeThemeId)

  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isAnniversaryOpen, setIsAnniversaryOpen] = useState(false)
  const [isNfcTagsOpen, setIsNfcTagsOpen] = useState(false)
  const [isEditNameOpen, setIsEditNameOpen] = useState(false)

  const pushBadge = getPushStatusBadge(pushUiState, isSubscribedOnDevice)
  const myFirstName = extractFirstName(user?.displayName, 'Tú')
  const partnerFirstName = partner ? extractFirstName(partner.display_name, 'Pareja') : null

  const timeSummary = useMemo(
    () => computeCoupleTimeSummary(couple?.anniversary_date, couple?.created_at),
    [couple?.anniversary_date, couple?.created_at]
  )

  const nextAnniversaryCopy = formatNextAnniversaryCopy(
    timeSummary?.daysUntilNextAnniversary ?? null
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

  const nfcSubtitle =
    myTags.length === 0
      ? 'Acerca una pulsera para vincularla'
      : latestTagTap
        ? `Último toque: ${formatRelativeTapTime(latestTagTap)}`
        : 'Lista para usarse'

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

  return (
    <TabCascadeContainer tab="us" className="w-full space-y-5 text-left">
      {/* Barra superior mínima: presencia discreta */}
      <TabCascadeItem>
        <header className="flex items-center justify-start px-1 min-h-[28px]">
          <div className="min-w-0 flex items-center">
            {partner ? (
              <PartnerPresenceBadge isOnline={isPartnerOnline} />
            ) : (
              <span className="font-ui-soft text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-text-muted)]/80">
                Espacio privado
              </span>
            )}
          </div>
        </header>
      </TabCascadeItem>

      {partner ? (
        <>
          {/* Protagonista 1 (Nombres apilados en cromo) + Protagonista 2 (Sticker cromado de días juntos) */}
          <TabCascadeItem>
            <section
              ref={anniversarySectionRef}
              aria-label="Nuestra historia"
              className="flex flex-col items-center text-center pt-1 pb-1 space-y-2.5"
            >
            <h1 className="sr-only">
              Nosotros: {myFirstName} y {partnerFirstName}
            </h1>

            <div className="w-full flex flex-col items-center">
              <LiquidChromeText text={myFirstName} maxHeightPx={84} className="px-1" />
              <LiquidChromeText text="&" maxHeightPx={42} disableFloat className="-my-3.5" />
              <LiquidChromeText
                text={partnerFirstName || 'Pareja'}
                maxHeightPx={84}
                className="px-1"
              />
            </div>

            {timeSummary ? (
              <div
                className={clsx(
                  'flex flex-col items-center gap-2 pt-0.5 rounded-[28px] px-4 py-2 transition-shadow duration-500',
                  isAnniversaryHighlighted &&
                    'ring-2 ring-[var(--brand-magenta)]/45 shadow-[0_0_24px_rgba(var(--silk-magenta-rgb,216,80,122),0.24)]'
                )}
              >
                <ChromeDaysSticker
                  size={96}
                  onClick={() => setIsAnniversaryOpen(true)}
                  ariaLabel={
                    couple?.anniversary_date
                      ? 'Editar fecha de aniversario'
                      : 'Definir fecha de aniversario'
                  }
                />

                <button
                  type="button"
                  onClick={() => setIsAnniversaryOpen(true)}
                  className="inline-flex flex-col items-center rounded-3xl px-4 py-0.5 transition-transform active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-magenta)]/60"
                >
                  <span className="font-brand-tagline text-[26px] sm:text-[28px] font-bold leading-none tracking-[-0.02em] tabular-nums text-[var(--brand-text)] drop-shadow-[0_2px_10px_rgba(255,255,255,0.65)]">
                    {timeSummary.daysTogether.toLocaleString('es-MX')}
                  </span>
                  <span className="font-brand-tagline text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--brand-text)]/85 mt-0.5">
                    {timeSummary.daysTogether === 1 ? 'día juntos' : 'días juntos'}
                  </span>
                  <span className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] font-ui-soft text-[var(--brand-text-muted)]/95">
                    {couple?.anniversary_date ? (
                      <span>
                        Desde {timeSummary.formattedStartDate}
                        {nextAnniversaryCopy ? ` · ${nextAnniversaryCopy}` : ''}
                      </span>
                    ) : (
                      <>
                        <span>Toca para definir su fecha especial</span>
                        <Pencil className="w-3 h-3 opacity-70" />
                      </>
                    )}
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsAnniversaryOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-ui-soft font-medium text-[var(--brand-text)] cursor-pointer"
              >
                <span>Toca para definir su fecha especial</span>
                <Pencil className="w-3 h-3 opacity-70" />
              </button>
            )}
            </section>
          </TabCascadeItem>

          {/* Cápsula compacta de Estadísticas: Retos + Latidos enviados y recibidos */}
          <TabCascadeItem>
            <section aria-label="Estadísticas de pareja" className="w-full">
              <LiquidCrystalCard radius={999} className="w-full px-4 py-3">
                <div className="grid grid-cols-3 divide-x divide-white/40 text-center items-center">
                  <div className="px-2 flex flex-col items-center gap-1">
                    <Sparkles className="w-4 h-4 text-white drop-shadow-[0_1px_4px_rgba(24,10,24,0.28)]" />
                    <p className="font-ui-soft text-[12.5px] leading-none text-white/95 drop-shadow-[0_1px_6px_rgba(24,10,24,0.28)] whitespace-nowrap">
                      <strong className="font-brand-tagline text-[15px] font-bold tabular-nums text-white mr-1">
                        {stats.revealed_activities_count.toLocaleString('es-MX')}
                      </strong>
                      {stats.revealed_activities_count === 1 ? 'reto' : 'retos'}
                    </p>
                  </div>

                  <div className="px-2 flex flex-col items-center gap-1">
                    <Heart className="w-4 h-4 text-white drop-shadow-[0_1px_4px_rgba(24,10,24,0.28)]" />
                    <p className="font-ui-soft text-[12.5px] leading-none text-white/95 drop-shadow-[0_1px_6px_rgba(24,10,24,0.28)] whitespace-nowrap">
                      <strong className="font-brand-tagline text-[15px] font-bold tabular-nums text-white mr-1">
                        {stats.affections_sent_count.toLocaleString('es-MX')}
                      </strong>
                      enviados
                    </p>
                  </div>

                  <div className="px-2 flex flex-col items-center gap-1">
                    <HeartHandshake className="w-4 h-4 text-white drop-shadow-[0_1px_4px_rgba(24,10,24,0.28)]" />
                    <p className="font-ui-soft text-[12.5px] leading-none text-white/95 drop-shadow-[0_1px_6px_rgba(24,10,24,0.28)] whitespace-nowrap">
                      <strong className="font-brand-tagline text-[15px] font-bold tabular-nums text-white mr-1">
                        {stats.affections_received_count.toLocaleString('es-MX')}
                      </strong>
                      recibidos
                    </p>
                  </div>
                </div>
              </LiquidCrystalCard>
            </section>
          </TabCascadeItem>
        </>
      ) : (
        /* Estado sin vincular centrado, consistente con Hoy y Momentos */
        <TabCascadeItem>
          <GlassPanel radius={32} padding="lg" className="text-center space-y-4">
            <h1 className="sr-only">Nosotros</h1>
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
        </TabCascadeItem>
      )}

      {/* Tarjeta secundaria: Atmósfera de seda (estilo liquid-glass horizontal) */}
      <TabCascadeItem>
        <section aria-label="Atmósfera de seda" className="w-full">
        <LiquidCrystalCard radius={34} className="w-full px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="shrink-0 flex items-center justify-center">
              <LiquidGlassDroplet palette={activePalette} size={92} />
            </div>

            <div aria-hidden="true" className="w-px self-stretch my-1 bg-white/40 shrink-0" />

            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="min-w-0">
                <p className="font-brand-tagline text-[16.5px] font-bold leading-tight text-white drop-shadow-[0_1px_6px_rgba(24,10,24,0.28)]">
                  Atmósfera de seda
                </p>
                <p className="text-[12.5px] font-ui-soft text-white/90 drop-shadow-[0_1px_5px_rgba(24,10,24,0.24)] mt-0.5 truncate">
                  {activePalette.label}
                </p>
              </div>

              <div
                role="radiogroup"
                aria-label="Seleccionar atmósfera de fondo"
                className="flex items-center gap-2 pt-0.5"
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
                        'rounded-full cursor-pointer transition-transform duration-150 active:scale-90 flex items-center justify-center shrink-0',
                        isSelected
                          ? 'w-9 h-9 p-[3px] border-2 border-white shadow-[0_0_12px_rgba(255,255,255,0.45)]'
                          : 'w-8 h-8 p-[2px] border border-transparent opacity-90 hover:opacity-100 hover:scale-105'
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="w-full h-full rounded-full block border border-white/85 shadow-xs"
                        style={{ background: theme.swatchGradient }}
                      />
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </LiquidCrystalCard>
        </section>
      </TabCascadeItem>

      {/* Tarjeta inferior: Configuración / Ajustes */}
      <TabCascadeItem>
        <section aria-label="Configuración" className="w-full">
        <LiquidCrystalCard radius={28} className="w-full">
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            aria-label="Abrir ajustes"
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer transition-transform active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/90 rounded-[28px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="relative w-9 h-9 rounded-full bg-white/22 border border-white/55 flex items-center justify-center shrink-0">
                <Settings className="w-4 h-4 text-white drop-shadow-[0_1px_4px_rgba(24,10,24,0.28)]" />
                {outbox.totalCount > 0 && (
                  <span
                    aria-label="Hay cambios pendientes por sincronizar"
                    className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-white/90"
                  />
                )}
              </span>
              <div className="min-w-0">
                <p className="font-brand-tagline text-[15px] font-bold leading-tight text-white drop-shadow-[0_1px_6px_rgba(24,10,24,0.28)]">
                  Ajustes
                </p>
                <p className="text-[12px] font-ui-soft text-white/90 drop-shadow-[0_1px_5px_rgba(24,10,24,0.24)] truncate">
                  {outbox.totalCount > 0
                    ? 'Cambios pendientes por sincronizar'
                    : partner
                      ? 'Avisos, pulseras y cuenta'
                      : 'Avisos y cuenta'}
                </p>
              </div>
            </div>

            <ChevronRight className="w-4 h-4 text-white/85 shrink-0 drop-shadow-[0_1px_4px_rgba(24,10,24,0.28)]" />
          </button>
        </LiquidCrystalCard>
        </section>
      </TabCascadeItem>

      {/* Modales */}
      <UsSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        hasPartner={Boolean(partner)}
        nfcTagsCount={myTags.length}
        nfcSubtitle={nfcSubtitle}
        pushBadge={pushBadge}
        outbox={outbox}
        displayName={user?.displayName || 'Mi cuenta'}
        email={user?.email || 'Sesión activa'}
        isLoggingOut={isLoggingOut}
        canInstallApp={canInstallApp}
        isInstallingApp={isInstallingApp}
        onInstallApp={() => {
          void promptInstall()
        }}
        onOpenPushModal={openPushModal}
        onOpenNfcTagsModal={() => setIsNfcTagsOpen(true)}
        onOpenEditNameModal={() => setIsEditNameOpen(true)}
        onLogout={logout}
      />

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
        partnerName={extractFirstName(partner?.display_name, 'tu pareja')}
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
    </TabCascadeContainer>
  )
}
