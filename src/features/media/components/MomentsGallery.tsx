import { Calendar, Download, Images, Lock } from 'lucide-react'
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
  type CollageTheme,
} from '../utils/collage-renderer'
import { AlbumScrapbookBoard } from './AlbumScrapbookBoard'

export type AlbumPeriod = 'weekly' | 'monthly'

interface MomentsGalleryViewProps {
  collages: WeeklyCollageItem[]
  isLoading: boolean
  onExportWeekly: (collage: WeeklyCollageItem, theme: CollageTheme) => Promise<void>
  monthlyCollages?: MonthlyCollageItem[]
  currentMonthLock?: MonthlyCollageLockInfo | null
  isMonthlyLoading?: boolean
  onExportMonthly?: (collage: MonthlyCollageItem, theme: CollageTheme) => Promise<void>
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
                    onExportPng={(theme) => onExportWeekly(collage, theme)}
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
        <div className="space-y-5">
          {/* Estado bloqueado amable para el mes en curso (antes de los últimos 3 días) */}
          {currentMonthLock && !currentMonthLock.is_unlocked && (
            <GlassPanel as="article" radius={28} padding="md" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-brand-tagline text-[15px] font-bold text-[var(--brand-text)]">
                    {formatMonthLabel(currentMonthLock.month_key)}
                  </p>
                  <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/80">
                    {lockedCurrentMonthItem
                      ? `${lockedCurrentMonthItem.activities_count} ${
                          lockedCurrentMonthItem.activities_count === 1 ? 'recuerdo' : 'recuerdos'
                        } · ${lockedCurrentMonthItem.photos_count} ${
                          lockedCurrentMonthItem.photos_count === 1 ? 'foto' : 'fotos'
                        } acumuladas`
                      : 'Guardando sus recuerdos del mes'}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-1 rounded-full border bg-white/75 text-[var(--brand-text-muted)] border-white/90">
                  <Lock className="w-3 h-3 text-[var(--brand-magenta)]" />
                  <span>En camino</span>
                </span>
              </div>

              <div className="rounded-2xl border border-white/80 bg-white/55 backdrop-blur-xs p-4 space-y-2.5 text-center">
                <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
                  Disponible en {currentMonthLock.days_remaining}{' '}
                  {currentMonthLock.days_remaining === 1 ? 'día' : 'días'}, al cierre del mes
                </p>
                <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85">
                  Se desbloquea el {formatShortDateLabel(currentMonthLock.unlocks_on)} para mostrar
                  su mosaico mensual tipo Yope con hasta 12 fotos y stickers.
                </p>

                <div className="pt-1 space-y-1">
                  <div className="h-1.5 w-full rounded-full bg-[var(--brand-blush)]/70 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[var(--brand-magenta)] to-violet-500 transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            8,
                            Math.round(
                              (currentMonthLock.current_day /
                                Math.max(1, currentMonthLock.days_in_month - 2)) *
                                100
                            )
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-[10px] font-ui-soft text-[var(--brand-text-muted)]/75">
                    Día {currentMonthLock.current_day} de {currentMonthLock.days_in_month}
                  </p>
                </div>
              </div>
            </GlassPanel>
          )}

          {/* Meses desbloqueados en vivo sobre la app */}
          {unlockedMonthlyCollages.length > 0 ? (
            <div className="space-y-6 divide-y divide-white/45">
              {unlockedMonthlyCollages.map((collage) => {
                const monthLabel = formatMonthLabel(collage.month_key)
                const stamp = formatMonthStampParts(collage.month_key)
                const categories = extractStickerCategories(
                  collage.highlights,
                  collage.top_categories,
                  5
                )

                return (
                  <div key={collage.id} className="pt-2 first:pt-0">
                    <AlbumScrapbookBoard
                      title={monthLabel}
                      subtitle={`${collage.activities_count} ${
                        collage.activities_count === 1 ? 'recuerdo' : 'recuerdos'
                      } · ${collage.photos_count} ${collage.photos_count === 1 ? 'foto' : 'fotos'}`}
                      stampTop={stamp.monthShort}
                      stampBottom={stamp.year}
                      photos={collage.photos.slice(0, 12).map((p, idx) => ({
                        id: `${collage.id}-${idx}-${p.media_key}`,
                        mediaKey: p.media_key,
                        dateLabel: formatShortDateLabel(p.logical_date),
                      }))}
                      categories={categories}
                      activitiesCount={collage.activities_count}
                      isExporting={exportingId === collage.id}
                      onExportPng={(theme) =>
                        onExportMonthly ? onExportMonthly(collage, theme) : Promise.resolve()
                      }
                    />
                  </div>
                )
              })}
            </div>
          ) : !currentMonthLock || currentMonthLock.is_unlocked ? (
            <GlassPanel radius={26} padding="md" className="text-center space-y-1.5">
              <Calendar className="w-5 h-5 text-[var(--brand-magenta)] mx-auto opacity-80" />
              <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
                Tu álbum mensual te espera
              </p>
              <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80">
                Al revelar recuerdos durante el mes, aquí aparecerá su mosaico mensual al cierre de
                cada mes.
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

  const handleExportWeekly = async (collage: WeeklyCollageItem, theme: CollageTheme) => {
    setExportingId(collage.id)
    setFeedback(null)
    setExportError(null)

    try {
      const blob = await renderWeeklyCollageCanvas(collage, {
        myName: user?.displayName,
        partnerName: partner?.display_name,
        theme,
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

  const handleExportMonthly = async (collage: MonthlyCollageItem, theme: CollageTheme) => {
    setExportingId(collage.id)
    setFeedback(null)
    setExportError(null)

    try {
      const label = formatMonthLabel(collage.month_key)
      const blob = await renderMonthlyCollageCanvas(collage, {
        myName: user?.displayName,
        partnerName: partner?.display_name,
        theme,
      })
      const outcome = await shareOrDownloadCollageImage({
        blob,
        filename: `lazus-mes-${collage.month_key}.png`,
        title: `Nuestro Álbum de ${label} · LazUs`,
        text: `Nuestras Polaroids de ${label} ❤️`,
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
