import { defineConfig, devices } from '@playwright/test';

// The built site is served by scripts/serve-with-headers.mjs, which applies vercel.json's headers,
// so header tests check the same file that Vercel will use.
const PORT = Number(process.env.LK_PORT ?? 4173);

export default defineConfig({
  testDir: 'tests',
  testMatch: ['integration/**/*.spec.ts', 'e2e/**/*.spec.ts', 'gate/**/*.spec.ts'],
  outputDir: 'test-results/playwright',
  reporter: [['list'], ['json', { outputFile: 'test-results/playwright.json' }], ['html', { outputFolder: 'test-results/playwright-report', open: 'never' }]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, serviceWorkers: 'block' },
  webServer: {
    command: `node scripts/serve-with-headers.mjs out ${PORT} --test-pages tests/fixtures/pages`,
    url: `http://127.0.0.1:${PORT}/`,
    // The pre-launch gate starts the same server itself; reuse it there.
    reuseExistingServer: !!process.env.LK_PORT,
  },
  projects: [
    // Needs no browser: uses Playwright's HTTP request fixture only.
    { name: 'api', testMatch: /\.api\.spec\.ts$/ },
    // Needs Chromium.
    { name: 'chromium', testIgnore: [/\.api\.spec\.ts$/, /[\\/]gate[\\/]/], use: { ...devices['Desktop Chrome'] } },
    // Pre-launch gate only (scripts/run-browser-checks.sh): real model runs with timings and memory. WebGPU is turned on
    // where the machine has it.
    { name: 'gate-models', testMatch: /[\\/]gate[\\/].*\.spec\.ts$/, workers: 1, use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--enable-unsafe-webgpu'] } } },
  ],
});
