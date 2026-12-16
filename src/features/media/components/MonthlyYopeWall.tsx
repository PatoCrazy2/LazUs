import { useReducedMotionConfig } from 'framer-motion'
import {
  Camera,
  Check,
  ChevronDown,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Share,
  Shuffle,
  X,
} from 'lucide-react'
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ActivityCategory, MonthlyCollageLockInfo } from '../../../../shared'
import { silkThemeStore } from '../../../lib/silkThemeStore'
import { muralPrefsStore } from '../store/mural-prefs.store'
import { bakeOrLoadMuralBlock } from '../utils/mural-block-baker'
import {
  MAX_ACTIVE_MURAL_BLOCKS,
  computeActiveMuralBlockIndices,
  findCenteredMuralBlockIndex,
  partitionPhotosIntoMuralBlocks,
  type MonthlyYopePhotoItem,
  type MuralBlock,
  type MuralBlockRectLike,
} from '../utils/mural-blocks'
import type { MonthlyWallLayoutPrefs } from '../utils/yope-layout'
import {
  MuralBlockCanvas,
  MuralPhotoErrorFallback,
  type MuralBlockLiveHandle,
  type MuralBlockRenderState,
} from './MuralBlockCanvas'

export { MuralPhotoErrorFallback }
export type { MonthlyYopePhotoItem }

export interface MonthlyWallMonthOption {
  monthKey: string
  label: string
  shortLabel: string
  isUnlocked: boolean
}

export interface MonthlyYopeWallProps {
  monthKey?: string
  blockId?: string
  blockSize?: number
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
  onExportPng?: (layoutPrefs?: MonthlyWallLayoutPrefs, block?: MuralBlock) => Promise<void>
  isUploadingPhoto?: boolean
  onUploadPhoto?: (file: File) => Promise<void>
  /** Solo para pruebas/SSR: marca claves inicialmente fallidas en el bloque más reciente */
  initialFailedMediaKeys?: string[]
  /** Solo para pruebas/SSR: marca claves en fase preview en el bloque más reciente */
  initialPreviewMediaKeys?: string[]
  /** Solo para pruebas/SSR: bloque ancla inicial del viewport (default 0) */
  initialActiveBlockIndex?: number
  /** Solo para pruebas/SSR: bloque antiguo inicialmente descongelado en modo edición */
  initialEditingBlockId?: string | null
  /** Solo para pruebas/SSR: URLs WebP horneadas por `blockId` */
  initialBakedBlockUrls?: Record<string, string>
}

export function MonthlyYopeWall({
  monthKey,
  blockId: explicitBlockId,
  blockSize,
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
  initialActiveBlockIndex = 0,
  initialEditingBlockId = null,
  initialBakedBlockUrls,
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

  // Partición cronológica en bloques fijos de 8–10 fotos (del más reciente arriba hacia los antiguos abajo)
  const blocks = useMemo<MuralBlock[]>(() => {
    const partitioned = partitionPhotosIntoMuralBlocks(photos, { blockSize })
    if (explicitBlockId && partitioned.length === 1) {
      return [{ ...partitioned[0]!, blockId: explicitBlockId }]
    }
    return partitioned
  }, [photos, blockSize, explicitBlockId])

  const hasMultipleBlocks = blocks.length > 1
  const effectivePhotosCount = Math.max(photosCount, photos.length)
  const isExportUnlocked = isUnlocked || effectivePhotosCount >= 2

  const [rawActiveBlockIndex, setActiveBlockIndex] = useState<number>(() =>
    Math.max(0, initialActiveBlockIndex)
  )
  const activeBlockIndex =
    blocks.length === 0 ? 0 : Math.min(rawActiveBlockIndex, blocks.length - 1)

  // Máximo 1 bloque antiguo vivo a la vez (Bloque 0 es siempre vivo cuando está en ventana)
  const [editingBlockId, setEditingBlockId] = useState<string | null>(initialEditingBlockId)
  const [isMonthMenuOpen, setIsMonthMenuOpen] = useState(false)
  const [isProgressOpen, setIsProgressOpen] = useState(false)
  const [liveStateByBlockId, setLiveStateByBlockId] = useState<
    Record<string, { hasManualEdits: boolean; layoutPrefs: MonthlyWallLayoutPrefs }>
  >({})

  const addPhotoInputRef = useRef<HTMLInputElement | null>(null)
  const hudRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const blockRefsMap = useRef<Map<number, HTMLDivElement>>(new Map())
  const intersectionRatiosRef = useRef<Map<number, number>>(new Map())
  const latestBlockHandleRef = useRef<MuralBlockLiveHandle | null>(null)
  const editingBlockHandleRef = useRef<MuralBlockLiveHandle | null>(null)
  const editingBlockIdRef = useRef<string | null>(editingBlockId)
  const blocksRef = useRef(blocks)

  const activeBlockIndices = useMemo(
    () => computeActiveMuralBlockIndices(blocks.length, activeBlockIndex, MAX_ACTIVE_MURAL_BLOCKS),
    [blocks.length, activeBlockIndex]
  )
  const activeBlockIndexSet = useMemo(() => new Set(activeBlockIndices), [activeBlockIndices])

  // Derivar el bloque en edición efectivo (si ya no existe o salió de la ventana activa, queda congelado)
  const effectiveEditingBlockId = useMemo(() => {
    if (!editingBlockId) return null
    const edited = blocks.find((b) => b.blockId === editingBlockId)
    if (!edited || !activeBlockIndexSet.has(edited.displayIndex)) return null
    return editingBlockId
  }, [editingBlockId, blocks, activeBlockIndexSet])

  useEffect(() => {
    editingBlockIdRef.current = effectiveEditingBlockId
    blocksRef.current = blocks
  }, [effectiveEditingBlockId, blocks])

  const triggerBackgroundRebake = useCallback(
    (block: MuralBlock) => {
      void muralPrefsStore
        .flushPendingSaves(storageKey, block.blockId)
        .then(() => muralPrefsStore.loadPrefs(storageKey, block.blockId))
        .then((savedPrefs) =>
          bakeOrLoadMuralBlock({
            monthKey: storageKey,
            blockId: block.blockId,
            photos: block.photos,
            layoutPrefs: savedPrefs,
            surface: isFullScreen ? 'obsidian' : 'light',
            silkPalette: silkThemeStore.getPalette(),
            cutoutPriority: 'low',
            useAdaptiveBudget: true,
          })
        )
        .catch(() => undefined)
    },
    [storageKey, isFullScreen]
  )

  // Si un bloque antiguo en edición quedó fuera de la ventana activa, re-hornear en segundo plano sin retener ObjectURLs
  useEffect(() => {
    if (!editingBlockId || effectiveEditingBlockId === editingBlockId) return
    const edited = blocks.find((b) => b.blockId === editingBlockId)
    if (edited && !edited.isLatest) {
      triggerBackgroundRebake(edited)
    }
  }, [editingBlockId, effectiveEditingBlockId, blocks, triggerBackgroundRebake])

  // Calcular de forma síncrona qué bloque tiene su centro vertical más cercano al centro del viewport
  const computeCenteredBlockIndexSync = useCallback((): number | null => {
    if (blocksRef.current.length <= 1) {
      return blocksRef.current.length === 1 ? 0 : null
    }

    let viewportTop = 0
    let viewportHeight = 0

    if (isFullScreen && scrollContainerRef.current) {
      const containerRect = scrollContainerRef.current.getBoundingClientRect()
      viewportTop = containerRect.top
      viewportHeight = containerRect.height
    } else if (typeof window !== 'undefined') {
      viewportTop = 0
      viewportHeight = window.innerHeight
    }

    if (viewportHeight <= 0) return null

    const rects: MuralBlockRectLike[] = []
    for (const [displayIndex, wrapperEl] of blockRefsMap.current.entries()) {
      const blockEl = wrapperEl.querySelector('[data-mural-block="true"]') ?? wrapperEl
      const rect = blockEl.getBoundingClientRect()
      if (rect.height > 0) {
        rects.push({ displayIndex, top: rect.top, height: rect.height })
      }
    }

    return findCenteredMuralBlockIndex(rects, viewportTop, viewportHeight)
  }, [isFullScreen])

  const syncActiveBlockIndex = useCallback(
    (nextIdx: number) => {
      setActiveBlockIndex((prev) => (prev === nextIdx ? prev : nextIdx))
      const currentEditingId = editingBlockIdRef.current
      if (currentEditingId) {
        const nextActive = computeActiveMuralBlockIndices(
          blocksRef.current.length,
          nextIdx,
          MAX_ACTIVE_MURAL_BLOCKS
        )
        const editedBlock = blocksRef.current.find((b) => b.blockId === currentEditingId)
        if (!editedBlock || !nextActive.includes(editedBlock.displayIndex)) {
          setEditingBlockId(null)
          if (editedBlock && !editedBlock.isLatest) {
            triggerBackgroundRebake(editedBlock)
          }
        }
      }
    },
    [triggerBackgroundRebake]
  )

  // Virtualización por Viewport (O(1) RAM) + detección del bloque centrado (scroll pasivo con rAF)
  const blocksStructureKey = blocks.map((b) => `${b.displayIndex}:${b.blockId}`).join('|')
  useEffect(() => {
    if (blocks.length <= 1) {
      return
    }

    let rafId = 0
    const scheduleCenteredUpdate = () => {
      if (rafId !== 0) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        const centeredIdx = computeCenteredBlockIndexSync()
        if (centeredIdx !== null) {
          syncActiveBlockIndex(centeredIdx)
        }
      })
    }

    const scrollTarget: HTMLElement | Window | null = isFullScreen
      ? scrollContainerRef.current
      : typeof window !== 'undefined'
        ? window
        : null

    scrollTarget?.addEventListener('scroll', scheduleCenteredUpdate, { passive: true })
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleCenteredUpdate, { passive: true })
    }

    let observer: IntersectionObserver | null = null
    const ratios = intersectionRatiosRef.current
    ratios.clear()

    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const idxAttr = (entry.target as HTMLElement).dataset.blockDisplayIndex
            const idx = idxAttr !== undefined ? Number(idxAttr) : NaN
            if (!Number.isFinite(idx)) continue

            if (entry.isIntersecting) {
              ratios.set(idx, Math.max(0.01, entry.intersectionRatio))
            } else {
              ratios.delete(idx)
              // Si el bloque antiguo actualmente en edición sale del viewport, congelarlo y volver a hornearlo
              const currentEditingId = editingBlockIdRef.current
              if (currentEditingId) {
                const targetBlock = blocksRef.current.find((b) => b.displayIndex === idx)
                if (targetBlock && targetBlock.blockId === currentEditingId && !targetBlock.isLatest) {
                  setEditingBlockId(null)
                  triggerBackgroundRebake(targetBlock)
                }
              }
            }
          }

          // Preferir distancia al centro del viewport cuando el DOM tiene medidas reales;
          // caer a intersectionRatio en entornos sin layout (ej. jsdom)
          const centeredIdx = computeCenteredBlockIndexSync()
          if (centeredIdx !== null) {
            syncActiveBlockIndex(centeredIdx)
            return
          }

          let bestIdx = -1
          let bestRatio = -1
          for (const [idx, ratio] of ratios.entries()) {
            if (ratio > bestRatio || (ratio === bestRatio && idx < bestIdx)) {
              bestRatio = ratio
              bestIdx = idx
            }
          }
          if (bestIdx >= 0) {
            syncActiveBlockIndex(bestIdx)
          }
        },
        {
          root: isFullScreen ? scrollContainerRef.current : null,
          rootMargin: '120px 0px 120px 0px',
          threshold: [0, 0.15, 0.35, 0.55, 0.75, 1],
        }
      )

      for (const el of blockRefsMap.current.values()) {
        observer.observe(el)
      }
    }

    return () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId)
      }
      scrollTarget?.removeEventListener('scroll', scheduleCenteredUpdate)
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', scheduleCenteredUpdate)
      }
      observer?.disconnect()
      ratios.clear()
    }
  }, [
    blocks.length,
    blocksStructureKey,
    isFullScreen,
    computeCenteredBlockIndexSync,
    syncActiveBlockIndex,
    triggerBackgroundRebake,
  ])

  // Cerrar popovers del HUD al tocar fuera o presionar Escape
  useEffect(() => {
    if (!isMonthMenuOpen && !isProgressOpen) return

    const onPointerDownOutside = (e: PointerEvent) => {
      const target = e.target as Node
      if (hudRef.current && !hudRef.current.contains(target)) {
        setIsMonthMenuOpen(false)
        setIsProgressOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMonthMenuOpen(false)
        setIsProgressOpen(false)
      }
    }

    document.addEventListener('pointerdown', onPointerDownOutside)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDownOutside)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isMonthMenuOpen, isProgressOpen])

  const handleAddPhotoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !onUploadPhoto) return
    await onUploadPhoto(file)
  }

  const handleLiveStateChange = useCallback(
    (state: {
      blockId: string
      hasManualEdits: boolean
      layoutPrefs: MonthlyWallLayoutPrefs
    }) => {
      setLiveStateByBlockId((prev) => {
        const existing = prev[state.blockId]
        if (
          existing &&
          existing.hasManualEdits === state.hasManualEdits &&
          existing.layoutPrefs === state.layoutPrefs
        ) {
          return prev
        }
        return {
          ...prev,
          [state.blockId]: {
            hasManualEdits: state.hasManualEdits,
            layoutPrefs: state.layoutPrefs,
          },
        }
      })
    },
    []
  )

  const handleRequestEditBlock = useCallback(
    (targetBlockId: string) => {
      const prevEditingId = editingBlockIdRef.current
      if (prevEditingId && prevEditingId !== targetBlockId) {
        void muralPrefsStore.flushPendingSaves(storageKey, prevEditingId)
      }
      setEditingBlockId(targetBlockId)
    },
    [storageKey]
  )

  const handleFinishEditBlock = useCallback((targetBlockId: string) => {
    setEditingBlockId((prev) => (prev === targetBlockId ? null : prev))
  }, [])

  const latestBlock = blocks[0] ?? null
  const activeBlock = blocks[activeBlockIndex] ?? latestBlock
  const latestBlockHasManualEdits = latestBlock
    ? Boolean(liveStateByBlockId[latestBlock.blockId]?.hasManualEdits)
    : false
  const showTopHudShuffle = Boolean(
    latestBlock && latestBlock.photos.length >= 2 && activeBlockIndex === 0
  )

  const handleTopHudShuffle = () => {
    latestBlockHandleRef.current?.shuffle()
  }

  const handleTopHudReset = () => {
    latestBlockHandleRef.current?.reset()
  }

  const handleExportActiveBlock = async () => {
    if (!onExportPng) return
    // Verificación síncrona del bloque centrado al pulsar Compartir para evitar desfases tras scroll rápido
    const centeredIdx = computeCenteredBlockIndexSync()
    const targetIdx =
      centeredIdx !== null && centeredIdx >= 0 && centeredIdx < blocks.length
        ? centeredIdx
        : activeBlockIndex
    if (targetIdx !== activeBlockIndex) {
      setActiveBlockIndex(targetIdx)
    }
    const targetBlock = blocks[targetIdx] ?? latestBlock
    if (!targetBlock) {
      await onExportPng(undefined, undefined)
      return
    }
    await muralPrefsStore.flushPendingSaves(storageKey, targetBlock.blockId)
    const prefs =
      (targetBlock.isLatest
        ? latestBlockHandleRef.current?.getLayoutPrefs()
        : effectiveEditingBlockId === targetBlock.blockId
          ? editingBlockHandleRef.current?.getLayoutPrefs()
          : undefined) ??
      liveStateByBlockId[targetBlock.blockId]?.layoutPrefs ??
      muralPrefsStore.getCachedPrefs(storageKey, targetBlock.blockId) ??
      (await muralPrefsStore.loadPrefs(storageKey, targetBlock.blockId)) ??
      undefined
    await onExportPng(prefs, targetBlock)
  }

  const activeBlockRangeLabel =
    hasMultipleBlocks && activeBlock?.dateRangeLabel ? activeBlock.dateRangeLabel : null
  const shareButtonLabel = activeBlockRangeLabel
    ? `Compartir · ${activeBlockRangeLabel}`
    : 'Compartir'
  const shareButtonAriaLabel = activeBlockRangeLabel
    ? `Descargar / Compartir PNG 9:16 (${activeBlockRangeLabel})`
    : 'Descargar / Compartir PNG 9:16'

  const photosNeeded = Math.max(0, 2 - effectivePhotosCount)
  const progressPct = Math.min(
    100,
    Math.max(12, Math.round((Math.min(2, effectivePhotosCount) / 2) * 100))
  )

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

  const emptyStageClass = isFullScreen
    ? 'h-full w-full'
    : 'min-h-[300px] w-[calc(100%+2.5rem)]'

  const getBlockStageClass = (block: MuralBlock): string => {
    if (isFullScreen) {
      return hasMultipleBlocks ? 'w-full aspect-[9/15]' : 'h-full w-full'
    }
    if (!hasMultipleBlocks && block.photos.length <= 3) {
      return 'min-h-[420px] sm:min-h-[480px] w-full'
    }
    return 'aspect-[9/15] w-full'
  }

  return (
    <article
      data-yope-wall="true"
      data-yope-state={isExportUnlocked ? 'unlocked' : 'in-progress'}
      data-yope-fullscreen={isFullScreen ? 'true' : 'false'}
      data-yope-reveal-ready={effectiveRevealReady ? 'true' : 'false'}
      data-mural-blocks-count={blocks.length}
      data-mural-active-blocks={activeBlockIndices.length}
      aria-label={`${monthTitle} · ${subtitle}`}
      className={isFullScreen ? 'relative w-full h-full overflow-hidden' : 'relative w-full'}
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

      {/* Contenedor Canvas-First continuo (1 bloque edge-to-edge o pila vertical continua de bloques fijos) */}
      <div
        ref={scrollContainerRef}
        data-mural-scroll-container="true"
        className={
          isFullScreen
            ? hasMultipleBlocks
              ? 'relative w-full h-full overflow-y-auto overscroll-y-none'
              : 'relative w-full h-full overflow-hidden'
            : 'relative -mx-5 w-[calc(100%+2.5rem)]'
        }
      >
        {blocks.length === 0 ? (
          <div
            className={`relative ${emptyStageClass} overflow-hidden flex items-center justify-center touch-pan-y`}
          >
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
          </div>
        ) : (
          <div
            data-mural-block-stack="true"
            className={
              isFullScreen && !hasMultipleBlocks
                ? 'w-full h-full'
                : 'w-full flex flex-col pb-0'
            }
          >
            {blocks.map((block) => {
              const isInActiveWindow = activeBlockIndexSet.has(block.displayIndex)
              const isEditedOldBlock = !block.isLatest && effectiveEditingBlockId === block.blockId
              const isLive = block.isLatest || isEditedOldBlock
              const renderState: MuralBlockRenderState = !isInActiveWindow
                ? 'placeholder'
                : isLive
                  ? 'live'
                  : 'baked'

              return (
                <div
                  key={block.blockId}
                  ref={(node) => {
                    if (node) {
                      blockRefsMap.current.set(block.displayIndex, node)
                    } else {
                      blockRefsMap.current.delete(block.displayIndex)
                    }
                  }}
                  data-mural-block-wrapper="true"
                  data-block-display-index={block.displayIndex}
                  className={isFullScreen && !hasMultipleBlocks ? 'w-full h-full' : 'w-full'}
                >
                  {/* Divisor sutil de fechas entre bloques continuos del mural */}
                  {block.displayIndex > 0 && (
                    <div
                      data-mural-block-divider="true"
                      className="relative flex items-center justify-center py-2.5 px-4"
                    >
                      <div
                        aria-hidden="true"
                        className={`h-px flex-1 ${
                          isFullScreen
                            ? 'bg-gradient-to-r from-transparent via-white/18 to-transparent'
                            : 'bg-gradient-to-r from-transparent via-[var(--brand-text-muted)]/20 to-transparent'
                        }`}
                      />
                      <span
                        className={`mx-3 rounded-full border px-3 py-0.5 text-[10px] font-ui-soft font-semibold tracking-wide ${
                          isFullScreen
                            ? 'border-white/15 bg-white/[0.06] text-white/75'
                            : 'border-white/80 bg-white/65 text-[var(--brand-text-muted)]'
                        }`}
                      >
                        {block.dateRangeLabel || `${block.photos.length} fotos`}
                      </span>
                      <div
                        aria-hidden="true"
                        className={`h-px flex-1 ${
                          isFullScreen
                            ? 'bg-gradient-to-r from-transparent via-white/18 to-transparent'
                            : 'bg-gradient-to-r from-transparent via-[var(--brand-text-muted)]/20 to-transparent'
                        }`}
                      />
                    </div>
                  )}

                  <MuralBlockCanvas
                    ref={
                      block.isLatest
                        ? latestBlockHandleRef
                        : isEditedOldBlock
                          ? editingBlockHandleRef
                          : undefined
                    }
                    storageKey={storageKey}
                    block={block}
                    renderState={renderState}
                    isFullScreen={isFullScreen}
                    stageClassName={getBlockStageClass(block)}
                    showInlineEditControls={isEditedOldBlock}
                    revealReady={effectiveRevealReady}
                    isClosing={isClosing}
                    suctionTarget={suctionTarget}
                    hasBottomShareButton={Boolean(isExportUnlocked && onExportPng)}
                    onLiveStateChange={handleLiveStateChange}
                    onRequestEdit={block.isLatest ? undefined : handleRequestEditBlock}
                    onFinishEdit={isEditedOldBlock ? handleFinishEditBlock : undefined}
                    initialFailedMediaKeys={block.isLatest ? initialFailedMediaKeys : undefined}
                    initialPreviewMediaKeys={block.isLatest ? initialPreviewMediaKeys : undefined}
                    initialBakedImageUrl={initialBakedBlockUrls?.[block.blockId]}
                  />
                </div>
              )
            })}
          </div>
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

          {showTopHudShuffle && (
            <div
              className={`inline-flex items-center gap-0.5 p-0.5 rounded-full border ${hudStaticPillClass}`}
            >
              {latestBlockHasManualEdits && (
                <button
                  type="button"
                  onClick={handleTopHudReset}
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
                onClick={handleTopHudShuffle}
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

      {/* Botón Compartir centrado abajo en Liquid Glass (desbloqueado en cualquier momento desde 2 fotos) */}
      {isExportUnlocked && onExportPng && (
        <button
          type="button"
          disabled={isExporting}
          onClick={() => void handleExportActiveBlock()}
          data-export-block-id={activeBlock?.blockId ?? ''}
          aria-label={shareButtonAriaLabel}
          className={`absolute left-1/2 -translate-x-1/2 z-40 inline-flex items-center justify-center gap-2 min-h-[42px] max-w-[calc(100%-2rem)] whitespace-nowrap px-5 py-2 rounded-full border text-xs font-ui-soft font-semibold transition-all active:scale-95 disabled:opacity-70 cursor-pointer ${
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
              <span className="truncate">{shareButtonLabel}</span>
            </>
          )}
        </button>
      )}
    </article>
  )
}
