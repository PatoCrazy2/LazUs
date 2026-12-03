import clsx from 'clsx'
import { Loader2 } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import lazusChromeButton from '../../assets/lazus-chrome-button.webp'

export interface ChromeButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: ReactNode
  loading?: boolean
  fullWidth?: boolean
  size?: 'sm' | 'md'
}

export function ChromeButton({
  children,
  className,
  icon,
  loading = false,
  fullWidth = true,
  size = 'md',
  type = 'button',
  disabled,
  ...rest
}: ChromeButtonProps) {
  const isDisabled = Boolean(disabled || loading)

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={clsx(
        'relative inline-flex items-center justify-center gap-2 rounded-full overflow-hidden text-white font-semibold tracking-tight select-none transition-transform drop-shadow-[0_10px_22px_rgba(24,24,27,0.25)]',
        fullWidth && 'w-full',
        size === 'md' ? 'h-[54px] px-6 text-[15.5px]' : 'h-[44px] px-5 text-sm',
        isDisabled ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer active:scale-[0.985]',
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
      <span className="relative z-10 flex items-center justify-center gap-2 whitespace-nowrap">
        {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : icon}
        <span>{children}</span>
      </span>
    </button>
  )
}
