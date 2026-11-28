import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import lazusGlitterSlimeSrc from '../../../assets/lazus-glitter-slime.webp'
import type { ViscousTiltSample } from '../hooks/useViscousGyroscope'

export interface ViscousGlitterCrownProps {
  tiltRef: RefObject<ViscousTiltSample>
  shouldReduceMotion?: boolean
}

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  varying vec2 v_uv;
  void main() {
    v_uv = a_position * 0.5 + 0.5;
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`

const FRAGMENT_SHADER_SOURCE = `
  precision mediump float;

  uniform sampler2D u_texture;
  uniform vec2 u_resolution;
  uniform vec2 u_imgSize;
  uniform float u_time;
  uniform vec2 u_tilt;
  uniform vec2 u_slimeFlow;
  uniform vec2 u_flowDeep;
  uniform vec2 u_flowMid;
  uniform vec2 u_flowFront;

  varying vec2 v_uv;

  vec2 mirrorUv(vec2 u) {
    return 1.0 - abs(mod(u, 2.0) - 1.0);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  // Procedural suspended glitter plane in viscous shear flow
  vec3 glitterPlane(
    vec2 aspectUv,
    float scale,
    vec2 flowOffset,
    vec2 tilt,
    float time,
    float radius,
    float starBoost
  ) {
    vec2 g = aspectUv * scale - flowOffset;
    vec2 cellId = floor(g);
    vec2 local = fract(g) - 0.5;

    vec2 h = hash22(cellId);
    vec2 h2 = hash22(cellId + vec2(17.3, 9.1));

    // Independent viscous micro-sway inside the thick pink gel
    float phase = h.x * 6.2831 + h.y * 3.1415;
    vec2 sway = vec2(
      sin(time * 0.48 + phase),
      cos(time * 0.41 + phase * 1.3)
    ) * 0.065;

    vec2 center = (h - 0.5) * 0.64 + sway;
    vec2 d = local - center;
    float dist = length(d);

    float flakeSize = radius * mix(0.62, 1.22, h2.x);
    float body = 1.0 - smoothstep(flakeSize * 0.35, flakeSize, dist);

    // Tumbling 3D facet normal reacting to gyroscope reflection angle + viscous shear
    float tumble = phase + (flowOffset.x * 1.9 - flowOffset.y * 1.7) + time * 0.32;
    vec3 facetNormal = normalize(vec3(cos(tumble) * 0.75, sin(tumble) * 0.75, 0.82));
    vec3 lightHalf = normalize(vec3(tilt.x * 0.92, -tilt.y * 0.92, 1.0));

    float specAngle = max(dot(facetNormal, lightHalf), 0.0);
    float glint = pow(specAngle, 14.0);
    float flash = pow(specAngle, 34.0);

    // Subtle 4-ray crystalline star glint on brightest aligned flakes
    vec2 rotD = vec2(
      d.x * cos(h2.y * 3.14) - d.y * sin(h2.y * 3.14),
      d.x * sin(h2.y * 3.14) + d.y * cos(h2.y * 3.14)
    );
    float crossRay =
      exp(-abs(rotD.x) * 46.0) * exp(-abs(rotD.y) * 9.5) +
      exp(-abs(rotD.y) * 46.0) * exp(-abs(rotD.x) * 9.5);
    float star = crossRay * flash * starBoost;

    // Palette: diamond white, icy rose, iridescent magenta, pearl chrome
    vec3 tintA = vec3(1.0, 0.97, 1.0);
    vec3 tintB = vec3(1.0, 0.62, 0.86);
    vec3 tintC = vec3(0.92, 0.95, 1.0);
    vec3 flakeTint = mix(mix(tintB, tintA, h2.y), tintC, flash * 0.65);

    float intensity = body * (0.24 + glint * 1.35) + star;
    return flakeTint * intensity;
  }

  void main() {
    float screenAspect = u_resolution.x / max(u_resolution.y, 1.0);
    float imgAspect = u_imgSize.x / max(u_imgSize.y, 1.0);

    // Top-down vertical coordinate: 0.0 at top bezel, 1.0 at bottom fade edge
    vec2 topDownUv = vec2(v_uv.x, 1.0 - v_uv.y);

    // Aspect-preserving cover coordinates for the pink slime swirl base
    vec2 texUv = topDownUv;
    if (screenAspect > imgAspect) {
      float s = imgAspect / screenAspect;
      texUv.y = (texUv.y - 0.5) * s + 0.5;
    } else {
      float s = screenAspect / imgAspect;
      texUv.x = (texUv.x - 0.5) * s + 0.5;
    }

    // Slow viscous gel deformation + continuous creeping drift toward tilted direction
    float t = u_time;
    float foldA = sin(texUv.y * 3.8 + t * 0.36 + u_slimeFlow.x * 2.4);
    float foldB = cos(texUv.x * 3.4 - t * 0.29 + u_slimeFlow.y * 2.4);
    vec2 gelShear = vec2(foldA * 0.022, foldB * 0.022) + u_tilt * 0.018;

    vec2 slimeUv = mirrorUv(texUv * 0.92 + 0.04 - u_slimeFlow * 0.38 + gelShear);
    vec3 baseColor = texture2D(u_texture, slimeUv).rgb;

    // Enrich pink-magenta gel depth & gyroscope wet specular highlight
    float luma = dot(baseColor, vec3(0.299, 0.587, 0.114));
    float wetCrest = smoothstep(0.72, 0.97, luma + (foldA * 0.06 + u_tilt.x * 0.05));
    baseColor = mix(baseColor, vec3(1.0, 0.44, 0.76), 0.10);
    baseColor += vec3(1.0, 0.94, 0.98) * wetCrest * 0.16;

    // Aspect-corrected coordinates so suspended glitter flakes stay circular on any viewport
    vec2 aspectUv = vec2((topDownUv.x - 0.5) * screenAspect, topDownUv.y);

    // 3 depth planes creeping at distinct Stokes terminal velocities for thick 3D gel parallax
    vec3 deepGlitter = glitterPlane(aspectUv, 25.0, u_flowDeep, u_tilt, t, 0.095, 0.25) * 0.46;
    vec3 midGlitter = glitterPlane(aspectUv + vec2(3.7, 1.9), 17.0, u_flowMid, u_tilt, t * 1.08, 0.088, 0.65) * 0.78;
    vec3 frontGlitter = glitterPlane(aspectUv + vec2(8.3, 5.1), 11.5, u_flowFront, u_tilt, t * 1.15, 0.080, 1.15) * 0.95;

    vec3 color = min(baseColor + deepGlitter + midGlitter + frontGlitter, vec3(1.0));

    // Soft wavy gel contour melting seamlessly into LiquidSilkBackground below
    float contourWave =
      0.036 * sin(topDownUv.x * 4.8 + u_slimeFlow.x * 3.0 + t * 0.25) +
      0.018 * cos(topDownUv.x * 9.2 - t * 0.20);
    float fadeMask = 1.0 - smoothstep(0.46 + contourWave, 0.97, topDownUv.y);

    // Premultiplied alpha output for halo-free blending over pink silk backdrop
    gl_FragColor = vec4(color * fadeMask, fadeMask);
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

function wrapPeriod(value: number, period: number): number {
  const m = value % period
  return m < 0 ? m + period : m
}

/**
 * Top full-bleed viscous pink slime & gyroscope-reactive glitter crown.
 * Uses an overdamped Stokes fluid integrator (zero spring bounce) so suspended glitter flakes
 * slowly ooze and shimmer toward whichever side the phone is tilted.
 */
export const ViscousGlitterCrown = memo(function ViscousGlitterCrown({
  tiltRef,
  shouldReduceMotion = false,
}: ViscousGlitterCrownProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isWebGLReady, setIsWebGLReady] = useState(false)

  useEffect(() => {
    if (shouldReduceMotion) return
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container || typeof window === 'undefined') return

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

    const uResolution = gl.getUniformLocation(program, 'u_resolution')
    const uImgSize = gl.getUniformLocation(program, 'u_imgSize')
    const uTime = gl.getUniformLocation(program, 'u_time')
    const uTilt = gl.getUniformLocation(program, 'u_tilt')
    const uSlimeFlow = gl.getUniformLocation(program, 'u_slimeFlow')
    const uFlowDeep = gl.getUniformLocation(program, 'u_flowDeep')
    const uFlowMid = gl.getUniformLocation(program, 'u_flowMid')
    const uFlowFront = gl.getUniformLocation(program, 'u_flowFront')

    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

    let rafId = 0
    let isDisposed = false
    let isPaused = document.hidden
    let hasStarted = false
    let lastNow = performance.now()
    const startEpoch = lastNow

    // Overdamped Stokes viscosity state (heavy slime drag, zero bounce)
    let smoothTiltX = 0
    let smoothTiltY = 0
    let velX = 0
    let velY = 0
    let slimeFlowX = 0
    let slimeFlowY = 0
    let deepFlowX = 0
    let deepFlowY = 0
    let midFlowX = 0
    let midFlowY = 0
    let frontFlowX = 0
    let frontFlowY = 0

    const resize = () => {
      if (isDisposed || !container || !canvas) return
      const rect = container.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = Math.max(1, Math.floor((rect.width || window.innerWidth) * dpr))
      const height = Math.max(1, Math.floor((rect.height || 300) * dpr))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      gl.viewport(0, 0, width, height)
      gl.uniform2f(uResolution, width, height)
    }

    const renderFrame = (now: number) => {
      if (isDisposed || isPaused) return

      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) * 0.001))
      lastNow = now
      const elapsed = (now - startEpoch) * 0.001

      const sample = tiltRef.current
      // Gentle autonomous drift blended in when device sits nearly still
      const ambientGx = Math.sin(elapsed * 0.42) * 0.14
      const ambientGy = Math.cos(elapsed * 0.33) * 0.1
      const targetGx = sample.gx + ambientGx * (1 - Math.min(1, Math.abs(sample.gx) * 1.4))
      const targetGy = sample.gy + ambientGy * (1 - Math.min(1, Math.abs(sample.gy) * 1.4))

      // Stage 1: Smooth MEMS gyro jitter (tau = 0.36s)
      const sensorAlpha = 1 - Math.exp(-dt / 0.36)
      smoothTiltX += (targetGx - smoothTiltX) * sensorAlpha
      smoothTiltY += (targetGy - smoothTiltY) * sensorAlpha

      // Stage 2: Viscous Stokes terminal velocity in thick gel (tau = 1.45s, zero overshoot)
      const MAX_CREEP_SPEED = 0.072
      const viscAlpha = 1 - Math.exp(-dt / 1.45)
      velX += (smoothTiltX * MAX_CREEP_SPEED - velX) * viscAlpha
      velY += (smoothTiltY * MAX_CREEP_SPEED - velY) * viscAlpha

      // Advect slime & 3 glitter depth planes continuously in cell-space (bounded period avoids float drift)
      slimeFlowX = wrapPeriod(slimeFlowX + velX * dt, 40)
      slimeFlowY = wrapPeriod(slimeFlowY + velY * dt, 40)
      deepFlowX = wrapPeriod(deepFlowX + velX * dt * 25.0 * 0.42, 256)
      deepFlowY = wrapPeriod(deepFlowY + velY * dt * 25.0 * 0.42, 256)
      midFlowX = wrapPeriod(midFlowX + velX * dt * 17.0 * 0.78, 256)
      midFlowY = wrapPeriod(midFlowY + velY * dt * 17.0 * 0.78, 256)
      frontFlowX = wrapPeriod(frontFlowX + velX * dt * 11.5 * 1.16, 256)
      frontFlowY = wrapPeriod(frontFlowY + velY * dt * 11.5 * 1.16, 256)

      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform1f(uTime, elapsed)
      gl.uniform2f(uTilt, smoothTiltX, smoothTiltY)
      gl.uniform2f(uSlimeFlow, slimeFlowX, slimeFlowY)
      gl.uniform2f(uFlowDeep, deepFlowX, deepFlowY)
      gl.uniform2f(uFlowMid, midFlowX, midFlowY)
      gl.uniform2f(uFlowFront, frontFlowX, frontFlowY)

      gl.drawArrays(gl.TRIANGLES, 0, 6)
      rafId = window.requestAnimationFrame(renderFrame)
    }

    const image = new Image()
    image.decoding = 'async'
    image.onload = () => {
      if (isDisposed) return
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      gl.uniform2f(uImgSize, image.naturalWidth || 840, image.naturalHeight || 655)
      resize()

      if (!hasStarted) {
        hasStarted = true
        setIsWebGLReady(true)
        lastNow = performance.now()
        if (!isPaused) {
          rafId = window.requestAnimationFrame(renderFrame)
        }
      }
    }
    image.src = lazusGlitterSlimeSrc

    const handleVisibilityChange = () => {
      isPaused = document.hidden
      if (!isPaused && !isDisposed && hasStarted) {
        lastNow = performance.now()
        rafId = window.requestAnimationFrame(renderFrame)
      } else if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize)
      resizeObserver.observe(container)
    } else {
      window.addEventListener('resize', resize, { passive: true })
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      isDisposed = true
      if (rafId) window.cancelAnimationFrame(rafId)
      if (resizeObserver) {
        resizeObserver.disconnect()
      } else {
        window.removeEventListener('resize', resize)
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      gl.deleteTexture(texture)
      gl.deleteBuffer(positionBuffer)
      gl.deleteProgram(program)
      gl.deleteShader(vertexShader)
      gl.deleteShader(fragmentShader)
    }
  }, [shouldReduceMotion, tiltRef])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="viscous-glitter-crown"
      className="absolute inset-x-0 top-0 h-[290px] sm:h-[320px] pointer-events-none select-none overflow-hidden z-0"
    >
      {/* Instant frame-0, SSR, and reduced-motion pink glitter slime fallback with seamless bottom mask */}
      <img
        src={lazusGlitterSlimeSrc}
        alt=""
        decoding="async"
        style={{
          maskImage:
            'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.88) 48%, rgba(0,0,0,0) 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.88) 48%, rgba(0,0,0,0) 100%)',
        }}
        className={`absolute inset-0 w-full h-full object-cover object-top transition-opacity duration-500 ${
          isWebGLReady && !shouldReduceMotion ? 'opacity-0' : 'opacity-95'
        }`}
      />

      {/* Real-time WebGL viscous gel + multi-depth Stokes glitter suspension */}
      {!shouldReduceMotion && (
        <canvas
          ref={canvasRef}
          data-testid="viscous-glitter-canvas"
          className={`absolute inset-0 w-full h-full block transition-opacity duration-500 ${
            isWebGLReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  )
})
