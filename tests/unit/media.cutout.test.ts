import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLocalSessionData, db } from '../../src/db'
import {
  getCachedSubjectCutout,
  getOrCreateSubjectCutout,
  runWithBoundedConcurrency,
  SequentialCutoutQueue,
  WebSubjectCutoutProvider,
  type SubjectCutoutProvider,
} from '../../src/features/media'

describe('SubjectCutoutProvider + Caché Dexie v3 + Fallback orgánico', () => {
  beforeEach(async () => {
    await db.subject_cutouts.clear()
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
})
