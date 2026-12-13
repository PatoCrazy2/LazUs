/**
 * Reference-counted store keeping a single root-level `<LiquidSilkBackdropHost />`
 * continuously mounted across route transitions (Auth -> Login Burst -> Post-Auth Onboarding)
 * with a short release grace window so the WebGL context and wave phase never reset.
 */
type Listener = () => void

export interface LiquidSilkObsidianOrigin {
  x: number
  y: number
}

export interface LiquidSilkBackdropSnapshot {
  isMounted: boolean
  pulseActive: boolean
  elevated: boolean
  obsidianActive: boolean
  obsidianOrigin: LiquidSilkObsidianOrigin | null
  obsidianInstant: boolean
}

export const LIQUID_SILK_RELEASE_GRACE_MS = 220

// Shared wave clock epoch so silk motion phase stays continuous across LiquidSilkBackground & LiquidCrystalCard
export const SILK_EPOCH_MS = typeof performance !== 'undefined' ? performance.now() : 0

let activeCount = 0
let pulseCount = 0
let elevatedCount = 0
let releaseTimer: ReturnType<typeof setTimeout> | null = null

let snapshot: LiquidSilkBackdropSnapshot = {
  isMounted: false,
  pulseActive: false,
  elevated: false,
  obsidianActive: false,
  obsidianOrigin: null,
  obsidianInstant: false,
}

const listeners = new Set<Listener>()

function emitSnapshot(next: LiquidSilkBackdropSnapshot) {
  if (
    snapshot.isMounted === next.isMounted &&
    snapshot.pulseActive === next.pulseActive &&
    snapshot.elevated === next.elevated &&
    snapshot.obsidianActive === next.obsidianActive &&
    snapshot.obsidianInstant === next.obsidianInstant &&
    snapshot.obsidianOrigin?.x === next.obsidianOrigin?.x &&
    snapshot.obsidianOrigin?.y === next.obsidianOrigin?.y
  ) {
    return
  }
  snapshot = next
  for (const listener of listeners) {
    listener()
  }
}

function emitIfChanged(nextMounted: boolean, nextPulse: boolean, nextElevated: boolean) {
  emitSnapshot({
    ...snapshot,
    isMounted: nextMounted,
    pulseActive: nextPulse,
    elevated: nextElevated,
  })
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

  acquire(pulseActive = false, elevated = false): () => void {
    if (releaseTimer !== null) {
      clearTimeout(releaseTimer)
      releaseTimer = null
    }

    activeCount += 1
    if (pulseActive) {
      pulseCount += 1
    }
    if (elevated) {
      elevatedCount += 1
    }

    emitIfChanged(true, pulseCount > 0, elevatedCount > 0)

    let released = false
    return () => {
      if (released) return
      released = true

      activeCount = Math.max(0, activeCount - 1)
      if (pulseActive) {
        pulseCount = Math.max(0, pulseCount - 1)
      }
      if (elevated) {
        elevatedCount = Math.max(0, elevatedCount - 1)
      }

      if (activeCount > 0) {
        emitIfChanged(true, pulseCount > 0, elevatedCount > 0)
        return
      }

      // Grace window keeps the single WebGL canvas alive across SPA route handoffs
      releaseTimer = setTimeout(() => {
        releaseTimer = null
        if (activeCount === 0) {
          emitIfChanged(false, false, false)
        }
      }, LIQUID_SILK_RELEASE_GRACE_MS)
    }
  },

  /**
   * Activa/desactiva internamente el teñido de seda negra obsidiana en el shader WebGL raíz
   * exclusivamente para el Modo LazUs (nunca expuesto como tema seleccionable).
   */
  setObsidianMode(
    active: boolean,
    origin: LiquidSilkObsidianOrigin | null = null,
    options?: { instant?: boolean }
  ): void {
    emitSnapshot({
      ...snapshot,
      obsidianActive: active,
      obsidianOrigin: origin ?? snapshot.obsidianOrigin,
      obsidianInstant: Boolean(options?.instant),
    })
  },

  /** Test helper to reset store state deterministically. */
  reset(): void {
    if (releaseTimer !== null) {
      clearTimeout(releaseTimer)
      releaseTimer = null
    }
    activeCount = 0
    pulseCount = 0
    elevatedCount = 0
    emitSnapshot({
      isMounted: false,
      pulseActive: false,
      elevated: false,
      obsidianActive: false,
      obsidianOrigin: null,
      obsidianInstant: false,
    })
  },
}
