import { createContext, useContext } from 'react'
import type { AppNavTab } from './FloatingBottomNav'
import type { TabDirection } from './tabCascadeConfig'

export interface AppShellContextValue {
  activeTab: AppNavTab
  tabDirection?: TabDirection
  tabTransitionSeq?: number
  openPushModal: () => void
  openPairingModal: () => void
  sendQuickAffection: (options?: { skipFloatingBurst?: boolean }) => void
  isSendingAffection: boolean
  affectionCooldownSeconds?: number
  autoRevealLatched: boolean
  setBottomNavHidden: (hidden: boolean) => void
}

export const AppShellContext = createContext<AppShellContextValue | null>(null)

export function useAppShell(): AppShellContextValue {
  const ctx = useContext(AppShellContext)
  if (!ctx) {
    throw new Error('useAppShell debe usarse dentro de AuthenticatedAppShell')
  }
  return ctx
}
