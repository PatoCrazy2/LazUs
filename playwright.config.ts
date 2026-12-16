import { defineConfig, devices } from '@playwright/test'
import { E2E_DATABASE_URL } from './e2e/support/db'

const E2E_BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:5180'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  globalSetup: './e2e/global-setup.ts',
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: E2E_BASE_URL,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
    locale: 'es-MX',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
      },
    },
    {
      name: 'webkit-iphone',
      use: {
        ...devices['iPhone 14'],
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
      },
    },
  ],
  webServer: {
    command: 'pnpm exec vite --port 5180 --strictPort',
    url: `${E2E_BASE_URL}/api/health/live`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: E2E_DATABASE_URL,
      DATABASE_URL: E2E_DATABASE_URL,
    },
  },
})
