import { Download, Images, Moon, RefreshCw, Share2, Sparkles, Sun } from 'lucide-react'
import { useState } from 'react'
import type { WeeklyCollageItem } from '../../../../shared'
import { ChromeButton, CrystalPillButton, GlassPanel } from '../../../components/ui'
import { mediaApi } from '../api/media.api'
import { useWeeklyCollages } from '../hooks/useWeeklyCollages'
import {
  formatWeekRangeLabel,
  shareOrDownloadCollageImage,
  type CollageTheme,
} from '../utils/collage-renderer'
import { PrivateMediaImage } from './PrivateMediaImage'

interface MomentsGalleryViewProps {
  collages: WeeklyCollageItem[]
  isLoading: boolean
  isRendering: boolean
  onGenerate: (collage: WeeklyCollageItem, theme: CollageTheme) => Promise<void>
  onShare: (collage: WeeklyCollageItem) => Promise<void>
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
  sharingId,
  feedbackMessage,
  errorMessage,
}: MomentsGalleryViewProps) {
  const [selectedTheme, setSelectedTheme] = useState<CollageTheme>('light')

  return (
    <section className="w-full space-y-3 text-left">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <Images className="w-4 h-4 text-[var(--brand-magenta)]" />
          <h3 className="font-brand-tagline text-[15px] font-bold tracking-[-0.01em] text-[var(--brand-text)]">
            Nuestros Momentos
          </h3>
        </div>

        {collages.length > 0 && (
          <div className="glass-chip inline-flex items-center rounded-full p-0.5 text-[11px] font-ui-soft">
            <button
              type="button"
              onClick={() => setSelectedTheme('light')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full transition-all cursor-pointer ${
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
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full transition-all cursor-pointer ${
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

      {isLoading ? (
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
            Al revelar retos de la semana, aquí podrás generar su collage 9:16 listo para guardar o
            compartir.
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
                        icon={<RefreshCw className={`w-3.5 h-3.5 ${isRendering ? 'animate-spin' : ''}`} />}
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
                        Compilaremos sus fotos y mejores frases en una tarjeta 9:16 privada.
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
  const [sharingId, setSharingId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [shareError, setShareError] = useState<string | null>(null)

  const handleGenerate = async (collage: WeeklyCollageItem, theme: CollageTheme) => {
    setFeedback(null)
    setShareError(null)
    await renderCollage({ collage, theme })
    setFeedback('Collage guardado en Nuestros Momentos ❤️')
  }

  const handleShare = async (collage: WeeklyCollageItem) => {
    if (!collage.media_key) return
    setSharingId(collage.id)
    setFeedback(null)
    setShareError(null)

    try {
      const { view_url } = await mediaApi.requestViewUrl(collage.media_key)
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
        filename: `lazus-semana-${collage.week_start_date}.png`,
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

  const combinedError =
    shareError || (renderError instanceof Error ? renderError.message : null)

  return (
    <MomentsGalleryView
      collages={collages}
      isLoading={isLoading}
      isRendering={isRendering}
      onGenerate={handleGenerate}
      onShare={handleShare}
      sharingId={sharingId}
      feedbackMessage={feedback}
      errorMessage={combinedError}
    />
  )
}
