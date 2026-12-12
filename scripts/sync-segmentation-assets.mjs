#!/usr/bin/env node
/**
 * Descarga el subconjunto mínimo de @imgly/background-removal-data@1.7.0
 * (isnet_quint8 + runtimes onnxruntime-web WASM/MJS) y lo sube a R2 privado
 * bajo el prefijo `assets/segmentation/`.
 *
 * Uso:
 *   node scripts/sync-segmentation-assets.mjs --local   # Wrangler R2 local (.wrangler/state)
 *   node scripts/sync-segmentation-assets.mjs --remote  # Bucket R2 real de producción
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const WRANGLER_BIN = join(dirname(require.resolve('wrangler')), '..', 'bin', 'wrangler.js')

const PACKAGE_VERSION = '1.7.0'
const UPSTREAM_BASE = `https://staticimgly.com/@imgly/background-removal-data/${PACKAGE_VERSION}/dist/`
const BUCKET_NAME = process.env.R2_BUCKET_NAME || 'lazus-media'
const R2_PREFIX = 'assets/segmentation'

const REQUIRED_KEYS = [
  '/models/isnet_quint8',
  '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
  '/onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs',
]

const args = new Set(process.argv.slice(2))
const targetFlag = args.has('--remote') ? '--remote' : '--local'

async function main() {
  const workDir = join(tmpdir(), `lazus-seg-sync-${Date.now()}`)
  mkdirSync(workDir, { recursive: true })

  try {
    console.log(`[segmentation:sync] Leyendo resources.json (${UPSTREAM_BASE})...`)
    const res = await fetch(`${UPSTREAM_BASE}resources.json`)
    if (!res.ok) {
      throw new Error(`Error descargando resources.json (${res.status})`)
    }
    const fullManifest = await res.json()

    const filteredManifest = {}
    const chunkFiles = new Map()

    for (const key of REQUIRED_KEYS) {
      const entry = fullManifest[key]
      if (!entry) {
        throw new Error(`Falta la clave esperada en resources.json: ${key}`)
      }
      filteredManifest[key] = entry
      for (const chunk of entry.chunks) {
        chunkFiles.set(chunk.name, entry.mime || 'application/octet-stream')
      }
    }

    const manifestPath = join(workDir, 'resources.json')
    writeFileSync(manifestPath, JSON.stringify(filteredManifest))
    uploadToR2('resources.json', manifestPath, 'application/json')

    let index = 0
    const total = chunkFiles.size
    for (const [chunkName, mime] of chunkFiles.entries()) {
      index++
      console.log(`[segmentation:sync] (${index}/${total}) Descargando ${chunkName}...`)
      const chunkRes = await fetch(`${UPSTREAM_BASE}${chunkName}`)
      if (!chunkRes.ok) {
        throw new Error(`Error descargando chunk ${chunkName} (${chunkRes.status})`)
      }
      const bytes = new Uint8Array(await chunkRes.arrayBuffer())
      const chunkPath = join(workDir, chunkName)
      writeFileSync(chunkPath, bytes)
      uploadToR2(chunkName, chunkPath, mime === 'application/octet-steam' ? 'application/octet-stream' : mime)
    }

    console.log(
      `[segmentation:sync] Listo: resources.json + ${total} chunks subidos a ${BUCKET_NAME}/${R2_PREFIX}/ (${targetFlag}).`
    )
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

function uploadToR2(filename, localPath, contentType) {
  const objectKey = `${BUCKET_NAME}/${R2_PREFIX}/${filename}`
  execFileSync(
    process.execPath,
    [
      WRANGLER_BIN,
      'r2',
      'object',
      'put',
      objectKey,
      '--file',
      localPath,
      '--content-type',
      contentType,
      targetFlag,
    ],
    { stdio: 'inherit' }
  )
}

main().catch((err) => {
  console.error('[segmentation:sync] Error:', err)
  process.exit(1)
})
