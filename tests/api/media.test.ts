import { beforeEach, describe, expect, it } from 'vitest'
import { app } from '../../server'
import { getDb } from '../../server/db'
import { dailyActivities, monthlyCollages } from '../../server/db/schema'
import { computeLogicalDateParts } from '../../server/features/activities/activities.service'
import { UPLOAD_URL_RATE_LIMIT_MAX_ATTEMPTS } from '../../server/features/media/media.service'
import { localDevMediaStore } from '../../server/features/media/r2.signer'
import { consumeRateLimit } from '../../server/lib/rate-limit'
import {
  MAX_BATCH_VIEW_URLS,
  MAX_COLLAGE_SIZE_BYTES,
  UPLOAD_URL_TTL_SECONDS,
  VIEW_URL_TTL_SECONDS,
} from '../../shared'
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
    method: 'PUT'
    headers: Record<string, string>
    expires_in: number
  }
  expect(data.method).toBe('PUT')
  expect(data.expires_in).toBeLessThanOrEqual(UPLOAD_URL_TTL_SECONDS)

  // Subida directa al destino prefirmado (en test: /api/media/dev-object)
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

describe('Feature Media - Hito 6 (R2 Direct Upload, Zero-Leak View & Weekly Collage)', () => {
  beforeEach(async () => {
    await truncateAuthTables()
    localDevMediaStore.clear()
  })

  it('1. Rechaza con 403 a usuarios sin pareja activa y valida MIME/tamaño con 400', async () => {
    const solo = await registerUser('solo-media@example.com', 'Solo')

    const resUpload = await app.request(
      '/api/media/upload-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: solo.cookie },
        body: JSON.stringify({
          kind: 'photo',
          content_type: 'image/webp',
          size_bytes: 120_000,
        }),
      },
      env
    )
    expect(resUpload.status).toBe(403)

    const { userA } = await createPairedCouple('val')
    const badMimeRes = await app.request(
      '/api/media/upload-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          kind: 'photo',
          content_type: 'application/x-msdownload',
          size_bytes: 1024,
        }),
      },
      env
    )
    expect(badMimeRes.status).toBe(400)
  })

  it('2. INVARIANTE ZERO-LEAK EN MEDIA: bloquea view-url de la pareja antes de revealed (403) y desbloquea tras revelar (200)', async () => {
    const { userA, userB, coupleId } = await createPairedCouple('zeroleak')
    const db = getDb(env.DATABASE_URL)
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')

    const [activity] = await db
      .insert(dailyActivities)
      .values({
        coupleId,
        logicalDate,
        prompt: 'Comparte una foto de tu café de hoy',
        category: 'daily_checkin',
        tone: 'light',
        occasion: 'daily',
        responseType: 'photo_only',
        status: 'pending',
      })
      .returning()

    const photoABytes = new TextEncoder().encode('fake-webp-photo-a')
    const uploadA = await requestUploadAndPut(userA.cookie, 'photo', 'image/webp', photoABytes)
    expect(uploadA.media_key.startsWith(`couples/${coupleId}/photo/`)).toBe(true)

    // A sella su respuesta con foto
    const submitARes = await app.request(
      `/api/activities/${activity!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: activity!.id,
          media_key: uploadA.media_key,
          payload: { type: 'photo', mime_type: 'image/webp', width: 1920, height: 1080 },
        }),
      },
      env
    )
    expect(submitARes.status).toBe(200)

    // A SÍ puede ver su propia foto antes del reveal
    const viewOwnRes = await app.request(
      '/api/media/view-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: uploadA.media_key }),
      },
      env
    )
    expect(viewOwnRes.status).toBe(200)
    const viewOwnData = (await viewOwnRes.json()) as { view_url: string; expires_in: number }
    expect(viewOwnData.expires_in).toBeLessThanOrEqual(VIEW_URL_TTL_SECONDS)

    // ZERO-LEAK: B NO puede pedir view-url de la foto de A mientras la actividad siga pending
    const leakAttemptRes = await app.request(
      '/api/media/view-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({ media_key: uploadA.media_key }),
      },
      env
    )
    expect(leakAttemptRes.status).toBe(403)

    // B sube su propia foto y sella -> desbloqueo atómico a revealed
    const photoBBytes = new TextEncoder().encode('fake-webp-photo-b')
    const uploadB = await requestUploadAndPut(userB.cookie, 'photo', 'image/webp', photoBBytes)

    const submitBRes = await app.request(
      `/api/activities/${activity!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: activity!.id,
          media_key: uploadB.media_key,
        }),
      },
      env
    )
    expect(submitBRes.status).toBe(200)
    const submitBData = (await submitBRes.json()) as { activity_status: string }
    expect(submitBData.activity_status).toBe('revealed')

    // Ahora B SÍ puede obtener view-url de la foto de A y descargar los bytes reales
    const viewAfterRevealRes = await app.request(
      '/api/media/view-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
        body: JSON.stringify({ media_key: uploadA.media_key }),
      },
      env
    )
    expect(viewAfterRevealRes.status).toBe(200)
    const viewData = (await viewAfterRevealRes.json()) as { view_url: string; expires_in: number }
    expect(viewData.expires_in).toBeLessThanOrEqual(VIEW_URL_TTL_SECONDS)

    const parsedGet = new URL(viewData.view_url)
    const getObjRes = await app.request(`${parsedGet.pathname}${parsedGet.search}`, { method: 'GET' }, env)
    expect(getObjRes.status).toBe(200)
    expect(await getObjRes.text()).toBe('fake-webp-photo-a')
  })

  it('3. Aislamiento estricto entre parejas (403 en view-url y en inyección de media_key ajena)', async () => {
    const couple1 = await createPairedCouple('iso1')
    const couple2 = await createPairedCouple('iso2')
    const db = getDb(env.DATABASE_URL)
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')

    const upload1 = await requestUploadAndPut(
      couple1.userA.cookie,
      'voice',
      'audio/webm',
      new TextEncoder().encode('voice-note-couple-1')
    )

    // Couple 2 intenta leer media_key de Couple 1 -> 403
    const crossViewRes = await app.request(
      '/api/media/view-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple2.userA.cookie },
        body: JSON.stringify({ media_key: upload1.media_key }),
      },
      env
    )
    expect(crossViewRes.status).toBe(403)

    // Couple 2 intenta inyectar el media_key de Couple 1 en su propia actividad voice -> 403
    const [act2] = await db
      .insert(dailyActivities)
      .values({
        coupleId: couple2.coupleId,
        logicalDate,
        prompt: 'Envía una nota de voz de buenas noches',
        category: 'romance',
        tone: 'tender',
        occasion: 'daily',
        responseType: 'voice',
        status: 'pending',
      })
      .returning()

    const injectRes = await app.request(
      `/api/activities/${act2!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple2.userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: act2!.id,
          media_key: upload1.media_key,
          payload: { type: 'voice', duration_sec: 12, mime_type: 'audio/webm' },
        }),
      },
      env
    )
    expect(injectRes.status).toBe(403)
  })

  it('4. Collage Semanal Híbrido: compila highlights revelados y persiste renderizado en R2 para ambos', async () => {
    const { userA, userB, coupleId } = await createPairedCouple('collage')
    const coupleOther = await createPairedCouple('other-col')
    const db = getDb(env.DATABASE_URL)
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')

    // Sin actividades reveladas -> lista vacía
    const emptyRes = await app.request(
      '/api/media/collages',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    expect(emptyRes.status).toBe(200)
    expect(((await emptyRes.json()) as { items: unknown[] }).items).toHaveLength(0)

    // Crear actividad 'both' (foto + texto) y completarla por ambos
    const [act] = await db
      .insert(dailyActivities)
      .values({
        coupleId,
        logicalDate,
        prompt: 'Foto y frase de nuestro momento favorito',
        category: 'memories',
        tone: 'tender',
        occasion: 'daily',
        responseType: 'both',
        status: 'pending',
      })
      .returning()

    const upA = await requestUploadAndPut(
      userA.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('img-a')
    )
    const upB = await requestUploadAndPut(
      userB.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('img-b')
    )

    await app.request(
      `/api/activities/${act!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: act!.id,
          content: 'Atardecer increíble',
          media_key: upA.media_key,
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
          content: 'Me encantó ese café',
          media_key: upB.media_key,
        }),
      },
      env
    )

    // GET /api/media/collages compila la semana en estado 'ready'
    const listRes = await app.request(
      '/api/media/collages',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    expect(listRes.status).toBe(200)
    const listData = (await listRes.json()) as {
      items: Array<{
        id: string
        status: string
        media_key: string | null
        activities_count: number
        highlights: Array<{ my_content: string | null; partner_content: string | null }>
      }>
    }
    expect(listData.items).toHaveLength(1)
    expect(listData.items[0]!.status).toBe('ready')
    expect(listData.items[0]!.activities_count).toBe(1)
    expect(listData.items[0]!.highlights[0]!.my_content).toBe('Atardecer increíble')
    expect(listData.items[0]!.highlights[0]!.partner_content).toBe('Me encantó ese café')

    const collageId = listData.items[0]!.id

    // Subir PNG renderizado 1080x1920 y sellarlo con POST /api/media/collages/:id/render
    const collageUpload = await requestUploadAndPut(
      userA.cookie,
      'collage',
      'image/png',
      new TextEncoder().encode('png-collage-1080x1920')
    )

    const renderRes = await app.request(
      `/api/media/collages/${collageId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: collageUpload.media_key }),
      },
      env
    )
    expect(renderRes.status).toBe(200)
    const renderData = (await renderRes.json()) as {
      status: string
      collage: { status: string; media_key: string }
    }
    expect(renderData.collage.status).toBe('rendered')
    expect(renderData.collage.media_key).toBe(collageUpload.media_key)

    // Partner B ve el collage ya renderizado y puede pedir view-url
    const listBRes = await app.request(
      '/api/media/collages',
      { method: 'GET', headers: { Cookie: userB.cookie } },
      env
    )
    const listBData = (await listBRes.json()) as { items: Array<{ status: string; media_key: string }> }
    expect(listBData.items[0]!.status).toBe('rendered')
    expect(listBData.items[0]!.media_key).toBe(collageUpload.media_key)

    // Otra pareja no puede sobrescribir el collage -> 403
    const otherUpload = await requestUploadAndPut(
      coupleOther.userA.cookie,
      'collage',
      'image/png',
      new TextEncoder().encode('intruder-png')
    )
    const intruderRes = await app.request(
      `/api/media/collages/${collageId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: coupleOther.userA.cookie },
        body: JSON.stringify({ media_key: otherUpload.media_key }),
      },
      env
    )
    expect(intruderRes.status).toBe(403)
  })

  it('5. LocalDevMediaSigner usa el origen de cada petición (PC vs túnel móvil) y persiste vía binding R2 local', async () => {
    const { userA, userB } = await createPairedCouple('dev-origins')

    // Fake R2Bucket persistente que simula el binding MEDIA_BUCKET de Wrangler en disco
    const backingDisk = new Map<string, { bytes: Uint8Array; contentType: string }>()
    const fakeMediaBucket = {
      async put(key: string, value: ArrayBuffer | ArrayBufferView | string, opts?: { httpMetadata?: { contentType?: string } }) {
        const bytes =
          typeof value === 'string'
            ? new TextEncoder().encode(value)
            : value instanceof ArrayBuffer
              ? new Uint8Array(value)
              : new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        backingDisk.set(key, {
          bytes,
          contentType: opts?.httpMetadata?.contentType || 'application/octet-stream',
        })
        return null
      },
      async get(key: string) {
        const entry = backingDisk.get(key)
        if (!entry) return null
        return {
          body: new Uint8Array(entry.bytes),
          httpMetadata: { contentType: entry.contentType },
        }
      },
      async head(key: string) {
        const entry = backingDisk.get(key)
        if (!entry) return null
        return {
          size: entry.bytes.byteLength,
          httpMetadata: { contentType: entry.contentType },
        }
      },
    }

    const envWithBucket = {
      ...env,
      APP_BASE_URL: 'http://localhost:5173',
      MEDIA_BUCKET: fakeMediaBucket as unknown as R2Bucket,
    }

    // Usuario A sube desde PC (http://localhost:5173)
    const uploadUrlRes = await app.request(
      'http://localhost:5173/api/media/upload-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          kind: 'photo',
          content_type: 'image/webp',
          size_bytes: 24,
        }),
      },
      envWithBucket
    )
    expect(uploadUrlRes.status).toBe(200)
    const uploadData = (await uploadUrlRes.json()) as {
      media_key: string
      upload_url: string
      headers: Record<string, string>
    }
    expect(new URL(uploadData.upload_url).origin).toBe('http://localhost:5173')

    const parsedPut = new URL(uploadData.upload_url)
    const putRes = await app.request(
      `http://localhost:5173${parsedPut.pathname}${parsedPut.search}`,
      {
        method: 'PUT',
        headers: uploadData.headers,
        body: new TextEncoder().encode('persisted-in-r2-binding!'),
      },
      envWithBucket
    )
    expect(putRes.status).toBe(200)

    // Registrar la foto en el mural para cumplir el requisito de clave persistida en BD (M3)
    const registerMuralRes = await app.request(
      'http://localhost:5173/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          media_key: uploadData.media_key,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      envWithBucket
    )
    expect(registerMuralRes.status).toBe(201)

    // Simular reinicio de memoria en proceso: el mapa en RAM se vacía, pero MEDIA_BUCKET conserva el objeto
    localDevMediaStore.clear()
    expect(backingDisk.has(uploadData.media_key)).toBe(true)

    // Usuario B consulta view-url desde túnel móvil (https://movil.ngrok-free.app)
    const viewUrlRes = await app.request(
      'http://localhost:5173/api/media/view-url',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: userB.cookie,
          'X-Forwarded-Proto': 'https',
          'X-Forwarded-Host': 'movil.ngrok-free.app',
        },
        body: JSON.stringify({ media_key: uploadData.media_key }),
      },
      envWithBucket
    )
    expect(viewUrlRes.status).toBe(200)
    const viewData = (await viewUrlRes.json()) as { view_url: string }
    const parsedGet = new URL(viewData.view_url)
    expect(parsedGet.origin).toBe('https://movil.ngrok-free.app')

    // Usuario B descarga la foto desde su propio origen y recibe el binario desde MEDIA_BUCKET
    const getRes = await app.request(
      `https://movil.ngrok-free.app${parsedGet.pathname}${parsedGet.search}`,
      { method: 'GET' },
      envWithBucket
    )
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get('content-type')).toBe('image/webp')
    expect(await getRes.text()).toBe('persisted-in-r2-binding!')
  })

  it('6. Firma por lotes POST /api/media/view-urls: Zero-Leak por clave, aislamiento entre parejas y tope de lote', async () => {
    const couple1 = await createPairedCouple('batch-1')
    const couple2 = await createPairedCouple('batch-2')
    const db = getDb(env.DATABASE_URL)
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')

    const [act] = await db
      .insert(dailyActivities)
      .values({
        coupleId: couple1.coupleId,
        logicalDate,
        prompt: 'Foto en lote',
        category: 'memories',
        tone: 'light',
        occasion: 'daily',
        responseType: 'photo_only',
        status: 'pending',
      })
      .returning()

    const upA = await requestUploadAndPut(
      couple1.userA.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('batch-photo-a')
    )
    const upMural = await requestUploadAndPut(
      couple1.userA.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('batch-mural-1')
    )
    const upOther = await requestUploadAndPut(
      couple2.userA.cookie,
      'photo',
      'image/webp',
      new TextEncoder().encode('batch-other-couple')
    )

    // Registrar mural photo de couple1 y submission pendiente de A
    const muralRes = await app.request(
      '/api/media/mural-photos',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple1.userA.cookie },
        body: JSON.stringify({
          media_key: upMural.media_key,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      env
    )
    expect(muralRes.status).toBe(201)

    await app.request(
      `/api/activities/${act!.id}/submissions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple1.userA.cookie },
        body: JSON.stringify({
          client_mutation_id: crypto.randomUUID(),
          activity_id: act!.id,
          media_key: upA.media_key,
        }),
      },
      env
    )

    // A puede firmar en lote su propia submission pendiente + foto del mural (con deduplicación)
    const batchOwnRes = await app.request(
      '/api/media/view-urls',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple1.userA.cookie },
        body: JSON.stringify({
          media_keys: [upA.media_key, upMural.media_key, upMural.media_key],
        }),
      },
      env
    )
    expect(batchOwnRes.status).toBe(200)
    const batchOwnData = (await batchOwnRes.json()) as {
      items: Array<{ media_key: string; view_url: string; expires_in: number }>
    }
    expect(batchOwnData.items).toHaveLength(2)
    expect(batchOwnData.items.map((i) => i.media_key)).toEqual([upA.media_key, upMural.media_key])

    // ZERO-LEAK: B NO puede pedir un lote que incluya la foto pendiente de A -> 403 fail-closed
    const batchLeakRes = await app.request(
      '/api/media/view-urls',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple1.userB.cookie },
        body: JSON.stringify({
          media_keys: [upMural.media_key, upA.media_key],
        }),
      },
      env
    )
    expect(batchLeakRes.status).toBe(403)

    // AISLAMIENTO: incluir una clave de otra pareja rechaza todo el lote con 403
    const batchCrossRes = await app.request(
      '/api/media/view-urls',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple1.userA.cookie },
        body: JSON.stringify({
          media_keys: [upMural.media_key, upOther.media_key],
        }),
      },
      env
    )
    expect(batchCrossRes.status).toBe(403)

    // LÍMITE DE TAMAÑO: > MAX_BATCH_VIEW_URLS o vacío -> 400
    const tooManyKeys = Array.from(
      { length: MAX_BATCH_VIEW_URLS + 1 },
      (_, idx) => `couples/${couple1.coupleId}/photo/k-${idx}.webp`
    )
    const oversizedRes = await app.request(
      '/api/media/view-urls',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple1.userA.cookie },
        body: JSON.stringify({ media_keys: tooManyKeys }),
      },
      env
    )
    expect(oversizedRes.status).toBe(400)

    const emptyBatchRes = await app.request(
      '/api/media/view-urls',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple1.userA.cookie },
        body: JSON.stringify({ media_keys: [] }),
      },
      env
    )
    expect(emptyBatchRes.status).toBe(400)
  })

  it('7. Producción fail-closed: /api/media/dev-object responde 404 y /api/assets/segmentation/:file exige auth + caché inmutable', async () => {
    const { userA } = await createPairedCouple('prod-sec')

    const prodEnv = {
      ...env,
      ENVIRONMENT: 'production',
    }

    const devPutProd = await app.request(
      '/api/media/dev-object?key=couples/c1/photo/a.webp&op=put&exp=9999999999&sig=deadbeef',
      { method: 'PUT', body: new Uint8Array([1, 2, 3]) },
      prodEnv
    )
    expect(devPutProd.status).toBe(404)

    const devGetProd = await app.request(
      '/api/media/dev-object?key=couples/c1/photo/a.webp&op=get&exp=9999999999&sig=deadbeef',
      { method: 'GET' },
      prodEnv
    )
    expect(devGetProd.status).toBe(404)

    // Ruta de modelo de segmentación: sin sesión -> 401
    const unauthSegRes = await app.request(
      '/api/assets/segmentation/resources.json',
      { method: 'GET' },
      env
    )
    expect(unauthSegRes.status).toBe(401)

    // Nombre inválido / path traversal -> 400
    const badNameSegRes = await app.request(
      '/api/assets/segmentation/..evil.json',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    expect(badNameSegRes.status).toBe(400)

    // Con sesión y binding MEDIA_BUCKET: sirve desde R2 privado con Cache-Control inmutable
    const fakeSegBucket = {
      async get(key: string) {
        if (key !== 'assets/segmentation/resources.json') return null
        return {
          body: new TextEncoder().encode('{"ok":true}'),
          httpMetadata: { contentType: 'application/json' },
        }
      },
    }
    const segEnv = {
      ...env,
      MEDIA_BUCKET: fakeSegBucket as unknown as R2Bucket,
    }

    const okSegRes = await app.request(
      '/api/assets/segmentation/resources.json',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      segEnv
    )
    expect(okSegRes.status).toBe(200)
    expect(okSegRes.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
    expect(okSegRes.headers.get('content-type')).toContain('application/json')
    expect(await okSegRes.text()).toBe('{"ok":true}')

    const missingSegRes = await app.request(
      '/api/assets/segmentation/missing-chunk.bin',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      segEnv
    )
    expect(missingSegRes.status).toBe(404)
  })

  it('8. Blindaje Content-Length en /dev-object: rechaza tamaño distinto (400) y manipulación de cl (403)', async () => {
    const { userA } = await createPairedCouple('dev-cl')

    const declaredBytes = new TextEncoder().encode('exact-16-bytes!!')
    expect(declaredBytes.byteLength).toBe(16)

    const uploadUrlRes = await app.request(
      '/api/media/upload-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({
          kind: 'photo',
          content_type: 'image/webp',
          size_bytes: declaredBytes.byteLength,
        }),
      },
      env
    )
    expect(uploadUrlRes.status).toBe(200)
    const uploadData = (await uploadUrlRes.json()) as {
      media_key: string
      upload_url: string
      headers: Record<string, string>
    }
    expect('Content-Length' in uploadData.headers).toBe(false)

    const parsed = new URL(uploadData.upload_url)
    expect(parsed.searchParams.get('cl')).toBe('16')

    // A) Subir payload más grande que lo declarado -> 400
    const oversizedPut = await app.request(
      `${parsed.pathname}${parsed.search}`,
      {
        method: 'PUT',
        headers: uploadData.headers,
        body: new TextEncoder().encode('this-payload-is-much-larger-than-16-bytes'),
      },
      env
    )
    expect(oversizedPut.status).toBe(400)
    expect(localDevMediaStore.get(uploadData.media_key)).toBeUndefined()

    // B) Subir payload más pequeño -> 400
    const undersizedPut = await app.request(
      `${parsed.pathname}${parsed.search}`,
      {
        method: 'PUT',
        headers: uploadData.headers,
        body: new TextEncoder().encode('short'),
      },
      env
    )
    expect(undersizedPut.status).toBe(400)

    // C) Alterar o quitar el query param `cl` -> 403 (firma HMAC inválida)
    const tamperedUrl = new URL(uploadData.upload_url)
    tamperedUrl.searchParams.set('cl', '5')
    const tamperedPut = await app.request(
      `${tamperedUrl.pathname}${tamperedUrl.search}`,
      {
        method: 'PUT',
        headers: uploadData.headers,
        body: new TextEncoder().encode('short'),
      },
      env
    )
    expect(tamperedPut.status).toBe(403)

    const strippedUrl = new URL(uploadData.upload_url)
    strippedUrl.searchParams.delete('cl')
    const strippedPut = await app.request(
      `${strippedUrl.pathname}${strippedUrl.search}`,
      {
        method: 'PUT',
        headers: uploadData.headers,
        body: declaredBytes,
      },
      env
    )
    expect(strippedPut.status).toBe(403)

    // D) Subir exactamente los 16 bytes declarados -> 200
    const okPut = await app.request(
      `${parsed.pathname}${parsed.search}`,
      {
        method: 'PUT',
        headers: uploadData.headers,
        body: declaredBytes,
      },
      env
    )
    expect(okPut.status).toBe(200)
    expect(localDevMediaStore.get(uploadData.media_key)?.body.byteLength).toBe(16)
  })

  it('9. Rate limit en POST /api/media/upload-url (40/15min por pareja): devuelve 429 + Retry-After y aísla parejas', async () => {
    const couple1 = await createPairedCouple('rl-c1')
    const couple2 = await createPairedCouple('rl-c2')
    const db = getDb(env.DATABASE_URL)

    // Verificar ventana y reinicio del rate limiter compartido con fechas deterministas
    const t0 = new Date('2026-12-01T12:00:00.000Z')
    const r1 = await consumeRateLimit(db, {
      identifier: 'test:rl:window',
      maxAttempts: 2,
      windowSeconds: 60,
      lockoutSeconds: 120,
      now: t0,
    })
    expect(r1).toEqual({ allowed: true, remaining: 1 })

    const r2 = await consumeRateLimit(db, {
      identifier: 'test:rl:window',
      maxAttempts: 2,
      windowSeconds: 60,
      lockoutSeconds: 120,
      now: new Date(t0.getTime() + 10_000),
    })
    expect(r2).toEqual({ allowed: true, remaining: 0 })

    const r3 = await consumeRateLimit(db, {
      identifier: 'test:rl:window',
      maxAttempts: 2,
      windowSeconds: 60,
      lockoutSeconds: 120,
      now: new Date(t0.getTime() + 20_000),
    })
    expect(r3.allowed).toBe(false)
    expect(r3.retryAfterSeconds).toBe(110)

    // Tras expirar el bloqueo (10s + 120s = 130s), vuelve a permitir
    const r4 = await consumeRateLimit(db, {
      identifier: 'test:rl:window',
      maxAttempts: 2,
      windowSeconds: 60,
      lockoutSeconds: 120,
      now: new Date(t0.getTime() + 131_000),
    })
    expect(r4).toEqual({ allowed: true, remaining: 1 })

    // Endpoint real: consumir exactamente UPLOAD_URL_RATE_LIMIT_MAX_ATTEMPTS solicitudes entre A y B de couple1
    for (let i = 0; i < UPLOAD_URL_RATE_LIMIT_MAX_ATTEMPTS; i++) {
      const cookie = i % 2 === 0 ? couple1.userA.cookie : couple1.userB.cookie
      const res = await app.request(
        '/api/media/upload-url',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({
            kind: 'photo',
            content_type: 'image/webp',
            size_bytes: 1024,
          }),
        },
        env
      )
      expect(res.status).toBe(200)
    }

    // Solicitud #41 para couple1 -> 429 con Retry-After > 0
    const blockedRes = await app.request(
      '/api/media/upload-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple1.userA.cookie },
        body: JSON.stringify({
          kind: 'photo',
          content_type: 'image/webp',
          size_bytes: 1024,
        }),
      },
      env
    )
    expect(blockedRes.status).toBe(429)
    const retryAfter = Number(blockedRes.headers.get('retry-after'))
    expect(Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 900).toBe(true)

    // Otra pareja (couple2) no resulta afectada -> 200
    const otherCoupleRes = await app.request(
      '/api/media/upload-url',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: couple2.userA.cookie },
        body: JSON.stringify({
          kind: 'photo',
          content_type: 'image/webp',
          size_bytes: 1024,
        }),
      },
      env
    )
    expect(otherCoupleRes.status).toBe(200)
  })

  it('10. Verificación HEAD en R2 al sellar collages semanal y mensual: rechaza inexistente (404), MIME inválido o tamaño inválido (400)', async () => {
    const { userA, userB, coupleId } = await createPairedCouple('collage-head')
    const db = getDb(env.DATABASE_URL)
    const { logicalDate } = computeLogicalDateParts('America/Mexico_City')

    // Crear actividad revelada para generar collage semanal
    const [act] = await db
      .insert(dailyActivities)
      .values({
        coupleId,
        logicalDate,
        prompt: 'Momento semanal para validar HEAD',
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
          content: 'Respuesta A',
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
          content: 'Respuesta B',
        }),
      },
      env
    )

    const listWeekly = await app.request(
      '/api/media/collages',
      { method: 'GET', headers: { Cookie: userA.cookie } },
      env
    )
    const weeklyData = (await listWeekly.json()) as { items: Array<{ id: string }> }
    const weeklyId = weeklyData.items[0]!.id

    // Sembrar collage mensual desbloqueado (>= 2 fotos)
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
    const monthlyId = monthlyRow!.id

    // 1) Clave inexistente en R2 -> 404 en ambos endpoints
    const ghostCollageKey = `couples/${coupleId}/collage/ghost.png`
    const missingWeeklyRes = await app.request(
      `/api/media/collages/${weeklyId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: ghostCollageKey }),
      },
      env
    )
    expect(missingWeeklyRes.status).toBe(404)

    const missingMonthlyRes = await app.request(
      `/api/media/collages/monthly/${monthlyId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: ghostCollageKey }),
      },
      env
    )
    expect(missingMonthlyRes.status).toBe(404)

    // 2) Fake R2Bucket para validar MIME inválido (400), tamaño > MAX_COLLAGE_SIZE_BYTES (400) y objeto válido (200)
    const badMimeKey = `couples/${coupleId}/collage/bad-mime.png`
    const hugeKey = `couples/${coupleId}/collage/too-big.png`
    const validKey = `couples/${coupleId}/collage/valid.png`

    const fakeBucket = {
      async head(key: string) {
        if (key === badMimeKey) {
          return { size: 4096, httpMetadata: { contentType: 'text/html' } }
        }
        if (key === hugeKey) {
          return {
            size: MAX_COLLAGE_SIZE_BYTES + 1,
            httpMetadata: { contentType: 'image/png' },
          }
        }
        if (key === validKey) {
          return { size: 65_536, httpMetadata: { contentType: 'image/png' } }
        }
        return null
      },
    }
    const envWithBucket = {
      ...env,
      MEDIA_BUCKET: fakeBucket as unknown as R2Bucket,
    }

    const badMimeWeekly = await app.request(
      `/api/media/collages/${weeklyId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: badMimeKey }),
      },
      envWithBucket
    )
    expect(badMimeWeekly.status).toBe(400)

    const hugeMonthly = await app.request(
      `/api/media/collages/monthly/${monthlyId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: hugeKey }),
      },
      envWithBucket
    )
    expect(hugeMonthly.status).toBe(400)

    const validWeekly = await app.request(
      `/api/media/collages/${weeklyId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: validKey }),
      },
      envWithBucket
    )
    expect(validWeekly.status).toBe(200)

    const validMonthly = await app.request(
      `/api/media/collages/monthly/${monthlyId}/render`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ media_key: validKey }),
      },
      envWithBucket
    )
    expect(validMonthly.status).toBe(200)
  })
})
