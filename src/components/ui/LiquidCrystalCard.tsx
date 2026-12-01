import React, { memo, useEffect, useRef, useState } from 'react'
import authLiquidBgDesktop from '../../assets/auth-liquid-bg-desktop.webp'
import authLiquidBgMobile from '../../assets/auth-liquid-bg.webp'
import { SILK_EPOCH_MS } from '../../lib/liquidSilkBackdropStore'

export interface LiquidCrystalCardProps {
  children: React.ReactNode
  className?: string
  /** Corner radius in CSS pixels (default 34px, matching vincula-screen.png). */
  radius?: number
}

// Overscan around the card so diffused rose-plum drop shadow never clips
const CARD_BLEED_PX = 30
const POT_TEX_W = 512
const POT_TEX_H = 1024

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`

const FRAGMENT_SHADER_SOURCE = `
  precision highp float;

  uniform sampler2D u_silkTex;
  uniform vec2 u_canvasCss;
  uniform float u_dpr;
  uniform float u_bleed;
  uniform vec2 u_cardSize;
  uniform vec4 u_cardRect;
  uniform vec2 u_viewport;
  uniform vec2 u_imgAspectVec;
  uniform float u_radius;
  uniform float u_time;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  // Exact live wave field synchronized with LiquidSilkBackground.tsx
  vec3 sampleLiveSilk(vec2 screenUv, float mipBias) {
    float screenAspect = u_viewport.x / max(u_viewport.y, 1.0);
    float imgAspect = u_imgAspectVec.x / max(u_imgAspectVec.y, 1.0);

    vec2 uv = clamp(screenUv, 0.0, 1.0);
    if (screenAspect > imgAspect) {
      float scale = imgAspect / screenAspect;
      uv.y = (uv.y - 0.5) * scale + 0.5;
    } else {
      float scale = screenAspect / imgAspect;
      uv.x = (uv.x - 0.5) * scale + 0.5;
    }

    uv = (uv - 0.5) / 1.10 + 0.5;

    float t = u_time;
    float w1 = sin(uv.y * 2.6 + t * 0.34 + cos(uv.x * 2.1 - t * 0.22));
    float w2 = cos(uv.x * 2.3 - t * 0.28 + sin(uv.y * 2.4 + t * 0.20));
    float w3 = sin((uv.x * 0.7 + uv.y * 0.9) * 3.1 - t * 0.40);

    vec2 ripple = vec2(
      w1 * 0.018 + w3 * 0.008,
      w2 * 0.018 - w3 * 0.007
    );

    vec2 warpedUv = clamp(uv + ripple, 0.002, 0.998);
    vec3 col = texture2D(u_silkTex, warpedUv, mipBias).rgb;

    float crest = (w1 * 0.45 + w2 * 0.35 + w3 * 0.20) * 0.5 + 0.5;
    float sheen = smoothstep(0.68, 1.0, crest) * 0.055;
    return min(col + vec3(sheen), vec3(1.0));
  }

  // Light, crystalline 9-tap optical polish (near-clear glass center with silky micro-diffusion)
  vec3 sampleClearCrystalSilk(vec2 centerUv, float radiusPx, float mipBias) {
    if (radiusPx <= 1.5) {
      return sampleLiveSilk(centerUv, mipBias);
    }

    vec2 invVp = 1.0 / max(u_viewport, vec2(1.0));
    vec3 acc = sampleLiveSilk(centerUv, mipBias) * 0.28;
    float totalW = 0.28;

    for (int i = 1; i <= 8; i++) {
      float fi = float(i);
      float rNorm = sqrt(fi / 8.5);
      float theta = fi * 2.39996323;
      vec2 offset = vec2(cos(theta), sin(theta)) * (rNorm * radiusPx) * invVp;
      float w = 1.0 - rNorm * 0.35;
      acc += sampleLiveSilk(centerUv + offset, mipBias) * w;
      totalW += w;
    }

    return acc / totalW;
  }

  void main() {
    // Convert WebGL fragment coord (bottom-left origin) to CSS canvas coord (top-left origin)
    vec2 canvasPos = vec2(
      gl_FragCoord.x / u_dpr,
      u_canvasCss.y - gl_FragCoord.y / u_dpr
    );

    vec2 cardPos = canvasPos - vec2(u_bleed);
    vec2 halfSize = u_cardSize * 0.5;
    vec2 p = cardPos - halfSize;

    float r = min(u_radius, min(halfSize.x, halfSize.y) - 1.0);
    float d = sdRoundedBox(p, halfSize, r);

    // Soft floating rose-plum drop shadow + subtle warm caustic bloom beneath bottom edge
    vec2 shadowOffset = vec2(0.0, 14.0);
    float dShadow = sdRoundedBox(p - shadowOffset, halfSize - vec2(5.0), max(4.0, r - 4.0));
    float outerShadowAlpha = (1.0 - smoothstep(-8.0, 26.0, dShadow)) * 0.21;
    vec3 shadowRgb = vec3(0.44, 0.05, 0.27);

    if (d > 0.8) {
      gl_FragColor = vec4(shadowRgb * outerShadowAlpha, outerShadowAlpha);
      return;
    }

    float glassAlpha = 1.0 - smoothstep(-0.65, 0.65, d);
    float inward = max(0.0, -d);

    // Analytical 2D outward unit normal of the rounded-rect silhouette
    float eps = 0.6;
    vec2 grad = vec2(
      sdRoundedBox(p + vec2(eps, 0.0), halfSize, r) - sdRoundedBox(p - vec2(eps, 0.0), halfSize, r),
      sdRoundedBox(p + vec2(0.0, eps), halfSize, r) - sdRoundedBox(p - vec2(0.0, eps), halfSize, r)
    );
    float gradLen = length(grad);
    vec2 outDir = gradLen > 0.0001 ? grad / gradLen : vec2(0.0, -1.0);

    // Thick 22px curved crystal bevel with pronounced optical slope + subtle lens dome
    float bevelWidth = 22.0;
    float u = clamp(inward / bevelWidth, 0.0, 1.0);
    float bevelSlope = pow(1.0 - u, 1.72) * 1.95;
    vec2 domeTilt = (p / max(halfSize, vec2(1.0))) * 0.065;
    vec3 N = normalize(vec3(outDir * bevelSlope + domeTilt, 1.0));

    // True viewport UV directly behind this pixel
    vec2 baseScreenUv = (u_cardRect.xy + cardPos) / max(u_viewport, vec2(1.0));

    // Pronounced Snell lens refraction in the 22px outer rim (~48px bend!) + gentle magnification inside
    float rimLensCurve = pow(1.0 - u, 1.35);
    vec2 refractPx = -N.xy * (48.0 * rimLensCurve + 5.0);
    vec2 refractUv = refractPx / max(u_viewport, vec2(1.0));

    // Near-clear glass interior (~4.5px micro-blur), razor-sharp (1.0px) inside the refractive bevel
    float blurPx = mix(1.0, 4.5, smoothstep(0.0, 0.85, u));
    float mipBias = mix(0.0, 0.65, smoothstep(0.0, 0.85, u));

    vec3 bg = sampleClearCrystalSilk(baseScreenUv + refractUv, blurPx, mipBias);

    // Subtle prism chromatic dispersion right inside the curved glass bevel
    float prismAmt = (1.0 - u) * 0.16;
    if (prismAmt > 0.006) {
      float rCh = sampleLiveSilk(baseScreenUv + refractUv * (1.0 - prismAmt), 0.0).r;
      float bCh = sampleLiveSilk(baseScreenUv + refractUv * (1.0 + prismAmt), 0.0).b;
      bg.r = mix(bg.r, rCh, (1.0 - u) * 0.50);
      bg.b = mix(bg.b, bCh, (1.0 - u) * 0.50);
    }

    // Minimal crystalline rose tint (keeps center ultra-transparent & vibrant, zero center sheen)
    // Only compresses extreme >0.84 background whites slightly so wet white rim highlights gleam!
    float bgLuma = dot(bg, vec3(0.299, 0.587, 0.114));
    bg = mix(bg, vec3(0.97, 0.75, 0.88), smoothstep(0.80, 1.0, bgLuma) * 0.28);
    vec3 glassColor = mix(bg, vec3(1.0, 0.83, 0.92), 0.075);

    // Subtle internal-reflection rose thickness crease (~4.6px inside edge) so rim thickness reads clearly
    float rimGroove = exp(-pow((inward - 4.6) / 2.6, 2.0));
    glassColor = mix(glassColor, vec3(0.82, 0.39, 0.66), rimGroove * 0.22);

    // Dual-lobe "wet crystal" BRDF concentrated strictly on the top-left & bottom curved lips:
    // 1. Top-left corner & upper curved lip
    vec3 keyLight = normalize(vec3(-0.50, -0.76, 0.41));
    float ndlTop = max(dot(N, keyLight), 0.0);
    float wetTopBroad = pow(ndlTop, 6.5) * (1.0 - u * 0.74);
    float wetTopCore = pow(ndlTop, 22.0) * (1.0 - u * 0.85);

    // 2. Bottom curved lip & bottom-right caustic catchlight
    vec3 rimLight = normalize(vec3(0.32, 0.84, 0.44));
    float ndlBot = max(dot(N, rimLight), 0.0);
    float wetBotBroad = pow(ndlBot, 6.0) * (1.0 - u * 0.72);
    float wetBotCore = pow(ndlBot, 20.0) * (1.0 - u * 0.84);

    // 3. Delicate grazing catchlight on opposite corners so all 4 curves feel sculpted
    vec3 sideGlint = normalize(vec3(0.68, -0.52, 0.51));
    float wetSide = pow(max(dot(N, sideGlint), 0.0), 18.0) * (1.0 - u * 0.88);

    vec3 wetHighlight =
      vec3(1.0, 0.96, 0.99) * (wetTopBroad * 0.56 + wetBotBroad * 0.50) +
      vec3(1.0, 1.0, 1.0) * (wetTopCore * 0.72 + wetBotCore * 0.64 + wetSide * 0.30);

    glassColor += wetHighlight;

    // 4. Crisp, luminous 1.7px outer specular lip hugging the glass contour
    float razorRim = exp(-pow(inward / 1.65, 1.85));
    float topBottomBoost = 0.68 + 0.32 * abs(outDir.y);
    vec3 outerLipColor = mix(vec3(1.0, 0.90, 0.96), vec3(1.0, 1.0, 1.0), topBottomBoost);
    glassColor = mix(glassColor, outerLipColor, clamp(razorRim * 0.95, 0.0, 0.97));

    glassColor = clamp(glassColor, 0.0, 1.0);

    // Composite outer floating shadow behind anti-aliased glass silhouette
    float outAlpha = glassAlpha + outerShadowAlpha * (1.0 - glassAlpha);
    vec3 outPremul =
      glassColor * glassAlpha + shadowRgb * outerShadowAlpha * (1.0 - glassAlpha);

    gl_FragColor = vec4(outPremul, outAlpha);
  }
`

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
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

function getOrientationAsset(): string {
  if (typeof window === 'undefined') return authLiquidBgMobile
  return window.innerWidth > window.innerHeight ? authLiquidBgDesktop : authLiquidBgMobile
}

function buildPotMipSource(img: HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  if (typeof document === 'undefined') return img
  const offscreen = document.createElement('canvas')
  offscreen.width = POT_TEX_W
  offscreen.height = POT_TEX_H
  const ctx = offscreen.getContext('2d')
  if (!ctx) return img
  ctx.drawImage(img, 0, 0, POT_TEX_W, POT_TEX_H)
  return offscreen
}

/**
 * Real-time 3D WebGL SDF Optical Liquid Crystal Card (`vincula-screen.png` aesthetic).
 * Near-clear crystal interior (~4.5px micro-polish), strong 22px curved lens edge refraction,
 * clean reflection-free center, and intense wet specular highlights on top-left & bottom curves.
 */
export const LiquidCrystalCard = memo(function LiquidCrystalCard({
  children,
  className = '',
  radius = 34,
}: LiquidCrystalCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isWebGLReady, setIsWebGLReady] = useState(false)

  useEffect(() => {
    const cardEl = cardRef.current
    const canvas = canvasRef.current
    if (!cardEl || !canvas || typeof window === 'undefined') return

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (prefersReducedMotion) return

    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
      preserveDrawingBuffer: false,
    })

    if (!gl) return

    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE)
    const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE)
    if (!vertexShader || !fragmentShader) return

    const program = gl.createProgram()
    if (!program) {
      gl.deleteShader(vertexShader)
      gl.deleteShader(fragmentShader)
      return
    }

    gl.attachShader(program, vertexShader)
    gl.attachShader(program, fragmentShader)
    gl.linkProgram(program)

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      gl.deleteShader(vertexShader)
      gl.deleteShader(fragmentShader)
      return
    }

    gl.useProgram(program)

    const positionBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    )

    const positionLocation = gl.getAttribLocation(program, 'a_position')
    gl.enableVertexAttribArray(positionLocation)
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0)

    const uCanvasCss = gl.getUniformLocation(program, 'u_canvasCss')
    const uDpr = gl.getUniformLocation(program, 'u_dpr')
    const uBleed = gl.getUniformLocation(program, 'u_bleed')
    const uCardSize = gl.getUniformLocation(program, 'u_cardSize')
    const uCardRect = gl.getUniformLocation(program, 'u_cardRect')
    const uViewport = gl.getUniformLocation(program, 'u_viewport')
    const uImgAspectVec = gl.getUniformLocation(program, 'u_imgAspectVec')
    const uRadius = gl.getUniformLocation(program, 'u_radius')
    const uTime = gl.getUniformLocation(program, 'u_time')

    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

    let rafId = 0
    let isDisposed = false
    let isPaused = document.hidden
    let hasStartedLoop = false
    let currentSrc = ''

    const syncGeometryAndDraw = (now: number) => {
      if (isDisposed || isPaused) return

      const rect = cardEl.getBoundingClientRect()
      const cardW = Math.max(1, rect.width)
      const cardH = Math.max(1, rect.height)
      const canvasCssW = cardW + CARD_BLEED_PX * 2
      const canvasCssH = cardH + CARD_BLEED_PX * 2
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pxW = Math.max(1, Math.round(canvasCssW * dpr))
      const pxH = Math.max(1, Math.round(canvasCssH * dpr))

      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW
        canvas.height = pxH
        gl.viewport(0, 0, pxW, pxH)
      }

      const elapsed = (now - SILK_EPOCH_MS) * 0.001

      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(uCanvasCss, canvasCssW, canvasCssH)
      gl.uniform1f(uDpr, dpr)
      gl.uniform1f(uBleed, CARD_BLEED_PX)
      gl.uniform2f(uCardSize, cardW, cardH)
      gl.uniform4f(uCardRect, rect.left, rect.top, cardW, cardH)
      gl.uniform2f(
        uViewport,
        Math.max(1, window.innerWidth),
        Math.max(1, window.innerHeight)
      )
      gl.uniform1f(uRadius, radius)
      gl.uniform1f(uTime, elapsed)

      gl.drawArrays(gl.TRIANGLES, 0, 6)
      rafId = window.requestAnimationFrame(syncGeometryAndDraw)
    }

    const loadSilkTexture = () => {
      const targetSrc = getOrientationAsset()
      if (targetSrc === currentSrc) return
      currentSrc = targetSrc

      const img = new Image()
      img.decoding = 'async'
      img.onload = () => {
        if (isDisposed || currentSrc !== targetSrc) return
        const potSource = buildPotMipSource(img)
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, potSource)
        if (potSource instanceof HTMLCanvasElement) {
          gl.generateMipmap(gl.TEXTURE_2D)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        } else {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        }
        gl.uniform2f(uImgAspectVec, img.naturalWidth || 941, img.naturalHeight || 1672)

        if (!hasStartedLoop) {
          hasStartedLoop = true
          setIsWebGLReady(true)
          if (!isPaused) {
            rafId = window.requestAnimationFrame(syncGeometryAndDraw)
          }
        }
      }
      img.src = targetSrc
    }

    const handleWindowResize = () => {
      loadSilkTexture()
    }

    const handleVisibilityChange = () => {
      isPaused = document.hidden
      if (!isPaused && !isDisposed && hasStartedLoop) {
        rafId = window.requestAnimationFrame(syncGeometryAndDraw)
      } else if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    loadSilkTexture()
    window.addEventListener('resize', handleWindowResize, { passive: true })
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      isDisposed = true
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', handleWindowResize)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      gl.deleteTexture(texture)
      gl.deleteBuffer(positionBuffer)
      gl.deleteProgram(program)
      gl.deleteShader(vertexShader)
      gl.deleteShader(fragmentShader)
    }
  }, [radius])

  return (
    <div
      ref={cardRef}
      style={{ borderRadius: `${radius}px` }}
      className={`relative ${isWebGLReady ? '' : 'liquid-crystal-card'} ${className}`}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-testid="liquid-crystal-card-webgl"
        style={{
          top: `-${CARD_BLEED_PX}px`,
          left: `-${CARD_BLEED_PX}px`,
          width: `calc(100% + ${CARD_BLEED_PX * 2}px)`,
          height: `calc(100% + ${CARD_BLEED_PX * 2}px)`,
        }}
        className={`pointer-events-none select-none absolute z-0 block transition-opacity duration-300 ${
          isWebGLReady ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div className="relative z-10">{children}</div>
    </div>
  )
})
