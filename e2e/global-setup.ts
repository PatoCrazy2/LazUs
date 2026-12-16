import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'
import {
  assertE2eDatabaseUrl,
  E2E_DATABASE_URL,
  E2E_DETERMINISTIC_PROMPT,
  seedDeterministicPrompt,
  truncateAll,
} from './support/db'

/**
 * Aísla las pruebas E2E de `lazus_db` (dev) y `lazus_test` (Vitest):
 * 1. Verifica que la DB destino termine en `_e2e`.
 * 2. Crea `lazus_e2e` si no existe.
 * 3. Aplica las migraciones de Drizzle (`drizzle/migrations`).
 * 4. Siembra el catálogo mínimo determinista (`text_only`) y limpia tablas operacionales.
 */
export default async function globalSetup(): Promise<void> {
  const dbName = assertE2eDatabaseUrl(E2E_DATABASE_URL)

  const adminUrl = new URL(E2E_DATABASE_URL)
  adminUrl.pathname = '/postgres'
  const admin = new pg.Client({ connectionString: adminUrl.toString() })
  await admin.connect()
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName])
    if (exists.rowCount === 0) {
      await admin.query(`CREATE DATABASE "${dbName}"`)
    }
  } finally {
    await admin.end()
  }

  const pool = new pg.Pool({ connectionString: E2E_DATABASE_URL })
  try {
    await migrate(drizzle(pool), { migrationsFolder: './drizzle/migrations' })
  } finally {
    await pool.end()
  }

  await seedDeterministicPrompt(E2E_DATABASE_URL)
  await truncateAll(E2E_DATABASE_URL)

  console.info(
    `[e2e:global-setup] Ready database "${dbName}" with deterministic prompt "${E2E_DETERMINISTIC_PROMPT.slug}".`
  )
}
