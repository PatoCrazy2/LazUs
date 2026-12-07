import {
  Calendar,
  Download,
  Images,
  Lock,
  Moon,
  RefreshCw,
  Share2,
  Sparkles,
  Sun,
} from 'lucide-react'
import { useState } from 'react'
import {
  ACTIVITY_CATEGORY_META,
  type MonthlyCollageItem,
  type MonthlyCollageLockInfo,
  type WeeklyCollageItem,
} from '../../../../shared'
import { ChromeButton, CrystalPillButton, GlassPanel } from '../../../components/ui'
import { mediaApi } from '../api/media.api'
import { useMonthlyCollages } from '../hooks/useMonthlyCollages'
import { useWeeklyCollages } from '../hooks/useWeeklyCollages'
import {
  formatMonthLabel,
  formatShortDateLabel,
  formatWeekRangeLabel,
  shareOrDownloadCollageImage,
  type CollageTheme,
} from '../utils/collage-renderer'
import { PrivateMediaImage } from './PrivateMediaImage'

export type AlbumPeriod = 'weekly' | 'monthly'

interface MomentsGalleryViewProps {
  collages: WeeklyCollageItem[]
  isLoading: boolean
  isRendering: boolean
  onGenerate: (collage: WeeklyCollageItem, theme: CollageTheme) => Promise<void>
  onShare: (collage: WeeklyCollageItem) => Promise<void>
  monthlyCollages?: MonthlyCollageItem[]
  currentMonthLock?: MonthlyCollageLockInfo | null
  isMonthlyLoading?: boolean
  isMonthlyRendering?: boolean
  onGenerateMonthly?: (collage: MonthlyCollageItem, theme: CollageTheme) => Promise<void>
  onShareMonthly?: (collage: MonthlyCollageItem) => Promise<void>
  initialPeriod?: AlbumPeriod
  sharingId: string | null
  feedbackMessage: string | null
  errorMessage: string | null
}

export function MomentsGalleryView({
  collages,
  isLoading,
  isRendering,
  onGenerate,
  onShare,
  monthlyCollages = [],
  currentMonthLock = null,
  isMonthlyLoading = false,
  isMonthlyRendering = false,
  onGenerateMonthly,
  onShareMonthly,
  initialPeriod = 'weekly',
  sharingId,
  feedbackMessage,
  errorMessage,
}: MomentsGalleryViewProps) {
  const [period, setPeriod] = useState<AlbumPeriod>(initialPeriod)
  const [selectedTheme, setSelectedTheme] = useState<CollageTheme>('light')

  const showThemeSelector =
    (period === 'weekly' && collages.length > 0) ||
    (period === 'monthly' && monthlyCollages.some((c) => c.is_unlocked))

  const lockedCurrentMonthItem =
    currentMonthLock && !currentMonthLock.is_unlocked
      ? monthlyCollages.find((c) => c.month_key === currentMonthLock.month_key) ?? null
      : null

  const unlockedMonthlyCollages = monthlyCollages.filter((c) => c.is_unlocked)

  return (
    <section className="w-full space-y-3 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <Images className="w-4 h-4 text-[var(--brand-magenta)]" />
          <h3 className="font-brand-tagline text-[15px] font-bold tracking-[-0.01em] text-[var(--brand-text)]">
            Nuestros Momentos
          </h3>
        </div>

        <div className="flex items-center gap-1.5">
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
              className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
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
              className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                period === 'monthly'
                  ? 'bg-[var(--brand-blush)]/90 text-[var(--brand-magenta)] font-semibold shadow-2xs'
                  : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)]'
              }`}
            >
              Mensual
            </button>
          </div>

          {/* Selector de tema para la tarjeta 9:16: Claro | Noche */}
          {showThemeSelector && (
            <div
              aria-label="Tema del collage"
              className="glass-chip inline-flex items-center rounded-full p-0.5 text-[11px] font-ui-soft"
            >
              <button
                type="button"
                onClick={() => setSelectedTheme('light')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full transition-all cursor-pointer ${
                  selectedTheme === 'light'
                    ? 'bg-[var(--brand-blush)]/90 text-[var(--brand-text)] font-semibold shadow-2xs'
                    : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)]'
                }`}
              >
                <Sun className="w-3 h-3" />
                <span>Claro</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedTheme('night')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full transition-all cursor-pointer ${
                  selectedTheme === 'night'
                    ? 'bg-[var(--brand-text)] text-white font-semibold shadow-2xs'
                    : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)]'
                }`}
              >
                <Moon className="w-3 h-3" />
                <span>Noche</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {period === 'weekly' ? (
        isLoading ? (
          <GlassPanel
            radius={26}
            padding="md"
            className="text-xs font-ui-soft text-[var(--brand-text-muted)]/75"
          >
            Cargando collages semanales...
          </GlassPanel>
        ) : collages.length === 0 ? (
          <GlassPanel radius={26} padding="md" className="text-center space-y-1">
            <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
              Tu álbum semanal te espera
            </p>
            <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80">
              Al revelar retos de la semana, aquí podrás generar su collage 9:16 listo para guardar
              o compartir.
            </p>
          </GlassPanel>
        ) : (
          <div className="space-y-3">
            {collages.map((collage) => {
              const rangeLabel = formatWeekRangeLabel(
                collage.week_start_date,
                collage.week_end_date
              )
              const isRendered = collage.status === 'rendered' && Boolean(collage.media_key)
              const isSharingThis = sharingId === collage.id

              return (
                <GlassPanel
                  key={collage.id}
                  as="article"
                  radius={28}
                  padding="md"
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-brand-tagline text-[15px] font-bold text-[var(--brand-text)]">
                        Semana {rangeLabel}
                      </p>
                      <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/80">
                        {collage.activities_count}{' '}
                        {collage.activities_count === 1
                          ? 'recuerdo revelado'
                          : 'recuerdos revelados'}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border ${
                        isRendered
                          ? 'bg-emerald-50/85 text-emerald-700 border-emerald-200/80'
                          : 'bg-[var(--brand-blush)]/85 text-[var(--brand-magenta)] border-white/85'
                      }`}
                    >
                      {isRendered ? 'Guardado' : 'Listo para crear'}
                    </span>
                  </div>

                  {isRendered && collage.media_key ? (
                    <div className="space-y-3">
                      <div className="max-w-[260px] mx-auto">
                        <PrivateMediaImage
                          mediaKey={collage.media_key}
                          alt={`Collage semanal ${rangeLabel}`}
                          className="w-full aspect-[9/16] object-cover"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <ChromeButton
                          size="sm"
                          fullWidth={false}
                          className="flex-1"
                          loading={isSharingThis}
                          disabled={isRendering}
                          onClick={() => void onShare(collage)}
                          icon={<Share2 className="w-3.5 h-3.5 shrink-0" />}
                        >
                          Compartir / Guardar
                        </ChromeButton>

                        <CrystalPillButton
                          variant="compact"
                          disabled={isRendering || isSharingThis}
                          onClick={() => void onGenerate(collage, selectedTheme)}
                          title="Regenerar collage con el tema seleccionado"
                          icon={
                            <RefreshCw className={`w-3.5 h-3.5 ${isRendering ? 'animate-spin' : ''}`} />
                          }
                        >
                          Actualizar
                        </CrystalPillButton>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-[var(--brand-pink)]/50 bg-white/55 backdrop-blur-xs p-4 space-y-3 text-center">
                      <div className="space-y-1">
                        <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
                          ¡Su resumen semanal está listo!
                        </p>
                        <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85">
                          Armaremos su scrapbook Polaroid 9:16 con stickers die-cut, fotos, música y
                          sus mejores respuestas.
                        </p>
                      </div>
                      <ChromeButton
                        size="sm"
                        fullWidth={false}
                        loading={isRendering}
                        onClick={() => void onGenerate(collage, selectedTheme)}
                        icon={<Sparkles className="w-3.5 h-3.5 shrink-0" />}
                      >
                        {isRendering ? 'Creando collage HD...' : 'Generar collage 9:16'}
                      </ChromeButton>
                    </div>
                  )}
                </GlassPanel>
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
        <div className="space-y-3">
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
                  Se desbloquea el {formatShortDateLabel(currentMonthLock.unlocks_on)} para armar su
                  collage mensual tipo Yope con hasta 12 fotos y stickers.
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

          {/* Meses desbloqueados (mes actual en últimos 3 días + meses pasados) */}
          {unlockedMonthlyCollages.length > 0 ? (
            unlockedMonthlyCollages.map((collage) => {
              const monthLabel = formatMonthLabel(collage.month_key)
              const isRendered = collage.status === 'rendered' && Boolean(collage.media_key)
              const isSharingThis = sharingId === collage.id

              return (
                <GlassPanel
                  key={collage.id}
                  as="article"
                  radius={28}
                  padding="md"
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-brand-tagline text-[15px] font-bold text-[var(--brand-text)]">
                        {monthLabel}
                      </p>
                      <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/80">
                        {collage.activities_count}{' '}
                        {collage.activities_count === 1 ? 'recuerdo' : 'recuerdos'} ·{' '}
                        {collage.photos_count} {collage.photos_count === 1 ? 'foto' : 'fotos'}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border ${
                        isRendered
                          ? 'bg-emerald-50/85 text-emerald-700 border-emerald-200/80'
                          : 'bg-[var(--brand-blush)]/85 text-[var(--brand-magenta)] border-white/85'
                      }`}
                    >
                      {isRendered ? 'Guardado' : 'Desbloqueado'}
                    </span>
                  </div>

                  {collage.top_categories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {collage.top_categories.slice(0, 3).map((stat) => (
                        <span
                          key={stat.category}
                          className="text-[10px] font-ui-soft font-medium px-2 py-0.5 rounded-full bg-white/75 border border-white/90 text-[var(--brand-text-muted)]"
                        >
                          ✦ {ACTIVITY_CATEGORY_META[stat.category].label} · {stat.count}
                        </span>
                      ))}
                    </div>
                  )}

                  {isRendered && collage.media_key ? (
                    <div className="space-y-3">
                      <div className="max-w-[260px] mx-auto">
                        <PrivateMediaImage
                          mediaKey={collage.media_key}
                          alt={`Collage mensual ${monthLabel}`}
                          className="w-full aspect-[9/16] object-cover"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <ChromeButton
                          size="sm"
                          fullWidth={false}
                          className="flex-1"
                          loading={isSharingThis}
                          disabled={isMonthlyRendering}
                          onClick={() => void onShareMonthly?.(collage)}
                          icon={<Share2 className="w-3.5 h-3.5 shrink-0" />}
                        >
                          Compartir / Guardar
                        </ChromeButton>

                        <CrystalPillButton
                          variant="compact"
                          disabled={isMonthlyRendering || isSharingThis}
                          onClick={() => void onGenerateMonthly?.(collage, selectedTheme)}
                          title="Actualizar collage mensual con fotos nuevas o el tema seleccionado"
                          icon={
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${isMonthlyRendering ? 'animate-spin' : ''}`}
                            />
                          }
                        >
                          Actualizar
                        </CrystalPillButton>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-[var(--brand-pink)]/50 bg-white/55 backdrop-blur-xs p-4 space-y-3 text-center">
                      <div className="space-y-1">
                        <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
                          ¡Su álbum mensual está desbloqueado!
                        </p>
                        <p className="text-[11px] font-ui-soft text-[var(--brand-text-muted)]/85">
                          Compilaremos sus mejores fotos del mes en un mosaico Yope 9:16 con
                          stickers die-cut. Si suman más fotos antes de fin de mes, pueden
                          actualizarlo.
                        </p>
                      </div>
                      <ChromeButton
                        size="sm"
                        fullWidth={false}
                        loading={isMonthlyRendering}
                        onClick={() => void onGenerateMonthly?.(collage, selectedTheme)}
                        icon={<Sparkles className="w-3.5 h-3.5 shrink-0" />}
                      >
                        {isMonthlyRendering
                          ? 'Creando álbum mensual...'
                          : 'Generar álbum mensual 9:16'}
                      </ChromeButton>
                    </div>
                  )}
                </GlassPanel>
              )
            })
          ) : !currentMonthLock || currentMonthLock.is_unlocked ? (
            <GlassPanel radius={26} padding="md" className="text-center space-y-1.5">
              <Calendar className="w-5 h-5 text-[var(--brand-magenta)] mx-auto opacity-80" />
              <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
                Tu álbum mensual te espera
              </p>
              <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80">
                Al revelar recuerdos durante el mes, aquí aparecerá su collage mensual 9:16 al
                cierre de cada mes.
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
  const { collages, isLoading, renderCollage, isRendering, renderError } = useWeeklyCollages()
  const {
    collages: monthlyCollages,
    currentMonthLock,
    isLoading: isMonthlyLoading,
    renderMonthlyCollage,
    isRendering: isMonthlyRendering,
    renderError: monthlyRenderError,
  } = useMonthlyCollages()

  const [sharingId, setSharingId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [shareError, setShareError] = useState<string | null>(null)

  const handleGenerateWeekly = async (collage: WeeklyCollageItem, theme: CollageTheme) => {
    setFeedback(null)
    setShareError(null)
    await renderCollage({ collage, theme })
    setFeedback('Collage semanal guardado en tu Álbum ❤️')
  }

  const handleGenerateMonthly = async (collage: MonthlyCollageItem, theme: CollageTheme) => {
    setFeedback(null)
    setShareError(null)
    await renderMonthlyCollage({ collage, theme })
    setFeedback('Álbum mensual guardado ❤️')
  }

  const shareByMediaKey = async (params: {
    id: string
    mediaKey: string | null
    filename: string
    title: string
    text: string
  }) => {
    if (!params.mediaKey) return
    setSharingId(params.id)
    setFeedback(null)
    setShareError(null)

    try {
      const { view_url } = await mediaApi.requestViewUrl(params.mediaKey)
      const isSameOrigin =
        typeof window !== 'undefined' && view_url.startsWith(window.location.origin)
      const res = await fetch(view_url, {
        credentials: isSameOrigin ? 'include' : 'omit',
      })
      if (!res.ok) {
        throw new Error('No se pudo descargar el collage para compartir')
      }
      const blob = await res.blob()
      const outcome = await shareOrDownloadCollageImage({
        blob,
        filename: params.filename,
        title: params.title,
        text: params.text,
      })

      if (outcome === 'shared') {
        setFeedback('Collage compartido ✨')
      } else if (outcome === 'downloaded') {
        setFeedback('Collage descargado en tu dispositivo')
      }
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Error al compartir el collage')
    } finally {
      setSharingId(null)
    }
  }

  const handleShareWeekly = async (collage: WeeklyCollageItem) => {
    await shareByMediaKey({
      id: collage.id,
      mediaKey: collage.media_key,
      filename: `lazus-semana-${collage.week_start_date}.png`,
      title: 'Nuestro Álbum Semanal · LazUs',
      text: 'Nuestros mejores momentos de la semana ❤️',
    })
  }

  const handleShareMonthly = async (collage: MonthlyCollageItem) => {
    const label = formatMonthLabel(collage.month_key)
    await shareByMediaKey({
      id: collage.id,
      mediaKey: collage.media_key,
      filename: `lazus-mes-${collage.month_key}.png`,
      title: `Nuestro Álbum de ${label} · LazUs`,
      text: `Nuestros mejores momentos de ${label} ❤️`,
    })
  }

  const combinedError =
    shareError ||
    (renderError instanceof Error ? renderError.message : null) ||
    (monthlyRenderError instanceof Error ? monthlyRenderError.message : null)

  return (
    <MomentsGalleryView
      collages={collages}
      isLoading={isLoading}
      isRendering={isRendering}
      onGenerate={handleGenerateWeekly}
      onShare={handleShareWeekly}
      monthlyCollages={monthlyCollages}
      currentMonthLock={currentMonthLock}
      isMonthlyLoading={isMonthlyLoading}
      isMonthlyRendering={isMonthlyRendering}
      onGenerateMonthly={handleGenerateMonthly}
      onShareMonthly={handleShareMonthly}
      sharingId={sharingId}
      feedbackMessage={feedback}
      errorMessage={combinedError}
    />
  )
}
