import { motion, useReducedMotionConfig } from 'framer-motion'
import { Check, ImageOff, Pencil, RefreshCw, RotateCcw, Shuffle, X } from 'lucide-react'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { silkThemeStore } from '../../../lib/silkThemeStore'
import { mediaApi } from '../api/media.api'
import {
  createCutoutSessionBudget,
  fetchPrivatePhotoBlob,
  getCachedSubjectCutout,
  getOrCreateSubjectCutout,
  prioritizeMuralCutoutKeys,
  runWithBoundedConcurrency,
  type CutoutEdgeTouch,
  type CutoutMode,
} from '../cutout'
import { muralPrefsStore } from '../store/mural-prefs.store'
import { shouldUseUpperBackdropFocal } from '../utils/collage-stickers'
import { bakeOrLoadMuralBlock } from '../utils/mural-block-baker'
import type {
  MonthlyYopePhotoItem,
  MuralBlock,
  MuralBlockSurface,
} from '../utils/mural-blocks'
import {
  MURAL_CANVAS_ASPECT_RATIO,
  YOPE_SCALE_PRESETS,
  computeBalancedModeToggle,
  computeMonthlyWallRevealDelays,
  fitSlotDimensionsToAspectRatio,
  getScalePresetLabel,
  planMonthlyYopeComposition,
  type MonthlyWallLayoutPrefs,
  type PlannedYopePlacement,
  type YopePhotoMetaInput,
  type YopePositionOffset,
  type YopeScalePreset,
} from '../utils/yope-layout'

export type MuralBlockRenderState = 'live' | 'baked' | 'placeholder'

export interface MuralBlockLiveHandle {
  shuffle: () => void
  reset: () => void
  getLayoutPrefs: () => MonthlyWallLayoutPrefs
}

export interface MuralBlockCanvasProps {
  storageKey: string
  block: MuralBlock
  /** Estado del ciclo de vida: 'live' (interactivo), 'baked' (1 <img> WebP) o 'placeholder' (0 RAM) */
  renderState: MuralBlockRenderState
  isFullScreen: boolean
  /** Clase de tamaño del escenario (ej. 'h-full w-full' o 'aspect-[9/15] w-full') */
  stageClassName: string
  /** Si el bloque es un bloque antiguo abierto con "Editar", muestra su barra inline (Listo / Shuffle) */
  showInlineEditControls?: boolean
  revealReady?: boolean
  isClosing?: boolean
  suctionTarget?: { x: number; y: number } | null
  /** Desplaza controles inferiores (escala / aviso de arrastre) cuando existe el botón flotante Compartir */
  hasBottomShareButton?: boolean
  /** Callback para notificar al HUD superior cuando cambian las ediciones manuales de este bloque */
  onLiveStateChange?: (state: {
    blockId: string
    hasManualEdits: boolean
    layoutPrefs: MonthlyWallLayoutPrefs
  }) => void
  onRequestEdit?: (blockId: string) => void
  onFinishEdit?: (blockId: string) => void
  /** Solo para pruebas/SSR */
  initialFailedMediaKeys?: string[]
  initialPreviewMediaKeys?: string[]
  initialBakedImageUrl?: string
}

const MAX_PARALLEL_MURAL_DOWNLOADS = 3

const DEFAULT_EDGE_TOUCH: CutoutEdgeTouch = {
  top: false,
  right: false,
  bottom: false,
  left: false,
}

interface ResolvedPhotoAsset {
  phase: 'preview' | 'ready'
  cutoutUrl: string
  fullUrl: string
  mode: CutoutMode
  hasSilhouette: boolean
  deferred?: boolean
  coverage?: number
  qualityScore?: number
  width?: number
  height?: number
  aspectRatio?: number
  touchesEdges: CutoutEdgeTouch
}

const SILHOUETTE_DEPTH_FILTER = 'drop-shadow(0 8px 16px rgba(15, 23, 42, 0.30))'
const SILHOUETTE_ACTIVE_FILTER =
  'drop-shadow(0 0 6px rgba(255, 255, 255, 0.85)) drop-shadow(0 0 14px rgba(255, 255, 255, 0.45)) drop-shadow(0 12px 22px rgba(15, 23, 42, 0.30))'

const LONG_PRESS_DRAG_MS = 110
const GESTURE_DECISION_PX = 6
const VERTICAL_SCROLL_RATIO = 1.4
const MOUSE_DRAG_THRESHOLD_PX = 6

export function MuralPhotoErrorFallback({
  isFullScreen,
  isRetrying = false,
  compact = false,
}: {
  isFullScreen: boolean
  isRetrying?: boolean
  compact?: boolean
}) {
  return (
    <div
      data-mural-photo-error="true"
      data-mural-photo-retry="true"
      className={`flex flex-col items-center justify-center gap-1.5 text-center backdrop-blur-md border transition-colors ${
        compact ? 'rounded-2xl px-2.5 py-2' : 'w-full h-full rounded-[3px] px-2 py-3'
      } ${
        isFullScreen
          ? 'border-white/20 bg-white/12 text-white/90 hover:bg-white/18'
          : 'border-white/85 bg-white/75 text-[var(--brand-text)] hover:bg-white/90'
      }`}
    >
      <ImageOff
        className={`shrink-0 ${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} ${
          isFullScreen ? 'text-white/70' : 'text-[var(--brand-magenta)]'
        }`}
      />
      {!compact && (
        <span
          className={`text-[10px] font-ui-soft leading-tight ${
            isFullScreen ? 'text-white/80' : 'text-[var(--brand-text-muted)]'
          }`}
        >
          Error al cargar
        </span>
      )}
      <span
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-ui-soft font-semibold ${
          isFullScreen
            ? 'border-white/25 bg-white/15 text-white'
            : 'border-white bg-white/90 text-[var(--brand-magenta)] shadow-2xs'
        }`}
      >
        <RefreshCw className={`w-2.5 h-2.5 shrink-0 ${isRetrying ? 'animate-spin' : ''}`} />
        <span>{isRetrying ? 'Reintentando...' : 'Reintentar'}</span>
      </span>
    </div>
  )
}

function useBlockWallAssets(
  photos: MonthlyYopePhotoItem[],
  initialFailedMediaKeys?: string[],
  initialPreviewMediaKeys?: string[]
) {
  const mediaKeysSignature = photos.map((p) => p.mediaKey).join('|')
  const [assets, setAssets] = useState<Record<string, ResolvedPhotoAsset>>(() => {
    if (!initialPreviewMediaKeys || initialPreviewMediaKeys.length === 0) return {}
    const blockKeys = new Set(photos.map((p) => p.mediaKey))
    const matchingKeys = initialPreviewMediaKeys.filter((k) => blockKeys.has(k))
    if (matchingKeys.length === 0) return {}
    return Object.fromEntries(
      matchingKeys.map((k) => [
        k,
        {
          phase: 'preview' as const,
          cutoutUrl: `blob:preview-${k}`,
          fullUrl: `blob:preview-${k}`,
          mode: 'organic_fallback' as const,
          hasSilhouette: true,
          touchesEdges: { ...DEFAULT_EDGE_TOUCH },
        },
      ])
    )
  })
  const [failedKeys, setFailedKeys] = useState<Record<string, boolean>>(() => {
    if (!initialFailedMediaKeys || initialFailedMediaKeys.length === 0) return {}
    const blockKeys = new Set(photos.map((p) => p.mediaKey))
    const matchingKeys = initialFailedMediaKeys.filter((k) => blockKeys.has(k))
    if (matchingKeys.length === 0) return {}
    return Object.fromEntries(matchingKeys.map((k) => [k, true]))
  })
  const [retryingKeys, setRetryingKeys] = useState<Record<string, boolean>>({})
  const urlsByKeyRef = useRef<Map<string, string[]>>(new Map())
  const readyKeysRef = useRef<Set<string>>(new Set())
  const sessionBudgetRef = useRef(createCutoutSessionBudget())
  const mountedRef = useRef(true)

  const revokeUrlsForKey = useCallback((mediaKey: string) => {
    const existing = urlsByKeyRef.current.get(mediaKey)
    if (existing) {
      for (const url of existing) {
        URL.revokeObjectURL(url)
      }
      urlsByKeyRef.current.delete(mediaKey)
    }
    readyKeysRef.current.delete(mediaKey)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const urlsMap = urlsByKeyRef.current
    const readySet = readyKeysRef.current
    return () => {
      mountedRef.current = false
      for (const urls of urlsMap.values()) {
        for (const url of urls) {
          URL.revokeObjectURL(url)
        }
      }
      urlsMap.clear()
      readySet.clear()
    }
  }, [])

  const loadSingleAsset = useCallback(
    async (
      mediaKey: string,
      forceRecompute = false,
      knownSignedUrl?: string | null,
      bypassBudget = false
    ): Promise<{ ok: boolean; hasSilhouette: boolean }> => {
      try {
        const result = await getOrCreateSubjectCutout({
          mediaKey,
          loadSourceBlob: () => fetchPrivatePhotoBlob(mediaKey, knownSignedUrl),
          onSourceReady: ({ fullBlob }) => {
            if (!mountedRef.current) return
            const previewUrl = URL.createObjectURL(fullBlob)
            const prevUrls = urlsByKeyRef.current.get(mediaKey)
            urlsByKeyRef.current.set(mediaKey, [previewUrl])
            if (prevUrls) {
              for (const u of prevUrls) {
                if (u !== previewUrl) URL.revokeObjectURL(u)
              }
            }
            setAssets((prev) => {
              if (prev[mediaKey]?.phase === 'ready') return prev
              return {
                ...prev,
                [mediaKey]: {
                  phase: 'preview',
                  cutoutUrl: previewUrl,
                  fullUrl: previewUrl,
                  mode: 'organic_fallback',
                  hasSilhouette: true,
                  touchesEdges: { ...DEFAULT_EDGE_TOUCH },
                },
              }
            })
            setFailedKeys((prev) => {
              if (!prev[mediaKey]) return prev
              const next = { ...prev }
              delete next[mediaKey]
              return next
            })
          },
          forceRecompute,
          priority: 'high',
          shouldDeferInference: bypassBudget
            ? undefined
            : () => sessionBudgetRef.current.shouldDeferAutoCutout(),
          onInferenceCompleted: bypassBudget
            ? undefined
            : (durationMs) => {
                sessionBudgetRef.current.recordInference(durationMs)
              },
        })
        if (!mountedRef.current) return { ok: false, hasSilhouette: false }

        const cutoutUrl = URL.createObjectURL(result.blob)
        const nextUrls = [cutoutUrl]

        let fullUrl = cutoutUrl
        if (result.fullBlob && result.fullBlob !== result.blob) {
          fullUrl = URL.createObjectURL(result.fullBlob)
          nextUrls.push(fullUrl)
        }

        const prevUrls = urlsByKeyRef.current.get(mediaKey)
        urlsByKeyRef.current.set(mediaKey, nextUrls)
        readyKeysRef.current.add(mediaKey)
        if (prevUrls) {
          for (const u of prevUrls) {
            if (!nextUrls.includes(u)) URL.revokeObjectURL(u)
          }
        }

        const hasSilhouette = result.mode === 'silhouette'
        const aspectRatio =
          result.width > 0 && result.height > 0 ? result.width / result.height : undefined
        setAssets((prev) => ({
          ...prev,
          [mediaKey]: {
            phase: 'ready',
            cutoutUrl,
            fullUrl,
            mode: result.mode,
            hasSilhouette,
            deferred: Boolean(result.deferred),
            coverage: result.coverage,
            qualityScore: result.qualityScore,
            width: result.width,
            height: result.height,
            aspectRatio,
            touchesEdges: result.touchesEdges,
          },
        }))
        setFailedKeys((prev) => {
          if (!prev[mediaKey]) return prev
          const next = { ...prev }
          delete next[mediaKey]
          return next
        })
        return { ok: true, hasSilhouette }
      } catch {
        if (!mountedRef.current) return { ok: false, hasSilhouette: false }
        setFailedKeys((prev) => ({ ...prev, [mediaKey]: true }))
        return { ok: false, hasSilhouette: false }
      }
    },
    []
  )

  useEffect(() => {
    const activeKeys = new Set(photos.map((p) => p.mediaKey))

    for (const existingKey of Array.from(urlsByKeyRef.current.keys())) {
      if (!activeKeys.has(existingKey)) {
        revokeUrlsForKey(existingKey)
      }
    }

    if (photos.length === 0) return

    let cancelled = false
    const uniqueKeys = Array.from(activeKeys)

    const run = async () => {
      const pendingKeys = prioritizeMuralCutoutKeys(
        uniqueKeys.filter((k) => !readyKeysRef.current.has(k))
      )
      if (pendingKeys.length === 0) return

      sessionBudgetRef.current = createCutoutSessionBudget()

      const uncachedKeys: string[] = []
      for (const mediaKey of pendingKeys) {
        if (cancelled) return
        const cached = await getCachedSubjectCutout(mediaKey)
        if (!cached) {
          uncachedKeys.push(mediaKey)
        }
      }
      if (cancelled) return

      const batchSignedUrls = new Map<string, string>()
      if (uncachedKeys.length > 1) {
        try {
          const batch = await mediaApi.requestViewUrls(uncachedKeys)
          for (const item of batch.items) {
            batchSignedUrls.set(item.media_key, item.view_url)
          }
        } catch {
          // Fallback a firma individual dentro de fetchPrivatePhotoBlob
        }
      }

      await runWithBoundedConcurrency(pendingKeys, MAX_PARALLEL_MURAL_DOWNLOADS, async (mediaKey) => {
        if (cancelled || readyKeysRef.current.has(mediaKey)) return
        await loadSingleAsset(mediaKey, false, batchSignedUrls.get(mediaKey))
      })
    }

    void run()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKeysSignature, loadSingleAsset, revokeUrlsForKey])

  const retryMediaKey = useCallback(
    (mediaKey: string) => {
      if (retryingKeys[mediaKey]) return
      setRetryingKeys((prev) => ({ ...prev, [mediaKey]: true }))
      setFailedKeys((prev) => {
        if (!prev[mediaKey]) return prev
        const next = { ...prev }
        delete next[mediaKey]
        return next
      })
      void loadSingleAsset(mediaKey, true).finally(() => {
        if (!mountedRef.current) return
        setRetryingKeys((prev) => {
          if (!prev[mediaKey]) return prev
          const next = { ...prev }
          delete next[mediaKey]
          return next
        })
      })
    },
    [loadSingleAsset, retryingKeys]
  )

  const markMediaKeyFailed = useCallback(
    (mediaKey: string) => {
      revokeUrlsForKey(mediaKey)
      setAssets((prev) => {
        if (!(mediaKey in prev)) return prev
        const next = { ...prev }
        delete next[mediaKey]
        return next
      })
      setFailedKeys((prev) => ({ ...prev, [mediaKey]: true }))
    },
    [revokeUrlsForKey]
  )

  const requestCutoutOnDemand = useCallback(
    (mediaKey: string) => {
      return loadSingleAsset(mediaKey, true, undefined, true)
    },
    [loadSingleAsset]
  )

  return {
    assets,
    failedKeys,
    retryingKeys,
    retryMediaKey,
    markMediaKeyFailed,
    requestCutoutOnDemand,
  }
}

function getForegroundPositionStyle(
  placement: PlannedYopePlacement,
  touchesEdges?: CutoutEdgeTouch | null,
  hasManualOffset = false,
  isDragging = false,
  cutoutAspectRatio?: number,
  stageAspectRatio: number = MURAL_CANVAS_ASPECT_RATIO
): {
  containerStyle: React.CSSProperties
  alignClass: string
  objectPosClass: string
} {
  const { slot } = placement
  const touchesTop = Boolean(touchesEdges?.top)
  const touchesBottom = Boolean(touchesEdges?.bottom)
  const touchesLeft = Boolean(touchesEdges?.left)
  const touchesRight = Boolean(touchesEdges?.right)
  const dragScale = isDragging ? ' scale(1.06)' : ''

  const fittedDims =
    typeof cutoutAspectRatio === 'number' && cutoutAspectRatio > 0
      ? fitSlotDimensionsToAspectRatio(
          slot.widthPct,
          slot.maxHeightPct,
          cutoutAspectRatio,
          stageAspectRatio
        )
      : { widthPct: slot.widthPct, maxHeightPct: slot.maxHeightPct }

  if (!hasManualOffset) {
    if (slot.anchor === 'top-center' && touchesTop && !touchesBottom) {
      return {
        containerStyle: {
          left: `${slot.cxPct}%`,
          top: '-1%',
          width: `${fittedDims.widthPct}%`,
          height: `${fittedDims.maxHeightPct}%`,
          zIndex: slot.zOrder,
          transform: `translateX(-50%) rotate(${slot.angleDeg}deg)${dragScale}`,
          transformOrigin: 'top center',
        },
        alignClass: 'items-start justify-center',
        objectPosClass: 'object-top',
      }
    }

    if (slot.anchor.startsWith('bottom') && touchesBottom) {
      return {
        containerStyle: {
          left: `${slot.cxPct}%`,
          bottom: '-1%',
          width: `${fittedDims.widthPct}%`,
          height: `${fittedDims.maxHeightPct}%`,
          zIndex: slot.zOrder,
          transform: `translateX(-50%) rotate(${slot.angleDeg}deg)${dragScale}`,
          transformOrigin: 'bottom center',
        },
        alignClass: 'items-end justify-center',
        objectPosClass: 'object-bottom',
      }
    }

    if (slot.anchor === 'right-edge' && touchesRight && !touchesLeft) {
      return {
        containerStyle: {
          right: '-1%',
          top: `${slot.cyPct}%`,
          width: `${fittedDims.widthPct}%`,
          height: `${fittedDims.maxHeightPct}%`,
          zIndex: slot.zOrder,
          transform: `translateY(-50%) rotate(${slot.angleDeg}deg)${dragScale}`,
          transformOrigin: 'center right',
        },
        alignClass: 'items-center justify-end',
        objectPosClass: 'object-right',
      }
    }

    if (slot.anchor === 'left-edge' && touchesLeft && !touchesRight) {
      return {
        containerStyle: {
          left: '-1%',
          top: `${slot.cyPct}%`,
          width: `${fittedDims.widthPct}%`,
          height: `${fittedDims.maxHeightPct}%`,
          zIndex: slot.zOrder,
          transform: `translateY(-50%) rotate(${slot.angleDeg}deg)${dragScale}`,
          transformOrigin: 'center left',
        },
        alignClass: 'items-center justify-start',
        objectPosClass: 'object-left',
      }
    }
  }

  return {
    containerStyle: {
      left: `${slot.cxPct}%`,
      top: `${slot.cyPct}%`,
      width: `${fittedDims.widthPct}%`,
      height: `${fittedDims.maxHeightPct}%`,
      zIndex: slot.zOrder,
      transform: `translate(-50%, -50%) rotate(${slot.angleDeg}deg)${dragScale}`,
    },
    alignClass: 'items-center justify-center',
    objectPosClass: 'object-center',
  }
}

/**
 * Vista liviana para bloques fuera de la ventana activa de virtualización (máx. 3 bloques en RAM).
 * Mantiene la altura exacta (`aspect-[9/15]`) sin retener ObjectURLs ni listeners.
 */
function MuralBlockPlaceholder({
  block,
  isFullScreen,
  stageClassName,
}: {
  block: MuralBlock
  isFullScreen: boolean
  stageClassName: string
}) {
  return (
    <div
      data-mural-block="true"
      data-mural-block-id={block.blockId}
      data-mural-block-index={block.displayIndex}
      data-mural-block-state="placeholder"
      data-mural-block-photos={block.photos.length}
      aria-label={`Bloque ${block.dateRangeLabel} (${block.photos.length} fotos)`}
      className={`relative ${stageClassName} overflow-hidden flex items-center justify-center ${
        isFullScreen ? 'bg-white/[0.02]' : 'bg-white/20'
      }`}
    >
      <div
        aria-hidden="true"
        className={`rounded-full border px-3 py-1 text-[10px] font-ui-soft ${
          isFullScreen
            ? 'border-white/10 bg-white/[0.04] text-white/40'
            : 'border-white/50 bg-white/40 text-[var(--brand-text-muted)]/60'
        }`}
      >
        {block.dateRangeLabel || `${block.photos.length} fotos`}
      </div>
    </div>
  )
}

/**
 * Vista horneada para bloques cerrados (`displayIndex >= 1`):
 * renderiza 1 solo `<img>` plano del WebP almacenado en Dexie (0 drop-shadow CSS,
 * 0 framer-motion por foto, 0 listeners de drag) y revoca su ObjectURL al desmontarse.
 */
function MuralBlockBakedView({
  storageKey,
  block,
  isFullScreen,
  stageClassName,
  onRequestEdit,
  initialBakedImageUrl,
}: {
  storageKey: string
  block: MuralBlock
  isFullScreen: boolean
  stageClassName: string
  onRequestEdit?: (blockId: string) => void
  initialBakedImageUrl?: string
}) {
  const [bakedUrl, setBakedUrl] = useState<string | null>(() => initialBakedImageUrl ?? null)
  const [isBaking, setIsBaking] = useState<boolean>(() => !initialBakedImageUrl)
  const [bakeFailed, setBakeFailed] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const ownedObjectUrlRef = useRef<string | null>(null)
  const photosRef = useRef(block.photos)
  const surface: MuralBlockSurface = isFullScreen ? 'obsidian' : 'light'

  useEffect(() => {
    photosRef.current = block.photos
  }, [block.photos])

  const revokeOwnedUrl = useCallback(() => {
    if (ownedObjectUrlRef.current) {
      URL.revokeObjectURL(ownedObjectUrlRef.current)
      ownedObjectUrlRef.current = null
    }
  }, [])

  useEffect(() => {
    if (initialBakedImageUrl && retryNonce === 0) {
      return
    }

    const controller = new AbortController()
    let cancelled = false

    const run = async () => {
      setIsBaking(true)
      setBakeFailed(false)
      try {
        const savedPrefs = await muralPrefsStore.loadPrefs(storageKey, block.blockId)
        if (cancelled) return

        const silkPalette = silkThemeStore.getPalette()
        const { record } = await bakeOrLoadMuralBlock({
          monthKey: storageKey,
          blockId: block.blockId,
          photos: photosRef.current,
          layoutPrefs: savedPrefs,
          surface,
          silkPalette,
          signal: controller.signal,
          cutoutPriority: 'low',
          useAdaptiveBudget: true,
          onPreviewReady: ({ blob }) => {
            if (cancelled) return
            const previewUrl = URL.createObjectURL(blob)
            revokeOwnedUrl()
            ownedObjectUrlRef.current = previewUrl
            setBakedUrl(previewUrl)
            setIsBaking(false)
          },
        })
        if (cancelled) return

        const nextUrl = URL.createObjectURL(record.blob)
        revokeOwnedUrl()
        ownedObjectUrlRef.current = nextUrl
        setBakedUrl(nextUrl)
        setIsBaking(false)
      } catch {
        if (cancelled || controller.signal.aborted) {
          return
        }
        setBakeFailed(true)
        setIsBaking(false)
      }
    }

    void run()

    return () => {
      cancelled = true
      controller.abort()
      revokeOwnedUrl()
    }
  }, [
    storageKey,
    block.blockId,
    block.photosSignature,
    surface,
    retryNonce,
    initialBakedImageUrl,
    revokeOwnedUrl,
  ])

  const editButtonClass = isFullScreen
    ? 'border-white/22 bg-black/45 hover:bg-black/65 text-white/95 backdrop-blur-md shadow-[0_6px_18px_rgba(0,0,0,0.4)]'
    : 'border-white/85 bg-white/82 hover:bg-white/95 text-[var(--brand-text)] backdrop-blur-md shadow-sm'

  return (
    <div
      data-mural-block="true"
      data-mural-block-id={block.blockId}
      data-mural-block-index={block.displayIndex}
      data-mural-block-state="baked"
      data-mural-block-photos={block.photos.length}
      data-mural-block-baking={isBaking ? 'true' : 'false'}
      aria-label={`Bloque ${block.dateRangeLabel} (${block.photos.length} fotos)`}
      className={`relative ${stageClassName} overflow-hidden flex items-center justify-center`}
    >
      {bakedUrl ? (
        <img
          src={bakedUrl}
          alt={`Mural ${block.dateRangeLabel}`}
          data-mural-baked-image="true"
          decoding="async"
          draggable={false}
          onError={() => {
            revokeOwnedUrl()
            setBakedUrl(null)
            setBakeFailed(true)
            setIsBaking(false)
          }}
          className="h-full w-full object-cover select-none"
        />
      ) : bakeFailed ? (
        <button
          type="button"
          onClick={() => setRetryNonce((n) => n + 1)}
          aria-label={`Reintentar cargar bloque ${block.dateRangeLabel}`}
          className="w-full h-full border-0 bg-transparent p-6 cursor-pointer flex items-center justify-center"
        >
          <MuralPhotoErrorFallback isFullScreen={isFullScreen} compact />
        </button>
      ) : (
        <div
          aria-label={`Preparando bloque ${block.dateRangeLabel}`}
          className={`h-full w-full flex flex-col items-center justify-center gap-2 animate-pulse ${
            isFullScreen ? 'bg-white/[0.04]' : 'bg-white/35'
          }`}
        >
          <span
            className={`rounded-full border px-3 py-1 text-[10px] font-ui-soft font-medium ${
              isFullScreen
                ? 'border-white/12 bg-white/[0.06] text-white/55'
                : 'border-white/70 bg-white/60 text-[var(--brand-text-muted)]'
            }`}
          >
            Preparando {block.dateRangeLabel || `${block.photos.length} fotos`}...
          </span>
        </div>
      )}

      {onRequestEdit && (
        <button
          type="button"
          data-mural-block-edit-btn="true"
          onClick={() => onRequestEdit(block.blockId)}
          aria-label={`Editar bloque ${block.dateRangeLabel}`}
          className={`absolute right-3 top-3 z-20 inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-full border text-[11px] font-ui-soft font-semibold transition-all active:scale-95 cursor-pointer ${editButtonClass}`}
        >
          <Pencil className="w-3 h-3 shrink-0" />
          <span>Editar</span>
        </button>
      )}
    </div>
  )
}

/**
 * Lienzo vivo/editable de un bloque del mural (arrastre 60fps, swap silueta/completa,
 * hitboxes reales, escala S/M/L y persistencia debounced en Dexie por `monthKey:blockId`).
 */
const MuralBlockLiveCanvas = forwardRef<
  MuralBlockLiveHandle,
  Omit<MuralBlockCanvasProps, 'renderState' | 'onRequestEdit' | 'initialBakedImageUrl'>
>(function MuralBlockLiveCanvas(
  {
    storageKey,
    block,
    isFullScreen,
    stageClassName,
    showInlineEditControls = false,
    revealReady = true,
    isClosing = false,
    suctionTarget = null,
    hasBottomShareButton = false,
    onLiveStateChange,
    onFinishEdit,
    initialFailedMediaKeys,
    initialPreviewMediaKeys,
  },
  ref
) {
  const shouldReduceMotion = useReducedMotionConfig()
  const [initialPrefs] = useState<MonthlyWallLayoutPrefs | undefined>(() =>
    muralPrefsStore.getCachedPrefs(storageKey, block.blockId)
  )
  const [shuffleSeed, setShuffleSeed] = useState(initialPrefs?.shuffleSeed ?? 0)
  const [modeOverrides, setModeOverrides] = useState<Record<string, 'silhouette' | 'full'>>(
    () => initialPrefs?.modeOverrides ?? {}
  )
  const [positionOffsets, setPositionOffsets] = useState<Record<string, YopePositionOffset>>(
    () => initialPrefs?.positionOffsets ?? {}
  )
  const [zOrderOverrides, setZOrderOverrides] = useState<Record<string, number>>(
    () => initialPrefs?.zOrderOverrides ?? {}
  )
  const [scaleOverrides, setScaleOverrides] = useState<Record<string, number>>(
    () => initialPrefs?.scaleOverrides ?? {}
  )
  const [selectedMediaKey, setSelectedMediaKey] = useState<string | null>(null)
  const [draggingMediaKey, setDraggingMediaKey] = useState<string | null>(null)
  const [fullAspectRatios, setFullAspectRatios] = useState<Record<string, number>>({})
  const [stageAspectRatio, setStageAspectRatio] = useState<number>(MURAL_CANVAS_ASPECT_RATIO)
  const [stageBounds, setStageBounds] = useState<{
    left: number
    top: number
    width: number
    height: number
  } | null>(null)

  const stageRef = useRef<HTMLDivElement>(null)
  const scaleControlRef = useRef<HTMLDivElement>(null)
  const hasLocalMutationRef = useRef(false)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragSessionRef = useRef<{
    mediaKey: string
    pointerId: number
    pointerType: string
    targetEl: HTMLButtonElement | null
    startX: number
    startY: number
    baseCxPct: number
    baseCyPct: number
    originDx: number
    originDy: number
    dragArmed: boolean
    moved: boolean
    scrollCancelled: boolean
  } | null>(null)

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  // En iOS Safari, bloquear touchmove (non-passive) cuando el drag está armado
  useEffect(() => {
    const stageEl = stageRef.current
    if (!stageEl) return

    const onTouchMove = (e: TouchEvent) => {
      const session = dragSessionRef.current
      if (!session || session.scrollCancelled) return

      if (session.dragArmed) {
        e.preventDefault()
        return
      }

      const touch = e.touches[0]
      if (!touch) return
      const dx = touch.clientX - session.startX
      const dy = touch.clientY - session.startY
      if (Math.hypot(dx, dy) >= GESTURE_DECISION_PX) {
        clearLongPressTimer()
        if (Math.abs(dy) > Math.abs(dx) * VERTICAL_SCROLL_RATIO) {
          session.scrollCancelled = true
        } else {
          session.dragArmed = true
          e.preventDefault()
        }
      }
    }

    stageEl.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => {
      stageEl.removeEventListener('touchmove', onTouchMove)
      clearLongPressTimer()
    }
  }, [])

  // Medir proporción y dimensiones reales del lienzo para alinear hitboxes, encuadre focal y succión
  useEffect(() => {
    const stageEl = stageRef.current
    if (!stageEl) return

    const updateRatio = () => {
      const rect = stageEl.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const nextRatio = Number((rect.width / rect.height).toFixed(4))
        setStageAspectRatio((prev) => (Math.abs(prev - nextRatio) > 0.01 ? nextRatio : prev))
        setStageBounds((prev) =>
          prev &&
          Math.abs(prev.left - rect.left) < 1 &&
          Math.abs(prev.top - rect.top) < 1 &&
          Math.abs(prev.width - rect.width) < 1 &&
          Math.abs(prev.height - rect.height) < 1
            ? prev
            : { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        )
      }
    }

    updateRatio()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateRatio)
    observer.observe(stageEl)
    return () => observer.disconnect()
  }, [])

  // Hidratar preferencias persistidas desde Dexie (`db.mural_wall_prefs`) por `monthKey:blockId`
  useEffect(() => {
    let cancelled = false
    hasLocalMutationRef.current = false

    void muralPrefsStore.loadPrefs(storageKey, block.blockId).then((saved) => {
      if (cancelled || hasLocalMutationRef.current) return
      if (!saved) {
        setShuffleSeed(0)
        setModeOverrides({})
        setPositionOffsets({})
        setZOrderOverrides({})
        setScaleOverrides({})
        return
      }
      setShuffleSeed(saved.shuffleSeed)
      setModeOverrides(saved.modeOverrides)
      setPositionOffsets(saved.positionOffsets ?? {})
      setZOrderOverrides(saved.zOrderOverrides ?? {})
      setScaleOverrides(saved.scaleOverrides ?? {})
    })

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        void muralPrefsStore.flushPendingSaves(storageKey, block.blockId)
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange)
    }

    return () => {
      cancelled = true
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange)
      }
      void muralPrefsStore.flushPendingSaves(storageKey, block.blockId)
    }
  }, [storageKey, block.blockId])

  // Cerrar selección de escala al tocar fuera o presionar Escape
  useEffect(() => {
    if (!selectedMediaKey) return

    const onPointerDownOutside = (e: PointerEvent) => {
      const target = e.target as Node
      if (
        scaleControlRef.current &&
        !scaleControlRef.current.contains(target) &&
        !(target instanceof Element && target.closest(`[data-cutout-key="${selectedMediaKey}"]`))
      ) {
        setSelectedMediaKey(null)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedMediaKey(null)
      }
    }

    document.addEventListener('pointerdown', onPointerDownOutside)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDownOutside)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [selectedMediaKey])

  const {
    assets,
    failedKeys,
    retryingKeys,
    retryMediaKey,
    markMediaKeyFailed,
    requestCutoutOnDemand,
  } = useBlockWallAssets(block.photos, initialFailedMediaKeys, initialPreviewMediaKeys)

  const metaInputs = useMemo<YopePhotoMetaInput[]>(() => {
    return block.photos.map((photo) => {
      const asset = assets[photo.mediaKey]
      return {
        id: photo.id,
        mediaKey: photo.mediaKey,
        hasSilhouette: asset ? asset.hasSilhouette : true,
        coverage: asset?.coverage ?? null,
        qualityScore: asset?.qualityScore ?? null,
        aspectRatio: asset?.aspectRatio ?? null,
        touchesEdges: asset?.touchesEdges ?? null,
      }
    })
  }, [block.photos, assets])

  const currentPrefs = useMemo<MonthlyWallLayoutPrefs>(
    () => ({
      shuffleSeed,
      modeOverrides,
      positionOffsets,
      zOrderOverrides,
      scaleOverrides,
    }),
    [shuffleSeed, modeOverrides, positionOffsets, zOrderOverrides, scaleOverrides]
  )

  const placements = useMemo(() => {
    return planMonthlyYopeComposition(metaInputs, currentPrefs)
  }, [metaInputs, currentPrefs])

  const photoById = useMemo(
    () => new Map(block.photos.map((p) => [p.id, p])),
    [block.photos]
  )

  const clearForegroundOverridesForKey = useCallback((mediaKey: string) => {
    setPositionOffsets((prev) => {
      if (!(mediaKey in prev)) return prev
      const next = { ...prev }
      delete next[mediaKey]
      return next
    })
    setZOrderOverrides((prev) => {
      if (!(mediaKey in prev)) return prev
      const next = { ...prev }
      delete next[mediaKey]
      return next
    })
    setScaleOverrides((prev) => {
      if (!(mediaKey in prev)) return prev
      const next = { ...prev }
      delete next[mediaKey]
      return next
    })
    setSelectedMediaKey((prev) => (prev === mediaKey ? null : prev))
  }, [])

  const elevateSilhouette = useCallback((mediaKey: string) => {
    hasLocalMutationRef.current = true
    setZOrderOverrides((prev) => {
      const maxRank = Object.values(prev).reduce((max, val) => (val > max ? val : max), 0)
      if (prev[mediaKey] === maxRank && maxRank > 0) return prev
      return {
        ...prev,
        [mediaKey]: maxRank + 1,
      }
    })
  }, [])

  const handleSetScalePreset = useCallback(
    (mediaKey: string, preset: YopeScalePreset) => {
      hasLocalMutationRef.current = true
      const nextScale = YOPE_SCALE_PRESETS[preset]
      setScaleOverrides((prev) => {
        if (nextScale === 1) {
          if (!(mediaKey in prev)) return prev
          const next = { ...prev }
          delete next[mediaKey]
          return next
        }
        return {
          ...prev,
          [mediaKey]: nextScale,
        }
      })
      elevateSilhouette(mediaKey)
    },
    [elevateSilhouette]
  )

  const handleTogglePhotoMode = (mediaKey: string, currentMode: 'silhouette' | 'full') => {
    const asset = assets[mediaKey]
    if (asset?.deferred && currentMode === 'full') {
      if (retryingKeys[mediaKey]) return
      void requestCutoutOnDemand(mediaKey).then((res) => {
        if (res.ok && res.hasSilhouette) {
          hasLocalMutationRef.current = true
          const updatedInputs = metaInputs.map((item) =>
            item.mediaKey === mediaKey ? { ...item, hasSilhouette: true } : item
          )
          const swapped = computeBalancedModeToggle({
            items: updatedInputs,
            currentPlacements: placements,
            currentOverrides: modeOverrides,
            targetMediaKey: mediaKey,
            currentMode: 'full',
          })
          setModeOverrides(swapped.modeOverrides)
          if (swapped.demotedMediaKey) {
            clearForegroundOverridesForKey(swapped.demotedMediaKey)
          }
        }
      })
      return
    }
    if (!asset?.hasSilhouette) return
    hasLocalMutationRef.current = true
    const swapped = computeBalancedModeToggle({
      items: metaInputs,
      currentPlacements: placements,
      currentOverrides: modeOverrides,
      targetMediaKey: mediaKey,
      currentMode,
    })
    setModeOverrides(swapped.modeOverrides)
    if (swapped.demotedMediaKey) {
      clearForegroundOverridesForKey(swapped.demotedMediaKey)
    }
    setSelectedMediaKey(null)
  }

  const hasManualEdits =
    Object.keys(positionOffsets).length > 0 ||
    Object.keys(modeOverrides).length > 0 ||
    Object.keys(zOrderOverrides).length > 0 ||
    Object.keys(scaleOverrides).length > 0

  useEffect(() => {
    onLiveStateChange?.({
      blockId: block.blockId,
      hasManualEdits,
      layoutPrefs: currentPrefs,
    })
  }, [block.blockId, hasManualEdits, currentPrefs, onLiveStateChange])

  useEffect(() => {
    if (!hasLocalMutationRef.current) return
    muralPrefsStore.savePrefsDebounced(storageKey, currentPrefs, { blockId: block.blockId })
  }, [storageKey, block.blockId, currentPrefs])

  const handleShuffle = useCallback(() => {
    hasLocalMutationRef.current = true
    setShuffleSeed((s) => s + 1)
    setPositionOffsets({})
    setZOrderOverrides({})
    setSelectedMediaKey(null)
  }, [])

  const handleResetManualEdits = useCallback(() => {
    hasLocalMutationRef.current = true
    setPositionOffsets({})
    setModeOverrides({})
    setZOrderOverrides({})
    setScaleOverrides({})
    setSelectedMediaKey(null)
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      shuffle: handleShuffle,
      reset: handleResetManualEdits,
      getLayoutPrefs: () => currentPrefs,
    }),
    [handleShuffle, handleResetManualEdits, currentPrefs]
  )

  const handleForegroundPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    placement: PlannedYopePlacement
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return

    clearLongPressTimer()

    const existingOffset = positionOffsets[placement.mediaKey]
    const baseCxPct = placement.slot.cxPct - (existingOffset?.dxPct ?? 0)
    const baseCyPct = placement.slot.cyPct - (existingOffset?.dyPct ?? 0)
    let originDx = existingOffset?.dxPct ?? 0
    let originDy = existingOffset?.dyPct ?? 0

    if (!existingOffset && stageRef.current) {
      const stageRect = stageRef.current.getBoundingClientRect()
      const imgEl = e.currentTarget.querySelector('img')
      const targetRect = (imgEl ?? e.currentTarget).getBoundingClientRect()
      if (stageRect.width > 0 && stageRect.height > 0 && targetRect.width > 0) {
        const visualCxPct =
          ((targetRect.left + targetRect.width / 2 - stageRect.left) / stageRect.width) * 100
        const visualCyPct =
          ((targetRect.top + targetRect.height / 2 - stageRect.top) / stageRect.height) * 100
        originDx = Math.max(4, Math.min(96, visualCxPct)) - baseCxPct
        originDy = Math.max(4, Math.min(96, visualCyPct)) - baseCyPct
      }
    }

    const isMouse = e.pointerType === 'mouse'
    const targetEl = e.currentTarget

    dragSessionRef.current = {
      mediaKey: placement.mediaKey,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      targetEl,
      startX: e.clientX,
      startY: e.clientY,
      baseCxPct,
      baseCyPct,
      originDx,
      originDy,
      dragArmed: isMouse,
      moved: false,
      scrollCancelled: false,
    }

    if (isMouse) {
      try {
        targetEl.setPointerCapture(e.pointerId)
      } catch {
        // Ignorar en entornos sin setPointerCapture
      }
      return
    }

    longPressTimerRef.current = setTimeout(() => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== e.pointerId || session.scrollCancelled) return
      session.dragArmed = true
      setDraggingMediaKey(session.mediaKey)
      setSelectedMediaKey(session.mediaKey)
      elevateSilhouette(session.mediaKey)
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(10)
        } catch {
          // Ignorar
        }
      }
      try {
        session.targetEl?.setPointerCapture(session.pointerId)
      } catch {
        // Ignorar
      }
    }, LONG_PRESS_DRAG_MS)
  }

  const handleForegroundPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const session = dragSessionRef.current
    if (!session || session.pointerId !== e.pointerId || session.scrollCancelled) return

    const dxPx = e.clientX - session.startX
    const dyPx = e.clientY - session.startY
    const distPx = Math.hypot(dxPx, dyPx)

    if (!session.dragArmed) {
      if (distPx < GESTURE_DECISION_PX) return
      clearLongPressTimer()
      if (Math.abs(dyPx) > Math.abs(dxPx) * VERTICAL_SCROLL_RATIO) {
        session.scrollCancelled = true
        return
      }
      session.dragArmed = true
      try {
        session.targetEl?.setPointerCapture(session.pointerId)
      } catch {
        // Ignorar
      }
    }

    const moveThreshold = session.pointerType === 'mouse' ? MOUSE_DRAG_THRESHOLD_PX : 2
    if (!session.moved && distPx < moveThreshold) return

    if (!session.moved) {
      session.moved = true
      hasLocalMutationRef.current = true
      setDraggingMediaKey(session.mediaKey)
      setSelectedMediaKey(session.mediaKey)
      elevateSilhouette(session.mediaKey)
    }

    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return

    const rawCx = session.baseCxPct + session.originDx + (dxPx / rect.width) * 100
    const rawCy = session.baseCyPct + session.originDy + (dyPx / rect.height) * 100
    const clampedCx = Math.max(4, Math.min(96, rawCx))
    const clampedCy = Math.max(4, Math.min(96, rawCy))
    const nextDx = clampedCx - session.baseCxPct
    const nextDy = clampedCy - session.baseCyPct

    hasLocalMutationRef.current = true
    setPositionOffsets((prev) => ({
      ...prev,
      [session.mediaKey]: { dxPct: nextDx, dyPct: nextDy },
    }))
  }

  const handleForegroundPointerEnd = (
    e: React.PointerEvent<HTMLButtonElement>,
    mediaKey: string,
    cancelled = false
  ) => {
    const session = dragSessionRef.current
    if (!session || session.pointerId !== e.pointerId) return

    clearLongPressTimer()

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // Ignorar
    }

    const wasDragged = session.moved || (session.pointerType !== 'mouse' && session.dragArmed)
    const wasScroll = session.scrollCancelled
    dragSessionRef.current = null
    setDraggingMediaKey(null)

    if (!cancelled && !wasDragged && !wasScroll) {
      handleTogglePhotoMode(mediaKey, 'silhouette')
    } else if (!cancelled && wasDragged) {
      setSelectedMediaKey(mediaKey)
    }
  }

  const revealDelayById = useMemo(
    () => computeMonthlyWallRevealDelays(placements),
    [placements]
  )

  const suctionById = useMemo(() => {
    const map = new Map<string, { x: number; y: number; delay: number; spin: number }>()
    if (!isClosing || shouldReduceMotion || !block.isLatest) return map

    const stageLeft = stageBounds?.left ?? 0
    const stageTop = stageBounds?.top ?? 0
    const stageW =
      stageBounds && stageBounds.width > 0
        ? stageBounds.width
        : typeof window !== 'undefined'
          ? window.innerWidth
          : 390
    const stageH =
      stageBounds && stageBounds.height > 0
        ? stageBounds.height
        : typeof window !== 'undefined'
          ? window.innerHeight
          : 844

    const targetX = suctionTarget?.x ?? stageLeft + stageW - 44
    const targetY = suctionTarget?.y ?? stageTop + 38

    const entries = placements.map((p) => {
      const tileX = stageLeft + (p.slot.cxPct / 100) * stageW
      const tileY = stageTop + (p.slot.cyPct / 100) * stageH
      const worldDx = targetX - tileX
      const worldDy = targetY - tileY
      const dist = Math.hypot(worldDx, worldDy)
      const rad = (-p.slot.angleDeg * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      return {
        id: p.id,
        dist,
        x: worldDx * cos - worldDy * sin,
        y: worldDx * sin + worldDy * cos,
      }
    })

    entries.sort((a, b) => a.dist - b.dist)
    entries.forEach((entry, idx) => {
      map.set(entry.id, {
        x: entry.x,
        y: entry.y,
        delay: idx * 0.032,
        spin: idx % 2 === 0 ? 18 : -18,
      })
    })

    return map
  }, [isClosing, shouldReduceMotion, block.isLatest, stageBounds, placements, suctionTarget])

  const hudStaticPillClass = isFullScreen
    ? 'border-white/22 bg-white/12 text-white backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.38)]'
    : 'border-white/85 bg-white/78 text-[var(--brand-text)] backdrop-blur-md shadow-sm'

  const bottomControlOffsetClass =
    block.isLatest && hasBottomShareButton
      ? isFullScreen
        ? 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]'
        : 'bottom-16'
      : isFullScreen
        ? 'bottom-4'
        : 'bottom-3.5'

  return (
    <div
      data-mural-block="true"
      data-mural-block-id={block.blockId}
      data-mural-block-index={block.displayIndex}
      data-mural-block-state="live"
      data-mural-block-photos={block.photos.length}
      className={`relative ${stageClassName}`}
    >
      <div
        ref={stageRef}
        className="relative w-full h-full overflow-hidden flex items-center justify-center touch-pan-y"
      >
        {placements.map((placement) => {
          const photo = photoById.get(placement.id)
          if (!photo) return null
          const asset = assets[placement.mediaKey]
          const failed = Boolean(failedKeys[placement.mediaKey])
          const isRetrying = Boolean(retryingKeys[placement.mediaKey])
          const isBackdrop = placement.renderMode === 'full'
          const canToggle = Boolean(
            asset?.phase === 'ready' && (asset.hasSilhouette || asset.deferred)
          )
          const isPreview = asset?.phase === 'preview'
          const tilePhase = failed ? 'error' : asset ? asset.phase : 'loading'
          const isTileVisible = Boolean(shouldReduceMotion) || revealReady

          if (isBackdrop) {
            const enterDelay = block.isLatest ? (revealDelayById.get(placement.id) ?? 0) : 0
            const suction = suctionById.get(placement.id)
            const isInteractive = canToggle || failed
            const slotVisualRatio =
              (placement.slot.widthPct * stageAspectRatio) /
              Math.max(1, placement.slot.maxHeightPct)
            const knownPhotoRatio =
              fullAspectRatios[placement.mediaKey] ??
              (asset && asset.mode !== 'silhouette' ? asset.aspectRatio : undefined)
            const useUpperFocal =
              typeof knownPhotoRatio === 'number'
                ? shouldUseUpperBackdropFocal(knownPhotoRatio, slotVisualRatio)
                : slotVisualRatio > 1.0

            return (
              <button
                key={placement.id}
                type="button"
                data-cutout-tile="true"
                data-cutout-key={placement.mediaKey}
                data-cutout-mode={failed ? 'error' : 'full'}
                data-cutout-phase={tilePhase}
                data-cutout-layer="backdrop"
                data-cutout-deferred={asset?.deferred ? 'true' : 'false'}
                data-backdrop-focal={useUpperFocal ? 'upper' : 'center'}
                data-cutout-delay={enterDelay.toFixed(2)}
                data-cutout-scale={placement.slot.scale}
                disabled={!isInteractive}
                onClick={() => {
                  if (failed) {
                    retryMediaKey(placement.mediaKey)
                    return
                  }
                  handleTogglePhotoMode(placement.mediaKey, 'full')
                }}
                onContextMenu={(e) => e.preventDefault()}
                aria-label={
                  failed
                    ? `Reintentar cargar foto ${photo.dateLabel}`
                    : canToggle
                      ? `Recuerdo ${photo.dateLabel} (toca para cambiar a silueta)`
                      : `Recuerdo ${photo.dateLabel}`
                }
                className={`absolute flex items-center justify-center select-none touch-pan-y [-webkit-touch-callout:none] border-0 bg-transparent p-0 transition-transform duration-500 ease-out ${
                  isInteractive ? 'cursor-pointer active:scale-[0.98]' : 'pointer-events-none'
                }`}
                style={{
                  left: `${placement.slot.cxPct}%`,
                  top: `${placement.slot.cyPct}%`,
                  width: `${placement.slot.widthPct}%`,
                  height: `${placement.slot.maxHeightPct}%`,
                  zIndex: placement.slot.zOrder,
                  transform: `translate(-50%, -50%) rotate(${placement.slot.angleDeg}deg)`,
                }}
              >
                <motion.div
                  className="w-full h-full flex items-center justify-center"
                  initial={
                    shouldReduceMotion || !block.isLatest
                      ? false
                      : { opacity: 0, scale: 0.9, x: 0, y: 28 }
                  }
                  animate={
                    isClosing && suction
                      ? {
                          opacity: 0,
                          scale: 0.05,
                          x: suction.x,
                          y: suction.y,
                          rotate: suction.spin,
                        }
                      : isTileVisible
                        ? { opacity: 1, scale: 1, x: 0, y: 0, rotate: 0 }
                        : { opacity: 0, scale: 0.9, x: 0, y: 28, rotate: 0 }
                  }
                  transition={
                    isClosing && suction
                      ? {
                          duration: 0.34,
                          delay: suction.delay,
                          ease: [0.55, 0, 1, 0.45],
                        }
                      : {
                          duration: shouldReduceMotion || !block.isLatest ? 0 : 0.56,
                          delay: shouldReduceMotion || !block.isLatest ? 0 : enterDelay,
                          ease: [0.22, 1, 0.36, 1],
                        }
                  }
                >
                  {!asset && !failed ? (
                    <div
                      data-cutout-placeholder="true"
                      aria-label="Preparando foto"
                      className={`w-full h-full rounded-[3px] border backdrop-blur-xs animate-pulse ${
                        isFullScreen
                          ? 'bg-white/10 border-white/12'
                          : 'bg-white/40 border-white/60'
                      }`}
                    />
                  ) : failed || !asset ? (
                    <MuralPhotoErrorFallback
                      isFullScreen={isFullScreen}
                      isRetrying={isRetrying}
                    />
                  ) : (
                    <img
                      src={asset.fullUrl}
                      alt={`Recuerdo ${photo.dateLabel}`}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      onLoad={(e) => {
                        const { naturalWidth, naturalHeight } = e.currentTarget
                        if (naturalWidth > 0 && naturalHeight > 0) {
                          const ratio = Number((naturalWidth / naturalHeight).toFixed(4))
                          setFullAspectRatios((prev) =>
                            prev[placement.mediaKey] === ratio
                              ? prev
                              : { ...prev, [placement.mediaKey]: ratio }
                          )
                        }
                      }}
                      onError={() => markMediaKeyFailed(placement.mediaKey)}
                      className={`w-full h-full object-cover ${
                        useUpperFocal ? 'object-[50%_22%]' : 'object-center'
                      } rounded-[3px] select-none shadow-[0_6px_18px_rgba(15,23,42,0.22)] transition-opacity duration-300`}
                    />
                  )}
                </motion.div>
              </button>
            )
          }

          const fgEnterDelay = block.isLatest ? (revealDelayById.get(placement.id) ?? 0) : 0
          const fgSuction = suctionById.get(placement.id)

          const hasManualOffset = Boolean(positionOffsets[placement.mediaKey])
          const isDraggingThis = draggingMediaKey === placement.mediaKey
          const isSelectedThis = selectedMediaKey === placement.mediaKey
          const readyCutoutAspect = asset?.phase === 'ready' ? asset.aspectRatio : undefined
          const { containerStyle, alignClass, objectPosClass } = getForegroundPositionStyle(
            placement,
            asset?.touchesEdges,
            hasManualOffset,
            isDraggingThis,
            readyCutoutAspect,
            stageAspectRatio
          )
          const isFgInteractive = canToggle || failed

          return (
            <button
              key={placement.id}
              type="button"
              data-cutout-tile="true"
              data-cutout-key={placement.mediaKey}
              data-cutout-mode={
                failed ? 'error' : isPreview ? 'preview' : asset ? asset.mode : 'loading'
              }
              data-cutout-phase={tilePhase}
              data-cutout-layer="foreground"
              data-cutout-hitbox-fitted={readyCutoutAspect ? 'true' : 'false'}
              data-cutout-delay={fgEnterDelay.toFixed(2)}
              data-cutout-scale={placement.slot.scale}
              data-cutout-size={getScalePresetLabel(scaleOverrides[placement.mediaKey])}
              data-cutout-active={isDraggingThis ? 'true' : 'false'}
              data-cutout-selected={isSelectedThis ? 'true' : 'false'}
              disabled={!isFgInteractive}
              onClick={failed ? () => retryMediaKey(placement.mediaKey) : undefined}
              onPointerDown={
                failed ? undefined : (e) => handleForegroundPointerDown(e, placement)
              }
              onPointerMove={failed ? undefined : handleForegroundPointerMove}
              onPointerUp={
                failed
                  ? undefined
                  : (e) => handleForegroundPointerEnd(e, placement.mediaKey, false)
              }
              onPointerCancel={
                failed
                  ? undefined
                  : (e) => handleForegroundPointerEnd(e, placement.mediaKey, true)
              }
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  if (failed) {
                    retryMediaKey(placement.mediaKey)
                  } else {
                    handleTogglePhotoMode(placement.mediaKey, 'silhouette')
                  }
                }
              }}
              aria-label={
                failed
                  ? `Reintentar cargar foto ${photo.dateLabel}`
                  : canToggle
                    ? `Silueta ${photo.dateLabel} (arrastra para mover o toca para ver foto completa)`
                    : `Recuerdo ${photo.dateLabel}`
              }
              className={`absolute flex ${alignClass} select-none [-webkit-touch-callout:none] border-0 bg-transparent p-0 ${
                failed
                  ? 'touch-pan-y cursor-pointer'
                  : isDraggingThis
                    ? 'touch-none cursor-grabbing'
                    : canToggle
                      ? 'touch-pan-y cursor-grab transition-transform duration-300 ease-out'
                      : 'touch-pan-y pointer-events-none'
              }`}
              style={{
                ...containerStyle,
                zIndex: isDraggingThis ? 38 : containerStyle.zIndex,
              }}
            >
              <motion.div
                className={`w-full h-full flex ${alignClass}`}
                initial={
                  shouldReduceMotion || !block.isLatest
                    ? false
                    : { opacity: 0, scale: 0.88, x: 0, y: -18 }
                }
                animate={
                  isClosing && fgSuction
                    ? {
                        opacity: 0,
                        scale: 0.05,
                        x: fgSuction.x,
                        y: fgSuction.y,
                        rotate: fgSuction.spin,
                      }
                    : isTileVisible
                      ? { opacity: 1, scale: 1, x: 0, y: 0, rotate: 0 }
                      : { opacity: 0, scale: 0.88, x: 0, y: -18, rotate: 0 }
                }
                transition={
                  isClosing && fgSuction
                    ? {
                        duration: 0.34,
                        delay: fgSuction.delay,
                        ease: [0.55, 0, 1, 0.45],
                      }
                    : shouldReduceMotion || !block.isLatest
                      ? { duration: 0 }
                      : {
                          type: 'spring',
                          stiffness: 205,
                          damping: 24,
                          mass: 0.9,
                          delay: fgEnterDelay,
                        }
                }
              >
                {!asset && !failed ? (
                  <div
                    data-cutout-placeholder="true"
                    aria-label="Preparando recorte"
                    className={`w-[70%] h-[74%] rounded-2xl border backdrop-blur-xs animate-pulse shadow-sm ${
                      isFullScreen
                        ? 'bg-white/10 border-white/15'
                        : 'bg-white/35 border-white/60'
                    }`}
                  />
                ) : failed || !asset ? (
                  <MuralPhotoErrorFallback
                    isFullScreen={isFullScreen}
                    isRetrying={isRetrying}
                    compact
                  />
                ) : isPreview ? (
                  <img
                    src={asset.fullUrl}
                    alt={`Recuerdo ${photo.dateLabel}`}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    onError={() => markMediaKeyFailed(placement.mediaKey)}
                    className={`w-[78%] h-[82%] object-cover ${objectPosClass} rounded-2xl border border-white/25 opacity-95 select-none shadow-[0_8px_20px_rgba(15,23,42,0.28)] transition-all duration-300 ease-out`}
                  />
                ) : (
                  <img
                    src={asset.cutoutUrl}
                    alt={`Recuerdo ${photo.dateLabel}`}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    onError={() => markMediaKeyFailed(placement.mediaKey)}
                    className={`w-full h-full object-contain ${objectPosClass} select-none transition-[filter,opacity] duration-250 ease-out`}
                    style={{
                      filter:
                        isDraggingThis || isSelectedThis
                          ? SILHOUETTE_ACTIVE_FILTER
                          : SILHOUETTE_DEPTH_FILTER,
                    }}
                  />
                )}
              </motion.div>
            </button>
          )
        })}

        {block.isLatest && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 z-[35] bg-gradient-to-b from-slate-950/45 via-slate-950/15 to-transparent ${
              isFullScreen ? 'h-28' : 'h-20'
            }`}
          />
        )}
      </div>

      {/* Controles inline discretos para un bloque antiguo descongelado ("Editar" -> "Listo") */}
      {showInlineEditControls && onFinishEdit && (
        <div
          data-mural-block-edit-bar="true"
          className="absolute right-3 top-3 z-40 inline-flex items-center gap-1"
        >
          {block.photos.length >= 2 && (
            <div
              className={`inline-flex items-center gap-0.5 p-0.5 rounded-full border ${hudStaticPillClass}`}
            >
              {hasManualEdits && (
                <button
                  type="button"
                  onClick={handleResetManualEdits}
                  aria-label={`Restablecer posiciones del bloque ${block.dateRangeLabel}`}
                  title="Restablecer posiciones y recortes"
                  className={`inline-flex items-center justify-center w-7 h-7 rounded-full transition-all active:scale-95 cursor-pointer ${
                    isFullScreen
                      ? 'text-white/80 hover:bg-white/15 hover:text-white'
                      : 'text-[var(--brand-text-muted)] hover:bg-white/90 hover:text-[var(--brand-text)]'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleShuffle}
                aria-label={`Reordenar bloque ${block.dateRangeLabel}`}
                title="Reordenar composición del bloque"
                className={`inline-flex items-center justify-center w-7 h-7 rounded-full transition-all active:scale-95 cursor-pointer ${
                  isFullScreen
                    ? 'text-white hover:bg-white/15'
                    : 'text-[var(--brand-magenta)] hover:bg-white/90'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            data-mural-block-done-btn="true"
            onClick={() => {
              void muralPrefsStore.flushPendingSaves(storageKey, block.blockId)
              onFinishEdit(block.blockId)
            }}
            aria-label={`Terminar edición del bloque ${block.dateRangeLabel}`}
            className={`inline-flex items-center gap-1 min-h-[32px] px-3 py-1 rounded-full border text-[11px] font-ui-soft font-semibold transition-all active:scale-95 cursor-pointer ${
              isFullScreen
                ? 'border-white/30 bg-white text-slate-950 shadow-[0_6px_18px_rgba(0,0,0,0.4)]'
                : 'border-white bg-[var(--brand-magenta)] text-white shadow-sm'
            }`}
          >
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>Listo</span>
          </button>
        </div>
      )}

      {/* Aviso efímero durante arrastre o control discreto de escala (S / M / L) */}
      {draggingMediaKey ? (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-40 rounded-full border px-3 py-1 text-[11px] font-ui-soft font-semibold ${bottomControlOffsetClass} ${hudStaticPillClass}`}
        >
          Suelta para fijar
        </div>
      ) : (
        selectedMediaKey &&
        placements.some(
          (p) => p.mediaKey === selectedMediaKey && p.renderMode === 'silhouette'
        ) && (
          <div
            ref={scaleControlRef}
            data-yope-scale-control="true"
            role="group"
            aria-label="Tamaño de silueta seleccionada"
            className={`absolute left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-1 rounded-full border px-2 py-1 ${bottomControlOffsetClass} ${hudStaticPillClass}`}
          >
            <span
              className={`pl-1.5 pr-0.5 text-[10px] font-ui-soft font-semibold ${
                isFullScreen ? 'text-white/75' : 'text-[var(--brand-text-muted)]'
              }`}
            >
              Tamaño
            </span>
            {(['S', 'M', 'L'] as const).map((preset) => {
              const isActive = getScalePresetLabel(scaleOverrides[selectedMediaKey]) === preset
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={isActive}
                  aria-label={`Escala ${preset}`}
                  onClick={() => handleSetScalePreset(selectedMediaKey, preset)}
                  className={`inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-full text-[11px] font-brand-tagline font-bold transition-all active:scale-95 cursor-pointer ${
                    isActive
                      ? isFullScreen
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'bg-[var(--brand-magenta)] text-white shadow-xs'
                      : isFullScreen
                        ? 'text-white/80 hover:bg-white/15'
                        : 'text-[var(--brand-text)] hover:bg-white/90'
                  }`}
                >
                  {preset}
                </button>
              )
            })}
            <button
              type="button"
              onClick={() => setSelectedMediaKey(null)}
              aria-label="Cerrar control de tamaño"
              className={`inline-flex items-center justify-center w-6 h-6 rounded-full transition-colors cursor-pointer ${
                isFullScreen
                  ? 'text-white/65 hover:bg-white/15 hover:text-white'
                  : 'text-[var(--brand-text-muted)] hover:bg-white/90 hover:text-[var(--brand-text)]'
              }`}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )
      )}
    </div>
  )
})

export const MuralBlockCanvas = forwardRef<MuralBlockLiveHandle, MuralBlockCanvasProps>(
  function MuralBlockCanvas(props, ref) {
    const { renderState, block, isFullScreen, stageClassName } = props

    if (renderState === 'placeholder') {
      return (
        <MuralBlockPlaceholder
          block={block}
          isFullScreen={isFullScreen}
          stageClassName={stageClassName}
        />
      )
    }

    if (renderState === 'baked') {
      return (
        <MuralBlockBakedView
          storageKey={props.storageKey}
          block={block}
          isFullScreen={isFullScreen}
          stageClassName={stageClassName}
          onRequestEdit={props.onRequestEdit}
          initialBakedImageUrl={props.initialBakedImageUrl}
        />
      )
    }

    return <MuralBlockLiveCanvas ref={ref} {...props} />
  }
)
