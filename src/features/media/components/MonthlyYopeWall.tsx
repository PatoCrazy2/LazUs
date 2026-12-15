import { motion, useReducedMotionConfig } from 'framer-motion'
import {
  Camera,
  Check,
  ChevronDown,
  ImageOff,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Share,
  Shuffle,
  X,
} from 'lucide-react'
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ActivityCategory, MonthlyCollageLockInfo } from '../../../../shared'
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
import {
  DEFAULT_MURAL_BLOCK_ID,
  muralPrefsStore,
} from '../store/mural-prefs.store'
import { shouldUseUpperBackdropFocal } from '../utils/collage-stickers'
import {
  MAX_MONTHLY_COLLAGE_PHOTOS,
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

export interface MonthlyYopePhotoItem {
  id: string
  mediaKey: string
  dateLabel: string
}

export interface MonthlyWallMonthOption {
  monthKey: string
  label: string
  shortLabel: string
  isUnlocked: boolean
}

export interface MonthlyYopeWallProps {
  monthKey?: string
  blockId?: string
  monthTitle: string
  stampTop: string
  stampBottom: string
  photos: MonthlyYopePhotoItem[]
  categories?: ActivityCategory[]
  activitiesCount: number
  photosCount: number
  isUnlocked: boolean
  lockInfo?: MonthlyCollageLockInfo | null
  monthOptions?: MonthlyWallMonthOption[]
  onSelectMonth?: (monthKey: string) => void
  isFullScreen?: boolean
  onCloseFullScreen?: () => void
  revealReady?: boolean
  isClosing?: boolean
  suctionTarget?: { x: number; y: number } | null
  isExporting?: boolean
  onExportPng?: (layoutPrefs?: MonthlyWallLayoutPrefs) => Promise<void>
  isUploadingPhoto?: boolean
  onUploadPhoto?: (file: File) => Promise<void>
  /** Solo para pruebas/SSR: marca claves inicialmente fallidas para verificar el estado de error y reintento */
  initialFailedMediaKeys?: string[]
  /** Solo para pruebas/SSR: marca claves en fase preview (foto original descargada antes de terminar ONNX) */
  initialPreviewMediaKeys?: string[]
}

// Caché ligera en memoria (10 min < 15 min TTL R2) para las miniaturas lazy de la grilla (>14 fotos)
const lazyGridUrlCache = new Map<string, { url: string; expiresAt: number }>()
const LAZY_GRID_TTL_MS = 10 * 60 * 1000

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

function LazyMuralGridTile({
  photo,
  preloadedUrl,
  isFullScreen,
}: {
  photo: MonthlyYopePhotoItem
  preloadedUrl?: string
  isFullScreen: boolean
}) {
  const tileRef = useRef<HTMLDivElement | null>(null)
  const [ignorePreloaded, setIgnorePreloaded] = useState(false)
  const effectivePreloadedUrl = ignorePreloaded ? undefined : preloadedUrl
  const [isInView, setIsInView] = useState(Boolean(effectivePreloadedUrl))
  const [signedUrl, setSignedUrl] = useState<string | null>(() => {
    if (effectivePreloadedUrl) return effectivePreloadedUrl
    const cached = lazyGridUrlCache.get(photo.mediaKey)
    return cached && cached.expiresAt > Date.now() ? cached.url : null
  })
  const [failed, setFailed] = useState(false)
  const [isRetrying, setIsRetrying] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)

  useEffect(() => {
    if (effectivePreloadedUrl) return
    const el = tileRef.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsInView(true)
          observer.disconnect()
        }
      },
      { rootMargin: '200px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [effectivePreloadedUrl])

  useEffect(() => {
    if (effectivePreloadedUrl || signedUrl || !isInView) return

    let cancelled = false
    const cached = retryNonce === 0 ? lazyGridUrlCache.get(photo.mediaKey) : undefined
    const fetchUrl =
      cached && cached.expiresAt > Date.now()
        ? Promise.resolve(cached.url)
        : mediaApi.requestViewUrl(photo.mediaKey).then((res) => {
            lazyGridUrlCache.set(photo.mediaKey, {
              url: res.view_url,
              expiresAt: Date.now() + LAZY_GRID_TTL_MS,
            })
            return res.view_url
          })

    void fetchUrl
      .then((url) => {
        if (!cancelled) {
          setSignedUrl(url)
          setFailed(false)
          setIsRetrying(false)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true)
          setIsRetrying(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [isInView, photo.mediaKey, effectivePreloadedUrl, signedUrl, retryNonce])

  const handleRetry = () => {
    lazyGridUrlCache.delete(photo.mediaKey)
    setIgnorePreloaded(true)
    setSignedUrl(null)
    setFailed(false)
    setIsRetrying(true)
    setIsInView(true)
    setRetryNonce((n) => n + 1)
  }

  const resolvedSrc = effectivePreloadedUrl ?? signedUrl

  return (
    <div
      ref={tileRef}
      data-mural-grid-tile="true"
      className={`relative aspect-square overflow-hidden rounded-xl border ${
        isFullScreen
          ? 'border-white/15 bg-white/[0.06]'
          : 'border-white/75 bg-white/45'
      }`}
    >
      {resolvedSrc ? (
        <img
          src={resolvedSrc}
          alt={`Recuerdo ${photo.dateLabel}`}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => {
            lazyGridUrlCache.delete(photo.mediaKey)
            setIgnorePreloaded(true)
            setSignedUrl(null)
            setFailed(true)
            setIsRetrying(false)
          }}
          className="h-full w-full object-cover select-none"
        />
      ) : failed ? (
        <button
          type="button"
          onClick={handleRetry}
          aria-label={`Reintentar cargar foto ${photo.dateLabel}`}
          className="w-full h-full border-0 bg-transparent p-0 cursor-pointer"
        >
          <MuralPhotoErrorFallback isFullScreen={isFullScreen} isRetrying={isRetrying} compact />
        </button>
      ) : (
        <div
          aria-label="Cargando foto del mes"
          className={`h-full w-full animate-pulse ${
            isFullScreen ? 'bg-white/10' : 'bg-white/50'
          }`}
        />
      )}
      <span className="pointer-events-none absolute bottom-1 left-1 rounded-full bg-black/45 px-1.5 py-0.5 text-[9px] font-ui-soft font-medium text-white/90 backdrop-blur-xs">
        {photo.dateLabel}
      </span>
    </div>
  )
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

/**
 * Sombra natural suave para siluetas recortadas flotando sobre el tapiz Yope
 * (sin contorno blanco artificial).
 */
const SILHOUETTE_DEPTH_FILTER = 'drop-shadow(0 8px 16px rgba(15, 23, 42, 0.30))'
const SILHOUETTE_ACTIVE_FILTER =
  'drop-shadow(0 0 6px rgba(255, 255, 255, 0.85)) drop-shadow(0 0 14px rgba(255, 255, 255, 0.45)) drop-shadow(0 12px 22px rgba(15, 23, 42, 0.30))'

/**
 * Resuelve los recortes visibles del mural de forma progresiva:
 * - Lee primero desde Dexie (instantáneo).
 * - Descarga en paralelo acotado (concurrencia = 3) y muestra la foto original ('preview')
 *   apenas llega, mientras la inferencia ONNX corre en cola secuencial (= 1) en segundo plano.
 * - Permite reintento puntual por foto sin revocar ObjectURLs sanos y limpia todo al desmontar.
 */
function useMonthlyWallAssets(
  photos: MonthlyYopePhotoItem[],
  initialFailedMediaKeys?: string[],
  initialPreviewMediaKeys?: string[]
) {
  const mediaKeysSignature = photos.map((p) => p.mediaKey).join('|')
  const [assets, setAssets] = useState<Record<string, ResolvedPhotoAsset>>(() => {
    if (!initialPreviewMediaKeys || initialPreviewMediaKeys.length === 0) return {}
    return Object.fromEntries(
      initialPreviewMediaKeys.map((k) => [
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
    return Object.fromEntries(initialFailedMediaKeys.map((k) => [k, true]))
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
              // No degradar si ya se resolvió la silueta final
              if (prev[mediaKey]?.phase === 'ready') return prev
              return {
                ...prev,
                [mediaKey]: {
                  phase: 'preview',
                  cutoutUrl: previewUrl,
                  fullUrl: previewUrl,
                  mode: 'organic_fallback',
                  // Mantener hasSilhouette: true durante preview evita saltos de slot antes del recorte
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

    // Limpiar ObjectURLs de claves que ya no pertenecen a este mes/lista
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

      // Pre-firmar en un solo lote (POST /api/media/view-urls) todas las claves no cacheadas en Dexie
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
          // Si falla el lote, cada foto hará fallback a firma individual para no bloquear a las demás
        }
      }

      // Descarga paralela acotada (concurrencia = 3); ONNX sigue estrictamente secuencial (= 1)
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

const LONG_PRESS_DRAG_MS = 110
const GESTURE_DECISION_PX = 6
const VERTICAL_SCROLL_RATIO = 1.4
const MOUSE_DRAG_THRESHOLD_PX = 6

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
  maskPosition: string
} {
  const { slot } = placement
  const touchesTop = Boolean(touchesEdges?.top)
  const touchesBottom = Boolean(touchesEdges?.bottom)
  const touchesLeft = Boolean(touchesEdges?.left)
  const touchesRight = Boolean(touchesEdges?.right)
  const dragScale = isDragging ? ' scale(1.06)' : ''

  // Ajustar hitbox real del <button> a la proporción real del recorte PNG en el lienzo actual
  const fittedDims =
    typeof cutoutAspectRatio === 'number' && cutoutAspectRatio > 0
      ? fitSlotDimensionsToAspectRatio(
          slot.widthPct,
          slot.maxHeightPct,
          cutoutAspectRatio,
          stageAspectRatio
        )
      : { widthPct: slot.widthPct, maxHeightPct: slot.maxHeightPct }

  // Si el usuario arrastró manualmente esta silueta, respetar exactamente su (cxPct, cyPct)
  if (!hasManualOffset) {
    // Anclaje directo al borde superior si una silueta cortada arriba llega a foreground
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
        maskPosition: 'top center',
      }
    }

    // Anclaje directo al borde inferior para retratos cortados a la cintura (cero cortes flotando)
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
        maskPosition: 'bottom center',
      }
    }

    // Anclaje lateral derecho (ej. mano o taza entrando desde el borde derecho)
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
        maskPosition: 'center right',
      }
    }

    // Anclaje lateral izquierdo (ej. objeto entrando desde el borde izquierdo)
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
        maskPosition: 'center left',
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
    maskPosition: 'center',
  }
}

export function MonthlyYopeWall({
  monthKey,
  blockId = DEFAULT_MURAL_BLOCK_ID,
  monthTitle,
  stampTop,
  stampBottom,
  photos,
  activitiesCount,
  photosCount,
  isUnlocked,
  monthOptions = [],
  onSelectMonth,
  isFullScreen = false,
  onCloseFullScreen,
  revealReady = true,
  isClosing = false,
  suctionTarget = null,
  isExporting = false,
  onExportPng,
  isUploadingPhoto = false,
  onUploadPhoto,
  initialFailedMediaKeys,
  initialPreviewMediaKeys,
}: MonthlyYopeWallProps) {
  const shouldReduceMotion = useReducedMotionConfig()
  const [hasPaintedMount, setHasPaintedMount] = useState<boolean>(() => Boolean(shouldReduceMotion))

  // Único reveal gate interno: arranca en false en montaje y se activa tras montaje + pintado,
  // neutralizando `AnimatePresence initial={false}` sin depender de que la query ya esté lista.
  useEffect(() => {
    if (shouldReduceMotion) {
      return
    }
    let raf1 = 0
    let raf2 = 0
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setHasPaintedMount(true)
      })
    })
    return () => {
      if (raf1) cancelAnimationFrame(raf1)
      if (raf2) cancelAnimationFrame(raf2)
    }
  }, [shouldReduceMotion])

  const effectiveRevealReady = Boolean(shouldReduceMotion) || (revealReady && hasPaintedMount)
  const storageKey = monthKey ?? `${stampTop}-${stampBottom}`
  const [initialPrefs] = useState<MonthlyWallLayoutPrefs | undefined>(() =>
    muralPrefsStore.getCachedPrefs(storageKey, blockId)
  )
  // Protección de memoria iOS Safari: collage 9:16 y SubjectCutoutProvider procesan como máximo las 14 más recientes
  const visiblePhotos = useMemo(() => photos.slice(0, MAX_MONTHLY_COLLAGE_PHOTOS), [photos])
  const hasOverflowGrid = photos.length > MAX_MONTHLY_COLLAGE_PHOTOS
  const effectivePhotosCount = Math.max(photosCount, photos.length)
  const isExportUnlocked = isUnlocked || effectivePhotosCount >= 2
  const addPhotoInputRef = useRef<HTMLInputElement | null>(null)

  const handleAddPhotoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !onUploadPhoto) return
    await onUploadPhoto(file)
  }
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
  const [isMonthMenuOpen, setIsMonthMenuOpen] = useState(false)
  const [isProgressOpen, setIsProgressOpen] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const hudRef = useRef<HTMLDivElement>(null)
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

  // En iOS Safari, bloquear touchmove (non-passive) cuando el drag está armado (o cuando
  // el primer gesto es horizontal/diagonal) garantiza arrastre 0ms y scroll vertical libre.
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

  // Medir proporción real del lienzo para que los hitboxes y el encuadre focal coincidan con cualquier pantalla
  useEffect(() => {
    const stageEl = stageRef.current
    if (!stageEl) return

    const updateRatio = () => {
      const rect = stageEl.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const nextRatio = Number((rect.width / rect.height).toFixed(4))
        setStageAspectRatio((prev) => (Math.abs(prev - nextRatio) > 0.01 ? nextRatio : prev))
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

    void muralPrefsStore.loadPrefs(storageKey, blockId).then((saved) => {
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
        void muralPrefsStore.flushPendingSaves(storageKey, blockId)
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
      void muralPrefsStore.flushPendingSaves(storageKey, blockId)
    }
  }, [storageKey, blockId])

  // Cerrar popovers del HUD o selección de escala al tocar fuera o presionar Escape
  useEffect(() => {
    if (!isMonthMenuOpen && !isProgressOpen && !selectedMediaKey) return

    const onPointerDownOutside = (e: PointerEvent) => {
      const target = e.target as Node
      if (hudRef.current && !hudRef.current.contains(target)) {
        setIsMonthMenuOpen(false)
        setIsProgressOpen(false)
      }
      if (
        selectedMediaKey &&
        scaleControlRef.current &&
        !scaleControlRef.current.contains(target) &&
        !(target instanceof Element && target.closest(`[data-cutout-key="${selectedMediaKey}"]`))
      ) {
        setSelectedMediaKey(null)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMonthMenuOpen(false)
        setIsProgressOpen(false)
        setSelectedMediaKey(null)
      }
    }

    document.addEventListener('pointerdown', onPointerDownOutside)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDownOutside)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isMonthMenuOpen, isProgressOpen, selectedMediaKey])

  const {
    assets,
    failedKeys,
    retryingKeys,
    retryMediaKey,
    markMediaKeyFailed,
    requestCutoutOnDemand,
  } = useMonthlyWallAssets(
    visiblePhotos,
    initialFailedMediaKeys,
    initialPreviewMediaKeys
  )

  const metaInputs = useMemo<YopePhotoMetaInput[]>(() => {
    return visiblePhotos.map((photo) => {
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
  }, [visiblePhotos, assets])

  const placements = useMemo(() => {
    return planMonthlyYopeComposition(metaInputs, {
      shuffleSeed,
      modeOverrides,
      positionOffsets,
      zOrderOverrides,
      scaleOverrides,
    })
  }, [metaInputs, shuffleSeed, modeOverrides, positionOffsets, zOrderOverrides, scaleOverrides])

  const photoById = useMemo(
    () => new Map(visiblePhotos.map((p) => [p.id, p])),
    [visiblePhotos]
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
    if (!hasLocalMutationRef.current) return
    muralPrefsStore.savePrefsDebounced(
      storageKey,
      {
        shuffleSeed,
        modeOverrides,
        positionOffsets,
        zOrderOverrides,
        scaleOverrides,
      },
      { blockId }
    )
  }, [storageKey, blockId, shuffleSeed, modeOverrides, positionOffsets, zOrderOverrides, scaleOverrides])

  const handleShuffle = () => {
    hasLocalMutationRef.current = true
    setShuffleSeed((s) => s + 1)
    setPositionOffsets({})
    setZOrderOverrides({})
    setSelectedMediaKey(null)
  }

  const handleResetManualEdits = () => {
    hasLocalMutationRef.current = true
    setPositionOffsets({})
    setModeOverrides({})
    setZOrderOverrides({})
    setScaleOverrides({})
    setSelectedMediaKey(null)
  }

  const handleForegroundPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    placement: PlannedYopePlacement
  ) => {
    // Solo botón primario en mouse (o cualquier toque)
    if (e.pointerType === 'mouse' && e.button !== 0) return

    clearLongPressTimer()

    const existingOffset = positionOffsets[placement.mediaKey]
    const baseCxPct = placement.slot.cxPct - (existingOffset?.dxPct ?? 0)
    const baseCyPct = placement.slot.cyPct - (existingOffset?.dyPct ?? 0)
    let originDx = existingOffset?.dxPct ?? 0
    let originDy = existingOffset?.dyPct ?? 0

    // Evitar salto al iniciar el primer arrastre de una silueta anclada a un borde:
    // medir el centro visual real actual de la imagen respecto al lienzo.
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
        // Ignorar en entornos sin soporte de setPointerCapture
      }
      return
    }

    // En táctil (iOS/Android): armar arrastre tras long-press breve para nunca interferir con scroll vertical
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
          // Ignorar si el navegador bloquea vibración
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

    // Decisión direccional instantánea: swipe vertical rápido cede al scroll;
    // movimiento horizontal o diagonal arma el arrastre al instante (0ms).
    if (!session.dragArmed) {
      if (distPx < GESTURE_DECISION_PX) {
        return
      }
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
    if (!session.moved && distPx < moveThreshold) {
      return
    }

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

    // Nunca disparar toggle ante pointercancel, scroll o arrastre previo
    if (!cancelled && !wasDragged && !wasScroll) {
      handleTogglePhotoMode(mediaKey, 'silhouette')
    } else if (!cancelled && wasDragged) {
      setSelectedMediaKey(mediaKey)
    }
  }

  const stageSizeClass = isFullScreen
    ? hasOverflowGrid
      ? 'h-[100dvh] w-full shrink-0'
      : 'h-full w-full'
    : visiblePhotos.length === 0
      ? 'min-h-[300px] w-[calc(100%+2.5rem)]'
      : visiblePhotos.length <= 3
        ? 'min-h-[420px] sm:min-h-[480px] w-[calc(100%+2.5rem)]'
        : 'aspect-[9/15] w-[calc(100%+2.5rem)]'

  const photosNeeded = Math.max(0, 2 - effectivePhotosCount)
  const progressPct = Math.min(100, Math.max(12, Math.round((Math.min(2, effectivePhotosCount) / 2) * 100)))

  const subtitle =
    activitiesCount > 0 || effectivePhotosCount > 0
      ? `${activitiesCount} ${activitiesCount === 1 ? 'recuerdo' : 'recuerdos'} · ${effectivePhotosCount} ${
          effectivePhotosCount === 1 ? 'foto' : 'fotos'
        }`
      : 'Guardando sus recuerdos del mes'

  const remainingLabel =
    photosNeeded === 1
      ? 'Sube 1 foto más (reto o momento) para descargar y compartir tu póster 9:16'
      : 'Sube 2 fotos este mes (retos o momentos) para descargar y compartir tu póster 9:16'

  const canSwitchMonth = monthOptions.length > 1 && Boolean(onSelectMonth)
  const activeShortMonth = `${stampTop} ${stampBottom}`
  const compactRemaining = `${Math.min(2, effectivePhotosCount)}/2 fotos`

  // Orden de aparición: tapiz de abajo hacia arriba (mayor cyPct primero) y luego siluetas de arriba hacia abajo (menor cyPct primero)
  const revealDelayById = useMemo(
    () => computeMonthlyWallRevealDelays(placements),
    [placements]
  )

  // Vector y orden de succión foto por foto hacia la posición exacta del botón LazUs al cerrar
  const suctionById = useMemo(() => {
    const map = new Map<string, { x: number; y: number; delay: number; spin: number }>()
    if (!isClosing || shouldReduceMotion) return map

    const stageRect = stageRef.current?.getBoundingClientRect()
    const stageLeft = stageRect?.left ?? 0
    const stageTop = stageRect?.top ?? 0
    const stageW =
      stageRect && stageRect.width > 0
        ? stageRect.width
        : typeof window !== 'undefined'
          ? window.innerWidth
          : 390
    const stageH =
      stageRect && stageRect.height > 0
        ? stageRect.height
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

    // Las fotos más cercanas al botón entran primero y arrastran a las demás casi una por una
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
  }, [isClosing, shouldReduceMotion, placements, suctionTarget])

  // Estilos Liquid Glass adaptados a Seda Obsidiana (full-screen) vs superficie clara
  const hudPillClass = isFullScreen
    ? 'border-white/22 bg-white/12 hover:bg-white/20 text-white backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.38)]'
    : 'border-white/85 bg-white/78 hover:bg-white/92 text-[var(--brand-text)] backdrop-blur-md shadow-sm'
  const hudStaticPillClass = isFullScreen
    ? 'border-white/22 bg-white/12 text-white backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.38)]'
    : 'border-white/85 bg-white/78 text-[var(--brand-text)] backdrop-blur-md shadow-sm'
  const hudPopoverClass = isFullScreen
    ? 'border-white/20 bg-[#0E1018]/92 text-white backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.65)]'
    : 'border-white/90 bg-white/92 text-[var(--brand-text)] backdrop-blur-xl shadow-lg'

  return (
    <article
      data-yope-wall="true"
      data-yope-state={isExportUnlocked ? 'unlocked' : 'in-progress'}
      data-yope-fullscreen={isFullScreen ? 'true' : 'false'}
      data-yope-reveal-ready={effectiveRevealReady ? 'true' : 'false'}
      aria-label={`${monthTitle} · ${subtitle}`}
      className={
        isFullScreen
          ? hasOverflowGrid
            ? 'w-full h-full overflow-y-auto overscroll-y-contain'
            : 'w-full h-full'
          : 'w-full'
      }
    >
      {onUploadPhoto && (
        <input
          ref={addPhotoInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => void handleAddPhotoFileChange(e)}
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
        />
      )}
      {/* Contenedor Canvas-First edge-to-edge: lienzo con overflow-hidden + HUD flotante encima */}
      <div className={isFullScreen ? `relative ${stageSizeClass}` : `relative -mx-5 ${stageSizeClass}`}>
        {/* Lienzo Mural Yope (2 capas: tapiz 100% + siluetas encima) */}
        <div
          ref={stageRef}
          className="relative w-full h-full overflow-hidden flex items-center justify-center touch-pan-y"
        >
          {visiblePhotos.length === 0 ? (
            <div
              className={`mx-6 w-full max-w-xs rounded-[28px] border px-5 py-7 text-center space-y-2 ${
                isFullScreen
                  ? 'border-white/18 bg-white/[0.08] backdrop-blur-xl shadow-[0_18px_48px_rgba(0,0,0,0.45)]'
                  : 'border-white/80 bg-white/45 backdrop-blur-md shadow-xs'
              }`}
            >
              <div
                className={`mx-auto w-11 h-11 rounded-full border flex items-center justify-center shadow-2xs ${
                  isFullScreen
                    ? 'bg-white/12 border-white/20 text-white/90'
                    : 'bg-[var(--brand-blush)]/85 border-white text-[var(--brand-magenta)]'
                }`}
              >
                <Camera className="w-5 h-5" />
              </div>
              <p
                className={`font-brand-tagline text-xs font-bold ${
                  isFullScreen ? 'text-white' : 'text-[var(--brand-text)]'
                }`}
              >
                Tu mural se arma foto a foto
              </p>
              <p
                className={`text-[11px] font-ui-soft ${
                  isFullScreen ? 'text-white/75' : 'text-[var(--brand-text-muted)]/85'
                }`}
              >
                Cada reto con foto revelado o momento que capturen aparecerá aquí recortado como
                sticker.
              </p>
              {onUploadPhoto && (
                <button
                  type="button"
                  disabled={isUploadingPhoto}
                  onClick={() => addPhotoInputRef.current?.click()}
                  className={`mt-2 inline-flex items-center justify-center gap-1.5 rounded-full border px-4 py-2 text-xs font-ui-soft font-semibold transition-all active:scale-95 disabled:opacity-65 cursor-pointer ${hudPillClass}`}
                >
                  {isUploadingPhoto ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>{isUploadingPhoto ? 'Subiendo...' : 'Capturar momento'}</span>
                </button>
              )}
            </div>
          ) : (
            <>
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
                const isTileVisible = Boolean(shouldReduceMotion) || effectiveRevealReady

                if (isBackdrop) {
                  const enterDelay = revealDelayById.get(placement.id) ?? 0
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
                        initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.9, x: 0, y: 28 }}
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
                                duration: shouldReduceMotion ? 0 : 0.56,
                                delay: shouldReduceMotion ? 0 : enterDelay,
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

                const fgEnterDelay = revealDelayById.get(placement.id) ?? 0
                const fgSuction = suctionById.get(placement.id)

                const hasManualOffset = Boolean(positionOffsets[placement.mediaKey])
                const isDraggingThis = draggingMediaKey === placement.mediaKey
                const isSelectedThis = selectedMediaKey === placement.mediaKey
                const readyCutoutAspect =
                  asset?.phase === 'ready' ? asset.aspectRatio : undefined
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
                      initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.88, x: 0, y: -18 }}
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
                          : shouldReduceMotion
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

              {/* Degradado superior sutil para legibilidad del HUD sobre cualquier foto */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 top-0 z-[35] bg-gradient-to-b from-slate-950/45 via-slate-950/15 to-transparent ${
                  isFullScreen ? 'h-28' : 'h-20'
                }`}
              />
            </>
          )}
        </div>

        {/* HUD flotante superior Liquid Glass (mes + estado a la izq; acciones + X a la der) */}
        <div
          ref={hudRef}
          data-yope-hud="true"
          className={`pointer-events-none absolute inset-x-3.5 z-40 flex items-start justify-between gap-2 transition-opacity ${
            isClosing
              ? 'opacity-0 duration-150'
              : effectiveRevealReady
                ? 'opacity-100 duration-300'
                : 'opacity-0 duration-300'
          } ${
            isFullScreen ? 'top-[calc(0.75rem+env(safe-area-inset-top,0px))]' : 'top-3'
          }`}
        >
          {/* Izquierda: Pill de mes (con dropdown si hay >1 mes) + badge compacto de progreso */}
          <div className="pointer-events-auto relative flex items-center gap-1.5 min-w-0">
            {canSwitchMonth ? (
              <button
                type="button"
                onClick={() => {
                  setIsMonthMenuOpen((prev) => !prev)
                  setIsProgressOpen(false)
                }}
                aria-haspopup="listbox"
                aria-expanded={isMonthMenuOpen}
                aria-label={`Cambiar mes del mural (${monthTitle})`}
                className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 rounded-full border text-[11px] font-brand-tagline font-bold tracking-[0.01em] transition-all active:scale-95 cursor-pointer ${hudPillClass}`}
              >
                <span>{activeShortMonth}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    isFullScreen ? 'text-white/85' : 'text-[var(--brand-magenta)]'
                  } ${isMonthMenuOpen ? 'rotate-180' : ''}`}
                />
              </button>
            ) : (
              <span
                title={subtitle}
                className={`inline-flex items-center min-h-[36px] px-3 py-1 rounded-full border text-[11px] font-brand-tagline font-bold tracking-[0.01em] ${hudStaticPillClass}`}
              >
                {activeShortMonth}
              </span>
            )}

            {!isExportUnlocked && (
              <button
                type="button"
                onClick={() => {
                  setIsProgressOpen((prev) => !prev)
                  setIsMonthMenuOpen(false)
                }}
                aria-expanded={isProgressOpen}
                aria-label={remainingLabel}
                className={`inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-full border text-[10px] font-ui-soft font-semibold transition-all active:scale-95 cursor-pointer ${hudPillClass}`}
              >
                <Lock
                  className={`w-3 h-3 shrink-0 ${
                    isFullScreen ? 'text-white/90' : 'text-[var(--brand-magenta)]'
                  }`}
                />
                <span>{compactRemaining}</span>
              </button>
            )}

            {/* Dropdown Liquid Glass de meses */}
            {isMonthMenuOpen && canSwitchMonth && (
              <div
                role="listbox"
                aria-label="Seleccionar mes del mural"
                className={`absolute left-0 top-full mt-2 w-52 rounded-2xl border p-1.5 space-y-0.5 z-50 ${hudPopoverClass}`}
              >
                {monthOptions.map((option) => {
                  const isSelected = option.monthKey === monthKey
                  return (
                    <button
                      key={option.monthKey}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setIsMonthMenuOpen(false)
                        onSelectMonth?.(option.monthKey)
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs font-ui-soft transition-colors cursor-pointer ${
                        isSelected
                          ? isFullScreen
                            ? 'bg-white/18 text-white font-semibold'
                            : 'bg-[var(--brand-blush)]/90 text-[var(--brand-magenta)] font-semibold'
                          : isFullScreen
                            ? 'text-white/80 hover:bg-white/10 font-medium'
                            : 'text-[var(--brand-text)] hover:bg-white/80 font-medium'
                      }`}
                    >
                      <span className="truncate">
                        {option.shortLabel}
                        {!option.isUnlocked && (
                          <span className="ml-1.5 text-[10px] opacity-75">· En progreso</span>
                        )}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}

            {/* Popover compacto de progreso del mes (desbloquea desde 2 fotos) */}
            {isProgressOpen && !isExportUnlocked && (
              <div
                role="dialog"
                aria-label="Progreso del mural mensual"
                className={`absolute left-0 top-full mt-2 w-64 rounded-2xl border px-3.5 py-3 space-y-2 z-50 ${hudPopoverClass}`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-ui-soft">
                  <span
                    className={`font-semibold ${
                      isFullScreen ? 'text-white' : 'text-[var(--brand-magenta)]'
                    }`}
                  >
                    En progreso
                  </span>
                  <span
                    className={`font-semibold ${
                      isFullScreen ? 'text-white/70' : 'text-[var(--brand-text-muted)]'
                    }`}
                  >
                    {compactRemaining}
                  </span>
                </div>
                <div
                  className={`h-1.5 w-full rounded-full overflow-hidden ${
                    isFullScreen ? 'bg-white/15' : 'bg-[var(--brand-blush)]/75'
                  }`}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[var(--brand-magenta)] to-violet-500 transition-all duration-500"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <p
                  className={`text-[11px] font-ui-soft leading-snug ${
                    isFullScreen ? 'text-white/90' : 'text-[var(--brand-text)]/90'
                  }`}
                >
                  {remainingLabel}
                </p>
                <p
                  className={`text-[10px] font-ui-soft ${
                    isFullScreen ? 'text-white/65' : 'text-[var(--brand-text-muted)]/85'
                  }`}
                >
                  {subtitle}
                </p>
              </div>
            )}
          </div>

          {/* Derecha: Botón '+' discreto + Cápsula de iconos (Reordenar / Restablecer) + icono X para salir */}
          <div className="pointer-events-auto flex items-center gap-1.5">
            {onUploadPhoto && (
              <button
                type="button"
                disabled={isUploadingPhoto}
                onClick={() => addPhotoInputRef.current?.click()}
                aria-label="Capturar momento"
                title="Capturar momento para el mural"
                className={`inline-flex items-center justify-center w-9 h-9 rounded-full border transition-all active:scale-95 disabled:opacity-65 cursor-pointer ${hudPillClass}`}
              >
                {isUploadingPhoto ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
              </button>
            )}

            {visiblePhotos.length >= 2 && (
              <div
                className={`inline-flex items-center gap-0.5 p-0.5 rounded-full border ${hudStaticPillClass}`}
              >
                {hasManualEdits && (
                  <button
                    type="button"
                    onClick={handleResetManualEdits}
                    className={`inline-flex items-center justify-center w-8 h-8 rounded-full transition-all active:scale-95 cursor-pointer ${
                      isFullScreen
                        ? 'text-white/80 hover:bg-white/15 hover:text-white'
                        : 'text-[var(--brand-text-muted)] hover:bg-white/90 hover:text-[var(--brand-text)]'
                    }`}
                    title="Restablecer posiciones y recortes"
                    aria-label="Restablecer posiciones y recortes"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleShuffle}
                  className={`inline-flex items-center justify-center w-8 h-8 rounded-full transition-all active:scale-95 cursor-pointer ${
                    isFullScreen
                      ? 'text-white hover:bg-white/15'
                      : 'text-[var(--brand-magenta)] hover:bg-white/90'
                  }`}
                  title="Reordenar composición del mural"
                  aria-label="Reordenar composición del mural"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {onCloseFullScreen && (
              <button
                type="button"
                onClick={onCloseFullScreen}
                aria-label="Salir del modo LazUs"
                title="Salir del modo LazUs"
                className={`inline-flex items-center justify-center w-9 h-9 rounded-full border transition-all active:scale-95 cursor-pointer ${hudPillClass}`}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Aviso efímero durante arrastre o control discreto de escala (S / M / L) al mantener seleccionada una silueta */}
        {draggingMediaKey ? (
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-40 rounded-full border px-3 py-1 text-[11px] font-ui-soft font-semibold ${
              isExportUnlocked && onExportPng
                ? isFullScreen
                  ? 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]'
                  : 'bottom-16'
                : isFullScreen
                  ? 'bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))]'
                  : 'bottom-3.5'
            } ${hudStaticPillClass}`}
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
              className={`absolute left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-1 rounded-full border px-2 py-1 ${
                isExportUnlocked && onExportPng
                  ? isFullScreen
                    ? 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]'
                    : 'bottom-16'
                  : isFullScreen
                    ? 'bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))]'
                    : 'bottom-3.5'
              } ${hudStaticPillClass}`}
            >
              <span
                className={`pl-1.5 pr-0.5 text-[10px] font-ui-soft font-semibold ${
                  isFullScreen ? 'text-white/75' : 'text-[var(--brand-text-muted)]'
                }`}
              >
                Tamaño
              </span>
              {(['S', 'M', 'L'] as const).map((preset) => {
                const isActive =
                  getScalePresetLabel(scaleOverrides[selectedMediaKey]) === preset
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

        {/* Botón Compartir centrado abajo en Liquid Glass (desbloqueado en cualquier momento desde 2 fotos) */}
        {isExportUnlocked && onExportPng && (
          <button
            type="button"
            disabled={isExporting}
            onClick={() =>
              void onExportPng({
                shuffleSeed,
                modeOverrides,
                positionOffsets,
                zOrderOverrides,
                scaleOverrides,
              })
            }
            aria-label="Descargar / Compartir PNG 9:16"
            className={`absolute left-1/2 -translate-x-1/2 z-40 inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-full border text-xs font-ui-soft font-semibold transition-all active:scale-95 disabled:opacity-70 cursor-pointer ${
              isClosing
                ? 'opacity-0 translate-y-2 pointer-events-none duration-150'
                : effectiveRevealReady
                  ? 'opacity-100 translate-y-0 duration-300'
                  : 'opacity-0 translate-y-2 pointer-events-none duration-300'
            } ${
              isFullScreen
                ? 'bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))] border-white/28 bg-white/16 hover:bg-white/24 text-white backdrop-blur-xl shadow-[0_12px_32px_rgba(0,0,0,0.45)]'
                : 'bottom-3.5 border-white/90 bg-white/85 hover:bg-white/95 text-[var(--brand-text)] backdrop-blur-md shadow-md'
            }`}
          >
            {isExporting ? (
              <>
                <Loader2
                  className={`w-3.5 h-3.5 animate-spin shrink-0 ${
                    isFullScreen ? 'text-white' : 'text-[var(--brand-magenta)]'
                  }`}
                />
                <span>Generando...</span>
              </>
            ) : (
              <>
                <Share
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isFullScreen ? 'text-white' : 'text-[var(--brand-magenta)]'
                  }`}
                />
                <span>Compartir</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Grilla vertical de 3 columnas con lazy loading cuando el mes supera las 14 fotos del collage 9:16 */}
      {hasOverflowGrid && (
        <section
          data-mural-overflow-grid="true"
          aria-label={`Todas las fotos del mes (${photos.length})`}
          className={
            isFullScreen
              ? 'w-full px-3.5 pt-5 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] space-y-3'
              : 'w-full pt-4 pb-2 space-y-2.5'
          }
        >
          <div className="flex items-center justify-between px-1">
            <h3
              className={`font-brand-tagline text-xs font-bold tracking-wide uppercase ${
                isFullScreen ? 'text-white/90' : 'text-[var(--brand-text)]'
              }`}
            >
              Todas las fotos del mes ({photos.length})
            </h3>
            <span
              className={`text-[11px] font-ui-soft ${
                isFullScreen ? 'text-white/60' : 'text-[var(--brand-text-muted)]'
              }`}
            >
              Top {MAX_MONTHLY_COLLAGE_PHOTOS} en el póster
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {photos.map((photo) => (
              <LazyMuralGridTile
                key={photo.id}
                photo={photo}
                preloadedUrl={assets[photo.mediaKey]?.fullUrl}
                isFullScreen={isFullScreen}
              />
            ))}
          </div>
        </section>
      )}
    </article>
  )
}
