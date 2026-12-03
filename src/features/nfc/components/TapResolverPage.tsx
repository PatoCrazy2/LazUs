import { useNavigate, useParams } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { LiquidSilkBackground } from '../../../components/ui/LiquidSilkBackground'
import { useAuth } from '../../auth/hooks/useAuth'
import { resolveTapAction } from '../services/tapResolver'

/**
 * TapResolverPage: Punto de entrada para deep links HTTPS /tap/:tagId de pulseras NFC.
 * Resuelve en <50 ms desde Dexie sin parpadeos y redirige reemplazando la entrada del historial.
 */
export function TapResolverPage() {
  const { tagId } = useParams({ from: '/tap/$tagId' })
  const navigate = useNavigate()
  const { isAuthenticated, hasResolvedInitialAuth } = useAuth()
  const resolvedTagRef = useRef<string | null>(null)

  useEffect(() => {
    if (!hasResolvedInitialAuth) return

    if (!isAuthenticated) {
      void navigate({
        to: '/login',
        search: { redirect: `/tap/${tagId}` },
        replace: true,
      })
      return
    }

    if (resolvedTagRef.current === tagId) return
    resolvedTagRef.current = tagId

    void resolveTapAction(tagId)
      .then((decision) => {
        if (decision.type === 'redirect_link') {
          void navigate({
            to: '/link/$identifier',
            params: { identifier: decision.identifier },
            replace: true,
          })
          return
        }

        void navigate({
          to: '/',
          search: { tapIntent: decision.tapIntent },
          replace: true,
        })
      })
      .catch(() => {
        void navigate({
          to: '/',
          search: {},
          replace: true,
        })
      })
  }, [hasResolvedInitialAuth, isAuthenticated, tagId, navigate])

  return (
    <div
      className="relative z-10 min-h-[100dvh] w-full bg-transparent select-none"
      aria-busy="true"
      aria-label="Conectando con tu espacio"
    >
      <LiquidSilkBackground />
    </div>
  )
}
