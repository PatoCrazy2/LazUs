/**
 * LazUs 3D Liquid Chrome Alphabet Extractor & WebP Atlas Packer
 *
 * Extracts 79 studio-grade liquid chrome glyphs from `desing-refs/chrome-alphabet/`:
 *   - mayusculas2.png (A-F, H-Z, Ñ — wide spaced 3-row studio sheet)
 *   - mayusculas.png  (G — clean fallback for the skipped G in sheet 2)
 *   - minisculas2.png (a-z, ñ, native á é í ó ú ü, standalone diagonal acute ´ & diaeresis ¨)
 *   - numeros.png     (0-9)
 *   - simbolos.png    (., -, ’, !, ¡, ?, ¿, &)
 *
 * Uses sealed Euler-topology-guided alpha matting (preserving 100% of dark obsidian metal
 * interiors while making exterior & exact counter holes cleanly transparent), per-row x-height
 * normalization, anti-aliased edge defringing (zero black halo on pink silk), and packs a single
 * optimized RGBA WebP atlas (`src/assets/lazus-chrome-atlas.webp`) + metrics JSON
 * (`src/lib/chromeAtlasMetrics.json`).
 *
 * Usage:
 *   node scripts/build-chrome-atlas.mjs
 *   node scripts/build-chrome-atlas.mjs --qa <output-qa-png-path>
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const ROOT = process.cwd()
const REF_DIR = path.join(ROOT, 'desing-refs', 'chrome-alphabet')
const OUT_WEBP = path.join(ROOT, 'src', 'assets', 'lazus-chrome-atlas.webp')
const OUT_METRICS = path.join(ROOT, 'src', 'lib', 'chromeAtlasMetrics.json')

const qaFlagIdx = process.argv.indexOf('--qa')
const QA_OUT_PATH = qaFlagIdx >= 0 ? process.argv[qaFlagIdx + 1] : null

// ---------------------------------------------------------------------------
// Minimal Zero-Dependency PNG Decoder & Encoder (RGB & RGBA)
// ---------------------------------------------------------------------------

function readPng(filePath) {
  const buf = fs.readFileSync(filePath)
  let offset = 8
  let width = 0
  let height = 0
  let colorType = 0
  const idat = []

  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset)
    const type = buf.toString('ascii', offset + 4, offset + 8)
    const data = buf.subarray(offset + 8, offset + 8 + len)
    offset += 12 + len
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      colorType = data[9]
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') {
      break
    }
  }

  const bpp = colorType === 6 ? 4 : 3
  const stride = width * bpp
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const pixels = new Uint8Array(width * height * bpp)

  const paeth = (a, b, c) => {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
  }

  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const ri = y * (stride + 1) + 1
    const ro = y * stride
    for (let x = 0; x < stride; x++) {
      const v = raw[ri + x]
      const a = x >= bpp ? pixels[ro + x - bpp] : 0
      const b = y > 0 ? pixels[ro - stride + x] : 0
      const c = x >= bpp && y > 0 ? pixels[ro - stride + x - bpp] : 0
      if (f === 1) pixels[ro + x] = (v + a) & 255
      else if (f === 2) pixels[ro + x] = (v + b) & 255
      else if (f === 3) pixels[ro + x] = (v + ((a + b) >> 1)) & 255
      else if (f === 4) pixels[ro + x] = (v + paeth(a, b, c)) & 255
      else pixels[ro + x] = v
    }
  }

  return { width, height, bpp, pixels }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function writePngRgba(filePath, width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    const ro = y * (stride + 1)
    raw[ro] = 0
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), ro + 1)
  }

  const compressed = zlib.deflateSync(raw, { level: 9 })
  const png = Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ])
  fs.writeFileSync(filePath, png)
}

// ---------------------------------------------------------------------------
// Curved DP Minimum-Energy Seam Carving (used for tightly spaced pairs)
// ---------------------------------------------------------------------------

function findBestSeam(img, y0, y1, xMin, xMax) {
  const { width, bpp, pixels } = img
  const H = y1 - y0 + 1
  const clampedMin = Math.max(0, xMin)
  const clampedMax = Math.min(width - 1, xMax)
  const W = clampedMax - clampedMin + 1
  const cost = new Float32Array(H * W)
  const prev = new Int16Array(H * W)

  const pxEnergy = (x, y) => {
    const p = (y * width + x) * bpp
    const m = Math.max(pixels[p], pixels[p + 1], pixels[p + 2])
    return m <= 9 ? 0 : m * m
  }

  for (let i = 0; i < W; i++) {
    cost[i] = pxEnergy(clampedMin + i, y0)
  }

  for (let row = 1; row < H; row++) {
    const y = y0 + row
    for (let i = 0; i < W; i++) {
      let bestC = 1e18
      let bestK = i
      const k0 = Math.max(0, i - 2)
      const k1 = Math.min(W - 1, i + 2)
      for (let k = k0; k <= k1; k++) {
        const movePen = Math.abs(k - i) * 5
        const c = cost[(row - 1) * W + k] + movePen
        if (c < bestC) {
          bestC = c
          bestK = k
        }
      }
      cost[row * W + i] = bestC + pxEnergy(clampedMin + i, y)
      prev[row * W + i] = bestK
    }
  }

  let bestEnd = 0
  let bestVal = 1e18
  for (let i = 0; i < W; i++) {
    const v = cost[(H - 1) * W + i]
    if (v < bestVal) {
      bestVal = v
      bestEnd = i
    }
  }

  const seam = new Int32Array(H)
  let cur = bestEnd
  for (let row = H - 1; row >= 0; row--) {
    seam[row] = clampedMin + cur
    cur = prev[row * W + cur]
  }
  return { seam, totalCost: bestVal }
}

// ---------------------------------------------------------------------------
// Euler-Topology-Guided Alpha Matting & Edge Defringing (Zero Black Halo)
// ---------------------------------------------------------------------------

// Exact closed interior counter hole count per glyph (prevents punching obsidian metal!)
const COUNTER_COUNT = {
  A: 1,
  B: 2,
  D: 1,
  O: 1,
  P: 1,
  Q: 1,
  R: 1,
  a: 1,
  á: 1,
  b: 1,
  d: 1,
  e: 1,
  é: 1,
  g: 1,
  o: 1,
  ó: 1,
  p: 1,
  q: 1,
  0: 1,
  4: 1,
  6: 1,
  8: 2,
  9: 1,
  '&': 2,
}

// Expected disconnected component count per glyph
const PART_COUNT = {
  i: 2,
  j: 2,
  Ñ: 2,
  ñ: 2,
  á: 2,
  é: 2,
  í: 2,
  ó: 2,
  ú: 2,
  ü: 3,
  '¨': 2,
  '!': 2,
  '¡': 2,
  '?': 2,
  '¿': 2,
}

function extractMattedGlyph(img, char, opts) {
  const { y0, y1, leftSeam, rightSeam, x0, x1 } = opts
  const { width, bpp, pixels } = img
  const H = y1 - y0 + 1

  let minX = width
  let maxX = 0
  if (leftSeam && rightSeam) {
    for (let r = 0; r < H; r++) {
      if (leftSeam[r] < minX) minX = leftSeam[r]
      if (rightSeam[r] > maxX) maxX = rightSeam[r]
    }
  } else {
    minX = x0
    maxX = x1
  }

  const pad = 3
  const cellW = maxX - minX + 1 + pad * 2
  const cellH = H + pad * 2
  const rgb = new Uint8Array(cellW * cellH * 3)
  const inSlice = new Uint8Array(cellW * cellH)

  for (let r = 0; r < H; r++) {
    const sy = y0 + r
    const lx = leftSeam ? leftSeam[r] : x0
    const rx = rightSeam ? rightSeam[r] : x1
    for (let sx = lx; sx <= rx; sx++) {
      if (sx < 0 || sx >= width || sy < 0 || sy >= img.height) continue
      const dx = sx - minX + pad
      const dy = r + pad
      const di = dy * cellW + dx
      const sp = (sy * width + sx) * bpp
      rgb[di * 3] = pixels[sp]
      rgb[di * 3 + 1] = pixels[sp + 1]
      rgb[di * 3 + 2] = pixels[sp + 2]
      inSlice[di] = 1
    }
  }

  const total = cellW * cellH
  const isBg = new Uint8Array(total)
  const queue = new Int32Array(total)
  const BG_THRESH = 6

  // Sealed 1px foreground barrier prevents exterior flood-fill from ever leaking into obsidian cores
  const barrier = new Uint8Array(total)
  for (let i = 0; i < total; i++) {
    if (!inSlice[i]) continue
    const m = Math.max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2])
    if (m > BG_THRESH) barrier[i] = 1
  }
  const sealed = new Uint8Array(barrier)
  for (let y = 1; y < cellH - 1; y++) {
    const row = y * cellW
    for (let x = 1; x < cellW - 1; x++) {
      const i = row + x
      if (barrier[i] || !inSlice[i]) continue
      if (
        (barrier[i - 1] && barrier[i + 1]) ||
        (barrier[i - cellW] && barrier[i + cellW]) ||
        (barrier[i - cellW - 1] && barrier[i + cellW + 1]) ||
        (barrier[i - cellW + 1] && barrier[i + cellW - 1])
      ) {
        sealed[i] = 1
      }
    }
  }

  const isDarkBgPixel = (idx) => !sealed[idx]

  // 1. Exterior flood-fill from cell perimeter
  let head = 0
  let tail = 0
  for (let x = 0; x < cellW; x++) {
    const top = x
    const bot = (cellH - 1) * cellW + x
    if (!isBg[top] && isDarkBgPixel(top)) {
      isBg[top] = 1
      queue[tail++] = top
    }
    if (!isBg[bot] && isDarkBgPixel(bot)) {
      isBg[bot] = 1
      queue[tail++] = bot
    }
  }
  for (let y = 0; y < cellH; y++) {
    const left = y * cellW
    const right = y * cellW + (cellW - 1)
    if (!isBg[left] && isDarkBgPixel(left)) {
      isBg[left] = 1
      queue[tail++] = left
    }
    if (!isBg[right] && isDarkBgPixel(right)) {
      isBg[right] = 1
      queue[tail++] = right
    }
  }

  while (head < tail) {
    const cur = queue[head++]
    const cx = cur % cellW
    const cy = (cur - cx) / cellW
    if (cx > 0 && !isBg[cur - 1] && isDarkBgPixel(cur - 1)) {
      isBg[cur - 1] = 1
      queue[tail++] = cur - 1
    }
    if (cx + 1 < cellW && !isBg[cur + 1] && isDarkBgPixel(cur + 1)) {
      isBg[cur + 1] = 1
      queue[tail++] = cur + 1
    }
    if (cy > 0 && !isBg[cur - cellW] && isDarkBgPixel(cur - cellW)) {
      isBg[cur - cellW] = 1
      queue[tail++] = cur - cellW
    }
    if (cy + 1 < cellH && !isBg[cur + cellW] && isDarkBgPixel(cur + cellW)) {
      isBg[cur + cellW] = 1
      queue[tail++] = cur + cellW
    }
  }

  // 2. Keep strictly the expected number of real glyph components (discards any seam specks)
  const fgVisited = new Uint8Array(total)
  const fgComps = []
  for (let i = 0; i < total; i++) {
    if (isBg[i] || fgVisited[i]) continue
    let h = 0
    let t = 0
    queue[t++] = i
    fgVisited[i] = 1
    const indices = []
    while (h < t) {
      const cur = queue[h++]
      indices.push(cur)
      const cx = cur % cellW
      const cy = (cur - cx) / cellW
      if (cx > 0 && !isBg[cur - 1] && !fgVisited[cur - 1]) {
        fgVisited[cur - 1] = 1
        queue[t++] = cur - 1
      }
      if (cx + 1 < cellW && !isBg[cur + 1] && !fgVisited[cur + 1]) {
        fgVisited[cur + 1] = 1
        queue[t++] = cur + 1
      }
      if (cy > 0 && !isBg[cur - cellW] && !fgVisited[cur - cellW]) {
        fgVisited[cur - cellW] = 1
        queue[t++] = cur - cellW
      }
      if (cy + 1 < cellH && !isBg[cur + cellW] && !fgVisited[cur + cellW]) {
        fgVisited[cur + cellW] = 1
        queue[t++] = cur + cellW
      }
    }
    fgComps.push(indices)
  }

  fgComps.sort((a, b) => b.length - a.length)
  const maxParts = PART_COUNT[char] ?? 1
  for (let cIdx = maxParts; cIdx < fgComps.length; cIdx++) {
    for (const idx of fgComps[cIdx]) isBg[idx] = 1
  }
  for (let cIdx = 1; cIdx < Math.min(maxParts, fgComps.length); cIdx++) {
    if (fgComps[cIdx].length < 400) {
      for (const idx of fgComps[cIdx]) isBg[idx] = 1
    }
  }

  // 3. Topology-guided interior counter hole removal (exact N largest pure-black pockets)
  const expectedCounters = COUNTER_COUNT[char] ?? 0
  if (expectedCounters > 0) {
    const holeVisited = new Uint8Array(total)
    const holes = []
    const COUNTER_THRESH = 14

    const isCounterPixel = (idx) => {
      if (isBg[idx]) return false
      const r = rgb[idx * 3]
      const g = rgb[idx * 3 + 1]
      const b = rgb[idx * 3 + 2]
      return Math.max(r, g, b) <= COUNTER_THRESH && b - r <= 6
    }

    for (let i = 0; i < total; i++) {
      if (holeVisited[i] || !isCounterPixel(i)) continue
      let h = 0
      let t = 0
      queue[t++] = i
      holeVisited[i] = 1
      const indices = []
      let pureBlackCount = 0
      while (h < t) {
        const cur = queue[h++]
        indices.push(cur)
        const m = Math.max(rgb[cur * 3], rgb[cur * 3 + 1], rgb[cur * 3 + 2])
        if (m <= 3) pureBlackCount++
        const cx = cur % cellW
        const cy = (cur - cx) / cellW
        if (cx > 0 && !holeVisited[cur - 1] && isCounterPixel(cur - 1)) {
          holeVisited[cur - 1] = 1
          queue[t++] = cur - 1
        }
        if (cx + 1 < cellW && !holeVisited[cur + 1] && isCounterPixel(cur + 1)) {
          holeVisited[cur + 1] = 1
          queue[t++] = cur + 1
        }
        if (cy > 0 && !holeVisited[cur - cellW] && isCounterPixel(cur - cellW)) {
          holeVisited[cur - cellW] = 1
          queue[t++] = cur - cellW
        }
        if (cy + 1 < cellH && !holeVisited[cur + cellW] && isCounterPixel(cur + cellW)) {
          holeVisited[cur + cellW] = 1
          queue[t++] = cur + cellW
        }
      }
      if (indices.length >= 25 && pureBlackCount >= 10) {
        holes.push({ indices, score: pureBlackCount * 1.4 + indices.length })
      }
    }

    holes.sort((a, b) => b.score - a.score)
    for (let k = 0; k < Math.min(expectedCounters, holes.length); k++) {
      for (const idx of holes[k].indices) {
        isBg[idx] = 1
      }
    }
  }

  // 4. Anti-aliased edge defringing (zero dark halo over pink silk)
  const distToBg = new Uint8Array(total)
  distToBg.fill(255)
  for (let i = 0; i < total; i++) {
    if (isBg[i]) distToBg[i] = 0
  }
  for (let pass = 1; pass <= 2; pass++) {
    for (let y = 1; y < cellH - 1; y++) {
      const row = y * cellW
      for (let x = 1; x < cellW - 1; x++) {
        const i = row + x
        if (distToBg[i] !== 255) continue
        if (
          distToBg[i - 1] === pass - 1 ||
          distToBg[i + 1] === pass - 1 ||
          distToBg[i - cellW] === pass - 1 ||
          distToBg[i + cellW] === pass - 1
        ) {
          distToBg[i] = pass
        }
      }
    }
  }

  const rgba = new Uint8Array(total * 4)
  for (let y = 0; y < cellH; y++) {
    const row = y * cellW
    for (let x = 0; x < cellW; x++) {
      const i = row + x
      if (isBg[i]) continue

      let r = rgb[i * 3]
      let g = rgb[i * 3 + 1]
      let b = rgb[i * 3 + 2]
      let a = 255

      const d = distToBg[i]
      if (d === 1 || d === 2) {
        const maxC = Math.max(r, g, b)
        const cutoff = d === 1 ? 82 : 42
        if (maxC < cutoff) {
          const alphaNorm = Math.max(0, Math.min(1, (maxC - 8) / (cutoff - 8)))
          a = Math.round(alphaNorm * 255)
          if (a > 0 && alphaNorm < 0.98) {
            const inv = 1 / Math.max(alphaNorm, 0.32)
            r = Math.min(255, Math.round(r * inv))
            g = Math.min(255, Math.round(g * inv))
            b = Math.min(255, Math.round(b * inv))
          }
        }
      }

      if (a > 0) {
        rgba[i * 4] = r
        rgba[i * 4 + 1] = g
        rgba[i * 4 + 2] = b
        rgba[i * 4 + 3] = a
      }
    }
  }

  // 5. Tight-crop ink bounding box
  let cMinX = cellW
  let cMaxX = -1
  let cMinY = cellH
  let cMaxY = -1
  for (let y = 0; y < cellH; y++) {
    const row = y * cellW
    for (let x = 0; x < cellW; x++) {
      if (rgba[(row + x) * 4 + 3] > 12) {
        if (x < cMinX) cMinX = x
        if (x > cMaxX) cMaxX = x
        if (y < cMinY) cMinY = y
        if (y > cMaxY) cMaxY = y
      }
    }
  }

  if (cMaxX < cMinX || cMaxY < cMinY) {
    throw new Error(`Empty glyph extracted for "${char}"`)
  }

  const outW = cMaxX - cMinX + 1
  const outH = cMaxY - cMinY + 1
  const cropped = new Uint8Array(outW * outH * 4)
  for (let y = 0; y < outH; y++) {
    const srcOff = ((cMinY + y) * cellW + cMinX) * 4
    const dstOff = y * outW * 4
    cropped.set(rgba.subarray(srcOff, srcOff + outW * 4), dstOff)
  }

  return {
    char,
    width: outW,
    height: outH,
    rgba: cropped,
    sheetTopY: y0 + (cMinY - pad),
    sheetBottomY: y0 + (cMaxY - pad),
  }
}

function resizeRgba(srcRgba, srcW, srcH, dstW, dstH) {
  const dst = new Uint8Array(dstW * dstH * 4)
  const scaleX = srcW / dstW
  const scaleY = srcH / dstH

  for (let y = 0; y < dstH; y++) {
    const sy = (y + 0.5) * scaleY - 0.5
    const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)))
    const y1 = Math.max(0, Math.min(srcH - 1, y0 + 1))
    const fy = Math.max(0, Math.min(1, sy - y0))

    for (let x = 0; x < dstW; x++) {
      const sx = (x + 0.5) * scaleX - 0.5
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx)))
      const x1 = Math.max(0, Math.min(srcW - 1, x0 + 1))
      const fx = Math.max(0, Math.min(1, sx - x0))

      const i00 = (y0 * srcW + x0) * 4
      const i10 = (y0 * srcW + x1) * 4
      const i01 = (y1 * srcW + x0) * 4
      const i11 = (y1 * srcW + x1) * 4

      const w00 = (1 - fx) * (1 - fy)
      const w10 = fx * (1 - fy)
      const w01 = (1 - fx) * fy
      const w11 = fx * fy

      const a00 = srcRgba[i00 + 3] / 255
      const a10 = srcRgba[i10 + 3] / 255
      const a01 = srcRgba[i01 + 3] / 255
      const a11 = srcRgba[i11 + 3] / 255

      const outA = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11
      const di = (y * dstW + x) * 4
      if (outA > 1e-4) {
        const r =
          (srcRgba[i00] * a00 * w00 +
            srcRgba[i10] * a10 * w10 +
            srcRgba[i01] * a01 * w01 +
            srcRgba[i11] * a11 * w11) /
          outA
        const g =
          (srcRgba[i00 + 1] * a00 * w00 +
            srcRgba[i10 + 1] * a10 * w10 +
            srcRgba[i01 + 1] * a01 * w01 +
            srcRgba[i11 + 1] * a11 * w11) /
          outA
        const b =
          (srcRgba[i00 + 2] * a00 * w00 +
            srcRgba[i10 + 2] * a10 * w10 +
            srcRgba[i01 + 2] * a01 * w01 +
            srcRgba[i11 + 2] * a11 * w11) /
          outA
        dst[di] = Math.min(255, Math.round(r))
        dst[di + 1] = Math.min(255, Math.round(g))
        dst[di + 2] = Math.min(255, Math.round(b))
        dst[di + 3] = Math.min(255, Math.round(outA * 255))
      }
    }
  }
  return dst
}

function extractRowBySeamHints(img, chars, y0, y1, cutHints, startX = 16, endX = img.width - 12) {
  const H = y1 - y0 + 1
  const leftBorder = new Int32Array(H).fill(startX)
  const rightBorder = new Int32Array(H).fill(endX)

  const seams = [leftBorder]
  for (const hint of cutHints) {
    const windowRadius = typeof hint === 'number' ? 32 : hint.r
    const center = typeof hint === 'number' ? hint : hint.x
    const { seam } = findBestSeam(img, y0, y1, center - windowRadius, center + windowRadius)
    seams.push(seam)
  }
  seams.push(rightBorder)

  const results = []
  for (let i = 0; i < chars.length; i++) {
    results.push(
      extractMattedGlyph(img, chars[i], {
        y0,
        y1,
        leftSeam: seams[i],
        rightSeam: seams[i + 1],
      })
    )
  }
  return results
}

function extractBoxes(img, specs) {
  return specs.map((s) => extractMattedGlyph(img, s.char, s))
}

function main() {
  console.log('Loading LazUs 3D chrome v2 reference sheets...')
  const may2 = readPng(path.join(REF_DIR, 'mayusculas2.png'))
  const may1 = readPng(path.join(REF_DIR, 'mayusculas.png'))
  const min2 = readPng(path.join(REF_DIR, 'minisculas2.png'))
  const num = readPng(path.join(REF_DIR, 'numeros.png'))
  const sym = readPng(path.join(REF_DIR, 'simbolos.png'))

  // 1. Uppercase from mayusculas2.png (clean wide-spaced 3-row layout) + 'G' from mayusculas.png
  const upperR1 = extractBoxes(may2, [
    { char: 'A', x0: 150, x1: 372, y0: 14, y1: 230 },
    { char: 'B', x0: 408, x1: 590, y0: 14, y1: 230 },
    { char: 'C', x0: 608, x1: 788, y0: 14, y1: 230 },
    { char: 'D', x0: 818, x1: 998, y0: 14, y1: 230 },
    { char: 'E', x0: 1026, x1: 1202, y0: 14, y1: 230 },
    { char: 'F', x0: 1230, x1: 1396, y0: 14, y1: 230 },
    { char: 'H', x0: 1404, x1: 1618, y0: 14, y1: 230 },
    { char: 'I', x0: 1658, x1: 1780, y0: 10, y1: 232 },
    { char: 'J', x0: 1824, x1: 2010, y0: 14, y1: 232 },
  ])

  // Clean 'G' extracted from mayusculas.png Row 1 (between F and H)
  const gSeamL = findBestSeam(may1, 35, 356, 1120, 1175).seam
  const gSeamR = findBestSeam(may1, 35, 356, 1305, 1358).seam
  const glyphG = extractMattedGlyph(may1, 'G', {
    y0: 35,
    y1: 356,
    leftSeam: gSeamL,
    rightSeam: gSeamR,
  })

  const upperR2 = extractBoxes(may2, [
    { char: 'K', x0: 76, x1: 282, y0: 256, y1: 462 },
    { char: 'L', x0: 316, x1: 480, y0: 256, y1: 462 },
    { char: 'M', x0: 506, x1: 732, y0: 256, y1: 462 },
    { char: 'Ñ', x0: 756, x1: 942, y0: 236, y1: 462 },
    { char: 'N', x0: 970, x1: 1158, y0: 256, y1: 462 },
    { char: 'O', x0: 1168, x1: 1366, y0: 256, y1: 462 },
    { char: 'P', x0: 1384, x1: 1536, y0: 256, y1: 462 },
    { char: 'Q', x0: 1544, x1: 1740, y0: 256, y1: 464 },
    { char: 'R', x0: 1764, x1: 1928, y0: 256, y1: 462 },
    { char: 'S', x0: 1960, x1: 2116, y0: 256, y1: 462 },
  ])

  const upperR3 = extractBoxes(may2, [
    { char: 'T', x0: 220, x1: 428, y0: 478, y1: 696 },
    { char: 'U', x0: 466, x1: 668, y0: 478, y1: 696 },
    { char: 'V', x0: 712, x1: 912, y0: 478, y1: 696 },
    { char: 'W', x0: 932, x1: 1226, y0: 478, y1: 696 },
    { char: 'X', x0: 1266, x1: 1464, y0: 478, y1: 696 },
    { char: 'Y', x0: 1508, x1: 1706, y0: 478, y1: 696 },
    { char: 'Z', x0: 1744, x1: 1940, y0: 478, y1: 696 },
  ])

  // 2. Lowercase Row 1 from minisculas2.png: a b c d e f g h i j (zero overlap!)
  const lowerR1 = extractBoxes(min2, [
    { char: 'a', x0: 340, x1: 504, y0: 14, y1: 254 },
    { char: 'b', x0: 526, x1: 702, y0: 14, y1: 254 },
    { char: 'c', x0: 730, x1: 880, y0: 14, y1: 254 },
    { char: 'd', x0: 896, x1: 1074, y0: 14, y1: 254 },
    { char: 'e', x0: 1082, x1: 1226, y0: 14, y1: 254 },
    { char: 'f', x0: 1246, x1: 1396, y0: 14, y1: 254 },
    { char: 'g', x0: 1397, x1: 1556, y0: 14, y1: 254 },
    { char: 'h', x0: 1574, x1: 1728, y0: 14, y1: 254 },
    { char: 'i', x0: 1756, x1: 1830, y0: 14, y1: 254 },
    { char: 'j', x0: 1836, x1: 1966, y0: 14, y1: 254 },
  ])

  // 3. Lowercase Row 2 from minisculas2.png: k l m n ñ o p q r s t u v w x y z
  // Use gentle DP seams so r|s, v|w, w|x, y|z separate cleanly along their natural gaps
  const lowerR2 = extractRowBySeamHints(
    min2,
    ['k', 'l', 'm', 'n', 'ñ', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z'],
    256,
    468,
    [
      { x: 206, r: 10 },
      { x: 296, r: 10 },
      { x: 466, r: 10 },
      { x: 593, r: 10 },
      { x: 718, r: 10 },
      { x: 843, r: 10 },
      { x: 971, r: 10 },
      { x: 1098, r: 10 },
      { x: 1200, r: 10 },
      { x: 1300, r: 10 },
      { x: 1414, r: 10 },
      { x: 1532, r: 10 },
      { x: 1644, r: 10 },
      { x: 1772, r: 10 },
      { x: 1885, r: 10 },
      { x: 1998, r: 10 },
    ],
    60,
    2118
  )

  // 4. Native Spanish accented lowercase vowels from minisculas2.png Row 3: á é í ó ú ü
  const lowerAccented = extractBoxes(min2, [
    { char: 'á', x0: 564, x1: 720, y0: 486, y1: 694 },
    { char: 'é', x0: 750, x1: 902, y0: 486, y1: 694 },
    { char: 'í', x0: 952, x1: 1054, y0: 486, y1: 694 },
    { char: 'ó', x0: 1076, x1: 1236, y0: 486, y1: 694 },
    { char: 'ú', x0: 1266, x1: 1424, y0: 486, y1: 694 },
    { char: 'ü', x0: 1456, x1: 1612, y0: 486, y1: 694 },
  ])

  // 4b. Native diagonal chrome acute accent ´ & diaeresis ¨ from minisculas2.png Row 3
  // (used for composing uppercase Á É Í Ó Ú Ü seamlessly!)
  const diacriticAcute = extractMattedGlyph(min2, '´', {
    x0: 974,
    x1: 1052,
    y0: 486,
    y1: 554,
  })
  const diacriticDiaeresis = extractMattedGlyph(min2, '¨', {
    x0: 1490,
    x1: 1600,
    y0: 496,
    y1: 556,
  })

  // 5. Digits: 0 1 2 3 4 5 6 7 8 9
  const digits = extractRowBySeamHints(
    num,
    ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    180,
    525,
    [301, 470, 690, 885, 1114, 1321, 1532, 1716, 1933]
  )

  // 6. Essential punctuation symbols from simbolos.png
  const symbols = extractBoxes(sym, [
    { char: '.', x0: 50, x1: 108, y0: 120, y1: 180 },
    { char: '’', x0: 1008, x1: 1070, y0: 40, y1: 118 },
    { char: '!', x0: 582, x1: 650, y0: 20, y1: 198 },
    { char: '¡', x0: 664, x1: 724, y0: 60, y1: 214 },
    { char: '?', x0: 742, x1: 864, y0: 20, y1: 198 },
    { char: '¿', x0: 854, x1: 974, y0: 56, y1: 214 },
    { char: '-', x0: 188, x1: 318, y0: 288, y1: 348 },
    { char: '&', x0: 1156, x1: 1334, y0: 440, y1: 630 },
  ])

  const median = (arr) => {
    const s = [...arr].sort((a, b) => a - b)
    return s[Math.floor(s.length / 2)]
  }

  // Per-row baselines & heights (normalizes exact cap height & uniform x-height across all rows!)
  const TARGET_CAP_PX = 132
  const TARGET_X_PX = Math.round(TARGET_CAP_PX * 0.72) // ~95px x-height matching LazUs wordmark

  const upperR1CapH = median(upperR1.filter((g) => 'ABCDEFH'.includes(g.char)).map((g) => g.height))
  const upperR2CapH = median(upperR2.filter((g) => 'KLMNOPRS'.includes(g.char)).map((g) => g.height))
  const upperR3CapH = median(upperR3.filter((g) => 'TUVWXYZ'.includes(g.char)).map((g) => g.height))

  const upperR1BaseY = median(upperR1.filter((g) => g.char !== 'J').map((g) => g.sheetBottomY))
  const upperR2BaseY = median(upperR2.filter((g) => g.char !== 'Q').map((g) => g.sheetBottomY))
  const upperR3BaseY = median(upperR3.map((g) => g.sheetBottomY))

  const lowerR1XH = median(lowerR1.filter((g) => 'ace'.includes(g.char)).map((g) => g.height))
  const lowerR2XH = median(lowerR2.filter((g) => 'mnosuvwxz'.includes(g.char)).map((g) => g.height))
  // Row 3 accented bodies sit roughly at y=552..683 (~131px x-height)
  const lowerR3XH = 131

  const lowerR1BaseY = median(lowerR1.filter((g) => !'gj'.includes(g.char)).map((g) => g.sheetBottomY))
  const lowerR2BaseY = median(lowerR2.filter((g) => !'pqy'.includes(g.char)).map((g) => g.sheetBottomY))
  const lowerR3BaseY = median(lowerAccented.map((g) => g.sheetBottomY))

  const digitH = median(digits.map((g) => g.height))
  const digitBaseY = median(digits.map((g) => g.sheetBottomY))

  const allPrepared = []

  const pushGroup = (list, baseY, scale, category) => {
    for (const g of list) {
      const dstW = Math.max(8, Math.round(g.width * scale))
      const dstH = Math.max(8, Math.round(g.height * scale))
      const scaledRgba = resizeRgba(g.rgba, g.width, g.height, dstW, dstH)
      const rawBelow = (g.sheetBottomY - baseY) * scale
      const isDescender =
        (category === 'lower' && 'gjpqy'.includes(g.char)) ||
        (category === 'upper' && 'JQ'.includes(g.char))
      const baselineOffset = isDescender
        ? Math.max(0, Math.round(rawBelow))
        : Math.max(-2, Math.min(4, Math.round(rawBelow)))

      // Compute optical horizontal center of upper ink band for composing uppercase diacritics
      let sumX = 0
      let sumW = 0
      const topBandH = Math.max(4, Math.floor(dstH * 0.45))
      for (let y = 0; y < topBandH; y++) {
        for (let x = 0; x < dstW; x++) {
          const a = scaledRgba[(y * dstW + x) * 4 + 3]
          if (a > 64) {
            sumX += x * a
            sumW += a
          }
        }
      }
      const accentAnchorX = sumW > 0 ? Math.round((sumX / sumW) * 10) / 10 : Math.round(dstW * 0.5)

      allPrepared.push({
        char: g.char,
        category,
        width: dstW,
        height: dstH,
        rgba: scaledRgba,
        baselineOffset,
        accentAnchorX,
      })
    }
  }

  pushGroup(upperR1, upperR1BaseY, TARGET_CAP_PX / upperR1CapH, 'upper')
  pushGroup([glyphG], glyphG.sheetBottomY, TARGET_CAP_PX / glyphG.height, 'upper')
  pushGroup(upperR2, upperR2BaseY, TARGET_CAP_PX / upperR2CapH, 'upper')
  pushGroup(upperR3, upperR3BaseY, TARGET_CAP_PX / upperR3CapH, 'upper')

  pushGroup(lowerR1, lowerR1BaseY, TARGET_X_PX / lowerR1XH, 'lower')
  pushGroup(lowerR2, lowerR2BaseY, TARGET_X_PX / lowerR2XH, 'lower')
  pushGroup(lowerAccented, lowerR3BaseY, TARGET_X_PX / lowerR3XH, 'lower')

  // Standalone native diacritics scaled to match uppercase/lowercase proportion
  const diacScale = (TARGET_X_PX / lowerR3XH) * 1.05
  for (const d of [diacriticAcute, diacriticDiaeresis]) {
    const dstW = Math.max(8, Math.round(d.width * diacScale))
    const dstH = Math.max(8, Math.round(d.height * diacScale))
    allPrepared.push({
      char: d.char,
      category: 'diacritic',
      width: dstW,
      height: dstH,
      rgba: resizeRgba(d.rgba, d.width, d.height, dstW, dstH),
      baselineOffset: 0,
      accentAnchorX: Math.round(dstW * 0.5),
    })
  }

  pushGroup(digits, digitBaseY, (TARGET_CAP_PX * 0.94) / digitH, 'digit')

  const symbolScale = (TARGET_CAP_PX * 0.88) / 165
  for (const s of symbols) {
    const dstW = Math.max(8, Math.round(s.width * symbolScale))
    const dstH = Math.max(8, Math.round(s.height * symbolScale))
    const scaledRgba = resizeRgba(s.rgba, s.width, s.height, dstW, dstH)
    let baselineOffset = 0
    if (s.char === '’') baselineOffset = -Math.round(TARGET_CAP_PX * 0.62)
    else if (s.char === '-') baselineOffset = -Math.round(TARGET_CAP_PX * 0.30)
    else if (s.char === '¡' || s.char === '¿') baselineOffset = Math.round(TARGET_CAP_PX * 0.14)

    allPrepared.push({
      char: s.char,
      category: 'symbol',
      width: dstW,
      height: dstH,
      rgba: scaledRgba,
      baselineOffset,
      accentAnchorX: Math.round(dstW * 0.5),
    })
  }

  // Shelf-pack all glyphs into compact RGBA atlas
  const ATLAS_W = 1408
  const CELL_PAD = 4
  const sortedForPack = [...allPrepared].sort((a, b) => b.height - a.height)

  let cursorX = CELL_PAD
  let cursorY = CELL_PAD
  let shelfH = 0
  const placements = new Map()

  for (const g of sortedForPack) {
    if (cursorX + g.width + CELL_PAD > ATLAS_W) {
      cursorX = CELL_PAD
      cursorY += shelfH + CELL_PAD
      shelfH = 0
    }
    placements.set(g.char, { x: cursorX, y: cursorY, glyph: g })
    cursorX += g.width + CELL_PAD
    if (g.height > shelfH) shelfH = g.height
  }

  const ATLAS_H = cursorY + shelfH + CELL_PAD
  const atlasRgba = new Uint8Array(ATLAS_W * ATLAS_H * 4)

  const metricsGlyphs = {}
  for (const g of allPrepared) {
    const p = placements.get(g.char)
    for (let y = 0; y < g.height; y++) {
      const srcOff = y * g.width * 4
      const dstOff = ((p.y + y) * ATLAS_W + p.x) * 4
      atlasRgba.set(g.rgba.subarray(srcOff, srcOff + g.width * 4), dstOff)
    }

    metricsGlyphs[g.char] = {
      x: p.x,
      y: p.y,
      w: g.width,
      h: g.height,
      baselineOffset: g.baselineOffset,
      accentAnchorX: g.accentAnchorX,
    }
  }

  const tmpPng = path.join(os.tmpdir(), `lazus-chrome-atlas-${Date.now()}.png`)
  writePngRgba(tmpPng, ATLAS_W, ATLAS_H, atlasRgba)

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-i',
      tmpPng,
      '-c:v',
      'libwebp',
      '-lossless',
      '0',
      '-quality',
      '86',
      '-compression_level',
      '6',
      OUT_WEBP,
    ],
    { stdio: 'inherit' }
  )
  fs.unlinkSync(tmpPng)

  const webpSizeKb = (fs.statSync(OUT_WEBP).size / 1024).toFixed(1)

  const metricsPayload = {
    version: 2,
    atlasWidth: ATLAS_W,
    atlasHeight: ATLAS_H,
    capHeight: TARGET_CAP_PX,
    xHeight: TARGET_X_PX,
    defaultTracking: -8,
    spaceAdvance: Math.round(TARGET_CAP_PX * 0.34),
    glyphs: metricsGlyphs,
  }
  fs.writeFileSync(OUT_METRICS, `${JSON.stringify(metricsPayload, null, 2)}\n`, 'utf8')

  console.log(
    `Packed ${allPrepared.length} glyphs into ${ATLAS_W}x${ATLAS_H} WebP (${webpSizeKb} KB) -> ${path.relative(ROOT, OUT_WEBP)}`
  )

  if (QA_OUT_PATH) {
    renderQaPreview(QA_OUT_PATH, atlasRgba, ATLAS_W, metricsPayload)
  }
}

// ---------------------------------------------------------------------------
// Visual QA Sheet Renderer on Real LazUs Pink Silk Gradient Background
// ---------------------------------------------------------------------------

function alphaComposite(dst, dstW, dstH, src, srcW, srcH, dx, dy, scale = 1, tintShadow = false) {
  const outW = Math.round(srcW * scale)
  const outH = Math.round(srcH * scale)
  const scaled = scale === 1 ? src : resizeRgba(src, srcW, srcH, outW, outH)

  for (let y = 0; y < outH; y++) {
    const ty = dy + y
    if (ty < 0 || ty >= dstH) continue
    for (let x = 0; x < outW; x++) {
      const tx = dx + x
      if (tx < 0 || tx >= dstW) continue
      const si = (y * outW + x) * 4
      const sa = (scaled[si + 3] / 255) * (tintShadow ? 0.24 : 1)
      if (sa <= 0.002) continue
      const di = (ty * dstW + tx) * 4
      const sr = tintShadow ? 22 : scaled[si]
      const sg = tintShadow ? 6 : scaled[si + 1]
      const sb = tintShadow ? 24 : scaled[si + 2]
      dst[di] = Math.round(sr * sa + dst[di] * (1 - sa))
      dst[di + 1] = Math.round(sg * sa + dst[di + 1] * (1 - sa))
      dst[di + 2] = Math.round(sb * sa + dst[di + 2] * (1 - sa))
      dst[di + 3] = 255
    }
  }
}

function cropFromAtlas(atlasRgba, atlasW, g) {
  const out = new Uint8Array(g.w * g.h * 4)
  for (let y = 0; y < g.h; y++) {
    const srcOff = ((g.y + y) * atlasW + g.x) * 4
    out.set(atlasRgba.subarray(srcOff, srcOff + g.w * 4), y * g.w * 4)
  }
  return out
}

function drawComposedWord(dst, dstW, dstH, word, startX, baselineY, scale, atlasRgba, atlasW, metrics) {
  let cursorX = startX
  const tracking = metrics.defaultTracking * scale

  for (const ch of Array.from(word)) {
    if (ch === ' ') {
      cursorX += metrics.spaceAdvance * scale
      continue
    }

    let baseChar = ch
    let diacritic = null
    if (!metrics.glyphs[ch]) {
      const nfd = ch.normalize('NFD')
      if (nfd.length >= 2) {
        baseChar = nfd[0]
        const mark = nfd[1]
        if (mark === '\u0301') diacritic = '´'
        else if (mark === '\u0308') diacritic = '¨'
      }
    }

    const g = metrics.glyphs[baseChar]
    if (!g) continue

    const glyphPixels = cropFromAtlas(atlasRgba, atlasW, g)
    const drawX = Math.round(cursorX)
    const drawY = Math.round(baselineY - (g.h - g.baselineOffset) * scale)

    alphaComposite(dst, dstW, dstH, glyphPixels, g.w, g.h, drawX, drawY + Math.round(10 * scale), scale, true)
    alphaComposite(dst, dstW, dstH, glyphPixels, g.w, g.h, drawX, drawY, scale, false)

    if (diacritic && metrics.glyphs[diacritic]) {
      const dg = metrics.glyphs[diacritic]
      const dPixels = cropFromAtlas(atlasRgba, atlasW, dg)
      const ax = Math.round(drawX + g.accentAnchorX * scale - (dg.w * scale) * 0.45)
      const ay = Math.round(drawY - dg.h * scale * 0.92)
      alphaComposite(dst, dstW, dstH, dPixels, dg.w, dg.h, ax, ay + Math.round(6 * scale), scale, true)
      alphaComposite(dst, dstW, dstH, dPixels, dg.w, dg.h, ax, ay, scale, false)
    }

    cursorX += g.w * scale + tracking
  }
}

function renderQaPreview(outPath, atlasRgba, atlasW, metrics) {
  const W = 1480
  const H = 1040
  const dst = new Uint8Array(W * H * 4)

  for (let y = 0; y < H; y++) {
    const v = y / H
    for (let x = 0; x < W; x++) {
      const u = x / W
      const wave = Math.sin(u * 4.5 + v * 3.2) * 0.5 + 0.5
      const di = (y * W + x) * 4
      dst[di] = 255
      dst[di + 1] = Math.round(148 + wave * 42 + (1 - v) * 20)
      dst[di + 2] = Math.round(205 + wave * 24)
      dst[di + 3] = 255
    }
  }

  // Row 1-2: Real Spanish test names (native áéíóúü, composed ÁÓ, ñ, I, L, W, m, i/j)
  drawComposedWord(dst, W, H, 'Sofía   Emilio   Ángel', 55, 195, 0.78, atlasRgba, atlasW, metrics)
  drawComposedWord(dst, W, H, 'Alejandro   Iñaki   Güera   Óscar', 55, 360, 0.60, atlasRgba, atlasW, metrics)

  // Row 3: All uppercase A-Z + Ñ
  drawComposedWord(dst, W, H, 'ABCDEFGHIJKLM', 55, 505, 0.52, atlasRgba, atlasW, metrics)
  drawComposedWord(dst, W, H, 'ÑNOPQRSTUVWXYZ', 55, 615, 0.52, atlasRgba, atlasW, metrics)

  // Row 4: All lowercase a-z + ñ + áéíóúü
  drawComposedWord(dst, W, H, 'abcdefghijklm', 55, 735, 0.56, atlasRgba, atlasW, metrics)
  drawComposedWord(dst, W, H, 'nñopqrstuvwxyz   áéíóúü', 55, 855, 0.54, atlasRgba, atlasW, metrics)

  // Row 5: Digits & Symbols
  drawComposedWord(dst, W, H, '0123456789   . - ’ ! ¡ ? ¿ &', 55, 985, 0.52, atlasRgba, atlasW, metrics)

  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  writePngRgba(outPath, W, H, dst)
  console.log(`Rendered visual QA sheet -> ${outPath}`)
}

main()
