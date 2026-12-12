import clsx from 'clsx'
import { Eraser, PenTool, Trash2, Undo2 } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { DRAWING_MAX_STROKES, type DrawingStroke } from '../../../../shared'
import { getSilkThemeById, silkThemeStore } from '../../../lib/silkThemeStore'
import {
  drawStrokeToContext,
  normalizeDrawingPoint,
  renderDrawingToContext,
  simplifyStrokePoints,
} from '../utils/drawing-engine'

interface StrokeSizePreset {
  id: 'fine' | 'medium' | 'bold'
  label: string
  normalizedSize: number
  dotClass: string
}

const STROKE_SIZES: readonly StrokeSizePreset[] = [
  { id: 'fine', label: 'Trazo fino', normalizedSize: 0.014, dotClass: 'w-2 h-2' },
  { id: 'medium', label: 'Trazo medio', normalizedSize: 0.026, dotClass: 'w-3 h-3' },
  { id: 'bold', label: 'Trazo grueso', normalizedSize: 0.044, dotClass: 'w-4 h-4' },
]

export interface DrawingCanvasInputProps {
  strokes: DrawingStroke[]
  onChange: (nextStrokes: DrawingStroke[]) => void
  disabled?: boolean
}

/**
 * Lienzo táctil 1:1 estilo Liquid Crystal con `perfect-freehand`, doble capa
 * (offscreen cache + trazo activo a 60/120fps) y bloqueo de gestos del navegador
 * (`touch-none`, `overscroll-contain`, `setPointerCapture`) para iOS Safari PWA.
 */
export function DrawingCanvasInput({
  strokes,
  onChange,
  disabled = false,
}: DrawingCanvasInputProps) {
  const themeId = useSyncExternalStore(
    silkThemeStore.subscribe,
    silkThemeStore.getThemeId,
    () => 'rose' as const
  )
  const themeAccentHex = useMemo(() => getSilkThemeById(themeId).brandMagenta.toUpperCase(), [themeId])

  const colorPalette = useMemo(
    () => [
      { hex: '#1D0E1B', label: 'Tinta' },
      { hex: themeAccentHex, label: 'Acento LazUs' },
      { hex: '#F43F5E', label: 'Coral' },
      { hex: '#0EA5E9', label: 'Cielo' },
      { hex: '#10B981', label: 'Salvia' },
      { hex: '#F59E0B', label: 'Dorado' },
    ],
    [themeAccentHex]
  )

  const [tool, setTool] = useState<'pen' | 'eraser'>('pen')
  const [selectedColor, setSelectedColor] = useState<string>('#1D0E1B')
  const [selectedSize, setSelectedSize] = useState<number>(STROKE_SIZES[1].normalizedSize)
  const [isActivelyDrawing, setIsActivelyDrawing] = useState(false)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const visibleCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const committedCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const strokesRef = useRef<DrawingStroke[]>(strokes)
  const liveStrokeRef = useRef<DrawingStroke | null>(null)
  const activePointerIdRef = useRef<number | null>(null)
  const rafIdRef = useRef<number | null>(null)
  const canvasDimsRef = useRef<{ cssW: number; cssH: number; pxW: number; pxH: number }>({
    cssW: 0,
    cssH: 0,
    pxW: 0,
    pxH: 0,
  })

  useEffect(() => {
    strokesRef.current = strokes
  }, [strokes])

  const compositeVisibleCanvas = useCallback(() => {
    const visible = visibleCanvasRef.current
    const committed = committedCanvasRef.current
    if (!visible) return
    const ctx = visible.getContext('2d')
    if (!ctx) return

    const { pxW, pxH } = canvasDimsRef.current
    if (pxW <= 0 || pxH <= 0) return

    ctx.clearRect(0, 0, pxW, pxH)
    if (committed && committed.width === pxW && committed.height === pxH) {
      ctx.drawImage(committed, 0, 0)
    }
    if (liveStrokeRef.current) {
      drawStrokeToContext(ctx, liveStrokeRef.current, pxW, pxH, true)
    }
  }, [])

  const redrawCommittedLayer = useCallback(
    (strokesToDraw: readonly DrawingStroke[]) => {
      const { pxW, pxH } = canvasDimsRef.current
      if (pxW <= 0 || pxH <= 0 || typeof document === 'undefined') return

      let committed = committedCanvasRef.current
      if (!committed || committed.width !== pxW || committed.height !== pxH) {
        committed = document.createElement('canvas')
        committed.width = pxW
        committed.height = pxH
        committedCanvasRef.current = committed
      }
      const offCtx = committed.getContext('2d')
      if (!offCtx) return

      renderDrawingToContext(offCtx, strokesToDraw, pxW, pxH, 1)
      compositeVisibleCanvas()
    },
    [compositeVisibleCanvas]
  )

  const syncCanvasDimensions = useCallback(() => {
    const container = containerRef.current
    const visible = visibleCanvasRef.current
    if (!container || !visible || typeof window === 'undefined') return

    const rect = container.getBoundingClientRect()
    const cssW = Math.max(1, Math.round(rect.width))
    const cssH = Math.max(1, Math.round(rect.height))
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const pxW = Math.max(1, Math.round(cssW * dpr))
    const pxH = Math.max(1, Math.round(cssH * dpr))

    const prev = canvasDimsRef.current
    if (prev.pxW === pxW && prev.pxH === pxH && prev.cssW === cssW && prev.cssH === cssH) {
      return
    }

    canvasDimsRef.current = { cssW, cssH, pxW, pxH }
    visible.width = pxW
    visible.height = pxH
    redrawCommittedLayer(strokesRef.current)
  }, [redrawCommittedLayer])

  useEffect(() => {
    syncCanvasDimensions()
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(() => {
      syncCanvasDimensions()
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [syncCanvasDimensions])

  useEffect(() => {
    redrawCommittedLayer(strokes)
  }, [strokes, redrawCommittedLayer])

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
    }
  }, [])

  const scheduleComposite = useCallback(() => {
    if (rafIdRef.current !== null) return
    if (typeof requestAnimationFrame !== 'function') {
      compositeVisibleCanvas()
      return
    }
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null
      compositeVisibleCanvas()
    })
  }, [compositeVisibleCanvas])

  const extractNormalizedPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = visibleCanvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const localX = e.clientX - rect.left
    const localY = e.clientY - rect.top
    const pressure = e.pointerType === 'pen' ? e.pressure : undefined
    return normalizeDrawingPoint(localX, localY, rect.width, rect.height, pressure)
  }

  const isMaxedOut = strokes.length >= DRAWING_MAX_STROKES

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled || isMaxedOut) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (activePointerIdRef.current !== null) return

    syncCanvasDimensions()
    const pt = extractNormalizedPoint(e)
    if (!pt) return

    activePointerIdRef.current = e.pointerId
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignorar si el navegador no soporta pointer capture
    }

    liveStrokeRef.current = {
      tool,
      color: selectedColor,
      size: selectedSize,
      points: [pt],
    }
    setIsActivelyDrawing(true)
    compositeVisibleCanvas()
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !liveStrokeRef.current) return
    const pt = extractNormalizedPoint(e)
    if (!pt) return

    const pts = liveStrokeRef.current.points
    const prev = pts[pts.length - 1]
    if (prev && Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 0.0018) {
      return
    }

    pts.push(pt)
    scheduleComposite()
  }

  const finalizeStroke = (e: ReactPointerEvent<HTMLCanvasElement>, commit: boolean) => {
    if (activePointerIdRef.current !== e.pointerId) return
    activePointerIdRef.current = null

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // Ignorar
    }

    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }

    const finished = liveStrokeRef.current
    liveStrokeRef.current = null
    setIsActivelyDrawing(false)

    if (commit && finished && finished.points.length > 0) {
      const compressed: DrawingStroke = {
        ...finished,
        points: simplifyStrokePoints(finished.points),
      }
      onChange([...strokesRef.current, compressed])
    } else {
      compositeVisibleCanvas()
    }
  }

  const handleUndo = () => {
    if (disabled || strokes.length === 0) return
    onChange(strokes.slice(0, -1))
  }

  const handleClear = () => {
    if (disabled || strokes.length === 0) return
    onChange([])
  }

  const showEmptyHint = strokes.length === 0 && !isActivelyDrawing

  return (
    <div className="space-y-3" data-drawing-input="true">
      {/* Lienzo táctil 1:1 cristalino */}
      <div
        ref={containerRef}
        className={clsx(
          'relative w-full aspect-square rounded-[24px] overflow-hidden border border-white/85 bg-white/75 backdrop-blur-md shadow-[inset_0_2px_10px_rgba(255,255,255,0.92),0_12px_28px_-14px_rgb(var(--silk-shadow-rgb)/0.22)]',
          disabled && 'opacity-65'
        )}
      >
        {/* Sutil cuadrícula de puntos de papel para orientación visual */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage: 'radial-gradient(rgba(29, 14, 27, 0.22) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />

        <canvas
          ref={visibleCanvasRef}
          aria-label="Lienzo de dibujo"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finalizeStroke(e, true)}
          onPointerCancel={(e) => finalizeStroke(e, false)}
          className="relative z-10 block w-full h-full touch-none select-none overscroll-contain cursor-crosshair"
        />

        {showEmptyHint && (
          <div className="pointer-events-none absolute inset-0 z-0 flex flex-col items-center justify-center gap-1.5 px-6 text-center">
            <PenTool className="w-5 h-5 text-[var(--brand-text-muted)]/45" />
            <p className="text-xs font-ui-soft font-medium text-[var(--brand-text-muted)]/65">
              Dibuja con tu dedo aquí
            </p>
          </div>
        )}

        {isMaxedOut && (
          <div className="pointer-events-none absolute bottom-2.5 inset-x-3 z-20 flex justify-center">
            <span className="rounded-full bg-white/90 border border-white px-2.5 py-0.5 text-[10.5px] font-ui-soft font-medium text-[var(--brand-text-muted)] shadow-xs">
              Límite de {DRAWING_MAX_STROKES} trazos alcanzado · Puedes deshacer o sellar
            </span>
          </div>
        )}
      </div>

      {/* Barra compacta de herramientas para pulgar */}
      <div className="glass-chip rounded-2xl p-2.5 space-y-2.5">
        {/* Fila 1: 6 colores + borrador */}
        <div className="flex items-center justify-between gap-1.5">
          <div
            role="radiogroup"
            aria-label="Color de trazo"
            className="flex items-center gap-1.5 flex-wrap"
          >
            {colorPalette.map((swatch) => {
              const isSelected = tool === 'pen' && selectedColor.toUpperCase() === swatch.hex.toUpperCase()
              return (
                <button
                  key={swatch.label}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={swatch.label}
                  disabled={disabled}
                  onClick={() => {
                    setSelectedColor(swatch.hex)
                    setTool('pen')
                  }}
                  className={clsx(
                    'w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer active:scale-90 disabled:opacity-45',
                    isSelected
                      ? 'ring-2 ring-[var(--brand-magenta)] ring-offset-2 ring-offset-white/80 scale-105'
                      : 'opacity-90 hover:opacity-100'
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="w-5 h-5 rounded-full block border border-white/85 shadow-2xs"
                    style={{ backgroundColor: swatch.hex }}
                  />
                </button>
              )
            })}
          </div>

          <button
            type="button"
            aria-label="Borrador"
            aria-pressed={tool === 'eraser'}
            disabled={disabled}
            onClick={() => setTool((prev) => (prev === 'eraser' ? 'pen' : 'eraser'))}
            className={clsx(
              'h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-ui-soft font-semibold transition-all cursor-pointer active:scale-95 disabled:opacity-45',
              tool === 'eraser'
                ? 'bg-[var(--brand-blush)] text-[var(--brand-magenta)] border border-[var(--brand-magenta)]/40 shadow-2xs'
                : 'bg-white/75 text-[var(--brand-text-muted)] border border-white/85 hover:text-[var(--brand-text)]'
            )}
          >
            <Eraser className="w-3.5 h-3.5" />
            <span>Borrar</span>
          </button>
        </div>

        {/* Fila 2: Grosores + Deshacer / Limpiar */}
        <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-white/55">
          <div role="radiogroup" aria-label="Grosor de trazo" className="flex items-center gap-1.5">
            {STROKE_SIZES.map((preset) => {
              const isSelected = selectedSize === preset.normalizedSize
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={preset.label}
                  disabled={disabled}
                  onClick={() => setSelectedSize(preset.normalizedSize)}
                  className={clsx(
                    'w-8 h-7 rounded-full inline-flex items-center justify-center transition-all cursor-pointer active:scale-95 disabled:opacity-45',
                    isSelected
                      ? 'bg-[var(--brand-blush)]/95 border border-[var(--brand-magenta)]/40 shadow-2xs'
                      : 'bg-white/60 border border-white/80 hover:bg-white/85'
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={clsx('rounded-full block', preset.dotClass)}
                    style={{
                      backgroundColor: tool === 'eraser' ? '#71717A' : selectedColor,
                    }}
                  />
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Deshacer último trazo"
              disabled={disabled || strokes.length === 0}
              onClick={handleUndo}
              className="h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-ui-soft font-medium bg-white/75 border border-white/85 text-[var(--brand-text)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer active:scale-95 transition-all"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Deshacer</span>
            </button>

            <button
              type="button"
              aria-label="Limpiar lienzo"
              disabled={disabled || strokes.length === 0}
              onClick={handleClear}
              className="h-7 w-7 rounded-full inline-flex items-center justify-center bg-white/75 border border-white/85 text-[var(--brand-text-muted)] hover:text-rose-600 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer active:scale-95 transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
