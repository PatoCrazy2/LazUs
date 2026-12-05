import clsx from 'clsx'
import { motion, useReducedMotion } from 'framer-motion'
import { Images, Sun, Users, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

export type AppNavTab = 'today' | 'moments' | 'us'

interface NavTabItem {
  id: AppNavTab
  label: string
  icon: LucideIcon
}

const NAV_TABS: readonly NavTabItem[] = [
  { id: 'today', label: 'Hoy', icon: Sun },
  { id: 'moments', label: 'Momentos', icon: Images },
  { id: 'us', label: 'Nosotros', icon: Users },
]

export interface FloatingBottomNavProps {
  activeTab: AppNavTab
  onSelectTab: (tab: AppNavTab) => void
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'file'].includes(type)
  }
  return (el as HTMLElement).isContentEditable === true
}

/**
 * Cápsula inferior flotante Liquid Crystal para navegación principal (3 pestañas).
 * Respeta `pb-safe` en iOS standalone, se oculta suavemente con el teclado virtual
 * y respeta `prefers-reduced-motion`.
 */
export function FloatingBottomNav({ activeTab, onSelectTab }: FloatingBottomNavProps) {
  const shouldReduceMotion = useReducedMotion()
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false)

  useEffect(() => {
    if (typeof document === 'undefined') return
    let blurTimer: ReturnType<typeof setTimeout> | null = null

    const handleFocusIn = (e: FocusEvent) => {
      if (blurTimer) {
        clearTimeout(blurTimer)
        blurTimer = null
      }
      if (isEditableElement(e.target as Element | null)) {
        setIsKeyboardOpen(true)
      }
    }

    const handleFocusOut = () => {
      if (blurTimer) clearTimeout(blurTimer)
      blurTimer = setTimeout(() => {
        setIsKeyboardOpen(isEditableElement(document.activeElement))
      }, 80)
    }

    document.addEventListener('focusin', handleFocusIn)
    document.addEventListener('focusout', handleFocusOut)
    return () => {
      if (blurTimer) clearTimeout(blurTimer)
      document.removeEventListener('focusin', handleFocusIn)
      document.removeEventListener('focusout', handleFocusOut)
    }
  }, [])

  const handleSelect = (tab: AppNavTab) => {
    if (tab !== activeTab && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(8)
      } catch {
        // Ignorar si el navegador bloquea vibración
      }
    }
    onSelectTab(tab)
  }

  return (
    <div
      aria-hidden={isKeyboardOpen || undefined}
      className={clsx(
        'fixed bottom-0 inset-x-0 z-30 pb-safe pointer-events-none px-5 transition-all duration-200 ease-out',
        isKeyboardOpen ? 'translate-y-24 opacity-0' : 'translate-y-0 opacity-100'
      )}
    >
      <nav
        aria-label="Navegación principal"
        className={clsx(
          'liquid-crystal-card max-w-[336px] mx-auto mb-3.5 rounded-full p-1.5 grid grid-cols-3 gap-1',
          isKeyboardOpen ? 'pointer-events-none' : 'pointer-events-auto'
        )}
      >
        {NAV_TABS.map((item) => {
          const isActive = activeTab === item.id
          const Icon = item.icon

          return (
            <button
              key={item.id}
              type="button"
              tabIndex={isKeyboardOpen ? -1 : undefined}
              onClick={() => handleSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={clsx(
                'relative flex flex-col items-center justify-center gap-0.5 py-2 px-2 rounded-full text-[11px] font-ui-soft transition-colors cursor-pointer select-none',
                isActive
                  ? 'text-[var(--brand-magenta)] font-semibold'
                  : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)] font-medium'
              )}
            >
              {isActive && (
                <motion.span
                  layoutId={shouldReduceMotion ? undefined : 'bottom-nav-active-pill'}
                  transition={
                    shouldReduceMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 420, damping: 32 }
                  }
                  aria-hidden="true"
                  className="glass-chip absolute inset-0 rounded-full"
                />
              )}
              <Icon className="relative z-10 w-[18px] h-[18px]" strokeWidth={isActive ? 2.3 : 1.9} />
              <span className="relative z-10 leading-none">{item.label}</span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}
