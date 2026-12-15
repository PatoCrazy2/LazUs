import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AppShellContext, type AppShellContextValue } from '../../src/components/layout/AppShellContext'
import { UsSettingsModal } from '../../src/components/layout/UsSettingsModal'
import { EditDisplayNameModal } from '../../src/features/auth/components'
import { AUTH_QUERY_KEY } from '../../src/features/auth/hooks/useAuth'
import { AnniversaryModal, NfcTagsModal } from '../../src/features/couple/components'
import { coupleCurrentQueryKey } from '../../src/features/couple/hooks/useCouple'
import { UsPage } from '../../src/pages/UsPage'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useSearch: () => ({}),
  }
})

const MOCK_APP_SHELL: AppShellContextValue = {
  activeTab: 'us',
  openPushModal: () => undefined,
  openPairingModal: () => undefined,
  sendQuickAffection: () => undefined,
  isSendingAffection: false,
  autoRevealLatched: false,
  setBottomNavHidden: () => undefined,
}

function createPreloadedClient({ paired }: { paired: boolean }) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

  const user = {
    id: 'user-1',
    email: 'emilio@lazus.app',
    displayName: 'Emilio García',
    avatarUrl: null,
    emailVerified: true,
    hasPassword: true,
  }

  client.setQueryData(AUTH_QUERY_KEY, user)
  client.setQueryData(['notifications', 'device-state'], {
    env: { capability: 'prompt', isIos: false, isStandalone: true, permission: 'default' },
    localEndpoint: null,
    serverEnabled: true,
    currentDeviceSubscribed: false,
    subscriptionsCount: 0,
  })
  client.setQueryData(['realtime', 'couple-presence'], { isPartnerOnline: true })

  if (paired) {
    client.setQueryData(coupleCurrentQueryKey(user.id), {
      couple: {
        id: 'couple-1',
        status: 'active',
        anniversary_date: '2025-02-14T12:00:00.000Z',
        created_at: '2025-02-14T12:00:00.000Z',
      },
      partner: {
        id: 'user-2',
        display_name: 'Sofía Méndez',
        avatar_url: null,
      },
      my_tags: [
        {
          id: 'tag-1',
          tag_identifier: 'NFC-LAZUS-001',
          last_tapped_at: '2026-12-07T18:00:00.000Z',
        },
      ],
      stats: {
        revealed_activities_count: 14,
        memories_with_media_count: 6,
        affections_sent_count: 27,
        affections_received_count: 31,
      },
    })
  } else {
    client.setQueryData(coupleCurrentQueryKey(user.id), {
      couple: null,
      partner: null,
      my_tags: [],
      stats: {
        revealed_activities_count: 0,
        memories_with_media_count: 0,
        affections_sent_count: 0,
        affections_received_count: 0,
      },
    })
  }

  return client
}

describe('UsPage & Modales Liquid Crystal - UI', () => {
  it('renderiza la jerarquía editorial en pareja: nombres en cromo, días juntos, estadísticas y atmósfera', () => {
    const client = createPreloadedClient({ paired: true })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <AppShellContext.Provider value={MOCK_APP_SHELL}>
          <UsPage />
        </AppShellContext.Provider>
      </QueryClientProvider>
    )

    expect(html).toContain('aria-label="Emilio"')
    expect(html).toContain('aria-label="&amp;"')
    expect(html).toContain('aria-label="Sofía"')
    expect(html).toContain('data-testid="chrome-days-sticker"')
    expect(html).toContain('días juntos')
    expect(html).toContain('14')
    expect(html).toContain('retos')
    expect(html).toContain('27')
    expect(html).toContain('enviados')
    expect(html).toContain('31')
    expect(html).toContain('recibidos')
    expect(html).toContain('Atmósfera de seda')
    expect(html).toContain('data-testid="liquid-glass-droplet"')
    expect(html).toContain('aria-label="Abrir ajustes"')
    expect(html).not.toContain('Pulseras NFC')
  })

  it('renderiza estado sin vincular centrado con CTA de vinculación', () => {
    const client = createPreloadedClient({ paired: false })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <AppShellContext.Provider value={MOCK_APP_SHELL}>
          <UsPage />
        </AppShellContext.Provider>
      </QueryClientProvider>
    )

    expect(html).toContain('Aún sin pareja vinculada')
    expect(html).toContain('Vincular pareja')
    expect(html).toContain('Atmósfera de seda')
  })

  it('renderiza UsSettingsModal, AnniversaryModal, NfcTagsModal y EditDisplayNameModal', () => {
    const settingsHtml = renderToStaticMarkup(
      <UsSettingsModal
        isOpen={true}
        onClose={() => undefined}
        hasPartner={true}
        nfcTagsCount={1}
        nfcSubtitle="Hace 1 h"
        pushBadge={{ label: 'Activos', className: 'bg-emerald-50/95' }}
        outbox={{
          pendingCount: 0,
          failedCount: 0,
          totalCount: 0,
          isOnline: true,
          isRetrying: false,
          retryPending: async () => undefined,
        }}
        displayName="Emilio García"
        email="emilio@lazus.app"
        isLoggingOut={false}
        onOpenPushModal={() => undefined}
        onOpenNfcTagsModal={() => undefined}
        onOpenEditNameModal={() => undefined}
        onLogout={async () => undefined}
      />
    )
    expect(settingsHtml).toContain('Ajustes')
    expect(settingsHtml).toContain('Avisos Privados')
    expect(settingsHtml).toContain('Pulseras NFC')
    expect(settingsHtml).toContain('Emilio García')

    const anniversaryHtml = renderToStaticMarkup(
      <AnniversaryModal
        isOpen={true}
        onClose={() => undefined}
        currentAnniversaryDate="2025-02-14"
        partnerName="Sofía Núñez"
        onSave={async () => undefined}
        isSaving={false}
      />
    )
    expect(anniversaryHtml).toContain('Nuestra fecha')
    expect(anniversaryHtml).toContain('Sofía Núñez')
    expect(anniversaryHtml).not.toContain('Quitar fecha')
    expect(anniversaryHtml).not.toContain('Guardar fecha')
    expect(anniversaryHtml).toContain('2025')

    const emptyAnniversaryHtml = renderToStaticMarkup(
      <AnniversaryModal
        isOpen={true}
        onClose={() => undefined}
        currentAnniversaryDate={null}
        partnerName="Sofía Núñez"
        onSave={async () => undefined}
        isSaving={false}
      />
    )
    expect(emptyAnniversaryHtml).toContain('Toca para elegir la fecha')
    expect(emptyAnniversaryHtml).toContain('Guardar fecha')
    expect(emptyAnniversaryHtml).not.toContain('Quitar fecha')

    const nfcHtml = renderToStaticMarkup(
      <NfcTagsModal
        isOpen={true}
        onClose={() => undefined}
        tags={[{ id: '1', tag_identifier: 'NFC-LAZUS-001', last_tapped_at: null }]}
        partnerName="Sofía"
      />
    )
    expect(nfcHtml).toContain('Pulseras NFC')
    expect(nfcHtml).toContain('Pulsera #1')
    expect(nfcHtml).toContain('Sin uso aún')

    const nameHtml = renderToStaticMarkup(
      <EditDisplayNameModal
        isOpen={true}
        onClose={() => undefined}
        currentDisplayName="Emilio García"
        partnerFirstName="Sofía"
        onSave={async () => undefined}
        isSaving={false}
      />
    )
    expect(nameHtml).toContain('Tu nombre visible')
    expect(nameHtml).toContain('Emilio &amp; Sofía')
  })
})
