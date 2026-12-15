import { describe, expect, it, vi } from 'vitest'
import {
  CoupleDurableObject,
  INTERNAL_COUPLE_ID_HEADER,
  INTERNAL_ROOM_SCOPE_HEADER,
  INTERNAL_USER_ID_HEADER,
  MAX_WEBSOCKETS_PER_USER,
  type CoupleRoomRuntime,
} from '../../server/features/realtime/couple.durable-object'
import { resolveAllowedOrigin, validateCsrfHeaders } from '../../server/lib/origin'

interface FakeSocket {
  sent: string[]
  closed: boolean
  closeCode?: number
  closeReason?: string
  attachment: unknown
  serializeAttachment(value: unknown): void
  deserializeAttachment(): unknown
  send(data: string): void
  close(code?: number, reason?: string): void
}

function createFakeSocket(): FakeSocket {
  const socket: FakeSocket = {
    sent: [],
    closed: false,
    attachment: null,
    serializeAttachment(value: unknown) {
      socket.attachment = JSON.parse(JSON.stringify(value))
    },
    deserializeAttachment() {
      return socket.attachment
    },
    send(data: string) {
      if (socket.closed) {
        throw new Error('Socket closed')
      }
      socket.sent.push(data)
    },
    close(code?: number, reason?: string) {
      socket.closed = true
      socket.closeCode = code
      socket.closeReason = reason
    },
  }
  return socket
}

function createFakeHibernationState() {
  const acceptedSockets: Array<{ ws: FakeSocket; tags: string[] }> = []
  const deleteAll = vi.fn().mockResolvedValue(undefined)

  const state = {
    acceptWebSocket(ws: WebSocket, tags?: string[]) {
      acceptedSockets.push({ ws: ws as unknown as FakeSocket, tags: tags ?? [] })
    },
    getWebSockets(tag?: string): WebSocket[] {
      return acceptedSockets
        .filter((entry) => !entry.ws.closed && (!tag || entry.tags.includes(tag)))
        .map((entry) => entry.ws as unknown as WebSocket)
    },
    setWebSocketAutoResponse() {
      // No-op para test unitario
    },
    storage: { deleteAll },
  }

  return { state: state as unknown as DurableObjectState, acceptedSockets }
}

function createSteppingRuntime() {
  const createdServers: FakeSocket[] = []
  let tick = 0
  const baseMs = Date.parse('2026-12-14T20:00:00.000Z')

  const runtime: CoupleRoomRuntime = {
    createWebSocketPair: () => {
      const client = createFakeSocket()
      const server = createFakeSocket()
      createdServers.push(server)
      return {
        client: client as unknown as WebSocket,
        server: server as unknown as WebSocket,
      }
    },
    createUpgradeResponse: (client: WebSocket) => {
      const res = new Response(null, { status: 200 }) as Response & { webSocket?: WebSocket }
      res.webSocket = client
      return res
    },
    createAutoResponsePair: (request: string, response: string) =>
      ({ request, response }) as unknown as WebSocketRequestResponsePair,
    now: () => {
      tick += 1
      return new Date(baseMs + tick * 1000)
    },
  }

  return { runtime, createdServers }
}

describe('Bloque 3 — Tests unitarios de seguridad (B1 y B6)', () => {
  const prodEnv = { ENVIRONMENT: 'production', APP_BASE_URL: 'https://lazus.app' }
  const devEnv = { ENVIRONMENT: 'development', APP_BASE_URL: 'http://localhost:5173' }

  describe('B1: Política compartida de Origin y límite de WebSockets por usuario en Durable Object', () => {
    it('resolveAllowedOrigin aplica política estricta en producción y loopback en desarrollo', () => {
      expect(resolveAllowedOrigin('https://lazus.app', prodEnv)).toBe('https://lazus.app')
      expect(resolveAllowedOrigin('https://evil.example', prodEnv)).toBeNull()
      expect(resolveAllowedOrigin('https://sub.lazus.app', prodEnv)).toBeNull()
      expect(resolveAllowedOrigin('http://localhost:5173', prodEnv)).toBeNull()
      expect(resolveAllowedOrigin('null', prodEnv)).toBeNull()

      expect(resolveAllowedOrigin('http://localhost:5173', devEnv)).toBe('http://localhost:5173')
      expect(resolveAllowedOrigin('http://127.0.0.1:8787', devEnv)).toBe('http://127.0.0.1:8787')
      expect(resolveAllowedOrigin('https://evil.example', devEnv)).toBeNull()
      expect(resolveAllowedOrigin('null', devEnv)).toBeNull()
    })

    it('CoupleDurableObject limita conexiones simultáneas por userId cerrando las más antiguas sin afectar a la pareja', async () => {
      const fakeState = createFakeHibernationState()
      const { runtime, createdServers } = createSteppingRuntime()
      const room = new CoupleDurableObject(fakeState.state, {}, runtime)

      const coupleId = '11111111-1111-4111-8111-111111111111'
      const userA = '22222222-2222-4222-8222-222222222222'
      const userB = '33333333-3333-4333-8333-333333333333'

      const connect = (uid: string) =>
        new Request('https://couple-room/connect', {
          method: 'GET',
          headers: {
            Upgrade: 'websocket',
            [INTERNAL_USER_ID_HEADER]: uid,
            [INTERNAL_COUPLE_ID_HEADER]: coupleId,
          },
        })

      // Conectar pareja B primero (debe quedar intacta)
      await room.fetch(connect(userB))
      const wsB = createdServers[0]

      // Conectar A MAX_WEBSOCKETS_PER_USER + 2 veces
      const userASockets: FakeSocket[] = []
      for (let i = 0; i < MAX_WEBSOCKETS_PER_USER + 2; i += 1) {
        await room.fetch(connect(userA))
        userASockets.push(createdServers[createdServers.length - 1])
      }

      // Las 2 conexiones más antiguas de A fueron cerradas con 1008; las 5 más recientes siguen abiertas
      expect(userASockets[0].closed).toBe(true)
      expect(userASockets[0].closeCode).toBe(1008)
      expect(userASockets[1].closed).toBe(true)
      expect(userASockets[1].closeCode).toBe(1008)

      for (let i = 2; i < userASockets.length; i += 1) {
        expect(userASockets[i].closed).toBe(false)
      }

      expect(fakeState.state.getWebSockets(userA)).toHaveLength(MAX_WEBSOCKETS_PER_USER)
      expect(wsB.closed).toBe(false)
      // B solo recibió partner_online una vez (en la primera conexión de A)
      expect(wsB.sent).toHaveLength(1)
    })

    it('CoupleDurableObject también aplica el tope por usuario en la sala de espera (roomScope=user)', async () => {
      const fakeState = createFakeHibernationState()
      const { runtime, createdServers } = createSteppingRuntime()
      const waitingRoom = new CoupleDurableObject(fakeState.state, {}, runtime)

      const userId = '44444444-4444-4444-8444-444444444444'
      const connectWaiting = () =>
        new Request('https://couple-room/connect', {
          method: 'GET',
          headers: {
            Upgrade: 'websocket',
            [INTERNAL_USER_ID_HEADER]: userId,
            [INTERNAL_ROOM_SCOPE_HEADER]: 'user',
          },
        })

      for (let i = 0; i < MAX_WEBSOCKETS_PER_USER + 1; i += 1) {
        await waitingRoom.fetch(connectWaiting())
      }

      expect(createdServers[0].closed).toBe(true)
      expect(createdServers[0].closeCode).toBe(1008)
      expect(fakeState.state.getWebSockets(userId)).toHaveLength(MAX_WEBSOCKETS_PER_USER)
    })
  })

  describe('B6: Validación CSRF defense-in-depth (validateCsrfHeaders)', () => {
    it('permite métodos seguros independientemente de Origin o Sec-Fetch-Site', () => {
      const headers = new Headers({
        Origin: 'https://evil.example',
        'Sec-Fetch-Site': 'cross-site',
      })
      expect(validateCsrfHeaders('GET', headers, prodEnv).allowed).toBe(true)
      expect(validateCsrfHeaders('HEAD', headers, prodEnv).allowed).toBe(true)
      expect(validateCsrfHeaders('OPTIONS', headers, prodEnv).allowed).toBe(true)
    })

    it('rechaza peticiones mutantes con Sec-Fetch-Site: cross-site o Origin no permitido', () => {
      expect(
        validateCsrfHeaders(
          'POST',
          new Headers({ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' }),
          prodEnv
        ).allowed
      ).toBe(false)

      expect(
        validateCsrfHeaders(
          'PATCH',
          new Headers({ 'Sec-Fetch-Site': 'same-site', Origin: 'https://sub.lazus.app' }),
          prodEnv
        ).allowed
      ).toBe(false)

      expect(
        validateCsrfHeaders('DELETE', new Headers({ Origin: 'null' }), prodEnv).allowed
      ).toBe(false)

      expect(
        validateCsrfHeaders('POST', new Headers({ Origin: 'https://evil.example' }), devEnv).allowed
      ).toBe(false)

      expect(
        validateCsrfHeaders('PUT', new Headers({ Referer: 'https://evil.example/attack' }), prodEnv)
          .allowed
      ).toBe(false)
    })

    it('en producción exige Origin o Sec-Fetch-Site cuando viaja la cookie de sesión', () => {
      expect(
        validateCsrfHeaders(
          'POST',
          new Headers({ Cookie: 'lazus_session=abc123' }),
          prodEnv
        ).allowed
      ).toBe(false)

      expect(
        validateCsrfHeaders(
          'POST',
          new Headers({
            Cookie: 'lazus_session=abc123',
            Origin: 'https://lazus.app',
            'Sec-Fetch-Site': 'same-origin',
          }),
          prodEnv
        ).allowed
      ).toBe(true)

      // En development/test sin Origin ni Sec-Fetch-Site se permite para compatibilidad de pruebas
      expect(
        validateCsrfHeaders(
          'POST',
          new Headers({ Cookie: 'lazus_session=abc123' }),
          devEnv
        ).allowed
      ).toBe(true)
    })
  })
})
