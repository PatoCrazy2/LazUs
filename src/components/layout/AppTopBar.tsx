import { Sparkles, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import lazusWordmark from '../../assets/lazus-wordmark.webp'

export interface AppTopBarProps {
  partnerName?: string | null
  presenceSlot?: ReactNode
  onPartnerClick: () => void
  onOpenPairing: () => void
}

/**
 * Cabecera minimalista sobre `LiquidSilkBackground`:
 * - Izquierda: wordmark oficial de LazUs.
 * - Derecha: píldora de pareja (o acceso a vinculación si aún no está vinculada).
 */
export function AppTopBar({
  partnerName,
  presenceSlot,
  onPartnerClick,
  onOpenPairing,
}: AppTopBarProps) {
  return (
    <header className="sticky top-0 z-20 w-full pt-safe bg-gradient-to-b from-white/55 via-white/25 to-transparent backdrop-blur-[6px]">
      <div className="w-full max-w-md mx-auto flex justify-between items-center px-5 py-3.5 gap-3">
        <img
          src={lazusWordmark}
          alt="LazUs"
          decoding="async"
          className="h-[26px] w-auto object-contain opacity-95 drop-shadow-[0_4px_10px_rgba(24,24,27,0.12)] select-none"
        />

        {partnerName ? (
          <button
            type="button"
            onClick={onPartnerClick}
            aria-label={`Ver espacio con ${partnerName}`}
            className="glass-chip inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-[var(--brand-text-muted)] font-ui-soft hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer max-w-[220px]"
          >
            <Users className="w-3.5 h-3.5 text-[var(--brand-magenta)] shrink-0" />
            <span className="truncate">
              <strong className="text-[var(--brand-text)] font-semibold">{partnerName}</strong>
            </span>
            {presenceSlot}
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenPairing}
            className="glass-chip inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-[var(--brand-magenta)] hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Sin vincular</span>
          </button>
        )}
      </div>
    </header>
  )
}
