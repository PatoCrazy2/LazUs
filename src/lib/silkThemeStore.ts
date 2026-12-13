export type SilkThemeId = 'rose' | 'steel_blue' | 'titanium' | 'lavender' | 'champagne'

export type RgbTuple = readonly [number, number, number]

export interface SilkThemePalette {
  id: SilkThemeId
  label: string
  /** 4 shader stops from deepest fold valley (c0) to pearlescent crest (c3) */
  c0: RgbTuple
  c1: RgbTuple
  c2: RgbTuple
  c3: RgbTuple
  /** CSS variables synced to :root */
  brandPink: string
  brandMagenta: string
  brandBlush: string
  themeColor: string
  /** CSS gradient for the minimalist orb swatch */
  swatchGradient: string
  /** CSS fallback backdrop when WebGL is unavailable or reduced-motion is enabled */
  fallbackBackground: string
}

export const SILK_THEMES: readonly SilkThemePalette[] = [
  {
    id: 'rose',
    label: 'Rosa Seda',
    c0: [0.845, 0.135, 0.545],
    c1: [0.985, 0.295, 0.675],
    c2: [1.0, 0.625, 0.835],
    c3: [1.0, 0.865, 0.945],
    brandPink: '#ff62b0',
    brandMagenta: '#ff2e93',
    brandBlush: '#ffe4f2',
    themeColor: '#F45EB3',
    swatchGradient: 'radial-gradient(circle at 30% 25%, #FFDDF1 0%, #FF62B0 48%, #D7228B 100%)',
    fallbackBackground:
      'radial-gradient(75% 60% at 22% 24%, rgba(255, 242, 250, 0.92) 0%, rgba(255, 186, 226, 0.68) 46%, rgba(244, 89, 177, 0) 100%), radial-gradient(70% 58% at 82% 72%, rgba(255, 232, 246, 0.88) 0%, rgba(255, 146, 208, 0.58) 52%, rgba(244, 89, 177, 0) 100%), linear-gradient(145deg, #FF9ED6 0%, #F45EB3 52%, #FFB8E2 100%)',
  },
  {
    id: 'steel_blue',
    label: 'Azul Metálico',
    c0: [0.135, 0.295, 0.645],
    c1: [0.275, 0.525, 0.865],
    c2: [0.635, 0.805, 0.975],
    c3: [0.885, 0.945, 0.998],
    brandPink: '#5b9cf6',
    brandMagenta: '#2563eb',
    brandBlush: '#e0efff',
    themeColor: '#4686DD',
    swatchGradient: 'radial-gradient(circle at 30% 25%, #E2F1FF 0%, #5B9CF6 48%, #224BA4 100%)',
    fallbackBackground:
      'radial-gradient(75% 60% at 22% 24%, rgba(235, 246, 255, 0.92) 0%, rgba(162, 205, 249, 0.68) 46%, rgba(37, 99, 235, 0) 100%), radial-gradient(70% 58% at 82% 72%, rgba(226, 241, 255, 0.88) 0%, rgba(91, 156, 246, 0.55) 52%, rgba(37, 99, 235, 0) 100%), linear-gradient(145deg, #9EC9FA 0%, #4686DD 52%, #BBD9FC 100%)',
  },
  {
    id: 'titanium',
    label: 'Plata Titanio',
    c0: [0.325, 0.365, 0.445],
    c1: [0.535, 0.585, 0.675],
    c2: [0.785, 0.825, 0.885],
    c3: [0.935, 0.955, 0.98],
    brandPink: '#64748b',
    brandMagenta: '#334155',
    brandBlush: '#e8eef5',
    themeColor: '#8895AC',
    swatchGradient: 'radial-gradient(circle at 30% 25%, #F8FAFC 0%, #94A3B8 50%, #475569 100%)',
    fallbackBackground:
      'radial-gradient(75% 60% at 22% 24%, rgba(248, 250, 252, 0.94) 0%, rgba(203, 213, 225, 0.72) 46%, rgba(100, 116, 139, 0) 100%), radial-gradient(70% 58% at 82% 72%, rgba(241, 245, 249, 0.88) 0%, rgba(148, 163, 184, 0.52) 52%, rgba(100, 116, 139, 0) 100%), linear-gradient(145deg, #CBD5E1 0%, #8895AC 52%, #DCE3EE 100%)',
  },
  {
    id: 'lavender',
    label: 'Lavanda Perlado',
    c0: [0.455, 0.205, 0.725],
    c1: [0.665, 0.415, 0.925],
    c2: [0.835, 0.715, 0.985],
    c3: [0.945, 0.895, 0.998],
    brandPink: '#a855f7',
    brandMagenta: '#7c3aed',
    brandBlush: '#f1e6ff',
    themeColor: '#AA6AEC',
    swatchGradient: 'radial-gradient(circle at 30% 25%, #F1E4FF 0%, #AA6AEC 48%, #7434B9 100%)',
    fallbackBackground:
      'radial-gradient(75% 60% at 22% 24%, rgba(246, 238, 255, 0.92) 0%, rgba(213, 182, 251, 0.68) 46%, rgba(124, 58, 237, 0) 100%), radial-gradient(70% 58% at 82% 72%, rgba(241, 228, 255, 0.88) 0%, rgba(170, 106, 236, 0.55) 52%, rgba(124, 58, 237, 0) 100%), linear-gradient(145deg, #D5B6FB 0%, #AA6AEC 52%, #E2CCFD 100%)',
  },
  {
    id: 'champagne',
    label: 'Champagne',
    c0: [0.765, 0.375, 0.345],
    c1: [0.935, 0.575, 0.485],
    c2: [0.985, 0.785, 0.695],
    c3: [0.998, 0.925, 0.885],
    brandPink: '#f08a6c',
    brandMagenta: '#d95d43',
    brandBlush: '#ffece4',
    themeColor: '#EE937C',
    swatchGradient: 'radial-gradient(circle at 30% 25%, #FFECE2 0%, #EE937C 48%, #C36058 100%)',
    fallbackBackground:
      'radial-gradient(75% 60% at 22% 24%, rgba(255, 245, 240, 0.92) 0%, rgba(251, 200, 177, 0.68) 46%, rgba(217, 93, 67, 0) 100%), radial-gradient(70% 58% at 82% 72%, rgba(255, 236, 226, 0.88) 0%, rgba(238, 147, 124, 0.55) 52%, rgba(217, 93, 67, 0) 100%), linear-gradient(145deg, #FBC8B1 0%, #EE937C 52%, #FCD8C7 100%)',
  },
] as const

const STORAGE_KEY = 'lazus_silk_theme'

const THEME_MAP = new Map<SilkThemeId, SilkThemePalette>(
  SILK_THEMES.map((theme) => [theme.id, theme])
)

export function getSilkThemeById(id: SilkThemeId): SilkThemePalette {
  return THEME_MAP.get(id) ?? SILK_THEMES[0]
}

function readStoredThemeId(): SilkThemeId {
  try {
    if (typeof localStorage === 'undefined') return 'rose'
    const stored = localStorage.getItem(STORAGE_KEY) as SilkThemeId | null
    return stored && THEME_MAP.has(stored) ? stored : 'rose'
  } catch {
    return 'rose'
  }
}

function tupleToCssRgbSpace(tuple: RgbTuple, scale = 1): string {
  const r = Math.min(255, Math.max(0, Math.round(tuple[0] * 255 * scale)))
  const g = Math.min(255, Math.max(0, Math.round(tuple[1] * 255 * scale)))
  const b = Math.min(255, Math.max(0, Math.round(tuple[2] * 255 * scale)))
  return `${r} ${g} ${b}`
}

function hexToCssRgbSpace(hex: string): string {
  const cleaned = hex.replace('#', '')
  if (cleaned.length !== 6) return '255 46 147'
  const r = Number.parseInt(cleaned.slice(0, 2), 16)
  const g = Number.parseInt(cleaned.slice(2, 4), 16)
  const b = Number.parseInt(cleaned.slice(4, 6), 16)
  if ([r, g, b].some((n) => Number.isNaN(n))) return '255 46 147'
  return `${r} ${g} ${b}`
}

export interface SilkCssRgbTokens {
  shadowRgb: string
  accentRgb: string
  tintRgb: string
  magentaRgb: string
}

export function deriveSilkCssRgbTokens(palette: SilkThemePalette): SilkCssRgbTokens {
  return {
    shadowRgb: tupleToCssRgbSpace(palette.c0, 0.66),
    accentRgb: tupleToCssRgbSpace(palette.c2, 1),
    tintRgb: tupleToCssRgbSpace(palette.c3, 1),
    magentaRgb: hexToCssRgbSpace(palette.brandMagenta),
  }
}

function applyThemeToDocument(palette: SilkThemePalette): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const tokens = deriveSilkCssRgbTokens(palette)
  root.style.setProperty('--brand-pink', palette.brandPink)
  root.style.setProperty('--brand-magenta', palette.brandMagenta)
  root.style.setProperty('--brand-blush', palette.brandBlush)
  root.style.setProperty('--silk-bg-base', palette.themeColor)
  root.style.setProperty('--silk-shadow-rgb', tokens.shadowRgb)
  root.style.setProperty('--silk-accent-rgb', tokens.accentRgb)
  root.style.setProperty('--silk-tint-rgb', tokens.tintRgb)
  root.style.setProperty('--silk-magenta-rgb', tokens.magentaRgb)

  const themeMeta = document.querySelector('meta[name="theme-color"]')
  if (themeMeta) {
    themeMeta.setAttribute('content', palette.themeColor)
  }
}

let currentThemeId: SilkThemeId = readStoredThemeId()
const listeners = new Set<() => void>()

if (typeof document !== 'undefined') {
  applyThemeToDocument(getSilkThemeById(currentThemeId))
}

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

export const silkThemeStore = {
  getThemeId(): SilkThemeId {
    return currentThemeId
  },

  getPalette(): SilkThemePalette {
    return getSilkThemeById(currentThemeId)
  },

  setThemeId(nextId: SilkThemeId): void {
    if (!THEME_MAP.has(nextId) || nextId === currentThemeId) return
    currentThemeId = nextId
    applyThemeToDocument(getSilkThemeById(nextId))
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, nextId)
      }
    } catch {
      // Ignorar si localStorage está restringido
    }
    emit()
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

/**
 * Mutable 12-float buffer (4 RGB stops) for smooth frame-by-frame WebGL palette crossfading.
 */
export function createMutableSilkColors(palette: SilkThemePalette): Float32Array {
  return new Float32Array([
    palette.c0[0],
    palette.c0[1],
    palette.c0[2],
    palette.c1[0],
    palette.c1[1],
    palette.c1[2],
    palette.c2[0],
    palette.c2[1],
    palette.c2[2],
    palette.c3[0],
    palette.c3[1],
    palette.c3[2],
  ])
}

export function stepSilkColors(
  current: Float32Array,
  target: SilkThemePalette,
  factor = 0.12
): void {
  const stops = [target.c0, target.c1, target.c2, target.c3]
  for (let i = 0; i < 4; i++) {
    const base = i * 3
    for (let c = 0; c < 3; c++) {
      const diff = stops[i][c] - current[base + c]
      current[base + c] = Math.abs(diff) < 0.0008 ? stops[i][c] : current[base + c] + diff * factor
    }
  }
}
