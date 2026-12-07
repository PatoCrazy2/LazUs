import { useNavigate, useSearch } from '@tanstack/react-router'
import clsx from 'clsx'
import { BookHeart, Images } from 'lucide-react'
import { useAppShell } from '../components/layout/AppShellContext'
import { ChromeButton, GlassPanel } from '../components/ui'
import { MomentsCalendar } from '../features/activities/components'
import { useCouple } from '../features/couple/hooks/useCouple'
import { MomentsGallery } from '../features/media'
import type { MomentsTab } from '../router'

export function MomentsPage() {
  const { partner } = useCouple()
  const { openPairingModal } = useAppShell()
  const { tab } = useSearch({ strict: false }) as { tab?: MomentsTab }
  const navigate = useNavigate()

  const activeTab: MomentsTab = tab === 'album' ? 'album' : 'history'

  const setActiveTab = (next: MomentsTab) => {
    void navigate({
      to: '/moments',
      search: next === 'history' ? {} : { tab: next },
      replace: true,
    })
  }

  if (!partner) {
    return (
      <div className="w-full flex-1 flex flex-col justify-center">
        <GlassPanel radius={32} padding="lg" className="w-full text-center space-y-5 my-auto">
          <div className="space-y-2">
            <h1 className="font-brand-tagline text-[22px] font-bold tracking-[-0.02em] text-[var(--brand-text)]">
              Sus recuerdos vivirán aquí
            </h1>
            <p className="font-ui-soft text-sm leading-relaxed text-[var(--brand-text-muted)]/85">
              Vincula a tu pareja para empezar a guardar sus retos revelados y su álbum semanal y
              mensual.
            </p>
          </div>
          <ChromeButton onClick={openPairingModal}>Vincular pareja ahora</ChromeButton>
        </GlassPanel>
      </div>
    )
  }

  return (
    <div className="w-full space-y-3.5 text-left">
      <div className="space-y-2.5">
        <h1 className="font-brand-tagline text-[24px] font-bold tracking-[-0.02em] leading-tight text-[var(--brand-text)] px-1">
          Nuestros momentos
        </h1>

        <div
          role="tablist"
          aria-label="Secciones de Momentos"
          className="glass-chip rounded-full p-1 grid grid-cols-2 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={clsx(
              'inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs font-ui-soft transition-all cursor-pointer',
              activeTab === 'history'
                ? 'bg-[var(--brand-blush)]/90 text-[var(--brand-magenta)] font-semibold shadow-2xs'
                : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)] font-medium'
            )}
          >
            <BookHeart className="w-3.5 h-3.5" />
            <span>Recuerdos</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'album'}
            onClick={() => setActiveTab('album')}
            className={clsx(
              'inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs font-ui-soft transition-all cursor-pointer',
              activeTab === 'album'
                ? 'bg-[var(--brand-blush)]/90 text-[var(--brand-magenta)] font-semibold shadow-2xs'
                : 'text-[var(--brand-text-muted)]/80 hover:text-[var(--brand-text)] font-medium'
            )}
          >
            <Images className="w-3.5 h-3.5" />
            <span>Álbum</span>
          </button>
        </div>
      </div>

      {activeTab === 'history' ? <MomentsCalendar /> : <MomentsGallery />}
    </div>
  )
}
