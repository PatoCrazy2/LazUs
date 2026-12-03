import { Heart } from 'lucide-react'
import { ChromeButton } from '../../../components/ui'

export interface AffectionGestureCardProps {
  partnerName: string
  disabled?: boolean
  onSend: () => void
}

/**
 * Botón cromado con corazón blanco para enviar un latido de afecto
 * una vez contestado el reto diario (Estados B y C).
 */
export function AffectionGestureCard({
  partnerName,
  disabled = false,
  onSend,
}: AffectionGestureCardProps) {
  return (
    <ChromeButton
      onClick={onSend}
      disabled={disabled}
      aria-label={`Enviar toque de afecto a ${partnerName}`}
      icon={<Heart className="w-4 h-4 text-white fill-white shrink-0" />}
    >
      Enviar latido a {partnerName}
    </ChromeButton>
  )
}
