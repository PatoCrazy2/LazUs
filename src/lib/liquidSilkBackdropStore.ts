/**
 * Reference-counted store keeping a single root-level `<LiquidSilkBackdropHost />`
 * continuously mounted across route transitions (Auth -> Login Burst -> Post-Auth Onboarding)
 * with a short release grace window so the WebGL context and wave phase never reset.
 */
type Listener = () => void

export interface LiquidSilkBackdropSnapshot {
  isMounted: boolean
  pulseActive: boolean
}

export const LIQUID_SILK_RELEASE_GRACE_MS = 220

// Shared wave clock epoch so silk motion phase stays continuous across LiquidSilkBackground & LiquidCrystalCard
export const SILK_EPOCH_MS = typeof performance !== 'undefined' ? performance.now() : 0

let activeCount = 0
let pulseCount = 0
let releaseTimer: ReturnType<typeof setTimeout> | null = null

let snapshot: LiquidSilkBackdropSnapshot = {
  isMounted: false,
  pulseActive: false,
}

const listeners = new Set<Listener>()

function emitIfChanged(nextMounted: boolean, nextPulse: boolean) {
  if (snapshot.isMounted === nextMounted && snapshot.pulseActive === nextPulse) {
    return
  }
  snapshot = {
    isMounted: nextMounted,
    pulseActive: nextPulse,
  }
  for (const listener of listeners) {
    listener()
  }
}

export const liquidSilkBackdropStore = {
  getSnapshot(): LiquidSilkBackdropSnapshot {
    return snapshot
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },

  acquire(pulseActive = false): () => void {
    if (releaseTimer !== null) {
      clearTimeout(releaseTimer)
      releaseTimer = null
    }

    activeCount += 1
    if (pulseActive) {
      pulseCount += 1
    }

    emitIfChanged(true, pulseCount > 0)

    let released = false
    return () => {
      if (released) return
      released = true

      activeCount = Math.max(0, activeCount - 1)
      if (pulseActive) {
        pulseCount = Math.max(0, pulseCount - 1)
      }

      if (activeCount > 0) {
        emitIfChanged(true, pulseCount > 0)
        return
      }

      // Grace window keeps the single WebGL canvas alive across SPA route handoffs
      releaseTimer = setTimeout(() => {
        releaseTimer = null
        if (activeCount === 0) {
          emitIfChanged(false, false)
        }
      }, LIQUID_SILK_RELEASE_GRACE_MS)
    }
  },

  /** Test helper to reset store state deterministically. */
  reset(): void {
    if (releaseTimer !== null) {
      clearTimeout(releaseTimer)
      releaseTimer = null
    }
    activeCount = 0
    pulseCount = 0
    emitIfChanged(false, false)
  },
}
