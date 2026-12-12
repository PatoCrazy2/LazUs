import clsx from 'clsx'
import {
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
} from 'framer-motion'
import { Images, Sun, Users, type LucideIcon } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'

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

const NAV_PADDING_PX = 4
const NAV_GAP_PX = 4
const LONG_PRESS_MS = 70
const DRAG_THRESHOLD_PX = 4
const EDGE_OVERSCROLL_MAX = 0.08
const MAX_BAR_PINCH_PX = 3.8

function getTabIndex(tab: AppNavTab): number {
  const idx = NAV_TABS.findIndex((item) => item.id === tab)
  return idx >= 0 ? idx : 0
}

function nearestTabFromPos(pos: number): AppNavTab {
  const clamped = Math.min(NAV_TABS.length - 1, Math.max(0, Math.round(pos)))
  return NAV_TABS[clamped]?.id ?? 'today'
}

/**
 * Construye el path SVG de una cápsula redondeada (pill) cuya arista superior e inferior
 * se contraen hacia adentro ("reducción" óptica Liquid Glass) exactamente en `centerX`.
 */
export function buildPinchedPillPath(
  width: number,
  height: number,
  centerX: number,
  pinchDepth: number,
  halfSpan: number,
  inset = 0
): string {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const topY = inset
  const botY = h - inset
  const r = Math.max(1, (botY - topY) / 2)
  const leftX = inset + r
  const rightX = Math.max(leftX + 1, w - inset - r)

  const depth = Math.max(0, Math.min(pinchDepth, r * 0.35))
  if (depth <= 0.05 || rightX - leftX < 16) {
    return [
      `M ${leftX.toFixed(2)} ${topY.toFixed(2)}`,
      `L ${rightX.toFixed(2)} ${topY.toFixed(2)}`,
      `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${rightX.toFixed(2)} ${botY.toFixed(2)}`,
      `L ${leftX.toFixed(2)} ${botY.toFixed(2)}`,
      `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${leftX.toFixed(2)} ${topY.toFixed(2)}`,
      'Z',
    ].join(' ')
  }

  const maxSpan = (rightX - leftX) * 0.46
  const span = Math.max(14, Math.min(halfSpan, maxSpan))
  const clampedCx = Math.max(leftX + span * 0.45, Math.min(rightX - span * 0.45, centerX))
  const pStart = Math.max(leftX, clampedCx - span)
  const pEnd = Math.min(rightX, clampedCx + span)

  const leftDx = clampedCx - pStart
  const rightDx = pEnd - clampedCx
  const topPinchY = topY + depth
  const botPinchY = botY - depth

  return [
    `M ${leftX.toFixed(2)} ${topY.toFixed(2)}`,
    `L ${pStart.toFixed(2)} ${topY.toFixed(2)}`,
    `C ${(pStart + leftDx * 0.52).toFixed(2)} ${topY.toFixed(2)}, ${(clampedCx - leftDx * 0.48).toFixed(2)} ${topPinchY.toFixed(2)}, ${clampedCx.toFixed(2)} ${topPinchY.toFixed(2)}`,
    `C ${(clampedCx + rightDx * 0.48).toFixed(2)} ${topPinchY.toFixed(2)}, ${(pEnd - rightDx * 0.52).toFixed(2)} ${topY.toFixed(2)}, ${pEnd.toFixed(2)} ${topY.toFixed(2)}`,
    `L ${rightX.toFixed(2)} ${topY.toFixed(2)}`,
    `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${rightX.toFixed(2)} ${botY.toFixed(2)}`,
    `L ${pEnd.toFixed(2)} ${botY.toFixed(2)}`,
    `C ${(pEnd - rightDx * 0.52).toFixed(2)} ${botY.toFixed(2)}, ${(clampedCx + rightDx * 0.48).toFixed(2)} ${botPinchY.toFixed(2)}, ${clampedCx.toFixed(2)} ${botPinchY.toFixed(2)}`,
    `C ${(clampedCx - leftDx * 0.48).toFixed(2)} ${botPinchY.toFixed(2)}, ${(pStart + leftDx * 0.52).toFixed(2)} ${botY.toFixed(2)}, ${pStart.toFixed(2)} ${botY.toFixed(2)}`,
    `L ${leftX.toFixed(2)} ${botY.toFixed(2)}`,
    `A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${leftX.toFixed(2)} ${topY.toFixed(2)}`,
    'Z',
  ].join(' ')
}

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
 * En reposo muestra el selector esmerilado (.glass-chip); al mantener pulsado o arrastrar
 * hacen "pop" tanto la barra como la lente transparente (.liquid-nav-lens) que se desborda
 * de la barra, deformando/reduciendo ópticamente el contorno de la barra en la línea del
 * selector y contrayendo su ancho al deslizarse entre categorías.
 */
export function FloatingBottomNav({
  activeTab,
  onSelectTab,
  isHidden = false,
}: FloatingBottomNavProps) {
  const shouldReduceMotion = useReducedMotion()
  const rawUid = useId().replace(/:/g, '')
  const clipPathId = `lazus-nav-clip-${rawUid}`
  const borderGradId = `lazus-nav-border-${rawUid}`

  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false)
  const [scrubTab, setScrubTab] = useState<AppNavTab | null>(null)
  const [isScrubbing, setIsScrubbing] = useState(false)
  const [navSize, setNavSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 })

  const navRef = useRef<HTMLElement | null>(null)
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const navSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 })
  const clipPathRef = useRef<SVGPathElement | null>(null)
  const borderPathRef = useRef<SVGPathElement | null>(null)
  const isPinchActiveRef = useRef(false)
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragStateRef = useRef<{
    pointerId: number | null
    startX: number
    currentX: number
    isScrubbing: boolean
    lastTab: AppNavTab | null
    cachedRect: { left: number; width: number; scaleX: number } | null
  }>({
    pointerId: null,
    startX: 0,
    currentX: 0,
    isScrubbing: false,
    lastTab: null,
    cachedRect: null,
  })
  const suppressClickRef = useRef(false)

  const hasMeasuredTrack = navSize.width > 0 && navSize.height > 0
  const activeIndex = getTabIndex(activeTab)
  const trackWidthMv = useMotionValue(0)
  const posTarget = useMotionValue(activeIndex)
  const smoothPos = useSpring(posTarget, {
    stiffness: 620,
    damping: 38,
    mass: 0.62,
  })
  const smoothPosVelocity = useVelocity(smoothPos)

  const lensTarget = useMotionValue(0)
  const lensProgress = useSpring(lensTarget, {
    stiffness: 640,
    damping: 32,
    mass: 0.58,
  })

  // Pop de toda la barra al mantener pulsado / arrastrar
  const navScale = useTransform(lensProgress, (lens) => {
    if (shouldReduceMotion) return 1
    return 1 + 0.038 * lens
  })

  const indicatorX = useTransform([smoothPos, trackWidthMv], (values) => {
    const pos = values[0] as number
    const trackWidth = values[1] as number
    if (trackWidth <= 0) return 0
    const slotWidth = (trackWidth - NAV_GAP_PX * (NAV_TABS.length - 1)) / NAV_TABS.length
    return pos * (slotWidth + NAV_GAP_PX)
  })

  const indicatorScaleX = useTransform(
    [smoothPos, lensProgress, smoothPosVelocity],
    (values) => {
      if (shouldReduceMotion) return 1
      const pos = values[0] as number
      const lens = values[1] as number
      const velocity = values[2] as number
      // Micro-estiramiento líquido proporcional a la velocidad en tap directo (sin scrubbing)
      const tapStretch = Math.tanh(Math.abs(velocity) / 14) * 0.11
      const tapScaleX = 1 + tapStretch
      if (lens <= 0.001) return tapScaleX

      const distFromCenter = Math.min(0.5, Math.abs(pos - Math.round(pos)))
      const rawBetween = distFromCenter * 2
      const between = 0.5 - 0.5 * Math.cos(rawBetween * Math.PI)
      // Pop centrado desbordando (1.10) -> reduce solo el ancho entre categorías (0.78)
      const scrubScaleX = 1.1 - 0.32 * between
      const clampedLens = Math.max(0, Math.min(1, lens))
      return tapScaleX * (1 - clampedLens) + scrubScaleX * clampedLens
    }
  )

  const indicatorScaleY = useTransform([lensProgress, smoothPosVelocity], (values) => {
    if (shouldReduceMotion) return 1
    const lens = values[0] as number
    const velocity = values[1] as number
    const tapStretch = Math.tanh(Math.abs(velocity) / 14) * 0.11
    const tapScaleY = 1 - tapStretch * 0.35
    if (lens <= 0.001) return tapScaleY

    // Mantiene la altura constante desbordando la barra durante todo el arrastre
    const scrubScaleY = 1 + 0.36 * lens
    const clampedLens = Math.max(0, Math.min(1, lens))
    return tapScaleY * (1 - clampedLens) + scrubScaleY * clampedLens
  })

  const syncBarPinchPaths = useCallback(
    (pos: number, lens: number, force = false) => {
      const { width, height } = navSizeRef.current
      if (width <= 0 || height <= 0) return

      const pinchDepth = shouldReduceMotion ? 0 : MAX_BAR_PINCH_PX * Math.max(0, lens)
      const isPinched = pinchDepth > 0.05

      // En reposo y en taps normales (lens === 0), evitar mutar el SVG/clip-path en cada frame
      // para no invalidar el backdrop-filter de la barra en GPU.
      if (!isPinched && !isPinchActiveRef.current && !force) {
        return
      }

      isPinchActiveRef.current = isPinched

      if (surfaceRef.current) {
        const clipVal = isPinched ? `url(#${clipPathId})` : ''
        surfaceRef.current.style.clipPath = clipVal
        surfaceRef.current.style.setProperty('-webkit-clip-path', clipVal)
      }

      const innerWidth = Math.max(1, width - NAV_PADDING_PX * 2)
      const slotWidth = (innerWidth - NAV_GAP_PX * (NAV_TABS.length - 1)) / NAV_TABS.length
      const centerX = NAV_PADDING_PX + slotWidth / 2 + pos * (slotWidth + NAV_GAP_PX)
      const halfSpan = slotWidth * 0.62

      if (clipPathRef.current && (isPinched || force)) {
        clipPathRef.current.setAttribute(
          'd',
          buildPinchedPillPath(width, height, centerX, isPinched ? pinchDepth : 0, halfSpan, 0)
        )
      }
      if (borderPathRef.current) {
        borderPathRef.current.setAttribute(
          'd',
          buildPinchedPillPath(width, height, centerX, isPinched ? pinchDepth : 0, halfSpan, 0.75)
        )
      }
    },
    [clipPathId, shouldReduceMotion]
  )

  useMotionValueEvent(smoothPos, 'change', (latestPos) => {
    const latestLens = lensProgress.get()
    if (latestLens <= 0.001 && !isPinchActiveRef.current) return
    syncBarPinchPaths(latestPos, latestLens)
  })

  useMotionValueEvent(lensProgress, 'change', (latestLens) => {
    syncBarPinchPaths(smoothPos.get(), latestLens)
  })

  const measureNavMetrics = useCallback(() => {
    const nav = navRef.current
    if (!nav) return 0
    // Usar clientWidth/clientHeight (coordenadas locales sin transform: scale)
    const width = nav.clientWidth
    const height = nav.clientHeight
    const innerWidth = Math.max(0, width - NAV_PADDING_PX * 2)
    if (width > 0 && height > 0) {
      trackWidthMv.set(innerWidth)
      const prev = navSizeRef.current
      if (Math.abs(prev.width - width) > 0.5 || Math.abs(prev.height - height) > 0.5) {
        navSizeRef.current = { width, height }
        setNavSize({ width, height })
      }
    }
    return innerWidth
  }, [trackWidthMv])

  useLayoutEffect(() => {
    measureNavMetrics()
    const nav = navRef.current
    if (!nav || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(() => {
      measureNavMetrics()
    })
    observer.observe(nav)
    return () => observer.disconnect()
  }, [measureNavMetrics])

  useLayoutEffect(() => {
    if (navSize.width > 0 && navSize.height > 0) {
      syncBarPinchPaths(smoothPos.get(), lensProgress.get(), true)
    }
  }, [lensProgress, navSize.height, navSize.width, smoothPos, syncBarPinchPaths])

  useEffect(() => {
    if (isScrubbing) return
    posTarget.set(activeIndex)
    if (shouldReduceMotion) {
      smoothPos.jump(activeIndex)
    }
  }, [activeIndex, isScrubbing, posTarget, shouldReduceMotion, smoothPos])

  useEffect(() => {
    const nextLens = isScrubbing ? 1 : 0
    lensTarget.set(nextLens)
    if (shouldReduceMotion) {
      lensProgress.jump(nextLens)
    }
  }, [isScrubbing, lensProgress, lensTarget, shouldReduceMotion])

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current)
        holdTimerRef.current = null
      }
    }
  }, [])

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
    const nextIndex = getTabIndex(tab)
    // Arrancar el spring en el mismo instante del tap, antes del re-render de la pestaña
    posTarget.set(nextIndex)
    if (shouldReduceMotion) {
      smoothPos.jump(nextIndex)
    }
    if (tab !== activeTab) {
      triggerHaptic(8)
    }
    onSelectTab(tab)
  }

  const readNavRectMetrics = (): { left: number; width: number; scaleX: number } | null => {
    const nav = navRef.current
    if (!nav) return null
    const rect = nav.getBoundingClientRect()
    if (rect.width <= 0) return null
    const scaleX = nav.clientWidth > 0 ? rect.width / nav.clientWidth : 1
    return { left: rect.left, width: rect.width, scaleX }
  }

  const resolveContinuousPosFromClientX = (clientX: number): number | null => {
    const metrics = dragStateRef.current.cachedRect ?? readNavRectMetrics()
    if (!metrics) return null
    const { left, width, scaleX } = metrics
    const scaledPadding = NAV_PADDING_PX * scaleX
    const scaledGap = NAV_GAP_PX * scaleX
    const innerWidth = Math.max(1, width - scaledPadding * 2)
    const slotWidth = (innerWidth - scaledGap * (NAV_TABS.length - 1)) / NAV_TABS.length
    const slotStep = slotWidth + scaledGap
    const firstCenterX = left + scaledPadding + slotWidth / 2
    const rawPos = (clientX - firstCenterX) / slotStep
    const maxIndex = NAV_TABS.length - 1

    if (rawPos < 0) {
      return Math.max(-EDGE_OVERSCROLL_MAX, rawPos * 0.22)
    }
    if (rawPos > maxIndex) {
      return Math.min(maxIndex + EDGE_OVERSCROLL_MAX, maxIndex + (rawPos - maxIndex) * 0.22)
    }
    return rawPos
  }

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
  }

  const activateScrubbing = (targetEl: HTMLElement | null, pointerId: number, clientX: number) => {
    const state = dragStateRef.current
    if (state.pointerId !== pointerId || state.isScrubbing) return

    state.isScrubbing = true
    suppressClickRef.current = true
    setIsScrubbing(true)
    triggerHaptic(8)

    try {
      targetEl?.setPointerCapture(pointerId)
    } catch {
      // Ignorar si el navegador no soporta pointer capture
    }

    const pos = resolveContinuousPosFromClientX(clientX)
    if (pos !== null) {
      posTarget.set(pos)
      if (shouldReduceMotion) {
        smoothPos.jump(pos)
      }
      const hoveredTab = nearestTabFromPos(pos)
      state.lastTab = hoveredTab
      setScrubTab(hoveredTab)
    }
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (isKeyboardOpen || isHidden) return
    if (e.pointerType === 'mouse' && e.button !== 0) return

    measureNavMetrics()
    clearHoldTimer()

    const navEl = e.currentTarget
    const pointerId = e.pointerId
    dragStateRef.current = {
      pointerId,
      startX: e.clientX,
      currentX: e.clientX,
      isScrubbing: false,
      lastTab: activeTab,
      cachedRect: readNavRectMetrics(),
    }

    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null
      activateScrubbing(navEl, pointerId, dragStateRef.current.currentX)
    }, LONG_PRESS_MS)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const state = dragStateRef.current
    if (state.pointerId !== e.pointerId) return
    state.currentX = e.clientX

    if (!state.isScrubbing) {
      if (Math.abs(e.clientX - state.startX) < DRAG_THRESHOLD_PX) return
      clearHoldTimer()
      activateScrubbing(e.currentTarget, e.pointerId, e.clientX)
    }

    const pos = resolveContinuousPosFromClientX(e.clientX)
    if (pos !== null) {
      posTarget.set(pos)
      if (shouldReduceMotion) {
        smoothPos.jump(pos)
      }
      const hoveredTab = nearestTabFromPos(pos)
      if (hoveredTab !== state.lastTab) {
        state.lastTab = hoveredTab
        setScrubTab(hoveredTab)
        triggerHaptic(6)
      }
    }
  }

  const finishDrag = (e: ReactPointerEvent<HTMLElement>, commit: boolean) => {
    clearHoldTimer()
    const state = dragStateRef.current
    if (state.pointerId !== e.pointerId) return

    const wasScrubbing = state.isScrubbing
    const targetTab = state.lastTab
    dragStateRef.current = {
      pointerId: null,
      startX: 0,
      currentX: 0,
      isScrubbing: false,
      lastTab: null,
      cachedRect: null,
    }

    if (wasScrubbing) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId)
        }
      } catch {
        // Ignorar
      }
      const nextTab = commit && targetTab ? targetTab : activeTab
      const nextIndex = getTabIndex(nextTab)
      posTarget.set(nextIndex)
      if (shouldReduceMotion) {
        smoothPos.jump(nextIndex)
      }
      setIsScrubbing(false)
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
  const fallbackLeft = `calc(${activeIndex} * ((100% - ${NAV_GAP_PX * (NAV_TABS.length - 1)}px) / ${NAV_TABS.length} + ${NAV_GAP_PX}px))`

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
      <motion.nav
        ref={navRef}
        aria-label="Navegación principal"
        data-nav-bar-pop={isScrubbing ? 'true' : 'false'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, true)}
        onPointerCancel={(e) => finishDrag(e, false)}
        style={{
          scale: navScale,
          transformOrigin: '50% 50%',
        }}
        className={clsx(
          'relative max-w-[336px] mx-auto mb-0 rounded-full p-1 grid grid-cols-3 gap-1 touch-none select-none will-change-transform',
          !hasMeasuredTrack && 'liquid-crystal-card',
          navHidden ? 'pointer-events-none' : 'pointer-events-auto'
        )}
      >
        {hasMeasuredTrack && (
          <>
            <div
              ref={surfaceRef}
              aria-hidden="true"
              className="liquid-nav-bar-surface pointer-events-none absolute inset-0 rounded-full"
            />
            <svg
              aria-hidden="true"
              width={navSize.width}
              height={navSize.height}
              viewBox={`0 0 ${navSize.width} ${navSize.height}`}
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            >
              <defs>
                <clipPath id={clipPathId} clipPathUnits="userSpaceOnUse">
                  <path ref={clipPathRef} />
                </clipPath>
                <linearGradient id={borderGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="rgba(255, 255, 255, 0.98)" />
                  <stop offset="28%" stopColor="rgb(var(--silk-tint-rgb) / 0.84)" />
                  <stop offset="54%" stopColor="rgb(var(--silk-accent-rgb) / 0.50)" />
                  <stop offset="80%" stopColor="rgb(var(--silk-tint-rgb) / 0.86)" />
                  <stop offset="100%" stopColor="rgba(255, 255, 255, 0.96)" />
                </linearGradient>
              </defs>
              <path
                ref={borderPathRef}
                data-nav-bar-contour="true"
                fill="none"
                stroke={`url(#${borderGradId})`}
                strokeWidth="1.5"
              />
            </svg>
          </>
        )}

        <div className="pointer-events-none absolute inset-1" aria-hidden="true">
          <motion.span
            data-nav-indicator="true"
            data-nav-scrubbing={isScrubbing ? 'true' : 'false'}
            style={{
              width: `calc((100% - ${NAV_GAP_PX * (NAV_TABS.length - 1)}px) / ${NAV_TABS.length})`,
              left: hasMeasuredTrack ? 0 : fallbackLeft,
              x: hasMeasuredTrack ? indicatorX : 0,
              scaleX: indicatorScaleX,
              scaleY: indicatorScaleY,
              transformOrigin: '50% 50%',
            }}
            className={clsx(
              'pointer-events-none absolute inset-y-0 rounded-full will-change-transform',
              isScrubbing ? 'liquid-nav-lens z-20' : 'glass-chip z-0'
            )}
          />
        </div>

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
                'relative z-10 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1.5 rounded-full text-[10px] font-ui-soft transition-colors cursor-pointer select-none',
                isActive
                  ? 'text-[var(--brand-magenta)] font-semibold'
                  : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)] font-medium'
              )}
            >
              <motion.span
                data-nav-icon-active={isActive ? 'true' : 'false'}
                initial={false}
                animate={
                  shouldReduceMotion
                    ? { scale: 1, y: 0 }
                    : isActive
                      ? { scale: [1, 1.14, 1], y: [0, -1, 0] }
                      : { scale: 1, y: 0 }
                }
                transition={
                  shouldReduceMotion
                    ? { duration: 0 }
                    : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                }
                className="relative z-10 inline-flex items-center justify-center"
              >
                <Icon className="w-[17px] h-[17px]" strokeWidth={isActive ? 2.3 : 1.9} />
              </motion.span>
              <span className="relative z-10 leading-none">{item.label}</span>
            </button>
          )
        })}
      </motion.nav>
    </div>
  )
}
