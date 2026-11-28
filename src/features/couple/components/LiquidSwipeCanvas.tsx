import type { MotionValue } from 'framer-motion'
import { memo, useEffect, useRef } from 'react'
import lazusChromeMatcapSrc from '../../../assets/lazus-chrome-matcap.png'

export interface LiquidSwipeCanvasProps {
  /** Track CSS width (pill container width, excluding overscan bleed). */
  trackWidth: number
  /** Track CSS height (default 64px). */
  trackHeight: number
  /** Maximum horizontal drag travel in CSS px. */
  maxDrag: number
  /** Live Framer Motion horizontal offset of the draggable orb (0..maxDrag). */
  dragX: MotionValue<number>
  /** Whether the user is actively pressing/dragging the orb. */
  isDragging: boolean
  /** Confirmation state triggering liquid fill collapse + soap-bubble mini-pop. */
  isConfirmed: boolean
  /** Fired once the ~460ms confirmation mini-pop finishes evaporating. */
  onPopComplete: () => void
  /** Fired if WebGL is unavailable so SwipeToStartControl renders its rich CSS fallback. */
  onFallback?: () => void
}

// Canvas overscan padding on all 4 sides so ambient drop shadow, rim ripples, and pop mist never clip
const SWIPE_CANVAS_BLEED = 28

const MIST_COUNT = 16
const T_GATHER_END = 180 // Molten fill trail zips smoothly into the right-hand orb
const T_POP_START = 245 // Brief thin-film inhalation right before capillary pop
const T_FILM_GONE = 365 // 120ms crisp soap-bubble capillary rupture across the orb
const T_POP_END = 470 // Micro-mist finishes evaporating cleanly

interface MatcapCacheState {
  img: HTMLImageElement | null
  started: boolean
}

const matcapCache: MatcapCacheState = {
  img: null,
  started: false,
}

function preloadSwipeMatcap(): void {
  if (typeof Image === 'undefined' || matcapCache.started) return
  matcapCache.started = true
  const img = new Image()
  img.decoding = 'async'
  img.src = lazusChromeMatcapSrc
  matcapCache.img = img
}

preloadSwipeMatcap()

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`

const FRAGMENT_SHADER_SOURCE = `
  precision highp float;

  uniform vec2 u_canvasCss;
  uniform float u_dpr;
  uniform float u_bleed;
  uniform float u_timeSec;

  uniform vec2 u_trackSize;
  uniform float u_fillLeftX;
  uniform float u_orbX;
  uniform float u_orbRadius;
  uniform float u_fillRadius;
  uniform float u_progress;
  uniform vec2 u_orbStretch;
  uniform float u_slosh;
  uniform float u_trackAlpha;
  uniform float u_liquidAlpha;
  uniform float u_thinFilm;
  uniform float u_popHole;
  uniform vec2 u_popOffset;

  uniform sampler2D u_matcapTex;
  uniform float u_hasMatcap;

  // xy = CSS canvas coords, z = radius px, w = alpha
  uniform vec4 u_mist[${MIST_COUNT}];

  float sdSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
    return length(pa - ba * h);
  }

  // Polynomial C-infinity smooth minimum for viscous liquid-mercury metaball fusion
  float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / max(k, 0.0001);
    return min(a, b) - h * h * k * 0.25;
  }

  // Analytical fallback studio chrome matching lazus-chrome-matcap.png
  vec3 fallbackStudioChrome(vec3 N) {
    vec3 obsidian = vec3(0.016, 0.032, 0.072);
    vec3 steel = vec3(0.24, 0.42, 0.70);
    vec3 ice = vec3(0.70, 0.86, 1.0);
    vec3 white = vec3(0.99, 0.995, 1.0);
    float keyBox = exp(-pow((N.x + 0.28) * 2.5, 2.0) - pow((N.y + 0.28) * 2.5, 2.0));
    float fillBox = exp(-pow((N.x - 0.42) * 2.3, 2.0) - pow((N.y - 0.40) * 2.3, 2.0));
    float fres = pow(1.0 - clamp(N.z, 0.0, 1.0), 2.8);
    vec3 c = mix(obsidian, steel, clamp(fillBox * 0.9 + fres * 0.7, 0.0, 1.0));
    c = mix(c, ice, clamp(keyBox * 0.85 + fillBox * 0.45, 0.0, 1.0));
    c = mix(c, white, smoothstep(0.42, 0.90, keyBox));
    return c;
  }

  vec3 sampleStudioChrome(vec3 N, float rotAngle) {
    float cr = cos(rotAngle);
    float sr = sin(rotAngle);
    vec2 rotN = vec2(N.x * cr - N.y * sr, N.x * sr + N.y * cr);
    vec3 col = fallbackStudioChrome(N);
    if (u_hasMatcap > 0.5) {
      vec2 mUv = clamp(rotN * 0.490 + 0.5, 0.005, 0.995);
      col = texture2D(u_matcapTex, mUv).rgb;
    }
    return col;
  }

  // Signed distance of the outer capsule track in track-local coordinates
  float sdTrack(vec2 tp) {
    float r = u_trackSize.y * 0.5;
    vec2 a = vec2(r, r);
    vec2 b = vec2(max(r, u_trackSize.x - r), r);
    return sdSegment(tp, a, b) - r;
  }

  // Signed distance of the unified molten-chrome body (continuous liquid fill + living orb head)
  float evalLiquidSDF(vec2 tp) {
    float cy = u_trackSize.y * 0.5;
    vec2 orbCenter = vec2(u_orbX, cy);
    vec2 qOrb = (tp - orbCenter) / max(u_orbStretch, vec2(0.2));

    // Living molten-mercury boundary harmonics around the orb (same visual DNA as login bubble)
    float theta = atan(qOrb.y, qOrb.x);
    float rLen = length(qOrb);
    float radialFade = smoothstep(0.0, u_orbRadius * 0.55, rLen);
    float waveAmp = 0.022 + abs(u_slosh) * 0.018;
    float orbWave =
      sin(5.0 * theta - u_timeSec * 2.1 + 0.4) * 0.48 +
      cos(3.0 * theta + u_timeSec * 1.45 - 0.8) * 0.52;
    float dOrb = rLen - u_orbRadius * (1.0 + waveAmp * orbWave * radialFade);

    float fillSpan = max(0.0, u_orbX - u_fillLeftX);
    if (fillSpan < 0.75) {
      return dOrb;
    }

    // Continuous molten-chrome fill trail anchored on the left and pulled smoothly behind the orb
    vec2 a = vec2(u_fillLeftX, cy);
    vec2 b = vec2(u_orbX, cy);
    float trailRipple = sin(tp.x * 0.11 - u_timeSec * 2.6 + tp.y * 0.08) * 0.55;
    float dTrail = sdSegment(tp, a, b) - (u_fillRadius + trailRipple);

    // Viscous metaball bridge fusing the liquid fill and the orb into one continuous chrome body
    return smin(dTrail, dOrb, 10.5);
  }

  // Continuous C-infinity 3D heightfield H(tp) for the molten liquid chrome fill + plump orb head
  float evalLiquidHeight(vec2 tp) {
    float d = evalLiquidSDF(tp);
    if (d >= 2.2) return 0.0;

    float cy = u_trackSize.y * 0.5;
    float s = clamp(1.0 + d / max(u_orbRadius, 1.0), 0.0, 1.0);
    float h = pow(max(1.0 - s * s, 0.0012), 0.52) * u_orbRadius * 0.90;

    // Subtle elevated spherical crest on the orb head so it reads as a tactile 3D pearl
    // riding at the front of the continuous liquid-chrome fill
    vec2 qOrb = (tp - vec2(u_orbX, cy)) / max(u_orbRadius, 1.0);
    float orbDist = length(qOrb);
    float orbCrown = exp(-orbDist * orbDist * 1.65) * u_orbRadius * 0.19;
    h += orbCrown * smoothstep(1.0, 0.45, s);

    // Organic internal molten undulation so studio reflections swim naturally along the trail & orb
    vec2 nq = (tp - vec2(u_orbX * 0.5, cy)) / max(u_orbRadius, 1.0);
    float interiorMask = smoothstep(1.0, 0.65, s);
    float swim =
      sin(nq.x * 2.1 - u_timeSec * 1.85 + cos(nq.y * 2.0 + u_timeSec * 1.35)) * 0.55 +
      cos((nq.x * 0.85 - nq.y * 1.15) * 2.1 + u_timeSec * 1.50) * 0.45;
    h += swim * u_orbRadius * 0.038 * interiorMask;

    return h;
  }

  void main() {
    // Top-left CSS coordinates inside the overscanned canvas
    vec2 cp = vec2(gl_FragCoord.x / u_dpr, u_canvasCss.y - gl_FragCoord.y / u_dpr);
    // Track-local CSS coordinates where (0,0) is top-left of the capsule pill
    vec2 tp = cp - vec2(u_bleed);
    float aa = 1.1 / max(u_dpr, 1.0);

    vec4 outColor = vec4(0.0);

    // -------------------------------------------------------------------------
    // LAYER 1: Sculpted 3D Metallic-Chrome Rim + Recessed Liquid-Glass Trough
    // -------------------------------------------------------------------------
    if (u_trackAlpha > 0.001) {
      float dShadow = sdTrack(tp - vec2(0.0, 7.0));
      float shadowA = smoothstep(16.0, -3.0, dShadow) * 0.24 * u_trackAlpha;
      outColor = vec4(vec3(0.08, 0.02, 0.09) * shadowA, shadowA);

      float dOuter = sdTrack(tp);
      float outerCov = smoothstep(aa, -aa, dOuter) * u_trackAlpha;

      if (outerCov > 0.001) {
        // Outward unit gradient of the capsule perimeter
        float epsT = 0.8;
        vec2 gOuter = normalize(vec2(
          sdTrack(tp + vec2(epsT, 0.0)) - sdTrack(tp - vec2(epsT, 0.0)),
          sdTrack(tp + vec2(0.0, epsT)) - sdTrack(tp - vec2(0.0, epsT))
        ) + vec2(1e-5));

        float distIn = max(0.0, -dOuter);
        float bezelW = 4.6;

        // 3D tubular chrome bezel around the capsule edge + concave smoked-glass recessed channel inside
        float bezelMask = 1.0 - smoothstep(bezelW - 1.2, bezelW + 1.4, distIn);

        // Bezel normal: rounded half-torus ring reflecting studio chrome
        float bezelU = clamp((distIn / bezelW) * 2.0 - 1.0, -1.0, 1.0);
        float bezelZ = sqrt(max(1.0 - bezelU * bezelU, 0.05));
        vec3 nBezel = normalize(vec3(gOuter * (-bezelU * 0.92), bezelZ));
        vec3 bezelChrome = sampleStudioChrome(nBezel, sin(u_timeSec * 0.7) * 0.06);
        bezelChrome = clamp(pow(max(bezelChrome, vec3(0.0)), vec3(1.08)) * 1.12, 0.0, 1.0);

        // Warm LazUs pink ambient bounce along the lower underside of the chrome bezel
        float bezelFres = pow(1.0 - clamp(nBezel.z, 0.0, 1.0), 2.8);
        bezelChrome = mix(bezelChrome, vec3(1.0, 0.72, 0.90), smoothstep(0.25, 0.95, nBezel.y) * bezelFres * 0.22);

        // Concave rosy liquid-crystal trough interior (lets LiquidSilkBackground glow through)
        float troughDepth = clamp((distIn - bezelW) / max(u_trackSize.y * 0.5 - bezelW, 1.0), 0.0, 1.0);
        float concaveTilt = (1.0 - troughDepth) * 0.52;
        vec3 nTrough = normalize(vec3(gOuter * concaveTilt, sqrt(max(1.0 - concaveTilt * concaveTilt, 0.1))));
        vec3 troughRefl = sampleStudioChrome(nTrough, -0.05 + sin(u_timeSec * 0.5) * 0.04);

        // Subtle animated directional light sweep inside the rosy crystal channel inviting right swipe
        float sweepX = fract(u_timeSec * 0.42) * 1.6 - 0.3;
        float uX = clamp(tp.x / max(u_trackSize.x, 1.0), 0.0, 1.0);
        float sweepBand = exp(-pow((uX - sweepX) * 5.2, 2.0)) * (1.0 - u_progress * 0.9) * 0.24;

        // Rosy blush crystal base + subtle specular glass reflection + crisp top tube sheen
        vec3 troughBase = vec3(1.0, 0.76, 0.89);
        float reflLum = dot(troughRefl, vec3(0.299, 0.587, 0.114));
        vec3 troughCol = mix(troughBase, vec3(1.0, 0.92, 0.97), clamp(reflLum * 0.45, 0.0, 0.55));
        float topGloss = smoothstep(0.46, 0.02, tp.y / max(u_trackSize.y, 1.0)) * 0.22;
        troughCol = min(troughCol + vec3(1.0, 0.94, 0.98) * (topGloss + sweepBand), vec3(1.0));

        // Soft rose-plum inner lip depth right where the 3D chrome bezel meets the crystal channel
        float grooveAO = exp(-pow((distIn - bezelW - 1.4) / 2.2, 2.0)) * 0.24;
        troughCol = mix(troughCol, vec3(0.68, 0.28, 0.50), grooveAO);

        // Translucent rosy crystal trough (~0.38 alpha) framed by solid mirror chrome bezel (1.0)
        float surfaceAlpha = mix(0.38, 1.0, bezelMask) * outerCov;
        vec3 surfaceCol = mix(troughCol, bezelChrome, bezelMask);

        outColor.rgb = surfaceCol * surfaceAlpha + outColor.rgb * (1.0 - surfaceAlpha);
        outColor.a = surfaceAlpha + outColor.a * (1.0 - surfaceAlpha);
      }
    }

    // -------------------------------------------------------------------------
    // LAYER 2: Unified 3D Liquid-Chrome Fill Trail + Living Orb Head (+ Pop)
    // -------------------------------------------------------------------------
    if (u_liquidAlpha > 0.001) {
      float cy = u_trackSize.y * 0.5;
      float dLiqShadow = evalLiquidSDF(tp - vec2(0.0, 3.5));
      float liqShadowA =
        smoothstep(9.0, -1.0, dLiqShadow) * 0.28 * u_liquidAlpha * (1.0 - u_popHole * 0.9);
      outColor.rgb = vec3(0.03, 0.01, 0.06) * liqShadowA + outColor.rgb * (1.0 - liqShadowA);
      outColor.a = liqShadowA + outColor.a * (1.0 - liqShadowA);

      float dOuterLiq = evalLiquidSDF(tp);
      float dLiq = dOuterLiq;

      // Clean off-center soap-bubble film rupture during confirmation mini-pop
      float holeDist = 999.0;
      float holeR = 0.0;
      if (u_popHole > 0.001) {
        vec2 hp = tp - (vec2(u_orbX, cy) + u_popOffset);
        holeDist = length(hp);
        float holeWave = 1.0 + 0.05 * sin(atan(hp.y, hp.x) * 5.0 + 0.9);
        holeR = u_popHole * (u_orbRadius * 1.45) * holeWave;
        dLiq = max(dOuterLiq, holeR - holeDist);
      }

      float liqCov = smoothstep(aa, -aa, dLiq) * u_liquidAlpha;

      if (liqCov > 0.001) {
        float eps = 0.85;
        float hx1 = evalLiquidHeight(tp + vec2(eps, 0.0));
        float hx0 = evalLiquidHeight(tp - vec2(eps, 0.0));
        float hy1 = evalLiquidHeight(tp + vec2(0.0, eps));
        float hy0 = evalLiquidHeight(tp - vec2(0.0, eps));

        float dhdx = (hx1 - hx0) / (2.0 * eps);
        float dhdy = (hy1 - hy0) / (2.0 * eps);
        vec3 N = normalize(vec3(-dhdx, -dhdy, 1.0));

        float envRot = sin(u_timeSec * 1.25) * 0.08 + u_progress * 0.14;
        vec3 chrome = sampleStudioChrome(N, envRot);

        // Rich mirror contrast matching lazus-chrome-button.webp & login burst bubble
        chrome = clamp(pow(max(chrome, vec3(0.0)), vec3(1.10)) * 1.08, 0.0, 1.0);

        // Warm LazUs pink bounce along the grazing lower meniscus
        float fresnel = pow(1.0 - clamp(N.z, 0.0, 1.0), 3.3);
        float pinkBounce = smoothstep(0.30, 0.96, N.y) * fresnel * 0.18;
        chrome = mix(chrome, vec3(1.0, 0.68, 0.86), pinkBounce);

        // Subtle luminous ice-rose iridescence as swipe nears threshold or inhales before pop
        float nearReady = smoothstep(0.55, 0.98, u_progress) * 0.35 + u_thinFilm;
        if (nearReady > 0.001) {
          vec2 localOrb = tp - vec2(u_orbX, cy);
          float phase = atan(localOrb.y, localOrb.x) * 2.0 + length(localOrb) * 0.07 - u_timeSec * 4.5;
          float roseShift = 0.5 + 0.5 * sin(phase);
          vec3 iridTint = mix(vec3(0.76, 0.91, 1.0), vec3(1.0, 0.70, 0.88), roseShift * 0.65);
          chrome = mix(chrome, iridTint, clamp(nearReady, 0.0, 1.0) * fresnel * 0.44);
        }

        // Crisp capillary rim roll-up along the retreating soap-bubble tear edge
        if (u_popHole > 0.001) {
          float rimDist = holeDist - holeR;
          float outerBand = smoothstep(6.5, 1.5, rimDist) * smoothstep(-0.5, 1.5, rimDist);
          float innerLip = smoothstep(2.4, 0.0, abs(rimDist));
          float iridWave = 0.5 + 0.5 * sin(atan(tp.y - cy, tp.x - u_orbX) * 2.0 + u_popHole * 8.0);
          vec3 prismCol = mix(vec3(0.80, 0.93, 1.0), vec3(1.0, 0.64, 0.86), iridWave * 0.62);
          chrome = mix(chrome, vec3(0.03, 0.06, 0.14), outerBand * 0.55);
          chrome = mix(chrome, mix(prismCol, vec3(1.0), 0.55), innerLip * 0.95);
        }

        outColor.rgb = chrome * liqCov + outColor.rgb * (1.0 - liqCov);
        outColor.a = liqCov + outColor.a * (1.0 - liqCov);
      }
    }

    // -------------------------------------------------------------------------
    // LAYER 3: Weightless Soap-Bubble Chrome-Prism Micro-Mist on Confirmation
    // -------------------------------------------------------------------------
    for (int i = 0; i < ${MIST_COUNT}; i++) {
      vec4 m = u_mist[i];
      if (m.w > 0.004 && m.z > 0.15) {
        float md = length(cp - m.xy) - m.z;
        float mc = smoothstep(aa, -aa, md) * m.w;
        if (mc > 0.001) {
          vec2 local = (cp - m.xy) / max(m.z, 0.45);
          float r2 = clamp(dot(local, local), 0.0, 1.0);
          float spec = smoothstep(0.85, 0.08, length(local + vec2(0.28, 0.28)));
          float tint = mod(float(i), 3.0) * 0.28;
          vec3 rimTint = mix(vec3(0.06, 0.13, 0.28), vec3(0.42, 0.16, 0.34), tint);
          vec3 coreTint = mix(vec3(0.82, 0.93, 1.0), vec3(1.0, 0.76, 0.90), tint);
          vec3 beadCol = mix(coreTint, rimTint, pow(r2, 1.15) * 0.78);
          beadCol = mix(beadCol, vec3(1.0, 1.0, 1.0), spec * 0.88);
          outColor.rgb = beadCol * mc + outColor.rgb * (1.0 - mc);
          outColor.a = mc + outColor.a * (1.0 - mc);
        }
      }
    }

    gl_FragColor = outColor;
  }
`

interface MistParticle {
  x: number
  y: number
  vx: number
  vy: number
  startRadius: number
  lifeMs: number
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t
}

function smoothstep01(t: number): number {
  const c = clamp01(t)
  return c * c * (3 - 2 * c)
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp01(t), 3)
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t)
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2
}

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

function spawnMiniPopMist(cx: number, cy: number, rimRadius: number): MistParticle[] {
  const mist: MistParticle[] = []
  for (let i = 0; i < MIST_COUNT; i++) {
    const angle = i * 2.399963 + 0.42
    const speed = 64 + (i % 4) * 32 + (i % 3) * 16
    const startR = 1.45 + (i % 3) * 0.55
    const spawnDist = rimRadius * (0.76 + (i % 4) * 0.08)

    mist.push({
      x: cx + Math.cos(angle) * spawnDist,
      y: cy + Math.sin(angle) * spawnDist,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 8,
      startRadius: startR,
      lifeMs: 185 + (i % 4) * 26,
    })
  }
  return mist
}

/**
 * Interactive WebGL 3D Liquid-Chrome Swipe Engine:
 * Renders a sculpted 3D metallic-bezel smoked-glass capsule track, a living liquid-mercury orb
 * fused via smooth metaball (`smin`) to a continuous molten-chrome fill trail behind the drag,
 * velocity-driven viscous stretch/slosh, and a clean soap-bubble mini-pop on confirmation.
 */
export const LiquidSwipeCanvas = memo(function LiquidSwipeCanvas({
  trackWidth,
  trackHeight,
  maxDrag,
  dragX,
  isDragging,
  isConfirmed,
  onPopComplete,
  onFallback,
}: LiquidSwipeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const propsRef = useRef({
    trackWidth,
    trackHeight,
    maxDrag,
    dragX,
    isDragging,
    isConfirmed,
    onPopComplete,
    onFallback,
  })

  useEffect(() => {
    propsRef.current = {
      trackWidth,
      trackHeight,
      maxDrag,
      dragX,
      isDragging,
      isConfirmed,
      onPopComplete,
      onFallback,
    }
  }, [trackWidth, trackHeight, maxDrag, dragX, isDragging, isConfirmed, onPopComplete, onFallback])

  useEffect(() => {
    preloadSwipeMatcap()

    const canvas = canvasRef.current
    if (!canvas || typeof window === 'undefined') {
      propsRef.current.onFallback?.()
      return
    }

    const gl =
      canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
      }) ??
      (canvas.getContext('experimental-webgl', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
      }) as WebGLRenderingContext | null)

    if (!gl) {
      propsRef.current.onFallback?.()
      return
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE)
    if (!vs || !fs) {
      propsRef.current.onFallback?.()
      return
    }

    const program = gl.createProgram()
    if (!program) {
      propsRef.current.onFallback?.()
      return
    }

    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      propsRef.current.onFallback?.()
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

    const matcapTex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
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
        const handleLoad = () => {
          if (isDisposed || !matcapTex || matImg.naturalWidth === 0) return
          gl.activeTexture(gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, matcapTex)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, matImg)
          hasMatcap = 1
        }
        matImg.addEventListener('load', handleLoad, { once: true })
      }
    }

    const locCanvasCss = gl.getUniformLocation(program, 'u_canvasCss')
    const locDpr = gl.getUniformLocation(program, 'u_dpr')
    const locBleed = gl.getUniformLocation(program, 'u_bleed')
    const locTimeSec = gl.getUniformLocation(program, 'u_timeSec')
    const locTrackSize = gl.getUniformLocation(program, 'u_trackSize')
    const locFillLeftX = gl.getUniformLocation(program, 'u_fillLeftX')
    const locOrbX = gl.getUniformLocation(program, 'u_orbX')
    const locOrbRadius = gl.getUniformLocation(program, 'u_orbRadius')
    const locFillRadius = gl.getUniformLocation(program, 'u_fillRadius')
    const locProgress = gl.getUniformLocation(program, 'u_progress')
    const locOrbStretch = gl.getUniformLocation(program, 'u_orbStretch')
    const locSlosh = gl.getUniformLocation(program, 'u_slosh')
    const locTrackAlpha = gl.getUniformLocation(program, 'u_trackAlpha')
    const locLiquidAlpha = gl.getUniformLocation(program, 'u_liquidAlpha')
    const locThinFilm = gl.getUniformLocation(program, 'u_thinFilm')
    const locPopHole = gl.getUniformLocation(program, 'u_popHole')
    const locPopOffset = gl.getUniformLocation(program, 'u_popOffset')
    const locMatcapTex = gl.getUniformLocation(program, 'u_matcapTex')
    const locHasMatcap = gl.getUniformLocation(program, 'u_hasMatcap')
    const locMist = gl.getUniformLocation(program, 'u_mist')

    gl.uniform1i(locMatcapTex, 0)
    gl.clearColor(0, 0, 0, 0)

    const mistData = new Float32Array(MIST_COUNT * 4)
    let mistParticles: MistParticle[] = []
    let confirmStartMs: number | null = null
    let hasSpawnedPop = false
    let hasNotifiedPopComplete = false
    let smoothedVel = 0
    let lastCssW = 0
    let lastCssH = 0
    let isPaused = document.hidden
    let rafId = 0

    const startTime = performance.now()
    let prevTime = startTime

    const renderFrame = (now: number) => {
      if (isDisposed || isPaused) return

      const p = propsRef.current
      const dt = Math.min(Math.max((now - prevTime) / 1000, 0), 0.04)
      prevTime = now
      const timeSec = (now - startTime) * 0.001

      const w = Math.max(120, p.trackWidth)
      const h = Math.max(48, p.trackHeight)
      const cssW = w + SWIPE_CANVAS_BLEED * 2
      const cssH = h + SWIPE_CANVAS_BLEED * 2
      const dpr = Math.min(window.devicePixelRatio || 1, 2)

      if (cssW !== lastCssW || cssH !== lastCssH) {
        lastCssW = cssW
        lastCssH = cssH
        canvas.width = Math.round(cssW * dpr)
        canvas.height = Math.round(cssH * dpr)
        gl.viewport(0, 0, canvas.width, canvas.height)
      }

      const safeMaxDrag = Math.max(p.maxDrag, 1)
      const rawX = clamp01(p.dragX.get() / safeMaxDrag)
      const rawVel = p.dragX.getVelocity()
      // Smooth velocity for organic viscous stretch and spring-back slosh
      smoothedVel += (rawVel - smoothedVel) * Math.min(1, dt * 16)

      const startCenterX = h * 0.5
      const endCenterX = w - h * 0.5
      let orbX = startCenterX + (endCenterX - startCenterX) * rawX
      let fillLeftX = startCenterX
      let orbRadius = h * 0.42
      let fillRadius = h * 0.37 + rawX * 2.2
      let stretchX = 1.0 + clamp01(Math.abs(smoothedVel) / 1200) * 0.14
      let stretchY = 1.0 / Math.sqrt(stretchX)
      const slosh = Math.max(-1, Math.min(1, smoothedVel / 900))
      let trackAlpha = 1.0
      let liquidAlpha = 1.0
      let thinFilm = 0.0
      let popHole = 0.0
      let progress = rawX

      if (p.isDragging) {
        orbRadius += 1.2
      }

      if (p.isConfirmed) {
        if (confirmStartMs === null) {
          confirmStartMs = now
        }
        const postConfirmMs = Math.max(0, now - confirmStartMs)
        progress = 1.0
        orbX = endCenterX

        if (postConfirmMs < T_GATHER_END) {
          // Beat 1: Molten fill trail collapses rapidly rightward into the orb while track fades
          const uGather = easeInOutCubic(postConfirmMs / T_GATHER_END)
          fillLeftX = startCenterX + (endCenterX - startCenterX) * uGather
          orbRadius = h * 0.42 + uGather * 5.0
          fillRadius = h * 0.39 * (1.0 - uGather * 0.12)
          trackAlpha = 1.0 - smoothstep01(uGather * 1.1)
          stretchX = 1.0 + Math.sin(uGather * Math.PI) * 0.12
          stretchY = 1.0 - Math.sin(uGather * Math.PI) * 0.07
        } else if (postConfirmMs < T_POP_START) {
          // Beat 2: Brief thin-film soap-bubble inhalation right before pop
          const uInhale = smoothstep01((postConfirmMs - T_GATHER_END) / (T_POP_START - T_GATHER_END))
          fillLeftX = endCenterX
          trackAlpha = 0.0
          orbRadius = h * 0.42 + 5.0 + uInhale * 3.8
          stretchX = 1.0
          stretchY = 1.0
          thinFilm = uInhale
        } else {
          // Beat 3: Clean soap-bubble capillary rupture + sparkling micro-mist evaporation
          fillLeftX = endCenterX
          trackAlpha = 0.0
          const popBaseR = h * 0.42 + 8.8
          thinFilm = 1.0

          if (!hasSpawnedPop) {
            hasSpawnedPop = true
            mistParticles = spawnMiniPopMist(
              endCenterX + SWIPE_CANVAS_BLEED,
              h * 0.5 + SWIPE_CANVAS_BLEED,
              popBaseR
            )
          }

          const popMs = postConfirmMs - T_POP_START
          const filmU = clamp01(popMs / (T_FILM_GONE - T_POP_START))

          if (filmU < 1.0) {
            orbRadius = popBaseR + easeOutCubic(filmU) * 7.5
            popHole = easeOutCubic(filmU) * 1.15
            liquidAlpha = 1.0 - smoothstep01((filmU - 0.55) / 0.45)
          } else {
            liquidAlpha = 0.0
          }

          for (let i = 0; i < mistParticles.length; i++) {
            const m = mistParticles[i]
            const lifeU = clamp01(popMs / m.lifeMs)
            const drag = Math.exp(-6.0 * dt)
            m.vx *= drag
            m.vy *= drag
            m.x += m.vx * dt
            m.y += m.vy * dt

            const radius = m.startRadius * (1.0 - lifeU * 0.78)
            const alpha = (1.0 - lifeU) * (1.0 - lifeU) * 0.88

            mistData[i * 4] = m.x
            mistData[i * 4 + 1] = m.y
            mistData[i * 4 + 2] = lifeU >= 1.0 ? 0.0 : radius
            mistData[i * 4 + 3] = lifeU >= 1.0 ? 0.0 : alpha
          }

          if (postConfirmMs >= T_POP_END && !hasNotifiedPopComplete) {
            hasNotifiedPopComplete = true
            p.onPopComplete()
            return
          }
        }
      } else {
        confirmStartMs = null
        hasSpawnedPop = false
        hasNotifiedPopComplete = false
        mistData.fill(0)
      }

      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(locCanvasCss, cssW, cssH)
      gl.uniform1f(locDpr, dpr)
      gl.uniform1f(locBleed, SWIPE_CANVAS_BLEED)
      gl.uniform1f(locTimeSec, timeSec)
      gl.uniform2f(locTrackSize, w, h)
      gl.uniform1f(locFillLeftX, fillLeftX)
      gl.uniform1f(locOrbX, orbX)
      gl.uniform1f(locOrbRadius, orbRadius)
      gl.uniform1f(locFillRadius, fillRadius)
      gl.uniform1f(locProgress, progress)
      gl.uniform2f(locOrbStretch, stretchX, stretchY)
      gl.uniform1f(locSlosh, slosh)
      gl.uniform1f(locTrackAlpha, trackAlpha)
      gl.uniform1f(locLiquidAlpha, liquidAlpha)
      gl.uniform1f(locThinFilm, thinFilm)
      gl.uniform1f(locPopHole, popHole)
      gl.uniform2f(locPopOffset, -orbRadius * 0.22, -orbRadius * 0.18)
      gl.uniform1f(locHasMatcap, hasMatcap)
      gl.uniform4fv(locMist, mistData)

      gl.drawArrays(gl.TRIANGLES, 0, 6)
      rafId = window.requestAnimationFrame(renderFrame)
    }

    if (!isPaused) {
      rafId = window.requestAnimationFrame(renderFrame)
    }

    const handleVisibilityChange = () => {
      isPaused = document.hidden
      if (!isPaused && !isDisposed && !hasNotifiedPopComplete) {
        prevTime = performance.now()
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
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      gl.deleteTexture(matcapTex)
      gl.deleteBuffer(quadBuffer)
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="liquid-swipe-webgl"
      style={{
        left: `${-SWIPE_CANVAS_BLEED}px`,
        top: `${-SWIPE_CANVAS_BLEED}px`,
        width: `${trackWidth + SWIPE_CANVAS_BLEED * 2}px`,
        height: `${trackHeight + SWIPE_CANVAS_BLEED * 2}px`,
      }}
      className="absolute pointer-events-none select-none block"
    />
  )
})
