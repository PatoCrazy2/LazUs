import { useEffect } from 'react'

let activeLocks = 0
let previousOverflow = ''

/**
 * Bloquea el scroll del `body` mientras un modal u overlay esté abierto,
 * con contador de referencias para soportar múltiples overlays sin desincronizarse.
 */
export function useLockBodyScroll(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === 'undefined') return

    if (activeLocks === 0) {
      previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    activeLocks += 1

    return () => {
      activeLocks = Math.max(0, activeLocks - 1)
      if (activeLocks === 0) {
        document.body.style.overflow = previousOverflow
      }
    }
  }, [locked])
}
