import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { ArrowRight, Check } from 'lucide-react'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'
import { LiquidSwipeCanvas } from './LiquidSwipeCanvas'

export interface SwipeToStartControlProps {
  label?: string
  onComplete: () => void
  disabled?: boolean
  /** Optional delay (ms) before mounting WebGL shader so post-login burst finishes cleanly first. */
  deferWebGLMs?: number
}

const TRACK_HEIGHT = 64
const THUMB_SIZE = 54
const TRACK_PADDING = (TRACK_HEIGHT - THUMB_SIZE) / 2
const CONFIRM_THRESHOLD = 0.78

/**
 * Interactive 3D Liquid-Chrome Swipe-to-Start Control:
 * - Sculpted WebGL metallic-bezel smoked-glass capsule with a living liquid-chrome orb
 *   that pulls a continuous molten-chrome fill trail (`smin` metaball) as the user swipes.
 * - Elastic spring snap-back with viscous slosh if released before 78%.
 * - Clean soap-bubble mini-pop confirmation (~460 ms) with subtle haptic pulse.
 * - Full keyboard (`Enter`, `Space`, `ArrowRight`), reduced-motion, and non-WebGL fallback support.
 */
export function SwipeToStartControl({
  label = 'Desliza para comenzar',
  onComplete,
  disabled = false,
  deferWebGLMs = 0,
}: SwipeToStartControlProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const trackRef = useRef<HTMLDivElement | null>(null)
  const hasCompletedRef = useRef(false)
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [trackWidth, setTrackWidth] = useState(340)
  const [isDragging, setIsDragging] = useState(false)
  const [isConfirmed, setIsConfirmed] = useState(false)
  const [webglUnavailable, setWebglUnavailable] = useState(false)
  const [isWebGLDeferredReady, setIsWebGLDeferredReady] = useState(deferWebGLMs <= 0)

  useEffect(() => {
    if (deferWebGLMs <= 0) return
    const timer = setTimeout(() => {
      setIsWebGLDeferredReady(true)
    }, deferWebGLMs)
    return () => clearTimeout(timer)
  }, [deferWebGLMs])

  const maxDrag = Math.max(40, trackWidth - THUMB_SIZE - TRACK_PADDING * 2)
  const useWebGL = !shouldReduceMotion && !webglUnavailable && isWebGLDeferredReady

  const x = useMotionValue(0)
  const safeMaxDrag = Math.max(maxDrag, 1)

  const labelOpacity = useTransform(x, [0, safeMaxDrag * 0.52], [1, 0])
  const fillWidth = useTransform(x, (latest) => `${Math.max(0, latest) + THUMB_SIZE + TRACK_PADDING}px`)
  const arrowScale = useTransform(x, [0, safeMaxDrag], [1, 1.18])
  const arrowGlow = useTransform(
    x,
    [0, safeMaxDrag],
    ['drop-shadow(0 0 0px rgba(255,255,255,0))', 'drop-shadow(0 0 10px rgba(210,235,255,0.95))']
  )

  useEffect(() => {
    const el = trackRef.current
    if (!el) return

    const updateBounds = () => {
      const width = el.getBoundingClientRect().width
      if (width > 0) {
        setTrackWidth(Math.round(width))
      }
    }

    updateBounds()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateBounds)
      observer.observe(el)
      return () => observer.disconnect()
    }
  }, [])

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current !== null) {
        clearTimeout(fallbackTimerRef.current)
        fallbackTimerRef.current = null
      }
    }
  }, [])

  const fireCompleteOnce = useCallback(() => {
    if (hasCompletedRef.current) return
    hasCompletedRef.current = true
    if (fallbackTimerRef.current !== null) {
      clearTimeout(fallbackTimerRef.current)
      fallbackTimerRef.current = null
    }
    onComplete()
  }, [onComplete])

  const handleWebGLFallback = useCallback(() => {
    setWebglUnavailable(true)
  }, [])

  const triggerComplete = useCallback(() => {
    if (disabled || isConfirmed) return
    setIsDragging(false)
    setIsConfirmed(true)

    const canVibrate =
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function' &&
      Boolean(navigator.userActivation?.hasBeenActive)
    if (canVibrate) {
      try {
        navigator.vibrate(14)
      } catch {
        // Ignore haptics permission errors
      }
    }

    if (!useWebGL) {
      x.set(maxDrag)
      if (shouldReduceMotion) {
        fireCompleteOnce()
      } else {
        fallbackTimerRef.current = setTimeout(fireCompleteOnce, 220)
      }
      return
    }

    void animate(x, maxDrag, {
      type: 'spring',
      stiffness: 420,
      damping: 30,
    })

    // Safety fallback timer in case WebGL pop animation is paused/backgrounded
    fallbackTimerRef.current = setTimeout(fireCompleteOnce, 620)
  }, [disabled, fireCompleteOnce, isConfirmed, maxDrag, shouldReduceMotion, useWebGL, x])

  const handleDragEnd = useCallback(() => {
    setIsDragging(false)
    if (disabled || isConfirmed) return
    if (x.get() >= maxDrag * CONFIRM_THRESHOLD) {
      triggerComplete()
    } else {
      void animate(x, 0, {
        type: 'spring',
        stiffness: 430,
        damping: 26,
      })
    }
  }, [disabled, isConfirmed, maxDrag, triggerComplete, x])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || isConfirmed) return
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
      e.preventDefault()
      triggerComplete()
    }
  }

  return (
    <div
      ref={trackRef}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-disabled={disabled}
      onKeyDown={handleKeyDown}
      onClick={() => {
        if (shouldReduceMotion) triggerComplete()
      }}
      style={{ height: `${TRACK_HEIGHT}px` }}
      className={`relative w-full rounded-full select-none touch-pan-y focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent ${
        disabled ? 'opacity-60 pointer-events-none' : ''
      }`}
    >
      {/* Layer A: Real-time 3D WebGL Sculpted Capsule + Continuous Molten-Chrome Fill + Living Orb */}
      {useWebGL ? (
        <LiquidSwipeCanvas
          trackWidth={trackWidth}
          trackHeight={TRACK_HEIGHT}
          maxDrag={maxDrag}
          dragX={x}
          isDragging={isDragging}
          isConfirmed={isConfirmed}
          onPopComplete={fireCompleteOnce}
          onFallback={handleWebGLFallback}
        />
      ) : (
        /* Accessible / reduced-motion / non-WebGL rosy crystal fallback */
        <div
          aria-hidden="true"
          data-testid="liquid-swipe-fallback"
          className="absolute inset-0 rounded-full overflow-hidden border border-white/70 shadow-[0_14px_30px_rgba(31,15,30,0.16),inset_0_1px_4px_rgba(255,255,255,0.65)] bg-[#FF9ED2]/40 backdrop-blur-md"
        >
          <motion.div
            style={{ width: fillWidth }}
            className="absolute inset-y-0 left-0 rounded-full overflow-hidden"
          >
            <img
              src={lazusChromeButton}
              alt=""
              decoding="async"
              className="w-full h-full object-fill pointer-events-none select-none"
            />
          </motion.div>
        </div>
      )}

      {/* Centered invitation copy sitting inside the recessed rosy crystal trough */}
      <motion.div
        style={{ opacity: isConfirmed ? 0 : labelOpacity }}
        className="absolute inset-0 z-10 flex items-center justify-center pl-12 pr-5 pointer-events-none"
      >
        <span className="font-ui-soft text-[14.5px] font-semibold tracking-[-0.01em] text-[#1F0F1E]/88 drop-shadow-[0_1px_4px_rgba(255,255,255,0.55)]">
          {label}
        </span>
      </motion.div>

      {/* Interactive draggable orb hitbox + glowing specular arrow/check icon */}
      <motion.div
        drag={disabled || isConfirmed || shouldReduceMotion ? false : 'x'}
        dragConstraints={{ left: 0, right: maxDrag }}
        dragElastic={0.04}
        dragMomentum={false}
        onDragStart={() => {
          if (!disabled && !isConfirmed) setIsDragging(true)
        }}
        onDragEnd={handleDragEnd}
        style={{
          x,
          left: TRACK_PADDING,
          top: TRACK_PADDING,
          width: THUMB_SIZE,
          height: THUMB_SIZE,
        }}
        whileTap={{ scale: 0.95 }}
        className={`absolute z-20 rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing ${
          useWebGL
            ? 'bg-transparent'
            : 'overflow-hidden border border-white/55 shadow-[0_8px_18px_rgba(10,16,32,0.45)]'
        }`}
      >
        {!useWebGL && (
          <img
            src={lazusChromeButton}
            alt=""
            aria-hidden="true"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
          />
        )}

        <motion.span
          style={{ scale: arrowScale, filter: arrowGlow }}
          animate={isConfirmed ? { opacity: [1, 1, 0], scale: [1.1, 1.25, 0.7] } : { opacity: 1 }}
          transition={isConfirmed ? { duration: 0.34, times: [0, 0.65, 1] } : undefined}
          className="relative z-10 text-white"
        >
          {isConfirmed ? (
            <Check className="w-5 h-5" strokeWidth={2.7} />
          ) : (
            <ArrowRight className="w-5 h-5" strokeWidth={2.5} />
          )}
        </motion.span>
      </motion.div>
    </div>
  )
}
