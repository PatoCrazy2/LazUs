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
    testTimeout: 20000,
    projects: [
      {
        extends: true,
        test: {
          name: 'pure',
          include: [
            'tests/unit/**/*.test.ts',
            'tests/unit/**/*.test.tsx',
            'tests/frontend/**/*.test.ts',
            'tests/frontend/**/*.test.tsx',
          ],
          exclude: ['tests/unit/auth.cleanup.test.ts'],
          fileParallelism: true,
          isolate: false,
        },
      },
      {
        extends: true,
        test: {
          name: 'db',
          include: [
            'tests/api/**/*.test.ts',
            'tests/api/**/*.test.tsx',
            'tests/middleware/**/*.test.ts',
            'tests/middleware/**/*.test.tsx',
            'tests/unit/auth.cleanup.test.ts',
          ],
          fileParallelism: false,
          globalSetup: ['./tests/global-setup.ts'],
          env: { DATABASE_URL: TEST_DATABASE_URL },
        },
      },
    ],
  },
})
