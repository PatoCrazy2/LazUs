import rawMetrics from './chromeAtlasMetrics.json'

export interface ChromeAtlasGlyph {
  x: number
  y: number
  w: number
  h: number
  baselineOffset: number
  accentAnchorX: number
}

export interface ChromeAtlasMetrics {
  version: number
  atlasWidth: number
  atlasHeight: number
  capHeight: number
  xHeight: number
  defaultTracking: number
  spaceAdvance: number
  glyphs: Record<string, ChromeAtlasGlyph>
}

export interface ComposedGlyphDraw {
  char: string
  glyph: ChromeAtlasGlyph
  dx: number
  dy: number
  dw: number
  dh: number
}

export interface ChromeWordLayout {
  text: string
  supported: boolean
  cssWidth: number
  cssHeight: number
  scale: number
  draws: ComposedGlyphDraw[]
}

export const CHROME_ATLAS_METRICS = rawMetrics as ChromeAtlasMetrics

interface ResolvedGlyphEntry {
  char: string
  glyph: ChromeAtlasGlyph
  diacritic?: {
    char: string
    glyph: ChromeAtlasGlyph
  }
}

function resolveCharacter(
  ch: string,
  glyphs: Record<string, ChromeAtlasGlyph>
): ResolvedGlyphEntry | 'space' | null {
  if (ch === ' ') return 'space'

  // Normalize straight apostrophe to studio chrome apostrophe
  const lookup = ch === "'" ? '’' : ch
  if (glyphs[lookup]) {
    return { char: lookup, glyph: glyphs[lookup] }
  }

  // Decompose accented uppercase/Latin letters (Á, É, Í, Ó, Ú, Ü, etc.) using native 3D diacritics
  const nfd = lookup.normalize('NFD')
  if (nfd.length >= 2) {
    const baseChar = nfd[0]
    const mark = nfd[1]
    const baseGlyph = glyphs[baseChar]
    if (!baseGlyph) return null

    if (mark === '\u0301' || mark === '\u0300') {
      const acuteGlyph = glyphs['´']
      if (acuteGlyph) {
        return {
          char: baseChar,
          glyph: baseGlyph,
          diacritic: { char: '´', glyph: acuteGlyph },
        }
      }
    } else if (mark === '\u0308') {
      const diaeresisGlyph = glyphs['¨']
      if (diaeresisGlyph) {
        return {
          char: baseChar,
          glyph: baseGlyph,
          diacritic: { char: '¨', glyph: diaeresisGlyph },
        }
      }
    }
    return { char: baseChar, glyph: baseGlyph }
  }

  return null
}

function computeTargetCapCss(text: string, maxHeightCss?: number): number {
  const len = Array.from(text).length
  const baseCap = len <= 4 ? 76 : len <= 6 ? 70 : len <= 8 ? 62 : len <= 10 ? 54 : 46
  if (!maxHeightCss) return baseCap
  return Math.min(baseCap, maxHeightCss * 0.72)
}

/**
 * Computes exact Retina layout coordinates for rendering a name with the native
 * LazUs 3D Liquid Chrome WebP Atlas. Supports all Spanish characters (`Ñ`, `ñ`,
 * native `á é í ó ú ü`, composed `Á É Í Ó Ú Ü`), digits, and punctuation, while
 * returning `supported: false` cleanly for unsupported non-Latin scripts/emojis.
 */
export function composeChromeWordLayout(
  rawText: string,
  maxContainerWidthCss: number,
  maxHeightCss?: number
): ChromeWordLayout {
  const text = rawText.trim() || 'Amor'
  const metrics = CHROME_ATLAS_METRICS
  const chars = Array.from(text)
  const resolved: Array<ResolvedGlyphEntry | 'space'> = []

  for (const ch of chars) {
    const entry = resolveCharacter(ch, metrics.glyphs)
    if (!entry) {
      return {
        text,
        supported: false,
        cssWidth: 0,
        cssHeight: 0,
        scale: 1,
        draws: [],
      }
    }
    resolved.push(entry)
  }

  // First pass in atlas coordinate units to measure exact raw width & vertical ink bounds
  let rawCursorX = 0
  let rawMinX = Infinity
  let rawMaxX = -Infinity
  let rawMinY = Infinity
  let rawMaxY = -Infinity

  interface RawPlacement {
    char: string
    glyph: ChromeAtlasGlyph
    x: number
    y: number
  }
  const rawPlacements: RawPlacement[] = []

  for (let i = 0; i < resolved.length; i++) {
    const item = resolved[i]
    if (item === 'space') {
      rawCursorX += metrics.spaceAdvance
      continue
    }

    const { glyph, char, diacritic } = item
    const gx = rawCursorX
    // Baseline sits at y = 0; glyphs extend upward by (h - baselineOffset) and downward by baselineOffset
    const gy = -(glyph.h - glyph.baselineOffset)

    rawPlacements.push({ char, glyph, x: gx, y: gy })
    if (gx < rawMinX) rawMinX = gx
    if (gx + glyph.w > rawMaxX) rawMaxX = gx + glyph.w
    if (gy < rawMinY) rawMinY = gy
    if (gy + glyph.h > rawMaxY) rawMaxY = gy + glyph.h

    if (diacritic) {
      const dg = diacritic.glyph
      const dx = gx + glyph.accentAnchorX - dg.w * 0.45
      const dy = gy - dg.h * 0.92
      rawPlacements.push({ char: diacritic.char, glyph: dg, x: dx, y: dy })
      if (dx < rawMinX) rawMinX = dx
      if (dx + dg.w > rawMaxX) rawMaxX = dx + dg.w
      if (dy < rawMinY) rawMinY = dy
      if (dy + dg.h > rawMaxY) rawMaxY = dy + dg.h
    }

    const hasNextNonSpace = i + 1 < resolved.length && resolved[i + 1] !== 'space'
    rawCursorX += glyph.w + (hasNextNonSpace ? metrics.defaultTracking : 0)
  }

  if (!Number.isFinite(rawMinX) || rawPlacements.length === 0) {
    return {
      text,
      supported: false,
      cssWidth: 0,
      cssHeight: 0,
      scale: 1,
      draws: [],
    }
  }

  const rawWidth = Math.max(1, rawMaxX - rawMinX)
  const rawHeight = Math.max(1, rawMaxY - rawMinY)

  const padX = 10
  const padTop = 8
  const padBottom = 16
  const safeMaxW = Math.max(180, Math.min(maxContainerWidthCss, 390)) - padX * 2

  const targetCapCss = computeTargetCapCss(text, maxHeightCss)
  let scale = targetCapCss / metrics.capHeight

  if (rawWidth * scale > safeMaxW) {
    scale = safeMaxW / rawWidth
  }
  if (maxHeightCss && rawHeight * scale + padTop + padBottom > maxHeightCss) {
    scale = Math.max(0.18, (maxHeightCss - padTop - padBottom) / rawHeight)
  }

  const cssWidth = Math.ceil(rawWidth * scale + padX * 2)
  const cssHeight = Math.ceil(rawHeight * scale + padTop + padBottom)

  const draws: ComposedGlyphDraw[] = rawPlacements.map((p) => ({
    char: p.char,
    glyph: p.glyph,
    dx: (p.x - rawMinX) * scale + padX,
    dy: (p.y - rawMinY) * scale + padTop,
    dw: p.glyph.w * scale,
    dh: p.glyph.h * scale,
  }))

  return {
    text,
    supported: true,
    cssWidth,
    cssHeight,
    scale,
    draws,
  }
}

// ---------------------------------------------------------------------------
// Module-level Atlas Image Preloader (0ms decode stall on T_POP!)
// ---------------------------------------------------------------------------

let cachedAtlasImg: HTMLImageElement | null = null
let cachedAtlasSrc = ''

export function preloadChromeAtlasImage(atlasSrc: string): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null
  if (cachedAtlasImg && cachedAtlasSrc === atlasSrc) return cachedAtlasImg

  cachedAtlasSrc = atlasSrc
  const img = new Image()
  img.decoding = 'async'
  img.src = atlasSrc
  if (typeof img.decode === 'function') {
    void img.decode().catch(() => {
      // Ignore decode cancellation/errors; onload handles readiness cleanly
    })
  }
  cachedAtlasImg = img
  return img
}
