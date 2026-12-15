import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { app } from '../../server'
import { getDb } from '../../server/db'
import { coupleInvitations, dailyActivities, pushSubscriptions, submissions } from '../../server/db/schema'
import { COUPLE_PAIR_USER_RATE_LIMIT_MAX_ATTEMPTS } from '../../server/features/couple/couple.routes'
import { MAX_PUSH_SUBSCRIPTIONS_PER_USER } from '../../server/features/notifications/notifications.repository'
import { NotificationsService } from '../../server/features/notifications/notifications.service'
import { getTestEnv, truncateAuthTables } from '../helpers/db'

const env = getTestEnv()

async function registerUser(email: string, displayName: string) {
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
  const data = (await res.json()) as { user: { id: string } }
  return { cookie: setCookie.split(';')[0], userId: data.user.id }
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function generateValidPushKeys() {
  const keyPair = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  )) as CryptoKeyPair
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey))
  const auth = new Uint8Array(16)
  crypto.getRandomValues(auth)
  return {
    p256dh: encodeBase64Url(rawPub),
    auth: encodeBase64Url(auth),
  }
}

describe('Bloque 1 — Regresión de seguridad en API (A2, A3, A5, B2, B3)', () => {
  beforeEach(async () => {
    await truncateAuthTables()
  })

  it('A2: generateInviteCode genera código de 40 bits (8 chars Base32), revoca códigos previos y /pair aplica rate limit', async () => {
    const userA = await registerUser('a2-a@lazus.test', 'Ana')
    const userB = await registerUser('a2-b@lazus.test', 'Beto')

    const gen1 = await app.request(
      '/api/couple/invite-code',
      { method: 'POST', headers: { Cookie: userA.cookie } },
      env
    )
    expect(gen1.status).toBe(200)
    const code1 = ((await gen1.json()) as { invitation_code: string }).invitation_code
    expect(code1).toMatch(/^LZ-[0-9A-HJKMNP-TV-Z]{8}$/)

    const gen2 = await app.request(
      '/api/couple/invite-code',
      { method: 'POST', headers: { Cookie: userA.cookie } },
      env
    )
    expect(gen2.status).toBe(200)
    const code2 = ((await gen2.json()) as { invitation_code: string }).invitation_code
    expect(code2).not.toBe(code1)

    // El primer código quedó revocado en BD
    const db = getDb(env.DATABASE_URL)
    const [inv1] = await db
      .select({ status: coupleInvitations.status })
      .from(coupleInvitations)
      .where(eq(coupleInvitations.invitationCode, code1))
    expect(inv1?.status).toBe('revoked')

    // Fuerza bruta en POST /api/couple/pair bloqueada con 429 tras agotar el cupo por usuario
    for (let i = 0; i < COUPLE_PAIR_USER_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      const attempt = await app.request(
        '/api/couple/pair',
        {
          method: 'POST',
          headers: {
            Cookie: userB.cookie,
            'Content-Type': 'application/json',
            'cf-connecting-ip': `198.51.100.${i + 1}`,
          },
          body: JSON.stringify({
            client_mutation_id: crypto.randomUUID(),
            identifier: `LZ-FAKE000${i}`,
          }),
        },
        env
      )
      expect(attempt.status).toBe(400)
    }

    const blocked = await app.request(
      '/api/couple/pair',
      {
        method: 'POST',
        headers: {
          Cookie: userB.cookie,
          'Content-Type': 'application/json',
          'cf-connecting-ip': '198.51.100.99',
        },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          identifier: code2,
        }),
      },
      env
    )
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get('retry-after')).toBeTruthy()
  })

  it('A3: submitActivity en text_only descarta media_key y payload inyectados', async () => {
    const userA = await registerUser('a3-a@lazus.test', 'Ana')
    const userB = await registerUser('a3-b@lazus.test', 'Beto')

    const gen = await app.request(
      '/api/couple/invite-code',
      { method: 'POST', headers: { Cookie: userA.cookie } },
      env
    )
    const { invitation_code } = (await gen.json()) as { invitation_code: string }

    const pairRes = await app.request(
      '/api/couple/pair',
      {
        method: 'POST',
        headers: { Cookie: userB.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          identifier: invitation_code,
        }),
      },
      env
    )
    expect(pairRes.status).toBe(200)

    // Crear actividad de hoy vía /today y forzar responseType='text_only' para probar sanitización
    const todayRes = await app.request(
      '/api/activities/today',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    expect(todayRes.status).toBe(200)
    const todayData = (await todayRes.json()) as { id: string }

    const db = getDb(env.DATABASE_URL)
    await db
      .update(dailyActivities)
      .set({ responseType: 'text_only' })
      .where(eq(dailyActivities.id, todayData.id))

    const submitRes = await app.request(
      `/api/activities/${todayData.id}/submissions`,
      {
        method: 'POST',
        headers: { Cookie: userA.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: todayData.id,
          content: 'Respuesta legítima',
          media_key: 'couples/other-couple/photo/injected.jpg',
          payload: { type: 'choice', selected_option: 'hack' },
        }),
      },
      env
    )
    expect(submitRes.status).toBe(200)

    const [saved] = await db
      .select({ mediaKey: submissions.mediaKey, payload: submissions.payload })
      .from(submissions)
      .where(eq(submissions.activityId, todayData.id))

    expect(saved?.mediaKey).toBeNull()
    expect(saved?.payload).toBeNull()
  })

  it('A5: /notifications/subscribe aplica tope de suscripciones, rechaza punto P-256 inválido y el cron aísla claves corruptas', async () => {
    const user = await registerUser('a5@lazus.test', 'Carla')

    // Punto con prefijo 0x04 pero fuera de la curva P-256 -> 400
    const offCurve = new Uint8Array(65).fill(0xff)
    offCurve[0] = 0x04
    const badRes = await app.request(
      '/api/notifications/subscribe',
      {
        method: 'POST',
        headers: { Cookie: user.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: 'https://fcm.googleapis.com/fcm/send/bad-curve-point',
          keys: {
            p256dh: encodeBase64Url(offCurve),
            auth: encodeBase64Url(new Uint8Array(16).fill(3)),
          },
        }),
      },
      env
    )
    expect(badRes.status).toBe(400)

    // Registrar más de MAX_PUSH_SUBSCRIPTIONS_PER_USER suscripciones válidas -> se poda al tope
    const validKeys = await generateValidPushKeys()
    for (let i = 0; i < MAX_PUSH_SUBSCRIPTIONS_PER_USER + 2; i++) {
      const subRes = await app.request(
        '/api/notifications/subscribe',
        {
          method: 'POST',
          headers: { Cookie: user.cookie, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: `https://fcm.googleapis.com/fcm/send/device-${i}`,
            keys: validKeys,
          }),
        },
        env
      )
      expect(subRes.status).toBe(200)
    }

    const db = getDb(env.DATABASE_URL)
    const stored = await db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, user.userId))
    expect(stored.length).toBe(MAX_PUSH_SUBSCRIPTIONS_PER_USER)

    // Si en BD existiera una suscripción con p256dh corrupta, dispatchToSubscriptions no lanza y poda la corrupta
    const vapidPair = (await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair
    const rawVapidPub = new Uint8Array(await crypto.subtle.exportKey('raw', vapidPair.publicKey))
    const jwkVapidPriv = await crypto.subtle.exportKey('jwk', vapidPair.privateKey)

    await db.insert(pushSubscriptions).values({
      userId: user.userId,
      endpoint: 'https://fcm.googleapis.com/fcm/send/corrupt-in-db',
      p256dh: encodeBase64Url(offCurve),
      auth: validKeys.auth,
    })

    const service = new NotificationsService(
      db,
      {
        publicKey: encodeBase64Url(rawVapidPub),
        privateKey: jwkVapidPriv.d!,
        subject: 'mailto:test@lazus.app',
      },
      async () => new Response(null, { status: 201 })
    )

    // Forzar envío de prueba usando el método interno vía pareja o directamente confirmando que no revienta
    const partner = await registerUser('a5-partner@lazus.test', 'Diego')
    const gen = await app.request(
      '/api/couple/invite-code',
      { method: 'POST', headers: { Cookie: user.cookie } },
      env
    )
    const { invitation_code } = (await gen.json()) as { invitation_code: string }
    const pair = await app.request(
      '/api/couple/pair',
      {
        method: 'POST',
        headers: { Cookie: partner.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          identifier: invitation_code,
        }),
      },
      env
    )
    const { couple_id } = (await pair.json()) as { couple_id: string }

    const summary = await service.notifyPartnerActivityUpdate(couple_id, partner.userId, 'pending')
    expect(summary.sent).toBe(MAX_PUSH_SUBSCRIPTIONS_PER_USER)
    expect(summary.pruned).toBe(1)
    expect(summary.failed).toBe(1)
  })

  it('B2 y B3: dev-object falla cerrado sin ENVIRONMENT dev/test; :id inválido y q > 120 devuelven 400', async () => {
    const user = await registerUser('b2b3@lazus.test', 'Elena')

    // B3: UUIDs inválidos -> 400 en vez de 500
    const badResults = await app.request(
      '/api/activities/not-a-uuid/results',
      { method: 'GET', headers: { Cookie: user.cookie } },
      env
    )
    expect(badResults.status).toBe(400)

    const badCollage = await app.request(
      '/api/media/collages/not-a-uuid/render',
      {
        method: 'POST',
        headers: { Cookie: user.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ media_key: 'couples/x/collage/a.webp' }),
      },
      env
    )
    expect(badCollage.status).toBe(400)

    const badMonthly = await app.request(
      '/api/media/collages/monthly/not-a-uuid/render',
      {
        method: 'POST',
        headers: { Cookie: user.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ media_key: 'couples/x/collage/a.webp' }),
      },
      env
    )
    expect(badMonthly.status).toBe(400)

    // B3: búsqueda musical > 120 chars -> 400
    const longQ = await app.request(
      `/api/activities/music/search?q=${'a'.repeat(121)}`,
      { method: 'GET', headers: { Cookie: user.cookie } },
      env
    )
    expect(longQ.status).toBe(400)

    // B2: /api/media/dev-object devuelve 404 en staging (fail-closed)
    const devObjStaging = await app.request(
      '/api/media/dev-object?key=couples/x/photo/a.jpg&op=GET&exp=9999999999&sig=abc',
      { method: 'GET' },
      { ...env, ENVIRONMENT: 'staging' }
    )
    expect(devObjStaging.status).toBe(404)
  })
})
