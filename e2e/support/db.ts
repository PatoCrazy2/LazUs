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

export interface SeedNfcTagInput {
  tagIdentifier: string
  ownerUserId?: string | null
  coupleId?: string | null
}

export interface E2eNfcTagRow {
  id: string
  tagIdentifier: string
  ownerUserId: string | null
  coupleId: string | null
}

/**
 * Siembra una fila en `nfc_tags` (no reclamada si `ownerUserId` y `coupleId` son null,
 * o reclamada/emparejada si se especifican) dentro de `lazus_e2e`.
 */
export async function seedNfcTag(
  input: SeedNfcTagInput,
  databaseUrl: string = E2E_DATABASE_URL
): Promise<E2eNfcTagRow> {
  return await withE2eClient(async (client) => {
    const result = await client.query<{
      id: string
      tag_identifier: string
      owner_user_id: string | null
      couple_id: string | null
    }>(
      `
        INSERT INTO nfc_tags (tag_identifier, owner_user_id, couple_id)
        VALUES ($1, $2, $3)
        RETURNING id, tag_identifier, owner_user_id, couple_id
      `,
      [input.tagIdentifier, input.ownerUserId ?? null, input.coupleId ?? null]
    )

    const row = result.rows[0]
    return {
      id: row.id,
      tagIdentifier: row.tag_identifier,
      ownerUserId: row.owner_user_id,
      coupleId: row.couple_id,
    }
  }, databaseUrl)
}

/**
 * Consulta una pulsera NFC por su `tag_identifier` en `lazus_e2e`.
 */
export async function getNfcTagByIdentifier(
  tagIdentifier: string,
  databaseUrl: string = E2E_DATABASE_URL
): Promise<E2eNfcTagRow | null> {
  return await withE2eClient(async (client) => {
    const result = await client.query<{
      id: string
      tag_identifier: string
      owner_user_id: string | null
      couple_id: string | null
    }>(
      `
        SELECT id, tag_identifier, owner_user_id, couple_id
        FROM nfc_tags
        WHERE tag_identifier = $1
        LIMIT 1
      `,
      [tagIdentifier]
    )

    const row = result.rows[0]
    if (!row) return null
    return {
      id: row.id,
      tagIdentifier: row.tag_identifier,
      ownerUserId: row.owner_user_id,
      coupleId: row.couple_id,
    }
  }, databaseUrl)
}

export interface CountSubmissionsFilter {
  activityId?: string
  userId?: string
}

/**
 * Cuenta filas en `submissions` en `lazus_e2e`, opcionalmente filtrando por `activityId` y/o `userId`.
 */
export async function countSubmissions(
  filter: CountSubmissionsFilter = {},
  databaseUrl: string = E2E_DATABASE_URL
): Promise<number> {
  return await withE2eClient(async (client) => {
    const conditions: string[] = []
    const params: string[] = []

    if (filter.activityId) {
      params.push(filter.activityId)
      conditions.push(`activity_id = $${params.length}`)
    }
    if (filter.userId) {
      params.push(filter.userId)
      conditions.push(`user_id = $${params.length}`)
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const result = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM submissions ${whereClause}`,
      params
    )
    return Number.parseInt(result.rows[0]?.total ?? '0', 10)
  }, databaseUrl)
}

/**
 * Cuenta eventos de afecto registrados en `affection_events` para una pareja en `lazus_e2e`.
 */
export async function countAffectionEvents(
  coupleId: string,
  databaseUrl: string = E2E_DATABASE_URL
): Promise<number> {
  return await withE2eClient(async (client) => {
    const result = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM affection_events WHERE couple_id = $1`,
      [coupleId]
    )
    return Number.parseInt(result.rows[0]?.total ?? '0', 10)
  }, databaseUrl)
}
