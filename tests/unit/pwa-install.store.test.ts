import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  initPwaInstallListeners,
  pwaInstallStore,
  type BeforeInstallPromptEvent,
} from '../../src/lib/pwaInstallStore'

class FakeWindowTarget extends EventTarget {
  matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
  })
}

function createFakeBeforeInstallPromptEvent(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as BeforeInstallPromptEvent & {
    prompt: ReturnType<typeof vi.fn>
  }
  event.prompt = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(event, 'userChoice', {
    value: Promise.resolve({ outcome, platform: 'web' }),
  })
  return event
}

describe('pwaInstallStore (Android / Chromium beforeinstallprompt)', () => {
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  let fakeDataset: Record<string, string>

  beforeEach(() => {
    const fakeWindow = new FakeWindowTarget()
    fakeDataset = {}
    vi.stubGlobal('window', fakeWindow)
    vi.stubGlobal('document', { documentElement: { dataset: fakeDataset } })
    pwaInstallStore._resetForTests()
    initPwaInstallListeners()
  })

  afterEach(() => {
    pwaInstallStore._resetForTests()
    vi.unstubAllGlobals()
    if (originalWindow !== undefined) {
      globalThis.window = originalWindow
    }
    if (originalDocument !== undefined) {
      globalThis.document = originalDocument
    }
  })

  it('captura beforeinstallprompt, previene el banner por defecto y habilita canInstall', () => {
    expect(pwaInstallStore.getSnapshot().canInstall).toBe(false)

    const event = createFakeBeforeInstallPromptEvent('accepted')
    window.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(pwaInstallStore.getSnapshot().canInstall).toBe(true)
  })

  it('invoca prompt(), marca standalone al aceptar y limpia el evento diferido', async () => {
    const event = createFakeBeforeInstallPromptEvent('accepted')
    window.dispatchEvent(event)

    const outcome = await pwaInstallStore.promptInstall()
    expect(outcome).toBe('accepted')
    expect(event.prompt).toHaveBeenCalledTimes(1)
    expect(pwaInstallStore.getSnapshot().canInstall).toBe(false)
    expect(pwaInstallStore.getSnapshot().isStandalone).toBe(true)

    // Un segundo intento sin nuevo evento devuelve unavailable
    expect(await pwaInstallStore.promptInstall()).toBe('unavailable')
  })

  it('oculta el botón automáticamente al recibir el evento appinstalled', () => {
    expect(fakeDataset.pwaStandalone).toBe('false')
    const event = createFakeBeforeInstallPromptEvent('dismissed')
    window.dispatchEvent(event)
    expect(pwaInstallStore.getSnapshot().canInstall).toBe(true)

    window.dispatchEvent(new Event('appinstalled'))
    expect(pwaInstallStore.getSnapshot().canInstall).toBe(false)
    expect(pwaInstallStore.getSnapshot().isStandalone).toBe(true)
    expect(fakeDataset.pwaStandalone).toBe('true')
  })

  it('sincroniza data-pwa-standalone="true" cuando iOS WebClip reporta navigator.standalone === true', () => {
    vi.stubGlobal('navigator', { standalone: true })
    pwaInstallStore._resetForTests()
    initPwaInstallListeners()
    expect(pwaInstallStore.getSnapshot().isStandalone).toBe(true)
    expect(fakeDataset.pwaStandalone).toBe('true')
  })
})
