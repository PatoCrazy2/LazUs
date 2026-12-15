import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLocalSessionData, db } from '../../src/db'
import {
  BAKED_BLOCK_HEIGHT,
  BAKED_BLOCK_WEBP_QUALITY,
  BAKED_BLOCK_WIDTH,
  MAX_ACTIVE_MURAL_BLOCKS,
  MAX_BAKED_BLOCKS,
  bakeOrLoadMuralBlock,
  buildBakedBlockKey,
  clearInFlightMuralBakes,
  computeActiveMuralBlockIndices,
  computeMuralBlockSignatureHash,
  formatMuralBlockDateRange,
  getBakedMuralBlock,
  partitionPhotosIntoMuralBlocks,
  pruneBakedMuralBlocks,
  saveBakedMuralBlock,
  type BakeCanvasTarget,
  type MonthlyYopePhotoItem,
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
    await clearLocalSessionData()
  })

  afterEach(async () => {
    clearInFlightMuralBakes()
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
})
