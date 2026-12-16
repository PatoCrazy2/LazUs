import clsx from 'clsx'
import { MotionConfigContext, useReducedMotion } from 'framer-motion'
import { RotateCcw } from 'lucide-react'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { DrawingPayload } from '../../../../shared'
import {
  computeAdaptiveReplayDurationMs,
  computeDrawingMetrics,
  renderDrawingToContext,
} from '../utils/drawing-engine'

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

export interface DrawingReplayViewerProps {
  payload: DrawingPayload
  label?: string
  autoReplay?: boolean
  replayTrigger?: number
  durationMsOverride?: number
  showReplayButton?: boolean
  className?: string
}

/**
 * Visor HiDPI de dibujos vectoriales con reproducción por longitud de arco (~2s).
 * Respeta `useReducedMotion()` y `<MotionConfig reducedMotion="always">`, mostrando
 * el dibujo completo al instante cuando el movimiento reducido está activo.
 */
export function DrawingReplayViewer({
  payload,
  label,
  autoReplay = false,
  replayTrigger,
  durationMsOverride,
  showReplayButton = true,
  className,
}: DrawingReplayViewerProps) {
  const motionConfig = useContext(MotionConfigContext)
  const osReduceMotion = Boolean(useReducedMotion())
  const shouldReduceMotion =
    motionConfig.reducedMotion === 'always'
      ? true
      : motionConfig.reducedMotion === 'never'
        ? false
        : osReduceMotion

  const [localReplaySeq, setLocalReplaySeq] = useState(0)
  const [isReplaying, setIsReplaying] = useState(() => autoReplay && !shouldReduceMotion)
  const [prevReplayTrigger, setPrevReplayTrigger] = useState(replayTrigger)
  if (replayTrigger !== prevReplayTrigger) {
    setPrevReplayTrigger(replayTrigger)
    if (replayTrigger !== undefined && replayTrigger > 0 && !shouldReduceMotion) {
      setIsReplaying(true)
    }
  }

  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const progressRef = useRef<number>(autoReplay && !shouldReduceMotion ? 0 : 1)
  const rafIdRef = useRef<number | null>(null)
  const sizeRef = useRef<{ pxW: number; pxH: number }>({ pxW: 0, pxH: 0 })

  const metrics = useMemo(() => computeDrawingMetrics(payload.strokes), [payload.strokes])
  const replayDurationMs = useMemo(
    () =>
      durationMsOverride ?? computeAdaptiveReplayDurationMs(metrics, payload.strokes.length),
    [durationMsOverride, metrics, payload.strokes.length]
  )

  const drawFrame = useCallback(
    (progress: number) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const { pxW, pxH } = sizeRef.current
      if (pxW <= 0 || pxH <= 0) return

      renderDrawingToContext(ctx, payload.strokes, pxW, pxH, progress, metrics)
    },
    [metrics, payload.strokes]
  )

  const syncDimensions = useCallback(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas || typeof window === 'undefined') return

    const rect = container.getBoundingClientRect()
    const cssW = Math.max(1, Math.round(rect.width))
    const cssH = Math.max(1, Math.round(rect.height))
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const pxW = Math.max(1, Math.round(cssW * dpr))
    const pxH = Math.max(1, Math.round(cssH * dpr))

    if (sizeRef.current.pxW !== pxW || sizeRef.current.pxH !== pxH) {
      sizeRef.current = { pxW, pxH }
      canvas.width = pxW
      canvas.height = pxH
    }
    drawFrame(progressRef.current)
  }, [drawFrame])

  useEffect(() => {
    syncDimensions()
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => syncDimensions())
    observer.observe(container)
    return () => observer.disconnect()
  }, [syncDimensions])

  const startReplay = useCallback(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }

    if (shouldReduceMotion || typeof requestAnimationFrame !== 'function') {
      progressRef.current = 1
      drawFrame(1)
      return
    }

    progressRef.current = 0
    drawFrame(0)

    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now()

    const tick = (now: number) => {
      const elapsed = now - startTime
      const raw = Math.min(1, Math.max(0, elapsed / replayDurationMs))
      const eased = easeInOutCubic(raw)
      progressRef.current = eased
      drawFrame(eased)

      if (raw < 1) {
        rafIdRef.current = requestAnimationFrame(tick)
      } else {
        rafIdRef.current = null
        progressRef.current = 1
        setIsReplaying(false)
      }
    }

    rafIdRef.current = requestAnimationFrame(tick)
  }, [drawFrame, replayDurationMs, shouldReduceMotion])

  const hasTriggeredInitialAuto = useRef(false)
  useEffect(() => {
    if (shouldReduceMotion) {
      progressRef.current = 1
      drawFrame(1)
      return
    }

    if (autoReplay && !hasTriggeredInitialAuto.current) {
      hasTriggeredInitialAuto.current = true
      startReplay()
    } else if (localReplaySeq > 0 || (replayTrigger !== undefined && replayTrigger > 0)) {
      startReplay()
    } else {
      progressRef.current = 1
      drawFrame(1)
    }

    return () => {
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
    }
  }, [autoReplay, drawFrame, localReplaySeq, replayTrigger, shouldReduceMotion, startReplay])

  const handleReplayClick = () => {
    if (shouldReduceMotion) return
    setIsReplaying(true)
    setLocalReplaySeq((n) => n + 1)
  }

  const effectiveIsReplaying = isReplaying && !shouldReduceMotion

  return (
    <div
      data-drawing-viewer="true"
      data-drawing-reduced={shouldReduceMotion ? 'true' : 'false'}
      data-drawing-replaying={effectiveIsReplaying ? 'true' : 'false'}
      className={clsx('space-y-1.5', className)}
    >
      <div
        ref={containerRef}
        className="relative w-full aspect-square rounded-[16px] overflow-hidden border border-white/85 bg-white/80 shadow-[inset_0_1px_6px_rgba(255,255,255,0.9)]"
      >
        <canvas
          ref={canvasRef}
          aria-label={label ? `Dibujo de ${label}` : 'Dibujo'}
          className="block w-full h-full"
        />
      </div>

      {showReplayButton && !shouldReduceMotion && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleReplayClick}
            disabled={effectiveIsReplaying}
            className="glass-chip inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-ui-soft font-medium text-[var(--brand-text-muted)] hover:text-[var(--brand-text)] disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{effectiveIsReplaying ? 'Reproduciendo...' : 'Ver proceso'}</span>
          </button>
        </div>
      )}
    </div>
  )
}
