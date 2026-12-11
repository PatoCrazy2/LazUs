import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AppShellContext, type AppShellContextValue } from '../../src/components/layout/AppShellContext'
import { UnverifiedEmailBanner } from '../../src/features/auth/components/UnverifiedEmailBanner'
import { AUTH_QUERY_KEY } from '../../src/features/auth/hooks/useAuth'
import { coupleCurrentQueryKey } from '../../src/features/couple/hooks/useCouple'
import { PartnerPresenceBadge } from '../../src/features/realtime/components/PartnerPresenceBadge'
import { MomentsPage } from '../../src/pages/MomentsPage'
import { TodayPage } from '../../src/pages/TodayPage'
import { UsPage } from '../../src/pages/UsPage'
import { momentsRoute } from '../../src/router'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useSearch: () => ({}),
  }
})

function createMockShell(activeTab: AppShellContextValue['activeTab']): AppShellContextValue {
  return {
    activeTab,
    openPushModal: () => undefined,
    openPairingModal: () => undefined,
    sendQuickAffection: () => undefined,
    isSendingAffection: false,
    autoRevealLatched: false,
    setBottomNavHidden: () => undefined,
  }
}

function createPreloadedClient({
  emailVerified = true,
  isPartnerOnline = true,
}: {
  emailVerified?: boolean
  isPartnerOnline?: boolean
} = {}) {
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
    emailVerified,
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
  client.setQueryData(['realtime', 'couple-presence'], { isPartnerOnline })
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
    my_tags: [],
    stats: {
      revealed_activities_count: 14,
      memories_with_media_count: 6,
      affections_sent_count: 27,
      affections_received_count: 31,
    },
  })

  return client
}

describe('Authenticated Headers & Presence - UI Regression', () => {
  it('TodayPage renders a clean greeting header without the Tema orb picker', () => {
    const client = createPreloadedClient()

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <AppShellContext.Provider value={createMockShell('today')}>
          <TodayPage />
        </AppShellContext.Provider>
      </QueryClientProvider>
    )

    expect(html).toContain('<header')
    expect(html).toContain('Emilio')
    expect(html).toContain('Capturar momento')
    expect(html).toContain('aria-label="Capturar momento para el mural del mes"')
    expect(html).not.toContain('Cambiar tema de fondo')
    expect(html).not.toContain('>Tema<')
  })

  it('MomentsPage renders sr-only title, calendar, and bottom LazUs button without tablist or Álbum, and router falls back ?tab=album safely', () => {
    const client = createPreloadedClient()

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <AppShellContext.Provider value={createMockShell('moments')}>
          <MomentsPage />
        </AppShellContext.Provider>
      </QueryClientProvider>
    )

    expect(html).toContain('<h1 class="sr-only">Nuestros momentos</h1>')
    expect(html).not.toContain('role="tablist"')
    expect(html).not.toContain('>Álbum<')
    expect(html).toContain('aria-label="Abrir Modo LazUs"')

    const fallbackSearch = momentsRoute.options.validateSearch?.({ tab: 'album', month: '2026-12' })
    expect(fallbackSearch).toEqual({ tab: 'history', month: '2026-12' })
    const lazusSearch = momentsRoute.options.validateSearch?.({ tab: 'lazus', month: '2026-12' })
    expect(lazusSearch).toEqual({ tab: 'lazus', month: '2026-12' })
  })

  it('PartnerPresenceBadge renders as an autonomous glass-chip without orphan left border and UsPage keeps stable header height', () => {
    const onlineBadgeHtml = renderToStaticMarkup(<PartnerPresenceBadge isOnline={true} />)
    expect(onlineBadgeHtml).toContain('glass-chip')
    expect(onlineBadgeHtml).toContain('En línea')
    expect(onlineBadgeHtml).not.toContain('border-l')

    const offlineBadgeHtml = renderToStaticMarkup(<PartnerPresenceBadge isOnline={false} />)
    expect(offlineBadgeHtml).toBe('')

    const offlineClient = createPreloadedClient({ isPartnerOnline: false })
    const usOfflineHtml = renderToStaticMarkup(
      <QueryClientProvider client={offlineClient}>
        <AppShellContext.Provider value={createMockShell('us')}>
          <UsPage />
        </AppShellContext.Provider>
      </QueryClientProvider>
    )

    expect(usOfflineHtml).toContain('min-h-[28px]')
    expect(usOfflineHtml).toContain('px-1')
  })

  it('UnverifiedEmailBanner delegates top safe-area padding to the shell without duplicating pt-safe', () => {
    const client = createPreloadedClient({ emailVerified: false })

    const bannerHtml = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <UnverifiedEmailBanner />
      </QueryClientProvider>
    )

    expect(bannerHtml).toContain('Verifica tu correo')
    expect(bannerHtml).not.toContain('pt-safe')
  })
})
