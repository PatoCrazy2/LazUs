import {
  Camera,
  Check,
  ImageOff,
  Lock,
  Move,
  RotateCcw,
  Share2,
  Shuffle,
  Sparkles,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ActivityCategory, MonthlyCollageLockInfo } from '../../../../shared'
import { ChromeButton } from '../../../components/ui'
import {
  fetchPrivatePhotoBlob,
  getOrCreateSubjectCutout,
  type CutoutEdgeTouch,
  type CutoutMode,
} from '../cutout'
import {
  planMonthlyYopeComposition,
  type MonthlyWallLayoutPrefs,
  type PlannedYopePlacement,
  type YopePositionOffset,
} from '../utils/yope-layout'
import {
  CategoryIconDieCut,
  ChromeHeartDieCutBadge,
  DateStampDieCut,
} from './AlbumScrapbookBoard'

export interface MonthlyYopePhotoItem {
  id: string
  mediaKey: string
  dateLabel: string
}

export interface MonthlyYopeWallProps {
  monthTitle: string
  stampTop: string
  stampBottom: string
  photos: MonthlyYopePhotoItem[]
  categories: ActivityCategory[]
  activitiesCount: number
  photosCount: number
  isUnlocked: boolean
  lockInfo?: MonthlyCollageLockInfo | null
  isExporting?: boolean
  onExportPng?: (layoutPrefs?: MonthlyWallLayoutPrefs) => Promise<void>
}

interface ResolvedPhotoAsset {
  cutoutUrl: string
  fullUrl: string
  mode: CutoutMode
  hasSilhouette: boolean
  coverage?: number
  touchesEdges: CutoutEdgeTouch
}

/**
 * Sombra natural suave para siluetas recortadas flotando sobre el tapiz Yope
 * (sin contorno blanco artificial).
 */
const SILHOUETTE_DEPTH_FILTER = 'drop-shadow(0 8px 16px rgba(15, 23, 42, 0.30))'

/**
 * Resuelve todos los recortes visibles del mural de forma secuencial (1 foto a la vez)
 * leyendo primero desde Dexie y limpiando todos los ObjectURLs al desmontar.
 */
function useMonthlyWallAssets(photos: MonthlyYopePhotoItem[]) {
  const mediaKeysSignature = photos.map((p) => p.mediaKey).join('|')
  const [assets, setAssets] = useState<Record<string, ResolvedPhotoAsset>>({})
  const [failedKeys, setFailedKeys] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (photos.length === 0) return

    let cancelled = false
    const createdUrls: string[] = []
    const uniqueKeys = Array.from(new Set(photos.map((p) => p.mediaKey)))

    const run = async () => {
      for (const mediaKey of uniqueKeys) {
        if (cancelled) return
        try {
          const result = await getOrCreateSubjectCutout({
            mediaKey,
            loadSourceBlob: () => fetchPrivatePhotoBlob(mediaKey),
          })
          if (cancelled) return

          const cutoutUrl = URL.createObjectURL(result.blob)
          createdUrls.push(cutoutUrl)

          let fullUrl = cutoutUrl
          if (result.fullBlob && result.fullBlob !== result.blob) {
            fullUrl = URL.createObjectURL(result.fullBlob)
            createdUrls.push(fullUrl)
          }

          setAssets((prev) => ({
            ...prev,
            [mediaKey]: {
              cutoutUrl,
              fullUrl,
              mode: result.mode,
              hasSilhouette: result.mode === 'silhouette',
              coverage: result.coverage,
              touchesEdges: result.touchesEdges,
            },
          }))
        } catch {
          if (cancelled) return
          setFailedKeys((prev) => ({ ...prev, [mediaKey]: true }))
        }
      }
    }

    void run()

    return () => {
      cancelled = true
      for (const url of createdUrls) {
        URL.revokeObjectURL(url)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaKeysSignature])

  return { assets, failedKeys }
}

function getForegroundPositionStyle(
  placement: PlannedYopePlacement,
  touchesEdges?: CutoutEdgeTouch | null,
  hasManualOffset = false,
  isDragging = false
): {
  containerStyle: React.CSSProperties
  alignClass: string
} {
  const { slot } = placement
  const touchesBottom = Boolean(touchesEdges?.bottom)
  const touchesLeft = Boolean(touchesEdges?.left)
  const touchesRight = Boolean(touchesEdges?.right)
  const dragScale = isDragging ? ' scale(1.04)' : ''

  // Si el usuario arrastró manualmente esta silueta, respetar exactamente su (cxPct, cyPct)
  if (!hasManualOffset) {
    // Anclaje directo al borde inferior para retratos cortados a la cintura (cero cortes flotando)
    if (slot.anchor.startsWith('bottom') && touchesBottom) {
      return {
        containerStyle: {
          left: `${slot.cxPct}%`,
          bottom: '-1%',
          width: `${slot.widthPct}%`,
          height: `${slot.maxHeightPct}%`,
          zIndex: slot.zOrder,
          transform: `translateX(-50%) rotate(${slot.angleDeg}deg)${dragScale}`,
          transformOrigin: 'bottom center',
        },
        alignClass: 'items-end justify-center',
      }
    }

    // Anclaje lateral derecho (ej. mano o taza entrando desde el borde derecho)
    if (slot.anchor === 'right-edge' && touchesRight && !touchesLeft) {
      return {
        containerStyle: {
          right: '-1%',
          top: `${slot.cyPct}%`,
          width: `${slot.widthPct}%`,
          height: `${slot.maxHeightPct}%`,
          zIndex: slot.zOrder,
          transform: `translateY(-50%) rotate(${slot.angleDeg}deg)${dragScale}`,
          transformOrigin: 'center right',
        },
        alignClass: 'items-center justify-end',
      }
    }

    // Anclaje lateral izquierdo (ej. objeto entrando desde el borde izquierdo)
    if (slot.anchor === 'left-edge' && touchesLeft && !touchesRight) {
      return {
        containerStyle: {
          left: '-1%',
          top: `${slot.cyPct}%`,
          width: `${slot.widthPct}%`,
          height: `${slot.maxHeightPct}%`,
          zIndex: slot.zOrder,
          transform: `translateY(-50%) rotate(${slot.angleDeg}deg)${dragScale}`,
          transformOrigin: 'center left',
        },
        alignClass: 'items-center justify-start',
      }
    }
  }

  return {
    containerStyle: {
      left: `${slot.cxPct}%`,
      top: `${slot.cyPct}%`,
      width: `${slot.widthPct}%`,
      height: `${slot.maxHeightPct}%`,
      zIndex: slot.zOrder,
      transform: `translate(-50%, -50%) rotate(${slot.angleDeg}deg)${dragScale}`,
    },
    alignClass: 'items-center justify-center',
  }
}

export function MonthlyYopeWall({
  monthTitle,
  stampTop,
  stampBottom,
  photos,
  categories,
  activitiesCount,
  photosCount,
  isUnlocked,
  lockInfo = null,
  isExporting = false,
  onExportPng,
}: MonthlyYopeWallProps) {
  const visiblePhotos = useMemo(() => photos.slice(0, 12), [photos])
  const [shuffleSeed, setShuffleSeed] = useState(0)
  const [modeOverrides, setModeOverrides] = useState<Record<string, 'silhouette' | 'full'>>({})
  const [positionOffsets, setPositionOffsets] = useState<Record<string, YopePositionOffset>>({})
  const [isEditingLayout, setIsEditingLayout] = useState(false)
  const [draggingMediaKey, setDraggingMediaKey] = useState<string | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragSessionRef = useRef<{
    mediaKey: string
    pointerId: number
    startX: number
    startY: number
    baseCxPct: number
    baseCyPct: number
    originDx: number
    originDy: number
    moved: boolean
  } | null>(null)

  const { assets, failedKeys } = useMonthlyWallAssets(visiblePhotos)
  const stickerAngles = [-9, 6, -5, 8, -7]

  const placements = useMemo(() => {
    const metaInputs = visiblePhotos.map((photo) => {
      const asset = assets[photo.mediaKey]
      return {
        id: photo.id,
        mediaKey: photo.mediaKey,
        hasSilhouette: asset ? asset.hasSilhouette : true,
        coverage: asset?.coverage ?? null,
        touchesEdges: asset?.touchesEdges ?? null,
      }
    })
    return planMonthlyYopeComposition(metaInputs, {
      shuffleSeed,
      modeOverrides,
      positionOffsets,
    })
  }, [visiblePhotos, assets, shuffleSeed, modeOverrides, positionOffsets])

  const photoById = useMemo(
    () => new Map(visiblePhotos.map((p) => [p.id, p])),
    [visiblePhotos]
  )

  const handleTogglePhotoMode = (mediaKey: string, currentMode: 'silhouette' | 'full') => {
    if (!isEditingLayout) return
    const asset = assets[mediaKey]
    if (!asset?.hasSilhouette) return
    const nextMode: 'silhouette' | 'full' = currentMode === 'silhouette' ? 'full' : 'silhouette'
    setModeOverrides((prev) => ({
      ...prev,
      [mediaKey]: nextMode,
    }))
    // Si pasa a capa base, limpiar su desplazamiento previo
    if (nextMode === 'full') {
      setPositionOffsets((prev) => {
        if (!(mediaKey in prev)) return prev
        const next = { ...prev }
        delete next[mediaKey]
        return next
      })
    }
  }

  const hasManualEdits =
    Object.keys(positionOffsets).length > 0 || Object.keys(modeOverrides).length > 0

  const handleShuffle = () => {
    setShuffleSeed((s) => s + 1)
    setPositionOffsets({})
  }

  const handleResetManualEdits = () => {
    setPositionOffsets({})
    setModeOverrides({})
  }

  const handleForegroundPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    placement: PlannedYopePlacement
  ) => {
    if (!isEditingLayout) return
    // Solo botón primario en mouse (o cualquier toque)
    if (e.pointerType === 'mouse' && e.button !== 0) return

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

    dragSessionRef.current = {
      mediaKey: placement.mediaKey,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseCxPct,
      baseCyPct,
      originDx,
      originDy,
      moved: false,
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignorar en entornos sin soporte de setPointerCapture
    }
  }

  const handleForegroundPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const session = dragSessionRef.current
    if (!session || session.pointerId !== e.pointerId) return

    const dxPx = e.clientX - session.startX
    const dyPx = e.clientY - session.startY
    if (!session.moved && Math.hypot(dxPx, dyPx) < 6) {
      return
    }

    if (!session.moved) {
      session.moved = true
      setDraggingMediaKey(session.mediaKey)
    }

    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return

    const rawCx = session.baseCxPct + session.originDx + (dxPx / rect.width) * 100
    const rawCy = session.baseCyPct + session.originDy + (dyPx / rect.height) * 100
    const clampedCx = Math.max(4, Math.min(96, rawCx))
    const clampedCy = Math.max(4, Math.min(96, rawCy))
    const nextDx = clampedCx - session.baseCxPct
    const nextDy = clampedCy - session.baseCyPct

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

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // Ignorar
    }

    const wasDragged = session.moved
    dragSessionRef.current = null
    setDraggingMediaKey(null)

    // Nunca disparar toggle ante pointercancel (ej. gesto del sistema / interrupción en iOS Safari)
    if (!cancelled && !wasDragged) {
      handleTogglePhotoMode(mediaKey, 'silhouette')
    }
  }

  const stageSizeClass =
    visiblePhotos.length === 0
      ? 'min-h-[220px] w-[calc(100%+2.5rem)]'
      : visiblePhotos.length <= 3
        ? 'min-h-[340px] sm:min-h-[390px] w-[calc(100%+2.5rem)]'
        : 'aspect-[9/14] w-[calc(100%+2.5rem)]'

  const progressPct = lockInfo
    ? Math.min(
        100,
        Math.max(
          8,
          Math.round((lockInfo.current_day / Math.max(1, lockInfo.days_in_month - 2)) * 100)
        )
      )
    : 0

  const subtitle =
    activitiesCount > 0 || photosCount > 0
      ? `${activitiesCount} ${activitiesCount === 1 ? 'recuerdo' : 'recuerdos'} · ${photosCount} ${
          photosCount === 1 ? 'foto' : 'fotos'
        }`
      : 'Guardando sus recuerdos del mes'

  const remainingLabel = lockInfo
    ? lockInfo.days_remaining === 1
      ? 'Falta 1 día para desbloquear tu póster final y descargarlo'
      : `Faltan ${lockInfo.days_remaining} días para desbloquear tu póster final y descargarlo`
    : 'En progreso para el cierre del mes'

  return (
    <article
      data-yope-wall="true"
      data-yope-state={isUnlocked ? 'unlocked' : 'in-progress'}
      data-yope-editing={isEditingLayout ? 'true' : 'false'}
      className="w-full space-y-3 py-1"
    >
      {/* Cabecera despejada (título + sello/estado) para respirar en 360–375px */}
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <h4 className="font-brand-tagline text-[17px] font-bold tracking-[-0.015em] text-[var(--brand-text)] truncate">
            {monthTitle}
          </h4>
          <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85">{subtitle}</p>
        </div>

        <div className="shrink-0">
          {isUnlocked ? (
            <DateStampDieCut top={stampTop} bottom={stampBottom} />
          ) : (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full border bg-white/75 text-[var(--brand-text-muted)] border-white/90 shadow-2xs">
              <Lock className="w-3 h-3 text-[var(--brand-magenta)]" />
              <span>En progreso</span>
            </span>
          )}
        </div>
      </div>

      {/* Barra compacta de herramientas del mural (evita saturar la cabecera y desbloquea edición táctil bajo demanda) */}
      {visiblePhotos.length >= 2 && (
        <div className="flex items-center justify-between gap-2 px-1">
          <button
            type="button"
            aria-pressed={isEditingLayout}
            onClick={() => setIsEditingLayout((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-full text-[11px] font-ui-soft font-semibold border transition-all active:scale-95 cursor-pointer ${
              isEditingLayout
                ? 'bg-[var(--brand-magenta)] text-white border-[var(--brand-magenta)] shadow-sm'
                : 'bg-white/70 hover:bg-white/90 text-[var(--brand-text)] border-white/85 shadow-2xs'
            }`}
          >
            {isEditingLayout ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Listo</span>
              </>
            ) : (
              <>
                <Move className="w-3 h-3 text-[var(--brand-magenta)]" />
                <span>Editar mural</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-1.5">
            {hasManualEdits && (
              <button
                type="button"
                onClick={handleResetManualEdits}
                className="inline-flex items-center justify-center min-h-[32px] min-w-[32px] px-2 py-1 rounded-full border border-white/85 bg-white/70 hover:bg-white/90 text-[var(--brand-text-muted)] shadow-2xs transition-all active:scale-95 cursor-pointer"
                title="Restablecer posiciones y recortes"
                aria-label="Restablecer posiciones y recortes"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleShuffle}
              className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-full text-[11px] font-ui-soft font-semibold border border-white/85 bg-white/70 hover:bg-white/90 text-[var(--brand-text)] shadow-2xs transition-all active:scale-95 cursor-pointer"
              title="Reordenar composición del mural"
            >
              <Shuffle className="w-3 h-3 text-[var(--brand-magenta)]" />
              <span>Reordenar</span>
            </button>
          </div>
        </div>
      )}

      {isEditingLayout && visiblePhotos.length >= 2 && (
        <p className="text-center text-[11px] font-ui-soft font-medium text-[var(--brand-magenta)]/90 px-2">
          Arrastra siluetas para moverlas · toca cualquier foto para alternar silueta o completa
        </p>
      )}

      {/* Aviso sutil durante el mes mientras el mural crece foto a foto */}
      {!isUnlocked && lockInfo && (
        <div className="rounded-2xl border border-white/80 bg-white/55 backdrop-blur-md px-3.5 py-2.5 space-y-2 shadow-2xs">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11px] font-ui-soft leading-snug text-[var(--brand-text)]/90">
              <span className="font-semibold text-[var(--brand-magenta)]">En progreso</span>
              {' · '}
              {remainingLabel}
            </p>
            <span className="shrink-0 text-[10px] font-ui-soft font-semibold text-[var(--brand-text-muted)]/80">
              Día {lockInfo.current_day} de {lockInfo.days_in_month}
            </span>
          </div>

          <div className="h-1.5 w-full rounded-full bg-[var(--brand-blush)]/75 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[var(--brand-magenta)] to-violet-500 transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Lienzo Mural Yope edge-to-edge alineado al px-5 del main (2 capas: tapiz 100% + siluetas encima) */}
      <div
        ref={stageRef}
        className={`relative -mx-5 overflow-hidden ${stageSizeClass} flex items-center justify-center transition-shadow duration-200 ${
          isEditingLayout
            ? 'ring-2 ring-[var(--brand-magenta)]/45 ring-inset'
            : 'touch-pan-y'
        }`}
      >
        {visiblePhotos.length === 0 ? (
          <div className="mx-6 w-full max-w-xs rounded-[28px] border border-white/80 bg-white/45 backdrop-blur-md px-5 py-7 text-center space-y-2 shadow-xs">
            <div className="mx-auto w-11 h-11 rounded-full bg-[var(--brand-blush)]/85 border border-white flex items-center justify-center text-[var(--brand-magenta)] shadow-2xs">
              <Camera className="w-5 h-5" />
            </div>
            <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
              Tu mural se arma foto a foto
            </p>
            <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85">
              Cada reto con foto revelado aparecerá aquí recortado como sticker hasta llenar el mes.
            </p>
          </div>
        ) : (
          <>
            {placements.map((placement) => {
              const photo = photoById.get(placement.id)
              if (!photo) return null
              const asset = assets[placement.mediaKey]
              const failed = Boolean(failedKeys[placement.mediaKey])
              const isBackdrop = placement.renderMode === 'full'
              const canToggle = Boolean(asset?.hasSilhouette)

              if (isBackdrop) {
                const interactiveBackdrop = isEditingLayout && canToggle
                return (
                  <button
                    key={placement.id}
                    type="button"
                    data-cutout-tile="true"
                    data-cutout-mode="full"
                    data-cutout-layer="backdrop"
                    data-cutout-scale={placement.slot.scale}
                    disabled={!interactiveBackdrop}
                    onClick={() => handleTogglePhotoMode(placement.mediaKey, 'full')}
                    aria-label={
                      interactiveBackdrop
                        ? `Recuerdo ${photo.dateLabel} (toca para cambiar a silueta)`
                        : `Recuerdo ${photo.dateLabel}`
                    }
                    className={`absolute flex items-center justify-center select-none border-0 bg-transparent p-0 transition-transform duration-500 ease-out ${
                      interactiveBackdrop ? 'cursor-pointer active:scale-[0.98]' : 'pointer-events-none'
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
                    {!asset && !failed ? (
                      <div
                        aria-label="Preparando foto"
                        className="w-full h-full bg-white/35 backdrop-blur-xs animate-pulse"
                      />
                    ) : failed || !asset ? (
                      <div className="w-full h-full bg-white/50 flex items-center justify-center text-slate-400">
                        <ImageOff className="w-5 h-5" />
                      </div>
                    ) : (
                      <img
                        src={asset.fullUrl}
                        alt={`Recuerdo ${photo.dateLabel}`}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className="w-full h-full object-cover rounded-[3px] select-none shadow-[0_6px_18px_rgba(15,23,42,0.22)]"
                      />
                    )}
                  </button>
                )
              }

              const hasManualOffset = Boolean(positionOffsets[placement.mediaKey])
              const isDraggingThis = draggingMediaKey === placement.mediaKey
              const { containerStyle, alignClass } = getForegroundPositionStyle(
                placement,
                asset?.touchesEdges,
                hasManualOffset,
                isDraggingThis
              )

              const interactiveForeground = isEditingLayout && canToggle
              return (
                <button
                  key={placement.id}
                  type="button"
                  data-cutout-tile="true"
                  data-cutout-mode={asset ? asset.mode : 'loading'}
                  data-cutout-layer="foreground"
                  data-cutout-scale={placement.slot.scale}
                  disabled={!interactiveForeground}
                  onPointerDown={(e) => handleForegroundPointerDown(e, placement)}
                  onPointerMove={handleForegroundPointerMove}
                  onPointerUp={(e) => handleForegroundPointerEnd(e, placement.mediaKey, false)}
                  onPointerCancel={(e) => handleForegroundPointerEnd(e, placement.mediaKey, true)}
                  onKeyDown={(e) => {
                    if (interactiveForeground && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault()
                      handleTogglePhotoMode(placement.mediaKey, 'silhouette')
                    }
                  }}
                  aria-label={
                    interactiveForeground
                      ? `Silueta ${photo.dateLabel} (arrastra para mover o toca para ver foto completa)`
                      : `Recuerdo ${photo.dateLabel}`
                  }
                  className={`absolute flex ${alignClass} select-none border-0 bg-transparent p-0 ${
                    isDraggingThis
                      ? 'touch-none cursor-grabbing'
                      : interactiveForeground
                        ? 'touch-none cursor-grab transition-transform duration-300 ease-out'
                        : 'touch-pan-y pointer-events-none'
                  }`}
                  style={{
                    ...containerStyle,
                    zIndex: isDraggingThis ? 38 : containerStyle.zIndex,
                  }}
                >
                  {!asset && !failed ? (
                    <div
                      aria-label="Preparando recorte"
                      className="w-[70%] h-[74%] rounded-2xl bg-white/35 border border-white/60 backdrop-blur-xs animate-pulse shadow-sm"
                    />
                  ) : failed || !asset ? (
                    <div className="w-12 h-12 rounded-full bg-white/75 border border-white flex items-center justify-center text-slate-400 shadow-xs">
                      <ImageOff className="w-4 h-4" />
                    </div>
                  ) : (
                    <img
                      src={asset.cutoutUrl}
                      alt={`Recuerdo ${photo.dateLabel}`}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      className="max-w-full max-h-full w-auto h-auto object-contain select-none"
                      style={{ filter: SILHOUETTE_DEPTH_FILTER }}
                    />
                  )}
                </button>
              )
            })}

            {/* Detalles finales revelados solo en los últimos 3 días del mes o meses pasados */}
            {isUnlocked && (
              <>
                <ChromeHeartDieCutBadge className="absolute bottom-3 left-3.5 z-40 -rotate-12" />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-3 right-3.5 z-40 inline-flex items-center gap-1 rounded-full bg-white/85 border border-white px-2.5 py-1 text-[10px] font-bold tracking-wide text-[var(--brand-magenta)] shadow-sm"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Póster listo</span>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* Stickers de categorías + botón Descargar / Compartir PNG 9:16 (solo desbloqueado) */}
      {isUnlocked && (
        <div className="space-y-3 pt-1 pb-2">
          {categories.length > 0 && (
            <div className="flex items-center justify-center gap-2.5 flex-wrap px-2">
              {categories.slice(0, 5).map((cat, idx) => (
                <CategoryIconDieCut
                  key={cat}
                  category={cat}
                  rotateDeg={stickerAngles[idx % stickerAngles.length]!}
                />
              ))}
            </div>
          )}

          {onExportPng && (
            <div className="flex justify-center pt-0.5">
              <ChromeButton
                type="button"
                size="md"
                fullWidth={false}
                loading={isExporting}
                onClick={() =>
                  void onExportPng({ shuffleSeed, modeOverrides, positionOffsets })
                }
                icon={<Share2 className="w-4 h-4 shrink-0" />}
                className="px-5"
              >
                {isExporting ? 'Generando PNG 9:16...' : 'Descargar / Compartir PNG 9:16'}
              </ChromeButton>
            </div>
          )}
        </div>
      )}
    </article>
  )
}
