import type { Transition } from 'framer-motion'
import type { AppNavTab } from './FloatingBottomNav'

export type TabDirection = -1 | 0 | 1
export type TabCascadeMode = 'unlock' | 'switch' | 'reduced'

const TAB_ORDER: Record<AppNavTab, number> = {
  today: 0,
  moments: 1,
  us: 2,
}

export function getTabOrderIndex(tab: AppNavTab): number {
  return TAB_ORDER[tab] ?? 0
}

/**
 * Resuelve la dirección física entre el tab previo y el nuevo:
 *  - `0`: apertura inicial o mismo tab (caída vertical tipo desbloqueo iOS)
 *  - `1`: avance hacia la derecha (Hoy -> Momentos -> Nosotros)
 *  - `-1`: regreso hacia la izquierda (Nosotros -> Momentos -> Hoy)
 */
export function resolveTabDirection(
  previousTab: AppNavTab | null,
  nextTab: AppNavTab
): TabDirection {
  if (!previousTab || previousTab === nextTab) return 0
  return getTabOrderIndex(nextTab) > getTabOrderIndex(previousTab) ? 1 : -1
}

export interface TabCascadeConfig {
  mode: TabCascadeMode
  initialX: number
  initialY: number
  initialScale: number
  staggerChildren: number
  spring: Transition
  opacityTransition: Transition
}

export function getTabCascadeConfig(
  direction: TabDirection,
  reducedMotion: boolean
): TabCascadeConfig {
  if (reducedMotion) {
    return {
      mode: 'reduced',
      initialX: 0,
      initialY: 0,
      initialScale: 1,
      staggerChildren: 0,
      spring: { duration: 0 },
      opacityTransition: { duration: 0 },
    }
  }

  if (direction === 0) {
    return {
      mode: 'unlock',
      initialX: 0,
      initialY: -16,
      initialScale: 0.95,
      staggerChildren: 0.04,
      spring: {
        type: 'spring',
        stiffness: 420,
        damping: 32,
        mass: 0.8,
      },
      opacityTransition: {
        duration: 0.18,
        ease: 'easeOut',
      },
    }
  }

  return {
    mode: 'switch',
    // Acompaña la inercia del indicador: al ir a la derecha (direction = 1), entra desde la izquierda (-16 -> 0)
    initialX: -direction * 16,
    initialY: -6,
    initialScale: 0.97,
    staggerChildren: 0.028,
    // Misma respuesta elástica que FloatingBottomNav (smoothPos) para coherencia física
    spring: {
      type: 'spring',
      stiffness: 520,
      damping: 36,
      mass: 0.72,
    },
    opacityTransition: {
      duration: 0.14,
      ease: 'easeOut',
    },
  }
}
