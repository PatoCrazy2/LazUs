import { useEffect, useRef } from 'react'

export interface LiquidChromeAnchor {
  startCenterX: number
  startCenterY: number
  width: number
  height: number
}

interface LiquidChromeBurstCanvasProps {
  anchor: LiquidChromeAnchor
  onBurstComplete: () => void
  onFallback?: () => void
}

const DROPLET_COUNT = 20

// Timeline milestones (ms)
const T_CONTRACT_END = 320
const T_RISE_START = 220
const T_RISE_END = 540
const T_CHECK_START = 440
const T_CHECK_END = 650
const T_HOLD_END = 770
const T_POP = 900
const T_MAX_END = 1720

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`

const FRAGMENT_SHADER_SOURCE = `
  precision highp float;

  uniform vec2 u_resolution;
  uniform float u_dpr;
  uniform float u_time;

  uniform vec2 u_heroPos;
  uniform vec2 u_heroHalfSize;
  uniform vec2 u_heroStretch;
  uniform float u_heroAlpha;
  uniform float u_wobble;
  uniform float u_checkProgress;
  uniform float u_popHole;
  uniform float u_popWave;
  uniform vec2 u_popOrigin;

  // xy = CSS position, z = radius (px), w = vertical drip elongation
  uniform vec4 u_droplets[${DROPLET_COUNT}];
  uniform float u_dropletBlend;

  // Smooth polynomial minimum for organic liquid mercury surface tension
  float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
  }

  // Smooth subtraction for hollow center rupture during POP
  float smax(float a, float b, float k) {
    return -smin(-a, -b, k);
  }

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  float sdSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
    return length(pa - ba * h);
  }

  // Hero morphing capsule -> droplet -> bubble -> ruptured ring SDF
  float sdHero(vec2 p) {
    if (u_heroAlpha <= 0.001) return 1e5;

    vec2 q = (p - u_heroPos) / max(u_heroStretch, vec2(0.01));
    float angle = atan(q.y, q.x);

    // Subtle organic mercury wobble + pre-pop pressure ripples
    float ripple =
      sin(angle * 3.0 + u_time * 5.2) * 1.4 +
      cos(angle * 5.0 - u_time * 7.5) * 1.1 +
      sin(angle * 7.0 + u_time * 11.0) * 0.7;

    vec2 hs = u_heroHalfSize;
    float r = min(hs.x, hs.y);
    float d = sdRoundedBox(q, hs, r) - ripple * u_wobble;

    // Punch expanding hollow hole from center outward on POP
    if (u_popHole > 0.001) {
      float holeRadius = u_popHole * (max(hs.x, hs.y) * 1.28);
      float hole = length(q) - holeRadius + sin(angle * 6.0 + u_time * 10.0) * 3.5 * u_popHole;
      d = smax(d, -hole, 7.0);
    }

    return d;
  }

  // Composite liquid-chrome SDF combining hero & all 20 gravity-driven metaballs
  float sceneSDF(vec2 p) {
    float d = sdHero(p);
    float k = u_dropletBlend;

    for (int i = 0; i < ${DROPLET_COUNT}; i++) {
      vec4 drop = u_droplets[i];
      if (drop.z > 0.15) {
        vec2 dp = p - drop.xy;
        // Teardrop / dripping elongation along vertical velocity
        float stretch = 1.0 + drop.w;
        dp.y /= stretch;
        // Slight taper toward the top tail as droplets drip downward
        float taper = 1.0 + clamp(-dp.y / max(drop.z * 2.2, 1.0), -0.25, 0.35) * min(drop.w * 0.85, 0.32);
        dp.x *= taper;
        float dd = length(dp) - drop.z;
        d = smin(d, dd, k);
      }
    }

    return d;
  }

  // Embossed 3D checkmark height field in hero-local space (grows from center outward)
  float checkHeight(vec2 p) {
    if (u_checkProgress <= 0.001 || u_heroAlpha <= 0.001) return 0.0;

    vec2 q = (p - u_heroPos) / max(u_heroStretch, vec2(0.01));
    float scale = max(min(u_heroHalfSize.x, u_heroHalfSize.y), 1.0);
    vec2 nq = q / scale;

    // Radial center-outward reveal mask
    float revealRadius = u_checkProgress * 0.92;
    float revealMask = smoothstep(revealRadius + 0.14, revealRadius - 0.12, length(nq));

    float d1 = sdSegment(nq, vec2(-0.34, 0.03), vec2(-0.08, 0.28));
    float d2 = sdSegment(nq, vec2(-0.08, 0.28), vec2(0.38, -0.24));
    float dCheck = min(d1, d2);

    // Raised metallic bevel with crisp inner groove
    float outerRidge = smoothstep(0.165, 0.045, dCheck);
    float innerGroove = smoothstep(0.065, 0.0, dCheck) * 0.42;
    return (outerRidge - innerGroove) * revealMask * u_checkProgress;
  }

  // Studio liquid-chrome environment map matching lazus-chrome-button & storyboard palette
  vec3 sampleChromeEnv(vec3 R) {
    float y = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);

    // High-contrast metallic obsidian -> steel blue -> bright ice-silver gradient
    vec3 abyss = vec3(0.035, 0.055, 0.11);
    vec3 deepSteel = vec3(0.11, 0.17, 0.30);
    vec3 iceBlue = vec3(0.54, 0.72, 0.96);
    vec3 brightSilver = vec3(0.95, 0.97, 1.0);
    vec3 pinkBounce = vec3(1.0, 0.58, 0.80);

    vec3 col = mix(abyss, deepSteel, smoothstep(0.08, 0.42, y));
    col = mix(col, iceBlue, smoothstep(0.42, 0.66, y));
    col = mix(col, brightSilver, smoothstep(0.68, 0.86, y));

    // Classic dark metallic chrome horizon band for unmistakable liquid-mercury contrast
    float horizonDip = exp(-pow((R.y - 0.04) * 5.2, 2.0));
    col = mix(col, abyss * 0.75, horizonDip * 0.78);

    // Diagonal studio softbox reflections (crisp white-silver ribbons)
    float diagA = R.x * 0.72 + R.y * 0.68;
    float softbox1 = smoothstep(0.46, 0.74, diagA) * smoothstep(0.98, 0.62, diagA);
    col += vec3(0.92, 0.96, 1.0) * softbox1 * 0.85;

    float diagB = -R.x * 0.62 + R.y * 0.78;
    float softbox2 = smoothstep(0.28, 0.52, diagB) * smoothstep(0.76, 0.48, diagB);
    col += vec3(0.62, 0.80, 1.0) * softbox2 * 0.55;

    // Sharp specular pinpoint reflection (top-left key light)
    vec3 keyLight = normalize(vec3(-0.48, -0.58, 0.65));
    float spec1 = pow(max(dot(R, keyLight), 0.0), 34.0);
    vec3 fillLight = normalize(vec3(0.60, 0.42, 0.68));
    float spec2 = pow(max(dot(R, fillLight), 0.0), 18.0);
    col += vec3(1.0) * spec1 * 1.15 + vec3(0.78, 0.88, 1.0) * spec2 * 0.45;

    // Subtle warm rose-pink bounce from AuthLiquidBackground underneath
    float bottomBounce = smoothstep(0.15, 0.85, R.y) * 0.22;
    col = mix(col, pinkBounce, bottomBounce);

    return col;
  }

  void main() {
    // Convert gl_FragCoord (bottom-left physical px) to top-left CSS px
    vec2 p = vec2(gl_FragCoord.x / u_dpr, u_resolution.y - gl_FragCoord.y / u_dpr);

    float d = sceneSDF(p);

    // 1. Soft contact shadow directly under the liquid chrome silhouette
    float shadowAlpha = smoothstep(22.0, -2.0, d) * 0.22 * smoothstep(-1.0, 4.0, d);
    vec4 outColor = vec4(vec3(0.08, 0.04, 0.10) * shadowAlpha, shadowAlpha);

    // 2. Crisp optical pop shockwave & brief central flash at POP moment
    if (u_popWave > 0.001 && u_popWave < 1.0) {
      float distFromPop = length(p - u_popOrigin);
      float waveR = 26.0 + u_popWave * 210.0;
      float ringThickness = mix(5.5, 1.0, u_popWave);
      float ring = smoothstep(ringThickness, 0.0, abs(distFromPop - waveR));
      float ringAlpha = ring * pow(1.0 - u_popWave, 1.65) * 0.72;

      float flash = exp(-distFromPop * 0.028) * pow(max(0.0, 1.0 - u_popWave * 2.8), 2.0) * 0.62;
      float waveA = clamp(ringAlpha + flash, 0.0, 0.85);
      vec3 waveCol = mix(vec3(1.0, 0.88, 0.95), vec3(1.0), 0.72);
      outColor.rgb += waveCol * waveA;
      outColor.a = clamp(outColor.a + waveA, 0.0, 1.0);
    }

    // 3. 3D Liquid-Chrome Surface Shading
    float aa = 1.25 / max(u_dpr, 1.0);
    float coverage = smoothstep(aa, -aa, d);

    if (coverage > 0.001) {
      // Compute analytic-like gradient via central differences
      float eps = 1.6;
      float dx = sceneSDF(p + vec2(eps, 0.0)) - sceneSDF(p - vec2(eps, 0.0));
      float dy = sceneSDF(p + vec2(0.0, eps)) - sceneSDF(p - vec2(0.0, eps));
      vec2 grad = vec2(dx, dy) / (2.0 * eps);

      // Dome curvature: steep glossy bevel near edges, smooth convex top
      float depth = clamp(-d / 28.0, 0.0, 1.0);
      float edgeSlope = mix(1.45, 0.18, smoothstep(0.0, 1.0, depth));

      // Add subtle flowing liquid internal micro-normal ripple
      vec2 flowRipple = vec2(
        sin(p.y * 0.045 + u_time * 3.2) * 0.06,
        cos(p.x * 0.045 - u_time * 2.8) * 0.06
      );

      // Embossed 3D checkmark gradient
      vec2 checkGrad = vec2(0.0);
      float ch = 0.0;
      if (u_checkProgress > 0.001 && u_heroAlpha > 0.001) {
        float ceps = 1.4;
        ch = checkHeight(p);
        float cdx = checkHeight(p + vec2(ceps, 0.0)) - checkHeight(p - vec2(ceps, 0.0));
        float cdy = checkHeight(p + vec2(0.0, ceps)) - checkHeight(p - vec2(0.0, ceps));
        checkGrad = vec2(cdx, cdy) * 3.8;
      }

      vec3 N = normalize(vec3(grad * edgeSlope + flowRipple - checkGrad, 0.62 + depth * 0.55));
      vec3 V = vec3(0.0, 0.0, 1.0);
      vec3 R = reflect(-V, N);

      vec3 chrome = sampleChromeEnv(R);

      // Crisp specular highlight along the embossed checkmark ridge
      if (ch > 0.01) {
        chrome = mix(chrome, vec3(0.98, 0.99, 1.0), smoothstep(0.2, 0.85, ch) * 0.28);
      }

      // Fresnel rim: gleaming silver edge + subtle dark contour for maximum separation
      float fresnel = pow(1.0 - max(N.z, 0.0), 2.8);
      chrome += vec3(0.85, 0.93, 1.0) * fresnel * 0.42;
      float outerContour = smoothstep(3.5, 0.0, -d);
      chrome = mix(chrome, vec3(0.06, 0.09, 0.16), outerContour * 0.35);

      // Composite premultiplied chrome over shadow/shockwave
      vec3 premulChrome = chrome * coverage;
      outColor.rgb = premulChrome + outColor.rgb * (1.0 - coverage);
      outColor.a = coverage + outColor.a * (1.0 - coverage);
    }

    gl_FragColor = outColor;
  }
`

interface DropletBody {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  gravity: number
  drag: number
  stretch: number
}

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t))
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function easeOutQuint(t: number): number {
  return 1 - Math.pow(1 - t, 5)
}

function easeInQuad(t: number): number {
  return t * t
}

function easeOutExpo(t: number): number {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t)
}

function createShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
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

function spawnBurstDroplets(cx: number, cy: number): DropletBody[] {
  const droplets: DropletBody[] = []
  for (let i = 0; i < DROPLET_COUNT; i++) {
    // Evenly fanned 360deg with deterministic organic variation
    const baseAngle = (i / DROPLET_COUNT) * Math.PI * 2
    const jitter = Math.sin(i * 12.9898) * 0.22
    const angle = baseAngle + jitter

    const tier = i % 3
    const speed = tier === 0 ? 520 + (i % 5) * 38 : tier === 1 ? 360 + (i % 4) * 34 : 230 + (i % 3) * 32
    const radius = tier === 0 ? 13 + (i % 4) * 2.2 : tier === 1 ? 10 + (i % 3) * 2.0 : 7 + (i % 3) * 1.6
    const spawnDist = 14 + (i % 3) * 9

    droplets.push({
      x: cx + Math.cos(angle) * spawnDist,
      y: cy + Math.sin(angle) * spawnDist,
      vx: Math.cos(angle) * speed,
      // Slight upward kick on upper/side drops so they arc beautifully before dripping down
      vy: Math.sin(angle) * speed - 125,
      radius,
      // Larger mercury droplets drip slightly heavier & faster
      gravity: 1620 + radius * 42,
      drag: 2.35 + (i % 3) * 0.35,
      stretch: 0.12,
    })
  }
  return droplets
}

/**
 * Fullscreen transparent WebGL SDF + Metaballs liquid-chrome choreography:
 * 1. Exact submit pill melts & contracts into a gleaming chrome droplet.
 * 2. Glides to viewport center with vertical inertia stretch & inflates to a smooth bubble.
 * 3. Sculpts a 3D embossed checkmark from the center outward.
 * 4. Elastic squash + explosive POP with optical shockwave & hollow rupture.
 * 5. 20 liquid-chrome metaballs separate with surface-tension necks, burst outward,
 *    and drip downward with real gravity until completely off the bottom of the screen.
 */
export function LiquidChromeBurstCanvas({
  anchor,
  onBurstComplete,
  onFallback,
}: LiquidChromeBurstCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const onCompleteRef = useRef(onBurstComplete)
  const onFallbackRef = useRef(onFallback)

  useEffect(() => {
    onCompleteRef.current = onBurstComplete
  }, [onBurstComplete])

  useEffect(() => {
    onFallbackRef.current = onFallback
  }, [onFallback])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      onFallbackRef.current?.()
      return
    }

    const gl =
      canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        powerPreference: 'high-performance',
      }) ??
      (canvas.getContext('experimental-webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
      }) as WebGLRenderingContext | null)

    if (!gl) {
      onFallbackRef.current?.()
      return
    }

    const vs = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE)
    const fs = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE)
    if (!vs || !fs) {
      onFallbackRef.current?.()
      return
    }

    const program = gl.createProgram()
    if (!program) {
      onFallbackRef.current?.()
      return
    }

    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      onFallbackRef.current?.()
      return
    }

    gl.useProgram(program)

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    )

    const posLoc = gl.getAttribLocation(program, 'a_position')
    gl.enableVertexAttribArray(posLoc)
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0)

    const locResolution = gl.getUniformLocation(program, 'u_resolution')
    const locDpr = gl.getUniformLocation(program, 'u_dpr')
    const locTime = gl.getUniformLocation(program, 'u_time')
    const locHeroPos = gl.getUniformLocation(program, 'u_heroPos')
    const locHeroHalfSize = gl.getUniformLocation(program, 'u_heroHalfSize')
    const locHeroStretch = gl.getUniformLocation(program, 'u_heroStretch')
    const locHeroAlpha = gl.getUniformLocation(program, 'u_heroAlpha')
    const locWobble = gl.getUniformLocation(program, 'u_wobble')
    const locCheckProgress = gl.getUniformLocation(program, 'u_checkProgress')
    const locPopHole = gl.getUniformLocation(program, 'u_popHole')
    const locPopWave = gl.getUniformLocation(program, 'u_popWave')
    const locPopOrigin = gl.getUniformLocation(program, 'u_popOrigin')
    const locDroplets = gl.getUniformLocation(program, 'u_droplets')
    const locDropletBlend = gl.getUniformLocation(program, 'u_dropletBlend')

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const cssW = window.innerWidth
    const cssH = window.innerHeight
    canvas.width = Math.round(cssW * dpr)
    canvas.height = Math.round(cssH * dpr)
    gl.viewport(0, 0, canvas.width, canvas.height)

    gl.clearColor(0, 0, 0, 0)

    const targetX = cssW / 2
    const targetY = cssH / 2
    const startHalfW = anchor.width / 2
    const startHalfH = anchor.height / 2

    const dropletData = new Float32Array(DROPLET_COUNT * 4)
    let droplets: DropletBody[] = []
    let hasPopped = false
    let hasCompleted = false
    let rafId = 0

    const startTime = performance.now()
    let prevTime = startTime

    const finishOnce = () => {
      if (hasCompleted) return
      hasCompleted = true
      onCompleteRef.current()
    }

    const render = (now: number) => {
      const elapsed = now - startTime
      const dt = Math.min((now - prevTime) / 1000, 0.04)
      prevTime = now

      // 1. Hero position: smooth rise from button center to exact viewport center
      const riseU = easeOutQuint(clamp01((elapsed - T_RISE_START) / (T_RISE_END - T_RISE_START)))
      const heroX = anchor.startCenterX + (targetX - anchor.startCenterX) * riseU
      const heroY = anchor.startCenterY + (targetY - anchor.startCenterY) * riseU

      // 2. Hero shape: exact pill -> tiny gleaming droplet -> inflated bubble -> elastic squash -> rupture
      let halfW = startHalfW
      let halfH = startHalfH
      let stretchX = 1.0
      let stretchY = 1.0
      let heroAlpha = 1.0
      let wobble = 0.25
      let checkProgress = 0.0
      let popHole = 0.0
      let popWave = 0.0
      let dropletBlend = 18.0

      if (elapsed < T_CONTRACT_END) {
        // Button capsule physically contracts inward into a compact gleaming chrome droplet
        const u = easeInOutCubic(clamp01(elapsed / T_CONTRACT_END))
        const dropR = 23.0
        halfW = startHalfW + (dropR - startHalfW) * u
        halfH = startHalfH + (dropR - startHalfH) * u
        // Slight vertical plumpness as horizontal surface tension pulls inward
        stretchY = 1.0 + Math.sin(u * Math.PI) * 0.14
        stretchX = 1.0 - Math.sin(u * Math.PI) * 0.05
        wobble = 0.25 + u * 0.55
      } else if (elapsed < T_RISE_END) {
        // Droplet glides upward with vertical inertia stretch & inflates to full bubble (r = 62px)
        const u = easeOutCubic(clamp01((elapsed - T_CONTRACT_END) / (T_RISE_END - T_CONTRACT_END)))
        const r = 23.0 + (62.0 - 23.0) * u
        halfW = r
        halfH = r
        const velBell = Math.sin(u * Math.PI)
        stretchY = 1.0 + velBell * 0.24
        stretchX = 1.0 - velBell * 0.12
        wobble = 0.75 + velBell * 0.5
      } else if (elapsed < T_HOLD_END) {
        // Settled bubble at viewport center with gentle organic breathing
        const u = clamp01((elapsed - T_RISE_END) / (T_HOLD_END - T_RISE_END))
        const breathe = Math.sin(u * Math.PI) * 2.5
        halfW = 62.0 + breathe
        halfH = 62.0 + breathe
        wobble = 0.65
      } else if (elapsed < T_POP) {
        // Elastic pre-pop compression + high-frequency surface tension ripples
        const u = easeInQuad(clamp01((elapsed - T_HOLD_END) / (T_POP - T_HOLD_END)))
        const squashR = 62.0 - Math.sin(u * Math.PI * 0.85) * 11.0
        halfW = squashR
        halfH = squashR
        stretchX = 1.0 + Math.sin(u * Math.PI) * 0.09
        stretchY = 1.0 - Math.sin(u * Math.PI) * 0.08
        wobble = 0.8 + u * 3.8
      } else {
        // POP! Hollow rupture expanding outward & handing mass to the 20 metaballs
        if (!hasPopped) {
          hasPopped = true
          droplets = spawnBurstDroplets(targetX, targetY)
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try {
              navigator.vibrate(24)
            } catch {
              // Ignore haptics errors
            }
          }
        }

        const postMs = elapsed - T_POP
        const ruptureU = clamp01(postMs / 150)
        popWave = clamp01(postMs / 340)

        if (ruptureU < 1.0) {
          const snapR = 54.0 + easeOutExpo(ruptureU) * 44.0
          halfW = snapR
          halfH = snapR
          popHole = 0.18 + easeOutCubic(ruptureU) * 1.15
          wobble = 4.2 * (1.0 - ruptureU)
          heroAlpha = 1.0 - ruptureU
        } else {
          heroAlpha = 0.0
        }

        // Metaball surface-tension blend starts sticky (forming liquid necks) then snaps cleanly apart
        dropletBlend = Math.max(7.5, 24.0 * Math.exp(-postMs / 155))

        // Step 2D liquid gravity physics on all 20 droplets
        let anyVisible = false
        for (let i = 0; i < droplets.length; i++) {
          const b = droplets[i]
          const damping = Math.exp(-b.drag * dt)
          b.vx *= damping
          b.vy += b.gravity * dt
          b.x += b.vx * dt
          b.y += b.vy * dt

          // Elongate droplets vertically as downward drip speed picks up
          const dripFactor = clamp01(b.vy / 850)
          b.stretch = 0.08 + dripFactor * 0.68

          // Slight gradual thinning as fast droplets stream off screen
          const offBottom = b.y - b.radius * (1 + b.stretch) > cssH + 36
          const offSides = b.x < -50 || b.x > cssW + 50
          if (!offBottom && !offSides) {
            anyVisible = true
          }

          dropletData[i * 4] = b.x
          dropletData[i * 4 + 1] = b.y
          dropletData[i * 4 + 2] = offBottom || offSides ? 0.0 : b.radius
          dropletData[i * 4 + 3] = b.stretch
        }

        // Complete cleanly right as the last dripping droplet leaves the viewport
        if (postMs > 320 && !anyVisible) {
          finishOnce()
          return
        }
      }

      // 3. Checkmark center-outward emboss progress
      if (elapsed >= T_CHECK_START && elapsed < T_POP) {
        checkProgress = easeOutCubic(clamp01((elapsed - T_CHECK_START) / (T_CHECK_END - T_CHECK_START)))
      } else if (elapsed >= T_POP) {
        checkProgress = Math.max(0, 1.0 - (elapsed - T_POP) / 70)
      }

      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(locResolution, cssW, cssH)
      gl.uniform1f(locDpr, dpr)
      gl.uniform1f(locTime, elapsed / 1000)
      gl.uniform2f(locHeroPos, heroX, heroY)
      gl.uniform2f(locHeroHalfSize, halfW, halfH)
      gl.uniform2f(locHeroStretch, stretchX, stretchY)
      gl.uniform1f(locHeroAlpha, heroAlpha)
      gl.uniform1f(locWobble, wobble)
      gl.uniform1f(locCheckProgress, checkProgress)
      gl.uniform1f(locPopHole, popHole)
      gl.uniform1f(locPopWave, popWave)
      gl.uniform2f(locPopOrigin, targetX, targetY)
      gl.uniform4fv(locDroplets, dropletData)
      gl.uniform1f(locDropletBlend, dropletBlend)

      gl.drawArrays(gl.TRIANGLES, 0, 6)

      if (elapsed >= T_MAX_END) {
        finishOnce()
        return
      }

      rafId = requestAnimationFrame(render)
    }

    rafId = requestAnimationFrame(render)

    return () => {
      cancelAnimationFrame(rafId)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    }
  }, [anchor])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none"
    />
  )
}
