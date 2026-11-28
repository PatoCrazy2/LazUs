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
    len <= 4 ? 76 : len <= 6 ? 68 : len <= 8 ? 58 : len <= 10 ? 50 : len <= 13 ? 42 : 35
  const widthCap = clamp(maxContainerWidth * 0.22, 34, 80)
  const heightCap = maxHeightPx ? maxHeightPx * 0.74 : 80
  return Math.min(baseByLen, widthCap, heightCap)
}

function rasterizeNameNormalField(
  displayText: string,
  containerWidthCss: number,
  maxHeightPx?: number
): RasterizedTextTexture | null {
  if (typeof document === 'undefined') return null

  const measureCanvas = document.createElement('canvas')
  const ctx = measureCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  // True 3x Retina rasterization for razor-sharp curves and silky Float32 Sobel normals
  const internalScale = 3
  const safeMaxCssW = Math.max(220, Math.min(containerWidthCss, 390))
  let cssFontPx = computeTargetFontPx(displayText, safeMaxCssW, maxHeightPx)

  const fontFamily = '"DynaPuff", "Outfit", "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif'
  const setBubbleFont = (px: number) => {
    ctx.font = `700 ${px}px ${fontFamily}`
    // Slight negative tracking lets inflated bubble letters kiss softly like lazus-wordmark.webp
    if ('letterSpacing' in ctx) {
      ;(ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '-0.025em'
    }
  }

  setBubbleFont(cssFontPx * internalScale)
  let metrics = ctx.measureText(displayText)
  const rawCssTextW = metrics.width / internalScale

  const maxAllowedTextCssW = safeMaxCssW - 24
  if (rawCssTextW > maxAllowedTextCssW && rawCssTextW > 1) {
    cssFontPx = Math.max(26, cssFontPx * (maxAllowedTextCssW / rawCssTextW))
    setBubbleFont(cssFontPx * internalScale)
    metrics = ctx.measureText(displayText)
  }

  const fontPx = cssFontPx * internalScale
  // Plump rounded stroke inflation adds Mylar-balloon fullness without closing letter counters
  const strokeBoost = Math.max(2.5, fontPx * 0.044)

  const ascent =
    metrics.actualBoundingBoxAscent > 0 ? metrics.actualBoundingBoxAscent : fontPx * 0.88
  const descent =
    metrics.actualBoundingBoxDescent > 0 ? metrics.actualBoundingBoxDescent : fontPx * 0.25
  const leftBound =
    metrics.actualBoundingBoxLeft !== undefined ? Math.max(0, metrics.actualBoundingBoxLeft) : 6
  const rightBound =
    metrics.actualBoundingBoxRight !== undefined && metrics.actualBoundingBoxRight > 0
      ? metrics.actualBoundingBoxRight
      : metrics.width

  const inkWidth = Math.ceil(leftBound + rightBound + strokeBoost * 2)
  const inkHeight = Math.ceil(ascent + descent + strokeBoost * 2)

  // Generous padding for accents (Á, í, ñ), descenders (g, j, y) & ambient contact shadow
  const padX = Math.ceil(Math.max(30, fontPx * 0.22))
  const padTop = Math.ceil(Math.max(24, fontPx * 0.18))
  const padBottom = Math.ceil(Math.max(38, fontPx * 0.28))

  const texW = Math.min(1152, Math.max(192, inkWidth + padX * 2))
  const texH = Math.min(400, Math.max(120, inkHeight + padTop + padBottom))

  measureCanvas.width = texW
  measureCanvas.height = texH

  ctx.clearRect(0, 0, texW, texH)
  setBubbleFont(fontPx)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = strokeBoost
  ctx.fillStyle = '#FFFFFF'
  ctx.strokeStyle = '#FFFFFF'

  const drawX = Math.round((texW - (leftBound + rightBound)) * 0.5 + leftBound)
  const drawY = Math.round(padTop + strokeBoost + ascent)

  // Subtle playful 3D wordmark energy matching lazus-wordmark.webp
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

  uniform sampler2D u_normalTex;
  uniform sampler2D u_matcapTex;
  uniform vec2 u_texSize;
  uniform float u_timeSec;
  uniform float u_hasMatcap;

  vec3 fallbackStudioChrome(vec3 N) {
    vec3 obsidian = vec3(0.012, 0.025, 0.062);
    vec3 steel = vec3(0.24, 0.43, 0.72);
    vec3 ice = vec3(0.72, 0.87, 1.0);
    vec3 white = vec3(1.0, 1.0, 1.0);
    float keyBox = exp(-pow((N.x + 0.30) * 2.7, 2.0) - pow((N.y + 0.30) * 2.7, 2.0));
    float fillBox = exp(-pow((N.x - 0.44) * 2.4, 2.0) - pow((N.y - 0.42) * 2.4, 2.0));
    float fres = pow(1.0 - clamp(N.z, 0.0, 1.0), 2.4);
    vec3 c = mix(obsidian, steel, clamp(fillBox * 0.95 + fres * 0.75, 0.0, 1.0));
    c = mix(c, ice, clamp(keyBox * 0.90 + fillBox * 0.50, 0.0, 1.0));
    c = mix(c, white, smoothstep(0.40, 0.86, keyBox));
    return c;
  }

  void main() {
    // Velvety ambient contact shadow floating below the 3D chrome letters on pink silk
    vec2 shadowUv = clamp(v_uv - vec2(0.0, 17.0 / max(u_texSize.y, 1.0)), 0.001, 0.999);
    float shadowMask = texture2D(u_normalTex, shadowUv).a;
    float shadowAlpha = pow(clamp(shadowMask, 0.0, 1.0), 1.2) * 0.25;
    vec4 outColor = vec4(vec3(0.08, 0.02, 0.09) * shadowAlpha, shadowAlpha);

    // Hardware gl.LINEAR sample of smooth Float32-baked normal (R,G) + crisp 3x Retina alpha (B)
    vec4 field = texture2D(u_normalTex, v_uv);
    float coverage = smoothstep(0.06, 0.94, field.b);

    if (coverage > 0.001) {
      vec2 nxy = field.rg * 2.0 - 1.0;

      // Subtle living molten-mercury undulation inside the letter surface
      float interiorMask = smoothstep(0.45, 0.98, field.b);
      vec2 wavePos = v_uv * vec2(u_texSize.x / max(u_texSize.y, 1.0), 1.0) * 5.2;
      vec2 moltenRipple = vec2(
        sin(wavePos.x * 1.45 - u_timeSec * 1.05 + cos(wavePos.y * 1.35 + u_timeSec * 0.78)),
        cos(wavePos.y * 1.50 + u_timeSec * 0.92 - sin(wavePos.x * 1.25 - u_timeSec * 0.68))
      ) * 0.042 * interiorMask;

      nxy += moltenRipple;
      float lenSq = dot(nxy, nxy);
      if (lenSq > 0.985) {
        nxy *= inversesqrt(lenSq) * 0.992;
        lenSq = 0.985;
      }
      float nz = sqrt(max(1.0 - lenSq, 0.015));
      vec3 N = normalize(vec3(nxy, nz));

      // Gentle breathing tilt of the studio lighting rig so specular bands glide across the name
      float envRot = sin(u_timeSec * 0.84) * 0.085;
      float cr = cos(envRot);
      float sr = sin(envRot);
      vec2 rotN = vec2(N.x * cr - N.y * sr, N.x * sr + N.y * cr);
      rotN.x += sin(u_timeSec * 0.58 + v_uv.x * 2.6) * 0.04 * N.z;

      vec3 chrome = fallbackStudioChrome(N);
      if (u_hasMatcap > 0.5) {
        vec2 mUv = clamp(rotN * 0.490 + 0.5, 0.005, 0.995);
        chrome = texture2D(u_matcapTex, mUv).rgb;
      }

      // High-contrast liquid-mirror S-curve matching lazus-wordmark.webp (deep obsidian <-> ice white)
      chrome = clamp(pow(max(chrome, vec3(0.0)), vec3(1.18)) * 1.12, 0.0, 1.0);

      // Razor-sharp studio softbox glint along top-left inflated crests + silver rim sheen
      float fresnel = pow(1.0 - clamp(N.z, 0.0, 1.0), 2.8);
      float topCrest = smoothstep(0.46, 0.88, -N.y * 0.76 - N.x * 0.46);
      float lowerCrest = smoothstep(0.56, 0.92, N.y * 0.62 + N.x * 0.58);
      chrome = mix(chrome, vec3(0.92, 0.97, 1.0), topCrest * 0.34);
      chrome = mix(chrome, vec3(0.76, 0.89, 1.0), lowerCrest * 0.18);

      // Crisp obsidian-ice Fresnel rim contour so 3D letters pop unmistakably off the pink silk
      float outerRim = smoothstep(0.45, 0.92, fresnel);
      chrome = mix(chrome, vec3(0.84, 0.93, 1.0), outerRim * 0.24);

      // Warm LazUs pink ambient bounce along the lower underside meniscus
      float pinkBounce = smoothstep(0.30, 0.94, N.y) * fresnel * 0.20;
      chrome = mix(chrome, vec3(1.0, 0.68, 0.87), pinkBounce);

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
 * 3x Retina Canvas 2D DynaPuff glyph pass + Float32 Sobel normal map (`u_normalTex`)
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
        antialias: true,
        depth: false,
        stencil: false,
        powerPreference: 'low-power',
      }) ??
      (canvas.getContext('experimental-webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: true,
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

    // Texture unit 0: Float32-baked Normal Map (R,G) + 3x Retina Alpha (B) + Shadow (A) with hardware LINEAR
    const normalTex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, normalTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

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

    const locNormalTex = gl.getUniformLocation(program, 'u_normalTex')
    const locMatcapTex = gl.getUniformLocation(program, 'u_matcapTex')
    const locTexSize = gl.getUniformLocation(program, 'u_texSize')
    const locTimeSec = gl.getUniformLocation(program, 'u_timeSec')
    const locHasMatcap = gl.getUniformLocation(program, 'u_hasMatcap')

    gl.uniform1i(locNormalTex, 0)
    gl.uniform1i(locMatcapTex, 1)

    let rafId = 0
    let isPaused = document.hidden
    let hasUploadedField = false
    let startTime = performance.now()
    let lastBakedWidthBucket = 0

    const bakeAndUploadText = (force = false) => {
      if (isDisposed || !container || !canvas) return
      const measuredW = Math.round(container.clientWidth || Math.min(window.innerWidth - 40, 350))
      const widthBucket = Math.round(measuredW / 8) * 8
      if (!force && hasUploadedField && widthBucket === lastBakedWidthBucket) return
      lastBakedWidthBucket = widthBucket

      const baked = rasterizeNameNormalField(displayText, measuredW, maxHeightPx)
      if (!baked) return

      const dpr = Math.min(window.devicePixelRatio || 1, 3)
      const pixelW = Math.max(1, Math.round(baked.cssWidth * dpr))
      const pixelH = Math.max(1, Math.round(baked.cssHeight * dpr))
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW
        canvas.height = pixelH
      }
      gl.viewport(0, 0, pixelW, pixelH)
      gl.clearColor(0, 0, 0, 0)

      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, normalTex)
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

    // Wait briefly for DynaPuff bubble font or bake on first animation frame + re-bake once fonts settle
    rafId = window.requestAnimationFrame((now) => {
      bakeAndUploadText(true)
      if (!isPaused) {
        renderFrame(now)
      }
    })

    if (typeof document.fonts !== 'undefined' && document.fonts.ready) {
      void Promise.allSettled([
        document.fonts.load('700 72px "DynaPuff"'),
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
      gl.deleteTexture(normalTex)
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

      {/* Accessible bubble-chrome fallback for reduced-motion, SSR, or WebGL-less devices */}
      {!showWebglCanvas && (
        <span
          aria-hidden="true"
          data-testid="liquid-chrome-fallback"
          className={`font-brand-bubble font-bold leading-[1.06] tracking-[-0.025em] text-center break-words max-w-full px-2 bg-gradient-to-b from-[#070E1E] via-[#3A68A8] to-[#060B18] bg-clip-text text-transparent drop-shadow-[0_10px_18px_rgba(24,24,27,0.22)] ${getFallbackFontSizeClass(
            displayText
          )}`}
        >
          {displayText}
        </span>
      )}

      {/* Real-time 3x Retina 3D Balloon Chrome WebGL Canvas */}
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
