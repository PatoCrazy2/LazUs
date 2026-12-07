import { Calendar, Download, Images } from 'lucide-react'
import { useState } from 'react'
import type {
  MonthlyCollageItem,
  MonthlyCollageLockInfo,
  WeeklyCollageItem,
} from '../../../../shared'
import { GlassPanel } from '../../../components/ui'
import { useAuth } from '../../auth/hooks/useAuth'
import { useCouple } from '../../couple/hooks/useCouple'
import { useMonthlyCollages } from '../hooks/useMonthlyCollages'
import { useWeeklyCollages } from '../hooks/useWeeklyCollages'
import {
  extractStickerCategories,
  extractWeeklyPhotoEntries,
  formatMonthLabel,
  formatMonthStampParts,
  formatShortDateLabel,
  formatWeekRangeLabel,
  renderMonthlyCollageCanvas,
  renderWeeklyCollageCanvas,
  shareOrDownloadCollageImage,
} from '../utils/collage-renderer'
import type { MonthlyWallLayoutPrefs } from '../utils/yope-layout'
import { AlbumScrapbookBoard } from './AlbumScrapbookBoard'
import { MonthlyYopeWall } from './MonthlyYopeWall'

export type AlbumPeriod = 'weekly' | 'monthly'

interface MomentsGalleryViewProps {
  collages: WeeklyCollageItem[]
  isLoading: boolean
  onExportWeekly: (collage: WeeklyCollageItem) => Promise<void>
  monthlyCollages?: MonthlyCollageItem[]
  currentMonthLock?: MonthlyCollageLockInfo | null
  isMonthlyLoading?: boolean
  onExportMonthly?: (
    collage: MonthlyCollageItem,
    layoutPrefs?: MonthlyWallLayoutPrefs
  ) => Promise<void>
  initialPeriod?: AlbumPeriod
  exportingId: string | null
  feedbackMessage: string | null
  errorMessage: string | null
}

export function MomentsGalleryView({
  collages,
  isLoading,
  onExportWeekly,
  monthlyCollages = [],
  currentMonthLock = null,
  isMonthlyLoading = false,
  onExportMonthly,
  initialPeriod = 'weekly',
  exportingId,
  feedbackMessage,
  errorMessage,
}: MomentsGalleryViewProps) {
  const [period, setPeriod] = useState<AlbumPeriod>(initialPeriod)

  const lockedCurrentMonthItem =
    currentMonthLock && !currentMonthLock.is_unlocked
      ? monthlyCollages.find((c) => c.month_key === currentMonthLock.month_key) ?? null
      : null

  const unlockedMonthlyCollages = monthlyCollages.filter((c) => c.is_unlocked)

  return (
    <section className="w-full space-y-4 text-left">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <Images className="w-4 h-4 text-[var(--brand-magenta)]" />
          <h3 className="font-brand-tagline text-[15px] font-bold tracking-[-0.01em] text-[var(--brand-text)]">
            Nuestros Momentos
          </h3>
        </div>

        {/* Selector de periodo: Semanal | Mensual */}
        <div
          role="tablist"
          aria-label="Periodo del álbum"
          className="glass-chip inline-flex items-center rounded-full p-0.5 text-[11px] font-ui-soft"
        >
          <button
            type="button"
            role="tab"
            aria-selected={period === 'weekly'}
            onClick={() => setPeriod('weekly')}
            className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
              period === 'weekly'
                ? 'bg-[var(--brand-blush)]/90 text-[var(--brand-magenta)] font-semibold shadow-2xs'
                : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)]'
            }`}
          >
            Semanal
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={period === 'monthly'}
            onClick={() => setPeriod('monthly')}
            className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
              period === 'monthly'
                ? 'bg-[var(--brand-blush)]/90 text-[var(--brand-magenta)] font-semibold shadow-2xs'
                : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)]'
            }`}
          >
            Mensual
          </button>
        </div>
      </div>

      {period === 'weekly' ? (
        isLoading ? (
          <GlassPanel
            radius={26}
            padding="md"
            className="text-xs font-ui-soft text-[var(--brand-text-muted)]/75"
          >
            Cargando tu álbum semanal...
          </GlassPanel>
        ) : collages.length === 0 ? (
          <GlassPanel radius={26} padding="md" className="text-center space-y-1">
            <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
              Tu álbum semanal te espera
            </p>
            <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80">
              Al revelar retos de la semana, sus fotos Polaroid y stickers aparecerán aquí listos
              para guardar.
            </p>
          </GlassPanel>
        ) : (
          <div className="space-y-6 divide-y divide-white/45">
            {collages.map((collage) => {
              const rangeLabel = formatWeekRangeLabel(
                collage.week_start_date,
                collage.week_end_date
              )
              const photoEntries = extractWeeklyPhotoEntries(collage)
              const categories = extractStickerCategories(collage.highlights, undefined, 5)

              return (
                <div key={collage.id} className="pt-2 first:pt-0">
                  <AlbumScrapbookBoard
                    title={`Semana ${rangeLabel}`}
                    subtitle={`${collage.activities_count} ${
                      collage.activities_count === 1 ? 'recuerdo revelado' : 'recuerdos revelados'
                    }`}
                    stampTop="SEMANA"
                    stampBottom={formatShortDateLabel(collage.week_start_date).toUpperCase()}
                    photos={photoEntries.map((p, idx) => ({
                      id: `${collage.id}-${idx}-${p.mediaKey}`,
                      mediaKey: p.mediaKey,
                      dateLabel: p.dateLabel,
                    }))}
                    categories={categories}
                    activitiesCount={collage.activities_count}
                    isExporting={exportingId === collage.id}
                    onExportPng={() => onExportWeekly(collage)}
                  />
                </div>
              )
            })}
          </div>
        )
      ) : isMonthlyLoading ? (
        <GlassPanel
          radius={26}
          padding="md"
          className="text-xs font-ui-soft text-[var(--brand-text-muted)]/75"
        >
          Cargando álbum mensual...
        </GlassPanel>
      ) : (
        <div className="space-y-6 divide-y divide-white/45">
          {/* Mes en curso en construcción (crece foto a foto desde el día 1, sin Polaroids) */}
          {currentMonthLock && !currentMonthLock.is_unlocked && (() => {
            const monthLabel = formatMonthLabel(currentMonthLock.month_key)
            const stamp = formatMonthStampParts(currentMonthLock.month_key)
            const inProgressPhotos = (lockedCurrentMonthItem?.photos ?? []).slice(0, 12).map((p, idx) => ({
              id: `${lockedCurrentMonthItem?.id ?? currentMonthLock.month_key}-${idx}-${p.media_key}`,
              mediaKey: p.media_key,
              dateLabel: formatShortDateLabel(p.logical_date),
            }))

            return (
              <div className="pt-1">
                <MonthlyYopeWall
                  monthTitle={monthLabel}
                  stampTop={stamp.monthShort}
                  stampBottom={stamp.year}
                  photos={inProgressPhotos}
                  categories={[]}
                  activitiesCount={lockedCurrentMonthItem?.activities_count ?? 0}
                  photosCount={lockedCurrentMonthItem?.photos_count ?? inProgressPhotos.length}
                  isUnlocked={false}
                  lockInfo={currentMonthLock}
                />
              </div>
            )
          })()}

          {/* Meses desbloqueados (últimos 3 días del mes o meses pasados): detalles finales + PNG 9:16 */}
          {unlockedMonthlyCollages.length > 0 ? (
            unlockedMonthlyCollages.map((collage) => {
              const monthLabel = formatMonthLabel(collage.month_key)
              const stamp = formatMonthStampParts(collage.month_key)
              const categories = extractStickerCategories(
                collage.highlights,
                collage.top_categories,
                5
              )

              return (
                <div key={collage.id} className="pt-4 first:pt-1">
                  <MonthlyYopeWall
                    monthTitle={monthLabel}
                    stampTop={stamp.monthShort}
                    stampBottom={stamp.year}
                    photos={collage.photos.slice(0, 12).map((p, idx) => ({
                      id: `${collage.id}-${idx}-${p.media_key}`,
                      mediaKey: p.media_key,
                      dateLabel: formatShortDateLabel(p.logical_date),
                    }))}
                    categories={categories}
                    activitiesCount={collage.activities_count}
                    photosCount={collage.photos_count}
                    isUnlocked={true}
                    isExporting={exportingId === collage.id}
                    onExportPng={(layoutPrefs) =>
                      onExportMonthly ? onExportMonthly(collage, layoutPrefs) : Promise.resolve()
                    }
                  />
                </div>
              )
            })
          ) : !currentMonthLock || currentMonthLock.is_unlocked ? (
            <GlassPanel radius={26} padding="md" className="text-center space-y-1.5">
              <Calendar className="w-5 h-5 text-[var(--brand-magenta)] mx-auto opacity-80" />
              <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
                Tu mural mensual te espera
              </p>
              <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80">
                Al revelar fotos durante el mes, aquí aparecerá su mural tipo Yope listo para
                compartir.
              </p>
            </GlassPanel>
          ) : null}
        </div>
      )}

      {feedbackMessage && (
        <p className="text-xs text-emerald-700 px-1 flex items-center gap-1.5">
          <Download className="w-3.5 h-3.5" />
          <span>{feedbackMessage}</span>
        </p>
      )}
      {errorMessage && <p className="text-xs text-rose-600 px-1">{errorMessage}</p>}
    </section>
  )
}

export function MomentsGallery() {
  const { user } = useAuth()
  const { partner } = useCouple()
  const { collages, isLoading } = useWeeklyCollages()
  const {
    collages: monthlyCollages,
    currentMonthLock,
    isLoading: isMonthlyLoading,
  } = useMonthlyCollages()

  const [exportingId, setExportingId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const handleExportWeekly = async (collage: WeeklyCollageItem) => {
    setExportingId(collage.id)
    setFeedback(null)
    setExportError(null)

    try {
      const blob = await renderWeeklyCollageCanvas(collage, {
        myName: user?.displayName,
        partnerName: partner?.display_name,
      })
      const outcome = await shareOrDownloadCollageImage({
        blob,
        filename: `lazus-semana-${collage.week_start_date}.png`,
        title: 'Nuestro Álbum Semanal · LazUs',
        text: 'Nuestras Polaroids de la semana ❤️',
      })
      if (outcome === 'shared') {
        setFeedback('PNG compartido ✨')
      } else if (outcome === 'downloaded') {
        setFeedback('PNG descargado en tu dispositivo')
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Error al exportar el PNG')
    } finally {
      setExportingId(null)
    }
  }

  const handleExportMonthly = async (
    collage: MonthlyCollageItem,
    layoutPrefs?: MonthlyWallLayoutPrefs
  ) => {
    setExportingId(collage.id)
    setFeedback(null)
    setExportError(null)

    try {
      const label = formatMonthLabel(collage.month_key)
      const blob = await renderMonthlyCollageCanvas(collage, {
        myName: user?.displayName,
        partnerName: partner?.display_name,
        layoutPrefs,
      })
      const outcome = await shareOrDownloadCollageImage({
        blob,
        filename: `lazus-mes-${collage.month_key}.png`,
        title: `Nuestro Mural de ${label} · LazUs`,
        text: `Nuestro mural de ${label} ❤️`,
      })
      if (outcome === 'shared') {
        setFeedback('PNG mensual compartido ✨')
      } else if (outcome === 'downloaded') {
        setFeedback('PNG mensual descargado en tu dispositivo')
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Error al exportar el PNG mensual')
    } finally {
      setExportingId(null)
    }
  }

  return (
    <MomentsGalleryView
      collages={collages}
      isLoading={isLoading}
      onExportWeekly={handleExportWeekly}
      monthlyCollages={monthlyCollages}
      currentMonthLock={currentMonthLock}
      isMonthlyLoading={isMonthlyLoading}
      onExportMonthly={handleExportMonthly}
      exportingId={exportingId}
      feedbackMessage={feedback}
      errorMessage={exportError}
    />
  )
}
