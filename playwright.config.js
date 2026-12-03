// Testes ponta a ponta. Rodam contra o Firebase Emulator Suite (Auth, Firestore
// e Hosting), subido por `npm run test:e2e` — nunca contra produção.
import { defineConfig, devices } from '@playwright/test';

const BASE = 'http://127.0.0.1:5055';

export default defineConfig({
  testDir: './tests/e2e',
  // O emulador é compartilhado entre workers. Cada teste usa e-mails/uids
  // próprios, então o paralelismo é seguro — mas limitado, para o emulador
  // não virar o gargalo.
  fullyParallel: true,
  workers: 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  timeout: 45000,
  expect: { timeout: 10000 },
  use: {
    baseURL: BASE,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'celular',
      use: { ...devices['Pixel 5'], isMobile: true, hasTouch: true },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
    },
  ],
});
