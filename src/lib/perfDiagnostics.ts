import { db } from '../db'
import { detectIosDevice, detectStandaloneMode } from '../features/notifications/utils/pushSupport'

export const PERF_SESSION_KEY = 'lazus_perf'
export const MAX_METRIC_SAMPLES = 50
export const MAX_FPS_SESSIONS = 20

const ALLOWED_CUTOUT_MODES = ['silhouette', 'organic_fallback'] as const
const ALLOWED_MIME_TYPES = ['image/webp', 'image/jpeg', 'image/png', 'unknown'] as const
const ALLOWED_RECONNECT_TRIGGERS = ['visibility', 'online', 'pong_timeout'] as const

export type PerfCutoutMode = (typeof ALLOWED_CUTOUT_MODES)[number]
export type PerfBakeMimeType = (typeof ALLOWED_MIME_TYPES)[number]
export type PerfReconnectTrigger = (typeof ALLOWED_RECONNECT_TRIGGERS)[number]

export interface DurationSummary {
  count: number
  p50Ms: number | null
  p95Ms: number | null
  maxMs: number | null
}

export interface CutoutMetricSample {
  durationMs: number
  mode: PerfCutoutMode
  fromCache: boolean
  deferred: boolean
}

export interface BakeMetricSample {
  durationMs: number
  fromCache: boolean
  blobKb: number
  mimeType: PerfBakeMimeType
  photoCount: number
}

export interface ExportPngMetricSample {
  durationMs: number
  blobKb: number
  photoCount: number
}

export interface FpsSampleSession {
  durationMs: number
  minFps: number
  avgFps: number
  droppedFrames: number
  sampleCount: number
}

export interface RealtimeReconnectSample {
  durationMs: number
  trigger: PerfReconnectTrigger
}

export interface StorageTableCounts {
  subject_cutouts: number | null
  mural_baked_blocks: number | null
  mural_wall_prefs: number | null
  outbox: number | null
}

export interface PerfDiagnosticsReport {
  schemaVersion: 1
  capturedAt: string
  env: {
    isIos: boolean
    isStandalone: boolean
    dpr: number
    viewport: string
    prefersReducedMotion: boolean
  }
  storage: {
    persisted: boolean | null
    usageMb: number | null
    quotaMb: number | null
    tables: StorageTableCounts
  }
  vitals: {
    lcpMs: number | null
    cls: number | null
    inpMs: number | null
    longTasksCount: number
    maxLongTaskMs: number | null
  }
  cutout: {
    summary: DurationSummary
    cacheHits: number
    deferredCount: number
    samples: CutoutMetricSample[]
  }
  bake: {
    summary: DurationSummary
    cacheHits: number
    samples: BakeMetricSample[]
  }
  exportPng: {
    summary: DurationSummary
    samples: ExportPngMetricSample[]
  }
  fps: {
    latest: FpsSampleSession | null
    sessions: FpsSampleSession[]
  }
  realtime: {
    reconnectSummary: DurationSummary
    pongTimeouts: number
    reconnects: RealtimeReconnectSample[]
  }
  webgl: {
    contextLostCount: number
  }
}

export interface PerfEnvOptions {
  search?: string
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
}

export interface BuildReportOptions {
  getStorageEstimate?: () => Promise<{ usage?: number; quota?: number } | null>
  getTableCounts?: () => Promise<StorageTableCounts>
}

interface InternalPerfState {
  storagePersisted: boolean | null
  lcpMs: number | null
  cls: number | null
  inpMs: number | null
  longTasksCount: number
  maxLongTaskMs: number | null
  cutouts: CutoutMetricSample[]
  bakes: BakeMetricSample[]
  exports: ExportPngMetricSample[]
  fpsSessions: FpsSampleSession[]
  reconnects: RealtimeReconnectSample[]
  pongTimeouts: number
  webglContextLostCount: number
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
const URL_OR_QUERY_RE = /https?:\/\/|blob:|data:|\?[a-z0-9_]+=/i
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const VIEWPORT_RE = /^\d{1,5}x\d{1,5}$/
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/

let enabled = false
let observersInstalled = false
let activeObservers: PerformanceObserver[] = []
let state: InternalPerfState | null = null
const listeners = new Set<() => void>()

function createEmptyState(): InternalPerfState {
  return {
    storagePersisted: null,
    lcpMs: null,
    cls: null,
    inpMs: null,
    longTasksCount: 0,
    maxLongTaskMs: null,
    cutouts: [],
    bakes: [],
    exports: [],
    fpsSessions: [],
    reconnects: [],
    pongTimeouts: 0,
    webglContextLostCount: 0,
  }
}

function getState(): InternalPerfState {
  if (!state) {
    state = createEmptyState()
  }
  return state
}

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      // Never let a diagnostic UI listener break app flow
    }
  }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function safeNonNegNumber(value: unknown, decimals = 1): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0
  }
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function safeNullableNonNegNumber(value: unknown, decimals = 1): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null
  }
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function safeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0
  }
  return Math.floor(value)
}

function safeNullableInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null
  }
  return Math.floor(value)
}

function pushBounded<T>(list: T[], item: T, maxItems: number): void {
  list.push(item)
  if (list.length > maxItems) {
    list.splice(0, list.length - maxItems)
  }
}

function getDefaultSessionStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/**
 * Checks whether a string contains patterns resembling PII (emails, URLs with query/tokens, or UUIDs).
 */
export function containsPotentialPii(value: string): boolean {
  return EMAIL_RE.test(value) || URL_OR_QUERY_RE.test(value) || UUID_RE.test(value)
}

function normalizeMimeType(raw?: string): PerfBakeMimeType {
  if (!raw || containsPotentialPii(raw)) return 'unknown'
  const lower = raw.toLowerCase().trim()
  if (lower === 'image/webp' || lower === 'image/jpeg' || lower === 'image/png') {
    return lower
  }
  return 'unknown'
}

function normalizeEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  if (typeof raw === 'string' && !containsPotentialPii(raw) && (allowed as readonly string[]).includes(raw)) {
    return raw as T
  }
  return fallback
}

/**
 * Resolves opt-in activation from `?perf=1` / `?perf=0` and `sessionStorage.lazus_perf`.
 */
export function resolvePerfDiagnosticsEnabled(options?: PerfEnvOptions): boolean {
  const search =
    options?.search !== undefined
      ? options.search
      : typeof window !== 'undefined' && window.location
        ? window.location.search
        : ''
  const storage =
    options?.storage !== undefined ? options.storage : getDefaultSessionStorage()

  if (search) {
    try {
      const params = new URLSearchParams(search)
      const flag = params.get('perf')
      if (flag === '0') {
        try {
          storage?.removeItem(PERF_SESSION_KEY)
        } catch {
          // Ignore storage restrictions
        }
        return false
      }
      if (flag === '1') {
        try {
          storage?.setItem(PERF_SESSION_KEY, '1')
        } catch {
          // Ignore storage restrictions
        }
        return true
      }
    } catch {
      // Ignore malformed query string
    }
  }

  try {
    return storage?.getItem(PERF_SESSION_KEY) === '1'
  } catch {
    return false
  }
}

export function isPerfDiagnosticsEnabled(): boolean {
  return enabled
}

function installPerformanceObservers(): void {
  if (observersInstalled || typeof PerformanceObserver === 'undefined') {
    return
  }
  observersInstalled = true
  const s = getState()

  // 1. LCP
  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries()
      const last = entries[entries.length - 1]
      if (last && Number.isFinite(last.startTime)) {
        s.lcpMs = round1(last.startTime)
        notifyListeners()
      }
    })
    lcpObs.observe({ type: 'largest-contentful-paint', buffered: true })
    activeObservers.push(lcpObs)
  } catch {
    // Unsupported in this browser
  }

  // 2. CLS
  try {
    let clsAccum = 0
    const clsObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean }
        if (!shift.hadRecentInput && typeof shift.value === 'number' && Number.isFinite(shift.value)) {
          clsAccum += shift.value
          s.cls = round3(clsAccum)
        }
      }
      notifyListeners()
    })
    clsObs.observe({ type: 'layout-shift', buffered: true })
    activeObservers.push(clsObs)
  } catch {
    // Unsupported in WebKit/iOS Safari
  }

  // 3. INP / max interaction duration
  try {
    const inpObs = new PerformanceObserver((list) => {
      let updated = false
      for (const entry of list.getEntries()) {
        const evt = entry as PerformanceEntry & { interactionId?: number }
        if (typeof evt.duration === 'number' && Number.isFinite(evt.duration)) {
          const isInteraction =
            typeof evt.interactionId === 'number' ? evt.interactionId > 0 : evt.duration > 0
          if (isInteraction && (s.inpMs === null || evt.duration > s.inpMs)) {
            s.inpMs = round1(evt.duration)
            updated = true
          }
        }
      }
      if (updated) notifyListeners()
    })
    inpObs.observe({
      type: 'event',
      buffered: true,
      durationThreshold: 16,
    } as PerformanceObserverInit)
    activeObservers.push(inpObs)
  } catch {
    // Unsupported in WebKit/iOS Safari
  }

  // 4. Long Tasks
  try {
    const ltObs = new PerformanceObserver((list) => {
      let updated = false
      for (const entry of list.getEntries()) {
        if (typeof entry.duration === 'number' && Number.isFinite(entry.duration)) {
          s.longTasksCount += 1
          if (s.maxLongTaskMs === null || entry.duration > s.maxLongTaskMs) {
            s.maxLongTaskMs = round1(entry.duration)
          }
          updated = true
        }
      }
      if (updated) notifyListeners()
    })
    ltObs.observe({ type: 'longtask', buffered: true })
    activeObservers.push(ltObs)
  } catch {
    // Unsupported in WebKit/iOS Safari
  }
}

function disconnectObservers(): void {
  for (const obs of activeObservers) {
    try {
      obs.disconnect()
    } catch {
      // Ignore
    }
  }
  activeObservers = []
  observersInstalled = false
}

/**
 * Initializes performance diagnostics ONLY if `?perf=1` or `sessionStorage.lazus_perf === '1'`.
 * When disabled, does zero allocations and installs zero PerformanceObservers.
 */
export function initPerfDiagnostics(options?: PerfEnvOptions): boolean {
  const shouldEnable = resolvePerfDiagnosticsEnabled(options)
  if (!shouldEnable) {
    if (enabled) {
      disconnectObservers()
      enabled = false
    }
    return false
  }

  enabled = true
  getState()
  installPerformanceObservers()
  return true
}

export function disablePerfDiagnostics(
  storage: Pick<Storage, 'removeItem'> | null = getDefaultSessionStorage()
): void {
  disconnectObservers()
  enabled = false
  try {
    storage?.removeItem(PERF_SESSION_KEY)
  } catch {
    // Ignore
  }
  notifyListeners()
}

export function clearPerfDiagnosticsData(): void {
  if (!state) return
  const persisted = state.storagePersisted
  state = createEmptyState()
  state.storagePersisted = persisted
  notifyListeners()
}

export function resetPerfDiagnosticsForTests(): void {
  disconnectObservers()
  enabled = false
  state = null
  listeners.clear()
}

export function subscribePerfDiagnostics(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function recordStoragePersisted(persisted: boolean): void {
  if (!enabled) return
  getState().storagePersisted = Boolean(persisted)
  notifyListeners()
}

export function recordCutoutMetric(input: {
  durationMs: number
  mode: PerfCutoutMode
  fromCache: boolean
  deferred?: boolean
}): void {
  if (!enabled) return
  pushBounded(
    getState().cutouts,
    {
      durationMs: safeNonNegNumber(input.durationMs, 1),
      mode: normalizeEnum(input.mode, ALLOWED_CUTOUT_MODES, 'organic_fallback'),
      fromCache: Boolean(input.fromCache),
      deferred: Boolean(input.deferred),
    },
    MAX_METRIC_SAMPLES
  )
  notifyListeners()
}

export function recordBakeMetric(input: {
  durationMs: number
  fromCache: boolean
  blobBytes: number
  mimeType?: string
  photoCount: number
}): void {
  if (!enabled) return
  pushBounded(
    getState().bakes,
    {
      durationMs: safeNonNegNumber(input.durationMs, 1),
      fromCache: Boolean(input.fromCache),
      blobKb: safeNonNegNumber(input.blobBytes / 1024, 1),
      mimeType: normalizeMimeType(input.mimeType),
      photoCount: safeInt(input.photoCount),
    },
    MAX_METRIC_SAMPLES
  )
  notifyListeners()
}

export function recordExportPngMetric(input: {
  durationMs: number
  blobBytes: number
  photoCount: number
}): void {
  if (!enabled) return
  pushBounded(
    getState().exports,
    {
      durationMs: safeNonNegNumber(input.durationMs, 1),
      blobKb: safeNonNegNumber(input.blobBytes / 1024, 1),
      photoCount: safeInt(input.photoCount),
    },
    MAX_METRIC_SAMPLES
  )
  notifyListeners()
}

export function recordRealtimeReconnect(input: {
  durationMs: number
  trigger: PerfReconnectTrigger
}): void {
  if (!enabled) return
  pushBounded(
    getState().reconnects,
    {
      durationMs: safeNonNegNumber(input.durationMs, 1),
      trigger: normalizeEnum(input.trigger, ALLOWED_RECONNECT_TRIGGERS, 'visibility'),
    },
    MAX_METRIC_SAMPLES
  )
  notifyListeners()
}

export function recordRealtimePongTimeout(): void {
  if (!enabled) return
  getState().pongTimeouts += 1
  notifyListeners()
}

export function recordWebglContextLost(): void {
  if (!enabled) return
  getState().webglContextLostCount += 1
  notifyListeners()
}

export function recordFpsSession(session: FpsSampleSession): void {
  if (!enabled) return
  pushBounded(
    getState().fpsSessions,
    {
      durationMs: safeNonNegNumber(session.durationMs, 0),
      minFps: safeNonNegNumber(session.minFps, 1),
      avgFps: safeNonNegNumber(session.avgFps, 1),
      droppedFrames: safeInt(session.droppedFrames),
      sampleCount: safeInt(session.sampleCount),
    },
    MAX_FPS_SESSIONS
  )
  notifyListeners()
}

/**
 * Samples real frame cadence using requestAnimationFrame over `durationMs` (default 5s).
 */
export function startFpsSampler(
  durationMs = 5_000,
  onProgress?: (remainingMs: number) => void
): { promise: Promise<FpsSampleSession>; cancel: () => void } {
  let cancelled = false
  let rafId = 0

  const promise = new Promise<FpsSampleSession>((resolve) => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      const empty: FpsSampleSession = {
        durationMs: 0,
        minFps: 0,
        avgFps: 0,
        droppedFrames: 0,
        sampleCount: 0,
      }
      resolve(empty)
      return
    }

    const startTime = performance.now()
    let prevTime = startTime
    let bucketStart = startTime
    let bucketFrames = 0
    let totalFrames = 0
    let droppedFrames = 0
    let minFps = Number.POSITIVE_INFINITY

    const finish = (endTime: number) => {
      const totalElapsed = Math.max(1, endTime - startTime)
      const avgFps = round1((totalFrames * 1000) / totalElapsed)
      if (bucketFrames > 0) {
        const tailElapsed = Math.max(1, endTime - bucketStart)
        if (tailElapsed >= 250) {
          minFps = Math.min(minFps, (bucketFrames * 1000) / tailElapsed)
        }
      }
      const session: FpsSampleSession = {
        durationMs: Math.round(totalElapsed),
        minFps: Number.isFinite(minFps) ? round1(minFps) : avgFps,
        avgFps,
        droppedFrames,
        sampleCount: totalFrames,
      }
      if (!cancelled) {
        recordFpsSession(session)
      }
      resolve(session)
    }

    const tick = (now: number) => {
      if (cancelled) {
        finish(now)
        return
      }

      const delta = now - prevTime
      prevTime = now
      totalFrames += 1
      bucketFrames += 1

      if (delta > 25) {
        droppedFrames += Math.max(1, Math.round(delta / 16.67) - 1)
      }

      const bucketElapsed = now - bucketStart
      if (bucketElapsed >= 500) {
        const bucketFps = (bucketFrames * 1000) / bucketElapsed
        if (bucketFps < minFps) {
          minFps = bucketFps
        }
        bucketStart = now
        bucketFrames = 0
      }

      const elapsed = now - startTime
      onProgress?.(Math.max(0, Math.ceil(durationMs - elapsed)))

      if (elapsed >= durationMs) {
        finish(now)
        return
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
  })

  return {
    promise,
    cancel: () => {
      cancelled = true
      if (rafId && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId)
      }
    },
  }
}

/**
 * Nearest-rank percentile calculator for non-negative numeric durations.
 */
export function computePercentile(values: readonly number[], percentile: number): number | null {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
  if (valid.length === 0) return null
  valid.sort((a, b) => a - b)
  const clampedP = Math.min(100, Math.max(0, percentile))
  const rank = Math.ceil((clampedP / 100) * valid.length)
  const idx = Math.min(valid.length - 1, Math.max(0, rank - 1))
  return round1(valid[idx]!)
}

export function summarizeDurations(values: readonly number[]): DurationSummary {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
  if (valid.length === 0) {
    return { count: 0, p50Ms: null, p95Ms: null, maxMs: null }
  }
  let max = valid[0]!
  for (let i = 1; i < valid.length; i++) {
    if (valid[i]! > max) max = valid[i]!
  }
  return {
    count: valid.length,
    p50Ms: computePercentile(valid, 50),
    p95Ms: computePercentile(valid, 95),
    maxMs: round1(max),
  }
}

async function defaultGetStorageEstimate(): Promise<{ usage?: number; quota?: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null
  }
  try {
    return await navigator.storage.estimate()
  } catch {
    return null
  }
}

async function defaultGetTableCounts(): Promise<StorageTableCounts> {
  if (typeof indexedDB === 'undefined') {
    return {
      subject_cutouts: null,
      mural_baked_blocks: null,
      mural_wall_prefs: null,
      outbox: null,
    }
  }
  try {
    const [subject_cutouts, mural_baked_blocks, mural_wall_prefs, outbox] = await Promise.all([
      db.subject_cutouts.count().catch(() => null),
      db.mural_baked_blocks.count().catch(() => null),
      db.mural_wall_prefs.count().catch(() => null),
      db.outbox.count().catch(() => null),
    ])
    return { subject_cutouts, mural_baked_blocks, mural_wall_prefs, outbox }
  } catch {
    return {
      subject_cutouts: null,
      mural_baked_blocks: null,
      mural_wall_prefs: null,
      outbox: null,
    }
  }
}

function readViewportString(): string {
  if (typeof window === 'undefined') return '0x0'
  const w = Math.max(0, Math.round(window.innerWidth || 0))
  const h = Math.max(0, Math.round(window.innerHeight || 0))
  return `${w}x${h}`
}

function readPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * Rebuilds a diagnostics report through a strict Zero-PII whitelist, stripping any unknown fields
 * and rejecting any string resembling an email, URL with query/token, or UUID.
 */
export function sanitizePerfReport(raw: unknown): PerfDiagnosticsReport {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const envObj = (obj.env && typeof obj.env === 'object' ? obj.env : {}) as Record<string, unknown>
  const storageObj = (obj.storage && typeof obj.storage === 'object' ? obj.storage : {}) as Record<string, unknown>
  const tablesObj = (storageObj.tables && typeof storageObj.tables === 'object' ? storageObj.tables : {}) as Record<string, unknown>
  const vitalsObj = (obj.vitals && typeof obj.vitals === 'object' ? obj.vitals : {}) as Record<string, unknown>
  const cutoutObj = (obj.cutout && typeof obj.cutout === 'object' ? obj.cutout : {}) as Record<string, unknown>
  const bakeObj = (obj.bake && typeof obj.bake === 'object' ? obj.bake : {}) as Record<string, unknown>
  const exportObj = (obj.exportPng && typeof obj.exportPng === 'object' ? obj.exportPng : {}) as Record<string, unknown>
  const fpsObj = (obj.fps && typeof obj.fps === 'object' ? obj.fps : {}) as Record<string, unknown>
  const realtimeObj = (obj.realtime && typeof obj.realtime === 'object' ? obj.realtime : {}) as Record<string, unknown>
  const webglObj = (obj.webgl && typeof obj.webgl === 'object' ? obj.webgl : {}) as Record<string, unknown>

  const capturedAtRaw = typeof obj.capturedAt === 'string' ? obj.capturedAt : ''
  const capturedAt =
    ISO_TS_RE.test(capturedAtRaw) && !containsPotentialPii(capturedAtRaw)
      ? capturedAtRaw
      : new Date().toISOString()

  const viewportRaw = typeof envObj.viewport === 'string' ? envObj.viewport : ''
  const viewport =
    VIEWPORT_RE.test(viewportRaw) && !containsPotentialPii(viewportRaw) ? viewportRaw : '0x0'

  const cutoutSamples: CutoutMetricSample[] = Array.isArray(cutoutObj.samples)
    ? cutoutObj.samples.slice(-MAX_METRIC_SAMPLES).map((item) => {
        const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
        return {
          durationMs: safeNonNegNumber(rec.durationMs, 1),
          mode: normalizeEnum(rec.mode, ALLOWED_CUTOUT_MODES, 'organic_fallback'),
          fromCache: Boolean(rec.fromCache),
          deferred: Boolean(rec.deferred),
        }
      })
    : []

  const bakeSamples: BakeMetricSample[] = Array.isArray(bakeObj.samples)
    ? bakeObj.samples.slice(-MAX_METRIC_SAMPLES).map((item) => {
        const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
        return {
          durationMs: safeNonNegNumber(rec.durationMs, 1),
          fromCache: Boolean(rec.fromCache),
          blobKb: safeNonNegNumber(rec.blobKb, 1),
          mimeType: normalizeMimeType(typeof rec.mimeType === 'string' ? rec.mimeType : undefined),
          photoCount: safeInt(rec.photoCount),
        }
      })
    : []

  const exportSamples: ExportPngMetricSample[] = Array.isArray(exportObj.samples)
    ? exportObj.samples.slice(-MAX_METRIC_SAMPLES).map((item) => {
        const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
        return {
          durationMs: safeNonNegNumber(rec.durationMs, 1),
          blobKb: safeNonNegNumber(rec.blobKb, 1),
          photoCount: safeInt(rec.photoCount),
        }
      })
    : []

  const fpsSessions: FpsSampleSession[] = Array.isArray(fpsObj.sessions)
    ? fpsObj.sessions.slice(-MAX_FPS_SESSIONS).map((item) => {
        const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
        return {
          durationMs: safeNonNegNumber(rec.durationMs, 0),
          minFps: safeNonNegNumber(rec.minFps, 1),
          avgFps: safeNonNegNumber(rec.avgFps, 1),
          droppedFrames: safeInt(rec.droppedFrames),
          sampleCount: safeInt(rec.sampleCount),
        }
      })
    : []

  const reconnectSamples: RealtimeReconnectSample[] = Array.isArray(realtimeObj.reconnects)
    ? realtimeObj.reconnects.slice(-MAX_METRIC_SAMPLES).map((item) => {
        const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
        return {
          durationMs: safeNonNegNumber(rec.durationMs, 1),
          trigger: normalizeEnum(rec.trigger, ALLOWED_RECONNECT_TRIGGERS, 'visibility'),
        }
      })
    : []

  const liveCutoutDurations = cutoutSamples
    .filter((sample) => !sample.fromCache && !sample.deferred)
    .map((sample) => sample.durationMs)
  const liveBakeDurations = bakeSamples
    .filter((sample) => !sample.fromCache)
    .map((sample) => sample.durationMs)

  return {
    schemaVersion: 1,
    capturedAt,
    env: {
      isIos: Boolean(envObj.isIos),
      isStandalone: Boolean(envObj.isStandalone),
      dpr: safeNonNegNumber(envObj.dpr, 2),
      viewport,
      prefersReducedMotion: Boolean(envObj.prefersReducedMotion),
    },
    storage: {
      persisted: typeof storageObj.persisted === 'boolean' ? storageObj.persisted : null,
      usageMb: safeNullableNonNegNumber(storageObj.usageMb, 2),
      quotaMb: safeNullableNonNegNumber(storageObj.quotaMb, 2),
      tables: {
        subject_cutouts: safeNullableInt(tablesObj.subject_cutouts),
        mural_baked_blocks: safeNullableInt(tablesObj.mural_baked_blocks),
        mural_wall_prefs: safeNullableInt(tablesObj.mural_wall_prefs),
        outbox: safeNullableInt(tablesObj.outbox),
      },
    },
    vitals: {
      lcpMs: safeNullableNonNegNumber(vitalsObj.lcpMs, 1),
      cls: safeNullableNonNegNumber(vitalsObj.cls, 3),
      inpMs: safeNullableNonNegNumber(vitalsObj.inpMs, 1),
      longTasksCount: safeInt(vitalsObj.longTasksCount),
      maxLongTaskMs: safeNullableNonNegNumber(vitalsObj.maxLongTaskMs, 1),
    },
    cutout: {
      summary: summarizeDurations(liveCutoutDurations),
      cacheHits: cutoutSamples.filter((sample) => sample.fromCache).length,
      deferredCount: cutoutSamples.filter((sample) => sample.deferred).length,
      samples: cutoutSamples,
    },
    bake: {
      summary: summarizeDurations(liveBakeDurations),
      cacheHits: bakeSamples.filter((sample) => sample.fromCache).length,
      samples: bakeSamples,
    },
    exportPng: {
      summary: summarizeDurations(exportSamples.map((sample) => sample.durationMs)),
      samples: exportSamples,
    },
    fps: {
      latest: fpsSessions[fpsSessions.length - 1] ?? null,
      sessions: fpsSessions,
    },
    realtime: {
      reconnectSummary: summarizeDurations(reconnectSamples.map((sample) => sample.durationMs)),
      pongTimeouts: safeInt(realtimeObj.pongTimeouts),
      reconnects: reconnectSamples,
    },
    webgl: {
      contextLostCount: safeInt(webglObj.contextLostCount),
    },
  }
}

/**
 * Synchronous lightweight snapshot for the HUD pill (no async storage/IndexedDB reads).
 */
export function getPerfDiagnosticsLiveSnapshot(): {
  lcpMs: number | null
  inpMs: number | null
  longTasksCount: number
  cutoutCount: number
  cutoutP50Ms: number | null
  bakeCount: number
  exportCount: number
  latestFps: FpsSampleSession | null
  reconnectCount: number
  pongTimeouts: number
  webglContextLostCount: number
  storagePersisted: boolean | null
} {
  const s = state
  if (!s) {
    return {
      lcpMs: null,
      inpMs: null,
      longTasksCount: 0,
      cutoutCount: 0,
      cutoutP50Ms: null,
      bakeCount: 0,
      exportCount: 0,
      latestFps: null,
      reconnectCount: 0,
      pongTimeouts: 0,
      webglContextLostCount: 0,
      storagePersisted: null,
    }
  }
  const liveCutoutDurations = s.cutouts
    .filter((c) => !c.fromCache && !c.deferred)
    .map((c) => c.durationMs)
  return {
    lcpMs: s.lcpMs,
    inpMs: s.inpMs,
    longTasksCount: s.longTasksCount,
    cutoutCount: s.cutouts.length,
    cutoutP50Ms: computePercentile(liveCutoutDurations, 50),
    bakeCount: s.bakes.length,
    exportCount: s.exports.length,
    latestFps: s.fpsSessions[s.fpsSessions.length - 1] ?? null,
    reconnectCount: s.reconnects.length,
    pongTimeouts: s.pongTimeouts,
    webglContextLostCount: s.webglContextLostCount,
    storagePersisted: s.storagePersisted,
  }
}

/**
 * Builds the complete Zero-PII JSON-serializable report including async storage & Dexie counts.
 */
export async function buildPerfDiagnosticsReport(
  options?: BuildReportOptions
): Promise<PerfDiagnosticsReport> {
  const s = state ?? createEmptyState()
  const [estimate, tables] = await Promise.all([
    (options?.getStorageEstimate ?? defaultGetStorageEstimate)(),
    (options?.getTableCounts ?? defaultGetTableCounts)(),
  ])

  const usageMb =
    typeof estimate?.usage === 'number' && Number.isFinite(estimate.usage)
      ? Math.round((estimate.usage / (1024 * 1024)) * 100) / 100
      : null
  const quotaMb =
    typeof estimate?.quota === 'number' && Number.isFinite(estimate.quota)
      ? Math.round((estimate.quota / (1024 * 1024)) * 100) / 100
      : null

  return sanitizePerfReport({
    schemaVersion: 1,
    capturedAt: new Date().toISOString(),
    env: {
      isIos: detectIosDevice(),
      isStandalone: detectStandaloneMode(),
      dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      viewport: readViewportString(),
      prefersReducedMotion: readPrefersReducedMotion(),
    },
    storage: {
      persisted: s.storagePersisted,
      usageMb,
      quotaMb,
      tables,
    },
    vitals: {
      lcpMs: s.lcpMs,
      cls: s.cls,
      inpMs: s.inpMs,
      longTasksCount: s.longTasksCount,
      maxLongTaskMs: s.maxLongTaskMs,
    },
    cutout: {
      samples: s.cutouts,
    },
    bake: {
      samples: s.bakes,
    },
    exportPng: {
      samples: s.exports,
    },
    fps: {
      sessions: s.fpsSessions,
    },
    realtime: {
      pongTimeouts: s.pongTimeouts,
      reconnects: s.reconnects,
    },
    webgl: {
      contextLostCount: s.webglContextLostCount,
    },
  })
}

export async function exportPerfDiagnosticsJson(options?: BuildReportOptions): Promise<string> {
  const report = await buildPerfDiagnosticsReport(options)
  return JSON.stringify(report, null, 2)
}
