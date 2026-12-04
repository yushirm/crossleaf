import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:8173';

export default defineConfig({
  testDir: './browser',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  use: {
    baseURL,
    serviceWorkers: 'block',
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
    viewport: { width: 1440, height: 980 }
  },
  webServer: {
    command: `${process.env.PYTHON || 'python'} -m http.server 8173 --bind 127.0.0.1`,
    url: baseURL,
    stderr: 'ignore'
  }
});
