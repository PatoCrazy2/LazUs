import React, { memo, useEffect, useRef, useState } from 'react'
import authLiquidBgDesktop from '../../assets/auth-liquid-bg-desktop.webp'
import authLiquidBgMobile from '../../assets/auth-liquid-bg.webp'

export interface LiquidSilkBackgroundProps {
  pulseActive?: boolean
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
  uniform float u_time;
  uniform vec2 u_resolution;
  uniform vec2 u_imgSize;
  uniform float u_intensity;

  varying vec2 v_uv;

  void main() {
    // Compute object-fit: cover UVs so the texture never stretches on mobile or desktop
    float screenAspect = u_resolution.x / max(u_resolution.y, 1.0);
    float imgAspect = u_imgSize.x / max(u_imgSize.y, 1.0);

    vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
    if (screenAspect > imgAspect) {
      float scale = imgAspect / screenAspect;
      uv.y = (uv.y - 0.5) * scale + 0.5;
    } else {
      float scale = screenAspect / imgAspect;
      uv.x = (uv.x - 0.5) * scale + 0.5;
    }

    // Slight overscan (1.10x) so wave displacement never hits texture borders
    uv = (uv - 0.5) / 1.10 + 0.5;

    float t = u_time;

    // Slow, viscous, wide-wave liquid glass flow (serene silk folds, not choppy water)
    float w1 = sin(uv.y * 2.6 + t * 0.34 + cos(uv.x * 2.1 - t * 0.22));
    float w2 = cos(uv.x * 2.3 - t * 0.28 + sin(uv.y * 2.4 + t * 0.20));
    float w3 = sin((uv.x * 0.7 + uv.y * 0.9) * 3.1 - t * 0.40);

    vec2 ripple = vec2(
      w1 * 0.018 + w3 * 0.008,
      w2 * 0.018 - w3 * 0.007
    ) * u_intensity;

    vec2 warpedUv = clamp(uv + ripple, 0.002, 0.998);
    vec4 color = texture2D(u_texture, warpedUv);

    // Soft crystalline specular sheen gliding slowly along the wide liquid-glass crests
    float crest = (w1 * 0.45 + w2 * 0.35 + w3 * 0.20) * 0.5 + 0.5;
    float sheen = smoothstep(0.68, 1.0, crest) * 0.06 * u_intensity;
    color.rgb = min(color.rgb + vec3(sheen), vec3(1.0));

    gl_FragColor = vec4(color.rgb, 1.0);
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

function getOrientationAsset(): string {
  if (typeof window === 'undefined') return authLiquidBgMobile
  return window.innerWidth > window.innerHeight ? authLiquidBgDesktop : authLiquidBgMobile
}

/**
 * Shared full-saturation WebGL liquid silk wave background for Auth and Post-Auth Onboarding
 * surfaces. Automatically selects portrait (mobile) or landscape (desktop) textures, pauses
 * when backgrounded, and releases GPU resources immediately upon unmount.
 */
export const LiquidSilkBackground: React.FC<LiquidSilkBackgroundProps> = memo(
  function LiquidSilkBackground({ pulseActive = false }) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const [isWebGLReady, setIsWebGLReady] = useState(false)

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
      if (!program) return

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

      // Full-screen quad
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
      const uImgSize = gl.getUniformLocation(program, 'u_imgSize')
      const uIntensity = gl.getUniformLocation(program, 'u_intensity')

      const texture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

      let rafId = 0
      let isDisposed = false
      let isPaused = document.hidden
      let hasStartedLoop = false
      let currentSrc = ''
      let startTime = performance.now()

      const resize = () => {
        if (!canvas || isDisposed) return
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
        const elapsed = (now - startTime) * 0.001
        gl.uniform1f(uTime, elapsed)
        gl.uniform1f(uIntensity, pulseActive ? 1.25 : 1.0)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        rafId = window.requestAnimationFrame(renderFrame)
      }

      const loadTextureForCurrentOrientation = () => {
        const targetSrc = getOrientationAsset()
        if (targetSrc === currentSrc) return
        currentSrc = targetSrc

        const image = new Image()
        image.decoding = 'async'
        image.onload = () => {
          if (isDisposed || currentSrc !== targetSrc) return
          const imgWidth = image.naturalWidth || 941
          const imgHeight = image.naturalHeight || 1672
          gl.bindTexture(gl.TEXTURE_2D, texture)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
          gl.uniform2f(uImgSize, imgWidth, imgHeight)
          resize()

          if (!hasStartedLoop) {
            hasStartedLoop = true
            setIsWebGLReady(true)
            if (!isPaused) {
              rafId = window.requestAnimationFrame(renderFrame)
            }
          }
        }
        image.src = targetSrc
      }

      const handleResize = () => {
        resize()
        loadTextureForCurrentOrientation()
      }

      const handleVisibilityChange = () => {
        isPaused = document.hidden
        if (!isPaused && !isDisposed && hasStartedLoop) {
          startTime = performance.now()
          rafId = window.requestAnimationFrame(renderFrame)
        } else if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
      }

      loadTextureForCurrentOrientation()

      window.addEventListener('resize', handleResize, { passive: true })
      document.addEventListener('visibilitychange', handleVisibilityChange)

      return () => {
        isDisposed = true
        if (rafId) window.cancelAnimationFrame(rafId)
        window.removeEventListener('resize', handleResize)
        document.removeEventListener('visibilitychange', handleVisibilityChange)
        gl.deleteTexture(texture)
        gl.deleteBuffer(positionBuffer)
        gl.deleteProgram(program)
        gl.deleteShader(vertexShader)
        gl.deleteShader(fragmentShader)
      }
    }, [pulseActive])

    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none select-none z-0 overflow-hidden bg-[#FF9ED2]"
      >
        {/* Instant frame-0 & reduced-motion responsive fallback */}
        <picture>
          <source media="(orientation: landscape)" srcSet={authLiquidBgDesktop} />
          <img
            src={authLiquidBgMobile}
            alt=""
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        </picture>

        {/* Real-time GPU liquid silk wave shader */}
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 w-full h-full block transition-opacity duration-500 ${
            isWebGLReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
    )
  }
)
