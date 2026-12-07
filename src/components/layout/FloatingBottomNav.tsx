import clsx from 'clsx'
import { motion, useReducedMotion } from 'framer-motion'
import { Images, Sun, Users, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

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
  isHidden?: boolean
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
export function FloatingBottomNav({ activeTab, onSelectTab, isHidden = false }: FloatingBottomNavProps) {
  const shouldReduceMotion = useReducedMotion()
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false)
  const [scrubTab, setScrubTab] = useState<AppNavTab | null>(null)

  const navRef = useRef<HTMLElement | null>(null)
  const dragStateRef = useRef<{
    pointerId: number | null
    startX: number
    isDragging: boolean
    lastTab: AppNavTab | null
  }>({
    pointerId: null,
    startX: 0,
    isDragging: false,
    lastTab: null,
  })
  const suppressClickRef = useRef(false)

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

  const triggerHaptic = (ms = 8) => {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(ms)
      } catch {
        // Ignorar si el navegador bloquea vibración
      }
    }
  }

  const handleSelect = (tab: AppNavTab) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    if (tab !== activeTab) {
      triggerHaptic(8)
    }
    onSelectTab(tab)
  }

  const resolveTabFromClientX = (clientX: number): AppNavTab | null => {
    const nav = navRef.current
    if (!nav) return null
    const rect = nav.getBoundingClientRect()
    const padding = 6
    const innerWidth = Math.max(1, rect.width - padding * 2)
    const ratio = Math.min(0.9999, Math.max(0, (clientX - (rect.left + padding)) / innerWidth))
    const index = Math.floor(ratio * NAV_TABS.length)
    return NAV_TABS[index]?.id ?? null
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (isKeyboardOpen) return
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      isDragging: false,
      lastTab: activeTab,
    }
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const state = dragStateRef.current
    if (state.pointerId !== e.pointerId) return

    if (!state.isDragging) {
      if (Math.abs(e.clientX - state.startX) < 8) return
      state.isDragging = true
      suppressClickRef.current = true
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // Ignorar si el navegador no soporta pointer capture
      }
    }

    const hoveredTab = resolveTabFromClientX(e.clientX)
    if (hoveredTab && hoveredTab !== state.lastTab) {
      state.lastTab = hoveredTab
      setScrubTab(hoveredTab)
      triggerHaptic(6)
    }
  }

  const finishDrag = (e: ReactPointerEvent<HTMLElement>, commit: boolean) => {
    const state = dragStateRef.current
    if (state.pointerId !== e.pointerId) return

    const wasDragging = state.isDragging
    const targetTab = state.lastTab
    dragStateRef.current = {
      pointerId: null,
      startX: 0,
      isDragging: false,
      lastTab: null,
    }

    if (wasDragging) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId)
        }
      } catch {
        // Ignorar
      }
      setScrubTab(null)
      if (commit && targetTab && targetTab !== activeTab) {
        onSelectTab(targetTab)
      }
      setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
    }
  }

  const displayedTab = scrubTab ?? activeTab

  const navHidden = isKeyboardOpen || isHidden

  return (
    <div
      aria-hidden={navHidden || undefined}
      className={clsx(
        'fixed bottom-0 inset-x-0 z-30 pb-[max(12px,calc(env(safe-area-inset-bottom,0px)-14px))] pointer-events-none px-5',
        isHidden && !isKeyboardOpen
          ? 'transition-transform duration-300 ease-in-out translate-y-28 opacity-100'
          : isKeyboardOpen
            ? 'transition-all duration-200 ease-out translate-y-24 opacity-0'
            : 'transition-transform duration-300 ease-out translate-y-0 opacity-100'
      )}
    >
      <nav
        ref={navRef}
        aria-label="Navegación principal"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, true)}
        onPointerCancel={(e) => finishDrag(e, false)}
        className={clsx(
          'liquid-crystal-card max-w-[336px] mx-auto mb-0 rounded-full p-1.5 grid grid-cols-3 gap-1 touch-none select-none',
          navHidden ? 'pointer-events-none' : 'pointer-events-auto'
        )}
      >
        {NAV_TABS.map((item) => {
          const isActive = displayedTab === item.id
          const isCurrentPage = activeTab === item.id
          const Icon = item.icon

          return (
            <button
              key={item.id}
              type="button"
              tabIndex={navHidden ? -1 : undefined}
              onClick={() => handleSelect(item.id)}
              aria-current={isCurrentPage ? 'page' : undefined}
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
                      : { type: 'spring', stiffness: 520, damping: 34 }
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
