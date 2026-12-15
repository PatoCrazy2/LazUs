import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LiquidChromeText, LiquidSilkBackground } from '../../src/components/ui'
import { AuthLiquidBackground } from '../../src/features/auth/components/AuthLiquidBackground'
import {
  CHROME_ATLAS_METRICS,
  composeChromeWordLayout,
} from '../../src/lib/chromeAtlasComposer'

describe('Native LazUs 3D Chrome Alphabet Atlas — LiquidSilkBackground & LiquidChromeText', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('Cross-Feature Boundary & Re-Export Integrity', () => {
    it('promotes LiquidSilkBackground to src/components/ui and preserves AuthLiquidBackground identity', () => {
      expect(LiquidSilkBackground).toBeDefined()
      expect(AuthLiquidBackground).toBe(LiquidSilkBackground)

      const html = renderToStaticMarkup(<LiquidSilkBackground pulseActive={true} />)
      expect(html).toContain('aria-hidden="true"')
      expect(html).toContain('data-testid="liquid-silk-backdrop"')
      expect(html).toContain('silk-root-backdrop')
      expect(html).toContain('inset-0')
      expect(html).toContain('radial-gradient')
      expect(html).toContain('<canvas')
      expect(html).toContain('data-testid="liquid-silk-edge-fade-top"')
      expect(html).toContain('data-testid="liquid-silk-edge-fade-bottom"')
      expect(html).not.toContain('<picture>')
    })

    it('omits browser edge fades in iOS Safari WebClip standalone mode (navigator.standalone === true)', () => {
      vi.stubGlobal('navigator', { standalone: true })
      const html = renderToStaticMarkup(<LiquidSilkBackground pulseActive={true} />)
      expect(html).toContain('data-testid="liquid-silk-backdrop"')
      expect(html).not.toContain('data-testid="liquid-silk-edge-fade-top"')
      expect(html).not.toContain('data-testid="liquid-silk-edge-fade-bottom"')
    })
  })

  describe('Chrome Atlas Completeness & Layout Composition', () => {
    it('contains all Spanish uppercase, lowercase, native accented vowels, diacritics, and digits', () => {
      const required = [
        ...'ABCDEFGHIJKLMNOPQRSTUVWXYZÑ',
        ...'abcdefghijklmnopqrstuvwxyzñ',
        ...'áéíóúü',
        '´',
        '¨',
        ...'0123456789',
      ]
      for (const ch of required) {
        const g = CHROME_ATLAS_METRICS.glyphs[ch]
        expect(g, `Missing glyph "${ch}" in chromeAtlasMetrics.json`).toBeDefined()
        expect(g.w).toBeGreaterThan(0)
        expect(g.h).toBeGreaterThan(0)
      }
    })

    it('composes native Spanish names (Sofía, Iñaki, Güera, Emilio) directly from native atlas glyphs', () => {
      const sofia = composeChromeWordLayout('Sofía', 350)
      expect(sofia.supported).toBe(true)
      expect(sofia.draws.map((d) => d.char)).toEqual(['S', 'o', 'f', 'í', 'a'])
      expect(sofia.cssWidth).toBeLessThanOrEqual(350)

      const inaki = composeChromeWordLayout('Iñaki', 350)
      expect(inaki.supported).toBe(true)
      expect(inaki.draws.map((d) => d.char)).toEqual(['I', 'ñ', 'a', 'k', 'i'])

      const guera = composeChromeWordLayout('Güera', 350)
      expect(guera.supported).toBe(true)
      expect(guera.draws.map((d) => d.char)).toEqual(['G', 'ü', 'e', 'r', 'a'])
    })

    it('composes uppercase accented names (Ángel, Óscar) with the native diagonal chrome acute accent', () => {
      const angel = composeChromeWordLayout('Ángel', 350)
      expect(angel.supported).toBe(true)
      expect(angel.draws.map((d) => d.char)).toEqual(['A', '´', 'n', 'g', 'e', 'l'])

      const baseA = angel.draws[0]
      const acute = angel.draws[1]
      expect(acute.dy).toBeLessThan(baseA.dy)
    })

    it('scales long names proportionally to stay strictly inside mobile container width', () => {
      const shortWord = composeChromeWordLayout('Luz', 350)
      const longWord = composeChromeWordLayout('Maximiliano', 350)

      expect(shortWord.supported).toBe(true)
      expect(longWord.supported).toBe(true)
      expect(longWord.cssWidth).toBeLessThanOrEqual(350)
      expect(longWord.scale).toBeLessThan(shortWord.scale)
    })

    it('returns supported: false cleanly for non-Latin scripts or emojis so UI falls back safely', () => {
      expect(composeChromeWordLayout('愛', 350).supported).toBe(false)
      expect(composeChromeWordLayout('Sofía ❤️', 350).supported).toBe(false)
    })
  })

  describe('LiquidChromeText Accessibility & Diacritic Resilience', () => {
    it('renders accessible sr-only text, aria-label, and styled fallback in SSR for accented & ñ names', () => {
      const names = ['Sofía', 'Iñaki', 'Ángel', 'Alejandro', 'Emilio']
      for (const name of names) {
        const html = renderToStaticMarkup(<LiquidChromeText text={name} />)
        expect(html).toContain(`aria-label="${name}"`)
        expect(html).toContain(`<span class="sr-only">${name}</span>`)
        expect(html).toContain('data-testid="liquid-chrome-fallback"')
        expect(html).toContain(name)
      }
    })

    it('falls back gracefully to "Amor" when text is blank or whitespace-only', () => {
      const html = renderToStaticMarkup(<LiquidChromeText text="   " />)
      expect(html).toContain('aria-label="Amor"')
      expect(html).toContain('<span class="sr-only">Amor</span>')
    })

    it('adapts fallback typography size class cleanly for long names', () => {
      const shortHtml = renderToStaticMarkup(<LiquidChromeText text="Luz" />)
      const longHtml = renderToStaticMarkup(<LiquidChromeText text="Maximiliano" />)
      expect(shortHtml).toContain('text-[56px]')
      expect(longHtml).toContain('text-[38px]')
    })
  })
})
