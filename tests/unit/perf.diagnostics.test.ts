import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CoupleRealtimeClient, type WebSocketLike } from '../../src/features/realtime/realtime.client'
import {
  buildPerfDiagnosticsReport,
  clearPerfDiagnosticsData,
  computePercentile,
  containsPotentialPii,
  disablePerfDiagnostics,
  exportPerfDiagnosticsJson,
  getPerfDiagnosticsLiveSnapshot,
  initPerfDiagnostics,
  isPerfDiagnosticsEnabled,
  MAX_METRIC_SAMPLES,
  PERF_SESSION_KEY,
  recordBakeMetric,
  recordCutoutMetric,
  recordExportPngMetric,
  recordFpsSession,
  recordRealtimePongTimeout,
  recordRealtimeReconnect,
  recordStoragePersisted,
  recordWebglContextLost,
  resetPerfDiagnosticsForTests,
  resolvePerfDiagnosticsEnabled,
  sanitizePerfReport,
  summarizeDurations,
} from '../../src/lib/perfDiagnostics'

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
  }
}

describe('perfDiagnostics (Zero-PII opt-in telemetry)', () => {
  beforeEach(() => {
    resetPerfDiagnosticsForTests()
  })

  afterEach(() => {
    resetPerfDiagnosticsForTests()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('stays disabled by default and activates only with ?perf=1 or sessionStorage.lazus_perf=1', () => {
    const storage = createMemoryStorage()

    expect(resolvePerfDiagnosticsEnabled({ search: '', storage })).toBe(false)
    expect(resolvePerfDiagnosticsEnabled({ search: '?tab=today', storage })).toBe(false)
    expect(storage.getItem(PERF_SESSION_KEY)).toBeNull()

    expect(resolvePerfDiagnosticsEnabled({ search: '?perf=1', storage })).toBe(true)
    expect(storage.getItem(PERF_SESSION_KEY)).toBe('1')

    // Persists across SPA navigations without query string
    expect(resolvePerfDiagnosticsEnabled({ search: '', storage })).toBe(true)

    // Deactivates cleanly with ?perf=0
    expect(resolvePerfDiagnosticsEnabled({ search: '?perf=0', storage })).toBe(false)
    expect(storage.getItem(PERF_SESSION_KEY)).toBeNull()
  })

  it('is a complete no-op with zero PerformanceObserver registrations when disabled', async () => {
    const storage = createMemoryStorage()
    const observerCtorSpy = vi.fn()
    vi.stubGlobal('PerformanceObserver', observerCtorSpy)

    const active = initPerfDiagnostics({ search: '', storage })
    expect(active).toBe(false)
    expect(isPerfDiagnosticsEnabled()).toBe(false)
    expect(observerCtorSpy).not.toHaveBeenCalled()

    recordStoragePersisted(true)
    recordCutoutMetric({ durationMs: 1200, mode: 'silhouette', fromCache: false })
    recordBakeMetric({
      durationMs: 450,
      fromCache: false,
      blobBytes: 120_000,
      mimeType: 'image/webp',
      photoCount: 8,
    })
    recordExportPngMetric({ durationMs: 1800, blobBytes: 900_000, photoCount: 9 })
    recordRealtimeReconnect({ durationMs: 320, trigger: 'visibility' })
    recordRealtimePongTimeout()
    recordWebglContextLost()

    const report = await buildPerfDiagnosticsReport({
      getStorageEstimate: async () => null,
      getTableCounts: async () => ({
        subject_cutouts: null,
        mural_baked_blocks: null,
        mural_wall_prefs: null,
        outbox: null,
      }),
    })

    expect(report.storage.persisted).toBeNull()
    expect(report.cutout.samples).toHaveLength(0)
    expect(report.bake.samples).toHaveLength(0)
    expect(report.exportPng.samples).toHaveLength(0)
    expect(report.realtime.reconnects).toHaveLength(0)
    expect(report.realtime.pongTimeouts).toBe(0)
    expect(report.webgl.contextLostCount).toBe(0)
  })

  it('degrades gracefully when iOS WebKit rejects unsupported PerformanceObserver entry types', async () => {
    const storage = createMemoryStorage()
    const observedTypes: string[] = []
    let lcpCallback: ((list: { getEntries: () => Array<{ startTime: number }> }) => void) | null =
      null

    class MockPerformanceObserver {
      private cb: (list: { getEntries: () => Array<{ startTime: number }> }) => void
      constructor(cb: (list: { getEntries: () => Array<{ startTime: number }> }) => void) {
        this.cb = cb
      }
      observe(init: { type?: string }) {
        const t = init.type ?? ''
        observedTypes.push(t)
        if (t === 'layout-shift' || t === 'event' || t === 'longtask') {
          throw new TypeError(`Unsupported entryType: ${t}`)
        }
        if (t === 'largest-contentful-paint') {
          lcpCallback = this.cb
        }
      }
      disconnect() {
        // noop
      }
    }

    vi.stubGlobal('PerformanceObserver', MockPerformanceObserver)

    expect(initPerfDiagnostics({ search: '?perf=1', storage })).toBe(true)
    expect(observedTypes).toEqual([
      'largest-contentful-paint',
      'layout-shift',
      'event',
      'longtask',
    ])

    lcpCallback?.({ getEntries: () => [{ startTime: 1420.44 }] })

    const report = await buildPerfDiagnosticsReport({
      getStorageEstimate: async () => ({ usage: 5 * 1024 * 1024, quota: 100 * 1024 * 1024 }),
      getTableCounts: async () => ({
        subject_cutouts: 12,
        mural_baked_blocks: 3,
        mural_wall_prefs: 2,
        outbox: 0,
      }),
    })

    expect(report.vitals.lcpMs).toBe(1420.4)
    expect(report.vitals.cls).toBeNull()
    expect(report.vitals.inpMs).toBeNull()
    expect(report.vitals.longTasksCount).toBe(0)
    expect(report.vitals.maxLongTaskMs).toBeNull()
    expect(report.storage.usageMb).toBe(5)
    expect(report.storage.quotaMb).toBe(100)
    expect(report.storage.tables).toEqual({
      subject_cutouts: 12,
      mural_baked_blocks: 3,
      mural_wall_prefs: 2,
      outbox: 0,
    })

    disablePerfDiagnostics(storage)
    expect(isPerfDiagnosticsEnabled()).toBe(false)
    expect(storage.getItem(PERF_SESSION_KEY)).toBeNull()
  })

  it('computes p50/p95 percentiles and bounds sample buffers to MAX_METRIC_SAMPLES', async () => {
    const storage = createMemoryStorage()
    initPerfDiagnostics({ search: '?perf=1', storage })

    expect(computePercentile([], 50)).toBeNull()
    expect(computePercentile([100, 200, 300, 400, 500], 50)).toBe(300)
    expect(computePercentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 95)).toBe(100)
    expect(summarizeDurations([10, 20, 30, 40, 50])).toEqual({
      count: 5,
      p50Ms: 30,
      p95Ms: 50,
      maxMs: 50,
    })

    // Push 70 samples -> only the latest 50 should remain
    for (let i = 1; i <= 70; i++) {
      recordCutoutMetric({
        durationMs: i * 10,
        mode: i % 2 === 0 ? 'silhouette' : 'organic_fallback',
        fromCache: false,
        deferred: false,
      })
    }

    const report = await buildPerfDiagnosticsReport({
      getStorageEstimate: async () => null,
      getTableCounts: async () => ({
        subject_cutouts: 0,
        mural_baked_blocks: 0,
        mural_wall_prefs: 0,
        outbox: 0,
      }),
    })

    expect(report.cutout.samples).toHaveLength(MAX_METRIC_SAMPLES)
    expect(report.cutout.samples[0]?.durationMs).toBe(210)
    expect(report.cutout.samples[MAX_METRIC_SAMPLES - 1]?.durationMs).toBe(700)
    expect(report.cutout.summary.count).toBe(MAX_METRIC_SAMPLES)
    expect(report.cutout.summary.maxMs).toBe(700)
    expect(report.cutout.summary.p50Ms).toBe(450)
    expect(report.cutout.summary.p95Ms).toBe(680)

    clearPerfDiagnosticsData()
    expect(getPerfDiagnosticsLiveSnapshot().cutoutCount).toBe(0)
  })

  it('enforces strict Zero-PII sanitization and exports valid schemaVersion 1 JSON', async () => {
    expect(containsPotentialPii('alice@example.com')).toBe(true)
    expect(containsPotentialPii('https://r2.lazus.app/photo.jpg?X-Amz-Signature=secret')).toBe(true)
    expect(containsPotentialPii('550e8400-e29b-41d4-a716-446655440000')).toBe(true)
    expect(containsPotentialPii('image/webp')).toBe(false)
    expect(containsPotentialPii('390x844')).toBe(false)

    // Attempt to poison report with emails, signed URLs, UUIDs, and unknown keys
    const poisoned = {
      schemaVersion: 999,
      capturedAt: '550e8400-e29b-41d4-a716-446655440000',
      email: 'secret@example.com',
      coupleId: '550e8400-e29b-41d4-a716-446655440000',
      env: {
        isIos: true,
        isStandalone: true,
        dpr: 3,
        viewport: 'alice@example.com',
        prefersReducedMotion: false,
        userAgent: 'Mozilla/5.0 secret',
      },
      bake: {
        samples: [
          {
            durationMs: 650,
            fromCache: false,
            blobKb: 180.5,
            mimeType: 'https://r2.lazus.app/file?token=abc',
            photoCount: 8,
            blockId: '2026-12:block-550e8400-e29b-41d4-a716-446655440000',
          },
        ],
      },
      cutout: {
        samples: [
          {
            durationMs: 1950,
            mode: 'silhouette',
            fromCache: false,
            deferred: false,
            mediaKey: 'couples/550e8400-e29b-41d4-a716-446655440000/photo.jpg',
          },
        ],
      },
    }

    const sanitized = sanitizePerfReport(poisoned)
    const serialized = JSON.stringify(sanitized)

    expect(sanitized.schemaVersion).toBe(1)
    expect(sanitized.env.viewport).toBe('0x0')
    expect(sanitized.bake.samples[0]?.mimeType).toBe('unknown')
    expect(serialized).not.toContain('alice@example.com')
    expect(serialized).not.toContain('secret@example.com')
    expect(serialized).not.toContain('550e8400-e29b-41d4-a716-446655440000')
    expect(serialized).not.toContain('https://')
    expect(serialized).not.toContain('mediaKey')
    expect(serialized).not.toContain('blockId')
    expect(serialized).not.toContain('userAgent')

    // End-to-end JSON export with live metrics
    const storage = createMemoryStorage()
    initPerfDiagnostics({ search: '?perf=1', storage })
    recordStoragePersisted(true)
    recordBakeMetric({
      durationMs: 520,
      fromCache: false,
      blobBytes: 204_800,
      mimeType: 'image/webp',
      photoCount: 9,
    })
    recordExportPngMetric({ durationMs: 1650, blobBytes: 1_048_576, photoCount: 9 })
    recordFpsSession({
      durationMs: 5000,
      minFps: 52.1,
      avgFps: 58.9,
      droppedFrames: 2,
      sampleCount: 294,
    })
    recordWebglContextLost()

    const json = await exportPerfDiagnosticsJson({
      getStorageEstimate: async () => ({ usage: 10_485_760, quota: 104_857_600 }),
      getTableCounts: async () => ({
        subject_cutouts: 10,
        mural_baked_blocks: 2,
        mural_wall_prefs: 1,
        outbox: 0,
      }),
    })

    const parsed = JSON.parse(json) as ReturnType<typeof sanitizePerfReport>
    expect(parsed.schemaVersion).toBe(1)
    expect(parsed.bake.samples[0]).toEqual({
      durationMs: 520,
      fromCache: false,
      blobKb: 200,
      mimeType: 'image/webp',
      photoCount: 9,
    })
    expect(parsed.exportPng.samples[0]).toEqual({
      durationMs: 1650,
      blobKb: 1024,
      photoCount: 9,
    })
    expect(parsed.fps.latest?.avgFps).toBe(58.9)
    expect(parsed.webgl.contextLostCount).toBe(1)
    expect(containsPotentialPii(json)).toBe(false)
  })

  it('captures CoupleRealtimeClient visibility reconnects and pong timeouts when enabled', async () => {
    vi.useFakeTimers()
    try {
      const storage = createMemoryStorage()
      initPerfDiagnostics({ search: '?perf=1', storage })

      const sockets: Array<WebSocketLike & { readyState: number }> = []
      let visibilityListener: (() => void) | null = null
      let visibilityState: DocumentVisibilityState = 'visible'

      const client = new CoupleRealtimeClient({
        url: 'wss://example.test/api/realtime/ws',
        onEvent: () => undefined,
        heartbeatIntervalMs: 10_000,
        pongTimeoutMs: 2_000,
        createWebSocket: () => {
          const sock: WebSocketLike & { readyState: number } = {
            readyState: 0,
            onopen: null,
            onmessage: null,
            onclose: null,
            onerror: null,
            send: vi.fn(),
            close: vi.fn(),
          }
          sockets.push(sock)
          return sock
        },
        isOnline: () => true,
        getVisibilityState: () => visibilityState,
        addWindowListener: () => undefined,
        removeWindowListener: () => undefined,
        addDocumentListener: (_type, listener) => {
          visibilityListener = listener
        },
        removeDocumentListener: () => undefined,
      })

      client.start()
      const firstSocket = sockets[0]!
      firstSocket.readyState = 1
      firstSocket.onopen?.({})

      // Simulate returning from background while socket is still OPEN -> sends ping -> pong timeout -> zombie reconnect
      visibilityState = 'visible'
      visibilityListener?.()
      vi.advanceTimersByTime(2_100)

      expect(sockets).toHaveLength(2)
      const secondSocket = sockets[1]!
      vi.advanceTimersByTime(150)
      secondSocket.readyState = 1
      secondSocket.onopen?.({})

      const report = await buildPerfDiagnosticsReport({
        getStorageEstimate: async () => null,
        getTableCounts: async () => ({
          subject_cutouts: 0,
          mural_baked_blocks: 0,
          mural_wall_prefs: 0,
          outbox: 0,
        }),
      })

      expect(report.realtime.pongTimeouts).toBe(1)
      expect(report.realtime.reconnects).toHaveLength(1)
      expect(report.realtime.reconnects[0]?.trigger).toBe('pong_timeout')
      expect(report.realtime.reconnects[0]?.durationMs).toBeGreaterThanOrEqual(0)

      client.stop()
    } finally {
      vi.useRealTimers()
    }
  })
})
