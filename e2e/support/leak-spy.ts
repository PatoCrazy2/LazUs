import { expect, type Page, type Response, type WebSocket } from '@playwright/test'

export interface CapturedActivityHttpResponse {
  url: string
  status: number
  body: string
}

export interface CapturedWsFrame {
  url: string
  payload: string
}

export interface LeakSpy {
  readonly httpResponses: CapturedActivityHttpResponse[]
  readonly wsFrames: CapturedWsFrame[]
  flush: () => Promise<void>
  hasRealtimeSocket: () => boolean
  hasReceivedWsEvent: (eventType: string) => boolean
  waitForWsEvent: (eventType: string, timeoutMs?: number) => Promise<void>
  assertNoLeak: (secret: string) => Promise<void>
  dispose: () => void
}

/**
 * Instala un espía de red en una `Page` de Playwright para auditar la invariante
 * Zero-Leak del Blind Reveal:
 * - Captura los cuerpos de todas las respuestas HTTP bajo `/api/activities/*`.
 * - Captura todos los frames WebSocket recibidos (`framereceived`).
 *
 * Debe instalarse ANTES de `page.goto(...)` para capturar tanto el handshake
 * WebSocket inicial como todas las peticiones de actividad.
 */
export function installLeakSpy(page: Page): LeakSpy {
  const httpResponses: CapturedActivityHttpResponse[] = []
  const wsFrames: CapturedWsFrame[] = []
  const sockets: WebSocket[] = []
  const pendingReads = new Set<Promise<void>>()

  const onResponse = (response: Response) => {
    const url = response.url()
    if (!url.includes('/api/activities')) {
      return
    }

    const readTask = response
      .text()
      .then((body) => {
        httpResponses.push({
          url,
          status: response.status(),
          body,
        })
      })
      .catch(() => {
        // Ignorar respuestas sin cuerpo o canceladas al cerrar el contexto
      })
      .finally(() => {
        pendingReads.delete(readTask)
      })

    pendingReads.add(readTask)
  }

  const onWebSocket = (ws: WebSocket) => {
    sockets.push(ws)
    ws.on('framereceived', (frame) => {
      const payload =
        typeof frame.payload === 'string'
          ? frame.payload
          : frame.payload.toString('utf8')
      wsFrames.push({
        url: ws.url(),
        payload,
      })
    })
  }

  page.on('response', onResponse)
  page.on('websocket', onWebSocket)

  const flush = async () => {
    while (pendingReads.size > 0) {
      await Promise.allSettled([...pendingReads])
    }
  }

  const hasRealtimeSocket = () =>
    sockets.some((ws) => ws.url().includes('/api/realtime/ws') && !ws.isClosed())

  const hasReceivedWsEvent = (eventType: string) =>
    wsFrames.some((frame) => {
      try {
        const parsed = JSON.parse(frame.payload) as { type?: unknown }
        return parsed.type === eventType
      } catch {
        return false
      }
    })

  const waitForWsEvent = async (eventType: string, timeoutMs = 15_000) => {
    await expect
      .poll(() => hasReceivedWsEvent(eventType), {
        timeout: timeoutMs,
        message: `Esperando frame WebSocket con type="${eventType}"`,
      })
      .toBe(true)
  }

  const assertNoLeak = async (secret: string) => {
    await flush()

    for (const res of httpResponses) {
      expect(
        res.body,
        `FUGA ZERO-LEAK detectada en respuesta HTTP ${res.status} ${res.url}`
      ).not.toContain(secret)
    }

    for (const frame of wsFrames) {
      expect(
        frame.payload,
        `FUGA ZERO-LEAK detectada en frame WebSocket de ${frame.url}`
      ).not.toContain(secret)
    }
  }

  const dispose = () => {
    page.off('response', onResponse)
    page.off('websocket', onWebSocket)
  }

  return {
    httpResponses,
    wsFrames,
    flush,
    hasRealtimeSocket,
    hasReceivedWsEvent,
    waitForWsEvent,
    assertNoLeak,
    dispose,
  }
}
