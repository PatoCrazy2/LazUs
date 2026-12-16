import { useNavigate, useSearch } from '@tanstack/react-router'
import clsx from 'clsx'
import { motion, useReducedMotion } from 'framer-motion'
import { Download, Smartphone, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useAppShell } from '../components/layout/AppShellContext'
import { TabCascadeContainer, TabCascadeItem } from '../components/layout/TabCascade'
import { ChromeButton, CrystalIconButton, CrystalPillButton, GlassPanel } from '../components/ui'
import { extractFirstName } from '../lib/displayName'
import { usePwaInstall } from '../lib/pwaInstallStore'
import { TodayActivityCard } from '../features/activities/components'
import { useTodayActivity } from '../features/activities/hooks/useTodayActivity'
import {
  formatEditorialMonthDay,
  getTodayLocalDate,
} from '../features/activities/utils/calendar-utils'
import { AffectionGestureCard } from '../features/affection'
import { useAuth } from '../features/auth/hooks/useAuth'
import { useCouple } from '../features/couple/hooks/useCouple'
import { CaptureMomentButton } from '../features/media/capture'
import { ContextualPushPrompt } from '../features/notifications/components/ContextualPushPrompt'
import { usePushNotifications } from '../features/notifications/hooks/usePushNotifications'
import {
  markPostSealPushModalSeen,
  shouldShowPostSealPushModal,
} from '../features/notifications/utils/postSealModal'
import type { TodayFocusTarget } from '../router'

const NFC_TIP_STORAGE_KEY_PREFIX = 'lazus_nfc_bracelet_tip_dismissed'
const ANDROID_INSTALL_TIP_STORAGE_KEY_PREFIX = 'lazus_android_install_tip_dismissed'

function getTimeOfDayGreeting(now: Date = new Date()): string {
  const hour = now.getHours()
  if (hour >= 5 && hour < 12) return 'Buenos días'
  if (hour >= 12 && hour < 20) return 'Buenas tardes'
  return 'Buenas noches'
}

function readDismissedKey(prefix: string, userId?: string): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    const key = userId ? `${prefix}:${userId}` : prefix
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeDismissedKey(prefix: string, userId?: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const key = userId ? `${prefix}:${userId}` : prefix
      localStorage.setItem(key, '1')
    }
  } catch {
    // Ignorar si localStorage está restringido
  }
}

export function TodayPage() {
  const { user } = useAuth()
  const { partner } = useCouple()
  const { activity } = useTodayActivity()
  const {
    activeTab,
    openPairingModal,
    openPushModal,
    sendQuickAffection,
    isSendingAffection,
    affectionCooldownSeconds = 0,
    autoRevealLatched,
  } = useAppShell()
  const { uiState: pushUiState } = usePushNotifications()
  const { canInstall: canInstallApp, isPrompting: isInstallingApp, promptInstall } = usePwaInstall()
  const shouldReduceMotion = Boolean(useReducedMotion())
  const navigate = useNavigate()
  const { focus: focusTarget } = useSearch({ strict: false }) as { focus?: TodayFocusTarget }
  const activityCardRef = useRef<HTMLDivElement | null>(null)
  const [isActivityHighlighted, setIsActivityHighlighted] = useState(false)
  const [isSealing, setIsSealing] = useState(false)

  useEffect(() => {
    if (activeTab !== 'today' || !focusTarget) return
    if (focusTarget !== 'activity' && focusTarget !== 'reveal') return

    void navigate({
      to: '/',
      search: {},
      replace: true,
    }).then(() => {
      requestAnimationFrame(() => {
        activityCardRef.current?.scrollIntoView({
          behavior: shouldReduceMotion ? 'auto' : 'smooth',
          block: 'center',
        })
      })
      if (!shouldReduceMotion) {
        setIsActivityHighlighted(true)
      }
    })
  }, [activeTab, focusTarget, navigate, shouldReduceMotion])

  useEffect(() => {
    if (!isActivityHighlighted) return
    const timer = setTimeout(() => setIsActivityHighlighted(false), 1400)
    return () => clearTimeout(timer)
  }, [isActivityHighlighted])

  const handleActivitySealed = () => {
    setIsSealing(false)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return
    }
    if (shouldShowPostSealPushModal(pushUiState, user?.id)) {
      markPostSealPushModalSeen(user?.id)
      openPushModal()
    }
  }

  const [isNfcTipDismissed, setIsNfcTipDismissed] = useState<boolean>(() =>
    readDismissedKey(NFC_TIP_STORAGE_KEY_PREFIX, user?.id)
  )
  const [isInstallTipDismissed, setIsInstallTipDismissed] = useState<boolean>(() =>
    readDismissedKey(ANDROID_INSTALL_TIP_STORAGE_KEY_PREFIX, user?.id)
  )

  const handleDismissNfcTip = () => {
    setIsNfcTipDismissed(true)
    writeDismissedKey(NFC_TIP_STORAGE_KEY_PREFIX, user?.id)
  }

  const handleDismissInstallTip = () => {
    setIsInstallTipDismissed(true)
    writeDismissedKey(ANDROID_INSTALL_TIP_STORAGE_KEY_PREFIX, user?.id)
  }

  const firstName = extractFirstName(user?.displayName, 'Amor')
  const partnerFirstName = extractFirstName(partner?.display_name, 'tu pareja')
  const greeting = getTimeOfDayGreeting()
  const editorialDate = formatEditorialMonthDay(activity?.logical_date ?? getTodayLocalDate())
  const hasAnsweredToday = Boolean(activity?.my_submission)

  if (!partner) {
    return (
      <TabCascadeContainer tab="today" className="w-full flex-1 flex flex-col justify-center">
        <TabCascadeItem>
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
        </TabCascadeItem>
      </TabCascadeContainer>
    )
  }

  return (
    <TabCascadeContainer tab="today" className="w-full space-y-5">
      <TabCascadeItem>
        <header className="px-1 text-left">
          <div className="space-y-0.5 min-w-0">
            <p className="font-ui-soft text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-text-muted)]/60">
              {editorialDate}
            </p>
            <h1 className="font-brand-tagline text-[24px] tracking-[-0.02em] leading-tight truncate">
              <span className="font-medium text-[var(--brand-text-muted)]/80">{greeting}, </span>
              <span className="font-bold text-[var(--brand-text)]">{firstName}</span>
            </h1>
          </div>
        </header>
      </TabCascadeItem>

      <TabCascadeItem>
        <div
          ref={activityCardRef}
          className={clsx(
            'rounded-[30px] transition-shadow duration-500',
            isActivityHighlighted &&
              'ring-2 ring-[var(--brand-magenta)]/45 shadow-[0_0_28px_rgba(var(--silk-magenta-rgb,216,80,122),0.26)]'
          )}
        >
          <TodayActivityCard
            autoReveal={autoRevealLatched}
            paused={activeTab !== 'today'}
            onSealed={handleActivitySealed}
            onSealingChange={setIsSealing}
            waitingFooterSlot={
              <ContextualPushPrompt partnerName={partnerFirstName} variant="post_submission" />
            }
          />
        </div>
      </TabCascadeItem>

      {!isSealing && (
        <TabCascadeItem>
          <motion.div
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.28, ease: 'easeOut' }}
            className="space-y-3"
          >
            {hasAnsweredToday && (
              <AffectionGestureCard
                partnerName={partnerFirstName}
                disabled={isSendingAffection}
                cooldownSeconds={affectionCooldownSeconds}
                onSend={() => sendQuickAffection({ skipFloatingBurst: true })}
              />
            )}

            <CaptureMomentButton variant="card" />

            {hasAnsweredToday && canInstallApp && !isInstallTipDismissed && (
              <div className="relative w-full">
                <div className="absolute -top-2.5 -right-2.5 z-20">
                  <CrystalIconButton
                    size="sm"
                    onClick={handleDismissInstallTip}
                    aria-label="Cerrar sugerencia de instalación"
                    className="w-7 h-7 rounded-full shadow-sm"
                  >
                    <X className="w-3.5 h-3.5" />
                  </CrystalIconButton>
                </div>

                <GlassPanel
                  variant="subtle"
                  radius={18}
                  padding="sm"
                  className="flex items-center justify-between gap-2.5 text-left"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Download className="w-4 h-4 text-[var(--brand-magenta)] shrink-0 mt-0.5" />
                    <p className="text-[11.5px] font-ui-soft leading-relaxed text-[var(--brand-text-muted)]">
                      <strong className="text-[var(--brand-text)]">Instala LazUs</strong> en tu
                      pantalla de inicio para abrirla al instante.
                    </p>
                  </div>
                  <CrystalPillButton
                    variant="compact"
                    loading={isInstallingApp}
                    disabled={isInstallingApp}
                    onClick={() => void promptInstall()}
                    className="shrink-0"
                  >
                    Instalar
                  </CrystalPillButton>
                </GlassPanel>
              </div>
            )}

            {hasAnsweredToday && !isNfcTipDismissed && (
              <div className="relative w-full">
                <div className="absolute -top-2.5 -right-2.5 z-20">
                  <CrystalIconButton
                    size="sm"
                    onClick={handleDismissNfcTip}
                    aria-label="Cerrar tip de pulsera"
                    className="w-7 h-7 rounded-full shadow-sm"
                  >
                    <X className="w-3.5 h-3.5" />
                  </CrystalIconButton>
                </div>

                <GlassPanel
                  variant="subtle"
                  radius={18}
                  padding="sm"
                  className="flex items-start gap-2.5 text-left"
                >
                  <Smartphone className="w-4 h-4 text-[var(--brand-magenta)] shrink-0 mt-0.5" />
                  <p className="pr-2 text-[11.5px] font-ui-soft leading-relaxed text-[var(--brand-text-muted)]">
                    <strong className="text-[var(--brand-text)]">Tip de pulsera:</strong> al tocar tu
                    pulsera accedes directo a la actividad diaria; si ya contestaste y{' '}
                    <strong className="text-[var(--brand-text)]">{partnerFirstName}</strong> aún
                    no, acercarla le enviará un latido.
                  </p>
                </GlassPanel>
              </div>
            )}
          </motion.div>
        </TabCascadeItem>
      )}
    </TabCascadeContainer>
  )
}
