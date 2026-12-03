import clsx from 'clsx'
import { motion, useReducedMotion } from 'framer-motion'
import { Images, Sparkles, Users, type LucideIcon } from 'lucide-react'

export type AppNavTab = 'today' | 'moments' | 'us'

interface NavTabItem {
  id: AppNavTab
  label: string
  icon: LucideIcon
}

const NAV_TABS: readonly NavTabItem[] = [
  { id: 'today', label: 'Hoy', icon: Sparkles },
  { id: 'moments', label: 'Momentos', icon: Images },
  { id: 'us', label: 'Nosotros', icon: Users },
]

export interface FloatingBottomNavProps {
  activeTab: AppNavTab
  onSelectTab: (tab: AppNavTab) => void
}

/**
 * Cápsula inferior flotante Liquid Crystal para navegación principal (3 pestañas).
 * Respeta `pb-safe` en iOS standalone y `prefers-reduced-motion`.
 */
export function FloatingBottomNav({ activeTab, onSelectTab }: FloatingBottomNavProps) {
  const shouldReduceMotion = useReducedMotion()

  return (
    <div className="fixed bottom-0 inset-x-0 z-30 pb-safe pointer-events-none px-5">
      <nav
        aria-label="Navegación principal"
        className="pointer-events-auto liquid-crystal-card max-w-[336px] mx-auto mb-3.5 rounded-full p-1.5 grid grid-cols-3 gap-1"
      >
        {NAV_TABS.map((item) => {
          const isActive = activeTab === item.id
          const Icon = item.icon

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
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
                  className="absolute inset-0 rounded-full bg-[var(--brand-blush)]/85 border border-white/90 shadow-[0_4px_14px_-6px_rgba(255,46,147,0.35)]"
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
