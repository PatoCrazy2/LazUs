import { Heart, Sparkles } from 'lucide-react'
import { CrystalTile } from '../../../components/ui'

export interface AffectionGestureCardProps {
  partnerName: string
  disabled?: boolean
  onSend: () => void
}

/**
 * Tarjeta-gesto compacta Liquid Crystal para enviar un toque de afecto
 * una vez contestado el reto diario (Estados B y C).
 */
export function AffectionGestureCard({
  partnerName,
  disabled = false,
  onSend,
}: AffectionGestureCardProps) {
  return (
    <button
      type="button"
      onClick={onSend}
      disabled={disabled}
      aria-label={`Enviar toque de afecto a ${partnerName}`}
      className="group liquid-crystal-card w-full rounded-[24px] px-4 py-3.5 flex items-center gap-3.5 text-left transition-transform cursor-pointer active:scale-[0.985] disabled:opacity-60 disabled:cursor-not-allowed select-none"
    >
      <CrystalTile
        size="md"
        className="group-active:scale-95 transition-transform"
      >
        <Heart className="w-5 h-5 text-[var(--brand-magenta)] fill-[var(--brand-magenta)] drop-shadow-[0_2px_8px_rgba(255,46,147,0.35)]" />
      </CrystalTile>

      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-brand-tagline text-[15px] font-bold tracking-[-0.01em] text-[var(--brand-text)] truncate">
          Pensando en {partnerName}
        </p>
        <p className="text-xs font-ui-soft text-[var(--brand-text-muted)]/85">
          Toca para enviarle un latido
        </p>
      </div>

      <Sparkles className="w-4 h-4 text-[var(--brand-pink)] opacity-80 group-hover:opacity-100 transition-opacity shrink-0" />
    </button>
  )
}
