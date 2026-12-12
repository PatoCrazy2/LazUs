import React, { memo, useEffect, useRef, useState } from 'react'
import {
  liquidSilkBackdropStore,
  SILK_EPOCH_MS,
} from '../../lib/liquidSilkBackdropStore'
import { LIQUID_SILK_AMBIENT_GLSL } from '../../lib/liquidSilkShader'
import {
  createMutableSilkColors,
  silkThemeStore,
  stepSilkColors,
} from '../../lib/silkThemeStore'

export interface LiquidCrystalCardProps {
  children: React.ReactNode
  className?: string
  /** Corner radius in CSS pixels (default 34px, matching vincula-screen.png). */
  radius?: number
  /** Frosted milky-white glass interior (used for the sealed envelope). Animated smoothly without recreating WebGL. */
  frosted?: boolean
  /** Pauses the rAF loop while keeping the WebGL context alive (e.g. inactive tab). */
  paused?: boolean
}

// Overscan around the card so diffused rose-plum drop shadow never clips
const CARD_BLEED_PX = 30

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`

const FRAGMENT_SHADER_SOURCE = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif

  uniform vec2 u_canvasCss;
  uniform float u_dpr;
  uniform float u_bleed;
  uniform vec2 u_cardSize;
  uniform vec4 u_cardRect;
  uniform vec2 u_viewport;
  uniform float u_radius;
  uniform float u_time;
  uniform float u_intensity;
  uniform float u_frost;

  ${LIQUID_SILK_AMBIENT_GLSL}

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  // Light 5-tap crystalline optical polish in the card center; razor-sharp inside the 22px bevel
  vec3 sampleClearCrystalSilk(vec2 centerUv, float radiusPx) {
    vec3 centerCol = sampleAmbientLiquidSilk(centerUv, u_viewport, u_time, u_intensity);
    if (radiusPx <= 1.5) {
      return centerCol;
    }

    vec2 off = (vec2(radiusPx) / max(u_viewport, vec2(1.0))) * 0.75;
    vec3 acc = centerCol * 0.44;
    acc += sampleAmbientLiquidSilk(centerUv + vec2(off.x, off.y), u_viewport, u_time, u_intensity) * 0.14;
    acc += sampleAmbientLiquidSilk(centerUv + vec2(-off.x, off.y), u_viewport, u_time, u_intensity) * 0.14;
    acc += sampleAmbientLiquidSilk(centerUv + vec2(off.x, -off.y), u_viewport, u_time, u_intensity) * 0.14;
    acc += sampleAmbientLiquidSilk(centerUv + vec2(-off.x, -off.y), u_viewport, u_time, u_intensity) * 0.14;
    return acc;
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

    // Soft floating theme-matched drop shadow derived from deepest silk stop (u_silk_c0)
    vec2 shadowOffset = vec2(0.0, 14.0);
    float dShadow = sdRoundedBox(p - shadowOffset, halfSize - vec2(5.0), max(4.0, r - 4.0));
    float outerShadowAlpha = (1.0 - smoothstep(-8.0, 26.0, dShadow)) * 0.21;
    vec3 shadowRgb = u_silk_c0 * 0.52;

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

    // Near-clear glass interior (~3.8px micro-blur), deeper milky frost (~11px) when u_frost -> 1
    float blurPx = mix(1.0, mix(3.8, 11.0, u_frost), smoothstep(0.0, 0.85, u));
    vec3 bg = sampleClearCrystalSilk(baseScreenUv + refractUv, blurPx);

    // Subtle prism chromatic dispersion right inside the curved glass bevel
    float prismAmt = (1.0 - u) * 0.16;
    if (prismAmt > 0.006) {
      float rCh = sampleAmbientSilkBase(baseScreenUv + refractUv * (1.0 - prismAmt), u_viewport, u_time, u_intensity).r;
      float bCh = sampleAmbientSilkBase(baseScreenUv + refractUv * (1.0 + prismAmt), u_viewport, u_time, u_intensity).b;
      bg.r = mix(bg.r, rCh, (1.0 - u) * 0.45);
      bg.b = mix(bg.b, bCh, (1.0 - u) * 0.45);
    }

    // Soft crystalline cushion tint derived from active silk crest (or frosted milky-white when u_frost -> 1)
    vec3 clearTint = mix(vec3(1.0), u_silk_c3, 0.72);
    vec3 frostTint = mix(vec3(1.0), u_silk_c3, 0.14);
    vec3 glassColor = mix(bg, mix(clearTint, frostTint, u_frost), mix(0.18, 0.68, u_frost));

    // Subtle internal-reflection thickness crease (~4.6px inside edge) tinted by active silk theme
    float rimGroove = exp(-pow((inward - 4.6) / 2.6, 2.0));
    vec3 rimGrooveRgb = mix(u_silk_c0, u_silk_c1, 0.45);
    glassColor = mix(glassColor, rimGrooveRgb, rimGroove * mix(0.22, 0.08, u_frost));

    // Dual-lobe "wet crystal" BRDF confined strictly to the 22px curved bevel (zero center wash)
    float rimMask = pow(1.0 - u, 1.40);
    float rimCoreMask = pow(1.0 - u, 1.80);

    vec3 keyLight = normalize(vec3(-0.50, -0.76, 0.41));
    float ndlTop = max(dot(N, keyLight), 0.0);
    float wetTopBroad = pow(ndlTop, 6.0) * rimMask;
    float wetTopCore = pow(ndlTop, 20.0) * rimCoreMask;

    vec3 rimLight = normalize(vec3(0.32, 0.84, 0.44));
    float ndlBot = max(dot(N, rimLight), 0.0);
    float wetBotBroad = pow(ndlBot, 5.5) * rimMask;
    float wetBotCore = pow(ndlBot, 18.0) * rimCoreMask;

    vec3 sideGlint = normalize(vec3(0.68, -0.52, 0.51));
    float wetSide = pow(max(dot(N, sideGlint), 0.0), 16.0) * rimCoreMask;

    vec3 wetHighlight =
      vec3(1.0, 0.96, 0.99) * (wetTopBroad * 0.56 + wetBotBroad * 0.50) +
      vec3(1.0, 1.0, 1.0) * (wetTopCore * 0.78 + wetBotCore * 0.68 + wetSide * 0.34);

    glassColor += wetHighlight;

    // Crisp, luminous 1.6px outer specular lip hugging the glass contour
    float razorRim = exp(-pow(inward / 1.55, 1.90));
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

/**
 * Real-time 3D WebGL SDF Optical Liquid Crystal Card synchronized via `SILK_EPOCH_MS`
 * with the procedural `LiquidSilkBackground` (`LIQUID_SILK_AMBIENT_GLSL`).
 * Zero image textures — boots instantaneously on frame 0 with 22px curved lens edge refraction.
 */
export const LiquidCrystalCard = memo(function LiquidCrystalCard({
  children,
  className = '',
  radius = 34,
  frosted = false,
  paused = false,
}: LiquidCrystalCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const frostedRef = useRef(frosted)
  const pausedRef = useRef(paused)
  const resumeRafRef = useRef<(() => void) | null>(null)
  const [isWebGLReady, setIsWebGLReady] = useState(false)

  useEffect(() => {
    frostedRef.current = frosted
  }, [frosted])

  useEffect(() => {
    pausedRef.current = paused
    if (!paused) {
      resumeRafRef.current?.()
    }
  }, [paused])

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
    const uRadius = gl.getUniformLocation(program, 'u_radius')
    const uTime = gl.getUniformLocation(program, 'u_time')
    const uIntensity = gl.getUniformLocation(program, 'u_intensity')
    const uFrost = gl.getUniformLocation(program, 'u_frost')
    const uSilkC0 = gl.getUniformLocation(program, 'u_silk_c0')
    const uSilkC1 = gl.getUniformLocation(program, 'u_silk_c1')
    const uSilkC2 = gl.getUniformLocation(program, 'u_silk_c2')
    const uSilkC3 = gl.getUniformLocation(program, 'u_silk_c3')

    const silkColors = createMutableSilkColors(silkThemeStore.getPalette())

    let rafId = 0
    let isDisposed = false
    let isPaused = document.hidden || pausedRef.current
    let currentFrost = frostedRef.current ? 1.0 : 0.0

    const syncGeometryAndDraw = (now: number) => {
      if (isDisposed || document.hidden || pausedRef.current) {
        rafId = 0
        return
      }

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
      const { pulseActive } = liquidSilkBackdropStore.getSnapshot()
      const targetFrost = frostedRef.current ? 1.0 : 0.0
      currentFrost += (targetFrost - currentFrost) * 0.14
      if (Math.abs(targetFrost - currentFrost) < 0.002) {
        currentFrost = targetFrost
      }
      stepSilkColors(silkColors, silkThemeStore.getPalette(), 0.1)

      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(uCanvasCss, canvasCssW, canvasCssH)
      gl.uniform1f(uDpr, dpr)
      gl.uniform1f(uBleed, CARD_BLEED_PX)
      gl.uniform2f(uCardSize, cardW, cardH)
      gl.uniform4f(uCardRect, rect.left, rect.top, cardW, cardH)
      gl.uniform3f(uSilkC0, silkColors[0], silkColors[1], silkColors[2])
      gl.uniform3f(uSilkC1, silkColors[3], silkColors[4], silkColors[5])
      gl.uniform3f(uSilkC2, silkColors[6], silkColors[7], silkColors[8])
      gl.uniform3f(uSilkC3, silkColors[9], silkColors[10], silkColors[11])
      gl.uniform2f(
        uViewport,
        Math.max(1, window.innerWidth),
        Math.max(1, window.innerHeight)
      )
      gl.uniform1f(uRadius, radius)
      gl.uniform1f(uTime, elapsed)
      gl.uniform1f(uIntensity, pulseActive ? 1.2 : 1.0)
      gl.uniform1f(uFrost, currentFrost)

      gl.drawArrays(gl.TRIANGLES, 0, 6)
      rafId = window.requestAnimationFrame(syncGeometryAndDraw)
    }

    const scheduleDraw = () => {
      if (isDisposed || document.hidden || pausedRef.current || rafId !== 0) return
      rafId = window.requestAnimationFrame(syncGeometryAndDraw)
    }

    const handleVisibilityChange = () => {
      isPaused = document.hidden || pausedRef.current
      if (!isPaused) {
        scheduleDraw()
      } else if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    resumeRafRef.current = scheduleDraw
    setIsWebGLReady(true)
    if (!isPaused) {
      scheduleDraw()
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      isDisposed = true
      resumeRafRef.current = null
      if (rafId) window.cancelAnimationFrame(rafId)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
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
      className={`relative ${isWebGLReady ? '' : frosted ? 'liquid-crystal-card bg-white/75 backdrop-blur-md' : 'liquid-crystal-card'} ${className}`}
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
