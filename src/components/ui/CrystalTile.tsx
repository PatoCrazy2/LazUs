import clsx from 'clsx'
import type { ButtonHTMLAttributes, HTMLAttributes } from 'react'

export type CrystalTileSize = 'sm' | 'md' | 'lg'

const SIZE_CLASSES: Record<CrystalTileSize, string> = {
  sm: 'w-9 h-9 rounded-[12px]',
  md: 'w-12 h-12 rounded-[16px]',
  lg: 'w-[68px] h-[68px] rounded-[20px]',
}

export interface CrystalTileProps extends HTMLAttributes<HTMLDivElement> {
  size?: CrystalTileSize
}

export function CrystalTile({
  children,
  className,
  size = 'md',
  ...rest
}: CrystalTileProps) {
  return (
    <div
      className={clsx(
        'liquid-crystal-tile inline-flex items-center justify-center shrink-0',
        SIZE_CLASSES[size],
        className
      )}
      {...rest}
    >
      {children}
    </div>
  )
}

export interface CrystalIconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  size?: CrystalTileSize
}

export function CrystalIconButton({
  children,
  className,
  size = 'sm',
  type = 'button',
  disabled,
  ...rest
}: CrystalIconButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={clsx(
        'liquid-crystal-tile inline-flex items-center justify-center shrink-0 text-[var(--brand-text-muted)] hover:text-[var(--brand-text)] transition-transform',
        SIZE_CLASSES[size],
        disabled ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer active:scale-95',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
