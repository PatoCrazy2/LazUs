import { Camera, ImageOff, Lock, Share2, Sparkles } from 'lucide-react'
import type { ActivityCategory, MonthlyCollageLockInfo } from '../../../../shared'
import { ChromeButton } from '../../../components/ui'
import { useSubjectCutout } from '../hooks/useSubjectCutout'
import { computeMonthlyYopeWallSlots, type YopeWallSlot } from '../utils/yope-layout'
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
  onExportPng?: () => Promise<void>
}

/**
 * Sombra natural suave para siluetas recortadas flotando sobre el mural estilo Yope
 * (sin contorno blanco artificial).
 */
const SILHOUETTE_DEPTH_FILTER = 'drop-shadow(0 8px 16px rgba(15, 23, 42, 0.28))'

function YopeCutoutTile({
  photo,
  slot,
}: {
  photo: MonthlyYopePhotoItem
  slot: YopeWallSlot
}) {
  const { cutoutUrl, mode, isLoading, error } = useSubjectCutout(photo.mediaKey)
  const isBackdropTile = mode === 'organic_fallback'
  // 2 capas: paisajes/escenas completas forman el tapiz base; siluetas flotan encima
  const effectiveZIndex = isBackdropTile ? slot.zOrder : 20 + slot.zOrder

  return (
    <div
      data-cutout-tile="true"
      data-cutout-mode={mode ?? 'loading'}
      data-cutout-scale={slot.scale}
      className="absolute flex items-center justify-center select-none pointer-events-none transition-transform duration-500 ease-out"
      style={{
        left: `${slot.cxPct}%`,
        top: `${slot.cyPct}%`,
        width: `${isBackdropTile ? Math.min(92, Math.round(slot.widthPct * 1.15)) : slot.widthPct}%`,
        height: `${isBackdropTile ? Math.min(62, Math.round(slot.maxHeightPct * 1.12)) : slot.maxHeightPct}%`,
        zIndex: effectiveZIndex,
        transform: `translate(-50%, -50%) rotate(${slot.angleDeg}deg)`,
      }}
    >
      {isLoading ? (
        <div
          aria-label="Preparando recorte"
          className="w-[74%] h-[78%] rounded-2xl bg-white/40 border border-white/65 backdrop-blur-xs animate-pulse shadow-sm"
        />
      ) : error || !cutoutUrl ? (
        <div className="w-12 h-12 rounded-full bg-white/75 border border-white flex items-center justify-center text-slate-400 shadow-xs">
          <ImageOff className="w-4 h-4" />
        </div>
      ) : isBackdropTile ? (
        <img
          src={cutoutUrl}
          alt={`Recuerdo ${photo.dateLabel}`}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="w-full h-full object-cover rounded-[4px] select-none shadow-[0_8px_22px_rgba(15,23,42,0.22)]"
        />
      ) : (
        <img
          src={cutoutUrl}
          alt={`Recuerdo ${photo.dateLabel}`}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="max-w-full max-h-full w-auto h-auto object-contain select-none"
          style={{ filter: SILHOUETTE_DEPTH_FILTER }}
        />
      )}
    </div>
  )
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
  const visiblePhotos = photos.slice(0, 12)
  const slots = computeMonthlyYopeWallSlots(visiblePhotos.length)
  const stickerAngles = [-9, 6, -5, 8, -7]

  const stageHeightClass =
    visiblePhotos.length === 0
      ? 'min-h-[220px]'
      : visiblePhotos.length <= 2
        ? 'min-h-[320px] sm:min-h-[380px]'
        : visiblePhotos.length <= 6
          ? 'min-h-[400px] sm:min-h-[460px]'
          : 'min-h-[470px] sm:min-h-[540px]'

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
      className="w-full space-y-3 py-2"
    >
      {/* Cabecera ligera sobre LiquidSilkBackground */}
      <div className="flex items-center justify-between gap-3 px-1">
        <div>
          <h4 className="font-brand-tagline text-[16px] font-bold tracking-[-0.015em] text-[var(--brand-text)]">
            {monthTitle}
          </h4>
          <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85">{subtitle}</p>
        </div>

        {isUnlocked ? (
          <DateStampDieCut top={stampTop} bottom={stampBottom} />
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full border bg-white/75 text-[var(--brand-text-muted)] border-white/90 shadow-2xs">
            <Lock className="w-3 h-3 text-[var(--brand-magenta)]" />
            <span>En progreso</span>
          </span>
        )}
      </div>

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

      {/* Lienzo Mural Yope edge-to-edge (cubre todo el ancho, sin Polaroids) */}
      <div
        className={`relative -mx-4 sm:-mx-5 overflow-hidden ${stageHeightClass} flex items-center justify-center`}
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
            {visiblePhotos.map((photo, idx) => (
              <YopeCutoutTile key={photo.id} photo={photo} slot={slots[idx]!} />
            ))}

            {/* Detalles finales revelados solo en los últimos 3 días del mes o meses pasados */}
            {isUnlocked && (
              <>
                <ChromeHeartDieCutBadge className="absolute bottom-3 left-4 z-40 -rotate-12" />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-3 right-4 z-40 inline-flex items-center gap-1 rounded-full bg-white/85 border border-white px-2.5 py-1 text-[10px] font-bold tracking-wide text-[var(--brand-magenta)] shadow-sm"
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
        <div className="space-y-3 pt-1">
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
                onClick={() => void onExportPng()}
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
