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
import {
  ChromeButton,
  CrystalIconButton,
  CrystalPillButton,
  CrystalTile,
  GlassPanel,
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

  if (!isOpen) return null

  const displayPartner = partnerName || 'tu pareja'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#2A1024]/28 backdrop-blur-md select-none">
      <GlassPanel
        radius={34}
        padding="lg"
        className="w-full max-w-[372px] text-[var(--brand-text)] space-y-5 relative"
      >
        {/* Header */}
        <div className="flex justify-between items-center pb-2 border-b border-white/70">
          <div className="flex items-center gap-2.5">
            <CrystalTile size="sm">
              <Bell className="w-4 h-4 text-[var(--brand-magenta)]" />
            </CrystalTile>
            <h2 className="font-brand-tagline text-[19px] font-bold tracking-[-0.02em] text-[var(--brand-text)]">
              Avisos Privados
            </h2>
          </div>
          <CrystalIconButton
            size="sm"
            onClick={onClose}
            aria-label="Cerrar ajustes de avisos"
            className="rounded-full"
          >
            <X className="w-4 h-4" />
          </CrystalIconButton>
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
      </GlassPanel>
    </div>
  )
}
