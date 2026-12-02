import { motion, useReducedMotion } from 'framer-motion'
import React, { memo, useEffect, useMemo, useRef, useState } from 'react'
import lazusChromeAtlasSrc from '../../assets/lazus-chrome-atlas.webp'
import {
  composeChromeWordLayout,
  preloadChromeAtlasImage,
} from '../../lib/chromeAtlasComposer'

export interface LiquidChromeTextProps {
  /** Text to compose using the native LazUs 3D liquid chrome alphabet atlas. */
  text: string
  /** Optional wrapper className for alignment and spacing. */
  className?: string
  /** Optional target CSS height cap in pixels (defaults to responsive scaling by length). */
  maxHeightPx?: number
  /** Disables the continuous idle levitation animation when true. */
  disableFloat?: boolean
}

// Start decoding the 3D chrome WebP atlas immediately on client import (0ms work on T_POP!)
preloadChromeAtlasImage(lazusChromeAtlasSrc)

function getFallbackFontSizeClass(text: string): string {
  const len = Array.from(text).length
  if (len <= 5) return 'text-[56px] sm:text-[64px]'
  if (len <= 8) return 'text-[46px] sm:text-[54px]'
  if (len <= 11) return 'text-[38px] sm:text-[44px]'
  return 'text-[32px] sm:text-[36px]'
}

/**
 * Native 3D Liquid Chrome Typography rendered from the bespoke LazUs studio WebP alphabet atlas
 * (`lazus-chrome-atlas.webp`) onto a Retina 2D Canvas (< 1 ms, zero WebGL context overhead).
 *
 * Supports uppercase, lowercase, native Spanish `Ñ`/`ñ`/`á`/`é`/`í`/`ó`/`ú`/`ü`, composed
 * uppercase accents (`Á É Í Ó Ú Ü`), digits, automatic length scaling, and a clean accessible
 * fallback for unsupported scripts, SSR, or before atlas decode completes.
 */
export const LiquidChromeText: React.FC<LiquidChromeTextProps> = memo(function LiquidChromeText({
  text,
  className = '',
  maxHeightPx,
  disableFloat = false,
}) {
  const displayText = text.trim() || 'Amor'
  const shouldReduceMotion = Boolean(useReducedMotion())
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const [containerWidth, setContainerWidth] = useState(350)
  const [isAtlasLoaded, setIsAtlasLoaded] = useState(() => {
    const img = preloadChromeAtlasImage(lazusChromeAtlasSrc)
    return Boolean(img && img.complete && img.naturalWidth > 0)
  })

  // Track atlas image readiness once on client
  useEffect(() => {
    const img = preloadChromeAtlasImage(lazusChromeAtlasSrc)
    if (!img) return
    if (img.complete && img.naturalWidth > 0) return

    const handleLoad = () => {
      if (img.naturalWidth > 0) {
        setIsAtlasLoaded(true)
      }
    }
    img.addEventListener('load', handleLoad, { once: true })
    return () => {
      img.removeEventListener('load', handleLoad)
    }
  }, [])

  // Measure responsive container width cleanly
  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof window === 'undefined') return

    const updateWidth = () => {
      const w = Math.round(el.clientWidth || Math.min(window.innerWidth - 40, 350))
      if (w > 0) setContainerWidth(w)
    }

    updateWidth()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateWidth)
      observer.observe(el)
      return () => observer.disconnect()
    }
  }, [])

  const layout = useMemo(
    () => composeChromeWordLayout(displayText, containerWidth, maxHeightPx),
    [displayText, containerWidth, maxHeightPx]
  )

  // Paint crisp Retina 3D chrome glyphs onto the 2D canvas (< 0.5 ms per name)
  useEffect(() => {
    if (!isAtlasLoaded || !layout.supported || typeof window === 'undefined') return
    const canvas = canvasRef.current
    const atlasImg = preloadChromeAtlasImage(lazusChromeAtlasSrc)
    if (!canvas || !atlasImg || !atlasImg.complete || atlasImg.naturalWidth === 0) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const pixelW = Math.max(1, Math.round(layout.cssWidth * dpr))
    const pixelH = Math.max(1, Math.round(layout.cssHeight * dpr))

    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW
      canvas.height = pixelH
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, layout.cssWidth, layout.cssHeight)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    // Velvety plum-obsidian contact shadow floating softly over LiquidSilkBackground
    ctx.save()
    ctx.shadowColor = 'rgba(26, 8, 28, 0.24)'
    ctx.shadowBlur = 14
    ctx.shadowOffsetX = 0
    ctx.shadowOffsetY = 8

    for (const item of layout.draws) {
      ctx.drawImage(
        atlasImg,
        item.glyph.x,
        item.glyph.y,
        item.glyph.w,
        item.glyph.h,
        item.dx,
        item.dy,
        item.dw,
        item.dh
      )
    }
    ctx.restore()
  }, [isAtlasLoaded, layout])

  const showAtlasCanvas = isAtlasLoaded && layout.supported

  return (
    <div
      ref={containerRef}
      aria-label={displayText}
      data-testid="liquid-chrome-text"
      className={`relative w-full flex items-center justify-center select-none ${className}`.trim()}
    >
      <span className="sr-only">{displayText}</span>

      {/* Accessible metallic-chrome fallback for unsupported scripts, SSR, or pre-load */}
      {!showAtlasCanvas && (
        <span
          aria-hidden="true"
          data-testid="liquid-chrome-fallback"
          className={`font-brand-tagline font-extrabold leading-[1.08] tracking-[-0.025em] text-center break-words max-w-full px-2 bg-gradient-to-b from-[#070E1E] via-[#3A68A8] to-[#060B18] bg-clip-text text-transparent drop-shadow-[0_10px_18px_rgba(24,24,27,0.22)] ${getFallbackFontSizeClass(
            displayText
          )}`}
        >
          {displayText}
        </span>
      )}

      {/* Crisp Retina 3D Chrome Alphabet Canvas with optional subtle living levitation */}
      <motion.div
        aria-hidden="true"
        animate={
          showAtlasCanvas && !shouldReduceMotion && !disableFloat
            ? { y: [0, -2.5, 0] }
            : undefined
        }
        transition={
          showAtlasCanvas && !shouldReduceMotion && !disableFloat
            ? { repeat: Infinity, duration: 4.2, ease: 'easeInOut' }
            : undefined
        }
        className={showAtlasCanvas ? 'relative inline-flex items-center justify-center' : 'sr-only'}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          data-testid="liquid-chrome-atlas-canvas"
          style={
            showAtlasCanvas
              ? {
                  width: `${layout.cssWidth}px`,
                  aspectRatio: `${layout.cssWidth} / ${layout.cssHeight}`,
                }
              : undefined
          }
          className={
            showAtlasCanvas
              ? 'block max-w-full h-auto pointer-events-none'
              : 'sr-only pointer-events-none opacity-0'
          }
        />
      </motion.div>
    </div>
  )
})
