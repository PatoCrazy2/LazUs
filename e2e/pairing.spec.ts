import { E2E_DETERMINISTIC_PROMPT } from './support/db'
import { expect, test } from './support/fixtures'

test.describe('Emparejamiento por UI — Respaldo digital y sincronización realtime', () => {
  test('A genera código LZ-XXXX, B se vincula en /link/<código> y ambos ven el estado emparejado sin recargar', async ({
    userA,
    userB,
  }) => {
    // 1. A abre `/` y esperamos a que su WebSocket de sala de usuario (`user:<id>`) esté abierto
    //    para garantizar recepción en tiempo real del evento `couple_paired`.
    const wsAReady = userA.page.waitForEvent('websocket', (ws) =>
      ws.url().includes('/api/realtime/ws')
    )
    await userA.page.goto('/')
    const wsA = await wsAReady
    expect(wsA.isClosed()).toBe(false)

    // 2. A avanza desde el onboarding post-auth y genera su código digital LZ-XXXX por UI.
    await userA.page.getByRole('button', { name: 'Desliza para comenzar' }).click()
    await userA.page.getByRole('button', { name: 'Vincular con código' }).click()
    await userA.page.getByRole('button', { name: 'Crear enlace o código' }).click()

    const codeLocator = userA.page.getByTestId('generated-invite-code')
    await expect(codeLocator).toBeVisible()
    const inviteCode = (await codeLocator.textContent())?.trim() ?? ''
    expect(inviteCode).toMatch(/^LZ-[A-Z0-9]+$/)

    // 3. B navega a `/link/<código>`, ve el Ritual de Unión con Ana y confirma el emparejamiento.
    await userB.page.goto(`/link/${inviteCode}`)
    const ritualScreen = userB.page.getByTestId('pairing-ritual-screen')
    await expect(ritualScreen).toBeVisible()
    await expect(ritualScreen).toHaveAttribute('data-stage', 'ready')
    await expect(userB.page.getByText('Te vincularás con')).toBeVisible()
    await expect(userB.page.getByRole('heading', { level: 1, name: /Ana/ })).toBeVisible()

    await userB.page.getByRole('button', { name: 'Aceptar y vincularnos' }).click()

    // 4. B ve la celebración de unión y entra a su espacio compartido.
    const celebrationB = userB.page.getByTestId('pairing-success-scene')
    await expect(celebrationB).toBeVisible()
    await expect(userB.page.getByText('Ahora estás con')).toBeVisible()
    await userB.page.getByRole('button', { name: 'Ir a nuestro espacio' }).click()

    await expect(userB.page).toHaveURL(/\/$/)
    await expect(userB.page.getByRole('heading', { level: 1, name: /Beto/ })).toBeVisible()
    await expect(userB.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()

    // 5. A recibe el evento realtime `couple_paired` SIN recargar y ve el overlay de celebración.
    const overlayA = userA.page.getByTestId('couple-paired-celebration-overlay')
    await expect(overlayA.getByTestId('pairing-success-scene')).toBeVisible()
    await expect(overlayA.getByText('Ahora estás con')).toBeVisible()

    await overlayA.getByRole('button', { name: 'Ir a nuestro espacio' }).click()
    await expect(overlayA.getByTestId('pairing-success-scene')).toHaveCount(0)
    await expect(userA.page.getByRole('heading', { level: 1, name: /Ana/ })).toBeVisible()
    await expect(userA.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()
  })
})
