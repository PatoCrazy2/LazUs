import { randomUUID } from 'node:crypto'
import {
  countAffectionEvents,
  E2E_DETERMINISTIC_PROMPT,
  getNfcTagByIdentifier,
  seedNfcTag,
} from './support/db'
import {
  createUser,
  DEFAULT_E2E_PASSWORD,
  E2E_BASE_URL,
  expect,
  test,
} from './support/fixtures'
import { installLeakSpy } from './support/leak-spy'

test.describe('Deep Link NFC /tap/:tagId — Enrutado puro sin Web NFC API', () => {
  test('sin sesión: redirige a /login?redirect=/tap/:tagId y tras iniciar sesión retoma el flujo del tag', async ({
    page,
    playwright,
  }) => {
    const tagId = `E2E-NFC-LOGIN-${randomUUID().slice(0, 8).toUpperCase()}`
    await seedNfcTag({ tagIdentifier: tagId })

    const api = await playwright.request.newContext({
      baseURL: E2E_BASE_URL,
      extraHTTPHeaders: { Origin: E2E_BASE_URL },
    })

    let userId: string
    try {
      const created = await createUser(api, {
        email: 'sofia.nfc@e2e.lazus.test',
        displayName: 'Sofía',
        password: DEFAULT_E2E_PASSWORD,
      })
      userId = created.user.id
    } finally {
      await api.dispose()
    }

    // 1. Visitar /tap/:tagId sin sesión redirige a /login conservando `redirect=/tap/:tagId`.
    await page.goto(`/tap/${tagId}`)
    await expect(page).toHaveURL(new RegExp(`/login\\?redirect=%2Ftap%2F${tagId}$`))

    // 2. Iniciar sesión por UI -> retoma `/tap/:tagId` -> al ser usuario sin pareja,
    //    delega a `/link/:tagId` y auto-reclama la pulsera.
    await page.getByPlaceholder('tu@correo.com').fill('sofia.nfc@e2e.lazus.test')
    await page.getByPlaceholder('Tu contraseña').fill(DEFAULT_E2E_PASSWORD)
    await page.getByRole('button', { name: 'Acceder' }).click()

    await expect(page).toHaveURL(new RegExp(`/link/${tagId}$`))
    const autoClaimScene = page.getByTestId('auto-claim-visor-scene')
    await expect(autoClaimScene).toBeVisible()
    await expect(autoClaimScene).toHaveAttribute('data-phase', 'linked')
    await expect(page.getByRole('heading', { level: 1, name: 'Vincula con tu pareja' })).toBeVisible()

    // Confirmar en PostgreSQL que el tag quedó reclamado por Sofía.
    await expect
      .poll(async () => (await getNfcTagByIdentifier(tagId))?.ownerUserId)
      .toBe(userId)
  })

  test('tag no reclamado + usuario sin pareja: delega a /link/:tagId y reclama la pulsera', async ({
    userA,
  }) => {
    const tagId = `E2E-NFC-VIRGIN-${randomUUID().slice(0, 8).toUpperCase()}`
    await seedNfcTag({ tagIdentifier: tagId })

    await userA.page.goto(`/tap/${tagId}`)

    await expect(userA.page).toHaveURL(new RegExp(`/link/${tagId}$`))
    const autoClaimScene = userA.page.getByTestId('auto-claim-visor-scene')
    await expect(autoClaimScene).toBeVisible()
    await expect(autoClaimScene).toHaveAttribute('data-phase', 'linked')
    await expect(autoClaimScene).toHaveAttribute('data-stage', 'ready')
    await expect(
      userA.page.getByRole('heading', { level: 1, name: 'Vincula con tu pareja' })
    ).toBeVisible()
    await expect(
      userA.page.getByRole('button', { name: 'Vincular con código' })
    ).toBeVisible()

    // Verificar en DB que `nfc_tags` quedó reclamado por Ana y sin `couple_id`.
    await expect
      .poll(async () => await getNfcTagByIdentifier(tagId))
      .toMatchObject({
        tagIdentifier: tagId,
        ownerUserId: userA.user.id,
        coupleId: null,
      })
  })

  test('tag de la propia pareja: abre actividad diaria (Caso 1) y tras responder envía toque de afecto (Caso 2)', async ({
    pairedCouple,
  }) => {
    const { userA, userB, coupleId, tagIdentifier } = pairedCouple

    const leakSpyB = installLeakSpy(userB.page)

    try {
      // Conectar a B en `/` para verificar la recepción realtime del toque de afecto en Caso 2.
      await userB.page.goto('/')
      await expect(userB.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()

      // Caso 1: A aún no responde hoy -> /tap/:tagId resuelve hacia la experiencia de inicio/actividad.
      await userA.page.goto(`/tap/${tagIdentifier}`)
      await expect(userA.page).toHaveURL(/\/(\?.*)?$/)
      await expect(userA.page.getByRole('heading', { level: 1, name: /Ana/ })).toBeVisible()
      await expect(userA.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()

      // Esperar presencia online en B antes de continuar.
      await leakSpyB.waitForWsEvent('partner_online')

      // A sella su respuesta de hoy.
      await userA.page
        .getByPlaceholder('Escribe tu respuesta aquí...')
        .fill('Respuesta antes del toque NFC')
      await userA.page.getByRole('button', { name: 'Sellar mi respuesta' }).click()
      await expect(userA.page.getByTestId('sealed-envelope')).toBeVisible()
      await leakSpyB.waitForWsEvent('partner_submission_completed')

      // Caso 2: A ya respondió y Beto aún no -> nuevo /tap/:tagId envía toque de afecto (`heart_tap`).
      expect(await countAffectionEvents(coupleId)).toBe(0)

      await userA.page.goto(`/tap/${tagIdentifier}`)
      await expect(userA.page).toHaveURL(/\/(\?.*)?$/)
      await expect(userA.page.getByTestId('sealed-envelope')).toBeVisible()

      await expect
        .poll(async () => await countAffectionEvents(coupleId), { timeout: 15_000 })
        .toBe(1)

      await leakSpyB.waitForWsEvent('affection_received')
    } finally {
      leakSpyB.dispose()
    }
  })

  test('tag de otra pareja: muestra estado ya vinculada (already_paired) sin filtrar datos de esa pareja', async ({
    pairedCouple,
    browser,
    playwright,
    baseURL,
    viewport,
    locale,
    serviceWorkers,
    reducedMotion,
  }) => {
    const { coupleId, tagIdentifier, userA, userB } = pairedCouple
    const resolvedBaseUrl = baseURL ?? E2E_BASE_URL

    // Crear un tercer usuario (Carla, sin pareja) en un contexto aislado.
    const apiC = await playwright.request.newContext({
      baseURL: resolvedBaseUrl,
      extraHTTPHeaders: { Origin: resolvedBaseUrl },
    })

    let contextC: Awaited<ReturnType<typeof browser.newContext>> | null = null
    try {
      await createUser(apiC, {
        email: 'carla.outsider@e2e.lazus.test',
        displayName: 'Carla',
        password: DEFAULT_E2E_PASSWORD,
      })
      const storageState = await apiC.storageState()
      contextC = await browser.newContext({
        baseURL: resolvedBaseUrl,
        viewport,
        locale,
        serviceWorkers,
        reducedMotion,
        storageState,
      })
      const pageC = await contextC.newPage()

      // Capturar la respuesta HTTP de `/api/couple/resolve/:identifier`.
      const resolveResponsePromise = pageC.waitForResponse(
        (res) =>
          res.url().includes(`/api/couple/resolve/${tagIdentifier}`) &&
          res.request().method() === 'GET'
      )

      await pageC.goto(`/tap/${tagIdentifier}`)

      const resolveResponse = await resolveResponsePromise
      expect(resolveResponse.status()).toBe(200)
      const resolveBodyText = await resolveResponse.text()
      const resolveJson = JSON.parse(resolveBodyText) as {
        state: string
        owner: unknown
      }
      expect(resolveJson.state).toBe('already_paired')
      expect(resolveJson.owner).toBeNull()

      // UI muestra pantalla de estado `already_paired` (no autorizado / pulsera en uso).
      await expect(pageC).toHaveURL(new RegExp(`/link/${tagIdentifier}$`))
      const statusScreen = pageC.getByTestId('link-status-screen')
      await expect(statusScreen).toBeVisible()
      await expect(statusScreen).toHaveAttribute('data-variant', 'already_paired')
      await expect(
        pageC.getByRole('heading', { level: 1, name: 'Pulsera ya vinculada' })
      ).toBeVisible()

      // Cero fuga de datos de la otra pareja ni en HTTP ni en DOM.
      const forbiddenTokens = [
        userA.user.displayName,
        userB.user.displayName,
        userA.user.id,
        userB.user.id,
        coupleId,
      ]
      const domText = (await pageC.locator('body').innerText()) ?? ''

      for (const token of forbiddenTokens) {
        expect(resolveBodyText).not.toContain(token)
        expect(domText).not.toContain(token)
      }
    } finally {
      if (contextC) await contextC.close()
      await apiC.dispose()
    }
  })
})
