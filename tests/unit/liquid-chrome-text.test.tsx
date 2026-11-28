import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LiquidChromeText, LiquidSilkBackground } from '../../src/components/ui'
import { AuthLiquidBackground } from '../../src/features/auth/components/AuthLiquidBackground'
import { computeBalloonHeightFieldFromAlpha } from '../../src/lib/liquidChromeHeightField'

function decodeNormal(rgba: Uint8Array, pixelIndex: number): { nx: number; ny: number } {
  const idx = pixelIndex * 4
  return {
    nx: (rgba[idx] / 255) * 2 - 1,
    ny: (rgba[idx + 1] / 255) * 2 - 1,
  }
}

describe('Block A Shared Visual Primitives — LiquidSilkBackground & LiquidChromeText v2', () => {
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

  describe('3x Retina Float32 Normal Map & Balloon Curvature Pipeline', () => {
    it('returns neutral flat normals (128,128) and zero alpha/shadow when alpha input is empty', () => {
      const empty = new Uint8Array(32 * 16)
      const result = computeBalloonHeightFieldFromAlpha(empty, 32, 16)
      expect(result.width).toBe(32)
      expect(result.height).toBe(16)
      expect(result.rgba.length).toBe(32 * 16 * 4)
      for (let i = 0; i < 32 * 16; i++) {
        expect(result.rgba[i * 4]).toBe(128)
        expect(result.rgba[i * 4 + 1]).toBe(128)
        expect(result.rgba[i * 4 + 2]).toBe(0)
        expect(result.rgba[i * 4 + 3]).toBe(0)
      }
    })

    it('produces symmetric outward 3D balloon normals, preserves exact Retina alpha in B, and diffuses shadow in A', () => {
      const width = 64
      const height = 64
      const alpha = new Uint8Array(width * height)
      const cx = 31.5
      const cy = 31.5
      const radius = 16

      // Subpixel anti-aliased disk simulating an inflated bubble-font stroke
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

      expect(elapsedMs).toBeLessThan(60)

      const centerIdx = 32 * width + 32
      const leftShoulderIdx = 32 * width + 20 // left of center -> normal points left (nx < 0)
      const rightShoulderIdx = 32 * width + 43 // right of center -> normal points right (nx > 0)
      const topShoulderIdx = 20 * width + 32 // above center -> normal points up (ny < 0)
      const bottomShoulderIdx = 43 * width + 32 // below center -> normal points down (ny > 0)
      const farCornerIdx = 0

      const nCenter = decodeNormal(field.rgba, centerIdx)
      const nLeft = decodeNormal(field.rgba, leftShoulderIdx)
      const nRight = decodeNormal(field.rgba, rightShoulderIdx)
      const nTop = decodeNormal(field.rgba, topShoulderIdx)
      const nBottom = decodeNormal(field.rgba, bottomShoulderIdx)

      // Smooth crown at center (nearly flat normal pointing straight at viewer)
      expect(Math.abs(nCenter.nx)).toBeLessThan(0.15)
      expect(Math.abs(nCenter.ny)).toBeLessThan(0.15)

      // Steep outward 3D curvature on all 4 shoulders for strong mirror MatCap contrast
      expect(nLeft.nx).toBeLessThan(-0.55)
      expect(nRight.nx).toBeGreaterThan(0.55)
      expect(nTop.ny).toBeLessThan(-0.55)
      expect(nBottom.ny).toBeGreaterThan(0.55)

      // Exact Canvas 2D alpha preserved bit-for-bit in channel B
      expect(field.rgba[centerIdx * 4 + 2]).toBe(alpha[centerIdx])
      expect(field.rgba[farCornerIdx * 4 + 2]).toBe(0)

      // Ambient contact shadow A channel peaks inside and reaches 0 at corners
      expect(field.rgba[centerIdx * 4 + 3]).toBeGreaterThan(200)
      expect(field.rgba[farCornerIdx * 4 + 3]).toBe(0)
    })
  })

  describe('LiquidChromeText Accessibility & Diacritic Resilience', () => {
    it('renders accessible sr-only text, aria-label, and bubble-chrome fallback for accented & ñ names', () => {
      const names = ['Sofía', 'Iñaki', 'Ángel', 'Alejandro', 'Emilio']
      for (const name of names) {
        const html = renderToStaticMarkup(<LiquidChromeText text={name} />)
        expect(html).toContain(`aria-label="${name}"`)
        expect(html).toContain(`<span class="sr-only">${name}</span>`)
        expect(html).toContain('data-testid="liquid-chrome-fallback"')
        expect(html).toContain('font-brand-bubble')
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
