import { createContext, useContext } from 'react'

export interface AppShellContextValue {
  openPushModal: () => void
  openPairingModal: () => void
  sendQuickAffection: (options?: { skipFloatingBurst?: boolean }) => void
  isSendingAffection: boolean
  autoRevealLatched: boolean
}

export const AppShellContext = createContext<AppShellContextValue | null>(null)

export function useAppShell(): AppShellContextValue {
  const ctx = useContext(AppShellContext)
  if (!ctx) {
    throw new Error('useAppShell debe usarse dentro de AuthenticatedAppShell')
  }
  return ctx
}
