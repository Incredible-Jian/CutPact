import { defineConfig } from '@playwright/test'
import path from 'node:path'
const executable = process.env.CUTPACT_TEST_PYTHON || 'python'
const baseURL = process.env.CUTPACT_TEST_URL || 'http://127.0.0.1:18937'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 150000,
  use: {
    baseURL,
    channel: process.env.CUTPACT_CHROME || undefined,
    locale: 'zh-CN',
    viewport: { width: 1440, height: 936 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  expect: { timeout: 11000 },
  reporter: 'list',
  webServer: process.env.CUTPACT_TEST_URL
    ? undefined
    : {
        command: '"' + executable + '" -m scripts.test_server',
        cwd: path.resolve('..'),
        url: baseURL + '/api/health',
        reuseExistingServer: false,
        timeout: 100000,
      },
})
