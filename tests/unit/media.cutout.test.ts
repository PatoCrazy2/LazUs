import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLocalSessionData, db } from '../../src/db'
import {
  createCutoutSessionBudget,
  createRawRgbaBlob,
  DEFAULT_WORKER_IDLE_TERMINATE_MS,
  downscaleImageBlob,
  EDGE_TOUCH_RATIO,
  extractUniformBackgroundCutoutPixels,
  FOREGROUND_SAFE_TOP_MARGIN_PCT,
  getCachedSubjectCutout,
  getOrCreateSubjectCutout,
  MAX_CUTOUT_INFERENCE_DIM,
  MAX_FOUR_EDGE_AVG_CONTACT_RATIO,
  MAX_MASK_COVERAGE,
  MAX_MASK_UNCERTAIN_RATIO,
  MAX_PERIMETER_COMPLEXITY,
  MAX_RENDER_DIMENSION,
  parseRawRgbaMimeDimensions,
  prepareInferenceRgbaFromBlob,
  prewarmSubjectCutout,
  prioritizeMuralCutoutKeys,
  processCutoutMaskPixels,
  recordCutoutInferenceDuration,
  resetCanvasWebPEncodingCache,
  resetSlowCutoutDeviceDetection,
  runWithBoundedConcurrency,
  SequentialCutoutQueue,
  SLOW_DEVICE_INFERENCE_MS,
  SLOW_DEVICE_MAX_AUTO_SILHOUETTES,
  validateAndTrimCutoutRawRgba,
  WebSubjectCutoutProvider,
  type CutoutWorkerLike,
  type CutoutWorkerRequest,
  type CutoutWorkerResponse,
  type SubjectCutoutProvider,
} from '../../src/features/media'

describe('SubjectCutoutProvider + Limpieza HD de máscara + Dexie v7', () => {
  beforeEach(async () => {
    await clearLocalSessionData()
    resetCanvasWebPEncodingCache()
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
    expect(validateFn).toHaveBeenCalledWith(rawPng, {
      maxDimension: MAX_RENDER_DIMENSION,
      highResSourceBlob: inputBlob,
    })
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
      MAX_RENDER_DIMENSION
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
    expect(createdWorkers[0]!.posted[0]!.maxDimension).toBe(MAX_CUTOUT_INFERENCE_DIM)
    expect(createdWorkers[0]!.posted[0]!.renderMaxDimension).toBe(MAX_RENDER_DIMENSION)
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

  it('11. Presupuesto adaptativo: dispositivo rápido procesa todo; dispositivo lento difiere tras 8 siluetas sin guardar falsos paisajes en Dexie', async () => {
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

  it('12. Componentes conexos: limpia manchas aisladas (<3%) en esquinas antes de calcular bbox y touchesEdges, preservando un segundo sujeto válido', () => {
    const width = 100
    const height = 100
    const data = new Uint8ClampedArray(width * height * 4)

    const fillRect = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      rgba: [number, number, number, number]
    ) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const p = (y * width + x) * 4
          data[p] = rgba[0]
          data[p + 1] = rgba[1]
          data[p + 2] = rgba[2]
          data[p + 3] = rgba[3]
        }
      }
    }

    // Sujeto principal (40x50 = 2000 px) en el centro-izquierda
    fillRect(15, 25, 54, 74, [60, 45, 40, 255])
    // Segundo sujeto (pareja, 24x40 = 960 px, 48% del principal -> debe conservarse)
    fillRect(62, 30, 85, 69, [75, 55, 50, 255])
    // Isla de ruido en esquina superior izquierda (4x4 = 16 px = 0.8% < 3%)
    fillRect(0, 0, 3, 3, [230, 230, 230, 255])
    // Isla de ruido en esquina inferior derecha (5x4 = 20 px = 1.0% < 3%)
    fillRect(95, 96, 99, 99, [220, 240, 220, 255])

    const result = processCutoutMaskPixels(data, width, height)

    expect(result.valid).toBe(true)
    expect(result.removedIslandsCount).toBe(2)
    // Las esquinas sucias quedaron completamente transparentes y sin RGB residual
    expect(data[3]).toBe(0)
    expect(data[0]).toBe(0)
    expect(data[(99 * width + 99) * 4 + 3]).toBe(0)
    // El bounding box corresponde solo a los sujetos reales (no 0..99)
    expect(result.minX).toBeGreaterThanOrEqual(15)
    expect(result.minY).toBeGreaterThanOrEqual(25)
    expect(result.maxX).toBeLessThanOrEqual(85)
    expect(result.maxY).toBeLessThanOrEqual(74)
    // Las manchas en esquinas no disparan falsos touchesEdges
    expect(result.touchesEdges).toEqual({
      top: false,
      right: false,
      bottom: false,
      left: false,
    })
    // El segundo sujeto de la pareja se preservó intacto en su interior
    const partnerInteriorIdx = (50 * width + 74) * 4
    expect(data[partnerInteriorIdx + 3]).toBe(255)
  })

  it('13. Refinamiento de bordes: erosiona suavemente 1px y descontamina halos claros/verdosos en píxeles semitransparentes (alpha 42..220)', () => {
    const width = 40
    const height = 40
    const data = new Uint8ClampedArray(width * height * 4)

    // Ruido fantasma exterior (< 42)
    for (let y = 8; y <= 31; y++) {
      for (let x = 8; x <= 31; x++) {
        const p = (y * width + x) * 4
        data[p] = 250
        data[p + 1] = 255
        data[p + 2] = 240
        data[p + 3] = 30
      }
    }

    // Anillo exterior contaminado con halo blanco/verdoso (alpha = 120 ∈ [42, 220])
    for (let y = 10; y <= 29; y++) {
      for (let x = 10; x <= 29; x++) {
        const p = (y * width + x) * 4
        data[p] = 215
        data[p + 1] = 245
        data[p + 2] = 210
        data[p + 3] = 120
      }
    }

    // Interior sólido oscuro (cabello/ropa oscura sobre Seda Obsidiana)
    for (let y = 12; y <= 27; y++) {
      for (let x = 12; x <= 27; x++) {
        const p = (y * width + x) * 4
        data[p] = 30
        data[p + 1] = 24
        data[p + 2] = 20
        data[p + 3] = 255
      }
    }

    const result = processCutoutMaskPixels(data, width, height)
    expect(result.valid).toBe(true)

    // 1) Ruido fantasma (< 42) purgado por completo a RGBA(0,0,0,0)
    const ghostPx = (8 * width + 8) * 4
    expect(data[ghostPx]).toBe(0)
    expect(data[ghostPx + 1]).toBe(0)
    expect(data[ghostPx + 2]).toBe(0)
    expect(data[ghostPx + 3]).toBe(0)

    // 2) Píxel de borde semitransparente adyacente al interior (y=11, x=20):
    //    descontaminado fuertemente hacia el tono oscuro interior (30, 24, 20)
    const haloPx = (11 * width + 20) * 4
    expect(data[haloPx + 3]).toBeGreaterThan(0)
    expect(data[haloPx + 3]).toBeLessThan(255)
    expect(data[haloPx]).toBeLessThan(65)
    expect(data[haloPx + 1]).toBeLessThan(65)
    expect(data[haloPx + 2]).toBeLessThan(65)

    // 3) Píxel del anillo más externo (y=10, x=20) sufrió erosión suave de 1px
    const outerErodedPx = (10 * width + 20) * 4
    expect(data[outerErodedPx + 3]).toBeLessThan(120)

    // 4) Interior sólido permanece intacto
    const corePx = (20 * width + 20) * 4
    expect(data[corePx]).toBe(30)
    expect(data[corePx + 1]).toBe(24)
    expect(data[corePx + 2]).toBe(20)
    expect(data[corePx + 3]).toBe(255)
  })

  it('14. Heurísticas recalibradas: rechaza cobertura > 82%, distingue 4 bordes con esquinas/contacto >40% frente a círculos/estrellas centradas, y detecta cortes desde 5%', () => {
    expect(MAX_MASK_COVERAGE).toBe(0.82)
    expect(EDGE_TOUCH_RATIO).toBe(0.05)
    expect(MAX_FOUR_EDGE_AVG_CONTACT_RATIO).toBe(0.4)

    const width = 100
    const height = 100

    // Caso A: cobertura ~84.6% (> 82%, antes pasaba con 92%) -> inválido (pasa a backdrop)
    const highCovData = new Uint8ClampedArray(width * height * 4)
    for (let y = 4; y < 96; y++) {
      for (let x = 4; x < 96; x++) {
        const p = (y * width + x) * 4
        highCovData[p] = 120
        highCovData[p + 1] = 120
        highCovData[p + 2] = 120
        highCovData[p + 3] = 255
      }
    }
    const highCovRes = processCutoutMaskPixels(highCovData, width, height)
    expect(highCovRes.coverage).toBeGreaterThan(0.82)
    expect(highCovRes.valid).toBe(false)

    // Caso B1: objeto centrado en cruz/estrella con esquinas despejadas y contacto promedio <= 40% -> ACEPTADO (Fase 2.5)
    const centeredStarData = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const inVerticalBar = x >= 40 && x < 60
        const inHorizontalBar = y >= 40 && y < 60
        if (inVerticalBar || inHorizontalBar) {
          const p = (y * width + x) * 4
          centeredStarData[p] = 90
          centeredStarData[p + 1] = 100
          centeredStarData[p + 2] = 110
          centeredStarData[p + 3] = 255
        }
      }
    }
    const centeredStarRes = processCutoutMaskPixels(centeredStarData, width, height)
    expect(centeredStarRes.coverage).toBeLessThan(0.5)
    expect(centeredStarRes.touchesEdges).toEqual({
      top: true,
      right: true,
      bottom: true,
      left: true,
    })
    expect(centeredStarRes.occupiedCornersCount).toBe(0)
    expect(centeredStarRes.avgEdgeContactRatio).toBeLessThanOrEqual(MAX_FOUR_EDGE_AVG_CONTACT_RATIO)
    expect(centeredStarRes.valid).toBe(true)

    // Caso B2: marco/escena que toca los 4 bordes con contacto promedio > 40% y esquinas ocupadas -> RECHAZADO
    const fullFrameData = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const onOuterFrame = x < 18 || x >= 82 || y < 18 || y >= 82
        if (onOuterFrame) {
          const p = (y * width + x) * 4
          fullFrameData[p] = 90
          fullFrameData[p + 1] = 100
          fullFrameData[p + 2] = 110
          fullFrameData[p + 3] = 255
        }
      }
    }
    const fullFrameRes = processCutoutMaskPixels(fullFrameData, width, height)
    expect(fullFrameRes.coverage).toBeLessThan(0.82)
    expect(fullFrameRes.touchesEdges).toEqual({
      top: true,
      right: true,
      bottom: true,
      left: true,
    })
    expect(fullFrameRes.occupiedCornersCount).toBe(4)
    expect(fullFrameRes.avgEdgeContactRatio).toBeGreaterThan(MAX_FOUR_EDGE_AVG_CONTACT_RATIO)
    expect(fullFrameRes.valid).toBe(false)

    // Caso C: sujeto central con brazo angosto (~7% del alto, entre 5% y 10%) cortado en borde derecho
    const armCutData = new Uint8ClampedArray(width * height * 4)
    for (let y = 25; y < 75; y++) {
      for (let x = 35; x < 70; x++) {
        const p = (y * width + x) * 4
        armCutData[p] = 140
        armCutData[p + 1] = 110
        armCutData[p + 2] = 95
        armCutData[p + 3] = 255
      }
    }
    // Brazo horizontal de 7px de alto (7% de height=100) llegando hasta x=99
    for (let y = 46; y < 53; y++) {
      for (let x = 70; x < 100; x++) {
        const p = (y * width + x) * 4
        armCutData[p] = 140
        armCutData[p + 1] = 110
        armCutData[p + 2] = 95
        armCutData[p + 3] = 255
      }
    }
    const armCutRes = processCutoutMaskPixels(armCutData, width, height)
    expect(armCutRes.valid).toBe(true)
    expect(armCutRes.touchesEdges).toEqual({
      top: false,
      right: true,
      bottom: false,
      left: false,
    })
  })

  it('15. Resolución dual (600px ONNX / 1080px render), idle terminate 30s y omisión de doble downscale con alreadyDownscaled', async () => {
    expect(MAX_CUTOUT_INFERENCE_DIM).toBe(600)
    expect(MAX_RENDER_DIMENSION).toBe(1080)
    expect(DEFAULT_WORKER_IDLE_TERMINATE_MS).toBe(30_000)

    const smallBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })
    const hdBlob = new Blob([new Uint8Array([4, 5, 6, 7])], { type: 'image/webp' })
    const rawPng = new Blob([new Uint8Array([8, 9])], { type: 'image/png' })
    const hdCutoutPng = new Blob([new Uint8Array([10, 11, 12])], { type: 'image/png' })

    const downscaleFn = vi.fn()
    const removeBackgroundFn = vi.fn().mockResolvedValue(rawPng)
    const validateFn = vi.fn().mockResolvedValue({
      valid: true,
      coverage: 0.42,
      blob: hdCutoutPng,
      width: 780,
      height: 1080,
      touchesEdges: { top: false, right: false, bottom: true, left: false },
    })

    const provider = new WebSubjectCutoutProvider({
      canRunCheck: () => true,
      downscaleFn,
      removeBackgroundFn,
      validateFn,
    })

    // Cuando alreadyDownscaled = true, NO ejecuta downscaleFn por segunda vez y pasa highResSourceBlob a validateFn
    const detailed = await provider.extractSubjectCutoutDetailed(smallBlob, {
      alreadyDownscaled: true,
      highResSourceBlob: hdBlob,
      renderMaxDimension: MAX_RENDER_DIMENSION,
    })

    expect(downscaleFn).not.toHaveBeenCalled()
    expect(removeBackgroundFn).toHaveBeenCalledWith(smallBlob, expect.any(Object))
    expect(validateFn).toHaveBeenCalledWith(rawPng, {
      maxDimension: 1080,
      highResSourceBlob: hdBlob,
    })
    expect(detailed?.width).toBe(780)
    expect(detailed?.height).toBe(1080)
    expect(detailed?.blob).toBe(hdCutoutPng)
  })

  it('16. Dexie v9: registra mural_wall_prefs y mural_baked_blocks con índices y las purga en clearLocalSessionData()', async () => {
    expect(db.verno).toBe(9)

    await db.mural_wall_prefs.put({
      key: '2026-12:block-0',
      monthKey: '2026-12',
      blockId: 'block-0',
      shuffleSeed: 3,
      modeOverrides: { 'couples/c1/photo/a.webp': 'full' },
      positionOffsets: { 'couples/c1/photo/b.webp': { dxPct: 4.5, dyPct: -3.2 } },
      zOrderOverrides: { 'couples/c1/photo/b.webp': 20 },
      scaleOverrides: { 'couples/c1/photo/b.webp': 1.15 },
      updatedAt: 1_700_000_000_000,
    })

    const bakedBlob = new Blob(['baked-webp-block'], { type: 'image/webp' })
    await db.mural_baked_blocks.put({
      key: '2026-12:block-1',
      monthKey: '2026-12',
      blockId: 'block-1',
      signatureHash: 'sig-abc123',
      blob: bakedBlob,
      width: 780,
      height: 1300,
      updatedAt: 1_700_000_000_500,
    })

    const prefsByMonth = await db.mural_wall_prefs.where('monthKey').equals('2026-12').toArray()
    expect(prefsByMonth).toHaveLength(1)
    expect(prefsByMonth[0]?.shuffleSeed).toBe(3)
    expect(prefsByMonth[0]?.zOrderOverrides?.['couples/c1/photo/b.webp']).toBe(20)

    const blocksByMonth = await db.mural_baked_blocks.where('monthKey').equals('2026-12').toArray()
    expect(blocksByMonth).toHaveLength(1)
    expect(blocksByMonth[0]?.signatureHash).toBe('sig-abc123')
    expect(blocksByMonth[0]?.width).toBe(780)

    await clearLocalSessionData()
    expect(await db.mural_wall_prefs.count()).toBe(0)
    expect(await db.mural_baked_blocks.count()).toBe(0)
  })

  it('17. Filtro geométrico de calidad recalibrado: rechaza máscaras indecisas (>56% sin núcleo sólido) o muy dentadas (>4.8), admite halo luminoso con núcleo sólido y premia siluetas limpias', () => {
    expect(MAX_MASK_UNCERTAIN_RATIO).toBe(0.56)
    expect(MAX_PERIMETER_COMPLEXITY).toBe(4.8)
    expect(FOREGROUND_SAFE_TOP_MARGIN_PCT).toBe(7)

    const width = 100
    const height = 100

    // Caso A: Escena indecisa (ej. flores/moño translúcido con mayoría de píxeles en alpha 140..170)
    const uncertainData = new Uint8ClampedArray(width * height * 4)
    for (let y = 20; y < 80; y++) {
      for (let x = 20; x < 80; x++) {
        const p = (y * width + x) * 4
        const isSmallCore = x >= 42 && x < 58 && y >= 42 && y < 58
        uncertainData[p] = 160
        uncertainData[p + 1] = 140
        uncertainData[p + 2] = 100
        uncertainData[p + 3] = isSmallCore ? 255 : 155
      }
    }
    const uncertainRes = processCutoutMaskPixels(uncertainData, width, height)
    expect(uncertainRes.uncertainRatio).toBeGreaterThan(MAX_MASK_UNCERTAIN_RATIO)
    expect(uncertainRes.valid).toBe(false)
    expect(uncertainRes.qualityScore).toBe(0)

    // Caso B: Máscara muy dentada/agujereada (patrón en rejilla/encaje con alto perímetro/raíz(área))
    const jaggedData = new Uint8ClampedArray(width * height * 4)
    for (let y = 10; y < 90; y++) {
      for (let x = 10; x < 90; x++) {
        // Barras horizontales y verticales cada 4px (conectadas en 1 solo componente, pero llenas de huecos)
        const onGrid = (x - 10) % 4 === 0 || (y - 10) % 4 === 0
        if (onGrid) {
          const p = (y * width + x) * 4
          jaggedData[p] = 120
          jaggedData[p + 1] = 110
          jaggedData[p + 2] = 90
          jaggedData[p + 3] = 255
        }
      }
    }
    const jaggedRes = processCutoutMaskPixels(jaggedData, width, height)
    expect(jaggedRes.perimeterComplexity).toBeGreaterThan(MAX_PERIMETER_COMPLEXITY)
    expect(jaggedRes.valid).toBe(false)
    expect(jaggedRes.qualityScore).toBe(0)

    // Caso C: Sujeto compacto y cerrado sin bordes tocados (ej. mascota/retrato limpio) -> qualityScore > 0.75
    const cleanDogData = new Uint8ClampedArray(width * height * 4)
    for (let y = 25; y < 75; y++) {
      for (let x = 25; x < 75; x++) {
        const p = (y * width + x) * 4
        cleanDogData[p] = 235
        cleanDogData[p + 1] = 230
        cleanDogData[p + 2] = 220
        cleanDogData[p + 3] = 255
      }
    }
    const cleanDogRes = processCutoutMaskPixels(cleanDogData, width, height)
    expect(cleanDogRes.valid).toBe(true)
    expect(cleanDogRes.qualityScore).toBeGreaterThan(0.75)

    // Comparación: un recorte en esquina tocando 2 bordes con algo de indecisión obtiene menor qualityScore
    const cornerCutData = new Uint8ClampedArray(width * height * 4)
    for (let y = 45; y < 100; y++) {
      for (let x = 45; x < 100; x++) {
        const p = (y * width + x) * 4
        const inFuzzyBand = y < 56 || x < 56
        cornerCutData[p] = 150
        cornerCutData[p + 1] = 130
        cornerCutData[p + 2] = 110
        cornerCutData[p + 3] = inFuzzyBand ? 165 : 255
      }
    }
    const cornerCutRes = processCutoutMaskPixels(cornerCutData, width, height)
    expect(cornerCutRes.valid).toBe(true)
    expect(cornerCutRes.touchesEdges.bottom).toBe(true)
    expect(cornerCutRes.touchesEdges.right).toBe(true)
    expect(cleanDogRes.qualityScore).toBeGreaterThan(cornerCutRes.qualityScore)
  })

  it('18. Presupuesto por bloque (8s / 8 fotos) y persistencia de qualityScore en Dexie v8', async () => {
    expect(SLOW_DEVICE_INFERENCE_MS).toBe(8_000)
    expect(SLOW_DEVICE_MAX_AUTO_SILHOUETTES).toBe(8)

    const provider: SubjectCutoutProvider = {
      id: 'quality-score-mock',
      extractSubjectCutout: vi.fn(),
      extractSubjectCutoutDetailed: vi.fn().mockResolvedValue({
        blob: new Blob(['hd-dog-png'], { type: 'image/png' }),
        width: 720,
        height: 960,
        coverage: 0.28,
        qualityScore: 0.91,
        touchesEdges: { top: false, right: false, bottom: false, left: false },
        durationMs: 2_100,
      }),
    }

    const mediaKey = 'couples/c1/photo/dog-clean.webp'
    const created = await getOrCreateSubjectCutout({
      mediaKey,
      loadSourceBlob: async () => new Blob(['raw-dog'], { type: 'image/webp' }),
      provider,
    })

    expect(created.mode).toBe('silhouette')
    expect(created.qualityScore).toBe(0.91)

    const cached = await getCachedSubjectCutout(mediaKey)
    expect(cached?.fromCache).toBe(true)
    expect(cached?.qualityScore).toBe(0.91)
  })

  it('19. Fase 2.5: distingue transient_error vs no_subject sin envenenar Dexie y permite reintento posterior', async () => {
    let callIdx = 0
    const okBlob = new Blob(['recovered-silhouette'], { type: 'image/png' })

    const provider = new WebSubjectCutoutProvider({
      canRunCheck: () => true,
      timeoutMs: 35,
      idleTerminateMs: 200,
      createWorker: () => {
        const worker: CutoutWorkerLike = {
          onmessage: null,
          onerror: null,
          postMessage(msg) {
            const current = callIdx++
            if (current === 0) {
              // 1) Timeout -> transient_error
              return
            }
            if (current === 1) {
              // 2) Error explícito WASM/red -> transient_error
              queueMicrotask(() => {
                worker.onmessage?.({
                  data: {
                    id: msg.id,
                    ok: false,
                    error: 'wasm_fetch_failed',
                    durationMs: 120,
                  },
                } as MessageEvent<CutoutWorkerResponse>)
              })
              return
            }
            if (current === 2) {
              // 3) Reintento sano -> silhouette
              queueMicrotask(() => {
                worker.onmessage?.({
                  data: {
                    id: msg.id,
                    ok: true,
                    durationMs: 410,
                    result: {
                      blob: okBlob,
                      width: 600,
                      height: 800,
                      coverage: 0.34,
                      qualityScore: 0.89,
                      touchesEdges: { top: false, right: false, bottom: false, left: false },
                      durationMs: 410,
                    },
                  },
                } as MessageEvent<CutoutWorkerResponse>)
              })
              return
            }
            // 4) Paisaje genuino evaluado por reglas -> no_subject (ok: true, result: null)
            queueMicrotask(() => {
              worker.onmessage?.({
                data: {
                  id: msg.id,
                  ok: true,
                  durationMs: 380,
                  result: null,
                },
              } as MessageEvent<CutoutWorkerResponse>)
            })
          },
          terminate() {
            // noop
          },
        }
        return worker
      },
    })

    // Timeout: NO guarda organic_fallback en Dexie y devuelve deferred: true
    const timeoutKey = 'couples/c1/photo/timeout-photo.webp'
    const resTimeout = await getOrCreateSubjectCutout({
      mediaKey: timeoutKey,
      loadSourceBlob: async () => new Blob(['img-timeout'], { type: 'image/webp' }),
      provider,
    })
    expect(resTimeout.deferred).toBe(true)
    expect(resTimeout.mode).toBe('organic_fallback')
    expect(await getCachedSubjectCutout(timeoutKey)).toBeNull()

    // Error WASM/red del Worker: tampoco envenena Dexie
    const wasmErrKey = 'couples/c1/photo/wasm-err.webp'
    const resWasmErr = await getOrCreateSubjectCutout({
      mediaKey: wasmErrKey,
      loadSourceBlob: async () => new Blob(['img-wasm-err'], { type: 'image/webp' }),
      provider,
    })
    expect(resWasmErr.deferred).toBe(true)
    expect(await getCachedSubjectCutout(wasmErrKey)).toBeNull()

    // Al reintentar el mismo mediaKey (al tocar la foto), ahora recorta y guarda en Dexie
    const retried = await getOrCreateSubjectCutout({
      mediaKey: timeoutKey,
      loadSourceBlob: async () => new Blob(['img-timeout'], { type: 'image/webp' }),
      provider,
      forceRecompute: true,
    })
    expect(retried.deferred).toBeUndefined()
    expect(retried.mode).toBe('silhouette')
    expect(retried.qualityScore).toBe(0.89)
    expect((await getCachedSubjectCutout(timeoutKey))?.mode).toBe('silhouette')

    // En contraste, un `no_subject` legítimo sí se persiste como organic_fallback
    const landscapeKey = 'couples/c1/photo/true-landscape.webp'
    const landscapeRes = await getOrCreateSubjectCutout({
      mediaKey: landscapeKey,
      loadSourceBlob: async () => new Blob(['img-landscape'], { type: 'image/webp' }),
      provider,
    })
    expect(landscapeRes.deferred).toBeUndefined()
    expect(landscapeRes.mode).toBe('organic_fallback')
    expect((await getCachedSubjectCutout(landscapeKey))?.mode).toBe('organic_fallback')

    provider.dispose()
  })

  it('20. Fase 2.5: fallback por fondo uniforme recorta CD sobre blanco y estrella luminosa sobre negro con feather 1.5px, y rechaza escenas con esquinas heterogéneas', async () => {
    const width = 100
    const height = 100

    // Caso A: CD plateado/azul sobre fondo blanco puro #FFFFFF con brillo blanco interno
    const cdData = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4
        const dist = Math.hypot(x - 50, y - 50)
        const isSpecularInner = dist < 8
        const isCdRing = dist <= 34
        if (isCdRing && !isSpecularInner) {
          cdData[p] = 110
          cdData[p + 1] = 145
          cdData[p + 2] = 210
          cdData[p + 3] = 255
        } else {
          // Blanco puro tanto fuera del CD como en el brillo/orificio interior
          cdData[p] = 255
          cdData[p + 1] = 255
          cdData[p + 2] = 255
          cdData[p + 3] = 255
        }
      }
    }
    const cdRes = extractUniformBackgroundCutoutPixels(cdData, width, height)
    expect(cdRes.matchedUniformBg).toBe(true)
    expect(cdRes.matchedCornersCount).toBe(4)
    expect(cdRes.valid).toBe(true)
    expect(cdRes.qualityScore).toBeGreaterThan(0.75)
    // Esquina exterior blanca eliminada completamente
    expect(cdData[3]).toBe(0)
    // Brillo blanco interior protegido (flood-fill solo remueve fondo conectado a los bordes)
    const centerPx = (50 * width + 50) * 4
    expect(cdData[centerPx + 3]).toBe(255)

    // Caso B: Estrella luminosa brillante sobre fondo negro puro #000000
    const starData = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4
        const dx = Math.abs(x - 50)
        const dy = Math.abs(y - 50)
        // Estrella de 4 puntas centrada (núcleo + rayos)
        const inStar =
          dx + dy <= 20 || (dx <= 7 && dy <= 40) || (dy <= 7 && dx <= 40)
        if (inStar) {
          starData[p] = 255
          starData[p + 1] = 235
          starData[p + 2] = 140
          starData[p + 3] = 255
        } else {
          starData[p] = 0
          starData[p + 1] = 0
          starData[p + 2] = 0
          starData[p + 3] = 255
        }
      }
    }
    const starRes = extractUniformBackgroundCutoutPixels(starData, width, height)
    expect(starRes.matchedUniformBg).toBe(true)
    expect(starRes.valid).toBe(true)
    expect(starData[3]).toBe(0)
    expect(starData[(50 * width + 50) * 4 + 3]).toBe(255)

    // Caso C: Halo luminoso suave sobre núcleo opaco sólido (exención de uncertainRatio > 0.56)
    const glowMask = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dist = Math.hypot(x - 50, y - 50)
        const p = (y * width + x) * 4
        if (dist <= 16) {
          // Núcleo sólido (~8% del lienzo >= 6%)
          glowMask[p] = 255
          glowMask[p + 1] = 240
          glowMask[p + 2] = 180
          glowMask[p + 3] = 255
        } else if (dist <= 27) {
          // Halo semitransparente (~15% del lienzo -> uncertainRatio ~0.65 > 0.56 pero <= 0.72)
          glowMask[p] = 255
          glowMask[p + 1] = 225
          glowMask[p + 2] = 120
          glowMask[p + 3] = 150
        }
      }
    }
    const glowRes = processCutoutMaskPixels(glowMask, width, height)
    expect(glowRes.uncertainRatio).toBeGreaterThan(MAX_MASK_UNCERTAIN_RATIO)
    expect(glowRes.valid).toBe(true)

    // Caso D: Escena con 4 esquinas de colores heterogéneos -> NO dispara flood-fill
    const sceneData = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4
        sceneData[p] = x < 50 ? 40 : 210
        sceneData[p + 1] = y < 50 ? 180 : 60
        sceneData[p + 2] = (x + y) % 255
        sceneData[p + 3] = 255
      }
    }
    const sceneRes = extractUniformBackgroundCutoutPixels(sceneData, width, height)
    expect(sceneRes.matchedUniformBg).toBe(false)
    expect(sceneRes.valid).toBe(false)

    // Caso E: WebSubjectCutoutProvider usa el fallback de fondo uniforme cuando ONNX rechaza la máscara
    const uniformBlob = new Blob(['cd-uniform-cutout'], { type: 'image/png' })
    const uniformFallbackSpy = vi.fn().mockResolvedValue({
      valid: true,
      coverage: 0.36,
      qualityScore: 0.9,
      blob: uniformBlob,
      width: 700,
      height: 700,
      touchesEdges: { top: false, right: false, bottom: false, left: false },
    })
    const inlineProvider = new WebSubjectCutoutProvider({
      canRunCheck: () => true,
      downscaleFn: vi.fn().mockResolvedValue({
        blob: new Blob(['compact-cd'], { type: 'image/webp' }),
        width: 600,
        height: 600,
      }),
      removeBackgroundFn: vi.fn().mockResolvedValue(new Blob(['bad-onnx'], { type: 'image/png' })),
      validateFn: vi.fn().mockResolvedValue({
        valid: false,
        coverage: 0.01,
        qualityScore: 0,
        blob: null,
        width: 0,
        height: 0,
        touchesEdges: { top: false, right: false, bottom: false, left: false },
      }),
      uniformBgFallbackFn: uniformFallbackSpy,
    })

    const outcome = await inlineProvider.extractSubjectCutoutOutcome(
      new Blob(['hd-cd'], { type: 'image/webp' })
    )
    expect(uniformFallbackSpy).toHaveBeenCalledTimes(1)
    expect(outcome.status).toBe('silhouette')
    if (outcome.status === 'silhouette') {
      expect(outcome.result.blob).toBe(uniformBlob)
      expect(outcome.result.qualityScore).toBe(0.9)
    }
  })

  it('21. Fase 3 iOS: downscaleImageBlob detecta soporte WebP con sonda 1×1 una sola vez y va directo a image/jpeg en 1080px', async () => {
    const originalOffscreen = globalThis.OffscreenCanvas
    const originalCreateImageBitmap = globalThis.createImageBitmap
    const convertCalls: Array<{ w: number; h: number; type?: string; quality?: number }> = []
    let bitmapClosed = false
    let lastCanvasReleased = false

    class FakeIosOffscreenCanvas {
      width: number
      height: number
      constructor(w: number, h: number) {
        this.width = w
        this.height = h
      }
      getContext() {
        return {
          imageSmoothingEnabled: true,
          imageSmoothingQuality: 'high',
          drawImage: vi.fn(),
        }
      }
      async convertToBlob(opts?: { type?: string; quality?: number }) {
        convertCalls.push({ w: this.width, h: this.height, ...opts })
        if (opts?.type === 'image/webp') {
          // Simula WebKit/iOS Safari degradando silenciosamente a PNG
          return new Blob([new Uint8Array(2048)], { type: 'image/png' })
        }
        return new Blob([new Uint8Array(312)], { type: 'image/jpeg' })
      }
    }

    const proxyCanvasCtor = new Proxy(FakeIosOffscreenCanvas, {
      construct(Target, args) {
        const inst = new Target(args[0] as number, args[1] as number)
        return new Proxy(inst, {
          set(target, prop, value) {
            if (prop === 'width' && value === 0) {
              lastCanvasReleased = true
            }
            return Reflect.set(target, prop, value)
          },
        })
      },
    })

    try {
      vi.stubGlobal('OffscreenCanvas', proxyCanvasCtor)
      vi.stubGlobal('createImageBitmap', async () => ({
        width: 2400,
        height: 1800,
        close: () => {
          bitmapClosed = true
        },
      }))

      const input = new Blob([new Uint8Array(4096)], { type: 'image/jpeg' })
      const out1 = await downscaleImageBlob(input, 1080, { preferWebP: true, quality: 0.86 })
      const out2 = await downscaleImageBlob(input, 1080, { preferWebP: true, quality: 0.86 })

      expect(out1.width).toBe(1080)
      expect(out1.height).toBe(810)
      expect(out1.blob.type).toBe('image/jpeg')
      expect(out1.blob.size).toBe(312)
      expect(out2.blob.type).toBe('image/jpeg')
      expect(bitmapClosed).toBe(true)
      expect(lastCanvasReleased).toBe(true)
      // Sonda WebP 1×1 ejecutada UNA sola vez; las dos imágenes 1080×810 van directo a JPEG (0 PNG desechable)
      expect(convertCalls).toEqual([
        { w: 1, h: 1, type: 'image/webp', quality: 0.8 },
        { w: 1080, h: 810, type: 'image/jpeg', quality: 0.86 },
        { w: 1080, h: 810, type: 'image/jpeg', quality: 0.86 },
      ])
    } finally {
      vi.stubGlobal('OffscreenCanvas', originalOffscreen)
      vi.stubGlobal('createImageBitmap', originalCreateImageBitmap)
    }
  })

  it('22. Fase 3 iOS: fast-path Zero-PNG (image/x-rgba8 + skipEdgeDecontamination) preserva paridad 1:1 de métricas y reutiliza el bitmap HD con 1 sola decodificación', async () => {
    // 1. Round-trip de cabecera MIME `image/x-rgba8;width=W;height=H`
    expect(parseRawRgbaMimeDimensions('image/x-rgba8;width=1024;height=1024')).toEqual({
      width: 1024,
      height: 1024,
    })
    expect(parseRawRgbaMimeDimensions('image/png')).toBeNull()
    expect(parseRawRgbaMimeDimensions('image/x-rgba8;width=0;height=100')).toBeNull()

    // 2. Paridad exacta de métricas geométricas y máscara alfa entre `skipEdgeDecontamination: true` y `false`
    const w = 60
    const h = 80
    const baseData = new Uint8ClampedArray(w * h * 4)
    for (let y = 14; y < 66; y++) {
      for (let x = 12; x < 48; x++) {
        const p = (y * w + x) * 4
        const isBorder = x === 12 || x === 47 || y === 14 || y === 65
        baseData[p] = 210
        baseData[p + 1] = 175
        baseData[p + 2] = 150
        baseData[p + 3] = isBorder ? 140 : 255
      }
    }
    const copyFull = new Uint8ClampedArray(baseData)
    const copySkipped = new Uint8ClampedArray(baseData)
    const fullRes = processCutoutMaskPixels(copyFull, w, h, { skipEdgeDecontamination: false })
    const skippedRes = processCutoutMaskPixels(copySkipped, w, h, { skipEdgeDecontamination: true })

    expect(skippedRes).toEqual(fullRes)
    expect(skippedRes.valid).toBe(true)
    for (let i = 0; i < w * h; i++) {
      expect(copySkipped[i * 4 + 3]).toBe(copyFull[i * 4 + 3])
      if (copySkipped[i * 4 + 3] === 0) {
        expect(copySkipped[i * 4]).toBe(0)
        expect(copySkipped[i * 4 + 1]).toBe(0)
        expect(copySkipped[i * 4 + 2]).toBe(0)
      }
    }

    // 3. Flujo `prepareInferenceRgbaFromBlob` -> `validateAndTrimCutoutRawRgba` con 1 sola decodificación HD
    const originalOffscreen = globalThis.OffscreenCanvas
    const originalCreateImageBitmap = globalThis.createImageBitmap
    let decodeCalls = 0
    let bitmapClosed = false
    const createdCanvases: Array<{ width: number; height: number; released: boolean }> = []

    class FakeRgbaOffscreenCanvas {
      private _w: number
      private _h: number
      private buffer: Uint8ClampedArray
      private tracker: { width: number; height: number; released: boolean }

      constructor(cw: number, ch: number) {
        this._w = cw
        this._h = ch
        this.buffer = new Uint8ClampedArray(cw * ch * 4)
        this.tracker = { width: cw, height: ch, released: false }
        createdCanvases.push(this.tracker)
      }
      get width() {
        return this._w
      }
      set width(v: number) {
        this._w = v
        if (v === 0) this.tracker.released = true
      }
      get height() {
        return this._h
      }
      set height(v: number) {
        this._h = v
      }
      getContext() {
        return {
          imageSmoothingEnabled: true,
          imageSmoothingQuality: 'high',
          globalCompositeOperation: 'source-over',
          createImageData: (iw: number, ih: number) => ({
            data: new Uint8ClampedArray(iw * ih * 4),
            width: iw,
            height: ih,
          }),
          putImageData: (img: { data: Uint8ClampedArray }) => {
            this.buffer.set(img.data.subarray(0, this.buffer.length))
          },
          getImageData: (_sx: number, _sy: number, sw: number, sh: number) => ({
            data: new Uint8ClampedArray(this.buffer.subarray(0, sw * sh * 4)),
            width: sw,
            height: sh,
          }),
          drawImage: (source: unknown) => {
            if (source instanceof FakeRgbaOffscreenCanvas) {
              // Rellenar sujeto sólido centrado en el lienzo de destino preservando el alfa de la máscara
              for (let y = 0; y < this._h; y++) {
                for (let x = 0; x < this._w; x++) {
                  const p = (y * this._w + x) * 4
                  const inSubject =
                    x >= Math.floor(this._w * 0.2) &&
                    x < Math.ceil(this._w * 0.8) &&
                    y >= Math.floor(this._h * 0.2) &&
                    y < Math.ceil(this._h * 0.8)
                  this.buffer[p] = 200
                  this.buffer[p + 1] = 160
                  this.buffer[p + 2] = 140
                  this.buffer[p + 3] = inSubject ? 255 : 0
                }
              }
            } else {
              // Fuente ImageBitmap inicial: opaca RGB
              for (let i = 0; i < this._w * this._h; i++) {
                const p = i * 4
                this.buffer[p] = 200
                this.buffer[p + 1] = 160
                this.buffer[p + 2] = 140
                this.buffer[p + 3] = 255
              }
            }
          },
        }
      }
      async convertToBlob(opts?: { type?: string }) {
        return new Blob([new Uint8Array([137, 80, 78, 71])], { type: opts?.type || 'image/png' })
      }
    }

    try {
      vi.stubGlobal('OffscreenCanvas', FakeRgbaOffscreenCanvas)
      vi.stubGlobal('createImageBitmap', async () => {
        decodeCalls += 1
        return {
          width: 810,
          height: 1080,
          close: () => {
            bitmapClosed = true
          },
        }
      })

      const hdInputBlob = new Blob([new Uint8Array(1024)], { type: 'image/jpeg' })
      const prepared = await prepareInferenceRgbaFromBlob(hdInputBlob, 600)
      expect(prepared).not.toBeNull()
      expect(prepared!.width).toBe(450)
      expect(prepared!.height).toBe(600)
      expect(prepared!.rgbaBlob.type).toBe('image/x-rgba8;width=450;height=600')
      expect(prepared!.highResResource).not.toBeNull()
      expect(decodeCalls).toBe(1)

      // Simular salida `image/x-rgba8;width=450;height=600` (0 encode PNG)
      const maskRgba = new Uint8ClampedArray(450 * 600 * 4)
      for (let y = 120; y < 480; y++) {
        for (let x = 90; x < 360; x++) {
          maskRgba[(y * 450 + x) * 4 + 3] = 255
        }
      }
      const rawMaskBlob = createRawRgbaBlob(maskRgba, 450, 600)

      const evaluated = await validateAndTrimCutoutRawRgba(
        rawMaskBlob,
        prepared!.data,
        prepared!.width,
        prepared!.height,
        {
          maxDimension: MAX_RENDER_DIMENSION,
          highResSourceBlob: hdInputBlob,
          preDecodedHighRes: prepared!.highResResource,
        }
      )

      prepared!.release()

      expect(evaluated.valid).toBe(true)
      expect(evaluated.blob?.type).toBe('image/png')
      expect(evaluated.width).toBeGreaterThan(450)
      expect(evaluated.height).toBeGreaterThan(600)
      // Reutilizó `preDecodedHighRes` sin volver a llamar a `createImageBitmap`
      expect(decodeCalls).toBe(1)
      expect(bitmapClosed).toBe(true)
      expect(createdCanvases.every((c) => c.released)).toBe(true)
    } finally {
      vi.stubGlobal('OffscreenCanvas', originalOffscreen)
      vi.stubGlobal('createImageBitmap', originalCreateImageBitmap)
    }
  })

  it('23. Fase 3 iOS: SequentialCutoutQueue prioriza high > normal > low manteniendo concurrencia = 1 y recordCutoutInferenceDuration comparte detección de dispositivo lento', async () => {
    const queue = new SequentialCutoutQueue()
    let active = 0
    let maxConcurrent = 0
    const executionOrder: string[] = []

    const makeTask = (label: string, delayMs: number, priority: 'high' | 'normal' | 'low') =>
      queue.enqueue(async () => {
        active += 1
        maxConcurrent = Math.max(maxConcurrent, active)
        executionOrder.push(label)
        await new Promise((r) => setTimeout(r, delayMs))
        active -= 1
        return label
      }, priority)

    // Primer tarea inicia de inmediato; las siguientes se ordenan por prioridad y FIFO dentro del mismo nivel
    const pFirst = makeTask('running-low', 20, 'low')
    const pLow1 = makeTask('low-1', 5, 'low')
    const pLow2 = makeTask('low-2', 5, 'low')
    const pNormal = makeTask('normal-1', 5, 'normal')
    const pHigh1 = makeTask('high-1', 5, 'high')
    const pHigh2 = makeTask('high-2', 5, 'high')

    await Promise.all([pFirst, pLow1, pLow2, pNormal, pHigh1, pHigh2])

    expect(maxConcurrent).toBe(1)
    expect(executionOrder).toEqual([
      'running-low',
      'high-1',
      'high-2',
      'normal-1',
      'low-1',
      'low-2',
    ])

    // Detección compartida de dispositivo lento por duración >= SLOW_DEVICE_INFERENCE_MS
    resetSlowCutoutDeviceDetection()
    const freshBudget = createCutoutSessionBudget({
      hardware: { deviceMemory: 8, hardwareConcurrency: 6 },
    })
    expect(freshBudget.isSlowDevice()).toBe(false)
    expect(recordCutoutInferenceDuration(4_000)).toBe(false)
    expect(freshBudget.isSlowDevice()).toBe(false)
    expect(recordCutoutInferenceDuration(SLOW_DEVICE_INFERENCE_MS + 100)).toBe(true)
    expect(freshBudget.isSlowDevice()).toBe(true)
  })

  it('24. Fase 3 iOS polish: shouldDeferInference=true salta cutoutQueue e inFlightByMediaKey al instante (mantiene Compartir < 5s aunque ONNX esté ocupado)', async () => {
    const queue = new SequentialCutoutQueue()
    let releaseBusyOnnx!: () => void
    const busyGate = new Promise<void>((resolve) => {
      releaseBusyOnnx = resolve
    })

    const busyProvider: SubjectCutoutProvider = {
      id: 'busy-onnx-mock',
      extractSubjectCutout: vi.fn(async () => {
        await busyGate
        return new Blob(['cutout-after-gate'], { type: 'image/png' })
      }),
    }

    // 1. Ocupar la cola ONNX (y inFlightByMediaKey) con una foto en curso bloqueada
    const mediaKey = 'couples/c1/photo/busy-share.webp'
    const inFlightPromise = getOrCreateSubjectCutout({
      mediaKey,
      loadSourceBlob: async () => new Blob(['src-busy'], { type: 'image/jpeg' }),
      provider: busyProvider,
      queue,
      readDimensions: async () => ({ width: 500, height: 700 }),
    })

    // Dar un tick para que entre en `inFlightByMediaKey` y `queue`
    await new Promise((r) => setTimeout(r, 10))

    // 2. Llamada diferida (como `renderMonthlyCollageCanvas` al tocar Compartir) resuelve al instante sin esperar al gate
    const deferredResult = await getOrCreateSubjectCutout({
      mediaKey,
      loadSourceBlob: async () => new Blob(['src-busy'], { type: 'image/jpeg' }),
      provider: busyProvider,
      queue,
      shouldDeferInference: () => true,
    })

    expect(deferredResult.deferred).toBe(true)
    expect(deferredResult.mode).toBe('organic_fallback')
    // No envenenó Dexie antes de que termine el recorte real
    expect(await getCachedSubjectCutout(mediaKey)).toBeNull()

    // 3. Liberar ONNX y confirmar que el recorte en vuelo sí completa y guarda la silueta
    releaseBusyOnnx()
    const finalResult = await inFlightPromise
    expect(finalResult.mode).toBe('silhouette')
    expect((await getCachedSubjectCutout(mediaKey))?.mode).toBe('silhouette')
  })
})
