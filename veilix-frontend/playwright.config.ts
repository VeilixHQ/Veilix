import { defineConfig, devices } from '@playwright/test'

const PORT = Number(process.env.PORT_E2E ?? 3100)
const CI = Boolean(process.env.CI)
const OTHER_ENGINES = /(home|access|dashboard|robustesse|mineurs|navigation|pricing|settings)\.spec\.ts$/

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  expect: {
    toHaveScreenshot: { maxDiffPixels: 100, animations: 'disabled', caret: 'hide', scale: 'css' },
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    reducedMotion: 'reduce',
    trace: 'off',
  },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1280, height: 900 } } },
    { name: 'mobile', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'iphone', testMatch: OTHER_ENGINES, use: { ...devices['iPhone 15'], locale: 'fr-FR' } },
    { name: 'firefox', testMatch: OTHER_ENGINES, use: { browserName: 'firefox', viewport: { width: 1280, height: 900 } } },
  ],
  webServer: {
    command: CI ? `npm run build && npm run start -- -p ${PORT}` : `npm run dev -- -p ${PORT}`,
    url: `http://localhost:${PORT}/robots.txt`,
    reuseExistingServer: !CI,
    timeout: 240_000,
  },
})
