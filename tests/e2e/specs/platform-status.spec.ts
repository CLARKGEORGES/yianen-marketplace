import { expect, test } from '@playwright/test';

const APPS = [
  { name: 'Site marchand', url: process.env.STOREFRONT_URL ?? 'http://localhost:3000', statusPath: '/etat', title: /YIANEN MARKETPLACE/, indexable: true },
  { name: 'Portail vendeur', url: process.env.SELLER_URL ?? 'http://localhost:3001', statusPath: '/etat', title: 'YIANEN Vendeur', indexable: false },
  { name: 'Back-office', url: process.env.ADMIN_URL ?? 'http://localhost:3002', statusPath: '/etat', title: 'YIANEN Administration', indexable: false },
];

for (const app of APPS) {
  test.describe(app.name, () => {
    test('affiche l’état de la plateforme : API et dépendances opérationnelles', async ({ page }) => {
      await page.goto(`${app.url}${app.statusPath}`);
      await expect(page).toHaveTitle(app.title);
      await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CI');
      const statuses = page.getByRole('status');
      await expect(statuses).toHaveCount(4);
      for (const label of ['API', 'Base de données', 'Files et cache', 'Moteur de recherche']) {
        await expect(statuses.filter({ hasText: label })).toContainText('Opérationnel');
      }
    });

    test('en-têtes de sécurité et indexation', async ({ request }) => {
      const res = await request.get(app.url);
      expect(res.headers()['x-frame-options']).toBe('DENY');
      expect(res.headers()['x-powered-by']).toBeUndefined();
      if (!app.indexable) expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow');
      const robots = await (await request.get(`${app.url}/robots.txt`)).text();
      expect(robots).toContain('Disallow: /'); // hors PRODUCTION, rien n'est indexable
    });
  });
}

test('pas de débordement horizontal sur mobile', async ({ page }) => {
  await page.goto(APPS[0]!.url);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
