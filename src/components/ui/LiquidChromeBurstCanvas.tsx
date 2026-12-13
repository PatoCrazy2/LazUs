import { useEffect, useRef } from 'react'
import lazusChromeButtonSrc from '../../assets/lazus-chrome-button.webp'
import lazusChromeMatcapSrc from '../../assets/lazus-chrome-matcap.png'
import { silkThemeStore } from '../../lib/silkThemeStore'

export interface LiquidChromeAnchor {
  startCenterX: number
  startCenterY: number
  width: number
  height: number
}

export interface LiquidChromeDockTarget {
  x: number
  y: number
  radius: number
}

export interface LiquidChromeBurstCanvasProps {
  anchor: LiquidChromeAnchor
  /**
   * `'button_morph'` (default, Login/Register & Pairing accept CTA),
   * `'button_morph_heart'` (button contraction -> droplet -> rise -> organic LazUs heart, ideal for docking as envelope seal),
   * `'center_check'` (Paso 1 auto-claim),
   * `'center_check_synced'` (realtime partner celebration synced 1:1 with `button_morph` pop time),
   * or `'center_heart'` (Paso 2 partner pairing ritual with organic LazUs heart).
   */
  mode?:
    | 'button_morph'
    | 'button_morph_heart'
    | 'button_morph_in_place'
    | 'center_check'
    | 'center_check_synced'
    | 'center_heart'
  /** Optional className override for z-index layering (defaults to z-30). */
  className?: string
  /**
   * Optional dock-target getter: when provided, the bubble does NOT pop—instead it glides smoothly
   * from viewport center into the target slot `(x, y, radius)` and cross-fades cleanly into the resting bubble.
   */
  getDockTarget?: () => LiquidChromeDockTarget | null
  /** Optional calm pause (ms) after button contraction finishes so underlying UI (e.g. envelope) can form before the droplet rises. */
  postContractPauseMs?: number
  /** Fired once right when the button finishes compacting into a droplet (T_SPINE_COLLAPSE). */
  onContractEnd?: () => void
  /** Fired at the exact T_POP (or dock-start) frame so the next screen can mount beneath the bubble. */
  onPopStart?: () => void
  /** Fired right when the bubble arrives at its dock target so the resting DOM bubble can reveal. */
  onDockArrive?: () => void
  onBurstComplete: () => void
  onFallback?: () => void
}

// Delicate weightless soap-bubble micro-mist pinhead droplets
const MIST_COUNT = 22

// Approved ~2.90s molten liquid-chrome choreography milestones (ms)
const T_MATCAP_FULL = 540 // Seamless handoff from exact button texture -> live 3D studio MatCap
const T_SPINE_COLLAPSE = 860 // Calm, steady sine contraction of capsule ends into center mass
const T_CONTRACT_END = 1100 // Full 1.10s in-place contraction & living Frame-01 droplet slosh
const T_RISE_END = 1780 // Silky 0.68s ascent to viewport center + organic Frame-03 inflation
const T_CHECK_START = 1660 // Subsurface 3D checkmark begins pushing from beneath molten chrome
const T_CHECK_SCULPTED = 2100 // Full Frame-06/07 3D chrome checkmark + obsidian moat sculpted
const T_HOLD_END = 2520 // 420ms living liquid-mercury hold so checkmark is clearly admired
const T_POP = 2620 // Subtle +7% thin-film soap inhalation -> POP!
const T_FILM_GONE = 2765 // 145ms crisp soap-film capillary unzip across the medallion
const T_END = 2900 // Sparkling chrome-prism micro-mist finishes evaporating cleanly
const T_DOCK_END = T_HOLD_END + 640 // Smooth glide from center into resting card slot
const T_DOCK_FADE_END = T_DOCK_END + 180 // Pixel-locked cross-fade into resting LiquidChromeHeartBubble

// Compact in-place contraction -> droplet -> burst timeline for LazUs Mode
const T_IN_PLACE_SPINE = 620
const T_IN_PLACE_CONTRACT = 780
const T_IN_PLACE_POP = 900
const T_IN_PLACE_FILM_GONE = 1050
const T_IN_PLACE_END = 1280

interface CachedChromeImages {
  buttonImg: HTMLImageElement | null
  matcapImg: HTMLImageElement | null
  started: boolean
}

const imageCache: CachedChromeImages = {
  buttonImg: null,
  matcapImg: null,
  started: false,
}

/**
 * Eagerly decodes the button and studio MatCap textures while the user is still on the form,
 * guaranteeing a synchronous 0ms frame-0 WebGL upload with zero flicker when submit succeeds.
 */
function preloadLiquidChromeAssets(): void {
  if (typeof Image === 'undefined' || imageCache.started) return
  imageCache.started = true

  const btn = new Image()
  btn.decoding = 'async'
  btn.src = lazusChromeButtonSrc
  imageCache.buttonImg = btn

  const mat = new Image()
  mat.decoding = 'async'
  mat.src = lazusChromeMatcapSrc
  imageCache.matcapImg = mat
}

// Start decoding textures immediately upon module import on client
preloadLiquidChromeAssets()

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
  uniform float u_timeSec;

  uniform sampler2D u_buttonTex;
  uniform sampler2D u_matcapTex;
  uniform float u_hasButtonTex;
  uniform float u_hasMatcapTex;
  uniform float u_matcapMix;

  uniform vec2 u_heroPos;
  uniform vec2 u_startHalfSize;
  uniform float u_spineHalfLen;
  uniform float u_baseR;
  uniform float u_dropMode;
  uniform float u_dropAngle;
  uniform float u_rimWaveAmp;
  uniform float u_internalWaveAmp;
  uniform vec2 u_stretch;
  uniform float u_heroAlpha;

  uniform float u_checkProgress;
  uniform float u_checkSharp;
  uniform float u_glyphType;

  uniform float u_thinFilm;
  uniform float u_popHole;
  uniform vec2 u_popOffset;
  uniform vec3 u_bounceTint;

  // xy = CSS position, z = tiny radius (1.0 - 2.8 px), w = alpha
  uniform vec4 u_mist[${MIST_COUNT}];

  float sdSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
    return length(pa - ba * h);
  }

  // Exact Euclidean SDF of a tilted uneven capsule with C-infinity centerline rounding
  float sdMoltenDroplet(vec2 p, float r1, float r2, float h) {
    if (h < 0.01) {
      return length(p) - r1;
    }
    // Smooth |p.x| prevents any medial-axis normal crease inside the droplet interior
    float ax = sqrt(p.x * p.x + 5.2);
    float b = clamp((r1 - r2) / h, -0.95, 0.95);
    float a = sqrt(max(1.0 - b * b, 0.0001));
    float k = -ax * b + p.y * a;
    if (k < 0.0) return length(vec2(ax, p.y)) - r1;
    if (k > a * h) return length(vec2(ax, p.y - h)) - r2;
    return ax * a + p.y * b - r1;
  }

  // C-infinity Log-Sum-Exp smooth checkmark spine (zero bisector crease above the knee)
  float sdSmoothCheck(vec2 p) {
    vec2 a = vec2(-0.34, 0.03);
    vec2 b = vec2(-0.07, 0.28);
    vec2 c = vec2(0.43, -0.20);
    float d1 = sdSegment(p, a, b);
    float d2 = sdSegment(p, b, c);
    float k = 0.042;
    float m = min(d1, d2);
    return m - k * log(exp(-(d1 - m) / k) + exp(-(d2 - m) / k)) + k * 0.693147;
  }

  // Organic rounded LazUs heart loop matching public/badge-96x96.png (plump, playful, non-geometric)
  float sdOrganicHeart(vec2 p) {
    vec2 p0  = vec2( 0.03, -0.13);
    vec2 p1  = vec2( 0.24, -0.26);
    vec2 p2  = vec2( 0.42, -0.14);
    vec2 p3  = vec2( 0.39,  0.06);
    vec2 p4  = vec2( 0.17,  0.16);
    vec2 p5  = vec2( 0.03,  0.30);
    vec2 p6  = vec2(-0.10,  0.35);
    vec2 p7  = vec2(-0.27,  0.22);
    vec2 p8  = vec2(-0.41,  0.04);
    vec2 p9  = vec2(-0.40, -0.17);
    vec2 p10 = vec2(-0.21, -0.29);
    vec2 p11 = vec2(-0.05, -0.22);

    float d0  = sdSegment(p, p0,  p1);
    float d1  = sdSegment(p, p1,  p2);
    float d2  = sdSegment(p, p2,  p3);
    float d3  = sdSegment(p, p3,  p4);
    float d4  = sdSegment(p, p4,  p5);
    float d5  = sdSegment(p, p5,  p6);
    float d6  = sdSegment(p, p6,  p7);
    float d7  = sdSegment(p, p7,  p8);
    float d8  = sdSegment(p, p8,  p9);
    float d9  = sdSegment(p, p9,  p10);
    float d10 = sdSegment(p, p10, p11);
    float d11 = sdSegment(p, p11, p0);

    float m = min(min(min(d0, d1), min(d2, d3)), min(min(d4, d5), min(d6, d7)));
    m = min(m, min(min(d8, d9), min(d10, d11)));

    float k = 0.034;
    float s =
      exp(-(d0 - m) / k) + exp(-(d1 - m) / k) + exp(-(d2 - m) / k) + exp(-(d3 - m) / k) +
      exp(-(d4 - m) / k) + exp(-(d5 - m) / k) + exp(-(d6 - m) / k) + exp(-(d7 - m) / k) +
      exp(-(d8 - m) / k) + exp(-(d9 - m) / k) + exp(-(d10 - m) / k) + exp(-(d11 - m) / k);
    return max(0.0, m - k * log(max(s, 0.0001)) + k * 0.693147);
  }

  // Outer silhouette SDF combining contracting capsule, asymmetric Frame-01 droplet & molten rim waves
  float evalField(vec2 p) {
    float dCapsule = sdSegment(p, vec2(-u_spineHalfLen, 0.0), vec2(u_spineHalfLen, 0.0)) - u_baseR;
    float d = dCapsule;

    if (u_dropMode > 0.001) {
      float ca = cos(u_dropAngle);
      float sa = sin(u_dropAngle);
      float shift = 0.24 * u_baseR * u_dropMode;
      vec2 s = vec2(p.x + sa * shift, p.y - ca * shift);
      // Rotate into droplet local frame where +ly points toward ~1:30 o'clock (Storyboard Frame 01)
      float lx = s.x * ca + s.y * sa;
      float ly = s.x * sa - s.y * ca;
      // Gentle living S-curve slosh perpendicular to the droplet axis
      lx += sin((ly / max(u_baseR, 1.0)) * 1.85 + u_timeSec * 2.7) * (0.085 * u_baseR * u_dropMode);

      float rBelly = u_baseR * (1.0 - 0.04 * u_dropMode);
      float rTip = u_baseR * (1.0 - 0.55 * u_dropMode);
      float segH = max(0.02, 0.94 * u_baseR * u_dropMode);
      float dTear = sdMoltenDroplet(vec2(lx, ly), rBelly, rTip, segH);
      d = mix(dCapsule, dTear, u_dropMode);
    }

    // Low-frequency, lush liquid-mercury boundary harmonics (Storyboard Frames 03 -> 07)
    float theta = atan(p.y, p.x);
    float rLen = length(p);
    float radialFade = smoothstep(0.0, u_baseR * 0.55, rLen);
    float wave =
      0.022 * sin(5.0 * theta - u_timeSec * 1.75 + 0.5) +
      0.017 * cos(6.0 * theta + u_timeSec * 1.30 - 0.9) +
      0.020 * sin(3.0 * theta - u_timeSec * 1.15 + 1.1) +
      0.012 * cos(2.0 * theta + u_timeSec * 1.55);
    d -= u_baseR * u_rimWaveAmp * wave * radialFade;

    return d;
  }

  // Continuous C-infinity 3D heightfield H(p) sculpting dome, liquid waves & 3D embossed checkmark
  float evalHeightFromD(vec2 p, float d) {
    if (d >= 2.5) return 0.0;

    // 1 - s^2 is C-infinity smooth across s = 0 (zero capsule spine crease, zero coin-edge step)
    float s = clamp(1.0 + d / max(u_baseR, 1.0), 0.0, 1.0);
    float h = pow(max(1.0 - s * s, 0.0015), 0.52) * u_baseR * 0.88;

    // Broad internal molten undulation so studio reflections swim organically
    vec2 nq = p / max(u_baseR, 1.0);
    float interiorMask = smoothstep(1.0, 0.70, s);
    float swim =
      sin(nq.x * 2.3 - u_timeSec * 1.95 + cos(nq.y * 2.0 + u_timeSec * 1.45)) * 0.55 +
      cos((nq.x * 0.8 - nq.y * 1.1) * 2.2 + u_timeSec * 1.65) * 0.45;
    h += swim * u_baseR * 0.036 * u_internalWaveAmp * interiorMask;

    // 3D Sculpted Embossed Glyph (Checkmark or Organic Heart) + Smooth Concave Obsidian Moat
    if (u_checkProgress > 0.001) {
      bool isHeart = u_glyphType > 0.5;
      float dc = isHeart ? sdOrganicHeart(nq) : sdSmoothCheck(nq);
      float distFromCenter = length(nq - (isHeart ? vec2(0.0, 0.02) : vec2(-0.02, 0.05)));
      float revealR = u_checkProgress * 0.88;
      float revealMask =
        smoothstep(revealR + 0.22, revealR - 0.06, distFromCenter) *
        smoothstep(0.96, 0.73, s);

      float sigmaRidge = isHeart
        ? mix(0.112, 0.078, u_checkSharp)
        : mix(0.138, 0.096, u_checkSharp);
      float sigmaMoat = isHeart
        ? mix(0.198, 0.152, u_checkSharp)
        : mix(0.232, 0.185, u_checkSharp);
      float ampRidge = (0.16 + 0.25 * u_checkSharp) * u_baseR;
      float ampMoat = (0.04 + 0.175 * u_checkSharp) * u_baseR;

      float ridge = ampRidge * exp(-(dc * dc) / (2.0 * sigmaRidge * sigmaRidge));
      float moat = ampMoat * exp(-(dc * dc) / (2.0 * sigmaMoat * sigmaMoat));
      h += (ridge - moat) * revealMask * smoothstep(0.0, 0.20, u_checkProgress);
    }

    return h;
  }

  float evalHeight(vec2 p) {
    return evalHeightFromD(p, evalField(p));
  }

  // Analytical fallback studio chrome if MatCap image hasn't decoded yet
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
    // Top-left CSS pixel coordinates matching DOM bounding rect
    vec2 p = vec2(gl_FragCoord.x / u_dpr, u_resolution.y - gl_FragCoord.y / u_dpr);
    float aa = 1.05 / max(u_dpr, 1.0);

    vec4 outColor = vec4(0.0);

    if (u_heroAlpha > 0.001) {
      vec2 q = (p - u_heroPos) / max(u_stretch, vec2(0.05));

      // Soft ambient contact shadow beneath the molten chrome
      float dShadow = evalField(q - vec2(0.0, 6.0));
      float shadowAlpha =
        smoothstep(17.0, -2.0, dShadow) * 0.21 * u_heroAlpha * (1.0 - u_popHole * 0.88);
      outColor = vec4(vec3(0.06, 0.02, 0.08) * shadowAlpha, shadowAlpha);

      float dOuter = evalField(q);
      float d = dOuter;

      // Clean off-center soap-bubble film rupture (zero heavy lobes, zero rigid compass ring)
      float holeDist = 999.0;
      float holeR = 0.0;
      if (u_popHole > 0.001) {
        vec2 hp = q - u_popOffset;
        holeDist = length(hp);
        float holeWave = 1.0 + 0.045 * sin(atan(hp.y, hp.x) * 6.0 + 1.2);
        holeR = u_popHole * (u_baseR * 1.32) * holeWave;
        d = max(dOuter, holeR - holeDist);
      }

      float coverage = smoothstep(aa, -aa, d) * u_heroAlpha;

      if (coverage > 0.001) {
        // Central-difference 3D heightfield normal
        float eps = 0.85;
        float hx1 = evalHeight(q + vec2(eps, 0.0));
        float hx0 = evalHeight(q - vec2(eps, 0.0));
        float hy1 = evalHeight(q + vec2(0.0, eps));
        float hy0 = evalHeight(q - vec2(0.0, eps));
        float dhdx = (hx1 - hx0) / (2.0 * eps);
        float dhdy = (hy1 - hy0) / (2.0 * eps);

        vec3 N = normalize(vec3(-dhdx, -dhdy, 1.0));

        // Subtle living tilt of the studio reflection rig as the liquid moves (relaxes to 0 when docked)
        float envRot = sin(u_timeSec * 1.35) * 0.075 * clamp(u_internalWaveAmp, 0.0, 1.0);
        float cr = cos(envRot);
        float sr = sin(envRot);
        vec2 rotN = vec2(N.x * cr - N.y * sr, N.x * sr + N.y * cr);

        vec3 matcapCol = fallbackStudioChrome(N);
        if (u_hasMatcapTex > 0.5) {
          vec2 mUv = clamp(rotN * 0.492 + 0.5, 0.004, 0.996);
          matcapCol = texture2D(u_matcapTex, mUv).rgb;
        }

        // Theme-matched ambient bounce on the extreme grazing bottom meniscus so metal sits in the scene
        float fresnel = pow(1.0 - clamp(N.z, 0.0, 1.0), 3.6);
        float bounce = smoothstep(0.35, 0.96, N.y) * fresnel * 0.16;
        matcapCol = mix(matcapCol, u_bounceTint, bounce);

        vec3 chrome = matcapCol;

        // Frame-0 exact pixel match with lazus-chrome-button.webp flowing smoothly into 3D MatCap
        if (u_matcapMix < 0.999 && u_hasButtonTex > 0.5) {
          float curHalfW = u_spineHalfLen + u_baseR;
          vec2 btnUv = vec2(
            q.x / max(curHalfW * 2.0, 1.0) + 0.5,
            q.y / max(u_baseR * 2.0, 1.0) + 0.5
          );
          // Viscous inward meniscus pull on texture UVs during early contraction
          btnUv += N.xy * (0.045 * u_matcapMix);
          vec4 btnSample = texture2D(u_buttonTex, clamp(btnUv, 0.01, 0.99));
          // Unpremultiply safely near button borders and blend into live 3D MatCap
          vec3 btnRgb = btnSample.a > 0.05 ? btnSample.rgb / max(btnSample.a, 0.25) : matcapCol;
          chrome = mix(btnRgb, matcapCol, u_matcapMix);
        }

        // Pre-pop soap-film thinning: delicate ice + whisper of active silk iridescence near highlight
        if (u_thinFilm > 0.001) {
          float phase = atan(q.y, q.x) * 2.0 + length(q) * 0.06 - u_timeSec * 5.0;
          float tintShift = 0.5 + 0.5 * sin(phase);
          vec3 thinTint = mix(vec3(0.76, 0.90, 1.0), u_bounceTint, tintShift * 0.65);
          chrome = mix(chrome, thinTint, u_thinFilm * fresnel * 0.42);
        }

        // Crisp capillary rim roll-up along the retreating soap-bubble tear edge
        if (u_popHole > 0.001) {
          float rimDist = holeDist - holeR;
          float outerBand = smoothstep(7.5, 1.8, rimDist) * smoothstep(-0.5, 1.8, rimDist);
          float innerLip = smoothstep(2.6, 0.0, abs(rimDist));
          float iridWave = 0.5 + 0.5 * sin(atan(q.y, q.x) * 2.0 + u_popHole * 9.0);
          vec3 prismCol = mix(vec3(0.80, 0.93, 1.0), u_bounceTint, iridWave * 0.62);
          chrome = mix(chrome, vec3(0.03, 0.06, 0.14), outerBand * 0.55);
          chrome = mix(chrome, mix(prismCol, vec3(1.0), 0.55), innerLip * 0.94);
        }

        vec3 premul = chrome * coverage;
        outColor.rgb = premul + outColor.rgb * (1.0 - coverage);
        outColor.a = coverage + outColor.a * (1.0 - coverage);
      }
    }

    // Weightless soap-bubble micro-mist: tiny gleaming chrome-prism beads (crisp obsidian rim + bright core)
    for (int i = 0; i < ${MIST_COUNT}; i++) {
      vec4 m = u_mist[i];
      if (m.w > 0.004 && m.z > 0.15) {
        float md = length(p - m.xy) - m.z;
        float mc = smoothstep(aa, -aa, md) * m.w;
        if (mc > 0.001) {
          vec2 local = (p - m.xy) / max(m.z, 0.45);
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
  return Math.max(0, Math.min(1, t))
}

function smoothstep01(t: number): number {
  const c = clamp01(t)
  return c * c * (3 - 2 * c)
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * clamp01(t)) - 1) / 2
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp01(t), 3)
}

function easeInOutQuint(t: number): number {
  const c = clamp01(t)
  return c < 0.5 ? 16 * c * c * c * c * c : 1 - Math.pow(-2 * c + 2, 5) / 2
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

function createAndBindTexture(
  gl: WebGLRenderingContext,
  unit: number,
  img: HTMLImageElement | null,
  onLateLoad: (loadedImg: HTMLImageElement) => void
): { texture: WebGLTexture | null; isReady: boolean } {
  const texture = gl.createTexture()
  if (!texture) return { texture: null, isReady: false }

  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

  if (img && img.complete && img.naturalWidth > 0) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
    return { texture, isReady: true }
  }

  // 1x1 dark obsidian placeholder while async decode completes
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([6, 12, 26, 255])
  )

  if (img) {
    const handleLoad = () => {
      if (img.naturalWidth > 0) onLateLoad(img)
    }
    img.addEventListener('load', handleLoad, { once: true })
  }

  return { texture, isReady: false }
}

function spawnSoapBubbleMist(cx: number, cy: number, rimRadius: number): MistParticle[] {
  const mist: MistParticle[] = []
  for (let i = 0; i < MIST_COUNT; i++) {
    // Golden-angle organic scatter so mist never forms a geometric circle
    const angle = i * 2.399963 + 0.35
    const speed = 72 + (i % 5) * 34 + (i % 3) * 18
    const startR = 1.65 + (i % 4) * 0.58
    const waveOffset = 1 + 0.05 * Math.sin(angle * 5 + 0.5)
    const spawnDist = rimRadius * waveOffset * (0.80 + (i % 4) * 0.08)

    mist.push({
      x: cx + Math.cos(angle) * spawnDist,
      y: cy + Math.sin(angle) * spawnDist,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 10,
      startRadius: startR,
      lifeMs: 215 + (i % 5) * 28,
    })
  }
  return mist
}

/**
 * Fullscreen transparent WebGL 3D Sculpted Heightfield + Real Studio Chrome MatCap:
 * 1. Exact frame-0 handoff from `lazus-chrome-button.webp` contracting slowly (1.05s) in place
 *    into a living, asymmetric molten droplet faithful to Storyboard Frames 01-02.
 * 2. Silky 0.70s ascent to viewport center, inflating into an undulating molten globule (Frame 03).
 * 3. 3D embossed liquid-chrome checkmark + smooth obsidian moat pushing from beneath the surface
 *    outward (Frames 04 -> 07) with a calm 420ms living hold.
 * 4. Subtle thin-film soap inhalation (+7%) with delicate ice/LazUs-pink iridescence -> clean
 *    155ms soap-bubble capillary pop evaporating into airy micro-mist over `AuthLiquidBackground`.
 */
export function LiquidChromeBurstCanvas({
  anchor,
  mode = 'button_morph',
  className,
  getDockTarget,
  postContractPauseMs = 0,
  onContractEnd,
  onPopStart,
  onDockArrive,
  onBurstComplete,
  onFallback,
}: LiquidChromeBurstCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const getDockTargetRef = useRef(getDockTarget)
  const onContractEndRef = useRef(onContractEnd)
  const onPopStartRef = useRef(onPopStart)
  const onDockArriveRef = useRef(onDockArrive)
  const onCompleteRef = useRef(onBurstComplete)
  const onFallbackRef = useRef(onFallback)

  useEffect(() => {
    getDockTargetRef.current = getDockTarget
  }, [getDockTarget])

  useEffect(() => {
    onContractEndRef.current = onContractEnd
  }, [onContractEnd])

  useEffect(() => {
    onPopStartRef.current = onPopStart
  }, [onPopStart])

  useEffect(() => {
    onDockArriveRef.current = onDockArrive
  }, [onDockArrive])

  useEffect(() => {
    onCompleteRef.current = onBurstComplete
  }, [onBurstComplete])

  useEffect(() => {
    onFallbackRef.current = onFallback
  }, [onFallback])

  useEffect(() => {
    preloadLiquidChromeAssets()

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
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)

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

    let isDisposed = false
    let hasButtonTex = 0
    let hasMatcapTex = 0

    const btnTexState = createAndBindTexture(gl, 0, imageCache.buttonImg, (img) => {
      if (isDisposed || !btnTexState.texture) return
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, btnTexState.texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
      hasButtonTex = 1
    })
    hasButtonTex = btnTexState.isReady ? 1 : 0

    const matTexState = createAndBindTexture(gl, 1, imageCache.matcapImg, (img) => {
      if (isDisposed || !matTexState.texture) return
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, matTexState.texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
      hasMatcapTex = 1
    })
    hasMatcapTex = matTexState.isReady ? 1 : 0

    const locResolution = gl.getUniformLocation(program, 'u_resolution')
    const locDpr = gl.getUniformLocation(program, 'u_dpr')
    const locTimeSec = gl.getUniformLocation(program, 'u_timeSec')
    const locButtonTex = gl.getUniformLocation(program, 'u_buttonTex')
    const locMatcapTex = gl.getUniformLocation(program, 'u_matcapTex')
    const locHasButtonTex = gl.getUniformLocation(program, 'u_hasButtonTex')
    const locHasMatcapTex = gl.getUniformLocation(program, 'u_hasMatcapTex')
    const locMatcapMix = gl.getUniformLocation(program, 'u_matcapMix')
    const locHeroPos = gl.getUniformLocation(program, 'u_heroPos')
    const locStartHalfSize = gl.getUniformLocation(program, 'u_startHalfSize')
    const locSpineHalfLen = gl.getUniformLocation(program, 'u_spineHalfLen')
    const locBaseR = gl.getUniformLocation(program, 'u_baseR')
    const locDropMode = gl.getUniformLocation(program, 'u_dropMode')
    const locDropAngle = gl.getUniformLocation(program, 'u_dropAngle')
    const locRimWaveAmp = gl.getUniformLocation(program, 'u_rimWaveAmp')
    const locInternalWaveAmp = gl.getUniformLocation(program, 'u_internalWaveAmp')
    const locStretch = gl.getUniformLocation(program, 'u_stretch')
    const locHeroAlpha = gl.getUniformLocation(program, 'u_heroAlpha')
    const locCheckProgress = gl.getUniformLocation(program, 'u_checkProgress')
    const locCheckSharp = gl.getUniformLocation(program, 'u_checkSharp')
    const locGlyphType = gl.getUniformLocation(program, 'u_glyphType')
    const locThinFilm = gl.getUniformLocation(program, 'u_thinFilm')
    const locPopHole = gl.getUniformLocation(program, 'u_popHole')
    const locPopOffset = gl.getUniformLocation(program, 'u_popOffset')
    const locBounceTint = gl.getUniformLocation(program, 'u_bounceTint')
    const locMist = gl.getUniformLocation(program, 'u_mist')

    const bounceTint = silkThemeStore.getPalette().c2
    gl.uniform3f(locBounceTint, bounceTint[0], bounceTint[1], bounceTint[2])

    gl.uniform1i(locButtonTex, 0)
    gl.uniform1i(locMatcapTex, 1)

    const cssW = window.innerWidth
    const cssH = window.innerHeight
    // Cap DPR adaptativo para mantener 60 fps fluidos tanto en móvil como en monitores Retina/4K
    const maxDpr = cssW >= 768 ? 1.5 : 1.75
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr)
    canvas.width = Math.round(cssW * dpr)
    canvas.height = Math.round(cssH * dpr)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 0)

    const targetX = cssW / 2
    const targetY = cssH / 2
    const startHalfW = anchor.width / 2
    const startHalfH = anchor.height / 2
    const initialSpine = Math.max(0, startHalfW - startHalfH)

    // Responsive center medallion radius (~64px on mobile, matching Storyboard proportions)
    const medallionR = Math.min(65, Math.max(54, Math.min(cssW, cssH) * 0.168))

    const mistData = new Float32Array(MIST_COUNT * 4)
    let mistParticles: MistParticle[] = []
    let hasPopped = false
    let hasDocked = false
    let hasCompleted = false
    let rafId = 0

    let startTime = performance.now()
    let prevTime = startTime
    let hasReceivedFirstRaf = false

    const finishOnce = () => {
      if (hasCompleted) return
      hasCompleted = true
      onCompleteRef.current()
    }

    const isCenterSynced = mode === 'center_check_synced'
    const isInPlaceBurst = mode === 'button_morph_in_place'
    const isCenterMode =
      mode === 'center_check' || mode === 'center_check_synced' || mode === 'center_heart'
    const glyphType = mode === 'center_heart' || mode === 'button_morph_heart' ? 1.0 : 0.0

    const pauseMs = !isCenterMode ? Math.max(0, postContractPauseMs) : 0
    const riseStart = T_CONTRACT_END + pauseMs
    const riseEnd = T_RISE_END + pauseMs
    const checkStart = T_CHECK_START + pauseMs
    const checkSculpted = T_CHECK_SCULPTED + pauseMs
    const holdEnd = T_HOLD_END + pauseMs
    const popTime = T_POP + pauseMs
    const filmGone = T_FILM_GONE + pauseMs
    const endNormal = T_END + pauseMs
    const dockEnd = T_DOCK_END + pauseMs
    const dockFadeEnd = T_DOCK_FADE_END + pauseMs

    let hasContracted = false

    const render = (now: number, isInitialSyncFrame = false) => {
      if (isDisposed) return
      if (!isInitialSyncFrame && !hasReceivedFirstRaf) {
        // Anclar el reloj en el primer rAF real para que el tiempo de compilación/upload del frame 0 nunca cause saltos
        hasReceivedFirstRaf = true
        startTime = now
        prevTime = now
      }
      const rawElapsed = Math.max(0, now - startTime)
      // `center_check_synced` stays on the full 2.62s button_morph timeline (offset +100ms for WS transit)
      const elapsed = isCenterSynced
        ? rawElapsed + 100
        : isCenterMode
          ? T_CONTRACT_END + rawElapsed
          : rawElapsed
      const dt = Math.min(Math.max((now - prevTime) / 1000, 0), 0.04)
      prevTime = now
      const timeSec = elapsed / 1000

      if (!hasContracted && !isCenterMode && elapsed >= (isInPlaceBurst ? T_IN_PLACE_SPINE : T_SPINE_COLLAPSE)) {
        hasContracted = true
        onContractEndRef.current?.()
      }

      // 1. Texture -> 3D MatCap cross-blend over the first 520ms (instant 3D MatCap in center modes)
      const matcapMix = isCenterMode
        ? 1.0
        : smoothstep01((elapsed - 45) / ((isInPlaceBurst ? 420 : T_MATCAP_FULL) - 45))

      // 2. Hero position: stays in place during full contraction (+ optional envelope pause), then glides to center
      let heroX = isCenterMode ? targetX : anchor.startCenterX
      let heroY = isCenterMode ? targetY : anchor.startCenterY

      if (!isCenterMode && !isInPlaceBurst) {
        if (elapsed < T_CONTRACT_END) {
          // Subtle buoyancy hover (-6px) in the final 300ms of contraction as droplet rounds up
          const preHover = smoothstep01((elapsed - 720) / (T_CONTRACT_END - 720))
          heroY = anchor.startCenterY - preHover * 6
          heroX = anchor.startCenterX + Math.sin(preHover * Math.PI) * 2.5
        } else if (elapsed < riseStart) {
          // Calm in-place hover while the envelope forms beneath the droplet
          const hoverPhase = (elapsed - T_CONTRACT_END) * 0.0055
          heroY = anchor.startCenterY - 6 + Math.sin(hoverPhase) * 2.2
          heroX = anchor.startCenterX + Math.cos(hoverPhase * 0.8) * 1.4
        } else {
          const riseU = easeInOutQuint(clamp01((elapsed - riseStart) / (riseEnd - riseStart)))
          const startLiftY = anchor.startCenterY - 6
          // Subtle organic S-drift during ascent so droplet swims like real fluid
          const swimArcX = Math.sin(riseU * Math.PI) * 7.5
          heroX = anchor.startCenterX + (targetX - anchor.startCenterX) * riseU + swimArcX
          heroY = startLiftY + (targetY - startLiftY) * riseU
        }
      }

      // 3. Sculpted liquid-metal morphology across the 4 beats
      let spineHalfLen = 0
      let baseR = startHalfH
      let dropMode = 0
      let dropAngle = 0.62 + Math.sin(timeSec * 2.9) * 0.11 // ~35 deg upper-right tilt (Frame 01)
      let rimWaveAmp = 0
      let internalWaveAmp = 0
      let stretchX = 1.0
      let stretchY = 1.0
      let heroAlpha = 1.0
      let thinFilm = 0.0
      let popHole = 0.0

      if (isInPlaceBurst) {
        const dropletR = Math.max(21, startHalfH + 6.5)
        if (elapsed < T_IN_PLACE_CONTRACT) {
          const uSpine = easeInOutSine(clamp01(elapsed / T_IN_PLACE_SPINE))
          spineHalfLen = initialSpine * (1 - uSpine)
          const gatherBell = Math.sin(clamp01(elapsed / T_IN_PLACE_SPINE) * Math.PI)
          baseR =
            startHalfH +
            (dropletR - startHalfH) * smoothstep01(elapsed / T_IN_PLACE_CONTRACT) +
            gatherBell * 2.6
          dropMode = smoothstep01((elapsed - 320) / 420)
          rimWaveAmp = smoothstep01((elapsed - 100) / 500) * 0.52
          internalWaveAmp = smoothstep01((elapsed - 80) / 420) * 1.05
          const slosh = Math.sin((elapsed - 300) * 0.01) * smoothstep01((elapsed - 380) / 260)
          stretchX = 1.0 + slosh * 0.05
          stretchY = 1.0 - slosh * 0.05
        } else if (elapsed < T_IN_PLACE_POP) {
          const uInhale = smoothstep01((elapsed - T_IN_PLACE_CONTRACT) / (T_IN_PLACE_POP - T_IN_PLACE_CONTRACT))
          baseR = dropletR + uInhale * 4.5
          dropMode = 1.0 - uInhale * 0.65
          rimWaveAmp = 0.52 + uInhale * 0.25
          internalWaveAmp = 1.05 - uInhale * 0.25
          thinFilm = uInhale
        } else {
          const popR = dropletR + 4.5
          if (!hasPopped) {
            hasPopped = true
            mistParticles = spawnSoapBubbleMist(anchor.startCenterX, anchor.startCenterY, popR)
            onPopStartRef.current?.()
            const canVibrate =
              typeof navigator !== 'undefined' &&
              typeof navigator.vibrate === 'function' &&
              Boolean(navigator.userActivation?.hasBeenActive)
            if (canVibrate) {
              try {
                navigator.vibrate(14)
              } catch {
                // Ignore haptics permission errors
              }
            }
          }

          const postMs = elapsed - T_IN_PLACE_POP
          const filmU = clamp01(postMs / (T_IN_PLACE_FILM_GONE - T_IN_PLACE_POP))
          thinFilm = 1.0

          if (filmU < 1.0) {
            baseR = popR + easeOutCubic(filmU) * 12.0
            rimWaveAmp = 0.8
            internalWaveAmp = 0.6
            popHole = easeOutCubic(filmU) * 1.14
            heroAlpha = 1.0 - smoothstep01((filmU - 0.52) / 0.48)
          } else {
            heroAlpha = 0.0
          }

          for (let i = 0; i < mistParticles.length; i++) {
            const m = mistParticles[i]
            const lifeU = clamp01(postMs / m.lifeMs)
            const drag = Math.exp(-5.8 * dt)
            m.vx *= drag
            m.vy *= drag
            m.x += m.vx * dt
            m.y += m.vy * dt

            const radius = m.startRadius * (1.0 - lifeU * 0.76)
            const alpha = (1.0 - lifeU) * (1.0 - lifeU) * 0.86

            mistData[i * 4] = m.x
            mistData[i * 4 + 1] = m.y
            mistData[i * 4 + 2] = lifeU >= 1.0 ? 0.0 : radius
            mistData[i * 4 + 3] = lifeU >= 1.0 ? 0.0 : alpha
          }
        }
      } else if (isCenterSynced && elapsed < T_RISE_END) {
        // SYNCED CENTER BLOOM (0 -> 1780ms): slow organic inflation matching partner's button_morph pop
        const uBloom = clamp01(elapsed / T_RISE_END)
        const inflate = easeOutCubic(uBloom)
        baseR = Math.max(6, medallionR * inflate)
        heroAlpha = smoothstep01(uBloom / 0.16)
        dropMode = 0.0
        rimWaveAmp = 0.35 + 0.65 * smoothstep01(uBloom)
        internalWaveAmp = 0.95
        const bloomBreath = Math.sin(uBloom * Math.PI) * 0.032
        stretchX = 1.0 + bloomBreath
        stretchY = 1.0 - bloomBreath
      } else if (elapsed < T_CONTRACT_END) {
        // BEAT 1 (0 -> 1100ms): Calm, steady sine contraction from capsule -> living Frame-01 droplet
        const uSpine = easeInOutSine(clamp01(elapsed / T_SPINE_COLLAPSE))
        spineHalfLen = initialSpine * (1 - uSpine)

        // Surface-tension gathering swells the center gently as sides pull inward
        const gatherBell = Math.sin(clamp01(elapsed / T_SPINE_COLLAPSE) * Math.PI)
        const dropletR = 27.5
        baseR =
          startHalfH + (dropletR - startHalfH) * smoothstep01(elapsed / T_CONTRACT_END) + gatherBell * 3.2

        // Asymmetric molten pear-droplet emerges smoothly as capsule ends gather (460 -> 1060ms)
        dropMode = smoothstep01((elapsed - 460) / 600)
        rimWaveAmp = smoothstep01((elapsed - 140) / 700) * 0.48
        internalWaveAmp = smoothstep01((elapsed - 100) / 560) * 1.05

        // Gentle living slosh in place once gathered (780 -> 1100ms)
        const slosh = Math.sin((elapsed - 420) * 0.0085) * smoothstep01((elapsed - 520) / 360)
        stretchX = 1.0 + slosh * 0.048
        stretchY = 1.0 - slosh * 0.048
      } else if (elapsed < riseStart) {
        // BEAT 1b (optional pause while envelope forms): living droplet hovers calmly in place
        baseR = 27.5
        dropMode = 1.0
        rimWaveAmp = 0.48
        internalWaveAmp = 1.05
        const slosh = Math.sin((elapsed - 420) * 0.0085)
        stretchX = 1.0 + slosh * 0.048
        stretchY = 1.0 - slosh * 0.048
      } else if (elapsed < riseEnd) {
        // BEAT 2 (riseStart -> riseEnd): Silky ascent & organic inflation (Frame 01 -> 02 -> 03)
        const uRise = clamp01((elapsed - riseStart) / (riseEnd - riseStart))
        const inflate = easeOutCubic(uRise)
        if (isCenterMode) {
          baseR = Math.max(6, medallionR * inflate)
          heroAlpha = smoothstep01(uRise / 0.24)
          dropMode = 0.0
          rimWaveAmp = 0.4 + 0.6 * smoothstep01(uRise)
          internalWaveAmp = 0.95
        } else {
          baseR = 27.5 + (medallionR - 27.5) * inflate

          // Droplet tail gradually relaxes into the undulating Frame-03/04 liquid medallion
          dropMode = 1.0 - smoothstep01((uRise - 0.08) / 0.82)
          // Slight tilt alignment along upward velocity during initial lift-off
          dropAngle = 0.62 - smoothstep01(uRise / 0.55) * 0.34 + Math.sin(timeSec * 2.8) * 0.09
          rimWaveAmp = 0.48 + 0.52 * smoothstep01(uRise)
          internalWaveAmp = 1.05 - 0.15 * smoothstep01(uRise)

          // Fluid inertia elongation mid-flight + soft viscous cushion settle on arrival
          const flightBell = Math.sin(uRise * Math.PI)
          stretchY = 1.0 + flightBell * 0.11
          stretchX = 1.0 - flightBell * 0.055
        }
      } else if (elapsed < holdEnd) {
        // BEAT 3 (riseEnd -> holdEnd): Living molten medallion while 3D chrome glyph is sculpted & held
        const uHold = clamp01((elapsed - riseEnd) / (holdEnd - riseEnd))
        // Subtle viscous settle oscillation after arriving at center
        const settle = Math.exp(-uHold * 3.8) * Math.sin(uHold * Math.PI * 2.5) * 0.032
        stretchX = 1.0 + settle
        stretchY = 1.0 - settle
        baseR = medallionR + Math.sin(uHold * Math.PI) * 1.8
        rimWaveAmp = 1.0
        internalWaveAmp = 0.90
      } else if (getDockTargetRef.current) {
        // DOCK MODE: Instead of popping, glide smoothly from center into the resting card slot
        if (!hasPopped) {
          hasPopped = true
          onPopStartRef.current?.()
        }

        const dockTarget = getDockTargetRef.current() ?? {
          x: targetX,
          y: Math.max(120, targetY - 120),
          radius: 40,
        }
        const dockU = easeInOutQuint(clamp01((elapsed - holdEnd) / (dockEnd - holdEnd)))

        heroX = targetX + (dockTarget.x - targetX) * dockU
        heroY = targetY + (dockTarget.y - targetY) * dockU
        baseR = medallionR + (dockTarget.radius - medallionR) * dockU
        rimWaveAmp = 1.0 - dockU
        internalWaveAmp = 0.85 * (1.0 - dockU)

        // Gentle vertical elongation mid-flight that relaxes on arrival
        const flightBell = Math.sin(dockU * Math.PI)
        stretchY = 1.0 + flightBell * 0.06
        stretchX = 1.0 - flightBell * 0.035

        if (elapsed >= dockEnd) {
          if (!hasDocked) {
            hasDocked = true
            onDockArriveRef.current?.()
          }
          const fadeU = smoothstep01((elapsed - dockEnd) / (dockFadeEnd - dockEnd))
          heroAlpha = 1.0 - fadeU
        }
      } else if (elapsed < popTime) {
        // BEAT 4a: Subtle +7% soap-bubble thin-film inhalation right before POP
        const uInhale = smoothstep01((elapsed - holdEnd) / (popTime - holdEnd))
        baseR = medallionR + 1.8 + uInhale * 4.8
        rimWaveAmp = 1.0 - uInhale * 0.22
        internalWaveAmp = 0.90 - uInhale * 0.25
        thinFilm = uInhale
      } else {
        // BEAT 4b: Clean soap-bubble capillary rupture & weightless mist evaporation
        const popR = medallionR + 6.6
        if (!hasPopped) {
          hasPopped = true
          mistParticles = spawnSoapBubbleMist(targetX, targetY, popR)
          onPopStartRef.current?.()
          const canVibrate =
            typeof navigator !== 'undefined' &&
            typeof navigator.vibrate === 'function' &&
            Boolean(navigator.userActivation?.hasBeenActive)
          if (canVibrate) {
            try {
              navigator.vibrate(16)
            } catch {
              // Ignore haptics permission errors
            }
          }
        }

        const postMs = elapsed - popTime
        const filmU = clamp01(postMs / (filmGone - popTime))
        thinFilm = 1.0

        if (filmU < 1.0) {
          baseR = popR + easeOutCubic(filmU) * 10.5
          rimWaveAmp = 0.78
          internalWaveAmp = 0.6
          popHole = easeOutCubic(filmU) * 1.12
          // Keep chrome capillary rim crisp while it unzips, fading only at the final instant
          heroAlpha = 1.0 - smoothstep01((filmU - 0.58) / 0.42)
        } else {
          heroAlpha = 0.0
        }

        for (let i = 0; i < mistParticles.length; i++) {
          const m = mistParticles[i]
          const lifeU = clamp01(postMs / m.lifeMs)
          const drag = Math.exp(-5.8 * dt)
          m.vx *= drag
          m.vy *= drag
          m.x += m.vx * dt
          m.y += m.vy * dt

          const radius = m.startRadius * (1.0 - lifeU * 0.76)
          const alpha = (1.0 - lifeU) * (1.0 - lifeU) * 0.86

          mistData[i * 4] = m.x
          mistData[i * 4 + 1] = m.y
          mistData[i * 4 + 2] = lifeU >= 1.0 ? 0.0 : radius
          mistData[i * 4 + 3] = lifeU >= 1.0 ? 0.0 : alpha
        }
      }

      // 4. 3D Embossed Checkmark emergence (Frame 04 subsurface bulge -> Frame 06/07 crisp 3D chrome)
      let checkProgress = 0.0
      let checkSharp = 0.0
      if (!isInPlaceBurst && elapsed >= checkStart) {
        checkProgress = easeOutCubic(
          clamp01((elapsed - checkStart) / (checkSculpted - checkStart))
        )
        // Slight delay on sharpening so Frame 04 clearly shows the bulge beneath the molten skin first
        checkSharp = smoothstep01((elapsed - (checkStart + 75)) / (checkSculpted - checkStart))
        if (elapsed >= holdEnd && !getDockTargetRef.current) {
          // Gently relax ridge height during thin-film soap swell & pop (keep crisp in dock mode)
          const relax = smoothstep01((elapsed - holdEnd) / 140)
          checkSharp *= 1.0 - relax * 0.45
        }
      }

      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(locResolution, cssW, cssH)
      gl.uniform1f(locDpr, dpr)
      gl.uniform1f(locTimeSec, timeSec)
      gl.uniform1f(locHasButtonTex, hasButtonTex)
      gl.uniform1f(locHasMatcapTex, hasMatcapTex)
      gl.uniform1f(locMatcapMix, matcapMix)
      gl.uniform2f(locHeroPos, heroX, heroY)
      gl.uniform2f(locStartHalfSize, startHalfW, startHalfH)
      gl.uniform1f(locSpineHalfLen, spineHalfLen)
      gl.uniform1f(locBaseR, baseR)
      gl.uniform1f(locDropMode, dropMode)
      gl.uniform1f(locDropAngle, dropAngle)
      gl.uniform1f(locRimWaveAmp, rimWaveAmp)
      gl.uniform1f(locInternalWaveAmp, internalWaveAmp)
      gl.uniform2f(locStretch, stretchX, stretchY)
      gl.uniform1f(locHeroAlpha, heroAlpha)
      gl.uniform1f(locCheckProgress, checkProgress)
      gl.uniform1f(locCheckSharp, checkSharp)
      gl.uniform1f(locGlyphType, glyphType)
      gl.uniform1f(locThinFilm, thinFilm)
      gl.uniform1f(locPopHole, popHole)
      gl.uniform2f(locPopOffset, medallionR * 0.20, -medallionR * 0.16)
      gl.uniform4fv(locMist, mistData)

      gl.drawArrays(gl.TRIANGLES, 0, 6)

      const endTime = isInPlaceBurst
        ? T_IN_PLACE_END
        : getDockTargetRef.current
          ? dockFadeEnd
          : endNormal
      if (elapsed >= endTime) {
        finishOnce()
        return
      }

      rafId = requestAnimationFrame((ts) => render(ts, false))
    }

    // Draw frame 0 synchronously so there is zero blank flash when the DOM button hides
    render(startTime, true)

    return () => {
      isDisposed = true
      cancelAnimationFrame(rafId)
      if (btnTexState.texture) gl.deleteTexture(btnTexState.texture)
      if (matTexState.texture) gl.deleteTexture(matTexState.texture)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    }
  }, [anchor, mode, postContractPauseMs])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="liquid-chrome-burst-canvas"
      className={`fixed inset-0 w-full h-full pointer-events-none ${className ?? 'z-30'}`}
    />
  )
}
