import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  Bell,
  ChevronRight,
  CloudOff,
  Download,
  LogOut,
  Pencil,
  RefreshCw,
  Settings,
  Sparkles,
  User,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  CrystalIconButton,
  CrystalPillButton,
  CrystalTile,
  LiquidCrystalCard,
} from '../ui'
import { useLockBodyScroll } from '../../hooks/useLockBodyScroll'

export interface UsSettingsModalProps {
  isOpen: boolean
  onClose: () => void
  hasPartner: boolean
  nfcTagsCount: number
  nfcSubtitle: string
  pushBadge: {
    label: string
    className: string
  }
  outbox: {
    pendingCount: number
    failedCount: number
    totalCount: number
    isOnline: boolean
    isRetrying: boolean
    retryPending: () => Promise<void>
  }
  displayName: string
  email: string
  isLoggingOut: boolean
  canInstallApp?: boolean
  isInstallingApp?: boolean
  onInstallApp?: () => void
  onOpenPushModal: () => void
  onOpenNfcTagsModal: () => void
  onOpenEditNameModal: () => void
  onLogout: () => Promise<unknown>
}

function UsSettingsModalBody({
  onClose,
  hasPartner,
  nfcTagsCount,
  nfcSubtitle,
  pushBadge,
  outbox,
  displayName,
  email,
  isLoggingOut,
  canInstallApp = false,
  isInstallingApp = false,
  onInstallApp,
  onOpenPushModal,
  onOpenNfcTagsModal,
  onOpenEditNameModal,
  onLogout,
}: Omit<UsSettingsModalProps, 'isOpen'>) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const [confirmingLogout, setConfirmingLogout] = useState(false)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoggingOut) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isLoggingOut, onClose])

  useEffect(() => {
    if (!confirmingLogout) return
    const timer = window.setTimeout(() => {
      setConfirmingLogout(false)
    }, 3500)
    return () => window.clearTimeout(timer)
  }, [confirmingLogout])

  const handleLogoutClick = () => {
    if (!confirmingLogout) {
      setConfirmingLogout(true)
      return
    }
    setConfirmingLogout(false)
    void onLogout()
  }

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="us-settings-modal-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: shouldReduceMotion ? 0 : 0.18 }}
      onClick={() => {
        if (!isLoggingOut) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#2A1024]/28 backdrop-blur-md select-none"
    >
      <motion.div
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: shouldReduceMotion ? 0 : 0.2, ease: 'easeOut' }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[372px]"
      >
        <div className="absolute -top-2.5 -right-2.5 z-20">
          <CrystalIconButton
            size="sm"
            onClick={onClose}
            disabled={isLoggingOut}
            aria-label="Cerrar ajustes"
            className="w-8 h-8 rounded-full shadow-sm"
          >
            <X className="w-4 h-4" />
          </CrystalIconButton>
        </div>

        <LiquidCrystalCard
          radius={34}
          frosted
          className="w-full p-6 text-[var(--brand-text)] space-y-4"
        >
          <div className="flex items-center gap-2.5 pb-2 border-b border-white/70">
            <CrystalTile size="sm">
              <Settings className="w-4 h-4 text-[var(--brand-magenta)]" />
            </CrystalTile>
            <div className="min-w-0">
              <h2
                id="us-settings-modal-title"
                className="font-brand-tagline text-[19px] font-bold tracking-[-0.02em] text-[var(--brand-text)]"
              >
                Ajustes
              </h2>
              <p className="text-[11.5px] font-ui-soft text-[var(--brand-text-muted)]/85">
                Dispositivo, pulseras y cuenta
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-white/85 bg-white/55 divide-y divide-white/70 overflow-hidden">
            {/* Avisos Privados */}
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenPushModal()
              }}
              className="w-full px-3.5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/45 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CrystalTile size="sm">
                  <Bell className="w-4 h-4 text-[var(--brand-magenta)]" />
                </CrystalTile>
                <div className="min-w-0">
                  <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
                    Avisos Privados
                  </p>
                  <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
                    Notificaciones en este dispositivo
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${pushBadge.className}`}
                >
                  {pushBadge.label}
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--brand-text-muted)]/60" />
              </div>
            </button>

            {/* Instalar app PWA (solo en Android/Chromium cuando beforeinstallprompt está disponible) */}
            {canInstallApp && onInstallApp && (
              <button
                type="button"
                disabled={isInstallingApp}
                onClick={onInstallApp}
                className="w-full px-3.5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/45 transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CrystalTile size="sm">
                    <Download className="w-4 h-4 text-[var(--brand-magenta)]" />
                  </CrystalTile>
                  <div className="min-w-0">
                    <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
                      Instalar LazUs
                    </p>
                    <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
                      Ábrela al instante desde tu inicio
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-white/90 text-[var(--brand-magenta)] border-white/95">
                    {isInstallingApp ? 'Abriendo...' : 'Instalar'}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--brand-text-muted)]/60" />
                </div>
              </button>
            )}

            {/* Pulseras NFC (solo cuando hay pareja vinculada) */}
            {hasPartner && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onOpenNfcTagsModal()
                }}
                className="w-full px-3.5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/45 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CrystalTile size="sm">
                    <Sparkles className="w-4 h-4 text-[var(--brand-magenta)]" />
                  </CrystalTile>
                  <div className="min-w-0">
                    <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
                      Pulseras NFC
                    </p>
                    <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
                      {nfcSubtitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full border bg-white/90 text-[var(--brand-text)] border-white/95">
                    {nfcTagsCount}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--brand-text-muted)]/60" />
                </div>
              </button>
            )}

            {/* Sincronización pendiente (solo cuando hay elementos en Outbox) */}
            {outbox.totalCount > 0 && (
              <div className="px-3.5 py-3.5 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CrystalTile size="sm">
                    <CloudOff className="w-4 h-4 text-amber-600" />
                  </CrystalTile>
                  <div className="min-w-0">
                    <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
                      Sincronización pendiente
                    </p>
                    <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
                      {!outbox.isOnline
                        ? `${outbox.totalCount} ${outbox.totalCount === 1 ? 'cambio' : 'cambios'} sin red`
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
            )}

            {/* Cuenta y Salir */}
            <div className="px-3.5 py-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CrystalTile size="sm">
                    <User className="w-4 h-4 text-[var(--brand-text-muted)]" />
                  </CrystalTile>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)] truncate">
                        {displayName || 'Mi cuenta'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          onClose()
                          onOpenEditNameModal()
                        }}
                        aria-label="Editar nombre visible"
                        className="p-1 rounded-full text-[var(--brand-text-muted)]/75 hover:text-[var(--brand-magenta)] hover:bg-white/70 transition-colors cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    </div>
                    <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85 truncate">
                      {email || 'Sesión activa'}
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
          </div>
        </LiquidCrystalCard>
      </motion.div>
    </motion.div>
  )
}

export function UsSettingsModal({ isOpen, ...rest }: UsSettingsModalProps) {
  useLockBodyScroll(isOpen)

  return <AnimatePresence>{isOpen && <UsSettingsModalBody {...rest} />}</AnimatePresence>
}
