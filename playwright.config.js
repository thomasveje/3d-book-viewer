import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: 'http://localhost:4173' },
  webServer: { command: 'npm run build && npm run preview -- --port 4173 --strictPort', port: 4173, reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    // Headless Firefox has no WebGL on Linux, so there it runs headed: under xvfb-run in CI and
    // tests/e2e/update_baselines.sh. Elsewhere it stays headless.
    { name: 'firefox', use: { ...devices['Desktop Firefox'], headless: process.platform !== 'linux' } },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
});
