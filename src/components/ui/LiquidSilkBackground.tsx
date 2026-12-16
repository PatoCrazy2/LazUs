import React, {
  createContext,
  memo,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { detectStandaloneMode } from '../../features/notifications/utils/pushSupport'
import {
  liquidSilkBackdropStore,
  SILK_EPOCH_MS,
  type LiquidSilkBackdropSnapshot,
} from '../../lib/liquidSilkBackdropStore'
import { LIQUID_SILK_AMBIENT_GLSL } from '../../lib/liquidSilkShader'
import { recordWebglContextLost } from '../../lib/perfDiagnostics'
import {
  createMutableSilkColors,
  silkThemeStore,
  stepSilkColors,
  type SilkThemePalette,
} from '../../lib/silkThemeStore'

export interface LiquidSilkBackgroundProps {
  pulseActive?: boolean
  /** Renders its own WebGL silk layer inside the current stacking context (e.g. z-50 fullscreen overlay over opaque pages). */
  standalone?: boolean
  /** Temporarily elevates the single root WebGL backdrop above app chrome (z-[45]) without spawning a duplicate WebGL context. */
  elevated?: boolean
}

const OBSIDIAN_SILK_PALETTE: SilkThemePalette = {
  id: 'titanium',
  label: 'Obsidiana',
  c0: [0.02, 0.022, 0.032],
  c1: [0.065, 0.07, 0.092],
  c2: [0.145, 0.152, 0.19],
  c3: [0.255, 0.265, 0.315],
  brandPink: '#3e4250',
  brandMagenta: '#242732',
  brandBlush: '#13151e',
  themeColor: '#07080D',
  swatchGradient: 'linear-gradient(145deg, #0D0E14 0%, #07080D 52%, #13151E 100%)',
  fallbackBackground:
    'radial-gradient(75% 60% at 22% 24%, rgba(76, 80, 96, 0.42) 0%, rgba(28, 30, 38, 0.72) 48%, rgba(7, 8, 13, 0) 100%), radial-gradient(70% 58% at 82% 72%, rgba(62, 66, 82, 0.36) 0%, rgba(20, 22, 30, 0.65) 52%, rgba(7, 8, 13, 0) 100%), linear-gradient(145deg, #0D0E14 0%, #07080D 52%, #13151E 100%)',
}

export interface LiquidSilkBackdropHostProps {
  children?: React.ReactNode
}

const LiquidSilkHostContext = createContext(false)

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  varying vec2 v_uv;
  void main() {
    v_uv = a_position * 0.5 + 0.5;
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`

const FRAGMENT_SHADER_SOURCE = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif

  uniform float u_time;
  uniform vec2 u_resolution;
  uniform float u_intensity;
  uniform vec2 u_obsidian_origin;
  uniform float u_obsidian_progress;

  varying vec2 v_uv;

  ${LIQUID_SILK_AMBIENT_GLSL}

  void main() {
    // Top-down screen UV matching CSS & LiquidCrystalCard coordinate space
    vec2 screenUv = vec2(v_uv.x, 1.0 - v_uv.y);
    vec3 color = sampleAmbientLiquidSilk(screenUv, u_resolution, u_time, u_intensity);

    if (u_obsidian_progress > 0.001) {
      float minDim = max(min(u_resolution.x, u_resolution.y), 1.0);
      vec2 aspect = u_resolution / minDim;
      vec2 delta = (screenUv - u_obsidian_origin) * aspect;
      float dist = length(delta);
      float angle = atan(delta.y, delta.x);

      // Deforma el frente del líquido negro con las mismas ondas fluidas de la seda (forma orgánica irregular)
      vec2 pos = screenUvToSilkPos(screenUv, u_resolution);
      float h = evalAmbientSilkDrape(pos, u_time, u_intensity);
      float warp =
        (h - 0.5) * 0.44 +
        sin(angle * 3.0 + u_time * 0.85) * 0.075 +
        cos(angle * 5.0 - u_time * 0.65) * 0.042;

      float front = u_obsidian_progress * 2.35 - 0.18;
      float mask = 1.0 - smoothstep(front - 0.16, front + 0.05, dist + warp);

      // Conserva 100% los pliegues, profundidad y reflejos especulares en tonos seda negra obsidiana
      float lum = dot(color, vec3(0.299, 0.587, 0.114));
      float sheen = pow(clamp((lum - 0.56) / 0.44, 0.0, 1.0), 1.55);
      vec3 obsBase = mix(vec3(0.018, 0.020, 0.028), vec3(0.068, 0.072, 0.094), smoothstep(0.12, 0.52, h));
      obsBase = mix(obsBase, vec3(0.155, 0.162, 0.200), smoothstep(0.48, 0.86, h));
      vec3 obsidianCol = mix(obsBase, vec3(0.36, 0.375, 0.43), sheen * 0.65);

      color = mix(color, obsidianCol, mask);
    }

    gl_FragColor = vec4(color, 1.0);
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

const SERVER_SNAPSHOT: LiquidSilkBackdropSnapshot = {
  isMounted: false,
  pulseActive: false,
  elevated: false,
  obsidianActive: false,
  obsidianOrigin: null,
  obsidianInstant: false,
}

interface SilkWebGLPipeline {
  gl: WebGLRenderingContext
  program: WebGLProgram
  vertexShader: WebGLShader
  fragmentShader: WebGLShader
  positionBuffer: WebGLBuffer | null
  uTime: WebGLUniformLocation | null
  uResolution: WebGLUniformLocation | null
  uIntensity: WebGLUniformLocation | null
  uObsidianOrigin: WebGLUniformLocation | null
  uObsidianProgress: WebGLUniformLocation | null
  uSilkC0: WebGLUniformLocation | null
  uSilkC1: WebGLUniformLocation | null
  uSilkC2: WebGLUniformLocation | null
  uSilkC3: WebGLUniformLocation | null
}

/**
 * Internal 100% procedural WebGL canvas renderer for the pearl-pink liquid satin backdrop.
 * Zero raster textures — boots on frame 0 synchronized with `SILK_EPOCH_MS`, and uses a ref
 * for `pulseActive` so toggling pulse intensity never tears down the WebGL context.
 */
const LiquidSilkCanvasLayer: React.FC<LiquidSilkBackgroundProps> = memo(
  function LiquidSilkCanvasLayer({ pulseActive = false, standalone = false, elevated = false }) {
    const containerRef = useRef<HTMLDivElement | null>(null)
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const pulseRef = useRef(pulseActive)
    const [isWebGLReady, setIsWebGLReady] = useState(false)
    const [isPwaStandalone] = useState(() => detectStandaloneMode())
    const themeId = useSyncExternalStore(
      silkThemeStore.subscribe,
      silkThemeStore.getThemeId,
      () => 'rose' as const
    )
    const backdropSnap = useSyncExternalStore(
      liquidSilkBackdropStore.subscribe,
      liquidSilkBackdropStore.getSnapshot,
      () => SERVER_SNAPSHOT
    )
    const activePalette = backdropSnap.obsidianActive
      ? OBSIDIAN_SILK_PALETTE
      : silkThemeStore.getPalette()
    void themeId

    useEffect(() => {
      pulseRef.current = pulseActive
    }, [pulseActive])

    useEffect(() => {
      const canvas = canvasRef.current
      const container = containerRef.current
      if (!canvas || typeof window === 'undefined') return

      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

      if (prefersReducedMotion) return

      const silkColors = createMutableSilkColors(silkThemeStore.getPalette())
      const initialSnap = liquidSilkBackdropStore.getSnapshot()
      let obsidianLinear = initialSnap.obsidianActive ? 1.0 : 0.0
      let prevNow = performance.now()

      let pipeline: SilkWebGLPipeline | null = null
      let rafId = 0
      let postResumeRafId = 0
      let postResumeTimerId: ReturnType<typeof setTimeout> | null = null
      let isDisposed = false
      let isPaused = document.hidden

      const disposePipeline = () => {
        if (!pipeline) return
        const { gl, positionBuffer, program, vertexShader, fragmentShader } = pipeline
        pipeline = null
        if (!gl.isContextLost()) {
          if (positionBuffer) gl.deleteBuffer(positionBuffer)
          gl.deleteProgram(program)
          gl.deleteShader(vertexShader)
          gl.deleteShader(fragmentShader)
        }
      }

      const resize = () => {
        if (!canvas || isDisposed || !pipeline) return
        const { gl, uResolution } = pipeline
        if (gl.isContextLost()) return

        // Match NFC visor 2.0x Retina DPR and follow actual rendered box (full cover in iOS PWA)
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const rect = (container ?? canvas).getBoundingClientRect()
        const cssWidth = standalone
          ? rect.width > 0
            ? rect.width
            : window.innerWidth
          : Math.max(rect.width, window.innerWidth)
        const cssHeight = standalone
          ? rect.height > 0
            ? rect.height
            : window.innerHeight
          : Math.max(rect.height, window.innerHeight)

        const width = Math.max(1, Math.ceil(cssWidth * dpr))
        const height = Math.max(1, Math.ceil(cssHeight * dpr))
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width
          canvas.height = height
        }
        gl.viewport(0, 0, width, height)
        gl.uniform2f(uResolution, width, height)
      }

      const initPipeline = (): boolean => {
        disposePipeline()

        const gl = canvas.getContext('webgl', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: 'low-power',
          preserveDrawingBuffer: false,
        })

        if (!gl || gl.isContextLost()) {
          setIsWebGLReady(false)
          return false
        }

        const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE)
        const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE)
        if (!vertexShader || !fragmentShader) {
          if (vertexShader) gl.deleteShader(vertexShader)
          if (fragmentShader) gl.deleteShader(fragmentShader)
          setIsWebGLReady(false)
          return false
        }

        const program = gl.createProgram()
        if (!program) {
          gl.deleteShader(vertexShader)
          gl.deleteShader(fragmentShader)
          setIsWebGLReady(false)
          return false
        }

        gl.attachShader(program, vertexShader)
        gl.attachShader(program, fragmentShader)
        gl.linkProgram(program)

        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          gl.deleteProgram(program)
          gl.deleteShader(vertexShader)
          gl.deleteShader(fragmentShader)
          setIsWebGLReady(false)
          return false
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

        pipeline = {
          gl,
          program,
          vertexShader,
          fragmentShader,
          positionBuffer,
          uTime: gl.getUniformLocation(program, 'u_time'),
          uResolution: gl.getUniformLocation(program, 'u_resolution'),
          uIntensity: gl.getUniformLocation(program, 'u_intensity'),
          uObsidianOrigin: gl.getUniformLocation(program, 'u_obsidian_origin'),
          uObsidianProgress: gl.getUniformLocation(program, 'u_obsidian_progress'),
          uSilkC0: gl.getUniformLocation(program, 'u_silk_c0'),
          uSilkC1: gl.getUniformLocation(program, 'u_silk_c1'),
          uSilkC2: gl.getUniformLocation(program, 'u_silk_c2'),
          uSilkC3: gl.getUniformLocation(program, 'u_silk_c3'),
        }

        resize()
        setIsWebGLReady(true)
        return true
      }

      const stopLoop = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
      }

      const schedulePostResumeResize = () => {
        resize()
        if (postResumeRafId) {
          window.cancelAnimationFrame(postResumeRafId)
        }
        postResumeRafId = window.requestAnimationFrame(() => {
          postResumeRafId = 0
          resize()
        })
        if (postResumeTimerId !== null) {
          clearTimeout(postResumeTimerId)
        }
        postResumeTimerId = setTimeout(() => {
          postResumeTimerId = null
          resize()
        }, 200)
      }

      const renderFrame = (now: number) => {
        rafId = 0
        if (isDisposed || isPaused) return
        if (!pipeline || pipeline.gl.isContextLost()) return

        const {
          gl,
          uTime,
          uIntensity,
          uObsidianOrigin,
          uObsidianProgress,
          uSilkC0,
          uSilkC1,
          uSilkC2,
          uSilkC3,
        } = pipeline

        const dtSec = Math.min(Math.max((now - prevNow) * 0.001, 0), 0.05)
        prevNow = now
        const elapsed = (now - SILK_EPOCH_MS) * 0.001
        const snap = liquidSilkBackdropStore.getSnapshot()

        if (snap.obsidianInstant) {
          obsidianLinear = snap.obsidianActive ? 1.0 : 0.0
        } else if (snap.obsidianActive) {
          obsidianLinear = Math.min(1.0, obsidianLinear + dtSec / 0.62)
        } else {
          obsidianLinear = Math.max(0.0, obsidianLinear - dtSec / 0.5)
        }

        // Ease-out suave al expandir líquido negro; ease-in acelerado al succionarlo
        const easedObsidian = snap.obsidianActive
          ? 1.0 - Math.pow(1.0 - obsidianLinear, 2.4)
          : Math.pow(obsidianLinear, 1.85)

        const originXUv =
          snap.obsidianOrigin && window.innerWidth > 0
            ? snap.obsidianOrigin.x / window.innerWidth
            : 0.86
        const originYUv =
          snap.obsidianOrigin && window.innerHeight > 0
            ? snap.obsidianOrigin.y / window.innerHeight
            : 0.08

        stepSilkColors(silkColors, silkThemeStore.getPalette(), 0.1)
        gl.uniform1f(uTime, elapsed)
        gl.uniform1f(uIntensity, pulseRef.current ? 1.2 : 1.0)
        gl.uniform2f(uObsidianOrigin, originXUv, originYUv)
        gl.uniform1f(uObsidianProgress, easedObsidian)
        gl.uniform3f(uSilkC0, silkColors[0], silkColors[1], silkColors[2])
        gl.uniform3f(uSilkC1, silkColors[3], silkColors[4], silkColors[5])
        gl.uniform3f(uSilkC2, silkColors[6], silkColors[7], silkColors[8])
        gl.uniform3f(uSilkC3, silkColors[9], silkColors[10], silkColors[11])
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        rafId = window.requestAnimationFrame(renderFrame)
      }

      const startLoopIfReady = () => {
        if (isDisposed || isPaused || rafId !== 0) return
        if (!pipeline || pipeline.gl.isContextLost()) return
        prevNow = performance.now()
        rafId = window.requestAnimationFrame(renderFrame)
      }

      const resumeAndSync = () => {
        if (isDisposed) return
        isPaused = document.hidden
        if (isPaused) {
          stopLoop()
          return
        }

        if (!pipeline || pipeline.gl.isContextLost()) {
          initPipeline()
        }
        schedulePostResumeResize()
        startLoopIfReady()
      }

      const handleContextLost = (event: Event) => {
        event.preventDefault()
        recordWebglContextLost()
        stopLoop()
        pipeline = null
        setIsWebGLReady(false)
      }

      const handleContextRestored = () => {
        if (isDisposed) return
        if (initPipeline()) {
          schedulePostResumeResize()
          startLoopIfReady()
        }
      }

      if (initPipeline()) {
        startLoopIfReady()
      }

      const visualViewport = window.visualViewport
      let resizeObserver: ResizeObserver | null = null
      if (typeof ResizeObserver !== 'undefined' && container) {
        resizeObserver = new ResizeObserver(() => {
          resize()
        })
        resizeObserver.observe(container)
      }

      canvas.addEventListener('webglcontextlost', handleContextLost)
      canvas.addEventListener('webglcontextrestored', handleContextRestored)
      window.addEventListener('resize', resize, { passive: true })
      window.addEventListener('pageshow', resumeAndSync)
      visualViewport?.addEventListener('resize', resize)
      document.addEventListener('visibilitychange', resumeAndSync)

      return () => {
        isDisposed = true
        stopLoop()
        if (postResumeRafId) window.cancelAnimationFrame(postResumeRafId)
        if (postResumeTimerId !== null) clearTimeout(postResumeTimerId)
        resizeObserver?.disconnect()
        canvas.removeEventListener('webglcontextlost', handleContextLost)
        canvas.removeEventListener('webglcontextrestored', handleContextRestored)
        window.removeEventListener('resize', resize)
        window.removeEventListener('pageshow', resumeAndSync)
        visualViewport?.removeEventListener('resize', resize)
        document.removeEventListener('visibilitychange', resumeAndSync)
        disposePipeline()
      }
    }, [standalone])

    const edgeFadeStyle = {
      '--silk-edge-fade-color': activePalette.themeColor,
    } as React.CSSProperties
    const layerZClass = !standalone && elevated ? 'z-[45]' : 'z-0'

    return (
      <>
        <div
          ref={containerRef}
          aria-hidden="true"
          data-testid="liquid-silk-backdrop"
          style={{
            background: activePalette.fallbackBackground,
          }}
          className={`${
            standalone
              ? 'absolute inset-0'
              : 'silk-root-backdrop fixed inset-0 min-h-[100lvh]'
          } pointer-events-none select-none ${layerZClass} overflow-hidden transition-[background] duration-500`}
        >
          {/* Real-time 100% procedural GPU liquid silk wave shader */}
          <canvas
            ref={canvasRef}
            className={`absolute inset-0 w-full h-full block transition-opacity duration-300 ${
              isWebGLReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </div>

        {/* Fundido suave solo en navegador (oculto en PWA standalone) alineado al viewport visible de Safari iOS */}
        {!standalone && !isPwaStandalone && (
          <>
            <div
              aria-hidden="true"
              data-testid="liquid-silk-edge-fade-top"
              style={edgeFadeStyle}
              className={`silk-browser-edge-fade-top fixed inset-x-0 top-0 h-12 pointer-events-none select-none ${layerZClass} transition-[background] duration-500`}
            />
            <div
              aria-hidden="true"
              data-testid="liquid-silk-edge-fade-bottom"
              style={edgeFadeStyle}
              className={`silk-browser-edge-fade-bottom fixed inset-x-0 bottom-0 h-12 pointer-events-none select-none ${layerZClass} transition-[background] duration-500`}
            />
          </>
        )}
      </>
    )
  }
)

/**
 * Single persistent root-level host mounted once in `App.tsx`.
 * Keeps the WebGL silk context and wave phase continuously alive from Login -> Burst -> Onboarding,
 * releasing GPU resources automatically once the user enters the paired Dashboard.
 */
export const LiquidSilkBackdropHost: React.FC<LiquidSilkBackdropHostProps> = memo(
  function LiquidSilkBackdropHost({ children }) {
    const { isMounted, pulseActive, elevated } = useSyncExternalStore(
      liquidSilkBackdropStore.subscribe,
      liquidSilkBackdropStore.getSnapshot,
      () => SERVER_SNAPSHOT
    )

    return (
      <LiquidSilkHostContext.Provider value={true}>
        {isMounted && <LiquidSilkCanvasLayer pulseActive={pulseActive} elevated={elevated} />}
        {children}
      </LiquidSilkHostContext.Provider>
    )
  }
)

/**
 * Shared full-saturation WebGL liquid silk wave background for Auth and Post-Auth Onboarding
 * surfaces. When mounted inside `<LiquidSilkBackdropHost>`, delegates rendering to the single
 * persistent root WebGL canvas so route transitions have zero wave jumps or flashes.
 */
export const LiquidSilkBackground: React.FC<LiquidSilkBackgroundProps> = memo(
  function LiquidSilkBackground({ pulseActive = false, standalone = false, elevated = false }) {
    const hasRootHost = useContext(LiquidSilkHostContext)

    useEffect(() => {
      if (!hasRootHost || standalone) return
      return liquidSilkBackdropStore.acquire(pulseActive, elevated)
    }, [hasRootHost, pulseActive, standalone, elevated])

    if (hasRootHost && !standalone) {
      return null
    }

    return <LiquidSilkCanvasLayer pulseActive={pulseActive} standalone={standalone} />
  }
)
