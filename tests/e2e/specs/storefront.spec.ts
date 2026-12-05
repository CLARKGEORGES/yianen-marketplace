import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../fixtures/storefront-data';

const URL = process.env.STOREFRONT_URL ?? 'http://localhost:3000';

async function search(page: Page, term: string) {
  const box = page.getByRole('combobox', { name: 'Rechercher' });
  await box.fill(term);
  await box.press('Enter');
  await page.waitForURL(/\/recherche\?q=/);
}

test.describe('Site marchand — découverte et référencement', () => {
  test('recherche, fiche produit indexable (données structurées, URL canonique), catégorie et boutique', async ({ page, request }) => {
    await page.goto(URL);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await search(page, 'lampe de chevet');
    await expect(page.getByRole('heading', { name: /Résultats pour/ })).toBeVisible();
    await page.getByRole('link', { name: E2E.lamp.title }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: E2E.lamp.title })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/p/${E2E.lamp.slug}-[0-9A-Z]{26}$`));
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/p/${E2E.lamp.slug}-`));
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((t) => JSON.parse(t) as { '@type': string; offers?: { price: string; priceCurrency: string }[] });
    expect(ld.find((d) => d['@type'] === 'Product')?.offers?.[0]).toMatchObject({ price: '9000', priceCurrency: 'XOF' });
    expect(ld.some((d) => d['@type'] === 'BreadcrumbList')).toBe(true);

    // Une seule URL par produit : un mauvais slug redirige vers l'URL canonique
    const id = page.url().slice(-26);
    const r = await request.get(`${URL}/p/mauvais-nom-${id}`, { maxRedirects: 0 });
    expect(r.status()).toBe(308);

    await page.getByRole('link', { name: E2E.store.name }).click();
    await expect(page.getByRole('heading', { level: 1, name: E2E.store.name })).toBeVisible();
    await expect(page.getByRole('link', { name: E2E.shirt.title })).toBeVisible();
    await page.goto(`${URL}/c/${E2E.category.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: E2E.category.name })).toBeVisible();
    await expect(page.getByRole('link', { name: E2E.lamp.title })).toBeVisible();
    expect((await request.get(`${URL}/p/inexistant-01ZZZZZZZZZZZZZZZZZZZZZZZZ`)).status()).toBe(404);
  });

  test('plan du site et robots', async ({ request }) => {
    const index = await (await request.get(`${URL}/sitemap/0.xml`)).text();
    expect(index).toContain(`/c/${E2E.category.slug}`);
    expect(index).toContain(`/boutique/${E2E.store.slug}`);
    const products = await (await request.get(`${URL}/sitemap/1.xml`)).text();
    expect(products).toMatch(new RegExp(`/p/${E2E.lamp.slug}-[0-9A-Z]{26}`));
  });
});

test.describe('Site marchand — achat en paiement à la livraison', () => {
  test('panier invité, connexion (fusion du panier), adresse, récapitulatif, commande, suivi, annulation', async ({ page }, info) => {
    const customer = E2E.customers[info.project.name === 'mobile' ? 'mobile' : 'desktop'];
    // Panier sans compte
    await page.goto(URL);
    await search(page, 'lampe de chevet');
    await page.getByRole('link', { name: E2E.lamp.title }).first().click();
    await page.getByRole('button', { name: 'Augmenter la quantité' }).click();
    await page.getByRole('button', { name: 'Ajouter au panier' }).click();
    await expect(page.getByText('Ajouté au panier')).toBeVisible();
    await expect(page.getByRole('link', { name: /Panier, 2 articles/ })).toBeVisible();

    // Produit à variantes : le choix de la taille est obligatoire
    await page.goto(`${URL}/boutique/${E2E.store.slug}`);
    await page.getByRole('link', { name: E2E.shirt.title }).click();
    await page.getByRole('button', { name: 'L', exact: true }).click();
    await expect(page.getByRole('button', { name: 'L', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Ajouter au panier' }).click();
    await expect(page.getByRole('link', { name: /Panier, 3 articles/ })).toBeVisible();

    await page.goto(`${URL}/panier`);
    await expect(page.getByText(E2E.store.name)).toBeVisible();
    await page.getByRole('button', { name: 'Passer la commande' }).click();

    // Connexion : retour au tunnel, le panier invité rejoint le compte
    await expect(page).toHaveURL(/\/connexion\?retour=%2Fcommande/);
    await page.getByLabel('E-mail ou téléphone').fill(customer.localPhone);
    await page.getByLabel('Mot de passe').fill(customer.password);
    await page.getByRole('main').getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL(/\/commande$/);
    await expect(page.getByRole('link', { name: /Panier, 3 articles/ })).toBeVisible();

    // Adresse (communes desservies uniquement) ; formulaire ouvert d'office si le carnet est vide
    const addButton = page.getByRole('button', { name: 'Ajouter une adresse' });
    await expect(page.getByLabel('Nom du destinataire').or(addButton)).toBeVisible();
    if (await addButton.isVisible()) await addButton.click();
    await page.getByLabel('Nom du destinataire').fill('Aya Test');
    await page.getByLabel('Téléphone du destinataire').fill('0707112233');
    await page.getByLabel('Commune').selectOption({ label: 'Cocody' });
    await page.getByLabel('Quartier, rue, immeuble').fill('Riviera 3, rue des Jardins');
    await page.getByRole('button', { name: 'Enregistrer l’adresse' }).click();

    // Récapitulatif recalculé par le serveur, paiement à la livraison
    await expect(page.getByText('Paiement à la livraison', { exact: true })).toBeVisible();
    const total = await page.getByTestId('checkout-total').textContent();
    expect(total).toMatch(/FCFA/);
    await page.getByRole('button', { name: /Confirmer la commande/ }).click();

    await expect(page.getByText('Merci, votre commande est enregistrée')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Commande YN-\d{4}-\d{6,}/);
    await expect(page.getByText(`Vous réglerez ${total!.trim()} à la livraison.`)).toBeVisible();
    await expect(page.getByRole('link', { name: /Panier, 0 article/ })).toBeVisible();

    // Récapitulatif imprimable : jamais présenté comme une facture
    await page.getByRole('link', { name: 'Récapitulatif imprimable' }).click();
    await expect(page.getByText('Document d’information — ne vaut pas facture.')).toBeVisible();
    await page.goBack();

    // Annulation tant que les vendeurs n'ont pas accepté
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    await page.getByLabel('Motif (5 caractères minimum)').fill('Je me suis trompée de taille');
    await page.getByRole('button', { name: 'Annuler la commande' }).click();
    await expect(page.getByText('Commande annulée')).toBeVisible();
    await expect(page.getByText('Annulée').first()).toBeVisible();

    await page.goto(`${URL}/compte/commandes`);
    await expect(page.getByRole('heading', { name: 'Mes commandes' })).toBeVisible();
  });

  test('espace client protégé : redirection vers la connexion', async ({ page }) => {
    await page.goto(`${URL}/compte/commandes`);
    await expect(page).toHaveURL(/\/connexion\?retour=%2Fcompte%2Fcommandes/);
  });

  test('inscription : compte créé puis étape de vérification par code', async ({ page }) => {
    await page.goto(`${URL}/inscription`);
    await page.getByLabel('Prénom').fill('Koffi');
    await page.getByLabel('Nom', { exact: true }).fill('Test');
    await page.getByLabel('Téléphone', { exact: true }).fill(`05${String(Date.now()).slice(-8)}`);
    await page.getByLabel('Mot de passe').fill('Abidjan2026!');
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.getByRole('heading', { name: 'Vérifier mon compte' })).toBeVisible();
    await expect(page.getByText('Un code à 6 chiffres vient d’être envoyé par SMS.')).toBeVisible();
  });

  test('suivi de colis : numéro inconnu', async ({ page }) => {
    await page.goto(`${URL}/suivi`);
    await expect(page.getByRole('button', { name: 'Suivre' })).toBeDisabled();
    await page.getByLabel('Numéro de suivi').fill('YN0000000000A');
    await page.getByRole('button', { name: 'Suivre' }).click();
    await expect(page.getByText('Numéro inconnu')).toBeVisible();
  });
});

test.describe('Site marchand — accessibilité (WCAG 2.1 AA)', () => {
  for (const path of ['/', `/c/${E2E.category.slug}`, `/boutique/${E2E.store.slug}`, '/panier', '/connexion', '/inscription', '/suivi']) {
    test(`aucune violation axe : ${path}`, async ({ page }) => {
      await page.goto(`${URL}${path}`);
      await page.waitForLoadState('networkidle');
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(r.violations.map((v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
    });
  }
  test('aucune violation axe : fiche produit', async ({ page }) => {
    await page.goto(`${URL}/recherche?q=lampe`);
    await page.getByRole('link', { name: E2E.lamp.title }).first().click();
    await page.waitForLoadState('networkidle');
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });
});
