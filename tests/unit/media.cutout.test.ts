import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLocalSessionData, db } from '../../src/db'
import {
  createCutoutSessionBudget,
  getCachedSubjectCutout,
  getOrCreateSubjectCutout,
  prewarmSubjectCutout,
  prioritizeMuralCutoutKeys,
  resetSlowCutoutDeviceDetection,
  runWithBoundedConcurrency,
  SequentialCutoutQueue,
  SLOW_DEVICE_INFERENCE_MS,
  SLOW_DEVICE_MAX_AUTO_SILHOUETTES,
  WebSubjectCutoutProvider,
  type CutoutWorkerLike,
  type CutoutWorkerRequest,
  type CutoutWorkerResponse,
  type SubjectCutoutProvider,
} from '../../src/features/media'

describe('SubjectCutoutProvider + Caché Dexie v3 + Fallback orgánico', () => {
  beforeEach(async () => {
    await db.subject_cutouts.clear()
    resetSlowCutoutDeviceDetection()
    vi.restoreAllMocks()
  })

  it('1. WebSubjectCutoutProvider extrae la silueta cuando el modelo y la máscara alfa son válidos', async () => {
    const inputBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })
    const compactBlob = new Blob([new Uint8Array([4, 5])], { type: 'image/jpeg' })
    const rawPng = new Blob([new Uint8Array([6, 7, 8])], { type: 'image/png' })
    const trimmedPng = new Blob([new Uint8Array([9, 10, 11])], { type: 'image/png' })

    const removeBackgroundFn = vi.fn().mockResolvedValue(rawPng)
    const downscaleFn = vi.fn().mockResolvedValue({ blob: compactBlob, width: 600, height: 450 })
    const validateFn = vi
      .fn()
      .mockResolvedValue({ valid: true, coverage: 0.38, blob: trimmedPng, width: 420, height: 440 })

    const provider = new WebSubjectCutoutProvider({
      canRunCheck: () => true,
      publicPath: 'https://app.lazus.app/api/assets/segmentation/',
      removeBackgroundFn,
      downscaleFn,
      validateFn,
    })

    const result = await provider.extractSubjectCutout(inputBlob)

    expect(result).toBe(trimmedPng)
    expect(downscaleFn).toHaveBeenCalledWith(inputBlob, 600)
    expect(removeBackgroundFn).toHaveBeenCalledWith(
      compactBlob,
      expect.objectContaining({
        model: 'isnet_quint8',
        device: 'cpu',
        proxyToWorker: true,
        publicPath: 'https://app.lazus.app/api/assets/segmentation/',
        fetchArgs: { credentials: 'same-origin' },
      })
    )
    expect(validateFn).toHaveBeenCalledWith(rawPng, { maxDimension: 600 })
  })

  it('2. WebSubjectCutoutProvider devuelve null en paisajes (máscara inválida) o fallos WASM', async () => {
    const inputBlob = new Blob([new Uint8Array([1, 2])], { type: 'image/jpeg' })

    const landscapeProvider = new WebSubjectCutoutProvider({
      canRunCheck: () => true,
      downscaleFn: vi.fn().mockResolvedValue({ blob: inputBlob, width: 600, height: 400 }),
      removeBackgroundFn: vi.fn().mockResolvedValue(new Blob(['png'], { type: 'image/png' })),
      validateFn: vi
        .fn()
        .mockResolvedValue({ valid: false, coverage: 0.96, blob: null, width: 0, height: 0 }),
    })

    expect(await landscapeProvider.extractSubjectCutout(inputBlob)).toBeNull()

    const failingProvider = new WebSubjectCutoutProvider({
      canRunCheck: () => true,
      downscaleFn: vi.fn().mockResolvedValue({ blob: inputBlob, width: 600, height: 400 }),
      removeBackgroundFn: vi.fn().mockRejectedValue(new Error('WASM OOM')),
    })

    expect(await failingProvider.extractSubjectCutout(inputBlob)).toBeNull()

    const lowRamProvider = new WebSubjectCutoutProvider({
      canRunCheck: () => false,
      removeBackgroundFn: vi.fn(),
    })

    expect(await lowRamProvider.extractSubjectCutout(inputBlob)).toBeNull()
  })

  it('3. Guarda el recorte en Dexie y lo sirve instantáneamente desde caché en llamadas posteriores', async () => {
    const sourceBlob = new Blob(['raw-photo'], { type: 'image/webp' })
    const cutoutBlob = new Blob(['transparent-cutout'], { type: 'image/png' })

    const loadSourceBlob = vi.fn().mockResolvedValue(sourceBlob)
    const provider: SubjectCutoutProvider = {
      id: 'mock-provider',
      extractSubjectCutout: vi.fn().mockResolvedValue(cutoutBlob),
    }

    const first = await getOrCreateSubjectCutout({
      mediaKey: 'couples/c1/photo/cutout-1.webp',
      loadSourceBlob,
      provider,
      readDimensions: async () => ({ width: 320, height: 480 }),
    })

    expect(first.fromCache).toBe(false)
    expect(first.mode).toBe('silhouette')
    expect(first.width).toBe(320)
    expect(first.height).toBe(480)
    expect(loadSourceBlob).toHaveBeenCalledTimes(1)
    expect(provider.extractSubjectCutout).toHaveBeenCalledTimes(1)

    const second = await getOrCreateSubjectCutout({
      mediaKey: 'couples/c1/photo/cutout-1.webp',
      loadSourceBlob,
      provider,
    })

    expect(second.fromCache).toBe(true)
    expect(second.mode).toBe('silhouette')
    expect(loadSourceBlob).toHaveBeenCalledTimes(1)
    expect(provider.extractSubjectCutout).toHaveBeenCalledTimes(1)
  })

  it('4. Aplica fallback orgánico die-cut cuando el proveedor retorna null o lanza error', async () => {
    const sourceBlob = new Blob(['landscape-photo'], { type: 'image/webp' })
    const organicBlob = new Blob(['organic-png'], { type: 'image/png' })

    const provider: SubjectCutoutProvider = {
      id: 'null-provider',
      extractSubjectCutout: vi.fn().mockResolvedValue(null),
    }
    const createFallback = vi
      .fn()
      .mockResolvedValue({ blob: organicBlob, width: 500, height: 500 })

    const result = await getOrCreateSubjectCutout({
      mediaKey: 'couples/c1/photo/landscape-1.webp',
      loadSourceBlob: async () => sourceBlob,
      provider,
      createFallback,
    })

    expect(result.mode).toBe('organic_fallback')
    expect(result.fromCache).toBe(false)
    expect(createFallback).toHaveBeenCalledWith(
      sourceBlob,
      'couples/c1/photo/landscape-1.webp',
      600
    )

    const cached = await getCachedSubjectCutout('couples/c1/photo/landscape-1.webp')
    expect(cached?.mode).toBe('organic_fallback')

    await clearLocalSessionData()
    expect(await db.subject_cutouts.count()).toBe(0)
  })

  it('5. Procesa estrictamente 1 foto a la vez en SequentialCutoutQueue', async () => {
    const queue = new SequentialCutoutQueue()
    let activeCount = 0
    let maxConcurrent = 0
    const order: string[] = []

    const makeTask = (label: string, delayMs: number) =>
      queue.enqueue(async () => {
        activeCount += 1
        maxConcurrent = Math.max(maxConcurrent, activeCount)
        order.push(`start:${label}`)
        await new Promise((r) => setTimeout(r, delayMs))
        order.push(`end:${label}`)
        activeCount -= 1
        return label
      })

    const results = await Promise.all([
      makeTask('a', 15),
      makeTask('b', 10),
      makeTask('c', 5),
    ])

    expect(results).toEqual(['a', 'b', 'c'])
    expect(maxConcurrent).toBe(1)
    expect(order).toEqual(['start:a', 'end:a', 'start:b', 'end:b', 'start:c', 'end:c'])
  })

  it('6. Carga progresiva: dispara onSourceReady antes de ONNX y descarga en paralelo acotado (<=3) mientras ONNX sigue secuencial (=1)', async () => {
    const queue = new SequentialCutoutQueue()
    const events: string[] = []
    let activeDownloads = 0
    let maxDownloads = 0
    let activeOnnx = 0
    let maxOnnx = 0

    const provider: SubjectCutoutProvider = {
      id: 'progressive-mock',
      async extractSubjectCutout() {
        activeOnnx += 1
        maxOnnx = Math.max(maxOnnx, activeOnnx)
        await new Promise((r) => setTimeout(r, 12))
        activeOnnx -= 1
        return new Blob(['cutout-png'], { type: 'image/png' })
      },
    }

    const keys = ['k1', 'k2', 'k3', 'k4'].map((k) => `couples/c1/photo/${k}.webp`)

    await runWithBoundedConcurrency(keys, 3, async (mediaKey) => {
      await getOrCreateSubjectCutout({
        mediaKey,
        queue,
        provider,
        readDimensions: async () => ({ width: 300, height: 400 }),
        loadSourceBlob: async () => {
          activeDownloads += 1
          maxDownloads = Math.max(maxDownloads, activeDownloads)
          await new Promise((r) => setTimeout(r, 10))
          activeDownloads -= 1
          return new Blob(['raw-img'], { type: 'image/webp' })
        },
        onSourceReady: () => {
          events.push(`preview:${mediaKey}`)
        },
      })
      events.push(`ready:${mediaKey}`)
    })

    // Descargas paralelas acotadas hasta 3 (no 1, ni 4), ONNX estrictamente 1 a la vez
    expect(maxDownloads).toBeGreaterThan(1)
    expect(maxDownloads).toBeLessThanOrEqual(3)
    expect(maxOnnx).toBe(1)

    // Para cada foto, su preview llegó antes de que terminara su recorte final
    for (const key of keys) {
      expect(events.indexOf(`preview:${key}`)).toBeGreaterThanOrEqual(0)
      expect(events.indexOf(`preview:${key}`)).toBeLessThan(events.indexOf(`ready:${key}`))
    }
  })

  it('7. WebSubjectCutoutProvider delega al Worker dedicado sin doble escaneo y lo auto-termina tras inactividad', async () => {
    const createdWorkers: Array<{
      worker: CutoutWorkerLike
      posted: CutoutWorkerRequest[]
      terminated: boolean
      emitResponse: (res: CutoutWorkerResponse) => void
    }> = []

    const cutoutBlob = new Blob([new Uint8Array([9, 8, 7])], { type: 'image/png' })
    const readDimensionsSpy = vi.fn()

    const provider = new WebSubjectCutoutProvider({
      canRunCheck: () => true,
      publicPath: 'https://lazus.app/api/assets/segmentation/',
      idleTerminateMs: 60,
      createWorker: () => {
        const entry = {
          posted: [] as CutoutWorkerRequest[],
          terminated: false,
          worker: null as unknown as CutoutWorkerLike,
          emitResponse: (res: CutoutWorkerResponse) => {
            entry.worker.onmessage?.({ data: res } as MessageEvent<CutoutWorkerResponse>)
          },
        }
        entry.worker = {
          onmessage: null,
          onerror: null,
          postMessage(msg) {
            entry.posted.push(msg)
            queueMicrotask(() => {
              entry.emitResponse({
                id: msg.id,
                ok: true,
                durationMs: 1420,
                result: {
                  blob: cutoutBlob,
                  width: 410,
                  height: 520,
                  coverage: 0.44,
                  touchesEdges: { top: false, right: false, bottom: true, left: false },
                  durationMs: 1420,
                },
              })
            })
          },
          terminate() {
            entry.terminated = true
          },
        }
        createdWorkers.push(entry)
        return entry.worker
      },
    })

    const first = await getOrCreateSubjectCutout({
      mediaKey: 'couples/c1/photo/worker-1.webp',
      loadSourceBlob: async () => new Blob(['raw-1'], { type: 'image/webp' }),
      provider,
      readDimensions: readDimensionsSpy,
    })

    expect(createdWorkers).toHaveLength(1)
    expect(createdWorkers[0]!.posted).toHaveLength(1)
    expect(createdWorkers[0]!.posted[0]!.publicPath).toBe(
      'https://lazus.app/api/assets/segmentation/'
    )
    expect(first.mode).toBe('silhouette')
    expect(first.width).toBe(410)
    expect(first.height).toBe(520)
    expect(first.coverage).toBe(0.44)
    expect(first.touchesEdges).toEqual({ top: false, right: false, bottom: true, left: false })
    expect(first.inferenceDurationMs).toBe(1420)
    // Cero doble escaneo: no se llama a readDimensions / inspectCutoutPngMetadata
    expect(readDimensionsSpy).not.toHaveBeenCalled()

    // Reutiliza el mismo Worker inmediatamente antes de vencer idleTerminateMs
    expect(createdWorkers[0]!.terminated).toBe(false)

    await getOrCreateSubjectCutout({
      mediaKey: 'couples/c1/photo/worker-2.webp',
      loadSourceBlob: async () => new Blob(['raw-2'], { type: 'image/webp' }),
      provider,
      readDimensions: readDimensionsSpy,
    })
    expect(createdWorkers).toHaveLength(1)
    expect(createdWorkers[0]!.posted).toHaveLength(2)

    // Tras superar idleTerminateMs sin actividad, termina el Worker automáticamente para liberar RAM en iOS
    await new Promise((r) => setTimeout(r, 95))
    expect(createdWorkers[0]!.terminated).toBe(true)

    // Una nueva foto vuelve a crear un Worker fresco
    await getOrCreateSubjectCutout({
      mediaKey: 'couples/c1/photo/worker-3.webp',
      loadSourceBlob: async () => new Blob(['raw-3'], { type: 'image/webp' }),
      provider,
      readDimensions: readDimensionsSpy,
    })
    expect(createdWorkers).toHaveLength(2)
    provider.dispose()
    expect(createdWorkers[1]!.terminated).toBe(true)
  })

  it('8. Worker dedicado se recupera limpiamente ante timeout o error fatal y degrada a null sin colgar la cola', async () => {
    let spawnCount = 0
    const terminatedFlags: boolean[] = []
    const okBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })

    const provider = new WebSubjectCutoutProvider({
      canRunCheck: () => true,
      timeoutMs: 40,
      idleTerminateMs: 200,
      createWorker: () => {
        const idx = spawnCount++
        terminatedFlags[idx] = false
        const worker: CutoutWorkerLike = {
          onmessage: null,
          onerror: null,
          postMessage(msg) {
            if (idx === 0) {
              // Primer worker nunca responde -> dispara timeout
              return
            }
            if (idx === 1) {
              // Segundo worker falla con onerror fatal
              queueMicrotask(() => {
                worker.onerror?.({} as ErrorEvent)
              })
              return
            }
            // Tercer worker responde sano
            queueMicrotask(() => {
              worker.onmessage?.({
                data: {
                  id: msg.id,
                  ok: true,
                  durationMs: 900,
                  result: {
                    blob: okBlob,
                    width: 300,
                    height: 400,
                    coverage: 0.35,
                    touchesEdges: { top: false, right: false, bottom: false, left: false },
                    durationMs: 900,
                  },
                },
              } as MessageEvent<CutoutWorkerResponse>)
            })
          },
          terminate() {
            terminatedFlags[idx] = true
          },
        }
        return worker
      },
    })

    // 1) Timeout -> termina Worker #0 y devuelve null
    const res1 = await provider.extractSubjectCutoutDetailed(new Blob(['a'], { type: 'image/jpeg' }))
    expect(res1).toBeNull()
    expect(terminatedFlags[0]).toBe(true)

    // 2) Error fatal -> termina Worker #1 y devuelve null
    const res2 = await provider.extractSubjectCutoutDetailed(new Blob(['b'], { type: 'image/jpeg' }))
    expect(res2).toBeNull()
    expect(terminatedFlags[1]).toBe(true)

    // 3) Siguiente foto crea Worker #2 sano y devuelve la silueta
    const res3 = await provider.extractSubjectCutoutDetailed(new Blob(['c'], { type: 'image/jpeg' }))
    expect(res3?.blob).toBe(okBlob)
    expect(res3?.durationMs).toBe(900)
    provider.dispose()
  })

  it('9. prewarmSubjectCutout guarda en Dexie sin red, deduplica llamadas concurrentes y respeta canPrewarm', async () => {
    const sourceBlob = new Blob(['local-compressed-photo'], { type: 'image/webp' })
    const cutoutBlob = new Blob(['prewarmed-png'], { type: 'image/png' })
    const extractDetailed = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20))
      return {
        blob: cutoutBlob,
        width: 350,
        height: 450,
        coverage: 0.42,
        touchesEdges: { top: false, right: false, bottom: true, left: false },
        durationMs: 650,
      }
    })
    const provider: SubjectCutoutProvider = {
      id: 'prewarm-mock',
      extractSubjectCutout: vi.fn(),
      extractSubjectCutoutDetailed: extractDetailed,
    }

    // Si canPrewarm retorna false -> no ejecuta inferencia
    const skipped = await prewarmSubjectCutout('couples/c1/photo/skip.webp', sourceBlob, {
      delayMs: 0,
      provider,
      canPrewarm: () => false,
    })
    expect(skipped).toBeNull()
    expect(extractDetailed).not.toHaveBeenCalled()

    // Warm-up + llamada concurrente de getOrCreateSubjectCutout -> una sola inferencia (deduplicada)
    const mediaKey = 'couples/c1/photo/warm-1.webp'
    const loadFromNetwork = vi.fn(async () => sourceBlob)

    const prewarmPromise = prewarmSubjectCutout(mediaKey, sourceBlob, {
      delayMs: 0,
      provider,
      canPrewarm: () => true,
    })
    // Permitir que prewarm registre la promesa en inFlightByMediaKey
    await new Promise((r) => setTimeout(r, 2))
    const concurrentPromise = getOrCreateSubjectCutout({
      mediaKey,
      loadSourceBlob: loadFromNetwork,
      provider,
    })

    const [warmResult, wallResult] = await Promise.all([prewarmPromise, concurrentPromise])
    expect(warmResult?.mode).toBe('silhouette')
    expect(wallResult.mode).toBe('silhouette')
    expect(extractDetailed).toHaveBeenCalledTimes(1)
    expect(loadFromNetwork).not.toHaveBeenCalled()

    // Confirmar que ya quedó persistido en Dexie para aperturas posteriores
    const cached = await getCachedSubjectCutout(mediaKey)
    expect(cached?.mode).toBe('silhouette')
    expect(cached?.width).toBe(350)
  })

  it('10. prioritizeMuralCutoutKeys coloca primero las fotos frontales y luego las de capa base', () => {
    // <= 3 fotos: mantiene orden original
    expect(prioritizeMuralCutoutKeys(['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])

    // 5 fotos (targetBackdrop = 2): primero índices 2,3,4 y luego 0,1
    expect(prioritizeMuralCutoutKeys(['b0', 'b1', 'f0', 'f1', 'f2'])).toEqual([
      'f0',
      'f1',
      'f2',
      'b0',
      'b1',
    ])

    // 7 fotos (targetBackdrop = 4): primero índices 4,5,6 y luego 0..3
    expect(prioritizeMuralCutoutKeys(['b0', 'b1', 'b2', 'b3', 'f0', 'f1', 'f2'])).toEqual([
      'f0',
      'f1',
      'f2',
      'b0',
      'b1',
      'b2',
      'b3',
    ])
  })

  it('11. Presupuesto adaptativo: dispositivo rápido procesa todo; dispositivo lento difiere tras 4 siluetas sin guardar falsos paisajes en Dexie', async () => {
    // A) Dispositivo rápido (1.5s por foto) -> nunca difiere
    const fastBudget = createCutoutSessionBudget({
      hardware: { deviceMemory: 8, hardwareConcurrency: 6 },
    })
    for (let i = 0; i < 6; i++) {
      expect(fastBudget.shouldDeferAutoCutout()).toBe(false)
      fastBudget.recordInference(1_500)
    }
    expect(fastBudget.isSlowDevice()).toBe(false)
    expect(fastBudget.shouldDeferAutoCutout()).toBe(false)

    // B) Dispositivo lento (inferencia >= SLOW_DEVICE_INFERENCE_MS) -> corta tras 4 siluetas
    const slowBudget = createCutoutSessionBudget({
      hardware: { deviceMemory: 6, hardwareConcurrency: 8 },
    })
    const cutoutBlob = new Blob(['cutout'], { type: 'image/png' })
    const extractDetailed = vi.fn(async () => ({
      blob: cutoutBlob,
      width: 300,
      height: 400,
      coverage: 0.4,
      touchesEdges: { top: false, right: false, bottom: false, left: false },
      durationMs: SLOW_DEVICE_INFERENCE_MS + 500,
    }))
    const provider: SubjectCutoutProvider = {
      id: 'slow-device-mock',
      extractSubjectCutout: vi.fn(),
      extractSubjectCutoutDetailed: extractDetailed,
    }

    for (let i = 0; i < SLOW_DEVICE_MAX_AUTO_SILHOUETTES; i++) {
      const res = await getOrCreateSubjectCutout({
        mediaKey: `couples/c1/photo/slow-${i}.webp`,
        loadSourceBlob: async () => new Blob([`img-${i}`], { type: 'image/webp' }),
        provider,
        shouldDeferInference: () => slowBudget.shouldDeferAutoCutout(),
        onInferenceCompleted: (ms) => slowBudget.recordInference(ms),
      })
      expect(res.mode).toBe('silhouette')
      expect(res.deferred).toBeUndefined()
    }
    expect(slowBudget.isSlowDevice()).toBe(true)
    expect(slowBudget.shouldDeferAutoCutout()).toBe(true)
    expect(extractDetailed).toHaveBeenCalledTimes(SLOW_DEVICE_MAX_AUTO_SILHOUETTES)

    // Foto #5 -> diferida: NO llama a ONNX y NO guarda organic_fallback falso en Dexie
    const deferredKey = 'couples/c1/photo/slow-deferred.webp'
    const deferredRes = await getOrCreateSubjectCutout({
      mediaKey: deferredKey,
      loadSourceBlob: async () => new Blob(['img-deferred'], { type: 'image/webp' }),
      provider,
      shouldDeferInference: () => slowBudget.shouldDeferAutoCutout(),
      onInferenceCompleted: (ms) => slowBudget.recordInference(ms),
    })
    expect(deferredRes.deferred).toBe(true)
    expect(deferredRes.mode).toBe('organic_fallback')
    expect(extractDetailed).toHaveBeenCalledTimes(SLOW_DEVICE_MAX_AUTO_SILHOUETTES)
    expect(await getCachedSubjectCutout(deferredKey)).toBeNull()

    // Recorte bajo demanda (sin shouldDeferInference, al tocar la foto) -> sí recorta y guarda en Dexie
    const onDemandRes = await getOrCreateSubjectCutout({
      mediaKey: deferredKey,
      loadSourceBlob: async () => new Blob(['img-deferred'], { type: 'image/webp' }),
      provider,
      forceRecompute: true,
    })
    expect(onDemandRes.mode).toBe('silhouette')
    expect(onDemandRes.deferred).toBeUndefined()
    expect(extractDetailed).toHaveBeenCalledTimes(SLOW_DEVICE_MAX_AUTO_SILHOUETTES + 1)
    expect((await getCachedSubjectCutout(deferredKey))?.mode).toBe('silhouette')
  })
})
