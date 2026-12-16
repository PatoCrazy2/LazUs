import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { countSubmissions, E2E_DETERMINISTIC_PROMPT } from './support/db'
import { expect, test } from './support/fixtures'
import { installLeakSpy } from './support/leak-spy'

interface TodayActivityApiPayload {
  id: string
  status: 'pending' | 'revealed'
  partner_completed: boolean
}

interface LocalOutboxSnapshot {
  pendingActivityMutations: number
  activitySyncStatus: string | null
}

/**
 * Lee directamente el estado del Outbox y la actividad local en Dexie (`LazUsLocalDB`)
 * desde el navegador, sin depender de internals de React.
 */
async function readLocalOutboxSnapshot(
  page: Page,
  activityId: string
): Promise<LocalOutboxSnapshot> {
  return await page.evaluate(async (targetActivityId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('LazUsLocalDB')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('No se pudo abrir LazUsLocalDB'))
    })

    try {
      const tx = db.transaction(['outbox', 'activities'], 'readonly')
      const outboxReq = tx.objectStore('outbox').getAll()
      const activityReq = tx.objectStore('activities').get(targetActivityId)

      const [outboxItems, activityRow] = await Promise.all([
        new Promise<Array<{ mutation_type?: string; status?: string }>>((resolve, reject) => {
          outboxReq.onsuccess = () =>
            resolve(outboxReq.result as Array<{ mutation_type?: string; status?: string }>)
          outboxReq.onerror = () => reject(outboxReq.error)
        }),
        new Promise<{ syncStatus?: string } | undefined>((resolve, reject) => {
          activityReq.onsuccess = () => resolve(activityReq.result as { syncStatus?: string } | undefined)
          activityReq.onerror = () => reject(activityReq.error)
        }),
      ])

      const pendingActivityMutations = outboxItems.filter(
        (item) => item.mutation_type === 'SUBMIT_ACTIVITY' && item.status === 'pending'
      ).length

      return {
        pendingActivityMutations,
        activitySyncStatus: activityRow?.syncStatus ?? null,
      }
    } finally {
      db.close()
    }
  }, activityId)
}

test.describe('Outbox Offline -> Online — Sincronización real e idempotencia', () => {
  test('A responde sin red (optimista en Dexie), al reconectar sincroniza exactamente 1 submission y B recibe el aviso realtime', async ({
    pairedCouple,
  }) => {
    const { userA, userB } = pairedCouple
    const offlineAnswer = `E2E-OFFLINE-ANSWER-${randomUUID()}`

    const leakSpyA = installLeakSpy(userA.page)
    const leakSpyB = installLeakSpy(userB.page)

    try {
      // 1. A y B cargan `/` online con ambos sockets activos en la sala de pareja.
      await Promise.all([userA.page.goto('/'), userB.page.goto('/')])

      await expect(userA.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()
      await expect(userB.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()

      await Promise.all([
        leakSpyA.waitForWsEvent('partner_online'),
        leakSpyB.waitForWsEvent('partner_online'),
      ])

      const todayRes = await userB.api.get('/api/activities/today')
      expect(todayRes.status()).toBe(200)
      const todayData = (await todayRes.json()) as TodayActivityApiPayload
      expect(todayData.status).toBe('pending')
      const activityId = todayData.id

      expect(await countSubmissions({ activityId })).toBe(0)

      // 2. Desconectar a A y enviar la respuesta offline.
      await userA.context.setOffline(true)

      await userA.page.getByPlaceholder('Escribe tu respuesta aquí...').fill(offlineAnswer)
      await userA.page.getByRole('button', { name: 'Sellar mi respuesta' }).click()

      // UI optimista: A ve inmediatamente el sobre sellado en espera de Beto.
      await expect(userA.page.getByTestId('sealed-envelope')).toBeVisible()
      await expect(
        userA.page.getByRole('button', { name: 'El sobre se abrirá cuando Beto conteste' })
      ).toBeVisible()

      // Verificar estado pendiente local en Dexie (Outbox + syncStatus='pending_sync').
      await expect
        .poll(async () => await readLocalOutboxSnapshot(userA.page, activityId))
        .toEqual({
          pendingActivityMutations: 1,
          activitySyncStatus: 'pending_sync',
        })

      // Verificar en PostgreSQL (`lazus_e2e`) que TODAVÍA NO existe ninguna submission.
      expect(await countSubmissions({ activityId })).toBe(0)

      // 3. Reconectar a A -> el listener `online` dispara `activitiesStore.flushOutbox()`.
      await userA.context.setOffline(false)

      // Esperar sincronización en DB: exactamente 1 submission para la actividad (idempotencia).
      await expect
        .poll(async () => await countSubmissions({ activityId }), { timeout: 20_000 })
        .toBe(1)

      // Verificar que Dexie salió del estado pendiente (outbox vacío y actividad sincronizada).
      await expect
        .poll(async () => await readLocalOutboxSnapshot(userA.page, activityId), {
          timeout: 20_000,
        })
        .toEqual({
          pendingActivityMutations: 0,
          activitySyncStatus: 'synced',
        })

      // Confirmar que sigue habiendo exactamente 1 submission de A en DB (sin duplicados).
      expect(await countSubmissions({ activityId, userId: userA.user.id })).toBe(1)
      expect(await countSubmissions({ activityId })).toBe(1)

      // 4. B recibe el aviso realtime sin recargar y Zero-Leak se mantiene intacto.
      await leakSpyB.waitForWsEvent('partner_submission_completed', 20_000)
      await expect(
        userB.page.getByText(/Ana ya respondió\. Responde tú para abrir el sobre juntos\./)
      ).toBeVisible()
      await expect(userB.page.getByText(offlineAnswer)).toHaveCount(0)
      await leakSpyB.assertNoLeak(offlineAnswer)
    } finally {
      // Asegurar que el contexto de A vuelva a online antes del teardown del fixture.
      await userA.context.setOffline(false).catch(() => undefined)
      leakSpyA.dispose()
      leakSpyB.dispose()
    }
  })
})
