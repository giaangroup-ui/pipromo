import { defineConfig } from '@playwright/test';
// Dùng Google Chrome (có bộ mã hoá H.264). Chromium của Playwright có thể thiếu H.264.
export default defineConfig({
  testDir: 'tests',
  timeout: 30 * 60 * 1000,
  workers: 1,
  reporter: [['list']],
  use: { channel: 'chrome', baseURL: 'http://localhost:4173/pipromo/', acceptDownloads: true },
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173/pipromo/', reuseExistingServer: true, timeout: 60000 },
});
