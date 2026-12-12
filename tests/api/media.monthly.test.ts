import { beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../../server'
import { getDb } from '../../server/db'
import { dailyActivities, monthlyCollages, muralPhotos } from '../../server/db/schema'
import { eq } from 'drizzle-orm'
import { computeLogicalDateParts } from '../../server/features/activities/activities.service'
import {
  MediaService,
  computeMonthlyLockInfo,
  isMonthUnlocked,
  isMonthlyCollageUnlocked,
} from '../../server/features/media/media.service'
import { createMediaSigner, localDevMediaStore } from '../../server/features/media/r2.signer'
import type { CoupleEventPublisher } from '../../server/features/realtime/realtime.publisher'
import type { MuralPushNotifier } from '../../server/features/notifications/notifications.service'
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
  }, 20_000)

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

  it('3. Desbloquea render mensual libremente desde 2 fotos, bloquea con <2 y aísla parejas', async () => {
    const couple1 = await createPairedCouple('monthly-lock-1')
    const couple2 = await createPairedCouple('monthly-lock-2')
    const db = getDb(env.DATABASE_URL)
    const signer = createMediaSigner(env)

    expect(isMonthlyCollageUnlocked(0)).toBe(false)
    expect(isMonthlyCollageUnlocked(1)).toBe(false)
    expect(isMonthlyCollageUnlocked(2)).toBe(true)

    // Sembrar un mes con 1 foto (bloqueado) y un mes con 2 fotos (desbloqueado en cualquier día)
    const [singlePhotoCollage] = await db
      .insert(monthlyCollages)
      .values({
        coupleId: couple1.coupleId,
        monthKey: '2026-12',
        monthStartDate: '2026-12-01',
        monthEndDate: '2026-12-31',
        status: 'ready',
        activitiesCount: 1,
        photosCount: 1,
      })
      .returning()

    const [readyCollage] = await db
      .insert(monthlyCollages)
      .values({
        coupleId: couple1.coupleId,
        monthKey: '2026-11',
        monthStartDate: '2026-11-01',
        monthEndDate: '2026-11-30',
        status: 'ready',
        activitiesCount: 2,
        photosCount: 2,
      })
      .returning()

    const collageUpload = await requestUploadAndPut(
      couple1.userA.cookie,
      'collage',
      'image/png',
      new TextEncoder().encode('monthly-png')
    )

    // A) Menos de 2 fotos -> debe rechazar sellado (403)
    const serviceEarly = new MediaService(db, signer, () => new Date('2026-12-10T18:00:00Z'))
    await expect(
      serviceEarly.saveRenderedMonthlyCollage(couple1.userA.userId, singlePhotoCollage!.id, {
        media_key: collageUpload.media_key,
      })
    ).rejects.toThrow(/al menos 2 fotos/i)

    // B) Con 2 o más fotos -> desbloqueado incluso a mitad de mes (día 10)
    const savedReady = await serviceEarly.saveRenderedMonthlyCollage(
      couple1.userA.userId,
      readyCollage!.id,
      { media_key: collageUpload.media_key }
    )
    expect(savedReady.collage.status).toBe('rendered')
    expect(savedReady.collage.is_unlocked).toBe(true)
    expect(savedReady.collage.media_key).toBe(collageUpload.media_key)

    // C) Aislamiento entre parejas vía HTTP: couple2 no puede sellar el collage de couple1 -> 403
    const intruderUpload = await requestUploadAndPut(
      couple2.userA.cookie,
      'collage',
      'image/png',
      new TextEncoder().encode('intruder-monthly-png')
    )
    const intruderRes = await app.request(
      `/api/media/collages/monthly/${readyCollage!.id}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple2.userA.cookie },
        body: JSON.stringify({ media_key: intruderUpload.media_key }),
      },
      env
    )
    expect(intruderRes.status).toBe(403)
  })

  it('4. POST /api/media/mural-photos: idempotencia, fusión activity+mural, Zero-Leak, Realtime y Push no bloqueante', async () => {
    const { userA, userB, coupleId } = await createPairedCouple('mural-live')
    const outsider = await createPairedCouple('mural-outsider')
    const db = getDb(env.DATABASE_URL)
    const signer = createMediaSigner(env)

    // A) Subir foto espontánea vía HTTP con client_mutation_id y verificar replay idempotente
    const spontaneous1 = await requestUploadAndPut(
      userA.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('spontaneous-photo-1')
    )
    const mutationId = crypto.randomUUID()

    const firstRes = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: spontaneous1.media_key,
          caption: 'Café improvisado juntos',
          client_mutation_id: mutationId,
        }),
      },
      env
    )
    expect(firstRes.status).toBe(201)
    const firstData = (await firstRes.json()) as {
      status: string
      photo: { id: string; media_key: string; caption: string | null; month_key: string }
    }
    expect(firstData.status).toBe('success')
    expect(firstData.photo.media_key).toBe(spontaneous1.media_key)
    expect(firstData.photo.caption).toBe('Café improvisado juntos')

    // Replay con el mismo client_mutation_id -> mismo photo.id y sin duplicados en DB
    const replayRes = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: spontaneous1.media_key,
          caption: 'Café improvisado juntos',
          client_mutation_id: mutationId,
        }),
      },
      env
    )
    expect(replayRes.status).toBe(201)
    const replayData = (await replayRes.json()) as { photo: { id: string } }
    expect(replayData.photo.id).toBe(firstData.photo.id)

    const persistedRows = await db
      .select()
      .from(muralPhotos)
      .where(eq(muralPhotos.coupleId, coupleId))
    expect(persistedRows).toHaveLength(1)

    // B) Aislamiento: outsider no puede registrar una clave de coupleId -> 403
    const crossCoupleRes = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: outsider.userA.cookie },
        body: JSON.stringify({
          media_key: spontaneous1.media_key,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      env
    )
    expect(crossCoupleRes.status).toBe(403)

    // C) Emitir Realtime Zero-Leak (partner_only, sin media_key) y Push no bloqueante aunque Push falle
    const publishedPayloads: unknown[] = []
    const mockPublisher: CoupleEventPublisher = {
      publish: vi.fn(async (opts) => {
        publishedPayloads.push(opts)
        return true
      }),
    }
    const failingPushNotifier: MuralPushNotifier = {
      notifyPartnerMuralPhotoAdded: vi.fn(async () => {
        throw new Error('Simulated push outage')
      }),
    }

    const spontaneous2 = await requestUploadAndPut(
      userB.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('spontaneous-photo-2')
    )
    const serviceWithHooks = new MediaService(
      db,
      signer,
      () => new Date(),
      mockPublisher,
      async (task) => {
        await task.catch(() => undefined)
      },
      failingPushNotifier
    )

    const secondResult = await serviceWithHooks.createMuralPhoto(userB.userId, {
      media_key: spontaneous2.media_key,
      caption: 'Atardecer sin filtro',
      client_mutation_id: crypto.randomUUID(),
    })
    expect(secondResult.statusCode).toBe(201)
    expect(mockPublisher.publish).toHaveBeenCalledTimes(1)
    expect(failingPushNotifier.notifyPartnerMuralPhotoAdded).toHaveBeenCalledWith(
      coupleId,
      userB.userId,
      secondResult.body.photo.month_key
    )

    const publishedCall = publishedPayloads[0] as {
      audience: string
      excludeUserId: string
      event: Record<string, unknown>
    }
    expect(publishedCall.audience).toBe('partner_only')
    expect(publishedCall.excludeUserId).toBe(userB.userId)
    expect(publishedCall.event.type).toBe('mural_photo_added')
    expect(publishedCall.event.monthKey).toBe(secondResult.body.photo.month_key)
    expect('media_key' in publishedCall.event).toBe(false)
    expect('caption' in publishedCall.event).toBe(false)

    // D) El mural mensual ahora tiene 2 fotos espontáneas -> is_unlocked === true inmediatamente
    const listRes = await app.request(
      '/api/media/collages/monthly',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    expect(listRes.status).toBe(200)
    const listData = (await listRes.json()) as {
      items: Array<{
        is_unlocked: boolean
        photos_count: number
        photos: Array<{ source?: string; media_key: string; activity_id?: string | null }>
      }>
      current_month_lock: { is_unlocked: boolean }
    }
    expect(listData.items).toHaveLength(1)
    expect(listData.items[0]!.is_unlocked).toBe(true)
    expect(listData.current_month_lock.is_unlocked).toBe(true)
    expect(listData.items[0]!.photos_count).toBe(2)
    expect(listData.items[0]!.photos.every((p) => p.source === 'mural')).toBe(true)
    expect(listData.items[0]!.photos.every((p) => p.activity_id === null)).toBe(true)
  })

  it('5. Fusiona source activity + mural en el mismo mes, conserva >14 fotos sin truncar y bloquea secuestro de submission media_key', async () => {
    const { userA, userB, coupleId } = await createPairedCouple('mural-merge')
    const db = getDb(env.DATABASE_URL)
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')

    // 1. Crear actividad del mes y revelarla con 2 fotos (source: 'activity')
    const [act] = await db
      .insert(dailyActivities)
      .values({
        coupleId,
        logicalDate,
        prompt: 'Foto compartida del mes',
        category: 'memories',
        tone: 'tender',
        occasion: 'daily',
        responseType: 'both',
        status: 'pending',
      })
      .returning()

    const actPhotoA = await requestUploadAndPut(
      userA.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('act-photo-a')
    )
    const actPhotoB = await requestUploadAndPut(
      userB.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('act-photo-b')
    )

    await app.request(
      `/api/activities/${act!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: act!.id,
          content: 'De A',
          media_key: actPhotoA.media_key,
        }),
      },
      env
    )

    // Zero-Leak: B no puede registrar como foto espontánea una clave ya vinculada a una submission pendiente
    const hijackRes = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          media_key: actPhotoA.media_key,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      env
    )
    expect(hijackRes.status).toBe(403)

    // B completa la actividad -> status pasa a revealed
    await app.request(
      `/api/activities/${act!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: act!.id,
          content: 'De B',
          media_key: actPhotoB.media_key,
        }),
      },
      env
    )

    // 2. Insertar 14 fotos espontáneas (total 16 fotos en el mes: 2 activity + 14 mural)
    const monthKey = logicalDate.slice(0, 7)
    const baseTime = Date.now()
    await db.insert(muralPhotos).values(
      Array.from({ length: 14 }, (_, idx) => ({
        coupleId,
        userId: idx % 2 === 0 ? userA.userId : userB.userId,
        mediaKey: `couples/${coupleId}/photo/spontaneous-${idx + 1}.webp`,
        caption: `Espontánea ${idx + 1}`,
        logicalDate,
        monthKey,
        createdAt: new Date(baseTime + (idx + 1) * 1000),
      }))
    )

    // Como el seed anterior inserta directo en DB (sin pasar por createMuralPhoto), compilamos explícitamente
    const mediaService = new MediaService(db, createMediaSigner(env))
    await mediaService.compileMonthlyCollageForCouple(coupleId, 'America/Mexico_City')

    const listRes = await app.request(
      '/api/media/collages/monthly',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    expect(listRes.status).toBe(200)
    const listData = (await listRes.json()) as {
      items: Array<{
        photos_count: number
        photos: Array<{ source?: string; media_key: string }>
      }>
    }

    expect(listData.items).toHaveLength(1)
    expect(listData.items[0]!.photos_count).toBe(16)
    expect(listData.items[0]!.photos).toHaveLength(16)
    expect(listData.items[0]!.photos.filter((p) => p.source === 'activity')).toHaveLength(2)
    expect(listData.items[0]!.photos.filter((p) => p.source === 'mural')).toHaveLength(14)
  })

  it('6. GET /api/media/collages/monthly es solo lectura (no compila ni escribe en DB al leer)', async () => {
    const { userA, coupleId } = await createPairedCouple('monthly-readonly')
    const db = getDb(env.DATABASE_URL)
    const service = new MediaService(db, createMediaSigner(env))
    const compileSpy = vi.spyOn(service, 'compileMonthlyCollageForCouple')

    const result = await service.listMonthlyCollages(userA.userId)
    expect(result.items).toHaveLength(0)
    expect(compileSpy).not.toHaveBeenCalled()

    // Incluso si existe una fila sin compilar insertada manualmente, GET no escribe en monthly_collages
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')
    await db.insert(muralPhotos).values({
      coupleId,
      userId: userA.userId,
      mediaKey: `couples/${coupleId}/photo/raw-uncompiled.webp`,
      logicalDate,
      monthKey: logicalDate.slice(0, 7),
    })

    const res = await app.request(
      '/api/media/collages/monthly',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    expect(res.status).toBe(200)
    const rows = await db
      .select()
      .from(monthlyCollages)
      .where(eq(monthlyCollages.coupleId, coupleId))
    expect(rows).toHaveLength(0)
  })

  it('7. Validación servidor HEAD en R2 al registrar mural_photos: rechaza objeto inexistente (404), MIME inválido o tamaño inválido (400)', async () => {
    const { userA, coupleId } = await createPairedCouple('mural-head')
    const db = getDb(env.DATABASE_URL)

    // 1. Objeto nunca subido a R2 -> 404 y no inserta en DB
    const ghostKey = `couples/${coupleId}/photo/${crypto.randomUUID()}.webp`
    const missingRes = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: ghostKey,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      env
    )
    expect(missingRes.status).toBe(404)

    // 2. Objeto existente con MIME no permitido (ej. application/pdf) -> 400
    const badMimeKey = `couples/${coupleId}/photo/${crypto.randomUUID()}.webp`
    const fakeBucket = {
      async head(key: string) {
        if (key === badMimeKey) {
          return { size: 2048, httpMetadata: { contentType: 'application/pdf' } }
        }
        if (key.endsWith('empty.webp')) {
          return { size: 0, httpMetadata: { contentType: 'image/webp' } }
        }
        if (key.endsWith('valid.webp')) {
          return { size: 4096, httpMetadata: { contentType: 'image/webp' } }
        }
        return null
      },
    }
    const envWithBucket = {
      ...env,
      MEDIA_BUCKET: fakeBucket as unknown as R2Bucket,
    }

    const badMimeRes = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: badMimeKey,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      envWithBucket
    )
    expect(badMimeRes.status).toBe(400)

    // 3. Objeto con tamaño 0 -> 400
    const emptyRes = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: `couples/${coupleId}/photo/empty.webp`,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      envWithBucket
    )
    expect(emptyRes.status).toBe(400)

    // Ninguno de los inválidos se insertó en mural_photos
    const rowsBefore = await db
      .select()
      .from(muralPhotos)
      .where(eq(muralPhotos.coupleId, coupleId))
    expect(rowsBefore).toHaveLength(0)

    // 4. Objeto válido en MEDIA_BUCKET -> 201
    const okRes = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: `couples/${coupleId}/photo/valid.webp`,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      envWithBucket
    )
    expect(okRes.status).toBe(201)
  })

  it('8. Límite diario (D3): tope de 20 fotos espontáneas/día por pareja -> 429 con mensaje claro y replay idempotente permitido', async () => {
    const { userA, userB, coupleId } = await createPairedCouple('mural-limit')
    const db = getDb(env.DATABASE_URL)
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')
    const monthKey = logicalDate.slice(0, 7)

    // Sembrar 19 fotos espontáneas hoy + 5 fotos de otro día (no deben contar contra hoy)
    await db.insert(muralPhotos).values([
      ...Array.from({ length: 19 }, (_, idx) => ({
        coupleId,
        userId: idx % 2 === 0 ? userA.userId : userB.userId,
        mediaKey: `couples/${coupleId}/photo/today-${idx + 1}.webp`,
        logicalDate,
        monthKey,
      })),
      ...Array.from({ length: 5 }, (_, idx) => ({
        coupleId,
        userId: userA.userId,
        mediaKey: `couples/${coupleId}/photo/prev-${idx + 1}.webp`,
        logicalDate: '2026-01-01',
        monthKey: '2026-01',
      })),
    ])

    // La foto #20 del día debe pasar con 201
    const photo20 = await requestUploadAndPut(
      userA.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('photo-20-ok')
    )
    const mutation20 = crypto.randomUUID()
    const res20 = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: photo20.media_key,
          client_mutation_id: mutation20,
        }),
      },
      env
    )
    expect(res20.status).toBe(201)

    // Replay idempotente de la foto #20 sigue respondiendo 201 (no se bloquea con 429)
    const replay20 = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: photo20.media_key,
          client_mutation_id: mutation20,
        }),
      },
      env
    )
    expect(replay20.status).toBe(201)

    // La foto #21 (subida por la pareja B en el mismo día lógico) -> 429 con mensaje claro
    const photo21 = await requestUploadAndPut(
      userB.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('photo-21-blocked')
    )
    const res21 = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          media_key: photo21.media_key,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      env
    )
    expect(res21.status).toBe(429)
    const body21 = (await res21.json()) as { error: string }
    expect(body21.error).toMatch(/20 fotos espontáneas/i)
  })

  it('9. Cron de limpieza de huérfanas en R2: borra solo objetos >24h no referenciados y preserva fotos referenciadas o recientes', async () => {
    const { userA, coupleId } = await createPairedCouple('mural-orphans')
    const db = getDb(env.DATABASE_URL)
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')

    const referencedMuralKey = `couples/${coupleId}/photo/ref-mural.webp`
    const recentOrphanKey = `couples/${coupleId}/photo/recent-orphan.webp`
    const agedOrphanKey = `couples/${coupleId}/photo/aged-orphan.webp`

    await db.insert(muralPhotos).values({
      coupleId,
      userId: userA.userId,
      mediaKey: referencedMuralKey,
      logicalDate,
      monthKey: logicalDate.slice(0, 7),
    })

    const now = new Date('2026-12-12T04:00:00.000Z')
    const oldDate = new Date(now.getTime() - 48 * 60 * 60 * 1000)
    const recentDate = new Date(now.getTime() - 2 * 60 * 60 * 1000)

    const deletedKeys: string[] = []
    const fakeBucket = {
      async list() {
        return {
          objects: [
            { key: referencedMuralKey, uploaded: oldDate },
            { key: recentOrphanKey, uploaded: recentDate },
            { key: agedOrphanKey, uploaded: oldDate },
          ],
          truncated: false,
        }
      },
      async delete(keys: string | string[]) {
        if (Array.isArray(keys)) {
          deletedKeys.push(...keys)
        } else {
          deletedKeys.push(keys)
        }
      },
    }

    const service = new MediaService(db, createMediaSigner(env))
    const result = await service.cleanupOrphanedR2Objects(
      fakeBucket as unknown as Pick<R2Bucket, 'list' | 'delete'>,
      { now }
    )

    expect(result).toEqual({
      scanned: 3,
      candidates: 2,
      referenced: 1,
      deleted: 1,
    })
    expect(deletedKeys).toEqual([agedOrphanKey])
  })
})
