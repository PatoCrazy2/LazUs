import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AlertCircle, Calendar, ChevronDown, Download, Loader2, Plus, X } from 'lucide-react'
import { type ChangeEvent, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  MonthlyCollageItem,
  MonthlyCollageLockInfo,
  WeeklyCollageItem,
} from '../../../../shared'
import { CrystalPillButton, GlassPanel } from '../../../components/ui'
import { extractFirstName } from '../../../lib/displayName'
import { useAuth } from '../../auth/hooks/useAuth'
import { useCouple } from '../../couple/hooks/useCouple'
import { useMonthlyCollages } from '../hooks/useMonthlyCollages'
import { useUploadMuralPhoto } from '../hooks/useUploadMuralPhoto'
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

const INITIAL_VISIBLE_WEEKS = 3
const WEEKLY_PAGE_INCREMENT = 3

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
  mode?: AlbumPeriod
  initialPeriod?: AlbumPeriod
  selectedMonthKey?: string | null
  onSelectMonthKey?: (monthKey: string) => void
  isFullScreen?: boolean
  onCloseFullScreen?: () => void
  revealReady?: boolean
  isClosing?: boolean
  suctionTarget?: { x: number; y: number } | null
  exportingId: string | null
  feedbackMessage: string | null
  errorMessage: string | null
  onDismissToast?: () => void
  onUploadMuralPhoto?: (file: File) => Promise<void>
  isUploadingMuralPhoto?: boolean
}

export function MomentsGalleryView({
  collages,
  isLoading,
  onExportWeekly,
  monthlyCollages = [],
  currentMonthLock = null,
  isMonthlyLoading = false,
  onExportMonthly,
  mode,
  initialPeriod = 'weekly',
  selectedMonthKey: controlledMonthKey,
  onSelectMonthKey,
  isFullScreen = false,
  onCloseFullScreen,
  revealReady = true,
  isClosing = false,
  suctionTarget = null,
  exportingId,
  feedbackMessage,
  errorMessage,
  onDismissToast,
  onUploadMuralPhoto,
  isUploadingMuralPhoto = false,
}: MomentsGalleryViewProps) {
  const shouldReduceMotion = useReducedMotion()
  const [internalMonthKey, setInternalMonthKey] = useState<string | null>(null)
  const [visibleWeeksCount, setVisibleWeeksCount] = useState(INITIAL_VISIBLE_WEEKS)
  const emptyUploadInputRef = useRef<HTMLInputElement | null>(null)
  const period: AlbumPeriod = mode ?? initialPeriod
  const visibleWeeklyCollages = collages.slice(0, visibleWeeksCount)
  const remainingWeeksCount = Math.max(0, collages.length - visibleWeeklyCollages.length)
  const selectedMonthKey =
    controlledMonthKey !== undefined ? controlledMonthKey : internalMonthKey
  const handleSelectMonth = (monthKey: string) => {
    if (onSelectMonthKey) {
      onSelectMonthKey(monthKey)
    } else {
      setInternalMonthKey(monthKey)
    }
  }

  const handleEmptyUploadChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !onUploadMuralPhoto) return
    await onUploadMuralPhoto(file)
  }

  const hasCurrentMonthInList = Boolean(
    currentMonthLock && monthlyCollages.some((c) => c.month_key === currentMonthLock.month_key)
  )

  // Lista unificada (mes actual primero + meses anteriores) mostrando 1 mural a la vez.
  // Desbloqueo libre en cualquier momento a partir de 2 fotos.
  const monthlyEntries: Array<{
    monthKey: string
    isUnlocked: boolean
    collage: MonthlyCollageItem | null
    lockInfo: MonthlyCollageLockInfo | null
  }> = [
    ...(currentMonthLock && !currentMonthLock.is_unlocked && !hasCurrentMonthInList
      ? [
          {
            monthKey: currentMonthLock.month_key,
            isUnlocked: false,
            collage: null,
            lockInfo: currentMonthLock,
          },
        ]
      : []),
    ...monthlyCollages.map((collage) => {
      const unlocked =
        collage.is_unlocked || collage.photos_count >= 2 || collage.photos.length >= 2
      return {
        monthKey: collage.month_key,
        isUnlocked: unlocked,
        collage,
        lockInfo:
          currentMonthLock && currentMonthLock.month_key === collage.month_key
            ? currentMonthLock
            : null,
      }
    }),
  ]

  const activeMonthlyEntry =
    monthlyEntries.find((entry) => entry.monthKey === selectedMonthKey) ?? monthlyEntries[0] ?? null

  const toastVisible = Boolean(feedbackMessage || errorMessage)

  return (
    <section
      className={isFullScreen ? 'w-full h-full text-left' : 'w-full space-y-3 text-left'}
      aria-labelledby="moments-gallery-heading"
    >
      <h2 id="moments-gallery-heading" className="sr-only">
        {period === 'weekly' ? 'Nuestros Momentos' : 'Mural LazUs'}
      </h2>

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
            {visibleWeeklyCollages.map((collage) => {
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

            {remainingWeeksCount > 0 && (
              <div className="pt-4 flex justify-center">
                <CrystalPillButton
                  variant="compact"
                  onClick={() => setVisibleWeeksCount((prev) => prev + WEEKLY_PAGE_INCREMENT)}
                  icon={<ChevronDown className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />}
                >
                  Ver semanas anteriores ({remainingWeeksCount})
                </CrystalPillButton>
              </div>
            )}
          </div>
        )
      ) : isMonthlyLoading ? (
        isFullScreen ? (
          <div className="relative flex h-full w-full items-center justify-center px-6">
            {onCloseFullScreen && (
              <button
                type="button"
                onClick={onCloseFullScreen}
                aria-label="Salir del modo LazUs"
                className="absolute right-4 top-[calc(0.75rem+env(safe-area-inset-top,0px))] inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/12 text-white/90 backdrop-blur-xl transition-all hover:bg-white/20 active:scale-95 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            <div className="rounded-full border border-white/18 bg-white/10 px-4 py-2 text-xs font-ui-soft text-white/80 backdrop-blur-xl">
              Preparando tu mural...
            </div>
          </div>
        ) : (
          <GlassPanel
            radius={26}
            padding="md"
            className="text-xs font-ui-soft text-[var(--brand-text-muted)]/75"
          >
            Cargando álbum mensual...
          </GlassPanel>
        )
      ) : activeMonthlyEntry ? (
        (() => {
          const monthOptions = monthlyEntries.map((entry) => {
            const stamp = formatMonthStampParts(entry.monthKey)
            return {
              monthKey: entry.monthKey,
              label: formatMonthLabel(entry.monthKey),
              shortLabel: `${stamp.monthShort} ${stamp.year}`,
              isUnlocked: entry.isUnlocked,
            }
          })

          return (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeMonthlyEntry.monthKey}
                initial={shouldReduceMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -3 }}
                transition={{ duration: shouldReduceMotion ? 0 : 0.16, ease: 'easeOut' }}
                className={isFullScreen ? 'h-full w-full' : undefined}
              >
                {(() => {
                  const monthLabel = formatMonthLabel(activeMonthlyEntry.monthKey)
                  const stamp = formatMonthStampParts(activeMonthlyEntry.monthKey)
                  const collage = activeMonthlyEntry.collage
                  const allPhotos = (collage?.photos ?? []).map((p) => ({
                    id: p.id ?? `${activeMonthlyEntry.monthKey}-${p.media_key}`,
                    mediaKey: p.media_key,
                    dateLabel: formatShortDateLabel(p.logical_date),
                    logicalDate: p.logical_date,
                  }))

                  return (
                    <MonthlyYopeWall
                      key={activeMonthlyEntry.monthKey}
                      monthKey={activeMonthlyEntry.monthKey}
                      monthTitle={monthLabel}
                      stampTop={stamp.monthShort}
                      stampBottom={stamp.year}
                      photos={allPhotos}
                      activitiesCount={collage?.activities_count ?? 0}
                      photosCount={collage?.photos_count ?? allPhotos.length}
                      isUnlocked={activeMonthlyEntry.isUnlocked}
                      lockInfo={activeMonthlyEntry.lockInfo}
                      monthOptions={monthOptions}
                      onSelectMonth={handleSelectMonth}
                      isFullScreen={isFullScreen}
                      onCloseFullScreen={onCloseFullScreen}
                      revealReady={revealReady}
                      isClosing={isClosing}
                      suctionTarget={suctionTarget}
                      isExporting={collage ? exportingId === collage.id : false}
                      onExportPng={
                        collage && onExportMonthly
                          ? (layoutPrefs) => onExportMonthly(collage, layoutPrefs)
                          : undefined
                      }
                      isUploadingPhoto={isUploadingMuralPhoto}
                      onUploadPhoto={onUploadMuralPhoto}
                    />
                  )
                })()}
              </motion.div>
            </AnimatePresence>
          )
        })()
      ) : isFullScreen ? (
        <div className="relative flex h-full w-full items-center justify-center px-6">
          {onCloseFullScreen && (
            <button
              type="button"
              onClick={onCloseFullScreen}
              aria-label="Salir del modo LazUs"
              className="absolute right-4 top-[calc(0.75rem+env(safe-area-inset-top,0px))] inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/12 text-white/90 backdrop-blur-xl transition-all hover:bg-white/20 active:scale-95 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <div className="w-full max-w-xs rounded-[28px] border border-white/18 bg-white/[0.08] px-5 py-7 text-center space-y-3 backdrop-blur-xl">
            <Calendar className="w-5 h-5 text-white/90 mx-auto" />
            <p className="font-brand-tagline text-sm font-semibold text-white">
              Tu mural mensual te espera
            </p>
            <p className="text-xs font-ui-soft text-white/75">
              Revela fotos en retos diarios o captura un momento espontáneo para dar vida a tu mural.
            </p>
            {onUploadMuralPhoto && (
              <>
                <input
                  ref={emptyUploadInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleEmptyUploadChange(e)}
                  className="sr-only"
                  aria-hidden="true"
                  tabIndex={-1}
                />
                <button
                  type="button"
                  disabled={isUploadingMuralPhoto}
                  onClick={() => emptyUploadInputRef.current?.click()}
                  aria-label="Capturar momento"
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/25 bg-white/14 hover:bg-white/22 px-4 py-2 text-xs font-ui-soft font-semibold text-white backdrop-blur-xl transition-all active:scale-95 disabled:opacity-65 cursor-pointer"
                >
                  {isUploadingMuralPhoto ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>{isUploadingMuralPhoto ? 'Subiendo...' : 'Capturar momento'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <GlassPanel radius={26} padding="md" className="text-center space-y-1.5">
          <Calendar className="w-5 h-5 text-[var(--brand-magenta)] mx-auto opacity-80" />
          <p className="font-brand-tagline text-sm font-semibold text-[var(--brand-text)]">
            Tu mural mensual te espera
          </p>
          <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/80">
            Al revelar fotos durante el mes, aquí aparecerá su mural tipo Yope listo para compartir.
          </p>
        </GlassPanel>
      )}

      {/* Toast flotante Liquid Crystal sobre FloatingBottomNav para feedback de exportación */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {toastVisible && (
              <motion.div
                role="status"
                aria-live="polite"
                initial={shouldReduceMotion ? false : { opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }}
                transition={{ duration: shouldReduceMotion ? 0 : 0.2, ease: 'easeOut' }}
                className={`fixed left-1/2 -translate-x-1/2 w-max max-w-[calc(100vw-2.5rem)] ${
                  isFullScreen
                    ? 'bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] z-[60]'
                    : 'bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] z-50'
                }`}
              >
                <div
                  className={`flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-ui-soft font-medium border backdrop-blur-md shadow-lg ${
                    errorMessage
                      ? 'bg-rose-50/95 border-rose-200 text-rose-700'
                      : 'bg-white/90 border-white text-[var(--brand-text)]'
                  }`}
                >
                  {errorMessage ? (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0 text-[var(--brand-magenta)]" />
                  )}
                  <span className="truncate">{errorMessage ?? feedbackMessage}</span>
                  {onDismissToast && (
                    <button
                      type="button"
                      onClick={onDismissToast}
                      aria-label="Cerrar aviso"
                      className="ml-0.5 rounded-full p-0.5 text-[var(--brand-text-muted)] hover:text-[var(--brand-text)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </section>
  )
}

export interface MomentsGalleryProps {
  mode?: AlbumPeriod
  selectedMonthKey?: string | null
  onSelectMonthKey?: (monthKey: string) => void
  isFullScreen?: boolean
  onCloseFullScreen?: () => void
  revealReady?: boolean
  isClosing?: boolean
  suctionTarget?: { x: number; y: number } | null
}

export function MomentsGallery({
  mode = 'weekly',
  selectedMonthKey = null,
  onSelectMonthKey,
  isFullScreen = false,
  onCloseFullScreen,
  revealReady = true,
  isClosing = false,
  suctionTarget = null,
}: MomentsGalleryProps) {
  const { user } = useAuth()
  const { partner } = useCouple()
  const { collages, isLoading } = useWeeklyCollages({ enabled: mode === 'weekly' })
  const {
    collages: monthlyCollages,
    currentMonthLock,
    isLoading: isMonthlyLoading,
  } = useMonthlyCollages({ enabled: mode === 'monthly' })
  const { uploadMuralPhoto, isUploading: isUploadingMuralPhoto } = useUploadMuralPhoto()

  const [exportingId, setExportingId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const handleUploadMuralPhoto = async (file: File) => {
    setFeedback(null)
    setExportError(null)
    try {
      const result = await uploadMuralPhoto({ file })
      if (onSelectMonthKey) {
        onSelectMonthKey(result.photo.month_key)
      }
      setFeedback('Momento agregado al mural ✨')
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'No se pudo subir la foto al mural')
    }
  }

  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(null), 3500)
    return () => clearTimeout(timer)
  }, [feedback])

  const handleExportWeekly = async (collage: WeeklyCollageItem) => {
    setExportingId(collage.id)
    setFeedback(null)
    setExportError(null)

    try {
      const blob = await renderWeeklyCollageCanvas(collage, {
        myName: user?.displayName ? extractFirstName(user.displayName, '') || undefined : undefined,
        partnerName: partner?.display_name
          ? extractFirstName(partner.display_name, '') || undefined
          : undefined,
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
        myName: user?.displayName ? extractFirstName(user.displayName, '') || undefined : undefined,
        partnerName: partner?.display_name
          ? extractFirstName(partner.display_name, '') || undefined
          : undefined,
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
      mode={mode}
      selectedMonthKey={selectedMonthKey}
      onSelectMonthKey={onSelectMonthKey}
      isFullScreen={isFullScreen}
      onCloseFullScreen={onCloseFullScreen}
      revealReady={revealReady}
      isClosing={isClosing}
      suctionTarget={suctionTarget}
      exportingId={exportingId}
      feedbackMessage={feedback}
      errorMessage={exportError}
      onDismissToast={() => {
        setFeedback(null)
        setExportError(null)
      }}
      onUploadMuralPhoto={handleUploadMuralPhoto}
      isUploadingMuralPhoto={isUploadingMuralPhoto}
    />
  )
}
