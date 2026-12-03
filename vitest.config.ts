import { defineConfig } from 'vitest/config'

// DB aislada para tests: nunca apuntar a lazus_db (desarrollo), los tests hacen TRUNCATE.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://postgres:postgrespassword@127.0.0.1:5432/lazus_test'

process.env.DATABASE_URL = TEST_DATABASE_URL

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    testTimeout: 20000,
    fileParallelism: false,
    globalSetup: ['./tests/global-setup.ts'],
    env: { DATABASE_URL: TEST_DATABASE_URL },
  },
})
