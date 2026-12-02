import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import type { ViscousTiltSample } from '../hooks/useViscousGyroscope'

export interface ViscousGlitterCrownProps {
  tiltRef: RefObject<ViscousTiltSample>
  shouldReduceMotion?: boolean
  /** Corner radius in CSS pixels matching LiquidCrystalCard (default 34px). */
  radius?: number
}

// Overscan around the visor so the soft rose-pink floating shadow never clips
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

  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  // C2-continuous quintic 2D value noise (zero grid artifacts on analytical specular normals)
  float smoothNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));

    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float smoothAbs(float x, float k) {
    return sqrt(x * x + k * k) - k;
  }

  //Bounded container deformation: gel compresses against the tilted crystal wall & stretches opposite
  vec2 deformFluidCoords(vec2 uv, float aspect, vec2 slosh) {
    vec2 centered = uv - 0.5;
    vec2 wallCompliance = clamp(1.0 - centered * centered * 2.15, 0.20, 1.0);
    vec2 displacedUv = uv - slosh * wallCompliance * 0.44;
    return vec2((displacedUv.x - 0.5) * aspect, displacedUv.y);
  }

  // Sweeping S-curved viscous lip-gloss / slime fold topology (zero time clock, zero loop)
  float evalSlimeHeight(vec2 aspectPos, vec2 creep) {
    vec2 p = aspectPos * 1.38 - creep;

    vec2 warp = vec2(
      smoothNoise(p * 0.82 + vec2(3.7, 8.2)),
      smoothNoise(p * 0.82 + vec2(12.4, 2.6))
    ) - 0.5;

    vec2 q = p + warp * 1.42;

    float w1 = sin(q.x * 2.45 + q.y * 1.85 + smoothNoise(q * 1.35) * 2.15);
    float w2 = sin(-q.x * 1.65 + q.y * 2.75 + smoothNoise(q * 1.70 + vec2(6.1, 4.3)) * 1.85);

    // Smooth glossy domes separated by narrow pinched viscous creases
    float fold1 = 1.0 - smoothAbs(w1, 0.17);
    float fold2 = 1.0 - smoothAbs(w2, 0.23);
    float cushion = smoothNoise(q * 2.05 + vec2(9.4, 5.1));

    return fold1 * 0.52 + fold2 * 0.33 + cushion * 0.15;
  }

  // Sparse tiny trapped air bubbles suspended inside the clear-pink gel
  vec4 evalTrappedBubble(vec2 aspectPos, vec2 creep, vec2 tilt) {
    vec2 g = (aspectPos - creep * 0.72) * 5.2;
    vec2 cell = floor(g);
    vec2 local = fract(g) - 0.5;

    vec2 h = hash22(cell);
    // Spawn bubbles in ~20% of cells so they stay subtle & organic like real slime
    if (h.x < 0.80) {
      return vec4(0.0);
    }

    vec2 h2 = hash22(cell + vec2(23.1, 11.7));
    vec2 center = (h2 - 0.5) * 0.52;
    vec2 d = local - center;
    float bubbleR = mix(0.042, 0.088, h2.x);
    float rNorm = length(d) / bubbleR;

    if (rNorm >= 1.08) {
      return vec4(0.0);
    }

    float mask = 1.0 - smoothstep(0.88, 1.06, rNorm);
    float z = sqrt(max(0.0, 1.0 - min(1.0, rNorm * rNorm)));

    // Thin rose-pink refractive rim + crisp upper-left white specular dot
    float rimDark = pow(min(rNorm, 1.0), 3.2);
    vec2 specPos = vec2(-0.34 + tilt.x * 0.14, -0.36 - tilt.y * 0.14) * bubbleR;
    float specDot = 1.0 - smoothstep(bubbleR * 0.14, bubbleR * 0.36, length(d - specPos));
    float lowerCaustic = smoothstep(0.45, 0.92, rNorm) * max(0.0, d.y / max(bubbleR, 0.001));

    vec3 bubbleCol = mix(vec3(0.985, 0.67, 0.86), vec3(0.85, 0.36, 0.66), rimDark * 0.65);
    bubbleCol = mix(bubbleCol, vec3(1.0, 0.88, 0.95), (z * 0.25 + lowerCaustic * 0.45));
    bubbleCol = mix(bubbleCol, vec3(1.0, 1.0, 1.0), specDot * 0.95);

    return vec4(bubbleCol, mask * 0.82);
  }

  // Ultra-fine cosmetic sugar-glitter layer (1-2px crisp micro-crystals reacting strictly to angle)
  vec3 evalMicroGlitter(
    vec2 aspectPos,
    float scale,
    vec2 parallaxCreep,
    vec3 surfaceNormal,
    vec2 tilt,
    float grainRadius,
    float baseSugarAmt,
    float glintBoost
  ) {
    vec2 g = aspectPos * scale - parallaxCreep;
    vec2 cell = floor(g);
    vec2 local = fract(g) - 0.5;

    vec2 h = hash22(cell);
    vec2 h2 = hash22(cell + vec2(19.7, 7.3));

    vec2 center = (h - 0.5) * 0.68;
    float dist = length(local - center);
    float r = grainRadius * mix(0.68, 1.22, h2.x);
    float grainMask = 1.0 - smoothstep(r * 0.32, r, dist);

    // Fixed 3D crystal orientation tumbling gently only when fluid actually creeps
    float azimuth = h.x * 6.28318 + (parallaxCreep.x * 0.55 - parallaxCreep.y * 0.45);
    float tiltSpread = 0.22 + h2.y * 0.68;
    vec3 facetN = normalize(vec3(
      cos(azimuth) * tiltSpread + surfaceNormal.x * 0.35,
      sin(azimuth) * tiltSpread + surfaceNormal.y * 0.35,
      0.86
    ));

    vec3 lightHalf = normalize(vec3(tilt.x * 0.95 - 0.12, -tilt.y * 0.95 - 0.18, 1.0));
    float spec = max(dot(facetN, lightHalf), 0.0);

    float shimmer = pow(spec, 12.0);
    float pinprick = pow(spec, 32.0);

    vec3 sugarTint = mix(vec3(1.0, 0.80, 0.92), vec3(1.0, 0.98, 1.0), h2.y);
    float lum = grainMask * (baseSugarAmt + shimmer * 0.55 + pinprick * glintBoost);
    return sugarTint * lum;
  }

  // Pastel bubblegum-pink base color (sampled directly + for 22px crystal bevel prism dispersion)
  vec3 evalBubblegumBase(vec2 uv, float aspect) {
    vec2 aspectPos = deformFluidCoords(uv, aspect, u_slosh);
    float h = evalSlimeHeight(aspectPos, u_creep);

    // Exact luminous bubblegum cotton-candy pink palette from lazus-glitter-slime.webp (zero dark plum)
    vec3 creasePink = vec3(0.910, 0.408, 0.710);   // #E868B5 soft deeper pink fold crease
    vec3 bodyPink = vec3(0.961, 0.522, 0.780);     // #F585C7 main bubblegum pink body
    vec3 swellPink = vec3(0.988, 0.651, 0.851);    // #FCA6D9 milky rose-pink swell
    vec3 translucentPink = vec3(1.000, 0.776, 0.910); // #FFC6E8 pearlescent crest subsurface

    vec3 col = mix(creasePink, bodyPink, smoothstep(0.18, 0.54, h));
    col = mix(col, swellPink, smoothstep(0.50, 0.80, h));
    col = mix(col, translucentPink, smoothstep(0.76, 0.96, h) * 0.62);
    return col;
  }

  // Full physical slime + wet studio gloss + trapped micro-bubbles + 3-layer sugar glitter
  vec3 samplePhysicalGlitterSlime(vec2 uv, float aspect) {
    vec2 aspectPos = deformFluidCoords(uv, aspect, u_slosh);

    // Analytical finite-difference 3D surface normal of the viscous folds
    float eps = 0.012;
    float hC = evalSlimeHeight(aspectPos, u_creep);
    float hX = evalSlimeHeight(aspectPos + vec2(eps, 0.0), u_creep);
    float hY = evalSlimeHeight(aspectPos + vec2(0.0, eps), u_creep);
    vec3 gelN = normalize(vec3(-(hX - hC) * 0.24 / eps, -(hY - hC) * 0.24 / eps, 1.0));

    // 1. Luminous bubblegum-pink translucent gel body
    vec3 creasePink = vec3(0.910, 0.408, 0.710);
    vec3 bodyPink = vec3(0.961, 0.522, 0.780);
    vec3 swellPink = vec3(0.988, 0.651, 0.851);
    vec3 translucentPink = vec3(1.000, 0.776, 0.910);

    vec3 col = mix(creasePink, bodyPink, smoothstep(0.18, 0.54, hC));
    col = mix(col, swellPink, smoothstep(0.50, 0.80, hC));
    col = mix(col, translucentPink, smoothstep(0.76, 0.96, hC) * 0.62);

    // Subtle fold crease self-shading (pure pink saturation, never muddy or dark)
    float slopeMag = length(gelN.xy);
    col = mix(col, vec3(0.885, 0.365, 0.680), smoothstep(0.28, 0.65, slopeMag) * 0.22);

    // 2. Dense 3-depth cosmetic micro-glitter suspended inside the gel
    vec3 fineSugar = evalMicroGlitter(
      aspectPos, 142.0, u_creep * 52.0, gelN, u_tilt, 0.34, 0.11, 0.95
    );
    vec3 midSparkle = evalMicroGlitter(
      aspectPos + vec2(4.3, 2.7), 94.0, u_creep * 68.0, gelN, u_tilt, 0.28, 0.07, 1.45
    );
    vec3 frontPinpricks = evalMicroGlitter(
      aspectPos + vec2(9.1, 6.4), 60.0, u_creep * 84.0, gelN, u_tilt, 0.22, 0.03, 2.15
    );
    col = min(col + fineSugar + midSparkle + frontPinpricks, vec3(1.0));

    // 3. Sparse trapped clear-pink micro air bubbles
    vec4 bubble = evalTrappedBubble(aspectPos, u_creep, u_tilt);
    col = mix(col, bubble.rgb, bubble.a);

    // 4. Crisp wet lip-gloss studio reflections (#FFFFFF solid specular ribbons along fold ridges)
    vec3 studioHalf1 = normalize(vec3(-0.28 + u_tilt.x * 0.48, -0.40 - u_tilt.y * 0.44, 0.88));
    float ndh1 = max(dot(gelN, studioHalf1), 0.0);
    float softGloss = pow(ndh1, 8.0) * 0.18;
    float sharpRibbon1 = smoothstep(0.956, 0.984, ndh1);

    vec3 studioHalf2 = normalize(vec3(0.36 - u_tilt.x * 0.38, 0.32 - u_tilt.y * 0.34, 0.87));
    float ndh2 = max(dot(gelN, studioHalf2), 0.0);
    float sharpRibbon2 = smoothstep(0.966, 0.990, ndh2) * 0.78;

    // Keep center behind white NFC emblem slightly calmer so white strokes stay crisp
    vec2 emblemDelta = (uv - vec2(0.5, 0.48)) * vec2(1.0, 1.35);
    float centerCalm = mix(0.35, 1.0, smoothstep(0.10, 0.36, length(emblemDelta)));

    col += vec3(1.0, 0.88, 0.95) * softGloss;
    float whiteGloss = clamp((sharpRibbon1 + sharpRibbon2) * centerCalm, 0.0, 0.94);
    col = mix(col, vec3(1.0, 1.0, 1.0), whiteGloss);

    return clamp(col, 0.0, 1.0);
  }

  void main() {
    // Convert WebGL fragment coord (bottom-left) to CSS canvas coord (top-left)
    vec2 canvasPos = vec2(
      gl_FragCoord.x / u_dpr,
      u_canvasCss.y - gl_FragCoord.y / u_dpr
    );

    vec2 cardPos = canvasPos - vec2(u_bleed);
    vec2 halfSize = u_cardSize * 0.5;
    vec2 p = cardPos - halfSize;

    float r = min(u_radius, min(halfSize.x, halfSize.y) - 1.0);
    float d = sdRoundedBox(p, halfSize, r);

    // Soft rose-pink floating drop shadow harmonized for the luminous pink-pearl backdrop
    vec2 shadowOffset = vec2(0.0, 12.0);
    float dShadow = sdRoundedBox(p - shadowOffset, halfSize - vec2(4.0), max(4.0, r - 4.0));
    float outerShadowAlpha = (1.0 - smoothstep(-6.0, 24.0, dShadow)) * 0.20;
    vec3 shadowRgb = vec3(0.68, 0.20, 0.46);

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

    // Exact LiquidCrystalCard 22px curved crystal bevel + subtle lens dome
    float bevelWidth = 22.0;
    float u = clamp(inward / bevelWidth, 0.0, 1.0);
    float bevelSlope = pow(1.0 - u, 1.72) * 1.95;
    vec2 domeTilt = (p / max(halfSize, vec2(1.0))) * 0.065;
    vec3 N = normalize(vec3(outDir * bevelSlope + domeTilt, 1.0));

    // Strong Snell lens refraction in the 22px outer rim magnifying the pink glitter slime
    float rimLensCurve = pow(1.0 - u, 1.35);
    vec2 refractPx = -N.xy * (44.0 * rimLensCurve + 4.5);

    vec2 invCard = 1.0 / max(u_cardSize, vec2(1.0));
    float aspect = u_cardSize.x * invCard.y;
    vec2 baseUv = cardPos * invCard;
    vec2 refractUv = refractPx * invCard;

    vec3 bg = samplePhysicalGlitterSlime(baseUv + refractUv, aspect);

    // Subtle prism chromatic dispersion right inside the 22px curved glass bevel
    float prismAmt = (1.0 - u) * 0.14;
    if (prismAmt > 0.008) {
      float rCh = evalBubblegumBase(baseUv + refractUv * (1.0 - prismAmt), aspect).r;
      float bCh = evalBubblegumBase(baseUv + refractUv * (1.0 + prismAmt), aspect).b;
      bg.r = mix(bg.r, rCh, (1.0 - u) * 0.42);
      bg.b = mix(bg.b, bCh, (1.0 - u) * 0.42);
    }

    // Internal-reflection rose thickness crease (~4.6px inside edge) matching LiquidCrystalCard
    vec3 glassColor = mix(bg, vec3(1.0, 0.90, 0.96), 0.045);
    float rimGroove = exp(-pow((inward - 4.6) / 2.6, 2.0));
    glassColor = mix(glassColor, vec3(0.80, 0.34, 0.62), rimGroove * 0.22);

    // Dual-lobe "wet crystal" BRDF on top-left & bottom curved lips
    vec3 keyLight = normalize(vec3(-0.50, -0.76, 0.41));
    float ndlTop = max(dot(N, keyLight), 0.0);
    float wetTopBroad = pow(ndlTop, 6.5) * (1.0 - u * 0.74);
    float wetTopCore = pow(ndlTop, 22.0) * (1.0 - u * 0.85);

    vec3 rimLight = normalize(vec3(0.32, 0.84, 0.44));
    float ndlBot = max(dot(N, rimLight), 0.0);
    float wetBotBroad = pow(ndlBot, 6.0) * (1.0 - u * 0.72);
    float wetBotCore = pow(ndlBot, 20.0) * (1.0 - u * 0.84);

    vec3 sideGlint = normalize(vec3(0.68, -0.52, 0.51));
    float wetSide = pow(max(dot(N, sideGlint), 0.0), 18.0) * (1.0 - u * 0.88);

    vec3 wetHighlight =
      vec3(1.0, 0.96, 0.99) * (wetTopBroad * 0.56 + wetBotBroad * 0.50) +
      vec3(1.0, 1.0, 1.0) * (wetTopCore * 0.74 + wetBotCore * 0.64 + wetSide * 0.30);

    glassColor += wetHighlight;

    // Crisp 1.7px luminous outer specular lip hugging the 34px rounded contour
    float razorRim = exp(-pow(inward / 1.65, 1.85));
    float topBottomBoost = 0.68 + 0.32 * abs(outDir.y);
    vec3 outerLipColor = mix(vec3(1.0, 0.92, 0.97), vec3(1.0, 1.0, 1.0), topBottomBoost);
    glassColor = mix(glassColor, outerLipColor, clamp(razorRim * 0.96, 0.0, 0.98));

    glassColor = clamp(glassColor, 0.0, 1.0);

    // Composite outer floating shadow behind anti-aliased crystal silhouette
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
 * Physical viscoelastic bubblegum-pink glitter gel encapsulated inside a 3D SDF
 * `LiquidCrystalCard` lens (22px refractive bevel + wet specular lips).
 * Zero clock loops, zero `wrapPeriod` resets, zero raster textures: settles naturally
 * to rest when still and sloshes/sparkles strictly from gyroscope or touch/pointer tilt.
 */
export const ViscousGlitterCrown = memo(function ViscousGlitterCrown({
  tiltRef,
  shouldReduceMotion = false,
  radius = 34,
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

    const uCanvasCss = gl.getUniformLocation(program, 'u_canvasCss')
    const uCardSize = gl.getUniformLocation(program, 'u_cardSize')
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

    // Overdamped Kelvin-Voigt viscoelastic fluid state (settles to true physical rest; never wraps!)
    // Seeded with a subtle initial entry impulse so opening the visor gently settles the gel.
    let smoothTiltX = 0
    let smoothTiltY = 0
    let sloshX = -0.06
    let sloshY = 0.08
    let sloshVelX = 0.12
    let sloshVelY = -0.16
    // Start far away from 0 without any modulo wrapping so noise never snaps or resets
    let creepX = 32.0
    let creepY = 18.0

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
      const cardW = Math.max(1, rect.width || window.innerWidth - 20)
      const cardH = Math.max(1, rect.height || 260)
      const canvasCssW = cardW + CARD_BLEED_PX * 2
      const canvasCssH = cardH + CARD_BLEED_PX * 2
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pxW = Math.max(1, Math.round(canvasCssW * dpr))
      const pxH = Math.max(1, Math.round(canvasCssH * dpr))

      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW
        canvas.height = pxH
      }
      gl.viewport(0, 0, pxW, pxH)
      gl.uniform2f(uCanvasCss, canvasCssW, canvasCssH)
      gl.uniform2f(uCardSize, cardW, cardH)
      gl.uniform1f(uBleed, CARD_BLEED_PX)
      gl.uniform1f(uDpr, dpr)
      gl.uniform1f(uRadius, radius)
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
      const targetSloshX = smoothTiltX * 0.34
      const targetSloshY = smoothTiltY * 0.30

      const accX = (targetSloshX - sloshX) * kSpring - sloshVelX * cDamp
      const accY = (targetSloshY - sloshY) * kSpring - sloshVelY * cDamp
      sloshVelX += accX * dt
      sloshVelY += accY * dt
      sloshX += sloshVelX * dt
      sloshY += sloshVelY * dt

      // 3. Slow viscous shear creep driven strictly by active slosh velocity + sustained tilt
      // (Zero motion when phone rests flat; softly bounded via tanh so float precision never degrades)
      creepX += (sloshVelX * 0.55 + smoothTiltX * 0.022) * dt
      creepY += (sloshVelY * 0.55 + smoothTiltY * 0.022) * dt
      creepX = 32.0 + Math.tanh((creepX - 32.0) / 14.0) * 14.0
      creepY = 18.0 + Math.tanh((creepY - 18.0) / 14.0) * 14.0

      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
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
  }, [radius, shouldReduceMotion, tiltRef])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="viscous-glitter-crown"
      className="absolute inset-0 pointer-events-none select-none z-0"
    >
      {/* Pure CSS bubblegum-pink gloss fallback (SSR, non-WebGL, or reduced motion) */}
      <div
        style={{
          borderRadius: `${radius}px`,
          background:
            'radial-gradient(75% 65% at 26% 24%, rgba(255, 224, 243, 0.85) 0%, rgba(250, 156, 210, 0.65) 45%, rgba(235, 106, 181, 0.85) 100%), linear-gradient(155deg, #FCA6D9 0%, #F584C6 54%, #EA6AB6 100%)',
          boxShadow:
            'inset 0 2px 3px rgba(255,255,255,0.95), inset 0 -2px 6px rgba(220,75,155,0.28), 0 12px 28px rgba(173,51,117,0.20)',
        }}
        className={`absolute inset-0 border border-white/80 transition-opacity duration-300 ${
          isWebGLReady && !shouldReduceMotion ? 'opacity-0' : 'opacity-100'
        }`}
      />

      {/* Unified single-pass WebGL physical bubblegum glitter gel + 22px SDF crystal lens */}
      {!shouldReduceMotion && (
        <canvas
          ref={canvasRef}
          data-testid="viscous-glitter-canvas"
          style={{
            top: `-${CARD_BLEED_PX}px`,
            left: `-${CARD_BLEED_PX}px`,
            width: `calc(100% + ${CARD_BLEED_PX * 2}px)`,
            height: `calc(100% + ${CARD_BLEED_PX * 2}px)`,
          }}
          className={`absolute block transition-opacity duration-300 ${
            isWebGLReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  )
})
