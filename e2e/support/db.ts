import pg from 'pg'

export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ||
  'postgresql://postgres:postgrespassword@127.0.0.1:5432/lazus_e2e'

/**
 * Catálogo mínimo determinista para pruebas E2E:
 * Un único prompt activo de tipo `text_only` sin `special_date` garantiza que
 * `ActivitiesRepository.selectNextPromptForCouple` seleccione siempre esta pregunta
 * en cualquier día del año (incluidos viernes/domingo y fechas especiales), sin lógica
 * condicional de test en el servidor.
 */
export const E2E_DETERMINISTIC_PROMPT = {
  slug: 'gtk-first-impression',
  prompt: '¿Qué fue lo primero que pensaste de mí cuando nos conocimos?',
  category: 'getting_to_know',
  tone: 'tender',
  occasion: 'daily',
  intensity: 1,
  responseType: 'text_only',
  promptConfig: null,
  specialDate: null,
  isActive: true,
} as const

/**
 * Guarda obligatoria: impide ejecutar DDL, seed o TRUNCATE fuera de una DB `*_e2e`.
 */
export function assertE2eDatabaseUrl(databaseUrl: string = E2E_DATABASE_URL): string {
  const parsed = new URL(databaseUrl)
  const dbName = parsed.pathname.replace(/^\//, '')
  if (!dbName || !dbName.endsWith('_e2e') || !/^[a-zA-Z0-9_]+$/.test(dbName)) {
    throw new Error(
      `Operación E2E bloqueada: la base de datos debe terminar en "_e2e" (recibido: "${dbName || '<vacío>'}")`
    )
  }
  return dbName
}

export async function withE2eClient<T>(
  fn: (client: pg.Client) => Promise<T>,
  databaseUrl: string = E2E_DATABASE_URL
): Promise<T> {
  assertE2eDatabaseUrl(databaseUrl)
  const client = new pg.Client({ connectionString: databaseUrl })
  await client.connect()
  try {
    return await fn(client)
  } finally {
    await client.end()
  }
}

/**
 * Limpia todas las tablas operacionales y de rate-limit en `lazus_e2e` entre tests.
 * Conserva `activity_prompts` para mantener el catálogo determinista sembrado en global-setup.
 */
export async function truncateAll(databaseUrl: string = E2E_DATABASE_URL): Promise<void> {
  await withE2eClient(async (client) => {
    await client.query(`
      TRUNCATE TABLE
        users,
        sessions,
        auth_tokens,
        login_attempts,
        couples,
        couple_members,
        nfc_tags,
        couple_invitations,
        daily_activities,
        submissions,
        affection_events,
        idempotency_keys,
        weekly_collages,
        monthly_collages,
        mural_photos,
        push_subscriptions,
        maintenance_jobs_state,
        couple_media_usage
      CASCADE;
    `)
  }, databaseUrl)
}

/**
 * Reemplaza `activity_prompts` en `lazus_e2e` con el único prompt `text_only` determinista.
 */
export async function seedDeterministicPrompt(
  databaseUrl: string = E2E_DATABASE_URL
): Promise<void> {
  await withE2eClient(async (client) => {
    await client.query('BEGIN')
    try {
      await client.query('TRUNCATE TABLE activity_prompts CASCADE')
      await client.query(
        `
          INSERT INTO activity_prompts (
            slug,
            prompt,
            category,
            tone,
            occasion,
            intensity,
            response_type,
            prompt_config,
            special_date,
            is_active
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        `,
        [
          E2E_DETERMINISTIC_PROMPT.slug,
          E2E_DETERMINISTIC_PROMPT.prompt,
          E2E_DETERMINISTIC_PROMPT.category,
          E2E_DETERMINISTIC_PROMPT.tone,
          E2E_DETERMINISTIC_PROMPT.occasion,
          E2E_DETERMINISTIC_PROMPT.intensity,
          E2E_DETERMINISTIC_PROMPT.responseType,
          E2E_DETERMINISTIC_PROMPT.promptConfig,
          E2E_DETERMINISTIC_PROMPT.specialDate,
          E2E_DETERMINISTIC_PROMPT.isActive,
        ]
      )
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    }
  }, databaseUrl)
}
