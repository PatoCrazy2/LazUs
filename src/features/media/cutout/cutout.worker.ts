import type { Config } from '@imgly/background-removal'
import {
  downscaleImageBlob,
  extractUniformBackgroundCutout,
  MAX_RENDER_DIMENSION,
  parseRawRgbaMimeDimensions,
  prepareInferenceRgbaFromBlob,
  validateAndTrimCutoutPng,
  validateAndTrimCutoutRawRgba,
  type PreparedInferenceRgba,
} from './cutout-canvas'
import type { CutoutWorkerRequest, CutoutWorkerResponse } from './cutout.worker.protocol'

const SEGMENTATION_ASSETS_ROUTE_PREFIX = '/api/assets/segmentation/'

type RemoveBackgroundFn = (image: Blob, config?: Config) => Promise<Blob>

interface CutoutWorkerGlobalScope {
  location?: { origin?: string }
  onmessage: ((event: MessageEvent<CutoutWorkerRequest>) => void) | null
  postMessage(message: CutoutWorkerResponse): void
}

const workerSelf = globalThis as unknown as CutoutWorkerGlobalScope

let cachedRemoveBackground: RemoveBackgroundFn | null = null

async function loadRemoveBackground(): Promise<RemoveBackgroundFn> {
  if (cachedRemoveBackground) return cachedRemoveBackground
  const mod = await import('@imgly/background-removal')
  const fn: RemoveBackgroundFn = (image, config) => mod.removeBackground(image, config)
  cachedRemoveBackground = fn
  return fn
}

function resolveWorkerPublicPath(overridePath?: string): string | undefined {
  if (overridePath && overridePath.trim().length > 0) {
    return overridePath.endsWith('/') ? overridePath : `${overridePath}/`
  }
  const origin = workerSelf.location?.origin
  if (origin && origin !== 'null') {
    return `${origin}${SEGMENTATION_ASSETS_ROUTE_PREFIX}`
  }
  return undefined
}

/**
 * Web Worker dedicado para el pipeline completo de recorte de silueta:
 * decode único -> tensor crudo `image/x-rgba8` (0 JPEG/PNG intermedio) -> ONNX/WASM
 * (`@imgly isnet_quint8`, `rescale: false`) -> limpieza alfa + composición HD 1080px.
 * Evita bloquear el hilo principal de la UI (60/120 fps en móvil).
 */
workerSelf.onmessage = (event: MessageEvent<CutoutWorkerRequest>) => {
  const req = event.data
  if (!req || typeof req.id !== 'number' || !req.blob) {
    return
  }

  void (async () => {
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const elapsedMs = () =>
      Math.max(
        0,
        Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt)
      )

    let fallbackInferenceBlob: Blob | null = null
    let preparedRgba: PreparedInferenceRgba | null = null
    const renderMaxDimension = req.renderMaxDimension ?? MAX_RENDER_DIMENSION
    const highResSourceBlob =
      req.highResSourceBlob ?? (req.alreadyDownscaled ? undefined : req.blob)

    const resolveFallbackBlob = async (): Promise<Blob> => {
      if (fallbackInferenceBlob) return fallbackInferenceBlob
      fallbackInferenceBlob = req.alreadyDownscaled
        ? req.blob
        : (await downscaleImageBlob(req.blob, req.maxDimension)).blob
      return fallbackInferenceBlob
    }

    const tryUniformBackgroundFallback = async () => {
      try {
        const sourceForUniform = await resolveFallbackBlob()
        const uniformEval = await extractUniformBackgroundCutout(sourceForUniform, {
          maxDimension: renderMaxDimension,
          ...(highResSourceBlob ? { highResSourceBlob } : {}),
        })
        if (uniformEval.valid && uniformEval.blob) {
          return uniformEval
        }
      } catch {
        // Ignorar errores del fallback de fondo uniforme
      }
      return null
    }

    try {
      preparedRgba = await prepareInferenceRgbaFromBlob(req.blob, req.maxDimension)
      const removeBg = await loadRemoveBackground()
      const resolvedPublicPath = resolveWorkerPublicPath(req.publicPath)

      const useRawFastPath = Boolean(preparedRgba)
      const inferenceInput = preparedRgba ? preparedRgba.rgbaBlob : await resolveFallbackBlob()

      const config: Config = {
        model: 'isnet_quint8',
        device: 'cpu',
        // Con fast-path crudo omitimos el segundo tensorResizeBilinear JS de @imgly y el encode/decode PNG
        rescale: !useRawFastPath,
        // Ya corremos dentro de nuestro propio Web Worker dedicado
        proxyToWorker: false,
        debug: false,
        ...(resolvedPublicPath
          ? {
              publicPath: resolvedPublicPath,
              fetchArgs: { credentials: 'same-origin' as RequestCredentials },
            }
          : {}),
        output: {
          format: useRawFastPath ? 'image/x-rgba8' : 'image/png',
          quality: useRawFastPath ? 1 : 0.9,
        },
      }

      const rawCutout = await removeBg(inferenceInput, config)
      let evaluated = null

      if (rawCutout && rawCutout.size > 0) {
        if (preparedRgba && parseRawRgbaMimeDimensions(rawCutout.type)) {
          evaluated = await validateAndTrimCutoutRawRgba(
            rawCutout,
            preparedRgba.data,
            preparedRgba.width,
            preparedRgba.height,
            {
              maxDimension: renderMaxDimension,
              ...(highResSourceBlob ? { highResSourceBlob } : {}),
              ...(!req.highResSourceBlob && preparedRgba.highResResource
                ? { preDecodedHighRes: preparedRgba.highResResource }
                : {}),
            }
          )
        } else {
          evaluated = await validateAndTrimCutoutPng(rawCutout, {
            maxDimension: renderMaxDimension,
            ...(highResSourceBlob ? { highResSourceBlob } : {}),
          })
        }
      }

      if (!evaluated || !evaluated.valid || !evaluated.blob) {
        evaluated = await tryUniformBackgroundFallback()
      }

      const durationMs = elapsedMs()

      if (!evaluated || !evaluated.valid || !evaluated.blob) {
        workerSelf.postMessage({
          id: req.id,
          ok: true,
          result: null,
          durationMs,
        })
        return
      }

      workerSelf.postMessage({
        id: req.id,
        ok: true,
        result: {
          blob: evaluated.blob,
          width: evaluated.width,
          height: evaluated.height,
          coverage: evaluated.coverage,
          qualityScore: evaluated.qualityScore,
          touchesEdges: evaluated.touchesEdges,
          durationMs,
        },
        durationMs,
      })
    } catch (error) {
      // Si ONNX falla pero la imagen tiene un fondo plano uniforme (3/4 esquinas),
      // intentar el flood-fill liviano antes de reportar error transitorio.
      const uniformEval = await tryUniformBackgroundFallback()
      const durationMs = elapsedMs()
      if (uniformEval && uniformEval.valid && uniformEval.blob) {
        workerSelf.postMessage({
          id: req.id,
          ok: true,
          result: {
            blob: uniformEval.blob,
            width: uniformEval.width,
            height: uniformEval.height,
            coverage: uniformEval.coverage,
            qualityScore: uniformEval.qualityScore,
            touchesEdges: uniformEval.touchesEdges,
            durationMs,
          },
          durationMs,
        })
        return
      }

      const sanitizedError =
        error instanceof Error
          ? `${error.name}: ${error.message.replace(/(?:https?|blob):\/\/\S+/gi, '[url]').slice(0, 180)}`
          : 'cutout_worker_error'
      console.warn('[CutoutWorker] Falló segmentación en Worker:', sanitizedError)

      workerSelf.postMessage({
        id: req.id,
        ok: false,
        error: sanitizedError,
        durationMs,
      })
    } finally {
      preparedRgba?.release()
    }
  })()
}
