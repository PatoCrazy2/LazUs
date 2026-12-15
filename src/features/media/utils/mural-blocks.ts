import { MAX_PHOTOS_PER_MURAL_BLOCK, type MonthlyWallLayoutPrefs } from './yope-layout'

export interface MonthlyYopePhotoItem {
  id: string
  mediaKey: string
  dateLabel: string
  /** Fecha lógica YYYY-MM-DD (opcional; usada para etiquetas exactas de rango de fechas) */
  logicalDate?: string
}

export const MIN_MURAL_BLOCK_SIZE = 8
export const MAX_MURAL_BLOCK_SIZE = MAX_PHOTOS_PER_MURAL_BLOCK
export const DEFAULT_MURAL_BLOCK_SIZE = MAX_PHOTOS_PER_MURAL_BLOCK
export const MAX_ACTIVE_MURAL_BLOCKS = 3
export const MURAL_BLOCK_BAKE_VERSION = 'v1'

export type MuralBlockSurface = 'obsidian' | 'light'

export interface MuralBlock {
  /** ID estable vinculado al índice cronológico desde las fotos más antiguas (`block-0`, `block-1`, ...) */
  blockId: string
  /** Índice cronológico ascendente (0 = primer bloque del mes / más antiguo) */
  chronologicalIndex: number
  /** Índice visual descendente (0 = bloque más reciente arriba, 1..N = bloques anteriores abajo) */
  displayIndex: number
  /** True solo para el bloque más reciente (displayIndex === 0), siempre vivo/editable */
  isLatest: boolean
  /** Etiqueta automática del rango de fechas de las fotos contenidas (ej. "10 – 14 Dic") */
  dateRangeLabel: string
  /** Fotos del bloque ordenadas de la más reciente a la más antigua */
  photos: MonthlyYopePhotoItem[]
  /** Firma determinista basada únicamente en las claves de fotos del bloque */
  photosSignature: string
}

export interface PartitionMuralBlocksOptions {
  /** Tamaño fijo objetivo por bloque (acotado entre 8 y 10 fotos; default 10) */
  blockSize?: number
}

export interface MuralBlockSignatureOptions {
  surface?: MuralBlockSurface
  themeId?: string
  bakeVersion?: string
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const SHORT_DATE_LABEL_PATTERN = /^(\d{1,2})\s+([a-zA-ZáéíóúñÁÉÍÓÚÑ]+)\.?$/

function capitalizeWord(word: string): string {
  const trimmed = word.trim()
  if (!trimmed) return ''
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase()
}

function formatMonthShortEs(year: number, month: number): string {
  const dt = new Date(Date.UTC(year, month - 1, 1))
  const raw = new Intl.DateTimeFormat('es-MX', {
    month: 'short',
    timeZone: 'UTC',
  })
    .format(dt)
    .replace(/\./g, '')
    .trim()
  return capitalizeWord(raw)
}

function parseIsoDateParts(iso: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE_PATTERN.exec(iso.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null
  return { year, month, day }
}

/**
 * Genera la etiqueta compacta del rango de fechas real de un bloque del mural
 * (ej. "10 – 14 Dic", "28 Nov – 2 Dic" o "14 Dic").
 */
export function formatMuralBlockDateRange(photos: readonly MonthlyYopePhotoItem[]): string {
  if (photos.length === 0) return ''

  const validIsoDates = photos
    .map((p) => p.logicalDate?.trim() ?? '')
    .filter((d) => ISO_DATE_PATTERN.test(d))
    .sort()

  if (validIsoDates.length > 0) {
    const first = parseIsoDateParts(validIsoDates[0]!)
    const last = parseIsoDateParts(validIsoDates[validIsoDates.length - 1]!)
    if (first && last) {
      const firstMonth = formatMonthShortEs(first.year, first.month)
      const lastMonth = formatMonthShortEs(last.year, last.month)

      if (first.year === last.year && first.month === last.month) {
        if (first.day === last.day) {
          return `${first.day} ${firstMonth}`
        }
        return `${first.day} – ${last.day} ${firstMonth}`
      }
      if (first.year === last.year) {
        return `${first.day} ${firstMonth} – ${last.day} ${lastMonth}`
      }
      return `${first.day} ${firstMonth} ${first.year} – ${last.day} ${lastMonth} ${last.year}`
    }
  }

  // Fallback cuando el llamador solo provee `dateLabel` (ej. "10 dic", "14 dic")
  const rawLabels = photos.map((p) => p.dateLabel.trim()).filter(Boolean)
  if (rawLabels.length === 0) return ''

  const parsedLabels = rawLabels.map((label) => {
    const m = SHORT_DATE_LABEL_PATTERN.exec(label)
    if (!m) return null
    return {
      day: Number(m[1]),
      monthKey: m[2]!.toLowerCase(),
      monthLabel: capitalizeWord(m[2]!),
    }
  })

  if (parsedLabels.every((item) => item !== null)) {
    const nonNull = parsedLabels as Array<{ day: number; monthKey: string; monthLabel: string }>
    const uniqueMonths = new Set(nonNull.map((item) => item.monthKey))
    if (uniqueMonths.size === 1) {
      const days = nonNull.map((item) => item.day)
      const minDay = Math.min(...days)
      const maxDay = Math.max(...days)
      const monthLabel = nonNull[0]!.monthLabel
      return minDay === maxDay ? `${minDay} ${monthLabel}` : `${minDay} – ${maxDay} ${monthLabel}`
    }
    const oldest = nonNull[nonNull.length - 1]!
    const newest = nonNull[0]!
    return `${oldest.day} ${oldest.monthLabel} – ${newest.day} ${newest.monthLabel}`
  }

  const oldestLabel = rawLabels[rawLabels.length - 1]!
  const newestLabel = rawLabels[0]!
  return oldestLabel === newestLabel ? oldestLabel : `${oldestLabel} – ${newestLabel}`
}

function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function hash64Hex(input: string): string {
  const h1 = fnv1a32(input, 0x811c9dc5).toString(16).padStart(8, '0')
  const h2 = fnv1a32(input, 0x9e3779b1).toString(16).padStart(8, '0')
  return `${h1}${h2}`
}

function canonicalizeLayoutPrefs(prefs?: MonthlyWallLayoutPrefs | null): string {
  if (!prefs) return 's:0'

  const shuffleSeed = Number.isFinite(prefs.shuffleSeed) ? prefs.shuffleSeed : 0
  const modeEntries = Object.entries(prefs.modeOverrides ?? {})
    .filter(([, mode]) => mode === 'silhouette' || mode === 'full')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)

  const offsetEntries = Object.entries(prefs.positionOffsets ?? {})
    .filter(([, offset]) => Boolean(offset) && Number.isFinite(offset.dxPct) && Number.isFinite(offset.dyPct))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v.dxPct.toFixed(2)},${v.dyPct.toFixed(2)}`)

  const zEntries = Object.entries(prefs.zOrderOverrides ?? {})
    .filter(([, rank]) => typeof rank === 'number' && Number.isFinite(rank) && rank > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${Math.round(v)}`)

  const scaleEntries = Object.entries(prefs.scaleOverrides ?? {})
    .filter(([, scale]) => typeof scale === 'number' && Number.isFinite(scale) && scale !== 1)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v.toFixed(3)}`)

  const parts = [`s:${shuffleSeed}`]
  if (modeEntries.length > 0) parts.push(`m:${modeEntries.join(',')}`)
  if (offsetEntries.length > 0) parts.push(`p:${offsetEntries.join(',')}`)
  if (zEntries.length > 0) parts.push(`z:${zEntries.join(',')}`)
  if (scaleEntries.length > 0) parts.push(`sc:${scaleEntries.join(',')}`)
  return parts.join('|')
}

export function computePhotosSignature(
  photos: readonly Pick<MonthlyYopePhotoItem, 'mediaKey'>[]
): string {
  return hash64Hex(photos.map((p) => p.mediaKey).join('\n'))
}

/**
 * Calcula una firma determinista combinando las claves de fotos del bloque,
 * sus preferencias de layout (`shuffleSeed`, `modeOverrides`, `positionOffsets`,
 * `zOrderOverrides`, `scaleOverrides`) y la superficie/tema visual.
 * Sirve para invalidar y re-hornear WebP en Dexie únicamente cuando algo cambia.
 */
export function computeMuralBlockSignatureHash(
  photos: readonly Pick<MonthlyYopePhotoItem, 'mediaKey'>[],
  prefs?: MonthlyWallLayoutPrefs | null,
  options?: MuralBlockSignatureOptions
): string {
  const version = options?.bakeVersion ?? MURAL_BLOCK_BAKE_VERSION
  const surface = options?.surface ?? 'obsidian'
  const themeId = options?.themeId ?? 'rose'
  const photoKeys = photos.map((p) => p.mediaKey).join('\n')
  const canonicalPrefs = canonicalizeLayoutPrefs(prefs)
  return hash64Hex(`${version}|${surface}|${themeId}|${photoKeys}||${canonicalPrefs}`)
}

/**
 * Particiona todas las fotos de un mes (ordenadas de más reciente a más antigua)
 * en bloques fijos cronológicos de 8–10 fotos (por defecto 10), devolviendo los bloques
 * del más reciente arriba (`displayIndex = 0`) hacia los más antiguos abajo (`displayIndex = N-1`).
 *
 * Al agrupar desde las fotos más antiguas hacia adelante, agregar fotos nuevas durante el mes
 * NUNCA altera el `blockId` ni el contenido de los bloques anteriores ya horneados en Dexie.
 */
export function partitionPhotosIntoMuralBlocks(
  photos: readonly MonthlyYopePhotoItem[],
  options?: PartitionMuralBlocksOptions
): MuralBlock[] {
  if (photos.length === 0) return []

  const requestedSize = options?.blockSize ?? DEFAULT_MURAL_BLOCK_SIZE
  const blockSize = Math.max(
    MIN_MURAL_BLOCK_SIZE,
    Math.min(MAX_MURAL_BLOCK_SIZE, Math.floor(requestedSize))
  )

  // Agrupar desde la foto más antigua hacia la más reciente para preservar estabilidad de bloques cerrados
  const oldestFirst = [...photos].reverse()
  const chronologicalChunks: Array<{
    chronologicalIndex: number
    photos: MonthlyYopePhotoItem[]
  }> = []

  for (let start = 0, chunkIdx = 0; start < oldestFirst.length; start += blockSize, chunkIdx++) {
    const chunkOldestFirst = oldestFirst.slice(start, start + blockSize)
    // Restaurar orden más reciente primero dentro del bloque
    const chunkNewestFirst = [...chunkOldestFirst].reverse()
    chronologicalChunks.push({
      chronologicalIndex: chunkIdx,
      photos: chunkNewestFirst,
    })
  }

  // Orden visual final: bloque más reciente arriba (displayIndex = 0), más antiguos abajo
  const newestBlockFirst = [...chronologicalChunks].reverse()
  return newestBlockFirst.map((chunk, displayIndex) => ({
    blockId: `block-${chunk.chronologicalIndex}`,
    chronologicalIndex: chunk.chronologicalIndex,
    displayIndex,
    isLatest: displayIndex === 0,
    dateRangeLabel: formatMuralBlockDateRange(chunk.photos),
    photos: chunk.photos,
    photosSignature: computePhotosSignature(chunk.photos),
  }))
}

export interface MuralBlockRectLike {
  displayIndex: number
  top: number
  height: number
}

/**
 * Calcula qué bloque del mural tiene su centro vertical (`top + height / 2`)
 * más cercano al centro vertical del viewport (`viewportTop + viewportHeight / 2`).
 * Se usa tanto en scroll pasivo (vía `rAF`) como en verificación síncrona al pulsar Compartir.
 */
export function findCenteredMuralBlockIndex(
  blockRects: readonly MuralBlockRectLike[],
  viewportTop: number,
  viewportHeight: number
): number | null {
  if (blockRects.length === 0 || !Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return null
  }

  const viewportCenterY = viewportTop + viewportHeight / 2
  let bestIndex: number | null = null
  let bestDistance = Number.POSITIVE_INFINITY

  for (const item of blockRects) {
    if (!Number.isFinite(item.top) || !Number.isFinite(item.height) || item.height <= 0) {
      continue
    }
    const blockCenterY = item.top + item.height / 2
    const distance = Math.abs(blockCenterY - viewportCenterY)
    if (
      distance < bestDistance - 0.5 ||
      (Math.abs(distance - bestDistance) <= 0.5 &&
        (bestIndex === null || item.displayIndex < bestIndex))
    ) {
      bestDistance = distance
      bestIndex = item.displayIndex
    }
  }

  return bestIndex
}

/**
 * Ventana deslizante de virtualización por viewport ($O(1)$ RAM):
 * mantiene activos como máximo `maxActive` bloques (por defecto 3: bloque visible + 1 arriba + 1 abajo).
 * Los bloques fuera de esta ventana revocan sus ObjectURL y renderizan placeholder de altura exacta.
 */
export function computeActiveMuralBlockIndices(
  totalBlocks: number,
  anchorIndex: number,
  maxActive: number = MAX_ACTIVE_MURAL_BLOCKS
): number[] {
  if (totalBlocks <= 0 || maxActive <= 0) return []

  const clampedAnchor = Math.max(0, Math.min(totalBlocks - 1, Math.floor(anchorIndex)))
  const radius = Math.floor((maxActive - 1) / 2)
  const start = Math.max(0, clampedAnchor - radius)
  const end = Math.min(totalBlocks - 1, clampedAnchor + radius)

  const indices: number[] = []
  for (let i = start; i <= end && indices.length < maxActive; i++) {
    indices.push(i)
  }
  return indices
}
