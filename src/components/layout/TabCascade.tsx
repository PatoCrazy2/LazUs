import {
  MotionConfigContext,
  motion,
  useAnimationControls,
  useReducedMotion,
  type Variants,
} from 'framer-motion'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AppShellContext } from './AppShellContext'
import type { AppNavTab } from './FloatingBottomNav'
import {
  getTabCascadeConfig,
  type TabCascadeConfig,
  type TabDirection,
} from './tabCascadeConfig'

interface TabCascadeContextValue {
  config: TabCascadeConfig
  hasStartedCurrentActivation: () => boolean
}

const TabCascadeContext = createContext<TabCascadeContextValue | null>(null)

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

const containerVariants: Variants = {
  hidden: {},
  visible: (config: TabCascadeConfig) => ({
    transition: {
      staggerChildren: config.staggerChildren,
    },
  }),
}

const itemVariants: Variants = {
  hidden: (custom: { config: TabCascadeConfig; preserveBackdrop: boolean }) => ({
    opacity: custom.config.mode === 'reduced' || custom.preserveBackdrop ? 1 : 0,
    x: custom.config.initialX,
    y: custom.config.initialY,
    scale: custom.preserveBackdrop ? 1 : custom.config.initialScale,
  }),
  visible: (custom: { config: TabCascadeConfig; preserveBackdrop: boolean }) => ({
    opacity: 1,
    x: 0,
    y: 0,
    scale: 1,
    transition: {
      x: custom.config.spring,
      y: custom.config.spring,
      scale: custom.preserveBackdrop ? { duration: 0 } : custom.config.spring,
      opacity: custom.preserveBackdrop ? { duration: 0 } : custom.config.opacityTransition,
    },
  }),
}

export interface TabCascadeContainerProps {
  tab: AppNavTab
  children: ReactNode
  className?: string
  /** Overrides opcionales para pruebas aisladas sin AppShellContext */
  isActiveOverride?: boolean
  directionOverride?: TabDirection
  transitionSeqOverride?: number
}

/**
 * Orquesta la entrada en cascada tipo iOS para una pestaña que permanece montada
 * en `PairedAppShellContent`. Se dispara únicamente al abrir la app (`unlock`)
 * o cuando el usuario cambia a esta pestaña (`switch` direccional), sin re-dispararse
 * en re-renders internos ni desmontar el estado de la pantalla.
 */
export function TabCascadeContainer({
  tab,
  children,
  className,
  isActiveOverride,
  directionOverride,
  transitionSeqOverride,
}: TabCascadeContainerProps) {
  const shell = useContext(AppShellContext)
  const motionConfig = useContext(MotionConfigContext)
  const osReduceMotion = Boolean(useReducedMotion())
  const shouldReduceMotion =
    motionConfig.reducedMotion === 'always'
      ? true
      : motionConfig.reducedMotion === 'never'
        ? false
        : osReduceMotion

  const isActive = isActiveOverride ?? shell?.activeTab === tab
  const direction: TabDirection = directionOverride ?? shell?.tabDirection ?? 0
  const transitionSeq = transitionSeqOverride ?? shell?.tabTransitionSeq ?? 0

  const config = useMemo(
    () => getTabCascadeConfig(direction, shouldReduceMotion),
    [direction, shouldReduceMotion]
  )

  const controls = useAnimationControls()
  const lastPlayedSeqRef = useRef<number | null>(null)
  const hasStartedRef = useRef(false)

  useIsomorphicLayoutEffect(() => {
    if (!isActive) {
      controls.stop()
      hasStartedRef.current = false
      return
    }

    if (lastPlayedSeqRef.current === transitionSeq) {
      return
    }

    lastPlayedSeqRef.current = transitionSeq
    hasStartedRef.current = true

    if (shouldReduceMotion) {
      controls.set('visible')
      return
    }

    controls.set('hidden')
    void controls.start('visible')
  }, [isActive, transitionSeq, shouldReduceMotion, controls])

  const contextValue = useMemo<TabCascadeContextValue>(
    () => ({
      config,
      hasStartedCurrentActivation: () => hasStartedRef.current,
    }),
    [config]
  )

  return (
    <TabCascadeContext.Provider value={contextValue}>
      <motion.div
        data-tab-cascade={tab}
        data-tab-cascade-mode={config.mode}
        data-tab-cascade-direction={direction}
        variants={containerVariants}
        custom={config}
        initial={shouldReduceMotion || !isActive ? false : 'hidden'}
        animate={controls}
        className={className}
      >
        {children}
      </motion.div>
    </TabCascadeContext.Provider>
  )
}

export interface TabCascadeItemProps {
  children: ReactNode
  className?: string
  /**
   * Mantiene `opacity: 1` y `scale: 1` animando solo `x`/`y` para no suspender
   * ni recalcular de golpe el `backdrop-filter` en tarjetas `.glass-panel` (iOS/Chrome).
   */
  preserveBackdrop?: boolean
}

/**
 * Bloque estructural individual dentro de un `TabCascadeContainer`.
 * Anima únicamente `transform` (`x`, `y`, `scale`) y `opacity` para rendimiento GPU en iOS.
 */
export function TabCascadeItem({
  children,
  className,
  preserveBackdrop = false,
}: TabCascadeItemProps) {
  const ctx = useContext(TabCascadeContext)
  const [mountedAfterActivation] = useState(() =>
    ctx ? ctx.hasStartedCurrentActivation() : false
  )

  if (!ctx) {
    return <div className={className}>{children}</div>
  }

  const skipInitialHidden = ctx.config.mode === 'reduced' || mountedAfterActivation

  return (
    <motion.div
      data-tab-cascade-item="true"
      data-tab-cascade-preserve-backdrop={preserveBackdrop ? 'true' : undefined}
      variants={itemVariants}
      custom={{ config: ctx.config, preserveBackdrop }}
      initial={skipInitialHidden ? false : undefined}
      className={className}
    >
      {children}
    </motion.div>
  )
}
