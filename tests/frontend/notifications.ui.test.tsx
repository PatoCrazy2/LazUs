import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ContextualPushPrompt,
  IosStandaloneInstallGuide,
  PushSettingsModal,
  createNotificationNavigationDispatcher,
  parseNotificationNavigateEvent,
  shouldShowPostSealPushModal,
} from '../../src/features/notifications'

function createPreloadedClient(deviceState: unknown) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
  client.setQueryData(['notifications', 'device-state'], deviceState)
  return client
}

describe('Notifications UI Components (iOS Guide, Soft-Ask & Settings Modal) - Fase 3', () => {
  it('renderiza la guía visual de 2 pasos para instalar en pantalla de inicio de iOS Safari', () => {
    const html = renderToStaticMarkup(<IosStandaloneInstallGuide />)
    expect(html).toContain('Instala LazUs en tu iPhone para recibir avisos')
    expect(html).toContain('Compartir')
    expect(html).toContain('Agregar a inicio')
  })

  it('ContextualPushPrompt muestra invitación cálida post-acción con el nombre de la pareja', () => {
    const client = createPreloadedClient({
      env: { capability: 'prompt', isIos: false, isStandalone: true, permission: 'default' },
      localEndpoint: null,
      serverEnabled: true,
      currentDeviceSubscribed: false,
      subscriptionsCount: 0,
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <ContextualPushPrompt partnerName="Sofía" variant="post_submission" />
      </QueryClientProvider>
    )

    expect(html).toContain('¿Te avisamos cuando Sofía responda?')
    expect(html).toContain('Activar avisos')
    expect(html).toContain('Cerrar sugerencia de avisos')
    expect(html).not.toContain('Ahora no')
  })

  it('ContextualPushPrompt despliega automáticamente la guía iOS cuando Safari no está en standalone', () => {
    const client = createPreloadedClient({
      env: {
        capability: 'ios_needs_install',
        isIos: true,
        isStandalone: false,
        permission: 'unsupported',
      },
      localEndpoint: null,
      serverEnabled: false,
      currentDeviceSubscribed: false,
      subscriptionsCount: 0,
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <ContextualPushPrompt partnerName="Sofía" />
      </QueryClientProvider>
    )

    expect(html).toContain('Instala LazUs en tu iPhone para recibir avisos')
    expect(html).not.toContain('Activar avisos')
  })

  it('PushSettingsModal muestra estado activo, botón de prueba de 3s y garantía Zero-Leak', () => {
    const client = createPreloadedClient({
      env: { capability: 'granted', isIos: true, isStandalone: true, permission: 'granted' },
      localEndpoint: 'https://web.push.apple.com/device-1',
      serverEnabled: true,
      currentDeviceSubscribed: true,
      subscriptionsCount: 2,
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <PushSettingsModal isOpen={true} onClose={() => undefined} partnerName="Sofía" />
      </QueryClientProvider>
    )

    expect(html).toContain('Activos en este dispositivo')
    expect(html).toContain('Enviar aviso de prueba (en 3s)')
    expect(html).toContain('Tienes 2 dispositivos vinculados')
    expect(html).toContain('Privacidad Zero-Leak')
  })
})

describe('shouldShowPostSealPushModal - Disparo post-sellado', () => {
  afterEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear()
    }
  })

  it('permite abrir el modal en estados elegibles (prompt, unsubscribed, ios_needs_install) la primera vez', () => {
    expect(shouldShowPostSealPushModal('prompt', 'user-1')).toBe(true)
    expect(shouldShowPostSealPushModal('unsubscribed', 'user-1')).toBe(true)
    expect(shouldShowPostSealPushModal('ios_needs_install', 'user-1')).toBe(true)
  })

  it('no abre el modal si ya fue suscrito, bloqueado, no soportado o ya visto por el usuario', () => {
    expect(shouldShowPostSealPushModal('subscribed', 'user-1')).toBe(false)
    expect(shouldShowPostSealPushModal('denied', 'user-1')).toBe(false)
    expect(shouldShowPostSealPushModal('unsupported', 'user-1')).toBe(false)

    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('lazus_post_seal_push_modal_seen:user-1', '1')
      expect(shouldShowPostSealPushModal('prompt', 'user-1')).toBe(false)
      expect(shouldShowPostSealPushModal('prompt', 'user-2')).toBe(true)
    }
  })
})

describe('parseNotificationNavigateEvent - Deep-linking SPA desde Service Worker', () => {
  it('acepta mensajes válidos y sanitiza los parámetros de ruta interna', () => {
    expect(
      parseNotificationNavigateEvent({
        type: 'LAZUS_NOTIFICATION_NAVIGATE',
        url: '/?focus=reveal',
      })
    ).toBe('/?focus=reveal')

    expect(
      parseNotificationNavigateEvent({
        type: 'LAZUS_NOTIFICATION_NAVIGATE',
        url: '/moments?tab=lazus&month=2026-12&extra=ignored',
      })
    ).toBe('/moments?tab=lazus&month=2026-12')

    expect(
      parseNotificationNavigateEvent({
        type: 'LAZUS_NOTIFICATION_NAVIGATE',
        url: '/us?open=notifications',
      })
    ).toBe('/us?open=notifications')
  })

  it('descarta mensajes inválidos, externos o con campos extra (Zero-Leak strict)', () => {
    expect(parseNotificationNavigateEvent(null)).toBeNull()
    expect(
      parseNotificationNavigateEvent({
        type: 'LAZUS_PUSH_SIGNAL',
        tag: 'lazus-affection',
      })
    ).toBeNull()
    expect(
      parseNotificationNavigateEvent({
        type: 'LAZUS_NOTIFICATION_NAVIGATE',
        url: 'https://evil.example/steal',
      })
    ).toBeNull()
    expect(
      parseNotificationNavigateEvent({
        type: 'LAZUS_NOTIFICATION_NAVIGATE',
        url: '//evil.example',
      })
    ).toBeNull()
    expect(
      parseNotificationNavigateEvent({
        type: 'LAZUS_NOTIFICATION_NAVIGATE',
        url: '/us?open=notifications',
        secret: 'should-fail',
      })
    ).toBeNull()
  })

  it('deduplica navegaciones repetidas entre postMessage y visibilitychange y evita re-navegar en cold boot', () => {
    const navigated: string[] = []
    let fakeNow = 1_000
    let currentRelativeUrl = '/'

    const dispatch = createNotificationNavigationDispatcher((url) => navigated.push(url), {
      dedupeWindowMs: 1_500,
      now: () => fakeNow,
      getCurrentRelativeUrl: () => currentRelativeUrl,
    })

    // 1. Llega por postMessage -> navega
    expect(dispatch('/moments?tab=lazus&month=2026-12', 'message')).toBe(true)
    expect(navigated).toEqual(['/moments?tab=lazus&month=2026-12'])

    // 2. 300ms después llega por visibilitychange con la misma URL -> deduplicado
    fakeNow += 300
    expect(dispatch('/moments?tab=lazus&month=2026-12', 'mailbox_resume')).toBe(false)
    expect(navigated).toHaveLength(1)

    // 3. Pasada la ventana de deduplicación vuelve a permitirse
    fakeNow += 1_600
    expect(dispatch('/moments?tab=lazus&month=2026-12', 'mailbox_resume')).toBe(true)
    expect(navigated).toHaveLength(2)

    // 4. En arranque en frío (mailbox_mount), si openWindow ya aterrizó en targetUrl no duplica navegación
    currentRelativeUrl = '/us?open=notifications'
    fakeNow += 5_000
    expect(dispatch('/us?open=notifications', 'mailbox_mount')).toBe(false)
    expect(navigated).toHaveLength(2)

    // 5. Si iOS abrió start_url `/` ignorando openWindow, mailbox_mount sí navega al destino real
    currentRelativeUrl = '/'
    fakeNow += 5_000
    expect(dispatch('/us?focus=anniversary', 'mailbox_mount')).toBe(true)
    expect(navigated).toEqual([
      '/moments?tab=lazus&month=2026-12',
      '/moments?tab=lazus&month=2026-12',
      '/us?focus=anniversary',
    ])
  })
})
