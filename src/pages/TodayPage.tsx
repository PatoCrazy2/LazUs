import { Smartphone } from 'lucide-react'
import { useAppShell } from '../components/layout/AppShellContext'
import { ChromeButton, GlassPanel } from '../components/ui'
import { TodayActivityCard } from '../features/activities/components'
import { useTodayActivity } from '../features/activities/hooks/useTodayActivity'
import { AffectionGestureCard } from '../features/affection'
import { useAuth } from '../features/auth/hooks/useAuth'
import { useCouple } from '../features/couple/hooks/useCouple'
import { ContextualPushPrompt } from '../features/notifications'

export function TodayPage() {
  const { user } = useAuth()
  const { partner } = useCouple()
  const { activity } = useTodayActivity()
  const { openPairingModal, sendQuickAffection, isSendingAffection, autoRevealLatched } =
    useAppShell()

  const firstName = (user?.displayName || 'Amor').trim().split(/\s+/)[0] || 'Amor'
  const hasAnsweredToday = Boolean(activity?.my_submission)

  if (!partner) {
    return (
      <div className="w-full flex-1 flex flex-col justify-center">
        <GlassPanel radius={32} padding="lg" className="w-full text-center space-y-5 my-auto">
          <div className="space-y-2">
            <h1 className="font-brand-tagline text-[22px] font-bold tracking-[-0.02em] text-[var(--brand-text)]">
              Vincula tu espacio compartido
            </h1>
            <p className="font-ui-soft text-sm leading-relaxed text-[var(--brand-text-muted)]/85">
              Acerca tu móvil a la pulsera NFC de tu pareja o genera un código digital para
              desbloquear las actividades diarias.
            </p>
          </div>

          <ChromeButton onClick={openPairingModal}>Vincular pareja ahora</ChromeButton>
        </GlassPanel>
      </div>
    )
  }

  return (
    <div className="w-full space-y-5">
      <div className="px-1 space-y-0.5 text-left">
        <p className="font-brand-tagline text-[15px] font-medium text-[var(--brand-text-muted)]/85">
          Hola, <span className="font-bold text-[var(--brand-text)]">{firstName}</span>
        </p>
      </div>

      <TodayActivityCard
        autoReveal={autoRevealLatched}
        waitingFooterSlot={
          <ContextualPushPrompt partnerName={partner.display_name} variant="post_submission" />
        }
      />

      {hasAnsweredToday && (
        <div className="space-y-3">
          <AffectionGestureCard
            partnerName={partner.display_name}
            disabled={isSendingAffection}
            onSend={sendQuickAffection}
          />

          <GlassPanel
            variant="subtle"
            radius={18}
            padding="sm"
            className="flex items-start gap-2.5 text-left"
          >
            <Smartphone className="w-4 h-4 text-[var(--brand-magenta)] shrink-0 mt-0.5" />
            <p className="text-[11.5px] font-ui-soft leading-relaxed text-[var(--brand-text-muted)]">
              <strong className="text-[var(--brand-text)]">Tip de pulsera:</strong> al tocar tu
              pulsera accedes directo a la actividad diaria; si ya contestaste y{' '}
              <strong className="text-[var(--brand-text)]">{partner.display_name}</strong> aún no,
              acercarla le enviará un latido.
            </p>
          </GlassPanel>
        </div>
      )}
    </div>
  )
}
