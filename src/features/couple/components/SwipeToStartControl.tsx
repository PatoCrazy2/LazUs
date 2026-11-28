import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { ArrowRight, Check } from 'lucide-react'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import lazusChromeButton from '../../../assets/lazus-chrome-button.webp'

export interface SwipeToStartControlProps {
  label?: string
  onComplete: () => void
  disabled?: boolean
}

const THUMB_SIZE = 52
const TRACK_PADDING = 5
const CONFIRM_THRESHOLD = 0.78

/**
 * Translucent glass pill track with a mirror-chrome draggable thumb (`drag="x"`).
 * Includes elastic spring snap-back when released early, haptic confirmation,
 * and full keyboard / reduced-motion click accessibility.
 */
export function SwipeToStartControl({
  label = 'Desliza para comenzar',
  onComplete,
  disabled = false,
}: SwipeToStartControlProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const trackRef = useRef<HTMLDivElement | null>(null)
  const [maxDrag, setMaxDrag] = useState(250)
  const [isConfirmed, setIsConfirmed] = useState(false)

  const x = useMotionValue(0)
  const safeMaxDrag = Math.max(maxDrag, 1)

  const labelOpacity = useTransform(x, [0, safeMaxDrag * 0.55], [1, 0])
  const fillWidth = useTransform(x, (latest) => `${Math.max(0, latest) + THUMB_SIZE + TRACK_PADDING}px`)
  const arrowScale = useTransform(x, [0, safeMaxDrag], [1, 1.16])
  const glowOpacity = useTransform(x, [0, safeMaxDrag], [0.15, 0.75])

  useEffect(() => {
    const el = trackRef.current
    if (!el) return

    const updateBounds = () => {
      const width = el.getBoundingClientRect().width
      if (width > 0) {
        setMaxDrag(Math.max(40, width - THUMB_SIZE - TRACK_PADDING * 2))
      }
    }

    updateBounds()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateBounds)
      observer.observe(el)
      return () => observer.disconnect()
    }
  }, [])

  const triggerComplete = useCallback(() => {
    if (disabled || isConfirmed) return
    setIsConfirmed(true)

    const canVibrate =
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function' &&
      Boolean(navigator.userActivation?.hasBeenActive)
    if (canVibrate) {
      try {
        navigator.vibrate(14)
      } catch {
        // Ignore haptics errors
      }
    }

    if (shouldReduceMotion) {
      x.set(maxDrag)
      onComplete()
      return
    }

    void animate(x, maxDrag, {
      type: 'spring',
      stiffness: 380,
      damping: 28,
    })

    setTimeout(() => {
      onComplete()
    }, 180)
  }, [disabled, isConfirmed, maxDrag, onComplete, shouldReduceMotion, x])

  const handleDragEnd = useCallback(() => {
    if (disabled || isConfirmed) return
    if (x.get() >= maxDrag * CONFIRM_THRESHOLD) {
      triggerComplete()
    } else {
      void animate(x, 0, {
        type: 'spring',
        stiffness: 420,
        damping: 28,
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
      className={`relative w-full h-[62px] rounded-full bg-white/35 backdrop-blur-md border border-white/75 shadow-[0_14px_32px_rgba(31,15,30,0.14),inset_0_1px_1px_rgba(255,255,255,0.85)] overflow-hidden select-none touch-pan-y focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent ${
        disabled ? 'opacity-60 pointer-events-none' : ''
      }`}
    >
      {/* Progressive luminous fill following the chrome thumb */}
      <motion.div
        aria-hidden="true"
        style={{ width: fillWidth }}
        className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-white/30 via-[#FF62B0]/25 to-white/45 pointer-events-none"
      />

      {/* Centered invitation copy with subtle directional shimmer */}
      <motion.div
        style={{ opacity: isConfirmed ? 0 : labelOpacity }}
        className="absolute inset-0 flex items-center justify-center pl-10 pr-4 pointer-events-none"
      >
        <span className="font-ui-soft text-[14.5px] font-semibold tracking-tight text-[#1F0F1E]/85">
          {label}
        </span>
      </motion.div>

      {/* Draggable mirror-chrome thumb */}
      <motion.div
        drag={disabled || isConfirmed || shouldReduceMotion ? false : 'x'}
        dragConstraints={{ left: 0, right: maxDrag }}
        dragElastic={0.04}
        dragMomentum={false}
        onDragEnd={handleDragEnd}
        style={{ x, left: TRACK_PADDING, top: TRACK_PADDING, width: THUMB_SIZE, height: THUMB_SIZE }}
        whileTap={{ scale: 0.96 }}
        className="absolute z-10 rounded-full overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing shadow-[0_8px_18px_rgba(12,18,36,0.34)] border border-white/45"
      >
        <img
          src={lazusChromeButton}
          alt=""
          aria-hidden="true"
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
        />

        {/* Luminous halo inside the chrome thumb that brightens as user drags right */}
        <motion.span
          aria-hidden="true"
          style={{ opacity: glowOpacity }}
          className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.55)_0%,rgba(255,98,176,0.22)_55%,transparent_80%)] pointer-events-none"
        />

        <motion.span style={{ scale: arrowScale }} className="relative z-10 text-white">
          {isConfirmed ? (
            <Check className="w-5 h-5" strokeWidth={2.6} />
          ) : (
            <ArrowRight className="w-5 h-5" strokeWidth={2.4} />
          )}
        </motion.span>
      </motion.div>
    </div>
  )
}
