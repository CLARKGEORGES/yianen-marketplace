import { defineConfig, devices } from '@playwright/test';

// Les applications doivent tourner (docker compose, CI ou `pnpm dev`).
// PW_CHROME_CHANNEL=chrome : utilise le Chrome installé au lieu du Chromium de Playwright.
const channel = process.env.PW_CHROME_CHANNEL;

export default defineConfig({
  testDir: './specs',
  // Jeu de données des parcours d'achat (base de test) ; E2E_SEED=0 pour ne lancer que les contrôles sans base
  globalSetup: process.env.E2E_SEED === '0' ? undefined : './fixtures/storefront-data.ts',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure', locale: 'fr-CI', timezoneId: 'Africa/Abidjan' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...(channel ? { channel } : {}) } },
    // Mobile-first : la majorité des clients naviguent sur smartphone
    { name: 'mobile', use: { ...devices['Pixel 7'], ...(channel ? { channel } : {}) } },
  ],
});
