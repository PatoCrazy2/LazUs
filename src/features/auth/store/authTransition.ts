/**
 * Lightweight shared transition lock between Auth forms (LoginForm / RegisterForm)
 * and TanStack Router guards (`guestLayoutRoute.beforeLoad`).
 *
 * Prevents an immediate redirect to `/` right when `login()` / `register()` updates
 * `AUTH_QUERY_KEY`, giving the liquid-chrome morph -> rising checkmark bubble -> burst
 * choreography ~1.1s to finish cleanly over the continuous `AuthLiquidBackground`.
 *
 * Includes a 6s failsafe timer so the app can never get stuck on a guest route.
 */
type Listener = () => void

const SAFETY_TIMEOUT_MS = 6000

let isTransitioning = false
let safetyTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<Listener>()

function emit() {
  for (const listener of listeners) {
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
}
