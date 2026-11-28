import { useReducedMotion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import lazusChromeMatcapSrc from '../../assets/lazus-chrome-matcap.png'

export interface LiquidChromeTextProps {
  text: string
  className?: string
}

const TEX_W = 512
const TEX_H = 168

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  varying vec2 v_uv;
  void main() {
    v_uv = a_position * 0.5 + 0.5;
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`

const FRAGMENT_SHADER_SOURCE = `
  precision highp float;

  uniform sampler2D u_glyphTex;
  uniform sampler2D u_matcapTex;
  uniform vec2 u_texelSize;
  uniform float u_time;

  varying vec2 v_uv;

  void main() {
    vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
    vec4 g = texture2D(u_glyphTex, uv);
    float alpha = g.g;

    // Soft ambient contact shadow shifted slightly downward
    vec2 shUv = clamp(uv - vec2(0.0, 0.038), 0.0, 1.0);
    float shadowMask = texture2D(u_glyphTex, shUv).b;
    float shadowAlpha = shadowMask * 0.24;
    vec4 outColor = vec4(vec3(0.07, 0.02, 0.09) * shadowAlpha, shadowAlpha);

    if (alpha > 0.008) {
      // Smooth central-difference 3D normal from the inflated balloon heightfield (r channel)
      vec2 dx = vec2(u_texelSize.x * 1.6, 0.0);
      vec2 dy = vec2(0.0, u_texelSize.y * 1.6);

      float hL = texture2D(u_glyphTex, clamp(uv - dx, 0.0, 1.0)).r;
      float hR = texture2D(u_glyphTex, clamp(uv + dx, 0.0, 1.0)).r;
      float hU = texture2D(u_glyphTex, clamp(uv - dy, 0.0, 1.0)).r;
      float hD = texture2D(u_glyphTex, clamp(uv + dy, 0.0, 1.0)).r;

      float bump = 3.25;
      float gx = (hR - hL) * bump;
      float gy = (hD - hU) * bump;

      vec3 N = normalize(vec3(-gx, -gy, 1.0));

      // Gentle living shimmer of the studio chrome reflections
      float envRot = sin(u_time * 0.85) * 0.09;
      float cr = cos(envRot);
      float sr = sin(envRot);
      vec2 rotN = vec2(N.x * cr - N.y * sr, N.x * sr + N.y * cr);

      vec2 mUv = clamp(rotN * 0.488 + 0.5, 0.005, 0.995);
      vec3 chrome = texture2D(u_matcapTex, mUv).rgb;

      // Subtle warm LazUs pink bounce along the extreme bottom grazing rim
      float fresnel = pow(1.0 - clamp(N.z, 0.0, 1.0), 3.4);
      float pinkBounce = smoothstep(0.32, 0.96, N.y) * fresnel * 0.16;
      chrome = mix(chrome, vec3(1.0, 0.68, 0.86), pinkBounce);

      vec3 premul = chrome * alpha;
      outColor.rgb = premul + outColor.rgb * (1.0 - alpha);
      outColor.a = alpha + outColor.a * (1.0 - alpha);
    }

    gl_FragColor = outColor;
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

/**
 * 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher, O(n)).
 */
function edt1d(
  f: Float32Array,
  d: Float32Array,
  v: Int32Array,
  z: Float32Array,
  n: number
): void {
  let k = 0
  v[0] = 0
  z[0] = -1e20
  z[1] = 1e20

  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    while (s <= z[k]) {
      k--
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = 1e20
  }

  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++
    const diff = q - v[k]
    d[q] = diff * diff + f[v[k]]
  }
}

/**
 * Fast separable box blur (radius r) on a Float32Array field.
 */
function boxBlur(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const tmp = new Float32Array(w * h)
  const inv = 1 / (2 * r + 1)

  for (let y = 0; y < h; y++) {
    const row = y * w
    let acc = 0
    for (let x = -r; x <= r; x++) {
      acc += src[row + Math.max(0, Math.min(w - 1, x))]
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * inv
      const addIdx = Math.min(w - 1, x + r + 1)
      const subIdx = Math.max(0, x - r)
      acc += src[row + addIdx] - src[row + subIdx]
    }
  }

  for (let x = 0; x < w; x++) {
    let acc = 0
    for (let y = -r; y <= r; y++) {
      acc += tmp[Math.max(0, Math.min(h - 1, y)) * w + x]
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc * inv
      const addIdx = Math.min(h - 1, y + r + 1)
      const subIdx = Math.max(0, y - r)
      acc += tmp[addIdx * w + x] - tmp[subIdx * w + x]
    }
  }
}

/**
 * Renders any text (including accents & ñ) into a packed RGBA texture:
 * R = smooth 3D balloon-chrome heightfield (EDT + hemispherical profile + blur)
 * G = crisp anti-aliased glyph alpha mask
 * B = soft blurred contact shadow mask
 */
function buildGlyphHeightTexture(text: string): Uint8Array | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = TEX_W
  canvas.height = TEX_H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  const cleanText = text.trim() || 'Amor'
  const maxTextWidth = TEX_W * 0.84
  let fontSize = 104

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  while (fontSize > 48) {
    ctx.font = `800 ${fontSize}px "Outfit", "DM Sans", system-ui, sans-serif`
    if (ctx.measureText(cleanText).width <= maxTextWidth) break
    fontSize -= 4
  }

  ctx.clearRect(0, 0, TEX_W, TEX_H)
  ctx.fillStyle = '#FFFFFF'
  // Slightly plump stroke gives letters the lush balloon-chrome silhouette of lazus-wordmark.webp
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(2.5, fontSize * 0.042)
  ctx.strokeStyle = '#FFFFFF'
  ctx.strokeText(cleanText, TEX_W / 2, TEX_H / 2 + 2)
  ctx.fillText(cleanText, TEX_W / 2, TEX_H / 2 + 2)

  const imgData = ctx.getImageData(0, 0, TEX_W, TEX_H).data
  const count = TEX_W * TEX_H
  const alphaMask = new Float32Array(count)
  const grid = new Float32Array(count)
  const INF = 1e12

  for (let i = 0; i < count; i++) {
    const a = imgData[i * 4 + 3] / 255
    alphaMask[i] = a
    // Distance from exterior pixels (a < 0.45) inward
    grid[i] = a >= 0.45 ? INF : 0
  }

  const maxDim = Math.max(TEX_W, TEX_H)
  const f = new Float32Array(maxDim)
  const d = new Float32Array(maxDim)
  const v = new Int32Array(maxDim)
  const z = new Float32Array(maxDim + 1)

  // Column pass
  for (let x = 0; x < TEX_W; x++) {
    for (let y = 0; y < TEX_H; y++) f[y] = grid[y * TEX_W + x]
    edt1d(f, d, v, z, TEX_H)
    for (let y = 0; y < TEX_H; y++) grid[y * TEX_W + x] = d[y]
  }
  // Row pass
  for (let y = 0; y < TEX_H; y++) {
    const row = y * TEX_W
    for (let x = 0; x < TEX_W; x++) f[x] = grid[row + x]
    edt1d(f, d, v, z, TEX_W)
    for (let x = 0; x < TEX_W; x++) grid[row + x] = d[x]
  }

  // Convert squared interior distance into a plump hemispherical balloon heightfield
  const maxStrokeR = Math.max(8, fontSize * 0.145)
  const rawHeight = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const dist = Math.sqrt(grid[i])
    const s = Math.max(0, Math.min(1, 1 - dist / maxStrokeR))
    rawHeight[i] = Math.pow(Math.max(1 - s * s, 0), 0.56)
  }

  // 2-pass blur removes any medial-axis crease inside letter joints
  const smoothHeight = new Float32Array(count)
  const tempHeight = new Float32Array(count)
  boxBlur(rawHeight, tempHeight, TEX_W, TEX_H, 2)
  boxBlur(tempHeight, smoothHeight, TEX_W, TEX_H, 2)

  // Soft shadow mask
  const shadow = new Float32Array(count)
  boxBlur(alphaMask, shadow, TEX_W, TEX_H, 6)

  const rgba = new Uint8Array(count * 4)
  for (let i = 0; i < count; i++) {
    rgba[i * 4] = Math.round(Math.max(0, Math.min(1, smoothHeight[i])) * 255)
    rgba[i * 4 + 1] = Math.round(Math.max(0, Math.min(1, alphaMask[i])) * 255)
    rgba[i * 4 + 2] = Math.round(Math.max(0, Math.min(1, shadow[i])) * 255)
    rgba[i * 4 + 3] = 255
  }
  return rgba
}

/**
 * Real-time WebGL 3D Liquid-Chrome Typography using the project's calibrated
 * studio MatCap (`lazus-chrome-matcap.png`). Supports any name, accents, and `ñ`
 * with 0 KB of extra glyph assets and an accessible reduced-motion/no-WebGL fallback.
 */
export function LiquidChromeText({ text, className = '' }: LiquidChromeTextProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isWebGLReady, setIsWebGLReady] = useState(false)
  const safeText = text.trim() || 'Amor'

  const fallbackSizeClass =
    safeText.length >= 10 ? 'text-[38px]' : safeText.length <= 7 ? 'text-[56px]' : 'text-[46px]'

  useEffect(() => {
    if (shouldReduceMotion) return
    const canvas = canvasRef.current
    if (!canvas || typeof window === 'undefined') return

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

    if (!gl) return

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE)
    if (!vs || !fs) return

    const program = gl.createProgram()
    if (!program) return

    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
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

    const glyphTex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, glyphTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

    const matcapTex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, matcapTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([8, 16, 36, 255])
    )

    const locGlyph = gl.getUniformLocation(program, 'u_glyphTex')
    const locMatcap = gl.getUniformLocation(program, 'u_matcapTex')
    const locTexel = gl.getUniformLocation(program, 'u_texelSize')
    const locTime = gl.getUniformLocation(program, 'u_time')

    gl.uniform1i(locGlyph, 0)
    gl.uniform1i(locMatcap, 1)
    gl.uniform2f(locTexel, 1 / TEX_W, 1 / TEX_H)

    canvas.width = TEX_W * 2
    canvas.height = TEX_H * 2
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 0)

    let isDisposed = false
    let rafId = 0
    let matcapReady = false
    let glyphReady = false
    const startTime = performance.now()

    const uploadGlyph = () => {
      if (isDisposed) return
      const rgba = buildGlyphHeightTexture(safeText)
      if (!rgba) return
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, glyphTex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, TEX_W, TEX_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
      glyphReady = true
    }

    let announcedReady = false
    const render = (now: number) => {
      if (isDisposed) return
      if (matcapReady && glyphReady) {
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.uniform1f(locTime, (now - startTime) * 0.001)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        if (!announcedReady) {
          announcedReady = true
          setIsWebGLReady(true)
        }
      }
      rafId = requestAnimationFrame(render)
    }

    // Upload immediately and refresh once webfont Outfit finishes loading
    uploadGlyph()
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        uploadGlyph()
      })
    }

    const matImg = new Image()
    matImg.decoding = 'async'
    matImg.onload = () => {
      if (isDisposed) return
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, matcapTex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, matImg)
      matcapReady = true
    }
    matImg.src = lazusChromeMatcapSrc

    rafId = requestAnimationFrame(render)

    return () => {
      isDisposed = true
      cancelAnimationFrame(rafId)
      gl.deleteTexture(glyphTex)
      gl.deleteTexture(matcapTex)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    }
  }, [safeText, shouldReduceMotion])

  const showFallback = shouldReduceMotion || !isWebGLReady

  return (
    <div
      aria-label={safeText}
      className={`relative w-full max-w-[360px] mx-auto select-none flex items-center justify-center min-h-[84px] ${className}`}
    >
      <span className="sr-only">{safeText}</span>

      {showFallback && (
        <span
          data-testid="liquid-chrome-fallback"
          aria-hidden="true"
          className={`font-brand-tagline block text-center ${fallbackSizeClass} font-extrabold tracking-tight leading-none bg-gradient-to-b from-[#DCEBFF] via-[#1C3359] to-[#050A14] bg-clip-text text-transparent drop-shadow-[0_8px_16px_rgba(24,24,27,0.22)]`}
        >
          {safeText}
        </span>
      )}

      {!shouldReduceMotion && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={`w-full aspect-[512/168] block pointer-events-none transition-opacity duration-300 ${
            isWebGLReady ? 'opacity-100' : 'opacity-0 absolute inset-0'
          }`}
        />
      )}
    </div>
  )
}
