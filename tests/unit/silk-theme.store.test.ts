import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SILK_THEMES,
  deriveSilkCssRgbTokens,
  getSilkThemeById,
  silkThemeStore,
} from '../../src/lib/silkThemeStore'

const RGB_TRIPLET_RE = /^\d{1,3} \d{1,3} \d{1,3}$/

function assertValidTriplet(value: string) {
  expect(value).toMatch(RGB_TRIPLET_RE)
  const parts = value.split(' ').map(Number)
  for (const channel of parts) {
    expect(channel).toBeGreaterThanOrEqual(0)
    expect(channel).toBeLessThanOrEqual(255)
  }
}

describe('silkThemeStore — Tokens RGB dinámicos para Liquid Glass', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    silkThemeStore.setThemeId('rose')
  })

  it('deriveSilkCssRgbTokens genera tripletas RGB válidas (0-255) para las 5 paletas', () => {
    expect(SILK_THEMES).toHaveLength(5)

    for (const palette of SILK_THEMES) {
      const tokens = deriveSilkCssRgbTokens(palette)
      assertValidTriplet(tokens.shadowRgb)
      assertValidTriplet(tokens.accentRgb)
      assertValidTriplet(tokens.tintRgb)
      assertValidTriplet(tokens.magentaRgb)
    }
  })

  it('mantiene paridad exacta en la paleta rose respecto a los defaults de :root', () => {
    const roseTokens = deriveSilkCssRgbTokens(getSilkThemeById('rose'))
    expect(roseTokens).toEqual({
      shadowRgb: '142 23 92',
      accentRgb: '255 159 213',
      tintRgb: '255 221 241',
      magentaRgb: '255 46 147',
    })
  })

  it('sincroniza las variables CSS y notifica suscriptores al cambiar de tema', () => {
    const props = new Map<string, string>()
    let metaContent = ''
    vi.stubGlobal('document', {
      documentElement: {
        style: {
          setProperty: (key: string, val: string) => {
            props.set(key, val)
          },
        },
      },
      querySelector: (selector: string) =>
        selector === 'meta[name="theme-color"]'
          ? {
              setAttribute: (_attr: string, val: string) => {
                metaContent = val
              },
            }
          : null,
    })

    const listener = vi.fn()
    const unsubscribe = silkThemeStore.subscribe(listener)

    silkThemeStore.setThemeId('steel_blue')
    const blue = getSilkThemeById('steel_blue')
    const blueTokens = deriveSilkCssRgbTokens(blue)

    expect(silkThemeStore.getThemeId()).toBe('steel_blue')
    expect(listener).toHaveBeenCalledTimes(1)
    expect(props.get('--brand-pink')).toBe(blue.brandPink)
    expect(props.get('--brand-magenta')).toBe(blue.brandMagenta)
    expect(props.get('--brand-blush')).toBe(blue.brandBlush)
    expect(props.get('--silk-bg-base')).toBe(blue.themeColor)
    expect(props.get('--silk-shadow-rgb')).toBe(blueTokens.shadowRgb)
    expect(props.get('--silk-accent-rgb')).toBe(blueTokens.accentRgb)
    expect(props.get('--silk-tint-rgb')).toBe(blueTokens.tintRgb)
    expect(props.get('--silk-magenta-rgb')).toBe(blueTokens.magentaRgb)
    expect(metaContent).toBe(blue.themeColor)

    unsubscribe()
  })
})
