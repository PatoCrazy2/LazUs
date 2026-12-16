import { E2E_DETERMINISTIC_PROMPT } from './support/db'
import {
  createUser,
  DEFAULT_E2E_PASSWORD,
  E2E_BASE_URL,
  expect,
  pairUsersByApi,
  test,
} from './support/fixtures'

test.describe('Humo E2E — Autenticación y arnés aislado', () => {
  test('registro por UI en /register aterriza en el onboarding post-auth', async ({ page }) => {
    await page.goto('/register')

    await page.getByPlaceholder('Tu nombre').fill('Camila')
    await page.getByPlaceholder('tu@correo.com').fill('camila@e2e.lazus.test')
    await page.getByPlaceholder('Crea una contraseña').fill(DEFAULT_E2E_PASSWORD)
    await page.getByRole('button', { name: 'Crear cuenta' }).click()

    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByText('Hola,')).toBeVisible()
    await expect(
      page.getByText('El espacio íntimo para los dos está listo. Solo falta conectar con tu pareja.')
    ).toBeVisible()
    await expect(page.getByText('Desliza para comenzar')).toBeVisible()
  })

  test('login por UI de un usuario creado por API muestra la pantalla principal', async ({
    page,
    playwright,
  }) => {
    const apiA = await playwright.request.newContext({
      baseURL: E2E_BASE_URL,
      extraHTTPHeaders: { Origin: E2E_BASE_URL },
    })
    const apiB = await playwright.request.newContext({
      baseURL: E2E_BASE_URL,
      extraHTTPHeaders: { Origin: E2E_BASE_URL },
    })

    try {
      await createUser(apiA, {
        email: 'sofia@e2e.lazus.test',
        displayName: 'Sofía',
        password: DEFAULT_E2E_PASSWORD,
      })
      await createUser(apiB, {
        email: 'mateo@e2e.lazus.test',
        displayName: 'Mateo',
        password: DEFAULT_E2E_PASSWORD,
      })
      await pairUsersByApi(apiA, apiB)
    } finally {
      await apiA.dispose()
      await apiB.dispose()
    }

    await page.goto('/login')
    await page.getByPlaceholder('tu@correo.com').fill('sofia@e2e.lazus.test')
    await page.getByPlaceholder('Tu contraseña').fill(DEFAULT_E2E_PASSWORD)
    await page.getByRole('button', { name: 'Acceder' }).click()

    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { level: 1, name: /Sofía/ })).toBeVisible()
    await expect(page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()
  })

  test('fixture pairedCouple autentica dos contextos aislados con el prompt determinista', async ({
    pairedCouple,
  }) => {
    const { userA, userB } = pairedCouple

    await Promise.all([userA.page.goto('/'), userB.page.goto('/')])

    await expect(userA.page.getByRole('heading', { level: 1, name: /Ana/ })).toBeVisible()
    await expect(userB.page.getByRole('heading', { level: 1, name: /Beto/ })).toBeVisible()
    await expect(userA.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()
    await expect(userB.page.getByText(E2E_DETERMINISTIC_PROMPT.prompt)).toBeVisible()
  })
})
