import { useReducedMotion } from 'framer-motion'
import React, { memo, useEffect, useRef, useState } from 'react'
import lazusChromeMatcapSrc from '../../assets/lazus-chrome-matcap.png'
import {
  computeBalloonHeightFieldFromAlpha,
  type BalloonHeightFieldResult,
} from '../../lib/liquidChromeHeightField'

export interface LiquidChromeTextProps {
  /** Text to sculpt in 3D liquid chrome (e.g. user's first name with full diacritic/ñ support). */
  text: string
  /** Optional wrapper className for alignment and spacing. */
  className?: string
  /** Optional target CSS height cap in pixels (defaults to responsive scaling by character count). */
  maxHeightPx?: number
}

interface MatcapImageCache {
  img: HTMLImageElement | null
  started: boolean
}

const matcapCache: MatcapImageCache = {
  img: null,
  started: false,
}

function preloadChromeMatcap(): void {
  if (typeof Image === 'undefined' || matcapCache.started) return
  matcapCache.started = true
  const img = new Image()
  img.decoding = 'async'
  img.src = lazusChromeMatcapSrc
  matcapCache.img = img
}

// Start decoding studio chrome MatCap immediately on client import
preloadChromeMatcap()

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v
}

interface RasterizedTextTexture extends BalloonHeightFieldResult {
  cssWidth: number
  cssHeight: number
}

function computeTargetFontPx(text: string, maxContainerWidth: number, maxHeightPx?: number): number {
  const len = Array.from(text).length
  const baseByLen =
    len <= 4 ? 72 : len <= 6 ? 66 : len <= 8 ? 58 : len <= 10 ? 50 : len <= 13 ? 43 : 36
  const widthCap = clamp(maxContainerWidth * 0.21, 34, 76)
  const heightCap = maxHeightPx ? maxHeightPx * 0.72 : 76
  return Math.min(baseByLen, widthCap, heightCap)
}

function rasterizeNameHeightField(
  displayText: string,
  containerWidthCss: number,
  maxHeightPx?: number
): RasterizedTextTexture | null {
  if (typeof document === 'undefined') return null

  const measureCanvas = document.createElement('canvas')
  const ctx = measureCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  // Rasterize at ~2x internal density for crisp curves and smooth distance transforms (< 4 ms)
  const internalScale = 2
  const safeMaxCssW = Math.max(220, Math.min(containerWidthCss, 420))
  let cssFontPx = computeTargetFontPx(displayText, safeMaxCssW, maxHeightPx)

  const fontFamily = '"Outfit", "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif'
  ctx.font = `800 ${cssFontPx * internalScale}px ${fontFamily}`
  let metrics = ctx.measureText(displayText)
  const rawCssTextW = metrics.width / internalScale

  const maxAllowedTextCssW = safeMaxCssW - 32
  if (rawCssTextW > maxAllowedTextCssW && rawCssTextW > 1) {
    cssFontPx = Math.max(26, cssFontPx * (maxAllowedTextCssW / rawCssTextW))
    ctx.font = `800 ${cssFontPx * internalScale}px ${fontFamily}`
    metrics = ctx.measureText(displayText)
  }

  const fontPx = cssFontPx * internalScale
  // Subtle rounded stroke boost rounds sharp glyph vertices into Mylar-balloon curves
  const strokeBoost = Math.max(1.5, fontPx * 0.032)

  const ascent =
    metrics.actualBoundingBoxAscent > 0 ? metrics.actualBoundingBoxAscent : fontPx * 0.86
  const descent =
    metrics.actualBoundingBoxDescent > 0 ? metrics.actualBoundingBoxDescent : fontPx * 0.24
  const leftBound =
    metrics.actualBoundingBoxLeft !== undefined ? Math.max(0, metrics.actualBoundingBoxLeft) : 4
  const rightBound =
    metrics.actualBoundingBoxRight !== undefined && metrics.actualBoundingBoxRight > 0
      ? metrics.actualBoundingBoxRight
      : metrics.width

  const inkWidth = Math.ceil(leftBound + rightBound + strokeBoost * 2)
  const inkHeight = Math.ceil(ascent + descent + strokeBoost * 2)

  // Generous margin around glyphs so accents (Á, í, ñ), descenders (g, j, y) & drop shadows never clip
  const padX = Math.ceil(Math.max(24, fontPx * 0.26))
  const padTop = Math.ceil(Math.max(20, fontPx * 0.20))
  const padBottom = Math.ceil(Math.max(28, fontPx * 0.30))

  const texW = Math.min(896, Math.max(128, inkWidth + padX * 2))
  const texH = Math.min(320, Math.max(80, inkHeight + padTop + padBottom))

  measureCanvas.width = texW
  measureCanvas.height = texH

  ctx.clearRect(0, 0, texW, texH)
  ctx.font = `800 ${fontPx}px ${fontFamily}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = strokeBoost
  ctx.fillStyle = '#FFFFFF'
  ctx.strokeStyle = '#FFFFFF'

  const drawX = Math.round((texW - (leftBound + rightBound)) * 0.5 + leftBound)
  const drawY = Math.round(padTop + strokeBoost + ascent)

  ctx.strokeText(displayText, drawX, drawY)
  ctx.fillText(displayText, drawX, drawY)

  const imgData = ctx.getImageData(0, 0, texW, texH)
  const data = imgData.data
  const pixelCount = texW * texH
  const alphaOnly = new Uint8Array(pixelCount)
  for (let i = 0; i < pixelCount; i++) {
    alphaOnly[i] = data[i * 4 + 3]
  }

  const field = computeBalloonHeightFieldFromAlpha(alphaOnly, texW, texH)

  return {
    ...field,
    cssWidth: Math.round(texW / internalScale),
    cssHeight: Math.round(texH / internalScale),
  }
}

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  varying vec2 v_uv;
  void main() {
    v_uv = vec2(a_position.x * 0.5 + 0.5, 0.5 - a_position.y * 0.5);
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`

const FRAGMENT_SHADER_SOURCE = `
  precision highp float;

  varying vec2 v_uv;

  uniform sampler2D u_heightTex;
  uniform sampler2D u_matcapTex;
  uniform vec2 u_texSize;
  uniform float u_capRadius;
  uniform float u_sdfSpan;
  uniform float u_dpr;
  uniform float u_timeSec;
  uniform float u_hasMatcap;

  // Exact highp bilinear interpolation of 16-bit height (R,G), SDF (B), and shadow (A)
  // Eliminates 8-bit normal terracing on WebGL 1.0 without requiring float texture extensions.
  vec3 sampleField(vec2 uv) {
    vec2 clamped = clamp(uv, vec2(0.5) / u_texSize, (u_texSize - vec2(0.5)) / u_texSize);
    vec2 tc = clamped * u_texSize - 0.5;
    vec2 base = floor(tc);
    vec2 f = tc - base;

    vec2 uv00 = (base + vec2(0.5, 0.5)) / u_texSize;
    vec2 uv10 = (base + vec2(1.5, 0.5)) / u_texSize;
    vec2 uv01 = (base + vec2(0.5, 1.5)) / u_texSize;
    vec2 uv11 = (base + vec2(1.5, 1.5)) / u_texSize;

    vec4 c00 = texture2D(u_heightTex, uv00);
    vec4 c10 = texture2D(u_heightTex, uv10);
    vec4 c01 = texture2D(u_heightTex, uv01);
    vec4 c11 = texture2D(u_heightTex, uv11);

    float h00 = (c00.r * 65280.0 + c00.g * 255.0) / 65535.0;
    float h10 = (c10.r * 65280.0 + c10.g * 255.0) / 65535.0;
    float h01 = (c01.r * 65280.0 + c01.g * 255.0) / 65535.0;
    float h11 = (c11.r * 65280.0 + c11.g * 255.0) / 65535.0;

    float h = mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
    float b = mix(mix(c00.b, c10.b, f.x), mix(c01.b, c11.b, f.x), f.y);
    float sh = mix(mix(c00.a, c10.a, f.x), mix(c01.a, c11.a, f.x), f.y);

    return vec3(h, (b - 0.5) * 2.0 * u_sdfSpan, sh);
  }

  float evalSculptedHeight(vec2 uv) {
    vec3 s = sampleField(uv);
    float hPx = s.x * u_capRadius * 1.42;

    // Gentle molten-mercury surface undulation deep inside glyph strokes
    vec2 p = uv * u_texSize / max(u_capRadius, 1.0);
    float interiorMask = smoothstep(0.0, u_capRadius * 0.55, s.y);
    float ripple =
      sin(p.x * 1.65 - u_timeSec * 1.15 + cos(p.y * 1.50 + u_timeSec * 0.85)) * 0.55 +
      cos((p.x * 0.75 - p.y * 1.05) * 1.85 + u_timeSec * 0.95) * 0.45;

    return hPx + ripple * u_capRadius * 0.032 * interiorMask;
  }

  vec3 fallbackStudioChrome(vec3 N) {
    vec3 obsidian = vec3(0.018, 0.035, 0.078);
    vec3 steel = vec3(0.24, 0.41, 0.68);
    vec3 ice = vec3(0.68, 0.84, 0.99);
    vec3 white = vec3(0.99, 0.995, 1.0);
    float keyBox = exp(-pow((N.x + 0.28) * 2.5, 2.0) - pow((N.y + 0.28) * 2.5, 2.0));
    float fillBox = exp(-pow((N.x - 0.42) * 2.3, 2.0) - pow((N.y - 0.40) * 2.3, 2.0));
    float fres = pow(1.0 - clamp(N.z, 0.0, 1.0), 2.8);
    vec3 c = mix(obsidian, steel, clamp(fillBox * 0.9 + fres * 0.7, 0.0, 1.0));
    c = mix(c, ice, clamp(keyBox * 0.85 + fillBox * 0.45, 0.0, 1.0));
    c = mix(c, white, smoothstep(0.45, 0.92, keyBox));
    return c;
  }

  void main() {
    // Soft ambient contact shadow offset slightly downward over the pink liquid silk background
    vec2 shadowUv = v_uv - vec2(0.0, 11.0 / max(u_texSize.y, 1.0));
    float shadowMask = sampleField(shadowUv).z;
    float shadowAlpha = pow(clamp(shadowMask, 0.0, 1.0), 1.15) * 0.22;
    vec4 outColor = vec4(vec3(0.09, 0.02, 0.08) * shadowAlpha, shadowAlpha);

    vec3 centerSample = sampleField(v_uv);
    float sdf = centerSample.y;
    float aa = 1.15 / max(u_dpr, 1.0);
    float coverage = smoothstep(-aa, aa, sdf);

    if (coverage > 0.001) {
      float stepPx = 1.15;
      vec2 eps = vec2(stepPx) / u_texSize;

      float hx1 = evalSculptedHeight(v_uv + vec2(eps.x, 0.0));
      float hx0 = evalSculptedHeight(v_uv - vec2(eps.x, 0.0));
      float hy1 = evalSculptedHeight(v_uv + vec2(0.0, eps.y));
      float hy0 = evalSculptedHeight(v_uv - vec2(0.0, eps.y));

      float dhdx = (hx1 - hx0) / (2.0 * stepPx);
      float dhdy = (hy1 - hy0) / (2.0 * stepPx);

      vec3 N = normalize(vec3(-dhdx, -dhdy, 1.0));

      // Slow, living studio light sway across the 3D balloon chrome letters
      float envRot = sin(u_timeSec * 0.92) * 0.085;
      float cr = cos(envRot);
      float sr = sin(envRot);
      vec2 rotN = vec2(N.x * cr - N.y * sr, N.x * sr + N.y * cr);
      rotN.x += sin(u_timeSec * 0.62 + v_uv.x * 2.2) * 0.035 * N.z;

      vec3 chrome = fallbackStudioChrome(N);
      if (u_hasMatcap > 0.5) {
        vec2 mUv = clamp(rotN * 0.492 + 0.5, 0.004, 0.996);
        chrome = texture2D(u_matcapTex, mUv).rgb;
      }

      // Warm LazUs pink bounce reflection along the bottom grazing meniscus
      float fresnel = pow(1.0 - clamp(N.z, 0.0, 1.0), 3.4);
      float pinkBounce = smoothstep(0.28, 0.95, N.y) * fresnel * 0.19;
      chrome = mix(chrome, vec3(1.0, 0.68, 0.86), pinkBounce);

      // Crisp specular highlight kiss along upper-left crests
      float topGlint = smoothstep(0.52, 0.90, -N.y * 0.72 - N.x * 0.45) * 0.14;
      chrome = min(chrome + vec3(topGlint), vec3(1.0));

      vec3 premul = chrome * coverage;
      outColor.rgb = premul + outColor.rgb * (1.0 - coverage);
      outColor.a = coverage + outColor.a * (1.0 - coverage);
    }

    gl_FragColor = outColor;
  }
`

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

function getFallbackFontSizeClass(text: string): string {
  const len = Array.from(text).length
  if (len <= 5) return 'text-[56px] sm:text-[64px]'
  if (len <= 8) return 'text-[46px] sm:text-[54px]'
  if (len <= 11) return 'text-[38px] sm:text-[44px]'
  return 'text-[32px] sm:text-[36px]'
}

/**
 * Real-time 3D Balloon Liquid Chrome Typography rendered in WebGL using an offscreen
 * Canvas 2D Outfit ExtraBold glyph pass + fast CPU 2D Euclidean Distance Transform (`u_heightTex`)
 * + LazUs studio chrome MatCap (`lazus-chrome-matcap.png`).
 *
 * Includes full Unicode diacritic/ñ support, automatic length scaling, and a clean styled-text
 * fallback for `prefers-reduced-motion`, SSR, and environments without WebGL.
 */
export const LiquidChromeText: React.FC<LiquidChromeTextProps> = memo(function LiquidChromeText({
  text,
  className = '',
  maxHeightPx,
}) {
  const displayText = text.trim() || 'Amor'
  const shouldReduceMotion = useReducedMotion()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [webglState, setWebglState] = useState<{
    key: string
    width: number
    height: number
  } | null>(null)

  const stateKey = `${displayText}:${maxHeightPx ?? 'auto'}`

  useEffect(() => {
    preloadChromeMatcap()

    if (typeof window === 'undefined' || shouldReduceMotion) return

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (prefersReducedMotion) return

    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const gl =
      canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'low-power',
      }) ??
      (canvas.getContext('experimental-webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
      }) as WebGLRenderingContext | null)

    if (!gl) return

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE)
    if (!vs || !fs) return

    const program = gl.createProgram()
    if (!program) return

    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      return
    }

    gl.useProgram(program)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)

    const quadBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    )

    const posLoc = gl.getAttribLocation(program, 'a_position')
    gl.enableVertexAttribArray(posLoc)
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0)

    // Texture unit 0: 16-bit height + SDF + shadow (`u_heightTex`) with NEAREST for exact 16-bit decode
    const heightTex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, heightTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)

    // Texture unit 1: Studio Chrome MatCap (`lazus-chrome-matcap.png`)
    const matcapTex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, matcapTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

    let isDisposed = false
    let hasMatcap = 0

    const matImg = matcapCache.img
    if (matImg && matImg.complete && matImg.naturalWidth > 0) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, matImg)
      hasMatcap = 1
    } else {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([8, 14, 30, 255])
      )
      if (matImg) {
        const onMatLoad = () => {
          if (isDisposed || !matcapTex || matImg.naturalWidth === 0) return
          gl.activeTexture(gl.TEXTURE1)
          gl.bindTexture(gl.TEXTURE_2D, matcapTex)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, matImg)
          hasMatcap = 1
        }
        matImg.addEventListener('load', onMatLoad, { once: true })
      }
    }

    const locHeightTex = gl.getUniformLocation(program, 'u_heightTex')
    const locMatcapTex = gl.getUniformLocation(program, 'u_matcapTex')
    const locTexSize = gl.getUniformLocation(program, 'u_texSize')
    const locCapRadius = gl.getUniformLocation(program, 'u_capRadius')
    const locSdfSpan = gl.getUniformLocation(program, 'u_sdfSpan')
    const locDpr = gl.getUniformLocation(program, 'u_dpr')
    const locTimeSec = gl.getUniformLocation(program, 'u_timeSec')
    const locHasMatcap = gl.getUniformLocation(program, 'u_hasMatcap')

    gl.uniform1i(locHeightTex, 0)
    gl.uniform1i(locMatcapTex, 1)

    let rafId = 0
    let isPaused = document.hidden
    let hasUploadedField = false
    let startTime = performance.now()
    let lastBakedWidthBucket = 0

    const bakeAndUploadText = (force = false) => {
      if (isDisposed || !container || !canvas) return
      const measuredW = Math.round(container.clientWidth || Math.min(window.innerWidth - 48, 350))
      const widthBucket = Math.round(measuredW / 8) * 8
      if (!force && hasUploadedField && widthBucket === lastBakedWidthBucket) return
      lastBakedWidthBucket = widthBucket

      const baked = rasterizeNameHeightField(displayText, measuredW, maxHeightPx)
      if (!baked) return

      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pixelW = Math.max(1, Math.round(baked.cssWidth * dpr))
      const pixelH = Math.max(1, Math.round(baked.cssHeight * dpr))
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW
        canvas.height = pixelH
      }
      gl.viewport(0, 0, pixelW, pixelH)
      gl.clearColor(0, 0, 0, 0)

      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, heightTex)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        baked.width,
        baked.height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        baked.rgba
      )

      gl.uniform2f(locTexSize, baked.width, baked.height)
      gl.uniform1f(locCapRadius, baked.capRadiusPx)
      gl.uniform1f(locSdfSpan, baked.sdfSpanPx)
      gl.uniform1f(locDpr, dpr)

      hasUploadedField = true
      setWebglState({ key: stateKey, width: baked.cssWidth, height: baked.cssHeight })
    }

    const renderFrame = (now: number) => {
      if (isDisposed || isPaused) return
      if (hasUploadedField) {
        const elapsedSec = (now - startTime) * 0.001
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.uniform1f(locTimeSec, elapsedSec)
        gl.uniform1f(locHasMatcap, hasMatcap)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
      }
      rafId = window.requestAnimationFrame(renderFrame)
    }

    // Defer initial bake to first animation frame + re-bake once Google Fonts (`Outfit` 800) resolves
    rafId = window.requestAnimationFrame((now) => {
      bakeAndUploadText(true)
      if (!isPaused) {
        renderFrame(now)
      }
    })

    if (typeof document.fonts !== 'undefined' && document.fonts.ready) {
      void Promise.allSettled([
        document.fonts.load('800 64px "Outfit"'),
        document.fonts.ready,
      ]).then(() => {
        if (!isDisposed) {
          bakeAndUploadText(true)
        }
      })
    }

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        bakeAndUploadText(false)
      })
      resizeObserver.observe(container)
    }

    const handleVisibilityChange = () => {
      isPaused = document.hidden
      if (!isPaused && !isDisposed) {
        startTime = performance.now()
        rafId = window.requestAnimationFrame(renderFrame)
      } else if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      isDisposed = true
      if (rafId) window.cancelAnimationFrame(rafId)
      resizeObserver?.disconnect()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      gl.deleteTexture(heightTex)
      gl.deleteTexture(matcapTex)
      gl.deleteBuffer(quadBuffer)
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    }
  }, [displayText, maxHeightPx, shouldReduceMotion, stateKey])

  const activeWebglSize =
    !shouldReduceMotion && webglState?.key === stateKey ? webglState : null
  const showWebglCanvas = activeWebglSize !== null

  return (
    <div
      ref={containerRef}
      aria-label={displayText}
      data-testid="liquid-chrome-text"
      className={`relative w-full flex items-center justify-center select-none ${className}`.trim()}
    >
      <span className="sr-only">{displayText}</span>

      {/* Accessible styled-chrome fallback for reduced-motion, SSR, or WebGL-less devices */}
      {!showWebglCanvas && (
        <span
          aria-hidden="true"
          data-testid="liquid-chrome-fallback"
          className={`font-brand-tagline font-extrabold leading-[1.08] tracking-[-0.025em] text-center break-words max-w-full px-2 bg-gradient-to-b from-[#091226] via-[#3A639E] to-[#081021] bg-clip-text text-transparent drop-shadow-[0_8px_16px_rgba(24,24,27,0.20)] ${getFallbackFontSizeClass(
            displayText
          )}`}
        >
          {displayText}
        </span>
      )}

      {/* Real-time 3D Balloon Chrome WebGL Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={
          activeWebglSize
            ? {
                width: `${activeWebglSize.width}px`,
                aspectRatio: `${activeWebglSize.width} / ${activeWebglSize.height}`,
              }
            : undefined
        }
        className={
          showWebglCanvas
            ? 'block max-w-full h-auto pointer-events-none transition-opacity duration-200 opacity-100'
            : 'sr-only pointer-events-none opacity-0'
        }
      />
    </div>
  )
})
