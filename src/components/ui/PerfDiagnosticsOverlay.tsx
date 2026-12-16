import { useEffect, useRef, useState } from 'react'
import {
  clearPerfDiagnosticsData,
  disablePerfDiagnostics,
  exportPerfDiagnosticsJson,
  getPerfDiagnosticsLiveSnapshot,
  startFpsSampler,
  subscribePerfDiagnostics,
} from '../../lib/perfDiagnostics'

export interface PerfDiagnosticsOverlayProps {
  onClose?: () => void
}

function fmtMs(value: number | null): string {
  return value === null ? '—' : `${Math.round(value)}ms`
}

export default function PerfDiagnosticsOverlay({ onClose }: PerfDiagnosticsOverlayProps) {
  const [expanded, setExpanded] = useState(false)
  const [snap, setSnap] = useState(() => getPerfDiagnosticsLiveSnapshot())
  const [fpsRemainingMs, setFpsRemainingMs] = useState<number | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'fallback'>('idle')
  const [fallbackJson, setFallbackJson] = useState<string | null>(null)
  const samplerCancelRef = useRef<(() => void) | null>(null)
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    const refresh = () => setSnap(getPerfDiagnosticsLiveSnapshot())
    refresh()
    return subscribePerfDiagnostics(refresh)
  }, [])

  useEffect(() => {
    return () => {
      samplerCancelRef.current?.()
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current)
      }
    }
  }, [])

  const handleMeasureFps = () => {
    if (fpsRemainingMs !== null) {
      samplerCancelRef.current?.()
      samplerCancelRef.current = null
      setFpsRemainingMs(null)
      return
    }

    setFpsRemainingMs(5_000)
    const { promise, cancel } = startFpsSampler(5_000, (remaining) => {
      setFpsRemainingMs(remaining)
    })
    samplerCancelRef.current = cancel

    void promise.finally(() => {
      samplerCancelRef.current = null
      setFpsRemainingMs(null)
      setSnap(getPerfDiagnosticsLiveSnapshot())
    })
  }

  const handleCopyJson = async () => {
    const json = await exportPerfDiagnosticsJson()
    if (copyResetTimerRef.current !== null) {
      clearTimeout(copyResetTimerRef.current)
      copyResetTimerRef.current = null
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(json)
        setFallbackJson(null)
        setCopyState('copied')
        copyResetTimerRef.current = setTimeout(() => {
          setCopyState('idle')
        }, 2_000)
        return
      }
    } catch {
      // Fallback to selectable textarea below (iOS Safari may block clipboard after async await)
    }

    setFallbackJson(json)
    setCopyState('fallback')
    setExpanded(true)
  }

  const handleClear = () => {
    clearPerfDiagnosticsData()
    setFallbackJson(null)
    setCopyState('idle')
    setSnap(getPerfDiagnosticsLiveSnapshot())
  }

  const handleClose = () => {
    samplerCancelRef.current?.()
    samplerCancelRef.current = null
    disablePerfDiagnostics()
    onClose?.()
  }

  const fpsBadge =
    fpsRemainingMs !== null
      ? `FPS ${Math.ceil(fpsRemainingMs / 1000)}s`
      : snap.latestFps
        ? `${Math.round(snap.latestFps.avgFps)}fps`
        : 'PERF'

  return (
    <div
      className="fixed right-2.5 z-[9999] flex flex-col items-end gap-1.5 select-none font-mono text-[11px] text-white"
      style={{ top: 'max(0.625rem, env(safe-area-inset-top))' }}
      data-testid="perf-diagnostics-overlay"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex items-center gap-1.5 rounded-full border border-white/20 bg-zinc-950/85 px-2.5 py-1 text-[11px] font-semibold tracking-tight text-emerald-300 shadow-lg backdrop-blur-md active:scale-95"
        aria-expanded={expanded}
        aria-label="Panel de diagnóstico de rendimiento"
      >
        <span
          className={`inline-block h-1.5 w-1.5 rounded-full ${
            fpsRemainingMs !== null ? 'animate-pulse bg-amber-400' : 'bg-emerald-400'
          }`}
        />
        <span>{fpsBadge}</span>
      </button>

      {expanded && (
        <div className="w-[272px] max-w-[calc(100vw-1.25rem)] rounded-2xl border border-white/15 bg-zinc-950/92 p-3 text-[11px] leading-snug text-zinc-100 shadow-2xl backdrop-blur-xl">
          <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
            <span className="font-semibold text-emerald-300">LazUs Perf · Zero-PII</span>
            <button
              type="button"
              onClick={handleClose}
              className="rounded-md px-1.5 py-0.5 text-[10px] text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              Cerrar
            </button>
          </div>

          <div className="mb-2.5 grid grid-cols-2 gap-x-2 gap-y-1 text-[10px] text-zinc-300">
            <div>
              LCP: <span className="text-white">{fmtMs(snap.lcpMs)}</span>
            </div>
            <div>
              INP: <span className="text-white">{fmtMs(snap.inpMs)}</span>
            </div>
            <div>
              LongTasks: <span className="text-white">{snap.longTasksCount}</span>
            </div>
            <div>
              Persist:{' '}
              <span className="text-white">
                {snap.storagePersisted === null ? '—' : snap.storagePersisted ? 'yes' : 'no'}
              </span>
            </div>
            <div>
              Cutout: <span className="text-white">{snap.cutoutCount}</span>{' '}
              <span className="text-zinc-400">({fmtMs(snap.cutoutP50Ms)})</span>
            </div>
            <div>
              Bake/PNG: <span className="text-white">{snap.bakeCount}/{snap.exportCount}</span>
            </div>
            <div>
              WS rec/to: <span className="text-white">{snap.reconnectCount}/{snap.pongTimeouts}</span>
            </div>
            <div>
              WebGL lost: <span className="text-white">{snap.webglContextLostCount}</span>
            </div>
            {snap.latestFps && (
              <div className="col-span-2 text-emerald-200">
                FPS: avg {snap.latestFps.avgFps} · min {snap.latestFps.minFps} · drop{' '}
                {snap.latestFps.droppedFrames}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={handleMeasureFps}
              className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
                fpsRemainingMs !== null
                  ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50'
                  : 'bg-white/10 text-white hover:bg-white/15'
              }`}
            >
              {fpsRemainingMs !== null
                ? `Mid. ${Math.ceil(fpsRemainingMs / 1000)}s…`
                : 'Medir FPS 5s'}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyJson()}
              className="flex-1 rounded-lg bg-emerald-500/25 px-2 py-1.5 text-[11px] font-medium text-emerald-200 ring-1 ring-emerald-400/40 hover:bg-emerald-500/35"
            >
              {copyState === 'copied' ? 'Copiado ✓' : 'Copiar JSON'}
            </button>

            <button
              type="button"
              onClick={handleClear}
              className="rounded-lg bg-white/8 px-2 py-1.5 text-[11px] text-zinc-300 hover:bg-white/15 hover:text-white"
            >
              Limpiar
            </button>
          </div>

          {fallbackJson !== null && (
            <div className="mt-2.5 border-t border-white/10 pt-2">
              <div className="mb-1 flex items-center justify-between text-[10px] text-amber-200">
                <span>Copia manual (portapapeles restringido):</span>
                <button
                  type="button"
                  onClick={() => {
                    textareaRef.current?.focus()
                    textareaRef.current?.select()
                  }}
                  className="underline"
                >
                  Seleccionar
                </button>
              </div>
              <textarea
                ref={textareaRef}
                readOnly
                value={fallbackJson}
                rows={5}
                className="w-full select-text rounded-lg border border-white/15 bg-black/70 p-1.5 font-mono text-[10px] text-emerald-200 focus:outline-none"
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
