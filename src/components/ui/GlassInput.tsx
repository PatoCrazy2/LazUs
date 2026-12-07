import clsx from 'clsx'
import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'

const BASE_FIELD_CLASS =
  'glass-input w-full rounded-xl text-base sm:text-sm text-[var(--brand-text)] placeholder:text-[var(--brand-text-muted)]/55 disabled:opacity-60 disabled:cursor-not-allowed'

export interface GlassInputProps extends InputHTMLAttributes<HTMLInputElement> {
  leftIcon?: ReactNode
}

export const GlassInput = forwardRef<HTMLInputElement, GlassInputProps>(function GlassInput(
  { className, leftIcon, ...rest },
  ref
) {
  if (leftIcon) {
    return (
      <div className="relative w-full">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--brand-text-muted)]/60 flex items-center">
          {leftIcon}
        </span>
        <input
          ref={ref}
          className={clsx(BASE_FIELD_CLASS, 'pl-9 pr-3.5 py-2.5', className)}
          {...rest}
        />
      </div>
    )
  }

  return (
    <input
      ref={ref}
      className={clsx(BASE_FIELD_CLASS, 'px-3.5 py-2.5', className)}
      {...rest}
    />
  )
})

export type GlassTextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>

export const GlassTextarea = forwardRef<HTMLTextAreaElement, GlassTextareaProps>(
  function GlassTextarea({ className, ...rest }, ref) {
    return (
      <textarea
        ref={ref}
        className={clsx(BASE_FIELD_CLASS, 'px-3.5 py-2.5 resize-none', className)}
        {...rest}
      />
    )
  }
)
