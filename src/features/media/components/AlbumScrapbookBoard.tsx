import {
  Clock,
  Compass,
  Dices,
  Download,
  Flame,
  Footprints,
  Heart,
  HeartHandshake,
  ImageOff,
  Moon,
  Music,
  Share2,
  Sparkles,
  Sun,
} from 'lucide-react'
import { useState, type ComponentType } from 'react'
import { ACTIVITY_CATEGORY_META, type ActivityCategory } from '../../../../shared'
import { ChromeButton, GlassPanel } from '../../../components/ui'
import { useSignedMediaUrl } from '../hooks/useSignedMediaUrl'
import type { CollageTheme } from '../utils/collage-renderer'

export interface ScrapbookPhotoItem {
  id: string
  mediaKey: string
  dateLabel: string
}

interface AlbumScrapbookBoardProps {
  title: string
  subtitle: string
  stampTop: string
  stampBottom: string
  photos: ScrapbookPhotoItem[]
  categories: ActivityCategory[]
  activitiesCount: number
  isExporting: boolean
  onExportPng: (theme: CollageTheme) => Promise<void>
}

const CATEGORY_ICON_MAP: Record<ActivityCategory, ComponentType<{ className?: string }>> = {
  getting_to_know: Sparkles,
  memories: Clock,
  future: Compass,
  gratitude: HeartHandshake,
  life_values: Flame,
  music: Music,
  romance: Heart,
  play: Dices,
  together_irl: Footprints,
  daily_checkin: Sun,
}

function PolaroidPhotoTile({
  mediaKey,
  dateLabel,
  rotateDeg,
  compact = false,
  showTape = true,
}: {
  mediaKey: string
  dateLabel: string
  rotateDeg: number
  compact?: boolean
  showTape?: boolean
}) {
  const { viewUrl, isLoading, error, refreshUrl } = useSignedMediaUrl(mediaKey)
  const [retried, setRetried] = useState(false)

  return (
    <div
      className="relative select-none transition-transform duration-300 ease-out group-hover:scale-[1.015]"
      style={{ transform: `rotate(${rotateDeg}deg)` }}
    >
      {/* Cinta translúcida esmerilada en el borde superior */}
      {showTape && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-20 rounded-[2px] border border-white/80 backdrop-blur-[2px]"
          style={{
            width: compact ? '46px' : '64px',
            height: compact ? '13px' : '17px',
            transform: `translateX(-50%) rotate(${rotateDeg > 0 ? -4 : 4}deg)`,
            background:
              'linear-gradient(135deg, rgba(255,255,255,0.72) 0%, rgba(241,245,249,0.52) 55%, rgba(255,255,255,0.68) 100%)',
            boxShadow: '0 2px 6px rgba(15, 23, 42, 0.10)',
          }}
        />
      )}

      {/* Marco Polaroid en papel fotográfico blanco brillante */}
      <div
        className={`relative overflow-hidden border border-slate-200/85 ${
          compact ? 'rounded-[8px] p-[6px] pb-[20px]' : 'rounded-[11px] p-[9px] pb-[28px]'
        }`}
        style={{
          background: 'linear-gradient(148deg, #FFFFFF 0%, #F6F7FA 58%, #E9ECF2 100%)',
          boxShadow:
            '0 14px 28px -8px rgba(15, 23, 42, 0.22), 0 4px 10px -2px rgba(15, 23, 42, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.95)',
        }}
      >
        {/* Ventana fotográfica */}
        <div className="relative aspect-square w-full overflow-hidden rounded-[3px] bg-slate-100 ring-1 ring-slate-900/10">
          {isLoading ? (
            <div className="w-full h-full bg-[var(--brand-blush)]/65 animate-pulse" />
          ) : error || !viewUrl ? (
            <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400">
              <ImageOff className="w-5 h-5" />
            </div>
          ) : (
            <img
              src={viewUrl}
              alt={`Recuerdo ${dateLabel}`}
              loading="lazy"
              decoding="async"
              onError={() => {
                if (!retried) {
                  setRetried(true)
                  void refreshUrl()
                }
              }}
              className="w-full h-full object-cover"
            />
          )}
        </div>

        {/* Fecha corta en el pie del Polaroid */}
        <p
          className={`text-center font-ui-soft font-semibold tracking-tight text-slate-600 truncate ${
            compact ? 'text-[9px] mt-1' : 'text-[11px] mt-1.5'
          }`}
        >
          {dateLabel}
        </p>

        {/* Reflejo especular diagonal brillante (papel fotográfico) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(125deg, transparent 48%, rgba(255,255,255,0.42) 60%, rgba(255,255,255,0.72) 66%, transparent 76%)',
          }}
        />
      </div>
    </div>
  )
}

function ChromeHeartDieCutBadge({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none inline-flex items-center justify-center rounded-full bg-white p-[4px] ${className}`}
      style={{
        boxShadow: '0 8px 18px rgba(15, 23, 42, 0.22)',
      }}
    >
      <div
        className="w-9 h-9 rounded-full flex items-center justify-center border border-white/90"
        style={{
          background:
            'radial-gradient(circle at 30% 25%, #FFFFFF 0%, #C7D8F4 26%, #3B4D75 54%, #131A2C 74%, #B9CEEE 94%)',
        }}
      >
        <Heart className="w-4 h-4 text-white fill-white/85 drop-shadow-xs" />
      </div>
    </div>
  )
}

function DateStampDieCut({ top, bottom }: { top: string; bottom: string }) {
  return (
    <div
      className="select-none shrink-0 rounded-[14px] bg-white p-[4px]"
      style={{
        transform: 'rotate(5deg)',
        boxShadow: '0 8px 18px rgba(15, 23, 42, 0.16)',
      }}
    >
      <div className="rounded-[10px] bg-[#FFF5F9] border-[1.5px] border-dashed border-[var(--brand-magenta)] px-2.5 py-1 text-center leading-tight">
        <p className="text-[8px] font-extrabold tracking-[0.12em] uppercase text-[var(--brand-magenta)]">
          {top}
        </p>
        <p className="text-[11px] font-extrabold tracking-tight text-slate-900">{bottom}</p>
      </div>
    </div>
  )
}

function CategoryIconDieCut({
  category,
  rotateDeg,
}: {
  category: ActivityCategory
  rotateDeg: number
}) {
  const meta = ACTIVITY_CATEGORY_META[category]
  const Icon = CATEGORY_ICON_MAP[category]

  return (
    <div
      title={meta.label}
      className="select-none inline-flex items-center justify-center rounded-full bg-white p-[3.5px]"
      style={{
        transform: `rotate(${rotateDeg}deg)`,
        boxShadow: '0 6px 14px rgba(15, 23, 42, 0.18)',
      }}
    >
      <div
        className="relative w-8 h-8 rounded-full flex items-center justify-center text-white overflow-hidden"
        style={{
          background: `linear-gradient(135deg, ${meta.color} 0%, #1E1B4B 100%)`,
        }}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 w-6 h-3 rounded-full bg-white/30"
        />
        <Icon className="w-3.5 h-3.5 relative z-10" />
      </div>
    </div>
  )
}

export function AlbumScrapbookBoard({
  title,
  subtitle,
  stampTop,
  stampBottom,
  photos,
  categories,
  activitiesCount,
  isExporting,
  onExportPng,
}: AlbumScrapbookBoardProps) {
  const [isExportOpen, setIsExportOpen] = useState(false)
  const [exportTheme, setExportTheme] = useState<CollageTheme>('light')

  const angles = [-5, 4.2, -3.5, 4.8, -6, 3, -4.2, 5.2, -2.8, 3.8, -4.6, 2.6]
  const stickerAngles = [-8, 6, -5, 9, -7]

  return (
    <article className="w-full space-y-3 py-2">
      {/* Cabecera ligera directamente sobre el fondo de la app + sello de fecha */}
      <div className="flex items-center justify-between gap-3 px-1">
        <div>
          <h4 className="font-brand-tagline text-[16px] font-bold tracking-[-0.015em] text-[var(--brand-text)]">
            {title}
          </h4>
          <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85">{subtitle}</p>
        </div>
        <DateStampDieCut top={stampTop} bottom={stampBottom} />
      </div>

      {/* Tablero interactivo de Polaroids + stickers directamente sobre LiquidSilkBackground */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isExportOpen}
        aria-label={`Abrir opciones de descarga para ${title}`}
        onClick={() => setIsExportOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setIsExportOpen((prev) => !prev)
          }
        }}
        className="group relative w-full py-4 px-1 cursor-pointer focus:outline-none"
      >
        {photos.length === 0 ? (
          <div className="relative flex flex-col items-center justify-center py-6 gap-4">
            <ChromeHeartDieCutBadge className="scale-125 -rotate-6" />
            {categories.length > 0 && (
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                {categories.map((cat, idx) => (
                  <CategoryIconDieCut
                    key={cat}
                    category={cat}
                    rotateDeg={stickerAngles[idx % stickerAngles.length]!}
                  />
                ))}
              </div>
            )}
            <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/80">
              {activitiesCount} {activitiesCount === 1 ? 'recuerdo revelado' : 'recuerdos revelados'}{' '}
              · Sin fotos aún
            </p>
          </div>
        ) : photos.length === 1 ? (
          <div className="relative flex justify-center py-2">
            <div className="relative w-[228px]">
              <PolaroidPhotoTile
                mediaKey={photos[0]!.mediaKey}
                dateLabel={photos[0]!.dateLabel}
                rotateDeg={-2.5}
              />
              <ChromeHeartDieCutBadge className="absolute -top-3 -left-3 -rotate-12 z-20" />
            </div>
          </div>
        ) : photos.length === 2 ? (
          <div className="relative flex items-center justify-center py-2">
            <div className="w-[168px] -mr-4 -mt-3 z-10">
              <PolaroidPhotoTile
                mediaKey={photos[0]!.mediaKey}
                dateLabel={photos[0]!.dateLabel}
                rotateDeg={-5.2}
              />
            </div>
            <div className="w-[168px] -ml-4 mt-5 z-20 relative">
              <PolaroidPhotoTile
                mediaKey={photos[1]!.mediaKey}
                dateLabel={photos[1]!.dateLabel}
                rotateDeg={4.5}
              />
              <ChromeHeartDieCutBadge className="absolute -top-4 -right-2 rotate-12 z-30" />
            </div>
          </div>
        ) : photos.length <= 4 ? (
          <div className="relative grid grid-cols-2 gap-x-2 gap-y-1 max-w-[330px] mx-auto py-1">
            {photos.map((photo, idx) => (
              <div key={photo.id} className={idx % 2 === 1 ? 'mt-3' : ''}>
                <PolaroidPhotoTile
                  mediaKey={photo.mediaKey}
                  dateLabel={photo.dateLabel}
                  rotateDeg={angles[idx % angles.length]!}
                  showTape={idx !== 2}
                />
              </div>
            ))}
            <ChromeHeartDieCutBadge className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-6 z-30" />
          </div>
        ) : (
          /* Mosaico Yope superpuesto (5 a 12 fotos) */
          <div className="relative grid grid-cols-3 gap-x-1 gap-y-0.5 max-w-[360px] mx-auto py-1">
            {photos.slice(0, 12).map((photo, idx) => (
              <div
                key={photo.id}
                className={idx % 3 === 1 ? '-mt-1 z-20' : 'mt-2 z-10'}
              >
                <PolaroidPhotoTile
                  mediaKey={photo.mediaKey}
                  dateLabel={photo.dateLabel}
                  rotateDeg={angles[idx % angles.length]!}
                  compact
                  showTape={idx % 3 === 0 || idx === 4}
                />
              </div>
            ))}
            <ChromeHeartDieCutBadge className="absolute -bottom-2 -left-1 -rotate-12 z-30" />
          </div>
        )}

        {/* Fila de stickers die-cut con íconos de categoría (sin texto de respuestas) */}
        {photos.length > 0 && categories.length > 0 && (
          <div className="mt-3 flex items-center justify-center gap-2.5">
            {categories.map((cat, idx) => (
              <CategoryIconDieCut
                key={cat}
                category={cat}
                rotateDeg={stickerAngles[idx % stickerAngles.length]!}
              />
            ))}
          </div>
        )}

        {!isExportOpen && (
          <p className="mt-3 text-center text-[11px] font-ui-soft text-[var(--brand-text-muted)]/75 flex items-center justify-center gap-1">
            <Download className="w-3 h-3 text-[var(--brand-magenta)]" />
            <span>Toca las fotos para descargarlas en PNG con stickers</span>
          </p>
        )}
      </div>

      {/* Barra flotante de descarga / compartido PNG al tocar las Polaroids */}
      {isExportOpen && (
        <GlassPanel radius={22} padding="sm" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-ui-soft font-medium text-[var(--brand-text-muted)]">
              Fondo del PNG 9:16
            </span>
            <div className="glass-chip inline-flex items-center rounded-full p-0.5 text-[11px] font-ui-soft">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setExportTheme('light')
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                  exportTheme === 'light'
                    ? 'bg-[var(--brand-blush)]/90 text-[var(--brand-text)] font-semibold shadow-2xs'
                    : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)]'
                }`}
              >
                <Sun className="w-3 h-3" />
                <span>Claro</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setExportTheme('night')
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                  exportTheme === 'night'
                    ? 'bg-[var(--brand-text)] text-white font-semibold shadow-2xs'
                    : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)]'
                }`}
              >
                <Moon className="w-3 h-3" />
                <span>Noche</span>
              </button>
            </div>
          </div>

          <ChromeButton
            size="sm"
            loading={isExporting}
            onClick={(e) => {
              e.stopPropagation()
              void onExportPng(exportTheme)
            }}
            icon={<Share2 className="w-3.5 h-3.5 shrink-0" />}
          >
            {isExporting ? 'Preparando PNG...' : 'Descargar / Compartir PNG'}
          </ChromeButton>
        </GlassPanel>
      )}
    </article>
  )
}
