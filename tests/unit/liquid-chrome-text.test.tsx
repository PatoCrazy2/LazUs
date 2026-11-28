import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LiquidChromeText, LiquidSilkBackground } from '../../src/components/ui'
import { AuthLiquidBackground } from '../../src/features/auth/components/AuthLiquidBackground'
import { computeBalloonHeightFieldFromAlpha } from '../../src/lib/liquidChromeHeightField'

function decodeHeight16(rgba: Uint8Array, pixelIndex: number): number {
  const idx = pixelIndex * 4
  return ((rgba[idx] << 8) | rgba[idx + 1]) / 65535
}

describe('Block 1 Shared Visual Primitives — LiquidSilkBackground & LiquidChromeText', () => {
  describe('Cross-Feature Boundary & Re-Export Integrity', () => {
    it('promotes LiquidSilkBackground to src/components/ui and preserves AuthLiquidBackground identity', () => {
      expect(LiquidSilkBackground).toBeDefined()
      expect(AuthLiquidBackground).toBe(LiquidSilkBackground)

      const html = renderToStaticMarkup(<LiquidSilkBackground pulseActive={true} />)
      expect(html).toContain('aria-hidden="true"')
      expect(html).toContain('<picture>')
      expect(html).toContain('<canvas')
    })
  })

  describe('2D Euclidean Distance Transform & 16-bit Balloon Heightfield', () => {
    it('returns an empty zeroed RGBA buffer cleanly when alpha input has no foreground pixels', () => {
      const empty = new Uint8Array(32 * 16)
      const result = computeBalloonHeightFieldFromAlpha(empty, 32, 16)
      expect(result.width).toBe(32)
      expect(result.height).toBe(16)
      expect(result.rgba.length).toBe(32 * 16 * 4)
      expect(result.rgba.every((b) => b === 0)).toBe(true)
    })

    it('sculpts a smooth, symmetric 16-bit dome peaking at stroke center and vanishing outside', () => {
      const width = 64
      const height = 64
      const alpha = new Uint8Array(width * height)
      const cx = 31.5
      const cy = 31.5
      const radius = 14

      // Subpixel anti-aliased disk simulating an Outfit Bold rounded stroke cross-section
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const dist = Math.hypot(x - cx, y - cy)
          const coverage = Math.max(0, Math.min(1, radius + 0.5 - dist))
          alpha[y * width + x] = Math.round(coverage * 255)
        }
      }

      const startMs = performance.now()
      const field = computeBalloonHeightFieldFromAlpha(alpha, width, height)
      const elapsedMs = performance.now() - startMs

      // Fast CPU budget even on cold JIT run
      expect(elapsedMs).toBeLessThan(50)

      const centerIdx = 32 * width + 32
      const shoulderIdx = 32 * width + 24 // ~8px from center (inside disk)
      const rimIdx = 32 * width + 18 // ~14px from center (near edge)
      const nearOutsideIdx = 32 * width + 4 // ~13.5px outside rim (faint shadow tail)
      const farOutsideIdx = 0 // corner (>30px outside rim, zero height & zero shadow)

      const hCenter = decodeHeight16(field.rgba, centerIdx)
      const hShoulder = decodeHeight16(field.rgba, shoulderIdx)
      const hRim = decodeHeight16(field.rgba, rimIdx)
      const hOutside = decodeHeight16(field.rgba, nearOutsideIdx)

      expect(hOutside).toBe(0)
      expect(hCenter).toBeGreaterThan(0.95)
      expect(hCenter).toBeGreaterThan(hShoulder)
      expect(hShoulder).toBeGreaterThan(hRim)

      // Signed distance B channel: > 128 inside, < 128 outside
      expect(field.rgba[centerIdx * 4 + 2]).toBeGreaterThan(180)
      expect(field.rgba[nearOutsideIdx * 4 + 2]).toBeLessThan(60)

      // Ambient contact shadow A channel peaks inside, tapers smoothly near rim, and reaches 0 at corners
      expect(field.rgba[centerIdx * 4 + 3]).toBeGreaterThan(200)
      expect(field.rgba[nearOutsideIdx * 4 + 3]).toBeLessThan(10)
      expect(field.rgba[farOutsideIdx * 4 + 3]).toBe(0)
    })
  })

  describe('LiquidChromeText Accessibility & Diacritic Resilience', () => {
    it('renders accessible sr-only text, aria-label, and styled fallback for accented & ñ names', () => {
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
