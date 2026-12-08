import { memo, useEffect, useId, useRef, useState } from 'react'
import {
  liquidSilkBackdropStore,
  SILK_EPOCH_MS,
} from '../../lib/liquidSilkBackdropStore'
import { LIQUID_SILK_AMBIENT_GLSL } from '../../lib/liquidSilkShader'
import {
  createMutableSilkColors,
  silkThemeStore,
  stepSilkColors,
  type SilkThemePalette,
} from '../../lib/silkThemeStore'

export interface LiquidGlassDropletProps {
  /** Paleta activa de LiquidSilkBackground para sincronizar el color de la gota de cristal. */
  palette: SilkThemePalette
  /** Tamaño CSS cuadrado en píxeles (por defecto 74px). */
  size?: number
  className?: string
}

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
  uniform vec4 u_rect;
  uniform vec2 u_viewport;
  uniform float u_time;
  uniform float u_intensity;

  ${LIQUID_SILK_AMBIENT_GLSL}

  // Cápsula asimétrica de radio variable (Inigo Quilez) para envolvente orgánica de gelatina
  float sdUnevenCapsule(vec2 p, vec2 pa, vec2 pb, float r1, float r2) {
    p -= pa;
    pb -= pa;
    float h = dot(pb, pb);
    vec2 q = vec2(dot(p, vec2(pb.y, -pb.x)), dot(p, pb)) / h;
    q.x = abs(q.x);
    float b = r1 - r2;
    vec2 c = vec2(sqrt(h - b * b), b);
    float k = c.x * q.y - c.y * q.x;
    float m = dot(c, q);
    float n = dot(q, q);
    if (k < 0.0) return sqrt(h * n) - r1;
    else if (k > c.x) return sqrt(h * (n + 1.0 - 2.0 * q.y)) - r2;
    return m - r1;
  }

  // Silueta exacta de Glossy Pink Jelly Droplet.png:
  // lóbulo superior-derecho amplio y convexo + lóbulo inferior-izquierdo redondeado
  // + dos inflexiones orgánicas muy suaves (flanco superior-izquierdo y base inferior)
  float sdDroplet(vec2 p) {
    float base = sdUnevenCapsule(p, vec2(-0.42, 0.46), vec2(0.20, -0.14), 0.34, 0.56);
    vec2 dTopLeft = p - vec2(-0.36, -0.18);
    vec2 dBottom = p - vec2(-0.04, 0.68);
    float pinchTopLeft = exp(-dot(dTopLeft, dTopLeft) * 5.2) * 0.085;
    float pinchBottom = exp(-dot(dBottom, dBottom) * 6.5) * 0.065;
    return base + pinchTopLeft + pinchBottom;
  }

  void main() {
    vec2 canvasPos = vec2(
      gl_FragCoord.x / u_dpr,
      u_canvasCss.y - gl_FragCoord.y / u_dpr
    );

    // Coordenadas normalizadas centradas en [-1, 1] con margen para sombra y destello cáustico
    vec2 uv = (canvasPos / max(u_canvasCss, vec2(1.0))) * 2.0 - 1.0;
    vec2 p = uv * 1.08;

    float d = sdDroplet(p);

    // Sombra flotante suave debajo de la gota teñida con el tono profundo de la seda
    float dShadow = sdDroplet(p - vec2(0.02, 0.09));
    float shadowAlpha = (1.0 - smoothstep(-0.08, 0.24, dShadow)) * 0.28;
    vec3 shadowRgb = mix(u_silk_c0, vec3(0.28, 0.02, 0.18), 0.35);

    // Destello cáustico exterior sutil en la punta inferior izquierda
    float outerCausticDist = length(p - vec2(-0.46, 0.68));
    float outerCaustic = exp(-outerCausticDist * outerCausticDist * 32.0) * 0.45;

    float aa = 0.024;
    if (d > aa) {
      float outA = clamp(shadowAlpha + outerCaustic * (1.0 - shadowAlpha), 0.0, 1.0);
      vec3 outPremul = shadowRgb * shadowAlpha + vec3(1.0) * outerCaustic * (1.0 - shadowAlpha);
      gl_FragColor = vec4(outPremul, outA);
      return;
    }

    float glassAlpha = 1.0 - smoothstep(-aa, aa, d);
    float inward = max(0.0, -d);

    // Normal analítica 2D del contorno orgánico
    float eps = 0.008;
    vec2 grad = vec2(
      sdDroplet(p + vec2(eps, 0.0)) - sdDroplet(p - vec2(eps, 0.0)),
      sdDroplet(p + vec2(0.0, eps)) - sdDroplet(p - vec2(0.0, eps))
    );
    float gLen = length(grad);
    vec2 outDir = gLen > 0.0001 ? grad / gLen : vec2(0.0, -1.0);

    // Perfil de domo 3D regordete (vidrio soplado grueso con bisel Fresnel marcado)
    float u = clamp(inward / 0.34, 0.0, 1.0);
    float bevelSlope = pow(1.0 - u, 1.48) * 2.35;
    vec2 domeTilt = p * 0.42;
    vec3 N = normalize(vec3(outDir * bevelSlope + domeTilt, 1.0));
    vec3 V = vec3(0.0, 0.0, 1.0);

    // UV real del viewport detrás de este píxel + refracción Snell pronunciada
    vec2 baseScreenUv = (u_rect.xy + canvasPos) / max(u_viewport, vec2(1.0));
    float rimCurve = pow(1.0 - u, 1.15);
    vec2 refractPx = -N.xy * (52.0 * rimCurve + 18.0);
    vec2 refractUv = refractPx / max(u_viewport, vec2(1.0));

    // Muestreo cristalino de la seda con ligera dispersión prismática en el borde
    vec3 silkBg = sampleAmbientLiquidSilk(baseScreenUv + refractUv, u_viewport, u_time, u_intensity);
    float prism = (1.0 - u) * 0.22;
    if (prism > 0.01) {
      float rCh = sampleAmbientSilkBase(baseScreenUv + refractUv * (1.0 - prism), u_viewport, u_time, u_intensity).r;
      float bCh = sampleAmbientSilkBase(baseScreenUv + refractUv * (1.0 + prism), u_viewport, u_time, u_intensity).b;
      silkBg.r = mix(silkBg.r, rCh, (1.0 - u) * 0.52);
      silkBg.b = mix(silkBg.b, bCh, (1.0 - u) * 0.52);
    }

    // Absorción óptica Beer-Lambert: centro luminoso y bordes con profundidad saturada de la paleta
    vec3 deepTint = mix(u_silk_c0, u_silk_c1, 0.35);
    vec3 brightTint = mix(u_silk_c2, u_silk_c3, 0.55);
    float edgeDensity = pow(1.0 - u, 1.35);
    vec3 glassCol = mix(silkBg, brightTint, 0.20 * u);
    glassCol = mix(glassCol, deepTint, edgeDensity * 0.42);

    // Surco interno de reflexión de espesor (característico del vidrio grueso)
    float innerGroove = exp(-pow((inward - 0.075) / 0.038, 2.0));
    glassCol = mix(glassCol, deepTint * 0.85, innerGroove * 0.32);

    // Fresnel especular en el contorno
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);
    glassCol = mix(glassCol, vec3(1.0), fresnel * 0.48);

    // Reflejo húmedo curvo principal en el flanco superior izquierdo (igual a la referencia)
    vec3 keyLight = normalize(vec3(-0.62, -0.58, 0.52));
    vec3 H1 = normalize(keyLight + V);
    float specBroad = pow(max(dot(N, H1), 0.0), 11.0);
    float specCore = pow(max(dot(N, H1), 0.0), 42.0);
    // Refuerzo focalizado alargado siguiendo el flanco superior izquierdo (-44°)
    vec2 rp = p - vec2(-0.18, -0.05);
    vec2 rpRot = vec2(rp.x * 0.72 + rp.y * 0.69, -rp.x * 0.69 + rp.y * 0.72);
    float ridgeMask = exp(-dot(rpRot * vec2(2.6, 1.05), rpRot * vec2(2.6, 1.05)) * 2.4);
    // Pequeño brillo ovalado en la coronilla superior derecha
    vec2 crownP = p - vec2(0.24, -0.46);
    float crownSpot = exp(-dot(crownP * vec2(2.2, 3.4), crownP * vec2(2.2, 3.4)) * 4.5);
    glassCol += vec3(1.0, 0.98, 0.995) * (specBroad * 0.56 + specCore * 0.90 + ridgeMask * 0.30 + crownSpot * 0.36);

    // Reflejo curvo interno recorriendo el arco inferior derecho
    vec3 rimLight = normalize(vec3(0.68, 0.56, 0.48));
    float specSide = pow(max(dot(N, normalize(rimLight + V)), 0.0), 18.0) * pow(1.0 - u, 1.25);
    glassCol += vec3(1.0) * specSide * 0.58;

    // Destello cáustico luminoso en la punta inferior izquierda (icono de la referencia)
    vec2 cp = p - vec2(-0.45, 0.66);
    float cDist = length(cp);
    float causticCore = exp(-cDist * cDist * 44.0);
    float causticHalo = exp(-cDist * cDist * 13.0);
    float starV = exp(-abs(cp.x) * 32.0 - abs(cp.y) * 5.0) * 0.45;
    float starH = exp(-abs(cp.y) * 32.0 - abs(cp.x) * 5.0) * 0.45;
    glassCol += vec3(1.0) * (causticCore * 1.05 + causticHalo * 0.40 + starV + starH);

    // Doble labio exterior blanco-nacarado nítido rodeando la gota
    float outerLip = exp(-pow(inward / 0.026, 1.9));
    float innerHaloLip = exp(-pow((inward - 0.055) / 0.022, 2.0)) * 0.34;
    glassCol = mix(glassCol, vec3(1.0), clamp(outerLip * 0.92 + innerHaloLip, 0.0, 0.97));

    glassCol = clamp(glassCol, 0.0, 1.0);

    float outA = glassAlpha + shadowAlpha * (1.0 - glassAlpha);
    vec3 outPremul = glassCol * glassAlpha + shadowRgb * shadowAlpha * (1.0 - glassAlpha);
    gl_FragColor = vec4(outPremul, outA);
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

const FALLBACK_DROPLET_PATH =
  'M 69 10 C 90 10 102 27 100 50 C 98 73 82 91 58 95 C 45 97 38 103 27 101 C 14 99 8 84 12 69 C 16 55 27 45 36 33 C 46 20 55 10 69 10 Z'

/**
 * Burbuja orgánica 3D de cristal líquido (SDF WebGL óptico) sincronizada con
 * `LIQUID_SILK_AMBIENT_GLSL` y `silkThemeStore`. Geometría completamente quieta
 * (sin animación de escala), con refracción real, bisel Fresnel y destello cáustico.
 */
export const LiquidGlassDroplet = memo(function LiquidGlassDroplet({
  palette,
  size = 74,
  className = '',
}: LiquidGlassDropletProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isWebGLReady, setIsWebGLReady] = useState(false)
  const uid = useId().replace(/:/g, '')

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas || typeof window === 'undefined') return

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

    const posLoc = gl.getAttribLocation(program, 'a_position')
    gl.enableVertexAttribArray(posLoc)
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0)

    const uCanvasCss = gl.getUniformLocation(program, 'u_canvasCss')
    const uDpr = gl.getUniformLocation(program, 'u_dpr')
    const uRect = gl.getUniformLocation(program, 'u_rect')
    const uViewport = gl.getUniformLocation(program, 'u_viewport')
    const uTime = gl.getUniformLocation(program, 'u_time')
    const uIntensity = gl.getUniformLocation(program, 'u_intensity')
    const uSilkC0 = gl.getUniformLocation(program, 'u_silk_c0')
    const uSilkC1 = gl.getUniformLocation(program, 'u_silk_c1')
    const uSilkC2 = gl.getUniformLocation(program, 'u_silk_c2')
    const uSilkC3 = gl.getUniformLocation(program, 'u_silk_c3')

    const silkColors = createMutableSilkColors(silkThemeStore.getPalette())
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let rafId = 0
    let isDisposed = false

    const drawFrame = (now: number) => {
      if (isDisposed || document.hidden) {
        rafId = 0
        return
      }

      const rect = container.getBoundingClientRect()
      const w = Math.max(1, rect.width)
      const h = Math.max(1, rect.height)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pxW = Math.max(1, Math.round(w * dpr))
      const pxH = Math.max(1, Math.round(h * dpr))

      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW
        canvas.height = pxH
        gl.viewport(0, 0, pxW, pxH)
      }

      const elapsed = prefersReducedMotion ? 0 : (now - SILK_EPOCH_MS) * 0.001
      const { pulseActive } = liquidSilkBackdropStore.getSnapshot()
      stepSilkColors(silkColors, silkThemeStore.getPalette(), 0.12)

      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(uCanvasCss, w, h)
      gl.uniform1f(uDpr, dpr)
      gl.uniform4f(uRect, rect.left, rect.top, w, h)
      gl.uniform2f(uViewport, Math.max(1, window.innerWidth), Math.max(1, window.innerHeight))
      gl.uniform1f(uTime, elapsed)
      gl.uniform1f(uIntensity, pulseActive ? 1.2 : 1.0)
      gl.uniform3f(uSilkC0, silkColors[0], silkColors[1], silkColors[2])
      gl.uniform3f(uSilkC1, silkColors[3], silkColors[4], silkColors[5])
      gl.uniform3f(uSilkC2, silkColors[6], silkColors[7], silkColors[8])
      gl.uniform3f(uSilkC3, silkColors[9], silkColors[10], silkColors[11])

      gl.drawArrays(gl.TRIANGLES, 0, 6)

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame)
      }
    }

    const scheduleDraw = () => {
      if (isDisposed || document.hidden || rafId !== 0) return
      rafId = window.requestAnimationFrame(drawFrame)
    }

    const handleVisibility = () => {
      if (!document.hidden) {
        scheduleDraw()
      } else if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    const unsubscribeTheme = silkThemeStore.subscribe(() => {
      if (prefersReducedMotion) {
        scheduleDraw()
      }
    })

    setIsWebGLReady(true)
    scheduleDraw()
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      isDisposed = true
      if (rafId) window.cancelAnimationFrame(rafId)
      unsubscribeTheme()
      document.removeEventListener('visibilitychange', handleVisibility)
      gl.deleteBuffer(positionBuffer)
      gl.deleteProgram(program)
      gl.deleteShader(vertexShader)
      gl.deleteShader(fragmentShader)
    }
  }, [])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="liquid-glass-droplet"
      style={{ width: size, height: size }}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`.trim()}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={`block w-full h-full pointer-events-none transition-opacity duration-200 ${
          isWebGLReady ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Fallback estático limpio para SSR o dispositivos sin WebGL */}
      {!isWebGLReady && (
        <svg
          viewBox="0 0 112 112"
          width={size}
          height={size}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            <radialGradient id={`lgd-fb-${uid}`} cx="40%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
              <stop offset="55%" stopColor={palette.brandPink} stopOpacity="0.58" />
              <stop offset="100%" stopColor={palette.brandMagenta} stopOpacity="0.82" />
            </radialGradient>
          </defs>
          <path
            d={FALLBACK_DROPLET_PATH}
            fill={`url(#lgd-fb-${uid})`}
            stroke="#FFFFFF"
            strokeOpacity="0.9"
            strokeWidth="1.8"
          />
          <circle cx="28" cy="86" r="10" fill="#FFFFFF" fillOpacity="0.7" />
        </svg>
      )}
    </div>
  )
})
