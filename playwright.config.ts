import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './qa/playwright',
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'qa/reports/playwright-results.json' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    acceptDownloads: true,
    launchOptions: {
      executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu-sandbox',
        '--font-render-hinting=none',
      ],
    },
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 2,
  },
});
