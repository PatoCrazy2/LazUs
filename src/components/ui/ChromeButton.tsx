import clsx from 'clsx'
import { motion } from 'framer-motion'
import { Loader2 } from 'lucide-react'
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import lazusChromeButton from '../../assets/lazus-chrome-button.webp'

export interface ChromeButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: ReactNode
  loading?: boolean
  /** Muestra un shimmer líquido estilo AuthSubmitMorph mientras carga. */
  liquidShimmer?: boolean
  /** Oculta el botón en el frame exacto en que toma el relevo LiquidChromeBurstCanvas. */
  hiddenForMorph?: boolean
  fullWidth?: boolean
  size?: 'sm' | 'md'
}

export const ChromeButton = forwardRef<HTMLButtonElement, ChromeButtonProps>(function ChromeButton(
  {
    children,
    className,
    icon,
    loading = false,
    liquidShimmer = false,
    hiddenForMorph = false,
    fullWidth = true,
    size = 'md',
    type = 'button',
    disabled,
    ...rest
  },
  ref
) {
  const isDisabled = Boolean(disabled || loading || hiddenForMorph)

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading}
      className={clsx(
        'relative inline-flex items-center justify-center gap-2 rounded-full overflow-hidden text-white font-semibold tracking-tight select-none transition-all drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)]',
        fullWidth && 'w-full',
        size === 'md' ? 'h-[54px] px-6 text-[15.5px]' : 'h-[44px] px-5 text-sm',
        hiddenForMorph
          ? 'opacity-0 pointer-events-none duration-0'
          : isDisabled
            ? 'opacity-55 cursor-not-allowed'
            : 'cursor-pointer active:scale-[0.985]',
        className
      )}
      {...rest}
    >
      <img
        src={lazusChromeButton}
        alt=""
        aria-hidden="true"
        decoding="async"
        className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
      />

      {loading && liquidShimmer && (
        <>
          <motion.span
            aria-hidden="true"
            className="absolute inset-y-0 w-1/2 pointer-events-none"
            style={{
              background:
                'linear-gradient(105deg, transparent 12%, rgba(255,255,255,0.46) 48%, rgb(var(--silk-accent-rgb) / 0.28) 68%, transparent 88%)',
            }}
            initial={{ x: '-140%' }}
            animate={{ x: '280%' }}
            transition={{ repeat: Infinity, duration: 1.0, ease: 'easeInOut' }}
          />
          <span
            aria-hidden="true"
            className="absolute bottom-[5px] left-6 right-6 h-[3px] rounded-full bg-white/25 overflow-hidden pointer-events-none"
          >
            <motion.span
              className="block h-full w-2/3 rounded-full bg-gradient-to-r from-[#FF62B0] via-white to-[#FF2E93]"
              initial={{ x: '-110%' }}
              animate={{ x: '170%' }}
              transition={{ repeat: Infinity, duration: 0.95, ease: 'easeInOut' }}
            />
          </span>
        </>
      )}

      <span className="relative z-10 flex items-center justify-center gap-2 whitespace-nowrap">
        {loading && !liquidShimmer ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : !loading ? (
          icon
        ) : null}
        <span>{children}</span>
      </span>
    </button>
  )
})
