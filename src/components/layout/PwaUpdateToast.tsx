import { RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

const UPDATE_CHECK_THROTTLE_MS = 60_000

/**
 * Aviso sutil estilo Liquid Crystal cuando el Service Worker activa una nueva versión
 * en segundo plano, permitiendo recargar sin cerrar manualmente la PWA en iOS/Android.
 */
export function PwaUpdateToast() {
  const [hasUpdate, setHasUpdate] = useState(false)
  const lastCheckAtRef = useRef(0)

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return

    let hadController = Boolean(navigator.serviceWorker.controller)

    const handleControllerChange = () => {
      if (!hadController) {
        hadController = true
        return
      }
      setHasUpdate(true)
    }

    const checkForUpdates = () => {
      const now = Date.now()
      if (now - lastCheckAtRef.current < UPDATE_CHECK_THROTTLE_MS) return
      lastCheckAtRef.current = now

      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => reg?.update())
        .catch(() => undefined)
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates()
      }
    }

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  if (!hasUpdate) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-[calc(env(safe-area-inset-top,0px)+10px)] inset-x-0 z-50 flex justify-center px-4 pointer-events-none"
    >
      <div className="pointer-events-auto glass-chip rounded-full pl-3.5 pr-1.5 py-1.5 flex items-center gap-2.5 shadow-lg border border-white/90">
        <span className="text-[11px] font-ui-soft font-medium text-[var(--brand-text)]">
          Nueva versión lista
        </span>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--brand-magenta)] text-white text-[11px] font-ui-soft font-semibold shadow-2xs cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Actualizar</span>
        </button>
        <button
          type="button"
          onClick={() => setHasUpdate(false)}
          aria-label="Cerrar aviso de actualización"
          className="p-1 rounded-full text-[var(--brand-text-muted)]/75 hover:text-[var(--brand-text)] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}
