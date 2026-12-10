import { MotionConfigContext, useReducedMotion } from 'framer-motion'
import { RotateCcw } from 'lucide-react'
import { useContext, useMemo, useRef, useState } from 'react'
import type { ActivityResponseType, SubmissionItem } from '../../../../shared'
import { computeAdaptiveReplayDurationMs, computeDrawingMetrics } from '../utils/drawing-engine'
import { SubmissionPreview } from './SubmissionPreview'

interface RevealedSubmissionsPairProps {
  responseType: ActivityResponseType
  mySubmission: SubmissionItem | null | undefined
  partnerSubmission: SubmissionItem | null | undefined
  partnerName: string
  accentColor?: string
  gapClassName?: string
  autoReplayDrawing?: boolean
}

function hasPhotoMedia(sub: SubmissionItem | null | undefined): boolean {
  if (!sub) return false
  if (sub.payload?.type === 'photo') return true
  return typeof sub.media_key === 'string' && !sub.media_key.includes('/voice/')
}

export function RevealedSubmissionsPair({
  responseType,
  mySubmission,
  partnerSubmission,
  partnerName,
  accentColor = 'var(--brand-magenta)',
  gapClassName = 'gap-2.5',
  autoReplayDrawing = false,
}: RevealedSubmissionsPairProps) {
  const motionConfig = useContext(MotionConfigContext)
  const osReduceMotion = Boolean(useReducedMotion())
  const shouldReduceMotion =
    motionConfig.reducedMotion === 'always'
      ? true
      : motionConfig.reducedMotion === 'never'
        ? false
        : osReduceMotion

  const [sharedReplaySeq, setSharedReplaySeq] = useState(0)

  const isDrawingPair =
    responseType === 'drawing' ||
    mySubmission?.payload?.type === 'drawing' ||
    partnerSubmission?.payload?.type === 'drawing'

  // Sincronizar ambos dibujos a la duración adaptativa del dibujo más complejo
  const syncedDrawingDurationMs = useMemo(() => {
    if (!isDrawingPair) return undefined
    const durations: number[] = []
    if (partnerSubmission?.payload?.type === 'drawing') {
      const s = partnerSubmission.payload.strokes
      durations.push(computeAdaptiveReplayDurationMs(computeDrawingMetrics(s), s.length))
    }
    if (mySubmission?.payload?.type === 'drawing') {
      const s = mySubmission.payload.strokes
      durations.push(computeAdaptiveReplayDurationMs(computeDrawingMetrics(s), s.length))
    }
    return durations.length > 0 ? Math.max(...durations) : undefined
  }, [isDrawingPair, mySubmission, partnerSubmission])

  const shouldUseSlide =
    !isDrawingPair &&
    (responseType === 'photo_only' ||
      responseType === 'both' ||
      hasPhotoMedia(mySubmission) ||
      hasPhotoMedia(partnerSubmission))

  // Slide 0 = pareja (prioritario al revelar), Slide 1 = Tú
  const [activeIndex, setActiveIndex] = useState<0 | 1>(0)
  const touchStartX = useRef<number | null>(null)
  const touchStartY = useRef<number | null>(null)

  if (isDrawingPair) {
    return (
      <div className="space-y-2.5">
        {!shouldReduceMotion && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => setSharedReplaySeq((n) => n + 1)}
              className="glass-chip inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-ui-soft font-medium text-[var(--brand-text-muted)] hover:text-[var(--brand-text)] cursor-pointer active:scale-95 transition-all"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Ver proceso</span>
            </button>
          </div>
        )}

        <div className={`grid grid-cols-2 ${gapClassName}`}>
          <SubmissionPreview
            label={partnerName}
            submission={partnerSubmission}
            accentColor={accentColor}
            autoReplayDrawing={autoReplayDrawing}
            drawingReplayTrigger={sharedReplaySeq}
            drawingReplayDurationMs={syncedDrawingDurationMs}
            showDrawingReplayButton={false}
          />
          <SubmissionPreview
            label="Tú"
            submission={mySubmission}
            accentColor={accentColor}
            autoReplayDrawing={autoReplayDrawing}
            drawingReplayTrigger={sharedReplaySeq}
            drawingReplayDurationMs={syncedDrawingDurationMs}
            showDrawingReplayButton={false}
          />
        </div>
      </div>
    )
  }

  if (!shouldUseSlide) {
    return (
      <div className={`grid grid-cols-1 ${gapClassName}`}>
        <SubmissionPreview label="Tú" submission={mySubmission} accentColor={accentColor} />
        <SubmissionPreview
          label={partnerName}
          submission={partnerSubmission}
          accentColor={accentColor}
        />
      </div>
    )
  }

  const slides = [
    { key: 'partner', label: partnerName, submission: partnerSubmission },
    { key: 'mine', label: 'Tú', submission: mySubmission },
  ] as const

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0]
    if (!touch) return
    touchStartX.current = touch.clientX
    touchStartY.current = touch.clientY
  }

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || touchStartY.current === null) return
    const touch = e.changedTouches[0]
    if (!touch) return

    const dx = touch.clientX - touchStartX.current
    const dy = touch.clientY - touchStartY.current
    touchStartX.current = null
    touchStartY.current = null

    // Solo cambiar slide si el gesto es claramente horizontal
    if (Math.abs(dx) < 38 || Math.abs(dx) < Math.abs(dy)) return
    if (dx < 0) setActiveIndex(1)
    else setActiveIndex(0)
  }

  return (
    <div className="space-y-2.5">
      {/* Selector pill superior para cambiar rápido entre Pareja y Tú */}
      <div className="flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Respuestas reveladas"
          className="glass-chip inline-flex items-center rounded-full p-0.5 text-[11px] font-ui-soft"
        >
          {slides.map((slide, idx) => {
            const isActive = activeIndex === idx
            return (
              <button
                key={slide.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveIndex(idx as 0 | 1)}
                className={`px-3 py-1 rounded-full transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[var(--brand-blush)]/95 text-[var(--brand-magenta)] font-semibold shadow-2xs'
                    : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)]'
                }`}
              >
                {slide.label}
              </button>
            )
          })}
        </div>

        <span className="text-[10px] font-ui-soft text-[var(--brand-text-muted)]/75">
          Desliza · {activeIndex + 1}/2
        </span>
      </div>

      {/* Carrusel horizontal sin scroll vertical */}
      <div
        className="overflow-hidden rounded-[20px]"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="flex transition-transform duration-300 ease-out"
          style={{ transform: `translateX(-${activeIndex * 100}%)` }}
        >
          {slides.map((slide) => (
            <div key={slide.key} className="w-full shrink-0">
              <SubmissionPreview
                label={slide.label}
                submission={slide.submission}
                accentColor={accentColor}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Indicadores de página */}
      <div className="flex items-center justify-center gap-1.5">
        {slides.map((slide, idx) => (
          <button
            key={slide.key}
            type="button"
            aria-label={`Ver respuesta de ${slide.label}`}
            onClick={() => setActiveIndex(idx as 0 | 1)}
            className={`h-1.5 rounded-full transition-all cursor-pointer ${
              activeIndex === idx
                ? 'w-5 bg-[var(--brand-magenta)]'
                : 'w-1.5 bg-[var(--brand-text-muted)]/30 hover:bg-[var(--brand-text-muted)]/50'
            }`}
          />
        ))}
      </div>
    </div>
  )
}
