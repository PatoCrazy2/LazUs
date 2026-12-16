import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MonthlyCollageItem } from '../../shared'
import { clearLocalSessionData, db } from '../../src/db'
import {
  BAKED_BLOCK_HEIGHT,
  BAKED_BLOCK_JPEG_QUALITY,
  BAKED_BLOCK_SLOW_INFERENCE_MS,
  BAKED_BLOCK_WEBP_QUALITY,
  BAKED_BLOCK_WIDTH,
  COLLAGE_HEIGHT,
  COLLAGE_WIDTH,
  MAX_ACTIVE_MURAL_BLOCKS,
  MAX_BAKED_BLOCKS,
  PORTRAIT_BACKDROP_FOCAL_Y,
  bakeOrLoadMuralBlock,
  buildBakedBlockKey,
  clearInFlightMuralBakes,
  computeActiveMuralBlockIndices,
  computeMuralBlockSignatureHash,
  createDefaultBakeCanvas,
  encodeCanvasWithWebPFallback,
  findCenteredMuralBlockIndex,
  formatMuralBlockDateRange,
  getBakedMuralBlock,
  getCachedSubjectCutout,
  partitionPhotosIntoMuralBlocks,
  pruneBakedMuralBlocks,
  renderMonthlyCollageCanvas,
  resetCanvasWebPEncodingCache,
  resetSlowCutoutDeviceDetection,
  resetSubjectCutoutProvider,
  saveBakedMuralBlock,
  setSubjectCutoutProvider,
  type BakeCanvasTarget,
  type ExportCanvasTarget,
  type MonthlyYopePhotoItem,
  type SubjectCutoutProvider,
  type SubjectCutoutResult,
} from '../../src/features/media'

function makePhotosNewestFirst(count: number, startDay = 1): MonthlyYopePhotoItem[] {
  // Genera fotos del día `startDay` al día `startDay + count - 1`, ordenadas de más reciente a más antigua
  return Array.from({ length: count }, (_, idx) => {
    const chronoNum = count - idx
    const day = Math.min(31, startDay + Math.floor((chronoNum - 1) / 2))
    const isoDay = String(day).padStart(2, '0')
    return {
      id: `photo-${chronoNum}`,
      mediaKey: `couples/c1/photo/p-${chronoNum}.webp`,
      dateLabel: `${day} dic`,
      logicalDate: `2026-12-${isoDay}`,
    }
  })
}

function createFake2dContext(): CanvasRenderingContext2D {
  const noop = () => undefined
  const fakeGradient = { addColorStop: noop }
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    rect: noop,
    clip: noop,
    moveTo: noop,
    lineTo: noop,
    arcTo: noop,
    fillRect: noop,
    translate: noop,
    rotate: noop,
    drawImage: noop,
    createLinearGradient: () => fakeGradient,
    createRadialGradient: () => fakeGradient,
  } as unknown as CanvasRenderingContext2D
}

function createMockBakeCanvas(options?: { failEncode?: boolean }): {
  target: BakeCanvasTarget
  released: () => boolean
  encodedQualities: number[]
  initialWidth: number
  initialHeight: number
} {
  let width = BAKED_BLOCK_WIDTH
  let height = BAKED_BLOCK_HEIGHT
  let wasReleased = false
  const encodedQualities: number[] = []
  const ctx = createFake2dContext()

  const target: BakeCanvasTarget = {
    get width() {
      return width
    },
    set width(v: number) {
      width = v
    },
    get height() {
      return height
    },
    set height(v: number) {
      height = v
    },
    getContext() {
      return ctx
    },
    async encodeWebP(quality: number) {
      encodedQualities.push(quality)
      if (options?.failEncode) {
        throw new Error('Simulated WebP encode error')
      }
      return new Blob([new Uint8Array([82, 73, 70, 70])], { type: 'image/webp' })
    },
    release() {
      width = 0
      height = 0
      wasReleased = true
    },
  }

  return {
    target,
    released: () => wasReleased && width === 0 && height === 0,
    encodedQualities,
    initialWidth: BAKED_BLOCK_WIDTH,
    initialHeight: BAKED_BLOCK_HEIGHT,
  }
}

function createFakeCutout(mediaKey: string, hasSilhouette = true): SubjectCutoutResult {
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' })
  return {
    mediaKey,
    blob,
    fullBlob: blob,
    mode: hasSilhouette ? 'silhouette' : 'organic_fallback',
    width: 600,
    height: 800,
    coverage: hasSilhouette ? 0.36 : 0.9,
    qualityScore: hasSilhouette ? 0.88 : 0,
    touchesEdges: { top: false, right: false, bottom: false, left: false },
    fromCache: true,
  }
}

describe('Fase 3 — Partición en bloques fijos, Baking WebP y Virtualización O(1)', () => {
  beforeEach(async () => {
    clearInFlightMuralBakes()
    resetCanvasWebPEncodingCache()
    resetSlowCutoutDeviceDetection()
    resetSubjectCutoutProvider()
    await clearLocalSessionData()
  })

  afterEach(async () => {
    clearInFlightMuralBakes()
    resetCanvasWebPEncodingCache()
    resetSlowCutoutDeviceDetection()
    resetSubjectCutoutProvider()
    await clearLocalSessionData()
    vi.restoreAllMocks()
  })

  it('particiona meses con 1 a 35+ fotos en bloques fijos de 8–10 sin expulsar fotos y preservando blockId estable al crecer', () => {
    expect(partitionPhotosIntoMuralBlocks([])).toEqual([])

    const tenPhotos = makePhotosNewestFirst(10)
    const blocks10 = partitionPhotosIntoMuralBlocks(tenPhotos)
    expect(blocks10).toHaveLength(1)
    expect(blocks10[0]!.blockId).toBe('block-0')
    expect(blocks10[0]!.isLatest).toBe(true)
    expect(blocks10[0]!.displayIndex).toBe(0)
    expect(blocks10[0]!.photos).toHaveLength(10)

    // Al crecer a 17 fotos: block-0 conserva EXACTAMENTE las 10 fotos más antiguas y el nuevo bloque queda arriba
    const seventeenPhotos = makePhotosNewestFirst(17)
    const blocks17 = partitionPhotosIntoMuralBlocks(seventeenPhotos)
    expect(blocks17).toHaveLength(2)
    expect(blocks17[0]!.blockId).toBe('block-1')
    expect(blocks17[0]!.isLatest).toBe(true)
    expect(blocks17[0]!.photos).toHaveLength(7)
    expect(blocks17[1]!.blockId).toBe('block-0')
    expect(blocks17[1]!.isLatest).toBe(false)
    expect(blocks17[1]!.photos).toHaveLength(10)
    expect(blocks17[1]!.photosSignature).toBe(blocks10[0]!.photosSignature)

    // Al crecer a 32 fotos: 4 bloques (2 + 10 + 10 + 10), 0 fotos expulsadas, block-0 sigue intacto
    const thirtyTwoPhotos = makePhotosNewestFirst(32)
    const blocks32 = partitionPhotosIntoMuralBlocks(thirtyTwoPhotos)
    expect(blocks32).toHaveLength(4)
    expect(blocks32.map((b) => b.photos.length)).toEqual([2, 10, 10, 10])
    expect(blocks32.map((b) => b.blockId)).toEqual(['block-3', 'block-2', 'block-1', 'block-0'])
    expect(blocks32.map((b) => b.displayIndex)).toEqual([0, 1, 2, 3])
    expect(blocks32[3]!.photosSignature).toBe(blocks10[0]!.photosSignature)

    // Tamaño de bloque configurable dentro de [8, 10] (se acota si sale de rango)
    const blocksSize8 = partitionPhotosIntoMuralBlocks(makePhotosNewestFirst(25), { blockSize: 8 })
    expect(blocksSize8.map((b) => b.photos.length)).toEqual([1, 8, 8, 8])

    const blocksClampedLow = partitionPhotosIntoMuralBlocks(makePhotosNewestFirst(16), {
      blockSize: 3,
    })
    expect(blocksClampedLow.map((b) => b.photos.length)).toEqual([8, 8])

    const blocksClampedHigh = partitionPhotosIntoMuralBlocks(makePhotosNewestFirst(20), {
      blockSize: 25,
    })
    expect(blocksClampedHigh.map((b) => b.photos.length)).toEqual([10, 10])
  })

  it('etiqueta automáticamente el rango de fechas real de cada bloque (ISO logicalDate y fallback dateLabel)', () => {
    expect(
      formatMuralBlockDateRange([
        { id: '1', mediaKey: 'k1', dateLabel: '14 dic', logicalDate: '2026-12-14' },
        { id: '2', mediaKey: 'k2', dateLabel: '10 dic', logicalDate: '2026-12-10' },
      ])
    ).toBe('10 – 14 Dic')

    expect(
      formatMuralBlockDateRange([
        { id: '1', mediaKey: 'k1', dateLabel: '14 dic', logicalDate: '2026-12-14' },
      ])
    ).toBe('14 Dic')

    expect(
      formatMuralBlockDateRange([
        { id: '1', mediaKey: 'k1', dateLabel: '2 dic', logicalDate: '2026-12-02' },
        { id: '2', mediaKey: 'k2', dateLabel: '28 nov', logicalDate: '2026-11-28' },
      ])
    ).toBe('28 Nov – 2 Dic')

    // Fallback sin logicalDate (solo dateLabel)
    expect(
      formatMuralBlockDateRange([
        { id: '1', mediaKey: 'k1', dateLabel: '14 dic' },
        { id: '2', mediaKey: 'k2', dateLabel: '8 dic' },
      ])
    ).toBe('8 – 14 Dic')
  })

  it('calcula signatureHash determinista sensible a fotos, layoutPrefs y tema, e invariante ante orden de claves', () => {
    const photos = makePhotosNewestFirst(8)

    const hashUndefined = computeMuralBlockSignatureHash(photos, undefined)
    const hashNull = computeMuralBlockSignatureHash(photos, null)
    const hashEmpty = computeMuralBlockSignatureHash(photos, {
      shuffleSeed: 0,
      modeOverrides: {},
    })
    expect(hashUndefined).toBe(hashNull)
    expect(hashUndefined).toBe(hashEmpty)

    const hashA = computeMuralBlockSignatureHash(photos, {
      shuffleSeed: 2,
      modeOverrides: { k2: 'full', k1: 'silhouette' },
      positionOffsets: { k1: { dxPct: 5, dyPct: -3 } },
      scaleOverrides: { k1: 1.22 },
    })
    const hashB = computeMuralBlockSignatureHash(photos, {
      shuffleSeed: 2,
      modeOverrides: { k1: 'silhouette', k2: 'full' },
      positionOffsets: { k1: { dxPct: 5, dyPct: -3 } },
      scaleOverrides: { k1: 1.22 },
    })
    expect(hashA).toBe(hashB)

    const hashDifferentSeed = computeMuralBlockSignatureHash(photos, {
      shuffleSeed: 3,
      modeOverrides: { k1: 'silhouette', k2: 'full' },
    })
    expect(hashDifferentSeed).not.toBe(hashA)

    const hashDifferentSurface = computeMuralBlockSignatureHash(
      photos,
      { shuffleSeed: 0, modeOverrides: {} },
      { surface: 'light' }
    )
    expect(hashDifferentSurface).not.toBe(hashEmpty)
  })

  it('limita la ventana de virtualización a un máximo estricto de 3 bloques activos (visible + 1 arriba + 1 abajo)', () => {
    expect(MAX_ACTIVE_MURAL_BLOCKS).toBe(3)
    expect(computeActiveMuralBlockIndices(0, 0)).toEqual([])
    expect(computeActiveMuralBlockIndices(1, 0)).toEqual([0])
    expect(computeActiveMuralBlockIndices(5, 0)).toEqual([0, 1])
    expect(computeActiveMuralBlockIndices(5, 1)).toEqual([0, 1, 2])
    expect(computeActiveMuralBlockIndices(5, 2)).toEqual([1, 2, 3])
    expect(computeActiveMuralBlockIndices(5, 3)).toEqual([2, 3, 4])
    expect(computeActiveMuralBlockIndices(5, 4)).toEqual([3, 4])

    for (let total = 1; total <= 12; total++) {
      for (let anchor = 0; anchor < total; anchor++) {
        const active = computeActiveMuralBlockIndices(total, anchor)
        expect(active.length).toBeLessThanOrEqual(MAX_ACTIVE_MURAL_BLOCKS)
        expect(active).toContain(anchor)
      }
    }
  })

  it('hornea bloques cerrados a WebP 780x1300 @ 0.82, libera Canvas en finally, reutiliza caché Dexie (0 ONNX) e invalida al cambiar signatureHash', async () => {
    const photos = makePhotosNewestFirst(8)
    const resolveCutout = vi.fn(async (mediaKey: string) => createFakeCutout(mediaKey, true))
    const fakeImg = {
      width: 600,
      height: 800,
      naturalWidth: 600,
      naturalHeight: 800,
    } as HTMLImageElement
    const loadImageFromBlob = vi.fn(async () => fakeImg)

    const canvases: Array<ReturnType<typeof createMockBakeCanvas>> = []
    const createCanvas = vi.fn(() => {
      const mock = createMockBakeCanvas()
      canvases.push(mock)
      return mock.target
    })

    // 1. Primer horneado (cache miss): resuelve cutouts, hornea a 780x1300 @ 0.82 y libera canvas
    const first = await bakeOrLoadMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-0',
      photos,
      layoutPrefs: { shuffleSeed: 0, modeOverrides: {} },
      surface: 'obsidian',
      deps: { resolveCutout, loadImageFromBlob, createCanvas, now: () => 1_000 },
    })

    expect(first.fromCache).toBe(false)
    expect(first.record.width).toBe(BAKED_BLOCK_WIDTH)
    expect(first.record.height).toBe(BAKED_BLOCK_HEIGHT)
    expect(first.record.blob.type).toBe('image/webp')
    expect(resolveCutout).toHaveBeenCalledTimes(8)
    expect(createCanvas).toHaveBeenCalledTimes(1)
    expect(canvases[0]!.encodedQualities).toEqual([BAKED_BLOCK_WEBP_QUALITY])
    expect(canvases[0]!.released()).toBe(true)

    // 2. Segunda lectura con mismo signatureHash: acierto directo desde Dexie (0 ONNX, 0 Canvas)
    resolveCutout.mockClear()
    createCanvas.mockClear()

    const second = await bakeOrLoadMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-0',
      photos,
      layoutPrefs: { shuffleSeed: 0, modeOverrides: {} },
      surface: 'obsidian',
      deps: { resolveCutout, loadImageFromBlob, createCanvas, now: () => 2_000 },
    })

    expect(second.fromCache).toBe(true)
    expect(second.record.signatureHash).toBe(first.record.signatureHash)
    expect(resolveCutout).not.toHaveBeenCalled()
    expect(createCanvas).not.toHaveBeenCalled()

    // 3. Cambio de layoutPrefs -> cambia signatureHash -> re-hornea automáticamente
    const third = await bakeOrLoadMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-0',
      photos,
      layoutPrefs: { shuffleSeed: 1, modeOverrides: {} },
      surface: 'obsidian',
      deps: { resolveCutout, loadImageFromBlob, createCanvas, now: () => 3_000 },
    })

    expect(third.fromCache).toBe(false)
    expect(third.record.signatureHash).not.toBe(first.record.signatureHash)
    expect(createCanvas).toHaveBeenCalledTimes(1)
    expect(canvases[1]!.released()).toBe(true)

    // 4. Incluso si falla la codificación WebP, el canvas se libera (width=0, height=0) en finally
    const failingCanvas = createMockBakeCanvas({ failEncode: true })
    await expect(
      bakeOrLoadMuralBlock({
        monthKey: '2026-12',
        blockId: 'block-fail',
        photos,
        deps: {
          resolveCutout,
          loadImageFromBlob,
          createCanvas: () => failingCanvas.target,
        },
      })
    ).rejects.toThrow('Simulated WebP encode error')
    expect(failingCanvas.released()).toBe(true)
  })

  it('aplica poda LRU en db.mural_baked_blocks respetando MAX_BAKED_BLOCKS = 24', async () => {
    expect(MAX_BAKED_BLOCKS).toBe(24)

    const sampleBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })

    // Insertar 24 bloques con timestamps crecientes 100..2400
    for (let i = 0; i < MAX_BAKED_BLOCKS; i++) {
      await saveBakedMuralBlock({
        monthKey: '2026-12',
        blockId: `block-${i}`,
        signatureHash: `sig-${i}`,
        blob: sampleBlob,
        width: BAKED_BLOCK_WIDTH,
        height: BAKED_BLOCK_HEIGHT,
        updatedAt: (i + 1) * 100,
      })
    }
    expect(await db.mural_baked_blocks.count()).toBe(24)

    // Tocar block-0 (el más viejo inicialmente) para refrescar su timestamp LRU
    const touched = await getBakedMuralBlock('2026-12', 'block-0', 'sig-0', () => 99_000)
    expect(touched).not.toBeNull()
    // Asegurar que la escritura LRU asíncrona se asiente
    await db.mural_baked_blocks.update(buildBakedBlockKey('2026-12', 'block-0'), {
      updatedAt: 99_000,
    })

    // Insertar 3 bloques más (total 27 -> deben podarse los 3 menos recientes: block-1, block-2, block-3)
    for (let i = 24; i < 27; i++) {
      await saveBakedMuralBlock({
        monthKey: '2026-12',
        blockId: `block-${i}`,
        signatureHash: `sig-${i}`,
        blob: sampleBlob,
        width: BAKED_BLOCK_WIDTH,
        height: BAKED_BLOCK_HEIGHT,
        updatedAt: (i + 1) * 1000,
      })
    }

    expect(await db.mural_baked_blocks.count()).toBe(MAX_BAKED_BLOCKS)
    // block-0 sobrevive gracias a su lectura LRU reciente
    expect(await db.mural_baked_blocks.get(buildBakedBlockKey('2026-12', 'block-0'))).toBeDefined()
    // block-1, block-2, block-3 fueron podados
    expect(await db.mural_baked_blocks.get(buildBakedBlockKey('2026-12', 'block-1'))).toBeUndefined()
    expect(await db.mural_baked_blocks.get(buildBakedBlockKey('2026-12', 'block-2'))).toBeUndefined()
    expect(await db.mural_baked_blocks.get(buildBakedBlockKey('2026-12', 'block-3'))).toBeUndefined()

    const pruned = await pruneBakedMuralBlocks(20)
    expect(pruned).toBe(4)
    expect(await db.mural_baked_blocks.count()).toBe(20)
  })

  it('Fase 4: findCenteredMuralBlockIndex detecta el bloque cuyo centro vertical está más cerca del centro del viewport', () => {
    expect(findCenteredMuralBlockIndex([], 0, 800)).toBeNull()
    expect(findCenteredMuralBlockIndex([{ displayIndex: 0, top: 0, height: 0 }], 0, 800)).toBeNull()

    // Viewport: top=0, height=800 => centerY=400. Cada bloque mide 700px de alto.
    // 1. Bloque 0 centrado (centerY = 350 vs Bloque 1 centerY = 1070)
    expect(
      findCenteredMuralBlockIndex(
        [
          { displayIndex: 0, top: 0, height: 700 },
          { displayIndex: 1, top: 720, height: 700 },
          { displayIndex: 2, top: 1440, height: 700 },
        ],
        0,
        800
      )
    ).toBe(0)

    // 2. Scroll hacia abajo: Bloque 1 centrado (centerY = 390 vs Bloque 0 centerY = -330, Bloque 2 centerY = 1110)
    expect(
      findCenteredMuralBlockIndex(
        [
          { displayIndex: 0, top: -680, height: 700 },
          { displayIndex: 1, top: 40, height: 700 },
          { displayIndex: 2, top: 760, height: 700 },
        ],
        0,
        800
      )
    ).toBe(1)

    // 3. Scroll al fondo: Bloque 2 centrado (centerY = 430 vs Bloque 1 centerY = -290)
    expect(
      findCenteredMuralBlockIndex(
        [
          { displayIndex: 0, top: -1360, height: 700 },
          { displayIndex: 1, top: -640, height: 700 },
          { displayIndex: 2, top: 80, height: 700 },
        ],
        0,
        800
      )
    ).toBe(2)

    // 4. Empate exacto de distancia al centro: prioriza el índice menor
    expect(
      findCenteredMuralBlockIndex(
        [
          { displayIndex: 0, top: -100, height: 500 }, // centerY = 150 (dist 250)
          { displayIndex: 1, top: 400, height: 500 }, // centerY = 650 (dist 250)
        ],
        0,
        800
      )
    ).toBe(0)
  })

  it('Fase 4: renderMonthlyCollageCanvas exporta solo el bloque centrado en 1080×1920, firma en lote las fotos no cacheadas, respeta focalY/layoutPrefs y libera Canvas', async () => {
    const twentyPhotos = makePhotosNewestFirst(20)
    const blocks = partitionPhotosIntoMuralBlocks(twentyPhotos)
    expect(blocks).toHaveLength(2)
    const blockLatest = blocks[0]! // block-1 (fotos 11..20)
    const blockOlder = blocks[1]! // block-0 (fotos 1..10)

    const collage: MonthlyCollageItem = {
      id: '99999999-9999-4999-8999-999999999999',
      couple_id: '22222222-2222-4222-8222-222222222222',
      month_key: '2026-12',
      month_start_date: '2026-12-01',
      month_end_date: '2026-12-31',
      status: 'ready',
      media_key: null,
      highlights: [],
      photos: twentyPhotos.map((p) => ({
        id: p.id,
        media_key: p.mediaKey,
        logical_date: p.logicalDate!,
        source: 'mural_photo' as const,
      })),
      activities_count: 10,
      photos_count: 20,
      top_categories: [],
      is_unlocked: true,
      rendered_at: null,
      created_at: '2026-12-20T12:00:00.000Z',
    }

    // 4 fotos ya en Dexie, 6 sin cachear dentro de blockOlder -> 1 sola llamada batch a requestViewUrls con esas 6
    const cachedKeys = new Set(blockOlder.photos.slice(0, 4).map((p) => p.mediaKey))
    const getCachedCutout = vi.fn(async (mediaKey: string) =>
      cachedKeys.has(mediaKey) ? createFakeCutout(mediaKey, true) : null
    )
    const requestViewUrls = vi.fn(async (mediaKeys: string[]) => ({
      items: mediaKeys.map((key) => ({
        media_key: key,
        view_url: `https://signed.r2.local/${encodeURIComponent(key)}`,
      })),
    }))
    const receivedUrls = new Map<string, string | null | undefined>()
    const resolveCutout = vi.fn(async (mediaKey: string, knownSignedUrl?: string | null) => {
      receivedUrls.set(mediaKey, knownSignedUrl)
      // Hacer las 4 primeras sin silueta (backdrop) para comprobar focalY de retrato vertical
      const idx = blockOlder.photos.findIndex((p) => p.mediaKey === mediaKey)
      return createFakeCutout(mediaKey, idx >= 4)
    })

    const drawImageCalls: Array<unknown[]> = []
    const createMockExportCanvas = (failEncode = false) => {
      let width = COLLAGE_WIDTH
      let height = COLLAGE_HEIGHT
      let released = false
      const ctx = {
        ...createFake2dContext(),
        drawImage: (...args: unknown[]) => {
          drawImageCalls.push(args)
        },
      } as unknown as CanvasRenderingContext2D
      const target: ExportCanvasTarget = {
        get width() {
          return width
        },
        set width(v: number) {
          width = v
        },
        get height() {
          return height
        },
        set height(v: number) {
          height = v
        },
        getContext: () => ctx,
        encodePng: async () => {
          if (failEncode) throw new Error('Simulated PNG encode failure')
          return new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })
        },
        release() {
          width = 0
          height = 0
          released = true
        },
      }
      return { target, isReleased: () => released && width === 0 && height === 0 }
    }

    const portraitImg = {
      width: 900,
      height: 1600,
      naturalWidth: 900,
      naturalHeight: 1600,
    } as HTMLImageElement
    const loadImageFromBlob = vi.fn(async () => portraitImg)
    const loadLayoutPrefs = vi.fn(async () => ({
      shuffleSeed: 2,
      modeOverrides: {},
      positionOffsets: {
        [blockOlder.photos[5]!.mediaKey]: { dxPct: 6, dyPct: -4 },
      },
    }))

    const mockCanvas = createMockExportCanvas(false)
    const createCanvas = vi.fn((w: number, h: number) => {
      expect(w).toBe(COLLAGE_WIDTH)
      expect(h).toBe(COLLAGE_HEIGHT)
      return mockCanvas.target
    })

    const pngBlob = await renderMonthlyCollageCanvas(collage, {
      block: blockOlder,
      deps: {
        getCachedCutout,
        requestViewUrls,
        resolveCutout,
        loadImageFromBlob,
        createCanvas,
        loadLayoutPrefs,
      },
    })

    expect(pngBlob.type).toBe('image/png')
    expect(mockCanvas.isReleased()).toBe(true)
    // Carga prefs persistidas del bloque específico (block-0) desde Dexie cuando no se pasan explícitamente
    expect(loadLayoutPrefs).toHaveBeenCalledWith('2026-12', blockOlder.blockId)
    // Firma en lote ÚNICAMENTE las 6 fotos no cacheadas de blockOlder (0 firmas individuales)
    expect(requestViewUrls).toHaveBeenCalledTimes(1)
    expect(requestViewUrls).toHaveBeenCalledWith(
      blockOlder.photos.slice(4).map((p) => p.mediaKey)
    )
    // Solo resolvió las 10 fotos de blockOlder (ninguna de blockLatest)
    expect(resolveCutout).toHaveBeenCalledTimes(10)
    for (const p of blockLatest.photos) {
      expect(receivedUrls.has(p.mediaKey)).toBe(false)
    }
    for (const p of blockOlder.photos.slice(4)) {
      expect(receivedUrls.get(p.mediaKey)).toBe(
        `https://signed.r2.local/${encodeURIComponent(p.mediaKey)}`
      )
    }

    // Al menos una foto vertical en backdrop panorámico aplicó focalY superior (sy = (1600 - sh) * 0.24)
    const coverDraws = drawImageCalls.filter((args) => args.length === 9)
    expect(coverDraws.length).toBeGreaterThanOrEqual(4)
    const usedUpperFocal = coverDraws.some((args) => {
      const sy = Number(args[2])
      const sh = Number(args[4])
      return sh < 1600 && Math.abs(sy - (1600 - sh) * PORTRAIT_BACKDROP_FOCAL_Y) < 1
    })
    expect(usedUpperFocal).toBe(true)

    // Si falla la codificación PNG, el canvas igualmente se libera en finally
    const failingCanvas = createMockExportCanvas(true)
    await expect(
      renderMonthlyCollageCanvas(collage, {
        block: blockLatest,
        layoutPrefs: { shuffleSeed: 0, modeOverrides: {} },
        deps: {
          getCachedCutout: async (k) => createFakeCutout(k, true),
          requestViewUrls,
          resolveCutout: async (k) => createFakeCutout(k, true),
          loadImageFromBlob,
          createCanvas: () => failingCanvas.target,
        },
      })
    ).rejects.toThrow('Simulated PNG encode failure')
    expect(failingCanvas.isReleased()).toBe(true)
    // Con todas las fotos en caché Dexie para blockLatest, no se volvió a invocar requestViewUrls
    expect(requestViewUrls).toHaveBeenCalledTimes(1)
  })

  it('Fase 3 iOS: detecta fallback silencioso image/png de Safari en toBlob/convertToBlob(image/webp), cae a image/jpeg y auto-invalida bloques PNG previos en Dexie', async () => {
    // 1. Si el navegador soporta WebP real, lo devuelve sin invocar JPEG
    const webpCalls: Array<{ mime: string; quality: number }> = []
    const realWebp = await encodeCanvasWithWebPFallback(async (mime, quality) => {
      webpCalls.push({ mime, quality })
      return new Blob([new Uint8Array([82, 73, 70, 70])], { type: 'image/webp' })
    }, BAKED_BLOCK_WEBP_QUALITY)
    expect(realWebp?.type).toBe('image/webp')
    expect(webpCalls).toEqual([{ mime: 'image/webp', quality: BAKED_BLOCK_WEBP_QUALITY }])

    // 2. Caso exacto de iOS Safari: `image/webp` devuelve un Blob `image/png` (~2 MB) en vez de null
    const iosCalls: Array<{ mime: string; quality: number }> = []
    const iosFallback = await encodeCanvasWithWebPFallback(async (mime, quality) => {
      iosCalls.push({ mime, quality })
      if (mime === 'image/webp') {
        return new Blob([new Uint8Array(2048)], { type: 'image/png' })
      }
      return new Blob([new Uint8Array(256)], { type: 'image/jpeg' })
    }, BAKED_BLOCK_WEBP_QUALITY)
    expect(iosFallback?.type).toBe('image/jpeg')
    expect(iosFallback?.size).toBe(256)
    expect(iosCalls).toEqual([
      { mime: 'image/webp', quality: BAKED_BLOCK_WEBP_QUALITY },
      { mime: 'image/jpeg', quality: BAKED_BLOCK_JPEG_QUALITY },
    ])

    // 3. OffscreenCanvas prueba 1×1 una sola vez, detecta PNG silencioso de Safari y va directo a JPEG en 780×1300
    const originalOffscreen = globalThis.OffscreenCanvas
    const originalDocument = globalThis.document
    try {
      const convertCalls: Array<{ w: number; h: number; type?: string; quality?: number }> = []
      class FakeIosOffscreenCanvas {
        width: number
        height: number
        constructor(w: number, h: number) {
          this.width = w
          this.height = h
        }
        getContext() {
          return createFake2dContext()
        }
        async convertToBlob(opts?: { type?: string; quality?: number }) {
          convertCalls.push({ w: this.width, h: this.height, ...opts })
          if (opts?.type === 'image/webp') {
            return new Blob([new Uint8Array(1024)], { type: 'image/png' })
          }
          return new Blob([new Uint8Array(180)], { type: 'image/jpeg' })
        }
      }
      vi.stubGlobal('document', undefined)
      vi.stubGlobal('OffscreenCanvas', FakeIosOffscreenCanvas)

      const canvas = createDefaultBakeCanvas(BAKED_BLOCK_WIDTH, BAKED_BLOCK_HEIGHT)
      const encoded = await canvas.encodeWebP(BAKED_BLOCK_WEBP_QUALITY)
      canvas.release()

      expect(encoded?.type).toBe('image/jpeg')
      expect(encoded?.size).toBe(180)
      // Sonda única 1×1 para WebP y codificación directa a JPEG en el lienzo real 780×1300 (0 PNG desechable)
      expect(convertCalls).toEqual([
        { w: 1, h: 1, type: 'image/webp', quality: 0.8 },
        { w: BAKED_BLOCK_WIDTH, h: BAKED_BLOCK_HEIGHT, type: 'image/jpeg', quality: BAKED_BLOCK_JPEG_QUALITY },
      ])
    } finally {
      vi.stubGlobal('OffscreenCanvas', originalOffscreen)
      vi.stubGlobal('document', originalDocument)
    }

    // 4. Auto-saneamiento en Dexie: un bloque previo `image/png` se invalida, mientras `image/jpeg` y `image/webp` aciertan caché
    await saveBakedMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-png-legacy',
      signatureHash: 'sig-png',
      blob: new Blob([new Uint8Array(4096)], { type: 'image/png' }),
      width: BAKED_BLOCK_WIDTH,
      height: BAKED_BLOCK_HEIGHT,
      updatedAt: 1000,
    })
    await saveBakedMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-jpeg-ok',
      signatureHash: 'sig-jpeg',
      blob: new Blob([new Uint8Array(256)], { type: 'image/jpeg' }),
      width: BAKED_BLOCK_WIDTH,
      height: BAKED_BLOCK_HEIGHT,
      updatedAt: 1000,
    })

    expect(await getBakedMuralBlock('2026-12', 'block-png-legacy', 'sig-png')).toBeNull()
    const jpegHit = await getBakedMuralBlock('2026-12', 'block-jpeg-ok', 'sig-jpeg')
    expect(jpegHit).not.toBeNull()
    expect(jpegHit?.blob.type).toBe('image/jpeg')
  })

  it('Fase 3 iOS: baking progresivo en 2 fases emite preview estático inmediato antes de ONNX, prioriza frontales y libera todos los Canvas', async () => {
    const photos = makePhotosNewestFirst(6)
    const events: string[] = []
    const resolvedOrder: string[] = []
    const preloadedChecks: boolean[] = []
    const canvases: Array<ReturnType<typeof createMockBakeCanvas>> = []

    const fakeImg = {
      width: 600,
      height: 800,
      naturalWidth: 600,
      naturalHeight: 800,
    } as HTMLImageElement

    const fetchSourceBlob = vi.fn(async (mediaKey: string) => {
      events.push(`fetch:${mediaKey}`)
      return new Blob([`src-${mediaKey}`], { type: 'image/jpeg' })
    })

    const resolveCutout = vi.fn(
      async (mediaKey: string, _signedUrl?: string | null, preloadedBlob?: Blob) => {
        events.push(`onnx:${mediaKey}`)
        resolvedOrder.push(mediaKey)
        preloadedChecks.push(Boolean(preloadedBlob))
        return createFakeCutout(mediaKey, true)
      }
    )

    let previewDbCount = -1
    const onPreviewReady = vi.fn(() => {
      events.push('preview-ready')
    })

    const result = await bakeOrLoadMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-progressive',
      photos,
      layoutPrefs: { shuffleSeed: 0, modeOverrides: {} },
      surface: 'obsidian',
      cutoutPriority: 'low',
      onPreviewReady: (preview) => {
        onPreviewReady(preview)
        // En el instante del preview todavía no se ha ejecutado ninguna inferencia ONNX
        expect(resolveCutout).not.toHaveBeenCalled()
        void db.mural_baked_blocks.count().then((c) => {
          previewDbCount = c
        })
      },
      deps: {
        getCachedCutout: async () => null,
        fetchSourceBlob,
        resolveCutout,
        loadImageFromBlob: async () => fakeImg,
        createCanvas: () => {
          const mock = createMockBakeCanvas()
          canvases.push(mock)
          return mock.target
        },
        now: () => 5_000,
      },
    })

    expect(onPreviewReady).toHaveBeenCalledTimes(1)
    expect(fetchSourceBlob).toHaveBeenCalledTimes(6)
    expect(resolveCutout).toHaveBeenCalledTimes(6)
    // Todas las llamadas a resolveCutout reutilizaron el Blob ya descargado (0 descargas duplicadas)
    expect(preloadedChecks.every(Boolean)).toBe(true)
    // El preview se emitió ANTES de iniciar la primera inferencia ONNX
    expect(events.indexOf('preview-ready')).toBeLessThan(events.indexOf(`onnx:${resolvedOrder[0]!}`))
    // Para 6 fotos (4 backdrop + 2 foreground), las 2 frontales (índices 4 y 5) se procesan primero
    expect(resolvedOrder.slice(0, 2)).toEqual([photos[4]!.mediaKey, photos[5]!.mediaKey])
    // Ambos Canvas (preview y definitivo) fueron liberados en finally
    expect(canvases).toHaveLength(2)
    expect(canvases.every((c) => c.released())).toBe(true)
    // Solo el bloque definitivo se persistió en Dexie
    expect(result.fromCache).toBe(false)
    expect(previewDbCount).toBe(0)
    expect(await db.mural_baked_blocks.count()).toBe(1)
  })

  it('Fase 3 iOS: en dispositivo lento con useAdaptiveBudget=true, un bloque de 10 fotos solo recorta las 6 frontales, difiere las 4 de tapiz sin envenenar Dexie y queda estático en caché', async () => {
    const photos = makePhotosNewestFirst(10)
    const extractOutcome = vi.fn(async () => ({
      status: 'silhouette' as const,
      result: {
        blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }),
        width: 600,
        height: 800,
        coverage: 0.35,
        qualityScore: 0.88,
        touchesEdges: { top: false, right: false, bottom: false, left: false },
        durationMs: BAKED_BLOCK_SLOW_INFERENCE_MS + 2_500,
      },
    }))
    const slowProvider: SubjectCutoutProvider = {
      id: 'ios-slow-mock',
      extractSubjectCutout: vi.fn(),
      extractSubjectCutoutOutcome: extractOutcome,
    }
    setSubjectCutoutProvider(slowProvider)

    const fakeImg = {
      width: 600,
      height: 800,
      naturalWidth: 600,
      naturalHeight: 800,
    } as HTMLImageElement

    const previewSpy = vi.fn()
    const first = await bakeOrLoadMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-slow-10',
      photos,
      layoutPrefs: { shuffleSeed: 0, modeOverrides: {} },
      surface: 'obsidian',
      cutoutPriority: 'low',
      useAdaptiveBudget: true,
      onPreviewReady: previewSpy,
      deps: {
        fetchSourceBlob: async (k) => new Blob([`img-${k}`], { type: 'image/jpeg' }),
        loadImageFromBlob: async () => fakeImg,
        createCanvas: () => createMockBakeCanvas().target,
        now: () => 10_000,
      },
    })

    expect(previewSpy).toHaveBeenCalledTimes(1)
    expect(first.fromCache).toBe(false)
    // En un bloque de 10 fotos (4 backdrop + 6 foreground), solo corre ONNX en las 6 frontales
    expect(extractOutcome).toHaveBeenCalledTimes(6)
    // Las 4 fotos diferidas del tapiz NO envenenaron `db.subject_cutouts` con falsos paisajes
    expect(await db.subject_cutouts.count()).toBe(6)
    for (const backdropPhoto of photos.slice(0, 4)) {
      expect(await getCachedSubjectCutout(backdropPhoto.mediaKey)).toBeNull()
    }

    // Siguiente apertura: carga 100% estática desde `db.mural_baked_blocks` (0 ONNX, 0 red)
    extractOutcome.mockClear()
    const second = await bakeOrLoadMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-slow-10',
      photos,
      layoutPrefs: { shuffleSeed: 0, modeOverrides: {} },
      surface: 'obsidian',
      useAdaptiveBudget: true,
      deps: {
        loadImageFromBlob: async () => fakeImg,
        createCanvas: () => createMockBakeCanvas().target,
        now: () => 11_000,
      },
    })
    expect(second.fromCache).toBe(true)
    expect(extractOutcome).not.toHaveBeenCalled()
  })

  it('Fase 3 iOS polish: inFlightBakes re-emite latestPreview a nuevos suscriptores y sobrevive si el primer suscriptor aborta', async () => {
    const photos = makePhotosNewestFirst(4)
    const fakeImg = {
      width: 600,
      height: 800,
      naturalWidth: 600,
      naturalHeight: 800,
    } as HTMLImageElement

    let releaseFirstCutout!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseFirstCutout = resolve
    })

    const resolveCutout = vi.fn(async (mediaKey: string) => {
      await gate
      return createFakeCutout(mediaKey, true)
    })

    const controllerA = new AbortController()
    const controllerB = new AbortController()
    const previewA = vi.fn()
    const previewB = vi.fn()

    const flightA = bakeOrLoadMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-shared-flight',
      photos,
      layoutPrefs: { shuffleSeed: 0, modeOverrides: {} },
      surface: 'obsidian',
      signal: controllerA.signal,
      onPreviewReady: previewA,
      deps: {
        getCachedCutout: async () => null,
        fetchSourceBlob: async (k) => new Blob([`src-${k}`], { type: 'image/jpeg' }),
        resolveCutout,
        loadImageFromBlob: async () => fakeImg,
        createCanvas: () => createMockBakeCanvas().target,
        now: () => 20_000,
      },
    })

    // Esperar a que el preview rápido se haya emitido al suscriptor A
    await vi.waitFor(() => {
      expect(previewA).toHaveBeenCalledTimes(1)
    })

    // Suscriptor B se une al mismo vuelo en curso -> recibe `latestPreview` al instante
    const flightB = bakeOrLoadMuralBlock({
      monthKey: '2026-12',
      blockId: 'block-shared-flight',
      photos,
      layoutPrefs: { shuffleSeed: 0, modeOverrides: {} },
      surface: 'obsidian',
      signal: controllerB.signal,
      onPreviewReady: previewB,
      deps: {
        getCachedCutout: async () => null,
        fetchSourceBlob: async (k) => new Blob([`src-${k}`], { type: 'image/jpeg' }),
        resolveCutout,
        loadImageFromBlob: async () => fakeImg,
        createCanvas: () => createMockBakeCanvas().target,
        now: () => 20_000,
      },
    })

    await vi.waitFor(() => {
      expect(previewB).toHaveBeenCalledTimes(1)
    })

    // Suscriptor A aborta (ej. refetch / cambio de pestaña), pero suscriptor B sigue activo
    controllerA.abort()
    await expect(flightA).rejects.toThrow()

    // Liberar ONNX -> el vuelo compartido NO se abortó y completa limpio para suscriptor B
    releaseFirstCutout()
    const resB = await flightB
    expect(resB.fromCache).toBe(false)
    expect(resB.record.blockId).toBe('block-shared-flight')
    expect(await db.mural_baked_blocks.count()).toBe(1)
  })
})
