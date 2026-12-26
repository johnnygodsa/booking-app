import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:3900' },
  webServer: {
    command: 'npm start',
    url: 'http://127.0.0.1:3900/api/shop',
    env: { PORT: '3900', DB_PATH: ':memory:', ADMIN_PASSWORD: 'e2e-password' },
  },
});
