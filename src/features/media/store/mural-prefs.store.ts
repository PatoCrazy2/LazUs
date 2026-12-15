import { db, type LocalMuralWallPrefs } from '../../../db'
import type { MonthlyWallLayoutPrefs } from '../utils/yope-layout'

export const DEFAULT_MURAL_BLOCK_ID = 'default'
export const DEFAULT_MURAL_PREFS_DEBOUNCE_MS = 250

export function buildMuralPrefsKey(
  monthKey: string,
  blockId: string = DEFAULT_MURAL_BLOCK_ID
): string {
  return `${monthKey}:${blockId || DEFAULT_MURAL_BLOCK_ID}`
}

export function isEmptyMuralPrefs(prefs: MonthlyWallLayoutPrefs | null | undefined): boolean {
  if (!prefs) return true
  return (
    (prefs.shuffleSeed ?? 0) === 0 &&
    Object.keys(prefs.modeOverrides ?? {}).length === 0 &&
    Object.keys(prefs.positionOffsets ?? {}).length === 0 &&
    Object.keys(prefs.zOrderOverrides ?? {}).length === 0 &&
    Object.keys(prefs.scaleOverrides ?? {}).length === 0
  )
}

function normalizePrefs(prefs: MonthlyWallLayoutPrefs): MonthlyWallLayoutPrefs {
  const positionOffsets =
    prefs.positionOffsets && Object.keys(prefs.positionOffsets).length > 0
      ? { ...prefs.positionOffsets }
      : undefined
  const zOrderOverrides =
    prefs.zOrderOverrides && Object.keys(prefs.zOrderOverrides).length > 0
      ? { ...prefs.zOrderOverrides }
      : undefined
  const scaleOverrides =
    prefs.scaleOverrides && Object.keys(prefs.scaleOverrides).length > 0
      ? { ...prefs.scaleOverrides }
      : undefined

  return {
    shuffleSeed: Number.isFinite(prefs.shuffleSeed) ? prefs.shuffleSeed : 0,
    modeOverrides: { ...(prefs.modeOverrides ?? {}) },
    ...(positionOffsets ? { positionOffsets } : {}),
    ...(zOrderOverrides ? { zOrderOverrides } : {}),
    ...(scaleOverrides ? { scaleOverrides } : {}),
  }
}

function fromLocalRecord(record: LocalMuralWallPrefs): MonthlyWallLayoutPrefs {
  return normalizePrefs({
    shuffleSeed: record.shuffleSeed ?? 0,
    modeOverrides: record.modeOverrides ?? {},
    positionOffsets: record.positionOffsets,
    zOrderOverrides: record.zOrderOverrides,
    scaleOverrides: record.scaleOverrides,
  })
}

function hasIndexedDbSupport(): boolean {
  return typeof indexedDB !== 'undefined'
}

interface PendingWriteEntry {
  timer: ReturnType<typeof setTimeout>
  monthKey: string
  blockId: string
  prefs: MonthlyWallLayoutPrefs
}

// Caché ligera en memoria sincronizada con Dexie para evitar parpadeos al cambiar de mes
const memoryPrefsCache = new Map<string, MonthlyWallLayoutPrefs>()
const pendingWrites = new Map<string, PendingWriteEntry>()

async function commitPrefsToDexie(
  monthKey: string,
  blockId: string,
  prefs: MonthlyWallLayoutPrefs
): Promise<void> {
  const key = buildMuralPrefsKey(monthKey, blockId)
  if (!hasIndexedDbSupport()) return

  try {
    if (isEmptyMuralPrefs(prefs)) {
      await db.mural_wall_prefs.delete(key)
      return
    }

    const normalized = normalizePrefs(prefs)
    const record: LocalMuralWallPrefs = {
      key,
      monthKey,
      blockId,
      shuffleSeed: normalized.shuffleSeed,
      modeOverrides: normalized.modeOverrides,
      positionOffsets: normalized.positionOffsets,
      zOrderOverrides: normalized.zOrderOverrides,
      scaleOverrides: normalized.scaleOverrides,
      updatedAt: Date.now(),
    }
    await db.mural_wall_prefs.put(record)
  } catch {
    // Nunca interrumpir la edición del mural si IndexedDB está restringida (ej. modo privado Safari)
  }
}

export const muralPrefsStore = {
  /**
   * Lectura síncrona instantánea desde la caché en memoria (útil para estado inicial sin flicker).
   */
  getCachedPrefs(
    monthKey: string,
    blockId: string = DEFAULT_MURAL_BLOCK_ID
  ): MonthlyWallLayoutPrefs | undefined {
    const cached = memoryPrefsCache.get(buildMuralPrefsKey(monthKey, blockId))
    return cached ? normalizePrefs(cached) : undefined
  },

  /**
   * Carga preferencias persistidas desde Dexie (`db.mural_wall_prefs`) por `monthKey:blockId`.
   */
  async loadPrefs(
    monthKey: string,
    blockId: string = DEFAULT_MURAL_BLOCK_ID
  ): Promise<MonthlyWallLayoutPrefs | null> {
    const key = buildMuralPrefsKey(monthKey, blockId)

    const pending = pendingWrites.get(key)
    if (pending) {
      return isEmptyMuralPrefs(pending.prefs) ? null : normalizePrefs(pending.prefs)
    }

    if (!hasIndexedDbSupport()) {
      const mem = memoryPrefsCache.get(key)
      return mem ? normalizePrefs(mem) : null
    }

    try {
      const record = await db.mural_wall_prefs.get(key)
      if (!record) {
        memoryPrefsCache.delete(key)
        return null
      }
      const parsed = fromLocalRecord(record)
      if (isEmptyMuralPrefs(parsed)) {
        memoryPrefsCache.delete(key)
        return null
      }
      memoryPrefsCache.set(key, parsed)
      return normalizePrefs(parsed)
    } catch {
      const mem = memoryPrefsCache.get(key)
      return mem ? normalizePrefs(mem) : null
    }
  },

  /**
   * Guarda inmediatamente en memoria y en Dexie (`db.mural_wall_prefs`).
   * Si las preferencias están vacías, elimina el registro.
   */
  async savePrefs(
    monthKey: string,
    prefs: MonthlyWallLayoutPrefs,
    blockId: string = DEFAULT_MURAL_BLOCK_ID
  ): Promise<void> {
    const key = buildMuralPrefsKey(monthKey, blockId)
    const existingPending = pendingWrites.get(key)
    if (existingPending) {
      clearTimeout(existingPending.timer)
      pendingWrites.delete(key)
    }

    const normalized = normalizePrefs(prefs)
    if (isEmptyMuralPrefs(normalized)) {
      memoryPrefsCache.delete(key)
    } else {
      memoryPrefsCache.set(key, normalized)
    }

    await commitPrefsToDexie(monthKey, blockId, normalized)
  },

  /**
   * Persistencia debounced para evitar escrituras excesivas a IndexedDB durante arrastres 60fps.
   * Actualiza la caché en memoria de forma síncrona y programa el volcado a Dexie.
   */
  savePrefsDebounced(
    monthKey: string,
    prefs: MonthlyWallLayoutPrefs,
    options?: { blockId?: string; delayMs?: number }
  ): void {
    const blockId = options?.blockId ?? DEFAULT_MURAL_BLOCK_ID
    const delayMs = options?.delayMs ?? DEFAULT_MURAL_PREFS_DEBOUNCE_MS
    const key = buildMuralPrefsKey(monthKey, blockId)

    const normalized = normalizePrefs(prefs)
    if (isEmptyMuralPrefs(normalized)) {
      memoryPrefsCache.delete(key)
    } else {
      memoryPrefsCache.set(key, normalized)
    }

    const existingPending = pendingWrites.get(key)
    if (existingPending) {
      clearTimeout(existingPending.timer)
    }

    const timer = setTimeout(() => {
      pendingWrites.delete(key)
      void commitPrefsToDexie(monthKey, blockId, normalized)
    }, Math.max(0, delayMs))

    pendingWrites.set(key, {
      timer,
      monthKey,
      blockId,
      prefs: normalized,
    })
  },

  /**
   * Fuerza el volcado inmediato a Dexie de una o todas las escrituras debounced pendientes
   * (llamar en cleanup/unmount o `visibilitychange: hidden` para no perder ediciones).
   */
  async flushPendingSaves(monthKey?: string, blockId?: string): Promise<void> {
    if (monthKey) {
      const key = buildMuralPrefsKey(monthKey, blockId ?? DEFAULT_MURAL_BLOCK_ID)
      const entry = pendingWrites.get(key)
      if (!entry) return
      clearTimeout(entry.timer)
      pendingWrites.delete(key)
      await commitPrefsToDexie(entry.monthKey, entry.blockId, entry.prefs)
      return
    }

    const entries = Array.from(pendingWrites.values())
    for (const entry of entries) {
      clearTimeout(entry.timer)
    }
    pendingWrites.clear()
    await Promise.all(
      entries.map((entry) => commitPrefsToDexie(entry.monthKey, entry.blockId, entry.prefs))
    )
  },

  /**
   * Elimina preferencias para un `monthKey:blockId`.
   */
  async deletePrefs(
    monthKey: string,
    blockId: string = DEFAULT_MURAL_BLOCK_ID
  ): Promise<void> {
    const key = buildMuralPrefsKey(monthKey, blockId)
    const existingPending = pendingWrites.get(key)
    if (existingPending) {
      clearTimeout(existingPending.timer)
      pendingWrites.delete(key)
    }
    memoryPrefsCache.delete(key)
    if (!hasIndexedDbSupport()) return
    try {
      await db.mural_wall_prefs.delete(key)
    } catch {
      // Ignorar fallos de almacenamiento local
    }
  },

  /**
   * Limpia caché en memoria y timers pendientes (útil en tests y cierre de sesión).
   */
  clearMemoryCache(): void {
    for (const entry of pendingWrites.values()) {
      clearTimeout(entry.timer)
    }
    pendingWrites.clear()
    memoryPrefsCache.clear()
  },
}
