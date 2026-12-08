import { memo } from 'react'
import lazusChromeHeartSticker from '../../assets/lazus-chrome-heart-sticker.webp'

export interface ChromeDaysStickerProps {
  /** Tamaño cuadrado CSS en píxeles (por defecto 136px). */
  size?: number
  /** Acción al tocar el sticker (ej. abrir editor de aniversario). */
  onClick?: () => void
  ariaLabel?: string
  className?: string
}

/**
 * Sticker cromado limpio con corazón en relieve (WebP transparente troquelado,
 * cero contextos WebGL extra).
 */
export const ChromeDaysSticker = memo(function ChromeDaysSticker({
  size = 136,
  onClick,
  ariaLabel = 'Editar fecha de aniversario',
  className = '',
}: ChromeDaysStickerProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      data-testid="chrome-days-sticker"
      style={{ width: size, height: size }}
      className={`group relative inline-flex items-center justify-center rounded-full shrink-0 select-none cursor-pointer transition-transform duration-150 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/90 drop-shadow-[0_12px_24px_rgba(24,10,28,0.30)] ${className}`.trim()}
    >
      <img
        src={lazusChromeHeartSticker}
        alt=""
        aria-hidden="true"
        decoding="async"
        className="w-full h-full object-contain pointer-events-none select-none"
      />
    </button>
  )
})
