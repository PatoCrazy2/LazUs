import { sql } from 'drizzle-orm'
import { getDb, type DbClient } from '../../server/db'

export function getTestEnv() {
  return {
    DATABASE_URL:
      process.env.DATABASE_URL ||
      'postgresql://postgres:postgrespassword@127.0.0.1:5432/lazus_test',
    ENVIRONMENT: 'test',
    AUTH_SECRET: 'test_super_secret_auth_signing_key_min_32_bytes!',
    GOOGLE_CLIENT_ID: 'test-google-client-id',
    GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    RESEND_API_KEY: '',
    RESEND_FROM_EMAIL: 'LazUs <onboarding@resend.dev>',
    APP_BASE_URL: 'http://localhost:5173',
  }
}

/**
 * Limpia todas las tablas de autenticación y relaciones en PostgreSQL para aislamiento de pruebas.
 */
export async function truncateAuthTables(client?: DbClient) {
  const databaseUrl = getTestEnv().DATABASE_URL
  const dbName = new URL(databaseUrl).pathname.slice(1)
  if (!dbName.endsWith('_test')) {
    throw new Error(`TRUNCATE bloqueado: "${dbName}" no es una DB de test (*_test)`)
  }
  const db = client || getDb(databaseUrl)
  await db.execute(
    sql`TRUNCATE TABLE users, sessions, auth_tokens, login_attempts, couples, couple_members, nfc_tags, couple_invitations, daily_activities, submissions, affection_events, idempotency_keys, weekly_collages, monthly_collages, mural_photos, push_subscriptions, maintenance_jobs_state, couple_media_usage CASCADE;`
  )
}
