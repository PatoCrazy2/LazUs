import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  Bell,
  BellOff,
  CheckCircle2,
  Loader2,
  Send,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useEffect } from 'react'
import {
  ChromeButton,
  CrystalIconButton,
  CrystalPillButton,
  CrystalTile,
  LiquidCrystalCard,
} from '../../../components/ui'
import { useLockBodyScroll } from '../../../hooks/useLockBodyScroll'
import { usePushNotifications } from '../hooks/usePushNotifications'
import { IosStandaloneInstallGuide } from './IosStandaloneInstallGuide'

export interface PushSettingsModalProps {
  isOpen: boolean
  onClose: () => void
  partnerName?: string
}

/**
 * Modal de Ajustes de Notificaciones por Dispositivo:
 * - Muestra estado exacto del dispositivo actual (`subscribed`, `ios_needs_install`, `denied`, etc.).
 * - Permite activar/desactivar avisos en este dispositivo concreto.
 * - Incluye botón "Probar aviso en este dispositivo (3s)" para bloquear la pantalla y verificar APNs/FCM.
 */
export function PushSettingsModal({ isOpen, onClose, partnerName }: PushSettingsModalProps) {
  useLockBodyScroll(isOpen)
  const shouldReduceMotion = Boolean(useReducedMotion())
  const {
    uiState,
    isSubscribedOnDevice,
    subscriptionsCount,
    subscribe,
    isSubscribing,
    subscribeError,
    unsubscribe,
    isUnsubscribing,
    sendTestNotification,
    isSendingTest,
    testCountdown,
    testDeliveredMessage,
    testError,
  } = usePushNotifications()

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  const displayPartner = partnerName || 'tu pareja'

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="push-settings-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: shouldReduceMotion ? 0 : 0.18 }}
          onClick={onClose}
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
                aria-label="Cerrar ajustes de avisos"
                className="w-8 h-8 rounded-full shadow-sm"
              >
                <X className="w-4 h-4" />
              </CrystalIconButton>
            </div>

            <LiquidCrystalCard
              radius={34}
              frosted
              className="w-full p-6 text-[var(--brand-text)] space-y-5"
            >
              {/* Header */}
              <div className="flex items-center gap-2.5 pb-2 border-b border-white/70">
                <CrystalTile size="sm">
                  <Bell className="w-4 h-4 text-[var(--brand-magenta)]" />
                </CrystalTile>
                <h2
                  id="push-settings-modal-title"
                  className="font-brand-tagline text-[19px] font-bold tracking-[-0.02em] text-[var(--brand-text)]"
                >
                  Avisos Privados
                </h2>
              </div>

        {/* Estado por escenario */}
        {uiState === 'ios_needs_install' && <IosStandaloneInstallGuide />}

        {uiState === 'unsupported' && (
          <div className="p-4 rounded-2xl bg-white/65 border border-white/85 text-xs font-ui-soft text-[var(--brand-text-muted)] space-y-1">
            <p className="font-semibold text-[var(--brand-text)]">Navegador sin soporte Web Push</p>
            <p>
              Abre LazUs en Safari (instalada en pantalla de inicio en iOS 16.4+) o Chrome/Edge
              para recibir notificaciones.
            </p>
          </div>
        )}

        {uiState === 'server_disabled' && (
          <div className="p-4 rounded-2xl bg-amber-50/75 border border-amber-200/80 text-xs font-ui-soft text-amber-900 space-y-1">
            <p className="font-semibold">Servicio Push no configurado en este entorno</p>
            <p>
              Faltan las claves VAPID del servidor (`pnpm run vapid:generate`) para emitir avisos.
            </p>
          </div>
        )}

        {uiState === 'denied' && (
          <div className="p-4 rounded-2xl bg-[var(--brand-blush)]/75 border border-[var(--brand-pink)]/45 text-xs font-ui-soft text-[var(--brand-text)] space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold">
              <TriangleAlert className="w-4 h-4 text-[var(--brand-magenta)] shrink-0" />
              <span>Permiso bloqueado en este dispositivo</span>
            </div>
            <p className="leading-relaxed text-[var(--brand-text-muted)]">
              Habilita las notificaciones para LazUs en los ajustes de tu navegador o sistema
              operativo y vuelve a intentarlo.
            </p>
          </div>
        )}

        {(uiState === 'prompt' || uiState === 'unsubscribed' || uiState === 'subscribed') && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl border border-white/85 bg-white/65 backdrop-blur-xs flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="font-brand-tagline text-sm font-bold text-[var(--brand-text)]">
                  {isSubscribedOnDevice ? 'Activos en este dispositivo' : 'Inactivos en este dispositivo'}
                </p>
                <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/85">
                  {isSubscribedOnDevice
                    ? `Recibirás toques y retos de ${displayPartner}.`
                    : `Actívalos para enterarte cuando ${displayPartner} interactúe.`}
                </p>
              </div>

              {isSubscribedOnDevice ? (
                <CrystalPillButton
                  variant="compact"
                  loading={isUnsubscribing}
                  onClick={() => void unsubscribe()}
                  icon={<BellOff className="w-3.5 h-3.5 text-rose-600" />}
                >
                  Desactivar
                </CrystalPillButton>
              ) : (
                <ChromeButton
                  size="sm"
                  fullWidth={false}
                  loading={isSubscribing}
                  onClick={() => void subscribe().catch(() => undefined)}
                  icon={<Bell className="w-3.5 h-3.5 shrink-0" />}
                >
                  Activar
                </ChromeButton>
              )}
            </div>

            {subscriptionsCount > 0 && (
              <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/75 px-1">
                Tienes {subscriptionsCount}{' '}
                {subscriptionsCount === 1 ? 'dispositivo vinculado' : 'dispositivos vinculados'} a tu
                cuenta.
              </p>
            )}

            {/* Botón de prueba con retardo de 3s para bloquear pantalla */}
            {isSubscribedOnDevice && (
              <div className="space-y-2 pt-1">
                <CrystalPillButton
                  fullWidth
                  variant="compact"
                  disabled={isSendingTest}
                  onClick={() => void sendTestNotification().catch(() => undefined)}
                  className="h-10"
                >
                  {testCountdown !== null ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--brand-magenta)]" />
                      <span>Bloquea tu pantalla ahora ({testCountdown}s)...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
                      <span>Enviar aviso de prueba (en 3s)</span>
                    </>
                  )}
                </CrystalPillButton>

                {testDeliveredMessage && (
                  <p className="text-[11.5px] text-emerald-700 flex items-center justify-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{testDeliveredMessage}</span>
                  </p>
                )}

                {testError && (
                  <p className="text-[11.5px] text-rose-700 text-center">
                    {testError instanceof Error ? testError.message : 'Error al enviar prueba'}
                  </p>
                )}
              </div>
            )}

            {subscribeError && (
              <p className="text-xs text-rose-700">
                {subscribeError instanceof Error
                  ? subscribeError.message
                  : 'No se pudieron activar los avisos'}
              </p>
            )}
          </div>
        )}

        {/* Nota de privacidad Zero-Leak */}
        <div className="pt-2.5 border-t border-white/70 flex items-start gap-2 text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>
            Privacidad Zero-Leak: tus respuestas, fotos y notas de voz jamás viajan dentro de las
            notificaciones.
          </span>
        </div>
            </LiquidCrystalCard>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
