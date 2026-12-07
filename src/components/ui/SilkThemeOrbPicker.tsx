import clsx from 'clsx'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Palette } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  SILK_THEMES,
  getSilkThemeById,
  silkThemeStore,
  type SilkThemeId,
} from '../../lib/silkThemeStore'

export function SilkThemeOrbPicker() {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const activeId = useSyncExternalStore(
    silkThemeStore.subscribe,
    silkThemeStore.getThemeId,
    () => 'rose' as const
  )
  const activePalette = getSilkThemeById(activeId)

  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!isOpen) return

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  const handleSelectTheme = (id: SilkThemeId) => {
    if (id !== activeId && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(6)
      } catch {
        // Ignorar si el navegador bloquea vibración
      }
    }
    silkThemeStore.setThemeId(id)
    setIsOpen(false)
  }

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-label={`Cambiar tema de fondo (actual: ${activePalette.label})`}
        title={`Tema: ${activePalette.label}`}
        className="min-h-[44px] px-1 inline-flex items-center gap-1.5 text-[11.5px] font-ui-soft font-medium text-[var(--brand-text-muted)]/65 hover:text-[var(--brand-text)] active:opacity-70 cursor-pointer transition-colors select-none"
      >
        <Palette className="w-3.5 h-3.5 shrink-0" />
        <span>Tema</span>
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            role="radiogroup"
            aria-label="Seleccionar atmósfera de fondo"
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -4 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.16, ease: 'easeOut' }}
            className="glass-panel absolute right-0 top-full mt-1.5 z-30 rounded-full px-2 py-1.5 flex items-center gap-2 shadow-[0_14px_30px_-8px_rgba(24,24,27,0.18)]"
          >
            {SILK_THEMES.map((theme) => {
              const isSelected = theme.id === activeId
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={theme.label}
                  title={theme.label}
                  onClick={() => handleSelectTheme(theme.id)}
                  className={clsx(
                    'w-7 h-7 rounded-full p-[2px] cursor-pointer transition-transform duration-150 active:scale-90',
                    isSelected
                      ? 'ring-2 ring-[var(--brand-magenta)] ring-offset-1 ring-offset-white/80 scale-110'
                      : 'opacity-85 hover:opacity-100 hover:scale-105'
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="w-full h-full rounded-full block border border-white/85 shadow-xs"
                    style={{ background: theme.swatchGradient }}
                  />
                </button>
              )
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
