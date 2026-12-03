import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'

/**
 * Aísla los tests de la DB de desarrollo (lazus_db): crea `lazus_test` si no existe
 * y aplica las migraciones de Drizzle antes de ejecutar la suite.
 */
export default async function setup() {
  const testUrl = process.env.DATABASE_URL
  if (!testUrl) throw new Error('DATABASE_URL no definida para los tests')

  const url = new URL(testUrl)
  const dbName = url.pathname.slice(1)
  if (!dbName.endsWith('_test')) {
    throw new Error(`Los tests solo pueden correr contra una DB *_test (recibido: ${dbName})`)
  }

  const adminUrl = new URL(testUrl)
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

  const pool = new pg.Pool({ connectionString: testUrl })
  try {
    await migrate(drizzle(pool), { migrationsFolder: './drizzle/migrations' })
  } finally {
    await pool.end()
  }
}
