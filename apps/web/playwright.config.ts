import { defineConfig } from '@playwright/test';

/**
 * Deterministic browser tests against the Auth and Firestore emulators with a demo project.
 * No model runs here: these tests cover capture, checks, manual confirmation, review and export.
 * Real Firebase AI Logic inference is verified separately on a prepared device (see docs/testing.md).
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: {
    baseURL: 'http://127.0.0.1:5174',
    channel: 'chrome',
    acceptDownloads: true,
  },
  webServer: {
    command: 'pnpm exec vite --mode e2e --port 5174 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
