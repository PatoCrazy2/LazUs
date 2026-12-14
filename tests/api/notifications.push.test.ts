import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { app, scheduledHandler } from '../../server'
import { getDb } from '../../server/db'
import { affectionEvents, couples, dailyActivities, submissions } from '../../server/db/schema'
import { seedActivityPrompts } from '../../server/db/seeds/prompts'
import {
  createNotificationsService,
  getLocalHourAndLogicalDate,
} from '../../server/features/notifications/notifications.service'
import {
  encodeBase64Url,
  generateVapidKeyPair,
} from '../../server/features/notifications/webpush.crypto'
import { eq } from 'drizzle-orm'
import { PUSH_TEST_RATE_LIMIT_MAX_ATTEMPTS } from '../../server/features/notifications/notifications.routes'
import { getTestEnv, truncateAuthTables } from '../helpers/db'

const baseEnv = getTestEnv()
const encoder = new TextEncoder()
const decoder = new TextDecoder()

interface MockDevice {
  endpoint: string
  p256dh: string
  auth: string
  uaKeyPair: CryptoKeyPair
  authSecret: Uint8Array
}

async function createMockDevice(endpoint: string): Promise<MockDevice> {
  const uaKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  )
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', uaKeyPair.publicKey))
  const authSecret = crypto.getRandomValues(new Uint8Array(16))

  return {
    endpoint,
    p256dh: encodeBase64Url(rawPub),
    auth: encodeBase64Url(authSecret),
    uaKeyPair,
    authSecret,
  }
}

async function decryptPushBody(body: Uint8Array, device: MockDevice): Promise<Record<string, unknown>> {
  const salt = body.subarray(0, 16)
  const idlen = body[20]
  const asPublicBytes = body.subarray(21, 21 + idlen)
  const ciphertext = body.subarray(21 + idlen)

  const asPublicKey = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(asPublicBytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: asPublicKey }, device.uaKeyPair.privateKey, 256)
  )
  const uaPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', device.uaKeyPair.publicKey))

  const ecdhKey = await crypto.subtle.importKey('raw', ecdhSecret, 'HKDF', false, ['deriveBits'])
  const prefix = encoder.encode('WebPush: info\0')
  const keyInfo = new Uint8Array(prefix.length + uaPublicBytes.length + asPublicBytes.length)
  keyInfo.set(prefix, 0)
  keyInfo.set(uaPublicBytes, prefix.length)
  keyInfo.set(asPublicBytes, prefix.length + uaPublicBytes.length)

  const ikm = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(device.authSecret), info: keyInfo },
      ecdhKey,
      256
    )
  )

  const ikmKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const [cek, nonce] = await Promise.all([
    crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(salt), info: encoder.encode('Content-Encoding: aes128gcm\0') },
      ikmKey,
      128
    ),
    crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(salt), info: encoder.encode('Content-Encoding: nonce\0') },
      ikmKey,
      96
    ),
  ])

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const padded = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(nonce), tagLength: 128 },
      aesKey,
      new Uint8Array(ciphertext)
    )
  )

  let end = padded.length - 1
  while (end >= 0 && padded[end] === 0x00) end--
  expect(padded[end]).toBe(0x02)

  return JSON.parse(decoder.decode(padded.subarray(0, end))) as Record<string, unknown>
}

async function registerUser(email: string, displayName: string, env: Record<string, unknown>) {
  const res = await app.request(
    '/api/auth/register',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'Password123!',
        displayName,
      }),
    },
    env
  )
  const setCookie = res.headers.get('set-cookie') || ''
  const cookie = setCookie.split(';')[0]
  const data = (await res.json()) as { user: { id: string } }
  return { cookie, userId: data.user.id }
}

async function createPairedCouple(env: Record<string, unknown>) {
  const userA = await registerUser('ana-push@example.com', 'Ana García', env)
  const userB = await registerUser('emilio-push@example.com', 'Emilio López', env)

  const inviteRes = await app.request(
    '/api/couple/invite-code',
    {
      method: 'POST',
      headers: { Cookie: userA.cookie },
    },
    env
  )
  const inviteData = (await inviteRes.json()) as { invitation_code: string }

  await app.request(
    '/api/couple/pair',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: userB.cookie,
      },
      body: JSON.stringify({
        identifier: inviteData.invitation_code,
        client_mutation_id: crypto.randomUUID(),
      }),
    },
    env
  )

  return { userA, userB }
}

describe('Feature Notifications - Hito 7 (Web Push API, 410 Cleanup & Zero-Leak Triggers)', () => {
  let vapidEnv: Record<string, unknown>

  beforeAll(async () => {
    const db = getDb(baseEnv.DATABASE_URL)
    await seedActivityPrompts(db)
    const keys = await generateVapidKeyPair()
    vapidEnv = {
      ...baseEnv,
      VAPID_PUBLIC_KEY: keys.publicKey,
      VAPID_PRIVATE_KEY: keys.privateKey,
      VAPID_SUBJECT: 'mailto:hola@lazus.app',
    }
  })

  beforeEach(async () => {
    await truncateAuthTables()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('1. Requiere autenticación y expone estado VAPID correctamente', async () => {
    const unauthRes = await app.request('/api/notifications/vapid-public-key', {}, vapidEnv)
    expect(unauthRes.status).toBe(401)

    const user = await registerUser('vapid-check@example.com', 'Ana', baseEnv)

    // Sin variables VAPID -> degradación limpia enabled: false
    const disabledRes = await app.request(
      '/api/notifications/vapid-public-key',
      { headers: { Cookie: user.cookie } },
      baseEnv
    )
    expect(disabledRes.status).toBe(200)
    expect(await disabledRes.json()).toEqual({ enabled: false, public_key: null })

    // Con variables VAPID -> enabled: true + public_key
    const enabledRes = await app.request(
      '/api/notifications/vapid-public-key',
      { headers: { Cookie: user.cookie } },
      vapidEnv
    )
    expect(enabledRes.status).toBe(200)
    expect(await enabledRes.json()).toEqual({
      enabled: true,
      public_key: vapidEnv.VAPID_PUBLIC_KEY,
    })
  })

  it('2. Gestiona suscripciones multi-dispositivo, reasignación por cambio de cuenta y baja limpia', async () => {
    const userA = await registerUser('sub-a@example.com', 'Ana', vapidEnv)
    const userB = await registerUser('sub-b@example.com', 'Emilio', vapidEnv)

    const device1 = await createMockDevice('https://web.push.apple.com/device-1')
    const device2 = await createMockDevice('https://fcm.googleapis.com/fcm/send/device-2')

    // Suscribir dispositivo 1 y 2 para Ana
    const sub1 = await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          endpoint: device1.endpoint,
          keys: { p256dh: device1.p256dh, auth: device1.auth },
          user_agent: 'iOS Safari Standalone',
        }),
      },
      vapidEnv
    )
    expect(sub1.status).toBe(200)
    expect(await sub1.json()).toEqual({
      status: 'success',
      subscribed: true,
      subscriptions_count: 1,
    })

    const sub2 = await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          endpoint: device2.endpoint,
          keys: { p256dh: device2.p256dh, auth: device2.auth },
        }),
      },
      vapidEnv
    )
    expect(sub2.status).toBe(200)
    expect(await sub2.json()).toEqual({
      status: 'success',
      subscribed: true,
      subscriptions_count: 2,
    })

    // Estado consultado con endpoint registrado vs desconocido
    const statusMatch = await app.request(
      `/api/notifications/status?endpoint=${encodeURIComponent(device1.endpoint)}`,
      { headers: { Cookie: userA.cookie } },
      vapidEnv
    )
    expect(await statusMatch.json()).toEqual({
      enabled: true,
      subscribed: true,
      subscriptions_count: 2,
      current_device_subscribed: true,
    })

    const statusOther = await app.request(
      `/api/notifications/status?endpoint=${encodeURIComponent('https://fcm.googleapis.com/fcm/send/unknown')}`,
      { headers: { Cookie: userA.cookie } },
      vapidEnv
    )
    expect(await statusOther.json()).toEqual({
      enabled: true,
      subscribed: true,
      subscriptions_count: 2,
      current_device_subscribed: false,
    })

    // Cambio de sesión en mismo navegador: Emilio suscribe device1 -> se reasigna a Emilio
    await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          endpoint: device1.endpoint,
          keys: { p256dh: device1.p256dh, auth: device1.auth },
        }),
      },
      vapidEnv
    )

    const statusAAfterReassign = await app.request(
      `/api/notifications/status?endpoint=${encodeURIComponent(device1.endpoint)}`,
      { headers: { Cookie: userA.cookie } },
      vapidEnv
    )
    expect(await statusAAfterReassign.json()).toEqual({
      enabled: true,
      subscribed: true,
      subscriptions_count: 1,
      current_device_subscribed: false,
    })

    // Baja de device2 de Ana
    const unsub = await app.request(
      '/api/notifications/subscribe',
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ endpoint: device2.endpoint }),
      },
      vapidEnv
    )
    expect(unsub.status).toBe(200)
    expect(await unsub.json()).toEqual({
      status: 'success',
      subscribed: false,
      subscriptions_count: 0,
    })
  })

  it('3. POST /api/notifications/test solo envía al dispositivo propio del usuario y cifra correctamente', async () => {
    const userA = await registerUser('test-push-a@example.com', 'Ana', vapidEnv)
    const userB = await registerUser('test-push-b@example.com', 'Emilio', vapidEnv)
    const deviceA = await createMockDevice('https://web.push.apple.com/test-device-a')

    await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          endpoint: deviceA.endpoint,
          keys: { p256dh: deviceA.p256dh, auth: deviceA.auth },
        }),
      },
      vapidEnv
    )

    const captured: Array<{ url: string; body: Uint8Array; headers: Headers }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      captured.push({
        url: String(input),
        body: init?.body as Uint8Array,
        headers: new Headers(init?.headers),
      })
      return new Response(null, { status: 201 })
    })

    // Usuario B NO puede disparar /test al endpoint de Ana -> 404
    const forbiddenTest = await app.request(
      '/api/notifications/test',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({ endpoint: deviceA.endpoint, delay_seconds: 0 }),
      },
      vapidEnv
    )
    expect(forbiddenTest.status).toBe(404)
    expect(captured).toHaveLength(0)

    // Ana sí puede probar su propio dispositivo
    const okTest = await app.request(
      '/api/notifications/test',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ endpoint: deviceA.endpoint, delay_seconds: 0 }),
      },
      vapidEnv
    )
    expect(okTest.status).toBe(200)
    expect(await okTest.json()).toEqual({ status: 'sent', delay_seconds: 0 })
    expect(captured).toHaveLength(1)
    expect(captured[0].url).toBe(deviceA.endpoint)
    expect(captured[0].headers.get('Content-Encoding')).toBe('aes128gcm')

    const payload = await decryptPushBody(captured[0].body, deviceA)
    expect(payload).toEqual({
      title: 'LazUs',
      body: '🔔 ¡Avisos activos en este dispositivo! Todo listo en LazUs.',
      tag: 'lazus-test',
      renotify: true,
      url: '/us?open=notifications',
    })
  })

  it('4. Toque de afecto dispara Push seguro, purga automáticamente 410 Gone y respeta idempotencia', async () => {
    const { userA, userB } = await createPairedCouple(vapidEnv)
    const activeDeviceB = await createMockDevice('https://fcm.googleapis.com/fcm/send/emilio-active')
    const staleDeviceB = await createMockDevice('https://fcm.googleapis.com/fcm/send/emilio-stale-410')

    for (const dev of [activeDeviceB, staleDeviceB]) {
      await app.request(
        '/api/notifications/subscribe',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
          body: JSON.stringify({
            endpoint: dev.endpoint,
            keys: { p256dh: dev.p256dh, auth: dev.auth },
          }),
        },
        vapidEnv
      )
    }

    const calls: Array<{ url: string; body: Uint8Array }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      calls.push({ url, body: init?.body as Uint8Array })
      if (url === staleDeviceB.endpoint) {
        return new Response('Gone', { status: 410 })
      }
      return new Response(null, { status: 201 })
    })

    const mutationId = crypto.randomUUID()
    const res = await app.request(
      '/api/affection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: mutationId,
          event_type: 'heart_tap',
        }),
      },
      vapidEnv
    )
    expect(res.status).toBe(200)
    expect(calls).toHaveLength(2)

    const deliveredCall = calls.find((c) => c.url === activeDeviceB.endpoint)!
    const decrypted = await decryptPushBody(deliveredCall.body, activeDeviceB)
    expect(decrypted).toEqual({
      title: 'LazUs',
      body: '❤️ Ana te envió un toque',
      tag: 'lazus-affection',
      renotify: true,
      url: '/?from=affection',
    })

    // Verificar que el endpoint 410 Gone fue purgado automáticamente de PostgreSQL
    const statusB = await app.request(
      `/api/notifications/status?endpoint=${encodeURIComponent(staleDeviceB.endpoint)}`,
      { headers: { Cookie: userB.cookie } },
      vapidEnv
    )
    expect(await statusB.json()).toEqual({
      enabled: true,
      subscribed: true,
      subscriptions_count: 1,
      current_device_subscribed: false,
    })

    // Replay idempotente con el mismo client_mutation_id -> CERO envíos adicionales
    const replayRes = await app.request(
      '/api/affection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: mutationId,
          event_type: 'heart_tap',
        }),
      },
      vapidEnv
    )
    expect(replayRes.status).toBe(200)
    expect(calls).toHaveLength(2)
  })

  it('5. Actividad diaria dispara Push Zero-Leak al responder primero y al revelar sin filtrar contenido', async () => {
    const { userA, userB } = await createPairedCouple(vapidEnv)
    const deviceA = await createMockDevice('https://web.push.apple.com/ana-iphone')
    const deviceB = await createMockDevice('https://web.push.apple.com/emilio-iphone')

    await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          endpoint: deviceA.endpoint,
          keys: { p256dh: deviceA.p256dh, auth: deviceA.auth },
        }),
      },
      vapidEnv
    )
    await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          endpoint: deviceB.endpoint,
          keys: { p256dh: deviceB.p256dh, auth: deviceB.auth },
        }),
      },
      vapidEnv
    )

    // Obtener actividad de hoy y asegurar formato text_only para prueba determinista
    const todayRes = await app.request(
      '/api/activities/today',
      { headers: { Cookie: userA.cookie } },
      vapidEnv
    )
    const today = (await todayRes.json()) as { id: string }

    const db = getDb(baseEnv.DATABASE_URL)
    await db
      .update(dailyActivities)
      .set({ responseType: 'text_only' })
      .where(eq(dailyActivities.id, today.id))

    const pushCalls: Array<{ url: string; body: Uint8Array }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      pushCalls.push({ url: String(input), body: init?.body as Uint8Array })
      return new Response(null, { status: 201 })
    })

    const secretAnswerA = 'SECRETO_CONFIDENCIAL_DE_ANA_999'
    const mutationA = crypto.randomUUID()

    // 1) Ana responde primero -> Emilio recibe aviso sin ninguna fuga del texto secreto
    const submitA = await app.request(
      `/api/activities/${today.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          activity_id: today.id,
          client_mutation_id: mutationA,
          content: secretAnswerA,
        }),
      },
      vapidEnv
    )
    expect(submitA.status).toBe(200)
    expect(pushCalls).toHaveLength(1)
    expect(pushCalls[0].url).toBe(deviceB.endpoint)

    const payloadToB = await decryptPushBody(pushCalls[0].body, deviceB)
    expect(payloadToB).toEqual({
      title: 'LazUs',
      body: '✨ Ana ya respondió al reto de hoy. ¡Descubre qué dijo!',
      tag: 'lazus-daily-activity',
      renotify: true,
      url: '/?focus=activity',
    })
    expect(JSON.stringify(payloadToB)).not.toContain(secretAnswerA)

    // Replay idempotente de Ana -> CERO notificaciones duplicadas
    const replayA = await app.request(
      `/api/activities/${today.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          activity_id: today.id,
          client_mutation_id: mutationA,
          content: secretAnswerA,
        }),
      },
      vapidEnv
    )
    expect(replayA.status).toBe(200)
    expect(pushCalls).toHaveLength(1)

    // 2) Emilio responde segundo (pasa a revealed) -> Ana recibe aviso de revelación sin texto secreto
    const secretAnswerB = 'SECRETO_CONFIDENCIAL_DE_EMILIO_777'
    const submitB = await app.request(
      `/api/activities/${today.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          activity_id: today.id,
          client_mutation_id: crypto.randomUUID(),
          content: secretAnswerB,
        }),
      },
      vapidEnv
    )
    expect(submitB.status).toBe(200)
    expect(pushCalls).toHaveLength(2)
    expect(pushCalls[1].url).toBe(deviceA.endpoint)

    const payloadToA = await decryptPushBody(pushCalls[1].body, deviceA)
    expect(payloadToA).toEqual({
      title: 'LazUs',
      body: '🎉 ¡Ambos respondieron hoy! Toca para revelar',
      tag: 'lazus-daily-activity',
      renotify: true,
      url: '/?focus=reveal',
    })
    expect(JSON.stringify(payloadToA)).not.toContain(secretAnswerB)
  })

  it('6. Regresión Cloudflare Workers: requestPool espera a que terminen las tareas executionCtx.waitUntil antes de cerrarse', async () => {
    const { userA, userB } = await createPairedCouple(vapidEnv)
    const deviceB = await createMockDevice('https://web.push.apple.com/waituntil-emilio')

    await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          endpoint: deviceB.endpoint,
          keys: { p256dh: deviceB.p256dh, auth: deviceB.auth },
        }),
      },
      vapidEnv
    )

    const pushCalls: Array<{ url: string; body: Uint8Array }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      pushCalls.push({ url: String(input), body: init?.body as Uint8Array })
      return new Response(null, { status: 201 })
    })

    const waitUntilPromises: Promise<unknown>[] = []
    const fakeExecutionCtx = {
      waitUntil: (promise: Promise<unknown>) => {
        waitUntilPromises.push(promise)
      },
      passThroughOnException: () => {},
    } as unknown as ExecutionContext

    const res = await app.request(
      '/api/affection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          event_type: 'heart_tap',
        }),
      },
      vapidEnv,
      fakeExecutionCtx
    )

    expect(res.status).toBe(200)
    expect(waitUntilPromises.length).toBeGreaterThanOrEqual(2)

    // Esperar a que todas las tareas en waitUntil (Push + cierre diferido del pool) concluyan sin error
    await Promise.all(waitUntilPromises)

    expect(pushCalls).toHaveLength(1)
    expect(pushCalls[0].url).toBe(deviceB.endpoint)
    const payload = await decryptPushBody(pushCalls[0].body, deviceB)
    expect(payload).toEqual({
      title: 'LazUs',
      body: '❤️ Ana te envió un toque',
      tag: 'lazus-affection',
      renotify: true,
      url: '/?from=affection',
    })
  })

  it('7. PATCH /api/couple/anniversary dispara Push lazus-anniversary hacia /us al definir fecha y omite al limpiarla', async () => {
    const { userA, userB } = await createPairedCouple(vapidEnv)
    const deviceB = await createMockDevice('https://web.push.apple.com/anniversary-emilio')

    await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          endpoint: deviceB.endpoint,
          keys: { p256dh: deviceB.p256dh, auth: deviceB.auth },
        }),
      },
      vapidEnv
    )

    const pushCalls: Array<{ url: string; body: Uint8Array }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      pushCalls.push({ url: String(input), body: init?.body as Uint8Array })
      return new Response(null, { status: 201 })
    })

    // Ana define la fecha de aniversario -> Emilio recibe Push hacia /us
    const setRes = await app.request(
      '/api/couple/anniversary',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ anniversary_date: '2024-02-14' }),
      },
      vapidEnv
    )
    expect(setRes.status).toBe(200)
    expect(pushCalls).toHaveLength(1)
    expect(pushCalls[0].url).toBe(deviceB.endpoint)

    const payload = await decryptPushBody(pushCalls[0].body, deviceB)
    expect(payload).toEqual({
      title: 'LazUs',
      body: '💕 Ana actualizó su fecha de aniversario',
      tag: 'lazus-anniversary',
      renotify: true,
      url: '/us?focus=anniversary',
    })

    // Limpiar la fecha (null) -> no envía notificación innecesaria
    const clearRes = await app.request(
      '/api/couple/anniversary',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ anniversary_date: null }),
      },
      vapidEnv
    )
    expect(clearRes.status).toBe(200)
    expect(pushCalls).toHaveLength(1)
  })

  it('8. POST /api/affection aplica cooldown de 10s (429) y throttle de Push de 60s manteniendo el registro y WebSocket', async () => {
    const { userA, userB } = await createPairedCouple(vapidEnv)
    const deviceB = await createMockDevice('https://web.push.apple.com/throttle-emilio')

    await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          endpoint: deviceB.endpoint,
          keys: { p256dh: deviceB.p256dh, auth: deviceB.auth },
        }),
      },
      vapidEnv
    )

    const pushCalls: Array<{ url: string; body: Uint8Array }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      pushCalls.push({ url: String(input), body: init?.body as Uint8Array })
      return new Response(null, { status: 201 })
    })

    // 1) Primer latido -> 200 OK y dispara Push
    const first = await app.request(
      '/api/affection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          event_type: 'heart_tap',
        }),
      },
      vapidEnv
    )
    expect(first.status).toBe(200)
    expect(pushCalls).toHaveLength(1)

    // 2) Segundo latido inmediato (<10s) -> 429 con Retry-After, sin Push
    const burst = await app.request(
      '/api/affection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          event_type: 'heart_tap',
        }),
      },
      vapidEnv
    )
    expect(burst.status).toBe(429)
    expect(Number(burst.headers.get('retry-after'))).toBeGreaterThanOrEqual(1)
    expect(pushCalls).toHaveLength(1)

    // 3) Simular que el primer latido fue hace 20s (>10s cooldown, <60s push throttle) -> 200 OK sin Push extra
    const db = getDb(vapidEnv.DATABASE_URL as string)
    await db
      .update(affectionEvents)
      .set({ createdAt: new Date(Date.now() - 20_000) })
      .where(eq(affectionEvents.senderUserId, userA.userId))

    const second = await app.request(
      '/api/affection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          event_type: 'heart_tap',
        }),
      },
      vapidEnv
    )
    expect(second.status).toBe(200)
    expect(pushCalls).toHaveLength(1)

    // 4) Simular que los latidos previos fueron hace >65s -> 200 OK y vuelve a disparar Push
    await db
      .update(affectionEvents)
      .set({ createdAt: new Date(Date.now() - 65_000) })
      .where(eq(affectionEvents.senderUserId, userA.userId))

    const third = await app.request(
      '/api/affection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          event_type: 'heart_tap',
        }),
      },
      vapidEnv
    )
    expect(third.status).toBe(200)
    expect(pushCalls).toHaveLength(2)
  })

  it('9. Anti-SSRF en Web Push: rechaza con 400 endpoints arbitrarios, IPs, localhost, puertos o credenciales y permite proveedores oficiales', async () => {
    const user = await registerUser('ssrf-check@example.com', 'Ana', vapidEnv)
    const sampleKeys = await createMockDevice('https://web.push.apple.com/sample')

    const forbiddenEndpoints = [
      'https://evil.example/hook',
      'https://127.0.0.1/push',
      'https://[::1]/push',
      'https://localhost/push',
      'https://fcm.googleapis.com:8443/fcm/send/abc',
      'https://user:pass@fcm.googleapis.com/fcm/send/abc',
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://evil-fcm.googleapis.com/fcm/send/abc',
      'https://push.apple.com.evil.example/token',
    ]

    for (const endpoint of forbiddenEndpoints) {
      const res = await app.request(
        '/api/notifications/subscribe',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: user.cookie },
          body: JSON.stringify({
            endpoint,
            keys: { p256dh: sampleKeys.p256dh, auth: sampleKeys.auth },
          }),
        },
        vapidEnv
      )
      expect(res.status, `Debería rechazar ${endpoint}`).toBe(400)
    }

    const allowedEndpoints = [
      'https://push.apple.com/token-1',
      'https://web.push.apple.com/token-2',
      'https://fcm.googleapis.com/fcm/send/token-3',
      'https://android.googleapis.com/gcm/send/token-4',
      'https://updates.push.services.mozilla.com/wpush/v2/token-5',
      'https://wns2-bl2p.notify.windows.com/w/?token=6',
      'https://useast.push.samsungosp.com/token-7',
    ]

    for (const endpoint of allowedEndpoints) {
      const res = await app.request(
        '/api/notifications/subscribe',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: user.cookie },
          body: JSON.stringify({
            endpoint,
            keys: { p256dh: sampleKeys.p256dh, auth: sampleKeys.auth },
          }),
        },
        vapidEnv
      )
      expect(res.status, `Debería aceptar ${endpoint}`).toBe(200)
    }
  })

  it('10. Rate limit en POST /api/notifications/test (5 cada 5 min por usuario): devuelve 429 + Retry-After', async () => {
    const userA = await registerUser('push-rl-a@example.com', 'Ana', vapidEnv)
    const userB = await registerUser('push-rl-b@example.com', 'Emilio', vapidEnv)
    const deviceA = await createMockDevice('https://web.push.apple.com/rl-device-a')
    const deviceB = await createMockDevice('https://web.push.apple.com/rl-device-b')

    for (const [u, dev] of [
      [userA, deviceA],
      [userB, deviceB],
    ] as const) {
      await app.request(
        '/api/notifications/subscribe',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({
            endpoint: dev.endpoint,
            keys: { p256dh: dev.p256dh, auth: dev.auth },
          }),
        },
        vapidEnv
      )
    }

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 201 }))

    for (let i = 0; i < PUSH_TEST_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      const res = await app.request(
        '/api/notifications/test',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
          body: JSON.stringify({ endpoint: deviceA.endpoint, delay_seconds: 0 }),
        },
        vapidEnv
      )
      expect(res.status).toBe(200)
    }
    expect(fetchSpy).toHaveBeenCalledTimes(PUSH_TEST_RATE_LIMIT_MAX_ATTEMPTS)

    // 6.º envío de userA -> 429 con Retry-After y sin disparar fetch
    const blocked = await app.request(
      '/api/notifications/test',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ endpoint: deviceA.endpoint, delay_seconds: 0 }),
      },
      vapidEnv
    )
    expect(blocked.status).toBe(429)
    const retryAfter = Number(blocked.headers.get('retry-after'))
    expect(Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 300).toBe(true)
    expect(fetchSpy).toHaveBeenCalledTimes(PUSH_TEST_RATE_LIMIT_MAX_ATTEMPTS)

    // userB no resulta afectado -> 200
    const otherUserRes = await app.request(
      '/api/notifications/test',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({ endpoint: deviceB.endpoint, delay_seconds: 0 }),
      },
      vapidEnv
    )
    expect(otherUserRes.status).toBe(200)
  })

  it('11. Aviso diario de nueva actividad (09:00 local): respeta zona horaria, excluye a quien ya respondió y es idempotente', async () => {
    const { userA, userB } = await createPairedCouple(vapidEnv)
    const deviceA = await createMockDevice('https://web.push.apple.com/daily-ready-a')
    const deviceB = await createMockDevice('https://fcm.googleapis.com/fcm/send/daily-ready-b')

    for (const [u, dev] of [
      [userA, deviceA],
      [userB, deviceB],
    ] as const) {
      const subRes = await app.request(
        '/api/notifications/subscribe',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({
            endpoint: dev.endpoint,
            keys: { p256dh: dev.p256dh, auth: dev.auth },
          }),
        },
        vapidEnv
      )
      expect(subRes.status).toBe(200)
    }

    const db = getDb(baseEnv.DATABASE_URL)
    const [couple] = await db.select().from(couples).limit(1)
    expect(couple).toBeDefined()
    expect(couple.timezone).toBe('America/Mexico_City')

    // 2026-12-14T14:00:00Z = 08:00 en America/Mexico_City (UTC-6) -> NO debe enviar
    const eightAmCdmx = new Date('2026-12-14T14:00:00.000Z')
    expect(getLocalHourAndLogicalDate('America/Mexico_City', eightAmCdmx)).toEqual({
      logicalDate: '2026-12-14',
      localHour: 8,
    })

    const sentPayloads: Array<{ url: string; body: Uint8Array }> = []
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      sentPayloads.push({
        url: String(input),
        body: new Uint8Array(init?.body as ArrayBufferView['buffer'] | Uint8Array),
      })
      return new Response(null, { status: 201 })
    })

    const service = createNotificationsService(db, vapidEnv as any, mockFetch as unknown as typeof fetch)

    const offHourSummary = await service.notifyDailyActivityAvailable(eightAmCdmx)
    expect(offHourSummary.couplesEvaluated).toBe(1)
    expect(offHourSummary.couplesMatched).toBe(0)
    expect(offHourSummary.sent).toBe(0)
    expect(mockFetch).not.toHaveBeenCalled()

    // Simular que Ana (userA) ya respondió el reto del 2026-12-14 antes de las 09:00 AM
    const [dailyActivity] = await db
      .insert(dailyActivities)
      .values({
        coupleId: couple.id,
        logicalDate: '2026-12-14',
        prompt: 'Pregunta secreta del día',
        status: 'pending',
      })
      .returning()

    await db.insert(submissions).values({
      activityId: dailyActivity.id,
      userId: userA.userId,
      content: 'Mi respuesta madrugadora',
    })

    // 2026-12-14T15:00:00Z = 09:00 en America/Mexico_City -> solo debe notificar a Emilio (userB)
    const nineAmCdmx = new Date('2026-12-14T15:00:00.000Z')
    const firstSummary = await service.notifyDailyActivityAvailable(nineAmCdmx)

    expect(firstSummary).toEqual({
      couplesEvaluated: 1,
      couplesMatched: 1,
      couplesNotified: 1,
      couplesSkippedDuplicate: 0,
      sent: 1,
      pruned: 0,
      failed: 0,
      skipped: false,
    })
    expect(sentPayloads).toHaveLength(1)
    expect(sentPayloads[0].url).toBe(deviceB.endpoint)

    const decrypted = await decryptPushBody(sentPayloads[0].body, deviceB)
    expect(decrypted).toEqual({
      title: 'LazUs',
      body: '☀️ ¡Ya está listo el reto de hoy! Toca para verlo',
      tag: 'lazus-daily-activity',
      renotify: true,
      url: '/?focus=activity',
    })
    expect(JSON.stringify(decrypted)).not.toContain('Pregunta secreta')

    // Re-ejecución en la misma hora/día -> idempotente (0 envíos duplicados)
    const duplicateSummary = await service.notifyDailyActivityAvailable(
      new Date('2026-12-14T15:05:00.000Z')
    )
    expect(duplicateSummary.couplesMatched).toBe(1)
    expect(duplicateSummary.couplesSkippedDuplicate).toBe(1)
    expect(duplicateSummary.sent).toBe(0)
    expect(mockFetch).toHaveBeenCalledTimes(1)

    // Día siguiente a las 09:00 local (sin submissions) -> notifica a ambos miembros
    const nextDayNineAm = new Date('2026-12-15T15:00:00.000Z')
    const nextDaySummary = await service.notifyDailyActivityAvailable(nextDayNineAm)
    expect(nextDaySummary.couplesNotified).toBe(1)
    expect(nextDaySummary.sent).toBe(2)
    expect(mockFetch).toHaveBeenCalledTimes(3)
  })

  it('12. scheduledHandler enruta el cron horario "0 * * * *" hacia notifyDailyActivityAvailable', async () => {
    const { userA, userB } = await createPairedCouple(vapidEnv)
    const deviceA = await createMockDevice('https://web.push.apple.com/cron-ready-a')
    const deviceB = await createMockDevice('https://fcm.googleapis.com/fcm/send/cron-ready-b')

    for (const [u, dev] of [
      [userA, deviceA],
      [userB, deviceB],
    ] as const) {
      await app.request(
        '/api/notifications/subscribe',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: u.cookie },
          body: JSON.stringify({
            endpoint: dev.endpoint,
            keys: { p256dh: dev.p256dh, auth: dev.auth },
          }),
        },
        vapidEnv
      )
    }

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 201 }))

    // 2026-12-14T15:00:00.000Z = 09:00 AM America/Mexico_City
    const scheduledTime = new Date('2026-12-14T15:00:00.000Z').getTime()
    const summary = await scheduledHandler(
      { cron: '0 * * * *', scheduledTime },
      vapidEnv as any
    )

    expect(summary).toEqual({
      couplesEvaluated: 1,
      couplesMatched: 1,
      couplesNotified: 1,
      couplesSkippedDuplicate: 0,
      sent: 2,
      pruned: 0,
      failed: 0,
      skipped: false,
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })
})
