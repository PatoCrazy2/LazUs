import clsx from 'clsx'
import type { HTMLAttributes } from 'react'

export type GlassPanelPadding = 'none' | 'sm' | 'md' | 'lg'

const PADDING_CLASSES: Record<GlassPanelPadding, string> = {
  none: '',
  sm: 'p-3.5',
  md: 'p-5',
  lg: 'p-6',
}

export interface GlassPanelProps extends HTMLAttributes<HTMLElement> {
  radius?: number
  padding?: GlassPanelPadding
  variant?: 'crystal' | 'subtle'
  as?: 'div' | 'section' | 'article'
}

export function GlassPanel({
  children,
  className,
  radius = 28,
  padding = 'md',
  variant = 'crystal',
  as = 'div',
  style,
  ...rest
}: GlassPanelProps) {
  const Component = as

  return (
    <Component
      className={clsx(
        variant === 'crystal' ? 'liquid-crystal-card' : 'glass-panel',
        PADDING_CLASSES[padding],
        className
      )}
      style={{ borderRadius: `${radius}px`, ...style }}
      {...rest}
    >
      {children}
    </Component>
  )
}
