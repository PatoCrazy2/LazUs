import { PlusSquare, Share, Smartphone } from 'lucide-react'
import { CrystalTile, GlassPanel } from '../../../components/ui'

export interface IosStandaloneInstallGuideProps {
  compact?: boolean
}

/**
 * Guía visual de 2 pasos obligatoria en iOS Safari cuando el usuario aún no ha instalado
 * LazUs en su pantalla de inicio (`!standalone`), evitando invocar `Notification.requestPermission()`.
 */
export function IosStandaloneInstallGuide({ compact = false }: IosStandaloneInstallGuideProps) {
  return (
    <GlassPanel
      variant="subtle"
      radius={20}
      padding={compact ? 'sm' : 'md'}
      className={`text-left ${compact ? 'space-y-2.5' : 'space-y-3'}`}
    >
      <div className="flex items-start gap-2.5 pr-6">
        <CrystalTile size="sm">
          <Smartphone className="w-3.5 h-3.5 text-[var(--brand-magenta)]" />
        </CrystalTile>
        <div className="space-y-0.5">
          <p className="font-brand-tagline text-xs font-bold text-[var(--brand-text)]">
            Instala LazUs en tu iPhone para recibir avisos
          </p>
          <p className="text-[11.5px] font-ui-soft text-[var(--brand-text-muted)]/85 leading-relaxed">
            En iOS, Apple requiere abrir LazUs desde tu pantalla de inicio para activar las
            notificaciones privadas.
          </p>
        </div>
      </div>

      <ol className="space-y-2 text-[11.5px] font-ui-soft text-[var(--brand-text)]">
        <li className="flex items-center gap-2 bg-white/80 rounded-xl px-3 py-2 border border-white/85">
          <span className="w-4 h-4 rounded-full bg-[var(--brand-magenta)] text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
            1
          </span>
          <Share className="w-3.5 h-3.5 text-[var(--brand-magenta)] shrink-0" />
          <span>
            Toca el ícono <strong>Compartir</strong> en la barra de Safari.
          </span>
        </li>
        <li className="flex items-center gap-2 bg-white/80 rounded-xl px-3 py-2 border border-white/85">
          <span className="w-4 h-4 rounded-full bg-[var(--brand-magenta)] text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
            2
          </span>
          <PlusSquare className="w-3.5 h-3.5 text-[var(--brand-magenta)] shrink-0" />
          <span>
            Elige <strong>&ldquo;Agregar a inicio&rdquo;</strong> y ábrela desde ahí.
          </span>
        </li>
      </ol>
    </GlassPanel>
  )
}
