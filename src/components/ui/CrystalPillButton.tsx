import clsx from 'clsx'
import { Loader2 } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

export interface CrystalPillButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'compact'
  icon?: ReactNode
  loading?: boolean
  fullWidth?: boolean
}

export function CrystalPillButton({
  children,
  className,
  variant = 'default',
  icon,
  loading = false,
  fullWidth = false,
  type = 'button',
  disabled,
  ...rest
}: CrystalPillButtonProps) {
  const isDisabled = Boolean(disabled || loading)

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={clsx(
        'liquid-crystal-pill inline-flex items-center justify-center gap-2 rounded-full font-semibold tracking-tight text-[var(--brand-text)] select-none',
        fullWidth && 'w-full',
        variant === 'compact' ? 'h-9 px-3.5 text-xs' : 'h-[50px] px-5 text-[14.5px]',
        isDisabled ? 'opacity-55 cursor-not-allowed pointer-events-none' : 'cursor-pointer',
        className
      )}
      {...rest}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : icon}
      {children}
    </button>
  )
}
