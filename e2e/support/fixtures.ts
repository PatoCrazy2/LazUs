import { randomUUID } from 'node:crypto'
import {
  test as base,
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test'
import { truncateAll } from './db'

export const E2E_BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:5180'
export const DEFAULT_E2E_PASSWORD = 'Password123!'

export interface CreateUserInput {
  email: string
  displayName: string
  password?: string
}

export interface E2eUser {
  id: string
  email: string
  displayName: string
}

export interface CreatedUserResult {
  user: E2eUser
  password: string
  cookieHeader: string
}

export interface AuthenticatedActor {
  user: E2eUser
  password: string
  context: BrowserContext
  page: Page
  api: APIRequestContext
}

export interface PairedCoupleFixture {
  userA: AuthenticatedActor
  userB: AuthenticatedActor
  coupleId: string
  tagIdentifier: string
}

interface RegisterResponseBody {
  user: {
    id: string
    email: string
    displayName: string
  }
}

interface PairResponseBody {
  status: string
  couple_id: string
}

/**
 * Registra un usuario real vía `POST /api/auth/register` enviando cabecera `Origin` loopback.
 * Al ejecutarse sobre un `APIRequestContext` dedicado, el cookie jar de ese contexto conserva
 * la sesión `lazus_session` (HttpOnly) lista para exportar vía `storageState()`.
 */
export async function createUser(
  api: APIRequestContext,
  input: CreateUserInput
): Promise<CreatedUserResult> {
  const password = input.password ?? DEFAULT_E2E_PASSWORD
  const response = await api.post('/api/auth/register', {
    headers: {
      Origin: E2E_BASE_URL,
    },
    data: {
      email: input.email,
      displayName: input.displayName,
      password,
    },
  })

  if (response.status() !== 201) {
    const bodyText = await response.text()
    throw new Error(
      `POST /api/auth/register falló con ${response.status()} para ${input.email}: ${bodyText}`
    )
  }

  const body = (await response.json()) as RegisterResponseBody
  const setCookieHeader = response.headers()['set-cookie'] ?? ''
  const cookieHeader = setCookieHeader.split(';')[0] ?? ''

  return {
    user: {
      id: body.user.id,
      email: body.user.email,
      displayName: body.user.displayName,
    },
    password,
    cookieHeader,
  }
}

/**
 * Empareja dos usuarios ya autenticados vía API (`claim-tag` + `pair`) para preparar
 * estado inicial rápido en specs que no prueban el flujo visual de emparejamiento.
 */
export async function pairUsersByApi(
  apiA: APIRequestContext,
  apiB: APIRequestContext,
  tagIdentifier: string = `E2E-TAG-${randomUUID().slice(0, 8).toUpperCase()}`
): Promise<{ coupleId: string; tagIdentifier: string }> {
  const claimResponse = await apiA.post('/api/couple/claim-tag', {
    headers: {
      Origin: E2E_BASE_URL,
    },
    data: {
      tag_identifier: tagIdentifier,
    },
  })

  if (claimResponse.status() !== 200) {
    const bodyText = await claimResponse.text()
    throw new Error(`POST /api/couple/claim-tag falló con ${claimResponse.status()}: ${bodyText}`)
  }

  const pairResponse = await apiB.post('/api/couple/pair', {
    headers: {
      Origin: E2E_BASE_URL,
    },
    data: {
      identifier: tagIdentifier,
      client_mutation_id: randomUUID(),
    },
  })

  if (pairResponse.status() !== 200) {
    const bodyText = await pairResponse.text()
    throw new Error(`POST /api/couple/pair falló con ${pairResponse.status()}: ${bodyText}`)
  }

  const body = (await pairResponse.json()) as PairResponseBody
  return {
    coupleId: body.couple_id,
    tagIdentifier,
  }
}

async function createAuthenticatedActor(params: {
  browser: Browser
  requestFactory: typeof import('@playwright/test').request
  input: CreateUserInput
  contextOptions: BrowserContextOptions
}): Promise<AuthenticatedActor> {
  const { browser, requestFactory, input, contextOptions } = params
  const resolvedBaseUrl = contextOptions.baseURL ?? E2E_BASE_URL

  const api = await requestFactory.newContext({
    baseURL: resolvedBaseUrl,
    extraHTTPHeaders: {
      Origin: resolvedBaseUrl,
    },
  })

  try {
    const created = await createUser(api, input)
    const storageState = await api.storageState()
    const context = await browser.newContext({
      ...contextOptions,
      storageState,
    })
    const page = await context.newPage()

    return {
      user: created.user,
      password: created.password,
      context,
      page,
      api,
    }
  } catch (error) {
    await api.dispose()
    throw error
  }
}

interface E2eFixtures {
  cleanDb: void
  userA: AuthenticatedActor
  userB: AuthenticatedActor
  pairedCouple: PairedCoupleFixture
}

export const test = base.extend<E2eFixtures>({
  /**
   * Fixture automático: limpia `lazus_e2e` ANTES de construir cualquier fixture dependiente
   * (`userA`, `userB`, `pairedCouple`) y antes del cuerpo de cada test.
   */
  cleanDb: [
    async ({ baseURL: _baseURL }, provide) => {
      await truncateAll()
      await provide()
    },
    { auto: true },
  ],

  userA: async (
    {
      cleanDb: _cleanDb,
      browser,
      playwright,
      baseURL,
      viewport,
      locale,
      serviceWorkers,
      reducedMotion,
      userAgent,
      isMobile,
      hasTouch,
      deviceScaleFactor,
    },
    provide
  ) => {
    const actor = await createAuthenticatedActor({
      browser,
      requestFactory: playwright.request,
      input: {
        email: 'ana@e2e.lazus.test',
        displayName: 'Ana',
      },
      contextOptions: {
        baseURL,
        viewport,
        locale,
        serviceWorkers,
        reducedMotion,
        userAgent,
        isMobile,
        hasTouch,
        deviceScaleFactor,
      },
    })

    try {
      await provide(actor)
    } finally {
      await actor.context.close()
      await actor.api.dispose()
    }
  },

  userB: async (
    {
      cleanDb: _cleanDb,
      browser,
      playwright,
      baseURL,
      viewport,
      locale,
      serviceWorkers,
      reducedMotion,
      userAgent,
      isMobile,
      hasTouch,
      deviceScaleFactor,
    },
    provide
  ) => {
    const actor = await createAuthenticatedActor({
      browser,
      requestFactory: playwright.request,
      input: {
        email: 'beto@e2e.lazus.test',
        displayName: 'Beto',
      },
      contextOptions: {
        baseURL,
        viewport,
        locale,
        serviceWorkers,
        reducedMotion,
        userAgent,
        isMobile,
        hasTouch,
        deviceScaleFactor,
      },
    })

    try {
      await provide(actor)
    } finally {
      await actor.context.close()
      await actor.api.dispose()
    }
  },

  pairedCouple: async ({ userA, userB }, provide) => {
    const { coupleId, tagIdentifier } = await pairUsersByApi(userA.api, userB.api)
    await provide({
      userA,
      userB,
      coupleId,
      tagIdentifier,
    })
  },
})

export { expect }
