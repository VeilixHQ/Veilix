import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/navigateur',
  workers: 1,
  timeout: 40_000,
  reporter: [['list']],
  expect: { timeout: 7_000 },
  use: { screenshot: 'only-on-failure' },
})
