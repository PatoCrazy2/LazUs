import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../../server'
import { getDb } from '../../server/db'
import {
  affectionEvents,
  coupleMediaUsage,
  dailyActivities,
  idempotencyKeys,
  maintenanceJobsState,
  monthlyCollages,
  muralPhotos,
  nfcTags,
  sessions,
  users,
} from '../../server/db/schema'
import { computeLogicalDateParts } from '../../server/features/activities/activities.service'
import { generateRandomToken, hashPassword, sha256Hash } from '../../server/features/auth/auth.crypto'
import { SESSION_COOKIE_NAME } from '../../server/features/auth/auth.middleware'
import { OAUTH_STATE_COOKIE_NAME } from '../../server/features/auth/auth.routes'
import { SET_PASSWORD_RATE_LIMIT_MAX_ATTEMPTS } from '../../server/features/auth/auth.service'
import {
  COUPLE_CLAIM_TAG_USER_RATE_LIMIT_MAX_ATTEMPTS,
} from '../../server/features/couple/couple.routes'
import { MAX_NFC_TAGS_PER_USER } from '../../server/features/couple/couple.service'
import {
  COLLAGES_LIST_RATE_LIMIT_MAX_ATTEMPTS,
  MediaService,
  R2_ORPHAN_CLEANUP_JOB_KEY,
  VIEW_URL_RATE_LIMIT_MAX_ATTEMPTS,
} from '../../server/features/media/media.service'
import { createMediaSigner, localDevMediaStore } from '../../server/features/media/r2.signer'
import {
  SEGMENTATION_ASSETS_RATE_LIMIT_MAX_ATTEMPTS,
} from '../../server/features/media/segmentation-assets.routes'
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

async function createPairedCouple(prefix: string) {
  const userA = await registerUser(`${prefix}-a@lazus.test`, `${prefix} A`)
  const userB = await registerUser(`${prefix}-b@lazus.test`, `${prefix} B`)

  const gen = await app.request(
    '/api/couple/invite-code',
    { method: 'POST', headers: { Cookie: userA.cookie } },
    env
  )
  const { invitation_code } = (await gen.json()) as { invitation_code: string }

  const pair = await app.request(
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
  expect(pair.status).toBe(200)
  const { couple_id } = (await pair.json()) as { couple_id: string }

  return { userA, userB, coupleId: couple_id }
}

describe('Bloque 2 — Regresión de seguridad en API (A1, M1–M7)', () => {
  const db = getDb(env.DATABASE_URL)

  beforeEach(async () => {
    await truncateAuthTables(db)
    localDevMediaStore.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('A1: Google OAuth guarda nonce/codeVerifier en cookie HttpOnly (Secure en HTTPS), bloquea Login CSRF y borra la cookie tras un uso', async () => {
    const prodEnv = {
      ...env,
      ENVIRONMENT: 'production',
      APP_BASE_URL: 'https://lazus.app',
      GOOGLE_CLIENT_ID: 'real-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'real-client-secret',
    }

    const startRes = await app.request('https://lazus.app/api/auth/google', {}, prodEnv)
    expect(startRes.status).toBe(302)

    const location = startRes.headers.get('location') || ''
    const googleUrl = new URL(location)
    const stateInUrl = googleUrl.searchParams.get('state') || ''
    expect(stateInUrl).toMatch(/^[a-f0-9]{64}$/)
    expect(stateInUrl).not.toContain('codeVerifier')
    expect(stateInUrl).not.toContain('.')

    const setCookieHeader = startRes.headers.get('set-cookie') || ''
    expect(setCookieHeader).toContain(`${OAUTH_STATE_COOKIE_NAME}=`)
    expect(setCookieHeader).toContain('HttpOnly')
    expect(setCookieHeader).toContain('SameSite=Lax')
    expect(setCookieHeader).toContain('Max-Age=600')
    expect(setCookieHeader).toContain('Secure')

    const oauthCookiePair = setCookieHeader.split(';')[0]

    // 1. Login CSRF: callback sin cookie HttpOnly -> rechazado con 400
    const csrfRes = await app.request(
      `https://lazus.app/api/auth/google/callback?code=stolen_code&state=${encodeURIComponent(stateInUrl)}`,
      {},
      prodEnv
    )
    expect(csrfRes.status).toBe(400)
    expect(csrfRes.headers.get('set-cookie') || '').toContain(`${OAUTH_STATE_COOKIE_NAME}=;`)

    // 2. Mismatch entre state en URL y nonce de la cookie -> rechazado con 400
    const mismatchRes = await app.request(
      `https://lazus.app/api/auth/google/callback?code=code_1&state=${'0'.repeat(64)}`,
      { headers: { Cookie: oauthCookiePair } },
      prodEnv
    )
    expect(mismatchRes.status).toBe(400)

    // 3. Flujo válido: el callback usa codeVerifier de la cookie, emite sesión y limpia la cookie OAuth
    let sentCodeVerifier = ''
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: RequestInit) => {
      const urlStr = String(url)
      if (urlStr.includes('oauth2.googleapis.com/token')) {
        const body = new URLSearchParams(String(init?.body || ''))
        sentCodeVerifier = body.get('code_verifier') || ''
        return new Response(JSON.stringify({ access_token: 'tok_a1' }), { status: 200 })
      }
      if (urlStr.includes('googleapis.com/oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({
            sub: 'google_a1_user',
            email: 'a1.user@gmail.com',
            email_verified: true,
            name: 'A1 User',
          }),
          { status: 200 }
        )
      }
      return new Response('Not Found', { status: 404 })
    })

    const okRes = await app.request(
      `https://lazus.app/api/auth/google/callback?code=valid_code&state=${encodeURIComponent(stateInUrl)}`,
      { headers: { Cookie: oauthCookiePair } },
      prodEnv
    )
    expect(okRes.status).toBe(302)
    expect(sentCodeVerifier.length).toBeGreaterThanOrEqual(32)
    const callbackCookies = okRes.headers.get('set-cookie') || ''
    expect(callbackCookies).toContain(`${OAUTH_STATE_COOKIE_NAME}=;`)
    expect(callbackCookies).toContain('lazus_session=')
  })

  it('M1: cleanupOrphanedR2Objects persiste el cursor en Postgres entre corridas y re-renderizar collages borra el mediaKey anterior en R2', async () => {
    const { userA, userB, coupleId } = await createPairedCouple('m1')
    const now = new Date('2026-12-12T04:00:00.000Z')
    const oldDate = new Date(now.getTime() - 48 * 60 * 60 * 1000)

    // Parte A: 5 objetos huérfanos en R2 con maxObjectsPerRun = 2 -> necesita 3 corridas para barrer todo el bucket
    const allObjects = Array.from({ length: 5 }, (_, idx) => ({
      key: `couples/${coupleId}/photo/orphan-${idx}.webp`,
      uploaded: oldDate,
    }))
    const deletedOrphans: string[] = []
    const fakeBucket = {
      async list(opts?: { cursor?: string; limit?: number }) {
        const start = opts?.cursor ? Number(opts.cursor) : 0
        const limit = opts?.limit ?? 100
        const slice = allObjects.slice(start, start + limit)
        const nextIndex = start + slice.length
        const truncated = nextIndex < allObjects.length
        return {
          objects: slice,
          truncated,
          cursor: truncated ? String(nextIndex) : undefined,
        }
      },
      async delete(keys: string | string[]) {
        if (Array.isArray(keys)) deletedOrphans.push(...keys)
        else deletedOrphans.push(keys)
      },
    }

    const service = new MediaService(db, createMediaSigner(env))

    const run1 = await service.cleanupOrphanedR2Objects(fakeBucket as any, {
      maxObjectsPerRun: 2,
      now,
    })
    expect(run1).toEqual({ scanned: 2, candidates: 2, referenced: 0, deleted: 2 })
    const [stateAfterRun1] = await db
      .select()
      .from(maintenanceJobsState)
      .where(eq(maintenanceJobsState.jobKey, R2_ORPHAN_CLEANUP_JOB_KEY))
    expect(stateAfterRun1?.cursor).toBe('2')

    const run2 = await service.cleanupOrphanedR2Objects(fakeBucket as any, {
      maxObjectsPerRun: 2,
      now,
    })
    expect(run2).toEqual({ scanned: 2, candidates: 2, referenced: 0, deleted: 2 })
    const [stateAfterRun2] = await db
      .select()
      .from(maintenanceJobsState)
      .where(eq(maintenanceJobsState.jobKey, R2_ORPHAN_CLEANUP_JOB_KEY))
    expect(stateAfterRun2?.cursor).toBe('4')

    const run3 = await service.cleanupOrphanedR2Objects(fakeBucket as any, {
      maxObjectsPerRun: 2,
      now,
    })
    expect(run3).toEqual({ scanned: 1, candidates: 1, referenced: 0, deleted: 1 })
    const [stateAfterRun3] = await db
      .select()
      .from(maintenanceJobsState)
      .where(eq(maintenanceJobsState.jobKey, R2_ORPHAN_CLEANUP_JOB_KEY))
    expect(stateAfterRun3?.cursor).toBeNull()
    expect(deletedOrphans).toEqual(allObjects.map((o) => o.key))

    // Parte B: Re-renderizar collages semanal y mensual elimina el mediaKey anterior en R2
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')
    const [act] = await db
      .insert(dailyActivities)
      .values({
        coupleId,
        logicalDate,
        prompt: 'Momento semanal M1',
        category: 'memories',
        tone: 'tender',
        occasion: 'daily',
        responseType: 'text_only',
        status: 'pending',
      })
      .returning()

    await app.request(
      `/api/activities/${act!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: act!.id,
          content: 'A',
        }),
      },
      env
    )
    await app.request(
      `/api/activities/${act!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: act!.id,
          content: 'B',
        }),
      },
      env
    )

    const weeklyListRes = await app.request(
      '/api/media/collages',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    const weeklyId = ((await weeklyListRes.json()) as { items: Array<{ id: string }> }).items[0]!.id

    const [monthlyRow] = await db
      .insert(monthlyCollages)
      .values({
        coupleId,
        monthKey: '2026-11',
        monthStartDate: '2026-11-01',
        monthEndDate: '2026-11-30',
        status: 'ready',
        activitiesCount: 2,
        photosCount: 2,
      })
      .returning()

    const r2DeletedKeys: string[] = []
    const storedKeys = new Set<string>([
      `couples/${coupleId}/collage/weekly-v1.png`,
      `couples/${coupleId}/collage/weekly-v2.png`,
      `couples/${coupleId}/collage/monthly-v1.png`,
      `couples/${coupleId}/collage/monthly-v2.png`,
    ])
    const collageBucket = {
      async head(key: string) {
        if (!storedKeys.has(key)) return null
        return { size: 4096, httpMetadata: { contentType: 'image/png' } }
      },
      async delete(key: string) {
        storedKeys.delete(key)
        r2DeletedKeys.push(key)
      },
    }
    const envWithCollageBucket = {
      ...env,
      MEDIA_BUCKET: collageBucket as unknown as R2Bucket,
    }

    // Semanal v1 -> v2
    const w1 = await app.request(
      `/api/media/collages/${weeklyId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: `couples/${coupleId}/collage/weekly-v1.png` }),
      },
      envWithCollageBucket
    )
    expect(w1.status).toBe(200)
    expect(r2DeletedKeys).toHaveLength(0)

    const w2 = await app.request(
      `/api/media/collages/${weeklyId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: `couples/${coupleId}/collage/weekly-v2.png` }),
      },
      envWithCollageBucket
    )
    expect(w2.status).toBe(200)
    expect(r2DeletedKeys).toContain(`couples/${coupleId}/collage/weekly-v1.png`)

    // Mensual v1 -> v2
    const m1 = await app.request(
      `/api/media/collages/monthly/${monthlyRow!.id}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: `couples/${coupleId}/collage/monthly-v1.png` }),
      },
      envWithCollageBucket
    )
    expect(m1.status).toBe(200)

    const m2 = await app.request(
      `/api/media/collages/monthly/${monthlyRow!.id}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: `couples/${coupleId}/collage/monthly-v2.png` }),
      },
      envWithCollageBucket
    )
    expect(m2.status).toBe(200)
    expect(r2DeletedKeys).toContain(`couples/${coupleId}/collage/monthly-v1.png`)
  })

  it('M2: /upload-url impone tope diario de archivos/bytes y cuota acumulada por pareja', async () => {
    const couple1 = await createPairedCouple('m2-c1')
    const couple2 = await createPairedCouple('m2-c2')

    const day1 = new Date('2026-12-10T15:00:00.000Z')
    const day2 = new Date('2026-12-11T15:00:00.000Z')

    // Cuotas reducidas para verificar exactamente dailyFiles, dailyBytes y totalBytes
    const serviceDay1 = new MediaService(
      db,
      createMediaSigner(env),
      () => day1,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        maxDailyFiles: 2,
        maxDailyBytes: 3_000,
        maxTotalBytes: 4_500,
      }
    )

    // Archivo 1 (1500 B) -> OK
    await expect(
      serviceDay1.requestUploadUrl(couple1.userA.userId, {
        kind: 'photo',
        content_type: 'image/webp',
        size_bytes: 1_500,
      })
    ).resolves.toBeDefined()

    // Archivo 2 (2000 B) superaría dailyBytes (1500 + 2000 = 3500 > 3000) -> rechazado
    await expect(
      serviceDay1.requestUploadUrl(couple1.userA.userId, {
        kind: 'photo',
        content_type: 'image/webp',
        size_bytes: 2_000,
      })
    ).rejects.toThrow(/límite diario de almacenamiento/i)

    // Archivo 2 (1000 B) -> OK (total día = 2500 B, 2 archivos)
    await expect(
      serviceDay1.requestUploadUrl(couple1.userB.userId, {
        kind: 'photo',
        content_type: 'image/webp',
        size_bytes: 1_000,
      })
    ).resolves.toBeDefined()

    // Archivo 3 mismo día -> rechazado por dailyFiles (2/2)
    await expect(
      serviceDay1.requestUploadUrl(couple1.userA.userId, {
        kind: 'photo',
        content_type: 'image/webp',
        size_bytes: 100,
      })
    ).rejects.toThrow(/límite diario de archivos/i)

    // Al día siguiente el contador diario se reinicia, pero la cuota acumulada persiste (2500 B ya usados)
    const serviceDay2 = new MediaService(
      db,
      createMediaSigner(env),
      () => day2,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        maxDailyFiles: 2,
        maxDailyBytes: 3_000,
        maxTotalBytes: 4_500,
      }
    )

    // 2000 B cabe (2500 + 2000 = 4500 <= 4500)
    await expect(
      serviceDay2.requestUploadUrl(couple1.userA.userId, {
        kind: 'photo',
        content_type: 'image/webp',
        size_bytes: 2_000,
      })
    ).resolves.toBeDefined()

    // Siguiente 100 B excede cuota acumulada (4600 > 4500) -> rechazado
    await expect(
      serviceDay2.requestUploadUrl(couple1.userA.userId, {
        kind: 'photo',
        content_type: 'image/webp',
        size_bytes: 100,
      })
    ).rejects.toThrow(/cuota acumulada/i)

    // Otra pareja no se ve afectada -> OK
    await expect(
      serviceDay2.requestUploadUrl(couple2.userA.userId, {
        kind: 'photo',
        content_type: 'image/webp',
        size_bytes: 1_500,
      })
    ).resolves.toBeDefined()

    // Verificar fila persistida en couple_media_usage
    const [usage] = await db
      .select()
      .from(coupleMediaUsage)
      .where(eq(coupleMediaUsage.coupleId, couple1.coupleId))
    expect(usage?.totalFilesCount).toBe(3)
    expect(usage?.totalBytes).toBe(4_500)
  })

  it('M3: view-url(s) exige clave registrada en BD, aplica rate limits en media/collages/segmentation y restringe segmentation-assets a allowlist fija', async () => {
    const { userA, coupleId } = await createPairedCouple('m3')
    const unregisteredKey = `couples/${coupleId}/photo/${crypto.randomUUID()}.webp`

    // 1. Clave no registrada en BD -> 404 en /view-url y /view-urls
    const unregSingle = await app.request(
      '/api/media/view-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: unregisteredKey }),
      },
      env
    )
    expect(unregSingle.status).toBe(404)

    const unregBatch = await app.request(
      '/api/media/view-urls',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_keys: [unregisteredKey] }),
      },
      env
    )
    expect(unregBatch.status).toBe(404)

    // 2. Registrar la foto en mural_photos -> ahora /view-url devuelve 200
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')
    await db.insert(muralPhotos).values({
      coupleId,
      userId: userA.userId,
      mediaKey: unregisteredKey,
      logicalDate,
      monthKey: logicalDate.slice(0, 7),
    })

    const regSingle = await app.request(
      '/api/media/view-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: unregisteredKey }),
      },
      env
    )
    expect(regSingle.status).toBe(200)

    // 3. Rate limit en /view-url (agotamos el cupo restante -> 429)
    // Ya consumimos 2 llamadas (unregSingle + regSingle)
    for (let i = 2; i < VIEW_URL_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      const r = await app.request(
        '/api/media/view-url',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
          body: JSON.stringify({ media_key: unregisteredKey }),
        },
        env
      )
      expect(r.status).toBe(200)
    }
    const blockedView = await app.request(
      '/api/media/view-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: unregisteredKey }),
      },
      env
    )
    expect(blockedView.status).toBe(429)
    expect(blockedView.headers.get('retry-after')).toBeTruthy()

    // 4. Rate limit en /collages/monthly
    for (let i = 0; i < COLLAGES_LIST_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      const r = await app.request(
        '/api/media/collages/monthly',
        { method: 'GET', headers: { Cookie: userA.cookie } },
        env
      )
      expect(r.status).toBe(200)
    }
    const blockedCollages = await app.request(
      '/api/media/collages/monthly',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    expect(blockedCollages.status).toBe(429)

    // 5. segmentation-assets: archivo fuera de allowlist devuelve 404 SIN consultar R2, y rate limit devuelve 429
    let bucketGetCalls = 0
    const spyBucket = {
      async get(key: string) {
        bucketGetCalls++
        if (key === 'assets/segmentation/resources.json') {
          return {
            body: new TextEncoder().encode('{}'),
            httpMetadata: { contentType: 'application/json' },
          }
        }
        return null
      },
    }
    const segEnv = { ...env, MEDIA_BUCKET: spyBucket as unknown as R2Bucket }

    const disallowedRes = await app.request(
      '/api/assets/segmentation/arbitrary-file.wasm',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      segEnv
    )
    expect(disallowedRes.status).toBe(404)
    expect(bucketGetCalls).toBe(0)

    const allowedRes = await app.request(
      '/api/assets/segmentation/resources.json',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      segEnv
    )
    expect(allowedRes.status).toBe(200)
    expect(bucketGetCalls).toBe(1)

    // Agotar rate limit de segmentation-assets (ya van 2 llamadas)
    for (let i = 2; i < SEGMENTATION_ASSETS_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      const r = await app.request(
        '/api/assets/segmentation/resources.json',
        { method: 'GET', headers: { Cookie: userA.cookie } },
        segEnv
      )
      expect(r.status).toBe(200)
    }
    const blockedSeg = await app.request(
      '/api/assets/segmentation/resources.json',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      segEnv
    )
    expect(blockedSeg.status).toBe(429)
    expect(blockedSeg.headers.get('retry-after')).toBeTruthy()
  })

  it('M4: GET /api/couple/resolve/:identifier omite owner para peticiones anónimas y cuando state === already_paired', async () => {
    const userA = await registerUser('m4-a@lazus.test', 'Alicia Privada')
    const userB = await registerUser('m4-b@lazus.test', 'Bruno')
    const userC = await registerUser('m4-c@lazus.test', 'Carlos')

    await app.request(
      '/api/couple/claim-tag',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ tag_identifier: 'NFC-M4-TAG' }),
      },
      env
    )

    const inviteRes = await app.request(
      '/api/couple/invite-code',
      { method: 'POST', headers: { Cookie: userA.cookie } },
      env
    )
    const { invitation_code } = (await inviteRes.json()) as { invitation_code: string }

    // 1. Sin autenticación: ready_to_pair NO expone owner (ni para NFC ni para invitación digital)
    const anonTagRes = await app.request('/api/couple/resolve/NFC-M4-TAG', {}, env)
    expect(anonTagRes.status).toBe(200)
    const anonTagData = (await anonTagRes.json()) as { state: string; owner: unknown }
    expect(anonTagData.state).toBe('ready_to_pair')
    expect(anonTagData.owner).toBeNull()

    const anonCodeRes = await app.request(`/api/couple/resolve/${invitation_code}`, {}, env)
    expect(anonCodeRes.status).toBe(200)
    const anonCodeData = (await anonCodeRes.json()) as { state: string; owner: unknown }
    expect(anonCodeData.state).toBe('ready_to_pair')
    expect(anonCodeData.owner).toBeNull()

    // 2. Autenticado (B): ready_to_pair SÍ incluye owner para el Ritual de Unión
    const authTagRes = await app.request(
      '/api/couple/resolve/NFC-M4-TAG',
      { headers: { Cookie: userB.cookie } },
      env
    )
    const authTagData = (await authTagRes.json()) as {
      state: string
      owner: { display_name: string } | null
    }
    expect(authTagData.state).toBe('ready_to_pair')
    expect(authTagData.owner?.display_name).toBe('Alicia Privada')

    // 3. Emparejar A y B -> ahora para C (autenticado) state === 'already_paired' y owner DEBE ser null
    const pairRes = await app.request(
      '/api/couple/pair',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          identifier: 'NFC-M4-TAG',
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      env
    )
    expect(pairRes.status).toBe(200)

    const pairedTagRes = await app.request(
      '/api/couple/resolve/NFC-M4-TAG',
      { headers: { Cookie: userC.cookie } },
      env
    )
    expect(pairedTagRes.status).toBe(200)
    const pairedTagData = (await pairedTagRes.json()) as { state: string; owner: unknown }
    expect(pairedTagData.state).toBe('already_paired')
    expect(pairedTagData.owner).toBeNull()
  })

  it('M5: claimTag es atómico bajo concurrencia (no roba tags), impone tope por usuario y aplica rate limit', async () => {
    const userA = await registerUser('m5-a@lazus.test', 'Ana')
    const userB = await registerUser('m5-b@lazus.test', 'Beto')

    // 1. Carrera concurrente entre A y B por el mismo tag -> exactamente 1 gana (200) y 1 recibe 409
    const [raceA, raceB] = await Promise.all([
      app.request(
        '/api/couple/claim-tag',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
          body: JSON.stringify({ tag_identifier: 'TAG-CONCURRENT-M5' }),
        },
        env
      ),
      app.request(
        '/api/couple/claim-tag',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
          body: JSON.stringify({ tag_identifier: 'TAG-CONCURRENT-M5' }),
        },
        env
      ),
    ])

    const statuses = [raceA.status, raceB.status].sort((a, b) => a - b)
    expect(statuses).toEqual([200, 409])

    const [tagRow] = await db
      .select()
      .from(nfcTags)
      .where(eq(nfcTags.tagIdentifier, 'TAG-CONCURRENT-M5'))
    const winnerId = raceA.status === 200 ? userA.userId : userB.userId
    expect(tagRow?.ownerUserId).toBe(winnerId)

    // 2. Límite de tags por usuario (MAX_NFC_TAGS_PER_USER)
    const userC = await registerUser('m5-c@lazus.test', 'Carla')
    for (let i = 0; i < MAX_NFC_TAGS_PER_USER; i++) {
      const r = await app.request(
        '/api/couple/claim-tag',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userC.cookie },
          body: JSON.stringify({ tag_identifier: `TAG-C-${i}` }),
        },
        env
      )
      expect(r.status).toBe(200)
    }

    // Re-reclamar un tag ya propio sigue siendo idempotente (200)
    const idempRes = await app.request(
      '/api/couple/claim-tag',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userC.cookie },
        body: JSON.stringify({ tag_identifier: 'TAG-C-0' }),
      },
      env
    )
    expect(idempRes.status).toBe(200)

    // Un tag nuevo adicional excede el tope -> 400
    const overLimitRes = await app.request(
      '/api/couple/claim-tag',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userC.cookie },
        body: JSON.stringify({ tag_identifier: 'TAG-C-OVERFLOW' }),
      },
      env
    )
    expect(overLimitRes.status).toBe(400)

    // 3. Rate limit en POST /api/couple/claim-tag
    const userD = await registerUser('m5-d@lazus.test', 'Diego')
    for (let i = 0; i < COUPLE_CLAIM_TAG_USER_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      await app.request(
        '/api/couple/claim-tag',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: userD.cookie,
            'cf-connecting-ip': `198.51.100.${i + 10}`,
          },
          body: JSON.stringify({ tag_identifier: 'TAG-D-RL' }),
        },
        env
      )
    }
    const rlBlocked = await app.request(
      '/api/couple/claim-tag',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: userD.cookie,
          'cf-connecting-ip': '198.51.100.250',
        },
        body: JSON.stringify({ tag_identifier: 'TAG-D-RL' }),
      },
      env
    )
    expect(rlBlocked.status).toBe(429)
    expect(rlBlocked.headers.get('retry-after')).toBeTruthy()
  })

  it('M6: /set-password aplica rate limit por userId y /resend-verification exige verifyTurnstileToken cuando está configurado', async () => {
    // Parte A: Rate limit por userId en POST /api/auth/set-password
    const oldHash = await hashPassword('OriginalPass123!')
    const [user] = await db
      .insert(users)
      .values({
        email: 'm6-setpass@lazus.test',
        displayName: 'M6 User',
        passwordHash: oldHash,
        emailVerified: true,
      })
      .returning()

    const rawToken = generateRandomToken(32)
    await db.insert(sessions).values({
      id: await sha256Hash(rawToken),
      userId: user!.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    })

    for (let i = 0; i < SET_PASSWORD_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      const attempt = await app.request(
        '/api/auth/set-password',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `${SESSION_COOKIE_NAME}=${rawToken}`,
          },
          body: JSON.stringify({
            currentPassword: `WrongPass${i}!`,
            newPassword: 'NewPassword999!',
          }),
        },
        env
      )
      expect(attempt.status).toBe(401)
    }

    const blockedSetPass = await app.request(
      '/api/auth/set-password',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=${rawToken}`,
        },
        body: JSON.stringify({
          currentPassword: 'OriginalPass123!',
          newPassword: 'NewPassword999!',
        }),
      },
      env
    )
    expect(blockedSetPass.status).toBe(429)
    expect(blockedSetPass.headers.get('retry-after')).toBeTruthy()

    // Parte B: Turnstile en POST /api/auth/resend-verification
    const turnstileEnv = {
      ...env,
      TURNSTILE_SECRET_KEY: 'test-turnstile-secret',
    }

    // Sin token -> 400 (fail-closed)
    const missingTokRes = await app.request(
      '/api/auth/resend-verification',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
        body: JSON.stringify({ email: 'm6-setpass@lazus.test' }),
      },
      turnstileEnv
    )
    expect(missingTokRes.status).toBe(400)

    // Con token válido verificado por siteverify -> 200
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      if (String(url).includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
        return new Response(JSON.stringify({ success: true }), { status: 200 })
      }
      return new Response('Not Found', { status: 404 })
    })

    const validTokRes = await app.request(
      '/api/auth/resend-verification',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.11' },
        body: JSON.stringify({
          email: 'm6-setpass@lazus.test',
          turnstileToken: 'valid-turnstile-token',
        }),
      },
      turnstileEnv
    )
    expect(validTokRes.status).toBe(200)
  })

  it('M7: FOR UPDATE serializa cooldown de afecto y límite diario de mural; idempotency_keys valida userId/operationType/recurso y serializa reintentos en submitActivity', async () => {
    const { userA, userB, coupleId } = await createPairedCouple('m7')

    // 1. Concurrencia en POST /api/affection: 3 peticiones simultáneas con distintos client_mutation_id
    //    Gracias a FOR UPDATE en couples, exactamente 1 pasa (200) y las otras 2 reciben 429
    const affMutation1 = crypto.randomUUID()
    const affResponses = await Promise.all([
      app.request(
        '/api/affection',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
          body: JSON.stringify({ client_mutation_id: affMutation1, event_type: 'heart_tap' }),
        },
        env
      ),
      app.request(
        '/api/affection',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
          body: JSON.stringify({
            client_mutation_id: crypto.randomUUID(),
            event_type: 'heart_tap',
          }),
        },
        env
      ),
      app.request(
        '/api/affection',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
          body: JSON.stringify({
            client_mutation_id: crypto.randomUUID(),
            event_type: 'heart_tap',
          }),
        },
        env
      ),
    ])

    const affStatuses = affResponses.map((r) => r.status).sort((a, b) => a - b)
    expect(affStatuses).toEqual([200, 429, 429])

    const savedAffections = await db
      .select()
      .from(affectionEvents)
      .where(eq(affectionEvents.coupleId, coupleId))
    expect(savedAffections).toHaveLength(1)

    // 2. Reutilizar client_mutation_id de SEND_AFFECTION en otro recurso/operación o por otro usuario -> bloqueado
    const [affIdemRow] = await db
      .select()
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, affMutation1))
    const winningAffMutation = affIdemRow
      ? affMutation1
      : (
          await db
            .select({ key: idempotencyKeys.key })
            .from(idempotencyKeys)
            .where(eq(idempotencyKeys.operationType, 'SEND_AFFECTION'))
        )[0]!.key

    // Otro usuario (userB) intenta reusar la misma llave -> 403 (nunca 500)
    const crossUserAff = await app.request(
      '/api/affection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({ client_mutation_id: winningAffMutation, event_type: 'heart_tap' }),
      },
      env
    )
    expect(crossUserAff.status).toBe(403)

    // Mismo usuario intenta reusar la llave de SEND_AFFECTION con otro event_type -> 409
    const diffEventAff = await app.request(
      '/api/affection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: winningAffMutation,
          event_type: 'hug',
        }),
      },
      env
    )
    expect(diffEventAff.status).toBe(409)

    // 3. Concurrencia en POST /api/media/mural-photos cuando quedan 19/20 fotos del día
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')
    const monthKey = logicalDate.slice(0, 7)
    await db.insert(muralPhotos).values(
      Array.from({ length: 19 }, (_, idx) => ({
        coupleId,
        userId: userA.userId,
        mediaKey: `couples/${coupleId}/photo/seed-${idx}.webp`,
        logicalDate,
        monthKey,
      }))
    )

    const keyRace1 = `couples/${coupleId}/photo/${crypto.randomUUID()}.webp`
    const keyRace2 = `couples/${coupleId}/photo/${crypto.randomUUID()}.webp`
    localDevMediaStore.put(keyRace1, new TextEncoder().encode('img1'), 'image/webp')
    localDevMediaStore.put(keyRace2, new TextEncoder().encode('img2'), 'image/webp')

    const muralMut1 = crypto.randomUUID()
    const muralMut2 = crypto.randomUUID()
    const [muralRes1, muralRes2] = await Promise.all([
      app.request(
        '/api/media/mural-photos',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
          body: JSON.stringify({ media_key: keyRace1, client_mutation_id: muralMut1 }),
        },
        env
      ),
      app.request(
        '/api/media/mural-photos',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
          body: JSON.stringify({ media_key: keyRace2, client_mutation_id: muralMut2 }),
        },
        env
      ),
    ])

    expect([muralRes1.status, muralRes2.status].sort((a, b) => a - b)).toEqual([201, 429])

    const totalMural = await db
      .select()
      .from(muralPhotos)
      .where(eq(muralPhotos.coupleId, coupleId))
    expect(totalMural).toHaveLength(20)

    // Reutilizar llave de SEND_AFFECTION en POST /api/media/mural-photos -> 409 (operationType distinto)
    const crossOpMural = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: keyRace1,
          client_mutation_id: winningAffMutation,
        }),
      },
      env
    )
    expect(crossOpMural.status).toBe(409)

    // 4. executeAtomicSubmission: reintentos concurrentes con el mismo client_mutation_id
    //    Gracias a consultar idempotency_keys DESPUÉS del FOR UPDATE, ambos devuelven 200 (nunca 409)
    const [act] = await db
      .insert(dailyActivities)
      .values({
        coupleId,
        logicalDate,
        prompt: 'Pregunta concurrente M7',
        category: 'memories',
        tone: 'light',
        occasion: 'daily',
        responseType: 'text_only',
        status: 'pending',
      })
      .returning()

    const submitMutationId = crypto.randomUUID()
    const [sub1, sub2] = await Promise.all([
      app.request(
        `/api/activities/${act!.id}/submissions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
          body: JSON.stringify({
            client_mutation_id: submitMutationId,
            activity_id: act!.id,
            content: 'Respuesta idempotente concurrente',
          }),
        },
        env
      ),
      app.request(
        `/api/activities/${act!.id}/submissions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
          body: JSON.stringify({
            client_mutation_id: submitMutationId,
            activity_id: act!.id,
            content: 'Respuesta idempotente concurrente',
          }),
        },
        env
      ),
    ])

    expect(sub1.status).toBe(200)
    expect(sub2.status).toBe(200)

    // Reutilizar la llave de SEND_AFFECTION en POST /api/activities/:id/submissions -> 409
    const crossOpActivity = await app.request(
      `/api/activities/${act!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: winningAffMutation,
          activity_id: act!.id,
          content: 'No debe aceptar llave de otra operación',
        }),
      },
      env
    )
    expect(crossOpActivity.status).toBe(409)
  })
})
