import { useSyncExternalStore } from 'react'
import { detectStandaloneMode } from '../features/notifications/utils/pushSupport'

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

export interface PwaInstallSnapshot {
  canInstall: boolean
  isStandalone: boolean
  isPrompting: boolean
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
let isStandaloneState = detectStandaloneMode()
let isPromptingState = false
let listenersAttached = false
let cachedSnapshot: PwaInstallSnapshot = {
  canInstall: false,
  isStandalone: isStandaloneState,
  isPrompting: false,
}

const subscribers = new Set<() => void>()

function syncStandaloneDocumentAttribute(isStandalone: boolean) {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.pwaStandalone = isStandalone ? 'true' : 'false'
}

function updateSnapshot() {
  syncStandaloneDocumentAttribute(isStandaloneState)
  const next: PwaInstallSnapshot = {
    canInstall: Boolean(deferredPrompt) && !isStandaloneState,
    isStandalone: isStandaloneState,
    isPrompting: isPromptingState,
  }
  if (
    next.canInstall === cachedSnapshot.canInstall &&
    next.isStandalone === cachedSnapshot.isStandalone &&
    next.isPrompting === cachedSnapshot.isPrompting
  ) {
    return
  }
  cachedSnapshot = next
  for (const listener of subscribers) {
    listener()
  }
}

function handleBeforeInstallPrompt(event: Event) {
  const promptEvent = event as BeforeInstallPromptEvent
  if (typeof promptEvent.prompt !== 'function') return
  promptEvent.preventDefault()
  deferredPrompt = promptEvent
  isStandaloneState = detectStandaloneMode()
  updateSnapshot()
}

function handleAppInstalled() {
  deferredPrompt = null
  isStandaloneState = true
  isPromptingState = false
  updateSnapshot()
}

export function initPwaInstallListeners(): void {
  if (listenersAttached || typeof window === 'undefined') return
  listenersAttached = true
  isStandaloneState = detectStandaloneMode()
  updateSnapshot()

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  window.addEventListener('appinstalled', handleAppInstalled)

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)')
    const onDisplayModeChange = () => {
      isStandaloneState = detectStandaloneMode()
      if (isStandaloneState) {
        deferredPrompt = null
      }
      updateSnapshot()
    }
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onDisplayModeChange)
    }
  }
}

export const pwaInstallStore = {
  getSnapshot(): PwaInstallSnapshot {
    return cachedSnapshot
  },

  subscribe(listener: () => void): () => void {
    subscribers.add(listener)
    return () => {
      subscribers.delete(listener)
    }
  },

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!deferredPrompt || isPromptingState || isStandaloneState) {
      return 'unavailable'
    }

    const activePrompt = deferredPrompt
    isPromptingState = true
    updateSnapshot()

    try {
      await activePrompt.prompt()
      const choice = await activePrompt.userChoice
      deferredPrompt = null
      if (choice.outcome === 'accepted') {
        isStandaloneState = true
      }
      return choice.outcome
    } catch {
      deferredPrompt = null
      return 'dismissed'
    } finally {
      isPromptingState = false
      updateSnapshot()
    }
  },

  /** Solo para pruebas unitarias deterministas */
  _resetForTests(): void {
    deferredPrompt = null
    isStandaloneState = detectStandaloneMode()
    isPromptingState = false
    syncStandaloneDocumentAttribute(isStandaloneState)
    cachedSnapshot = {
      canInstall: false,
      isStandalone: isStandaloneState,
      isPrompting: false,
    }
    if (typeof window !== 'undefined' && listenersAttached) {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
      listenersAttached = false
    }
  },
}

// Registrar de inmediato al importar el módulo para no perder `beforeinstallprompt` en el arranque
initPwaInstallListeners()

const SERVER_SNAPSHOT: PwaInstallSnapshot = {
  canInstall: false,
  isStandalone: false,
  isPrompting: false,
}

export function usePwaInstall() {
  const snapshot = useSyncExternalStore(
    pwaInstallStore.subscribe,
    pwaInstallStore.getSnapshot,
    () => SERVER_SNAPSHOT
  )

  return {
    ...snapshot,
    promptInstall: pwaInstallStore.promptInstall,
  }
}
