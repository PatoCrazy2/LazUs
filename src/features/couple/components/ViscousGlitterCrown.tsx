import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import type { ViscousTiltSample } from '../hooks/useViscousGyroscope'

export interface VisorBoxRect {
  x: number
  y: number
  width: number
  height: number
  radius: number
}

export interface ViscousGlitterCrownProps {
  tiltRef: RefObject<ViscousTiltSample>
  shouldReduceMotion?: boolean
  /** Corner radius in CSS pixels matching LiquidCrystalCard (default 34px). */
  radius?: number
  /**
   * Optional live box rectangle driven on a fixed full-viewport canvas (zero buffer
   * reallocation during animations -> 60fps flicker-free movement & fullscreen expansion).
   */
  boxRectRef?: RefObject<VisorBoxRect | null>
  /** Set true when pairing with `boxRectRef` on a fixed full-viewport container (bleed = 0). */
  fullViewportCanvas?: boolean
}

// Overscan around the visor so the soft ambient rose glow & shadow never clip
const CARD_BLEED_PX = 28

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
  uniform vec2 u_cardSize;
  uniform vec2 u_boxOffset;
  uniform float u_bleed;
  uniform float u_dpr;
  uniform float u_radius;
  uniform vec2 u_tilt;
  uniform vec2 u_slosh;
  uniform vec2 u_creep;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  // Bounded container deformation: liquid silk billows toward tilted wall & compresses softly at edges
  vec2 deformSilkCoords(vec2 uv, float aspect, vec2 slosh) {
    vec2 centered = uv - 0.5;
    vec2 wallCompliance = clamp(1.0 - centered * centered * 2.1, 0.22, 1.0);
    vec2 displacedUv = uv - slosh * wallCompliance * 0.46;
    return vec2((displacedUv.x - 0.5) * aspect, displacedUv.y - 0.5);
  }

  // C-infinity trochoidal wave shaping: taut, crisp silk pleats without hard kinks
  float trochoid(float x) {
    return sin(x + 0.54 * sin(x));
  }

  // C-infinity harmonic domain-warped liquid satin height field (zero grain, zero loops)
  // Sweeps diagonally from top-left toward bottom-right with crisp nested silk pleats
  float evalSilkDrape(vec2 aspectPos, vec2 creep, vec2 slosh) {
    vec2 p = aspectPos * 2.35 - creep;

    // Stage 1: Broad sweeping S-curve drape
    vec2 w1 = vec2(
      sin(p.y * 2.15 - p.x * 0.95 + 0.65),
      cos(p.x * 1.90 + p.y * 0.90 + 1.25)
    );
    vec2 q = p + w1 * 0.58 + slosh * 0.28;

    // Stage 2: Nested C-shaped satin lobes & fluid cross-folds
    vec2 w2 = vec2(
      sin(q.y * 3.25 + q.x * 1.65 + 2.10),
      cos(q.x * 2.80 - q.y * 1.75 + 0.45)
    );
    vec2 r = q + w2 * 0.36;

    // Stage 3: Taut primary diagonal drape + curved lobes + fine nested silk pleats
    float mainDrape = trochoid(r.x * 2.15 - r.y * 1.55 + 0.35);
    float sideLobe = trochoid(r.x * 1.65 + r.y * 2.60 + 1.85);
    float finePleat = sin(r.x * 4.10 - r.y * 3.15 + mainDrape * 1.55);

    float raw = mainDrape * 0.48 + sideLobe * 0.34 + finePleat * 0.18;
    return raw * 0.5 + 0.5;
  }

  // Base chromatic silk color (also used for prism dispersion inside the 22px crystal bevel)
  vec3 evalSilkBaseColor(vec2 uv, float aspect) {
    vec2 pos = deformSilkCoords(uv, aspect, u_slosh);
    float h = evalSilkDrape(pos, u_creep, u_slosh);

    vec3 deepFuchsia = vec3(0.860, 0.145, 0.555);    // #DB258E crisp deep rose-fuchsia crease
    vec3 vividHotPink = vec3(0.985, 0.305, 0.680);   // #FB4EAD luminous hot-pink satin body
    vec3 pastelSilk = vec3(1.000, 0.635, 0.840);     // #FFA2D6 creamy pastel-pink slope
    vec3 pearlBlush = vec3(1.000, 0.870, 0.948);     // #FFDEF2 pearlescent silk crest

    vec3 col = mix(deepFuchsia, vividHotPink, smoothstep(0.10, 0.42, h));
    col = mix(col, pastelSilk, smoothstep(0.40, 0.74, h));
    col = mix(col, pearlBlush, smoothstep(0.72, 0.95, h));
    return col;
  }

  // Full 3D high-gloss pearl-pink liquid satin with crisp studio clearcoat reflections
  vec3 sampleLiquidPinkSatin(vec2 uv, float aspect) {
    vec2 pos = deformSilkCoords(uv, aspect, u_slosh);

    // High-definition central-difference 3D surface normal of the taut silk pleats
    float eps = 0.011;
    float hX1 = evalSilkDrape(pos - vec2(eps, 0.0), u_creep, u_slosh);
    float hX2 = evalSilkDrape(pos + vec2(eps, 0.0), u_creep, u_slosh);
    float hY1 = evalSilkDrape(pos - vec2(0.0, eps), u_creep, u_slosh);
    float hY2 = evalSilkDrape(pos + vec2(0.0, eps), u_creep, u_slosh);
    float hC = (hX1 + hX2 + hY1 + hY2) * 0.25;

    vec3 silkN = normalize(vec3(
      -(hX2 - hX1) * (0.36 / (2.0 * eps)),
      -(hY2 - hY1) * (0.36 / (2.0 * eps)),
      1.0
    ));

    // 1. Rich high-contrast rose-fuchsia to pearl-blush satin base
    vec3 deepFuchsia = vec3(0.845, 0.135, 0.545);    // #D7228B sharp fold-valley occlusion
    vec3 vividHotPink = vec3(0.985, 0.295, 0.675);   // #FB4BAC vibrant hot-pink satin body
    vec3 pastelSilk = vec3(1.000, 0.625, 0.835);     // #FF9FD5 luminous rose-pink mid-slope
    vec3 pearlBlush = vec3(1.000, 0.865, 0.945);     // #FFDDF1 silky pearlescent highlight base

    vec3 col = mix(deepFuchsia, vividHotPink, smoothstep(0.10, 0.42, hC));
    col = mix(col, pastelSilk, smoothstep(0.40, 0.74, hC));
    col = mix(col, pearlBlush, smoothstep(0.72, 0.95, hC));

    // Crisp dark-fuchsia contact crease along steep fold valleys so pleats separate sharply
    float slope = length(silkN.xy);
    float creaseOcclusion = smoothstep(0.28, 0.74, slope) * (1.0 - smoothstep(0.26, 0.68, hC));
    col = mix(col, vec3(0.790, 0.105, 0.495), creaseOcclusion * 0.56);

    // 2. Crisp wet studio clearcoat reflections (tight bright white ribbons along curved folds)
    vec3 halfKey = normalize(vec3(0.26 + u_tilt.x * 0.50, -0.44 - u_tilt.y * 0.46, 0.86));
    float ndhKey = max(dot(silkN, halfKey), 0.0);
    float keySoft = pow(ndhKey, 8.0);
    float keySharp = smoothstep(0.28, 0.68, pow(ndhKey, 40.0));

    vec3 halfFill = normalize(vec3(-0.48 - u_tilt.x * 0.38, 0.34 - u_tilt.y * 0.36, 0.81));
    float ndhFill = max(dot(silkN, halfFill), 0.0);
    float fillSoft = pow(ndhFill, 10.0);
    float fillSharp = smoothstep(0.32, 0.72, pow(ndhFill, 48.0));

    // Razor-thin Fresnel wet clearcoat edge on steep upward-curving silk folds
    float fresnelEdge = pow(1.0 - clamp(silkN.z, 0.0, 1.0), 2.6) * smoothstep(0.36, 0.84, hC);

    // Subtle center balance so both chrome NFC waves and white prompt stay effortlessly legible
    vec2 centerDelta = (uv - vec2(0.5, 0.50)) * vec2(1.0, 1.35);
    float centerBalance = mix(0.56, 1.0, smoothstep(0.08, 0.32, length(centerDelta)));

    col = mix(col, vec3(1.0, 0.90, 0.96), clamp(keySoft * 0.26 + fillSoft * 0.18 + fresnelEdge * 0.42, 0.0, 0.64));
    float wetRibbons = clamp((keySharp * 0.88 + fillSharp * 0.66) * centerBalance, 0.0, 0.94);
    col = mix(col, vec3(1.0, 0.995, 1.0), wetRibbons);

    return clamp(col, 0.0, 1.0);
  }

  void main() {
    // Convert WebGL fragment coord (bottom-left) to CSS canvas coord (top-left)
    vec2 canvasPos = vec2(
      gl_FragCoord.x / u_dpr,
      u_canvasCss.y - gl_FragCoord.y / u_dpr
    );

    vec2 cardPos = canvasPos - vec2(u_bleed) - u_boxOffset;
    vec2 halfSize = u_cardSize * 0.5;
    vec2 p = cardPos - halfSize;

    float r = min(u_radius, min(halfSize.x, halfSize.y) - 1.0);
    float d = sdRoundedBox(p, halfSize, r);

    // Tight, subtle contact shadow + delicate rose-plum edge aura (no blurry neon halo)
    vec2 shadowOffset = vec2(0.0, 6.0);
    float dShadow = sdRoundedBox(p - shadowOffset, halfSize - vec2(2.0), max(4.0, r - 2.0));
    float outerShadowAlpha = (1.0 - smoothstep(-2.0, 13.0, dShadow)) * 0.22;
    vec3 shadowRgb = vec3(0.18, 0.04, 0.13);

    if (d > 0.8) {
      gl_FragColor = vec4(shadowRgb * outerShadowAlpha, outerShadowAlpha);
      return;
    }

    float glassAlpha = 1.0 - smoothstep(-0.65, 0.65, d);
    float inward = max(0.0, -d);

    // Analytical 2D outward unit normal of the rounded-rect crystal silhouette
    float eps = 0.6;
    vec2 grad = vec2(
      sdRoundedBox(p + vec2(eps, 0.0), halfSize, r) - sdRoundedBox(p - vec2(eps, 0.0), halfSize, r),
      sdRoundedBox(p + vec2(0.0, eps), halfSize, r) - sdRoundedBox(p - vec2(0.0, eps), halfSize, r)
    );
    float gradLen = length(grad);
    vec2 outDir = gradLen > 0.0001 ? grad / gradLen : vec2(0.0, -1.0);

    // Precision 20px curved crystal bevel
    float bevelWidth = 20.0;
    float u = clamp(inward / bevelWidth, 0.0, 1.0);
    float bevelSlope = pow(1.0 - u, 1.75) * 2.05;
    vec2 domeTilt = (p / max(halfSize, vec2(1.0))) * 0.05;
    vec3 N = normalize(vec3(outDir * bevelSlope + domeTilt, 1.0));

    // Crisp Snell lens refraction inside the clear glass wall bending the pink silk pleats
    float rimLensCurve = pow(1.0 - u, 1.40);
    vec2 refractPx = -N.xy * (50.0 * rimLensCurve + 4.0);

    vec2 invCard = 1.0 / max(u_cardSize, vec2(1.0));
    float aspect = u_cardSize.x * invCard.y;
    vec2 baseUv = cardPos * invCard;
    vec2 refractUv = refractPx * invCard;

    vec3 bg = sampleLiquidPinkSatin(baseUv + refractUv, aspect);

    // Subtle prism chromatic dispersion right inside the curved glass wall
    float prismAmt = (1.0 - u) * 0.13;
    if (prismAmt > 0.008) {
      float rCh = evalSilkBaseColor(baseUv + refractUv * (1.0 - prismAmt), aspect).r;
      float bCh = evalSilkBaseColor(baseUv + refractUv * (1.0 + prismAmt), aspect).b;
      bg.r = mix(bg.r, rCh, (1.0 - u) * 0.36);
      bg.b = mix(bg.b, bCh, (1.0 - u) * 0.36);
    }

    // 100% transparent crystal center + crisp optical double-bevel structure (zero white edge blowout!)
    vec3 glassColor = bg;

    // 1. Subtle deep-rose internal refraction groove (~3.6px inside outer contour)
    float outerGroove = exp(-pow((inward - 3.6) / 1.9, 2.0));
    glassColor = mix(glassColor, vec3(0.84, 0.16, 0.56), outerGroove * 0.26);

    // 2. Razor-thin secondary inner bevel ridge (~10.6px inside contour) defining thick sculpted glass
    float innerBevelRidge = exp(-pow((inward - 10.6) / 1.25, 2.0));
    float innerRidgeLight = 0.42 + 0.58 * max(0.0, dot(outDir, normalize(vec2(0.45, -0.65))));
    glassColor = mix(glassColor, vec3(1.0, 0.94, 0.98), innerBevelRidge * innerRidgeLight * 0.46);

    // 3. Focused jewel catchlights strictly on the curved corners (top-left & bottom-right specular dots)
    float bevelBand = exp(-pow((inward - 5.2) / 3.8, 2.0));
    vec3 cornerTL = normalize(vec3(-0.66, -0.66, 0.36));
    vec3 cornerBR = normalize(vec3(0.64, 0.68, 0.36));
    vec3 topGrazing = normalize(vec3(-0.15, -0.88, 0.45));

    float glintTL = pow(max(dot(N, cornerTL), 0.0), 26.0) * bevelBand;
    float glintBR = pow(max(dot(N, cornerBR), 0.0), 30.0) * bevelBand;
    float glintTop = pow(max(dot(N, topGrazing), 0.0), 24.0) * exp(-pow((inward - 2.4) / 2.0, 2.0));

    glassColor += vec3(1.0, 1.0, 1.0) * (glintTL * 0.92 + glintBR * 0.95 + glintTop * 0.48);

    // 4. Razor-sharp 1.25px outer crystal contour lip (no wide blurry white band)
    float razorRim = exp(-pow(inward / 1.22, 2.0));
    float cornerBoost = 0.76 + 0.24 * abs(outDir.x * outDir.y) * 2.0;
    vec3 outerLipColor = mix(vec3(1.0, 0.88, 0.95), vec3(1.0, 1.0, 1.0), clamp(cornerBoost, 0.0, 1.0));
    glassColor = mix(glassColor, outerLipColor, clamp(razorRim * 0.92, 0.0, 0.96));

    glassColor = clamp(glassColor, 0.0, 1.0);

    // Composite soft rose ambient glow behind anti-aliased crystal silhouette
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
 * 100% procedural WebGL pearl-pink liquid silk / satin encapsulated inside a 3D SDF
 * `LiquidCrystalCard` lens (22px refractive bevel + wet specular lips).
 * Zero glitter, zero bubbles, zero clock loops, zero raster textures: settles naturally
 * to rest when still and drapes/flows strictly from gyroscope or touch/pointer tilt.
 */
export const ViscousGlitterCrown = memo(function ViscousGlitterCrown({
  tiltRef,
  shouldReduceMotion = false,
  radius = 34,
  boxRectRef,
  fullViewportCanvas = false,
}: ViscousGlitterCrownProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const targetRadiusRef = useRef(radius)
  const [isWebGLReady, setIsWebGLReady] = useState(false)
  const isBoxDriven = fullViewportCanvas

  useEffect(() => {
    targetRadiusRef.current = radius
  }, [radius])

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

    const uCanvasCss = gl.getUniformLocation(program, 'u_canvasCss')
    const uCardSize = gl.getUniformLocation(program, 'u_cardSize')
    const uBoxOffset = gl.getUniformLocation(program, 'u_boxOffset')
    const uBleed = gl.getUniformLocation(program, 'u_bleed')
    const uDpr = gl.getUniformLocation(program, 'u_dpr')
    const uRadius = gl.getUniformLocation(program, 'u_radius')
    const uTilt = gl.getUniformLocation(program, 'u_tilt')
    const uSlosh = gl.getUniformLocation(program, 'u_slosh')
    const uCreep = gl.getUniformLocation(program, 'u_creep')

    let rafId = 0
    let isDisposed = false
    let isPaused = document.hidden
    let lastNow = performance.now()

    // Overdamped Kelvin-Voigt viscoelastic silk state (settles to true physical rest; never wraps!)
    let smoothTiltX = 0
    let smoothTiltY = 0
    let currentRadius = targetRadiusRef.current
    let sloshX = -0.05
    let sloshY = 0.07
    let sloshVelX = 0.11
    let sloshVelY = -0.14
    let creepX = 14.2
    let creepY = 8.6

    // Touch fallback for mobile emulators / tablets without hardware gyroscope
    let touchTiltX = 0
    let touchTiltY = 0
    const handleTouchMove = (e: TouchEvent) => {
      if (tiltRef.current.hasSensor || e.touches.length === 0) return
      const touch = e.touches[0]
      const nx = (touch.clientX / Math.max(1, window.innerWidth) - 0.5) * 1.6
      const ny = (touch.clientY / Math.max(1, window.innerHeight) - 0.25) * 1.6
      touchTiltX = Math.tanh(nx)
      touchTiltY = Math.tanh(ny)
    }

    const syncGeometry = () => {
      if (isDisposed || !container || !canvas) return
      const rect = container.getBoundingClientRect()
      const cardW = Math.max(1, rect.width || window.innerWidth - 16)
      const cardH = Math.max(1, rect.height || 260)
      const bleed = isBoxDriven ? 0 : CARD_BLEED_PX
      const canvasCssW = cardW + bleed * 2
      const canvasCssH = cardH + bleed * 2
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pxW = Math.max(1, Math.round(canvasCssW * dpr))
      const pxH = Math.max(1, Math.round(canvasCssH * dpr))

      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW
        canvas.height = pxH
      }
      gl.viewport(0, 0, pxW, pxH)
      gl.uniform2f(uCanvasCss, canvasCssW, canvasCssH)
      gl.uniform1f(uBleed, bleed)
      gl.uniform1f(uDpr, dpr)
      if (boxRectRef?.current) {
        const b = boxRectRef.current
        gl.uniform2f(uBoxOffset, b.x, b.y)
        gl.uniform2f(uCardSize, Math.max(1, b.width), Math.max(1, b.height))
        gl.uniform1f(uRadius, b.radius)
      } else {
        gl.uniform2f(uBoxOffset, 0, 0)
        gl.uniform2f(uCardSize, cardW, cardH)
        gl.uniform1f(uRadius, currentRadius)
      }
    }

    const renderFrame = (now: number) => {
      if (isDisposed || isPaused) return

      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) * 0.001))
      lastNow = now

      const sample = tiltRef.current
      const rawGx = sample.gx !== 0 || sample.gy !== 0 ? sample.gx : touchTiltX
      const rawGy = sample.gx !== 0 || sample.gy !== 0 ? sample.gy : touchTiltY

      // 1. Low-pass filter MEMS sensor noise (tau = 0.24s)
      const sensorAlpha = 1 - Math.exp(-dt / 0.24)
      smoothTiltX += (rawGx - smoothTiltX) * sensorAlpha
      smoothTiltY += (rawGy - smoothTiltY) * sensorAlpha

      // 2. Overdamped viscoelastic container slosh (k = 3.2, c = 4.6 > 2*sqrt(k) => zero bounce!)
      const kSpring = 3.2
      const cDamp = 4.6
      const targetSloshX = smoothTiltX * 0.36
      const targetSloshY = smoothTiltY * 0.32

      const accX = (targetSloshX - sloshX) * kSpring - sloshVelX * cDamp
      const accY = (targetSloshY - sloshY) * kSpring - sloshVelY * cDamp
      sloshVelX += accX * dt
      sloshVelY += accY * dt
      sloshX += sloshVelX * dt
      sloshY += sloshVelY * dt

      // 3. Smooth silk drape flow driven strictly by active slosh velocity + sustained tilt
      // (Zero motion when phone rests flat; softly bounded via tanh so float precision never degrades)
      creepX += (sloshVelX * 0.65 + smoothTiltX * 0.028) * dt
      creepY += (sloshVelY * 0.65 + smoothTiltY * 0.028) * dt
      creepX = 14.2 + Math.tanh((creepX - 14.2) / 12.0) * 12.0
      creepY = 8.6 + Math.tanh((creepY - 8.6) / 12.0) * 12.0

      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (boxRectRef?.current) {
        const b = boxRectRef.current
        gl.uniform2f(uBoxOffset, b.x, b.y)
        gl.uniform2f(uCardSize, Math.max(1, b.width), Math.max(1, b.height))
        gl.uniform1f(uRadius, b.radius)
      } else {
        // Smoothly interpolate corner radius without shader recompile
        const radiusDelta = targetRadiusRef.current - currentRadius
        if (Math.abs(radiusDelta) > 0.05) {
          currentRadius += radiusDelta * (1 - Math.exp(-dt / 0.14))
        } else {
          currentRadius = targetRadiusRef.current
        }
        gl.uniform1f(uRadius, currentRadius)
      }
      gl.uniform2f(uTilt, smoothTiltX, smoothTiltY)
      gl.uniform2f(uSlosh, sloshX, sloshY)
      gl.uniform2f(uCreep, creepX, creepY)

      gl.drawArrays(gl.TRIANGLES, 0, 6)
      rafId = window.requestAnimationFrame(renderFrame)
    }

    syncGeometry()
    setIsWebGLReady(true)
    if (!isPaused) {
      rafId = window.requestAnimationFrame(renderFrame)
    }

    const handleVisibilityChange = () => {
      isPaused = document.hidden
      if (!isPaused && !isDisposed) {
        lastNow = performance.now()
        rafId = window.requestAnimationFrame(renderFrame)
      } else if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(syncGeometry)
      resizeObserver.observe(container)
    } else {
      window.addEventListener('resize', syncGeometry, { passive: true })
    }
    window.addEventListener('touchmove', handleTouchMove, { passive: true })
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      isDisposed = true
      if (rafId) window.cancelAnimationFrame(rafId)
      if (resizeObserver) {
        resizeObserver.disconnect()
      } else {
        window.removeEventListener('resize', syncGeometry)
      }
      window.removeEventListener('touchmove', handleTouchMove)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      gl.deleteBuffer(positionBuffer)
      gl.deleteProgram(program)
      gl.deleteShader(vertexShader)
      gl.deleteShader(fragmentShader)
    }
  }, [boxRectRef, isBoxDriven, shouldReduceMotion, tiltRef])

  const canvasBleed = isBoxDriven ? 0 : CARD_BLEED_PX

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="viscous-glitter-crown"
      className="absolute inset-0 pointer-events-none select-none z-0"
    >
      {/* Pure CSS pearl-pink liquid satin fallback (SSR, non-WebGL, or reduced motion) */}
      <div
        style={{
          borderRadius: `${radius}px`,
          background:
            'radial-gradient(68% 62% at 24% 28%, rgba(255, 245, 251, 0.92) 0%, rgba(255, 178, 224, 0.72) 45%, rgba(255, 92, 180, 0) 100%), radial-gradient(60% 55% at 78% 36%, rgba(255, 236, 247, 0.85) 0%, rgba(255, 128, 200, 0.55) 55%, rgba(250, 70, 170, 0) 100%), linear-gradient(135deg, #FF79C3 0%, #FA46AA 48%, #FF9ED6 100%)',
          boxShadow:
            'inset 0 2px 3px rgba(255,255,255,0.96), inset 0 -2px 6px rgba(255,255,255,0.65), 0 10px 26px rgba(235,76,174,0.32)',
        }}
        className={`absolute inset-0 border border-white/85 transition-opacity duration-300 ${
          isWebGLReady && !shouldReduceMotion ? 'opacity-0' : 'opacity-100'
        }`}
      />

      {/* Unified single-pass WebGL pearl-pink liquid satin + 22px SDF crystal lens */}
      {!shouldReduceMotion && (
        <canvas
          ref={canvasRef}
          data-testid="viscous-glitter-canvas"
          style={{
            top: `-${canvasBleed}px`,
            left: `-${canvasBleed}px`,
            width: `calc(100% + ${canvasBleed * 2}px)`,
            height: `calc(100% + ${canvasBleed * 2}px)`,
          }}
          className={`absolute block transition-opacity duration-300 ${
            isWebGLReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  )
})
