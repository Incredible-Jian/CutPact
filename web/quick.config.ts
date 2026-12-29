import { defineConfig } from '@playwright/test'
const url = process.env.CUTPACT_QUICK_URL
export default defineConfig({
  testDir: 'quick-tests',
  workers: 1,
  retries: 0,
  timeout: url?.startsWith('https://') ? 760000 : 200000,
  use: {
    baseURL: url || 'http://127.0.0.1:18874/',
    channel: process.env.CUTPACT_CHROME || 'chrome',
    locale: 'zh-CN',
    viewport: { width: 1365, height: 860 },
    trace: 'off',
    screenshot: 'only-on-failure',
    offline: !!url?.startsWith('file:'),
  },
  expect: { timeout: 15000 },
  reporter: 'list',
  webServer: url
    ? undefined
    : {
        command:
          'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 18874 --strictPort --outDir showcase-dist',
        url: 'http://127.0.0.1:18874/',
        timeout: 120000,
        reuseExistingServer: false,
      },
})
