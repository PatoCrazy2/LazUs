import React, {
  createContext,
  memo,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  liquidSilkBackdropStore,
  SILK_EPOCH_MS,
  type LiquidSilkBackdropSnapshot,
} from '../../lib/liquidSilkBackdropStore'
import { LIQUID_SILK_AMBIENT_GLSL } from '../../lib/liquidSilkShader'
import {
  createMutableSilkColors,
  silkThemeStore,
  stepSilkColors,
} from '../../lib/silkThemeStore'

export interface LiquidSilkBackgroundProps {
  pulseActive?: boolean
  /** Renders its own WebGL silk layer inside the current stacking context (e.g. z-50 fullscreen overlay over opaque pages). */
  standalone?: boolean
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

  varying vec2 v_uv;

  ${LIQUID_SILK_AMBIENT_GLSL}

  void main() {
    // Top-down screen UV matching CSS & LiquidCrystalCard coordinate space
    vec2 screenUv = vec2(v_uv.x, 1.0 - v_uv.y);
    vec3 color = sampleAmbientLiquidSilk(screenUv, u_resolution, u_time, u_intensity);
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
}

/**
 * Internal 100% procedural WebGL canvas renderer for the pearl-pink liquid satin backdrop.
 * Zero raster textures — boots on frame 0 synchronized with `SILK_EPOCH_MS`, and uses a ref
 * for `pulseActive` so toggling pulse intensity never tears down the WebGL context.
 */
const LiquidSilkCanvasLayer: React.FC<LiquidSilkBackgroundProps> = memo(
  function LiquidSilkCanvasLayer({ pulseActive = false }) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const pulseRef = useRef(pulseActive)
    const [isWebGLReady, setIsWebGLReady] = useState(false)
    const themeId = useSyncExternalStore(
      silkThemeStore.subscribe,
      silkThemeStore.getThemeId,
      () => 'rose' as const
    )
    const activePalette = silkThemeStore.getPalette()
    void themeId

    useEffect(() => {
      pulseRef.current = pulseActive
    }, [pulseActive])

    useEffect(() => {
      const canvas = canvasRef.current
      if (!canvas || typeof window === 'undefined') return

      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

      if (prefersReducedMotion) return

      const gl = canvas.getContext('webgl', {
        alpha: false,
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

      const uTime = gl.getUniformLocation(program, 'u_time')
      const uResolution = gl.getUniformLocation(program, 'u_resolution')
      const uIntensity = gl.getUniformLocation(program, 'u_intensity')
      const uSilkC0 = gl.getUniformLocation(program, 'u_silk_c0')
      const uSilkC1 = gl.getUniformLocation(program, 'u_silk_c1')
      const uSilkC2 = gl.getUniformLocation(program, 'u_silk_c2')
      const uSilkC3 = gl.getUniformLocation(program, 'u_silk_c3')

      const silkColors = createMutableSilkColors(silkThemeStore.getPalette())

      let rafId = 0
      let isDisposed = false
      let isPaused = document.hidden

      const resize = () => {
        if (!canvas || isDisposed) return
        // Match NFC visor 2.0x Retina DPR so fine specular silk ribbons stay razor-sharp
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const width = Math.max(1, Math.floor(window.innerWidth * dpr))
        const height = Math.max(1, Math.floor(window.innerHeight * dpr))
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width
          canvas.height = height
        }
        gl.viewport(0, 0, width, height)
        gl.uniform2f(uResolution, width, height)
      }

      const renderFrame = (now: number) => {
        if (isDisposed || isPaused) return
        const elapsed = (now - SILK_EPOCH_MS) * 0.001
        stepSilkColors(silkColors, silkThemeStore.getPalette(), 0.1)
        gl.uniform1f(uTime, elapsed)
        gl.uniform1f(uIntensity, pulseRef.current ? 1.2 : 1.0)
        gl.uniform3f(uSilkC0, silkColors[0], silkColors[1], silkColors[2])
        gl.uniform3f(uSilkC1, silkColors[3], silkColors[4], silkColors[5])
        gl.uniform3f(uSilkC2, silkColors[6], silkColors[7], silkColors[8])
        gl.uniform3f(uSilkC3, silkColors[9], silkColors[10], silkColors[11])
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        rafId = window.requestAnimationFrame(renderFrame)
      }

      resize()
      setIsWebGLReady(true)
      if (!isPaused) {
        rafId = window.requestAnimationFrame(renderFrame)
      }

      const handleVisibilityChange = () => {
        isPaused = document.hidden
        if (!isPaused && !isDisposed) {
          rafId = window.requestAnimationFrame(renderFrame)
        } else if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
      }

      window.addEventListener('resize', resize, { passive: true })
      document.addEventListener('visibilitychange', handleVisibilityChange)

      return () => {
        isDisposed = true
        if (rafId) window.cancelAnimationFrame(rafId)
        window.removeEventListener('resize', resize)
        document.removeEventListener('visibilitychange', handleVisibilityChange)
        gl.deleteBuffer(positionBuffer)
        gl.deleteProgram(program)
        gl.deleteShader(vertexShader)
        gl.deleteShader(fragmentShader)
      }
    }, [])

    return (
      <div
        aria-hidden="true"
        data-testid="liquid-silk-backdrop"
        style={{
          background: activePalette.fallbackBackground,
        }}
        className="fixed inset-0 pointer-events-none select-none z-0 overflow-hidden transition-[background] duration-500"
      >
        {/* Real-time 100% procedural GPU liquid silk wave shader */}
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 w-full h-full block transition-opacity duration-300 ${
            isWebGLReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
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
    const { isMounted, pulseActive } = useSyncExternalStore(
      liquidSilkBackdropStore.subscribe,
      liquidSilkBackdropStore.getSnapshot,
      () => SERVER_SNAPSHOT
    )

    return (
      <LiquidSilkHostContext.Provider value={true}>
        {isMounted && <LiquidSilkCanvasLayer pulseActive={pulseActive} />}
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
  function LiquidSilkBackground({ pulseActive = false, standalone = false }) {
    const hasRootHost = useContext(LiquidSilkHostContext)

    useEffect(() => {
      if (!hasRootHost || standalone) return
      return liquidSilkBackdropStore.acquire(pulseActive)
    }, [hasRootHost, pulseActive, standalone])

    if (hasRootHost && !standalone) {
      return null
    }

    return <LiquidSilkCanvasLayer pulseActive={pulseActive} />
  }
)
