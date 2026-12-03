/**
 * Lightweight shared transition lock & root burst host store between Auth forms
 * (LoginForm / RegisterForm), `<AuthBurstHost />`, and TanStack Router guards
 * (`guestLayoutRoute.beforeLoad`).
 *
 * 1. Prevents an immediate redirect to `/` right when `login()` / `register()` updates
 *    `AUTH_QUERY_KEY`, giving the liquid-chrome morph -> rising checkmark bubble -> burst
 *    choreography ~2.62s to reach `T_POP` over the continuous `LiquidSilkBackdropHost`.
 * 2. Hosts the burst overlay at app root so navigation to `/` can occur at the exact
 *    `T_POP` frame while the receding capillary rim & micro-mist keep evaporating on top
 *    of `PostAuthOnboarding` as the user's 3D Liquid Chrome name blooms from the center.
 * 3. Includes a 6s failsafe timer so the app can never get stuck on a guest route.
 */
type Listener = () => void

export interface AuthBurstAnchor {
  startCenterX: number
  startCenterY: number
  width: number
  height: number
}

export interface ActiveAuthBurst {
  id: number
  anchor: AuthBurstAnchor
  shouldReduceMotion: boolean
  onPop: () => void
}

const SAFETY_TIMEOUT_MS = 6000
const RECENT_POP_WINDOW_MS = 2500

let isTransitioning = false
let safetyTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<Listener>()

let burstIdSeq = 0
let activeBurst: ActiveAuthBurst | null = null
let activeBurstPopped = false
let burstSafetyTimer: ReturnType<typeof setTimeout> | null = null
let lastPopTimestamp: number | null = null
const burstListeners = new Set<Listener>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

function emitBurst() {
  for (const listener of burstListeners) {
    listener()
  }
}

export const authTransitionStore = {
  getSnapshot(): boolean {
    return isTransitioning
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },

  begin(): void {
    if (safetyTimer) {
      clearTimeout(safetyTimer)
    }
    safetyTimer = setTimeout(() => {
      safetyTimer = null
      if (isTransitioning) {
        isTransitioning = false
        emit()
      }
    }, SAFETY_TIMEOUT_MS)

    if (!isTransitioning) {
      isTransitioning = true
      emit()
    }
  },

  finish(): void {
    if (safetyTimer) {
      clearTimeout(safetyTimer)
      safetyTimer = null
    }
    if (isTransitioning) {
      isTransitioning = false
      emit()
    }
  },

  getBurstSnapshot(): ActiveAuthBurst | null {
    return activeBurst
  },

  subscribeBurst(listener: Listener): () => void {
    burstListeners.add(listener)
    return () => {
      burstListeners.delete(listener)
    }
  },

  startBurst(params: Omit<ActiveAuthBurst, 'id'>): number {
    if (burstSafetyTimer) {
      clearTimeout(burstSafetyTimer)
    }
    const id = ++burstIdSeq
    activeBurstPopped = false
    activeBurst = {
      id,
      anchor: params.anchor,
      shouldReduceMotion: params.shouldReduceMotion,
      onPop: params.onPop,
    }
    burstSafetyTimer = setTimeout(() => {
      burstSafetyTimer = null
      if (activeBurst?.id === id) {
        authTransitionStore.completeBurst(id)
      }
    }, SAFETY_TIMEOUT_MS)
    emitBurst()
    return id
  },

  notifyBurstPop(id: number): void {
    if (!activeBurst || activeBurst.id !== id || activeBurstPopped) return
    activeBurstPopped = true
    lastPopTimestamp = Date.now()
    const onPop = activeBurst.onPop
    onPop()
  },

  completeBurst(id: number): void {
    if (!activeBurst || activeBurst.id !== id) return
    const pendingPop = !activeBurstPopped ? activeBurst.onPop : null
    if (burstSafetyTimer) {
      clearTimeout(burstSafetyTimer)
      burstSafetyTimer = null
    }
    activeBurstPopped = true
    activeBurst = null
    emitBurst()
    if (pendingPop) {
      lastPopTimestamp = Date.now()
      pendingPop()
    }
  },

  consumeRecentBurstPop(): boolean {
    if (lastPopTimestamp === null) return false
    const age = Date.now() - lastPopTimestamp
    lastPopTimestamp = null
    return age >= 0 && age <= RECENT_POP_WINDOW_MS
  },

  /** Test helper to clear burst overlay and pop timestamp deterministically. */
  resetBurst(): void {
    if (burstSafetyTimer) {
      clearTimeout(burstSafetyTimer)
      burstSafetyTimer = null
    }
    activeBurst = null
    activeBurstPopped = false
    lastPopTimestamp = null
    emitBurst()
  },
}
