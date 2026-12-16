import { randomUUID } from 'node:crypto'
import { E2E_DETERMINISTIC_PROMPT } from './support/db'
import { expect, test } from './support/fixtures'
import { installLeakSpy } from './support/leak-spy'

interface TodayActivityApiPayload {
  id: string
  status: 'pending' | 'revealed'
  partner_completed: boolean
  my_submission?: { content?: string | null } | null
  partner_submission?: { content?: string | null } | null
}

test.describe('Blind Reveal Zero-Leak — Dos navegadores en tiempo real', () => {
  test('la respuesta de A nunca se filtra en DOM, HTTP ni WebSocket de B antes de que B responda, y ambos revelan sin recargar', async ({
    pairedCouple,
  }) => {
    const { userA, userB } = pairedCouple
    const secretA = `E2E-SECRET-A-${randomUUID()}`
    const secretB = `E2E-SECRET-B-${randomUUID()}`

    // 1. Instalar espía Zero-Leak en B (y monitoreo WS en A) ANTES de abrir `/`.
    const leakSpyA = installLeakSpy(userA.page)
    const leakSpyB = installLeakSpy(userB.page)

    try {
      await Promise.all([userA.page.goto('/'), userB.page.goto('/')])

      await expect(userA.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()
      await expect(userB.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()

      // Esperar a que ambos sockets de la sala de pareja estén activos (DO emite `partner_online`).
      await Promise.all([
        leakSpyA.waitForWsEvent('partner_online'),
        leakSpyB.waitForWsEvent('partner_online'),
      ])

      // Obtener el `activityId` actual vía API de B (en estado pendiente, antes de responder).
      const todayResBefore = await userB.api.get('/api/activities/today')
      expect(todayResBefore.status()).toBe(200)
      const todayBefore = (await todayResBefore.json()) as TodayActivityApiPayload
      expect(todayBefore.status).toBe('pending')
      const activityId = todayBefore.id

      // 2. A escribe su respuesta secreta y sella el sobre.
      await userA.page.getByPlaceholder('Escribe tu respuesta aquí...').fill(secretA)
      await userA.page.getByRole('button', { name: 'Sellar mi respuesta' }).click()

      // A pasa a sobre sellado en espera de Beto.
      await expect(userA.page.getByTestId('sealed-envelope')).toBeVisible()
      await expect(
        userA.page.getByRole('button', { name: 'El sobre se abrirá cuando Beto conteste' })
      ).toBeVisible()

      // 3. B recibe en tiempo real `partner_submission_completed` (sin recargar) y ve el aviso de espera.
      await leakSpyB.waitForWsEvent('partner_submission_completed')
      await expect(
        userB.page.getByText(/Ana ya respondió\. Responde tú para abrir el sobre juntos\./)
      ).toBeVisible()

      // 4. ASSERTS ZERO-LEAK EN B (antes de que B responda):
      // 4a. El texto secreto de A no aparece en el DOM de B.
      await expect(userB.page.getByText(secretA)).toHaveCount(0)

      // 4b. Verificar que el espía efectivamente capturó la respuesta de `/api/activities/today`
      //     posterior a la entrega de A (`partner_completed: true`) y que NINGÚN cuerpo HTTP
      //     ni frame WS contiene `secretA`.
      await leakSpyB.flush()
      expect(
        leakSpyB.httpResponses.some(
          (r) =>
            r.url.includes('/api/activities/today') &&
            r.status === 200 &&
            r.body.includes('"partner_completed":true')
        )
      ).toBe(true)
      expect(leakSpyB.wsFrames.length).toBeGreaterThan(0)
      await leakSpyB.assertNoLeak(secretA)

      // 4c. Llamada directa a `GET /api/activities/:id/results` con sesión de B debe ser 403 sin fuga.
      const blockedResultsRes = await userB.api.get(`/api/activities/${activityId}/results`)
      expect(blockedResultsRes.status()).toBe(403)
      const blockedResultsBody = await blockedResultsRes.text()
      expect(blockedResultsBody).not.toContain(secretA)

      // 5. B envía su propia respuesta secreta.
      await userB.page.getByPlaceholder('Escribe tu respuesta aquí...').fill(secretB)
      await userB.page.getByRole('button', { name: 'Sellar mi respuesta' }).click()

      // 6. ASSERTS DE REVEAL EN AMBOS CONTEXTS SIN RECARGAR:
      // Ambos reciben `activity_ready_to_reveal` por WebSocket y su sobre pasa a `ready_to_open`.
      await Promise.all([
        leakSpyA.waitForWsEvent('activity_ready_to_reveal'),
        leakSpyB.waitForWsEvent('activity_ready_to_reveal'),
      ])

      const openSealA = userA.page.getByRole('button', {
        name: 'Tocar el sello para abrir el sobre y revelar respuestas',
      })
      const openSealB = userB.page.getByRole('button', {
        name: 'Tocar el sello para abrir el sobre y revelar respuestas',
      })
      await expect(openSealA).toBeVisible()
      await expect(openSealB).toBeVisible()

      // En iOS/WebKit (no standalone), sellar puede abrir el modal educativo de Web Push sobre el sobre.
      for (const page of [userA.page, userB.page]) {
        const closePushModal = page.getByRole('button', { name: 'Cerrar ajustes de avisos' })
        if (await closePushModal.isVisible()) {
          await closePushModal.click()
          await expect(closePushModal).toHaveCount(0)
        }
      }

      // Ambos abren el sobre y ven las dos respuestas reveladas.
      await Promise.all([openSealA.click(), openSealB.click()])

      await expect(userA.page.getByText('Sobre abierto · Respuestas reveladas')).toBeVisible()
      await expect(userA.page.getByText(secretA)).toBeVisible()
      await expect(userA.page.getByText(secretB)).toBeVisible()

      await expect(userB.page.getByText('Sobre abierto · Respuestas reveladas')).toBeVisible()
      await expect(userB.page.getByText(secretA)).toBeVisible()
      await expect(userB.page.getByText(secretB)).toBeVisible()

      // 7. Ahora `GET /api/activities/:id/results` con sesión de B responde 200 con ambas respuestas.
      const revealedResultsRes = await userB.api.get(`/api/activities/${activityId}/results`)
      expect(revealedResultsRes.status()).toBe(200)
      const revealedResults = (await revealedResultsRes.json()) as TodayActivityApiPayload
      expect(revealedResults.status).toBe('revealed')
      expect(revealedResults.my_submission?.content).toBe(secretB)
      expect(revealedResults.partner_submission?.content).toBe(secretA)
    } finally {
      leakSpyA.dispose()
      leakSpyB.dispose()
    }
  })
})
