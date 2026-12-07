import { beforeEach, describe, expect, it } from 'vitest'
import { app } from '../../server'
import { getDb } from '../../server/db'
import { dailyActivities, monthlyCollages } from '../../server/db/schema'
import { computeLogicalDateParts } from '../../server/features/activities/activities.service'
import {
  MediaService,
  computeMonthlyLockInfo,
  isMonthUnlocked,
} from '../../server/features/media/media.service'
import { createMediaSigner, localDevMediaStore } from '../../server/features/media/r2.signer'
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
  const cookie = setCookie.split(';')[0]
  const data = (await res.json()) as { user: { id: string } }
  return { cookie, userId: data.user.id }
}

async function createPairedCouple(prefix: string) {
  const userA = await registerUser(`${prefix}-a@example.com`, `${prefix} A`)
  const userB = await registerUser(`${prefix}-b@example.com`, `${prefix} B`)

  const inviteRes = await app.request(
    '/api/couple/invite-code',
    {
      method: 'POST',
      headers: { Cookie: userA.cookie },
    },
    env
  )
  const inviteData = (await inviteRes.json()) as { invitation_code: string }

  const pairRes = await app.request(
    '/api/couple/pair',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
      body: JSON.stringify({
        identifier: inviteData.invitation_code,
        client_mutation_id: crypto.randomUUID(),
      }),
    },
    env
  )
  const pairData = (await pairRes.json()) as { couple_id: string }

  return { userA, userB, coupleId: pairData.couple_id }
}

async function requestUploadAndPut(
  cookie: string,
  kind: 'photo' | 'voice' | 'collage',
  contentType: string,
  bytes: Uint8Array
) {
  const uploadUrlRes = await app.request(
    '/api/media/upload-url',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        kind,
        content_type: contentType,
        size_bytes: bytes.byteLength,
      }),
    },
    env
  )
  expect(uploadUrlRes.status).toBe(200)
  const data = (await uploadUrlRes.json()) as {
    media_key: string
    upload_url: string
    headers: Record<string, string>
  }

  const parsed = new URL(data.upload_url)
  const putRes = await app.request(
    `${parsed.pathname}${parsed.search}`,
    {
      method: 'PUT',
      headers: data.headers,
      body: bytes,
    },
    env
  )
  expect(putRes.status).toBe(200)
  return data
}

describe('Feature Media - Álbum Mensual (Últimos 3 días, Zero-Leak y Aislamiento)', () => {
  beforeEach(async () => {
    await truncateAuthTables()
    localDevMediaStore.clear()
  })

  it('1. Calcula exactamente la ventana de desbloqueo de los últimos 3 días del mes', () => {
    // Mes de 30 días (Noviembre): desbloquea el 28
    const nov10 = computeMonthlyLockInfo('2026-11-10')
    expect(nov10.is_unlocked).toBe(false)
    expect(nov10.unlocks_on).toBe('2026-11-28')
    expect(nov10.days_remaining).toBe(18)

    const nov28 = computeMonthlyLockInfo('2026-11-28')
    expect(nov28.is_unlocked).toBe(true)
    expect(nov28.days_remaining).toBe(0)

    // Mes de 31 días (Diciembre): desbloquea el 29
    expect(computeMonthlyLockInfo('2026-12-28').is_unlocked).toBe(false)
    expect(computeMonthlyLockInfo('2026-12-28').days_remaining).toBe(1)
    expect(computeMonthlyLockInfo('2026-12-29').is_unlocked).toBe(true)

    // Febrero no bisiesto (28 días): desbloquea el 26; bisiesto (29 días): el 27
    expect(computeMonthlyLockInfo('2026-02-25').is_unlocked).toBe(false)
    expect(computeMonthlyLockInfo('2026-02-26').is_unlocked).toBe(true)
    expect(computeMonthlyLockInfo('2024-02-26').is_unlocked).toBe(false)
    expect(computeMonthlyLockInfo('2024-02-27').is_unlocked).toBe(true)

    // Meses pasados siempre están desbloqueados
    expect(isMonthUnlocked('2026-10', '2026-12-06')).toBe(true)
    expect(isMonthUnlocked('2026-12', '2026-12-06')).toBe(false)
  })

  it('2. Aplica Zero-Leak: solo actividades revealed entran al álbum mensual y oculta pendientes', async () => {
    const { userA, userB, coupleId } = await createPairedCouple('monthly-zl')
    const db = getDb(env.DATABASE_URL)
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')

    const [act] = await db
      .insert(dailyActivities)
      .values({
        coupleId,
        logicalDate,
        prompt: 'Foto y frase del mes',
        category: 'memories',
        tone: 'tender',
        occasion: 'daily',
        responseType: 'both',
        status: 'pending',
      })
      .returning()

    const photoA = await requestUploadAndPut(
      userA.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('photo-a-secret')
    )

    // Solo A responde -> actividad sigue 'pending'
    const subARes = await app.request(
      `/api/activities/${act!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: act!.id,
          content: 'Respuesta secreta de A',
          media_key: photoA.media_key,
        }),
      },
      env
    )
    expect(subARes.status).toBe(200)

    // B consulta álbum mensual mientras sigue pending -> no debe filtrarse nada de A
    const pendingListRes = await app.request(
      '/api/media/collages/monthly',
      { method: 'GET', headers: { Cookie: userB.cookie } },
      env
    )
    expect(pendingListRes.status).toBe(200)
    const pendingListData = (await pendingListRes.json()) as {
      items: Array<{ activities_count: number; photos: unknown[] }>
      current_month_lock: { month_key: string; is_unlocked: boolean }
    }
    expect(pendingListData.items).toHaveLength(0)
    expect(pendingListData.current_month_lock.month_key).toMatch(/^\d{4}-\d{2}$/)

    // Ahora B responde -> status pasa a 'revealed'
    const photoB = await requestUploadAndPut(
      userB.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('photo-b-secret')
    )
    const subBRes = await app.request(
      `/api/activities/${act!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: act!.id,
          content: 'Respuesta de B',
          media_key: photoB.media_key,
        }),
      },
      env
    )
    expect(subBRes.status).toBe(200)

    const revealedRes = await app.request(
      '/api/media/collages/monthly',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    expect(revealedRes.status).toBe(200)
    const revealedData = (await revealedRes.json()) as {
      items: Array<{
        couple_id: string
        activities_count: number
        photos_count: number
        photos: Array<{ media_key: string }>
      }>
    }
    expect(revealedData.items).toHaveLength(1)
    expect(revealedData.items[0]!.couple_id).toBe(coupleId)
    expect(revealedData.items[0]!.activities_count).toBe(1)
    expect(revealedData.items[0]!.photos_count).toBe(2)
  })

  it('3. Bloquea render mensual antes de los últimos 3 días, permite en ventana y aísla parejas', async () => {
    const couple1 = await createPairedCouple('monthly-lock-1')
    const couple2 = await createPairedCouple('monthly-lock-2')
    const db = getDb(env.DATABASE_URL)
    const signer = createMediaSigner(env)

    // Sembrar collage de diciembre 2026 para couple1 y un mes pasado (noviembre 2026)
    const [decCollage] = await db
      .insert(monthlyCollages)
      .values({
        coupleId: couple1.coupleId,
        monthKey: '2026-12',
        monthStartDate: '2026-12-01',
        monthEndDate: '2026-12-31',
        status: 'ready',
        activitiesCount: 5,
        photosCount: 3,
      })
      .returning()

    const [novCollage] = await db
      .insert(monthlyCollages)
      .values({
        coupleId: couple1.coupleId,
        monthKey: '2026-11',
        monthStartDate: '2026-11-01',
        monthEndDate: '2026-11-30',
        status: 'ready',
        activitiesCount: 8,
        photosCount: 6,
      })
      .returning()

    const collageUpload = await requestUploadAndPut(
      couple1.userA.cookie,
      'collage',
      'image/png',
      new TextEncoder().encode('monthly-png')
    )

    // A) Día 10 de diciembre -> debe rechazar sellado del mes actual (403)
    const serviceEarly = new MediaService(db, signer, () => new Date('2026-12-10T18:00:00Z'))
    await expect(
      serviceEarly.saveRenderedMonthlyCollage(couple1.userA.userId, decCollage!.id, {
        media_key: collageUpload.media_key,
      })
    ).rejects.toThrow(/últimos 3 días/i)

    // B) Mes pasado (noviembre 2026) sí está desbloqueado aunque sea 10 de diciembre
    const savedPast = await serviceEarly.saveRenderedMonthlyCollage(
      couple1.userA.userId,
      novCollage!.id,
      { media_key: collageUpload.media_key }
    )
    expect(savedPast.collage.status).toBe('rendered')
    expect(savedPast.collage.is_unlocked).toBe(true)

    // C) Día 29 de diciembre -> entra en ventana de últimos 3 días (29, 30, 31) -> éxito
    const serviceWindow = new MediaService(db, signer, () => new Date('2026-12-29T18:00:00Z'))
    const savedDec = await serviceWindow.saveRenderedMonthlyCollage(
      couple1.userA.userId,
      decCollage!.id,
      { media_key: collageUpload.media_key }
    )
    expect(savedDec.collage.status).toBe('rendered')
    expect(savedDec.collage.media_key).toBe(collageUpload.media_key)

    // D) Aislamiento entre parejas vía HTTP: couple2 no puede sellar el collage de couple1 -> 403
    const intruderUpload = await requestUploadAndPut(
      couple2.userA.cookie,
      'collage',
      'image/png',
      new TextEncoder().encode('intruder-monthly-png')
    )
    const intruderRes = await app.request(
      `/api/media/collages/monthly/${decCollage!.id}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple2.userA.cookie },
        body: JSON.stringify({ media_key: intruderUpload.media_key }),
      },
      env
    )
    expect(intruderRes.status).toBe(403)
  })
})
