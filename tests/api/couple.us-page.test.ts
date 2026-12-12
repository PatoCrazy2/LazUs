import { beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '../../server/db'
import { affectionEvents, dailyActivities } from '../../server/db/schema'
import app from '../../server/index'
import { getTestEnv, truncateAuthTables } from '../helpers/db'

describe('Nosotros Screen APIs (Stats Zero-Leak, Aniversario y Perfil)', () => {
  const env = getTestEnv()
  const db = getDb(env.DATABASE_URL)

  beforeEach(async () => {
    await truncateAuthTables(db)
  })

  async function createUser(email: string, displayName: string) {
    const res = await app.request(
      '/api/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, displayName, password: 'Password123!' }),
      },
      env
    )
    const setCookie = res.headers.get('set-cookie') || ''
    const cookie = setCookie.split(';')[0]
    const data = (await res.json()) as { user: { id: string; displayName: string; email: string } }
    return { cookie, user: data.user }
  }

  async function pairUsers(cookieA: string, cookieB: string) {
    const inviteRes = await app.request(
      '/api/couple/invite-code',
      {
        method: 'POST',
        headers: { Cookie: cookieA },
      },
      env
    )
    const inviteData = (await inviteRes.json()) as { invitation_code: string }

    const pairRes = await app.request(
      '/api/couple/pair',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieB },
        body: JSON.stringify({
          identifier: inviteData.invitation_code,
          client_mutation_id: crypto.randomUUID(),
        }),
      },
      env
    )
    const pairData = (await pairRes.json()) as { couple_id: string }
    return pairData.couple_id
  }

  it('GET /api/couple/current devuelve stats Zero-Leak y latidos enviados/recibidos por usuario', async () => {
    const { cookie: cookieA, user: userA } = await createUser('emilio@example.com', 'Emilio')
    const { cookie: cookieB, user: userB } = await createUser('sofia@example.com', 'Sofía')
    const coupleId = await pairUsers(cookieA, cookieB)

    // 2 actividades reveladas + 1 pendiente (no debe contarse)
    await db.insert(dailyActivities).values([
      {
        coupleId,
        logicalDate: '2026-12-05',
        prompt: 'Pregunta 1',
        status: 'revealed',
        revealedAt: new Date(),
      },
      {
        coupleId,
        logicalDate: '2026-12-06',
        prompt: 'Pregunta 2',
        status: 'revealed',
        revealedAt: new Date(),
      },
      {
        coupleId,
        logicalDate: '2026-12-07',
        prompt: 'Pregunta pendiente secreta',
        status: 'pending',
      },
    ])

    // 3 latidos de Emilio y 1 latido de Sofía
    await db.insert(affectionEvents).values([
      { coupleId, senderUserId: userA.id, eventType: 'heart_tap' },
      { coupleId, senderUserId: userA.id, eventType: 'heart_tap' },
      { coupleId, senderUserId: userA.id, eventType: 'heart_tap' },
      { coupleId, senderUserId: userB.id, eventType: 'heart_tap' },
    ])

    const resA = await app.request('/api/couple/current', { headers: { Cookie: cookieA } }, env)
    expect(resA.status).toBe(200)
    const dataA = (await resA.json()) as {
      stats: {
        revealed_activities_count: number
        affections_sent_count: number
        affections_received_count: number
      }
    }
    expect(dataA.stats.revealed_activities_count).toBe(2)
    expect(dataA.stats.affections_sent_count).toBe(3)
    expect(dataA.stats.affections_received_count).toBe(1)

    const resB = await app.request('/api/couple/current', { headers: { Cookie: cookieB } }, env)
    expect(resB.status).toBe(200)
    const dataB = (await resB.json()) as typeof dataA
    expect(dataB.stats.revealed_activities_count).toBe(2)
    expect(dataB.stats.affections_sent_count).toBe(1)
    expect(dataB.stats.affections_received_count).toBe(3)
  })

  it('PATCH /api/couple/anniversary guarda, limpia, rechaza fechas futuras y requiere pareja activa', async () => {
    const { cookie: cookieA } = await createUser('emilio2@example.com', 'Emilio')
    const { cookie: cookieB } = await createUser('sofia2@example.com', 'Sofía')

    // Sin pareja -> 404
    const noCoupleRes = await app.request(
      '/api/couple/anniversary',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ anniversary_date: '2025-02-14' }),
      },
      env
    )
    expect(noCoupleRes.status).toBe(404)

    await pairUsers(cookieA, cookieB)

    // Fecha válida -> 200
    const saveRes = await app.request(
      '/api/couple/anniversary',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ anniversary_date: '2025-02-14' }),
      },
      env
    )
    expect(saveRes.status).toBe(200)
    const saveData = (await saveRes.json()) as { anniversary_date: string | null }
    expect(saveData.anniversary_date).toContain('2025-02-14')

    // Fecha futura -> 400
    const futureRes = await app.request(
      '/api/couple/anniversary',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ anniversary_date: '2099-01-01' }),
      },
      env
    )
    expect(futureRes.status).toBe(400)

    // Limpiar con null -> 200
    const clearRes = await app.request(
      '/api/couple/anniversary',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ anniversary_date: null }),
      },
      env
    )
    expect(clearRes.status).toBe(200)
    const clearData = (await clearRes.json()) as { anniversary_date: string | null }
    expect(clearData.anniversary_date).toBeNull()
  })

  it('PATCH /api/auth/profile actualiza displayName y valida sesión y longitud mínima', async () => {
    const unauthRes = await app.request(
      '/api/auth/profile',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'Nuevo Nombre' }),
      },
      env
    )
    expect(unauthRes.status).toBe(401)

    const { cookie } = await createUser('perfil@example.com', 'Emilio Original')

    const invalidRes = await app.request(
      '/api/auth/profile',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ displayName: 'A' }),
      },
      env
    )
    expect(invalidRes.status).toBe(400)

    const validRes = await app.request(
      '/api/auth/profile',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ displayName: 'Emilio Renovado' }),
      },
      env
    )
    expect(validRes.status).toBe(200)
    const data = (await validRes.json()) as { user: { displayName: string } }
    expect(data.user.displayName).toBe('Emilio Renovado')
  })
})
