import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { createPrismaClient } from '@yianen/database';
import { E2E } from '../fixtures/storefront-data';
import { solidPng } from '../fixtures/png';

/**
 * Portail vendeur et back-office : parcours réels contre l'API (aucune donnée simulée).
 * Une commande passe du vendeur (acceptation, préparation) à la logistique (collecte planifiée, tournée,
 * réception au hub, contrôle, emballage) ; un produit passe par la modération ; une règle de commission
 * est proposée puis approuvée par une autre personne.
 */
const SELLER = process.env.SELLER_URL ?? 'http://localhost:3001';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3002';
const API = `${process.env.API_URL ?? 'http://localhost:4000'}/v1`;
const DB = process.env.DATABASE_URL ?? 'mysql://yianen_migrator:devpass@127.0.0.1:3306/yianen';

async function login(page: Page, base: string, identifier: string, password: string) {
  await page.goto(`${base}/connexion`);
  await page.getByLabel('E-mail ou téléphone').fill(identifier);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

async function apiLogin(request: APIRequestContext, identifier: string, password: string) {
  const r = await request.post(`${API}/auth/login`, { data: { identifier, password } });
  expect(r.status()).toBe(200);
  return { Authorization: `Bearer ${(await r.json()).accessToken as string}` };
}

/** Commande « paiement à la livraison » de la lampe E2E, passée par l'API comme le ferait le site marchand. */
async function placeOrder(request: APIRequestContext) {
  const auth = await apiLogin(request, E2E.buyer.phone, E2E.buyer.password);
  const cart = await (await request.get(`${API}/cart`, { headers: auth })).json() as { lines: { variantId: string }[] };
  for (const l of cart.lines) await request.delete(`${API}/cart/items/${l.variantId}`, { headers: auth });
  const prisma = createPrismaClient(DB);
  try {
    const variant = await prisma.productVariant.findFirstOrThrow({ where: { sku: 'E2E-LAMP' } });
    const cocody = await prisma.deliveryLocation.findFirstOrThrow({ where: { name: 'Cocody' } });
    const address = await (await request.post(`${API}/me/addresses`, { headers: auth, data: { recipientName: 'Fatou Test', phone: '0700000106', locationId: cocody.id.toString(), street: 'Riviera Palmeraie', landmark: 'Près de la pharmacie' } })).json() as { id: string };
    expect((await request.post(`${API}/cart/items`, { headers: auth, data: { variantId: variant.publicId, quantity: 1 } })).status()).toBe(201);
    const preview = await (await request.post(`${API}/me/checkout/preview`, { headers: auth, data: { addressId: address.id, paymentMethod: 'CASH_ON_DELIVERY' } })).json() as { total: string };
    const placed = await request.post(`${API}/me/checkout`, { headers: { ...auth, 'Idempotency-Key': `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}` }, data: { addressId: address.id, paymentMethod: 'CASH_ON_DELIVERY', expectedTotal: preview.total } });
    expect(placed.status()).toBe(201);
    const order = await prisma.order.findUniqueOrThrow({ where: { publicId: (await placed.json()).orderId as string }, include: { subOrders: { include: { items: true } } } });
    return { orderNumber: order.orderNumber, subOrder: order.subOrders[0]!.subOrderNumber, subOrderId: order.subOrders[0]!.id };
  } finally {
    await prisma.$disconnect();
  }
}

test.describe.configure({ mode: 'serial' });

test.describe('Portail vendeur et back-office', () => {
  test.setTimeout(90_000);
  test.skip(({ isMobile }) => isMobile, 'Parcours de gestion exécutés une fois (poste de travail)');

  test('accès : un client est refusé au back-office ; un candidat n’accède qu’à sa candidature', async ({ page }) => {
    await login(page, ADMIN, E2E.customers.desktop.localPhone, E2E.customers.desktop.password);
    await expect(page.getByText('Ce compte n’a pas accès au back-office YIANEN.')).toBeVisible();

    await login(page, SELLER, E2E.candidate.localPhone, E2E.candidate.password);
    await page.waitForURL(`${SELLER}/candidature`);
    await expect(page.getByRole('heading', { level: 1, name: 'Candidature vendeur' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Commandes' })).toHaveCount(0);
    await page.getByLabel('Nom légal').fill('Kouadio Konan');
    await page.getByLabel('Nom de la boutique').fill('Atelier Kouadio E2E');
    await page.getByLabel('Commune').selectOption({ label: 'Yopougon' });
    await page.getByLabel('Quartier, rue').fill('Sideci, rue 7');
    await page.getByLabel('Personne à contacter').fill('Kouadio');
    await page.getByLabel('Téléphone du contact').fill('0700000105');
    await page.getByRole('button', { name: 'Enregistrer la candidature' }).click();
    await expect(page.getByText('Candidature enregistrée')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pièces justificatives' })).toBeVisible();
    await expect(page.getByText('Pièces obligatoires manquantes')).toBeVisible();
    // Notifications exclues : en cours d'animation (opacité), axe mesure une couleur intermédiaire
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).exclude('[data-sonner-toaster]').analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });

  const title = `Panier tressé E2E ${Date.now().toString(36)}`;

  test('vendeur : création d’un produit (photo envoyée au stockage), stock, soumission ; publication par la modération', async ({ page, browser }) => {
    await login(page, SELLER, E2E.seller.localPhone, E2E.seller.password);
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
    await expect(page.getByText('Ventes 30 jours')).toBeVisible();
    await page.getByRole('link', { name: 'Produits et stock' }).click();
    await page.getByRole('link', { name: 'Nouveau produit' }).click();
    await page.getByLabel('Titre').fill(title);
    await page.getByLabel('Catégorie').selectOption({ label: E2E.category.name });
    await page.getByLabel('Description').fill('Panier tressé à la main à Korhogo, fibres naturelles.');
    await page.getByLabel('Ajouter une photo').setInputFiles({ name: 'panier.png', mimeType: 'image/png', buffer: solidPng() });
    await expect(page.getByRole('img', { name: 'Photo 1' })).toBeVisible();
    await page.getByLabel('SKU').fill(`PANIER-${Date.now().toString(36).toUpperCase()}`);
    await page.getByLabel('Prix (FCFA)').fill('12500');
    await page.getByLabel('Poids (kg)').fill('0.8');
    await page.getByLabel('Longueur (cm)').fill('35');
    await page.getByLabel('Largeur (cm)').fill('35');
    await page.getByLabel('Hauteur (cm)').fill('25');
    await page.getByRole('button', { name: 'Créer le produit (brouillon)' }).click();
    await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    await expect(page.getByText('Brouillon').first()).toBeVisible();

    await page.getByRole('button', { name: 'Ajuster le stock' }).click();
    await page.getByLabel('Quantité physique en stock').fill('15');
    await page.getByLabel('Motif').fill('Réception atelier');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Stock mis à jour')).toBeVisible();
    await expect(page.getByText('Disponible : 15')).toBeVisible();
    await page.getByRole('button', { name: 'Soumettre à la modération' }).click();
    await expect(page.getByText('En modération').first()).toBeVisible();

    const admin = await browser.newPage();
    await login(admin, ADMIN, E2E.admins[0]!.email, E2E.admins[0]!.password);
    await expect(admin.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
    await admin.getByRole('link', { name: 'Modération' }).click();
    const card = admin.locator('div').filter({ has: admin.getByRole('heading', { level: 2, name: title }) }).filter({ has: admin.getByRole('button', { name: 'Publier' }) }).last();
    await card.getByRole('button', { name: 'Publier' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Publier' }).click();
    await expect(admin.getByText('Produit publié')).toBeVisible();
    await admin.close();

    await page.reload();
    await expect(page.getByText('En ligne').first()).toBeVisible();
  });

  let order: Awaited<ReturnType<typeof placeOrder>>;

  test('vendeur : acceptation, préparation, prête pour collecte ; la collecte apparaît', async ({ page, request }) => {
    order = await placeOrder(request);
    await login(page, SELLER, E2E.seller.localPhone, E2E.seller.password);
    await expect(page.getByText(/commande\(s\) à accepter/)).toBeVisible();
    await page.getByRole('link', { name: 'Commandes' }).click();
    await page.getByRole('link', { name: order.subOrder }).click();
    await expect(page.getByRole('heading', { name: `Commande ${order.subOrder}` })).toBeVisible();
    await expect(page.getByText('Net vendeur estimé')).toBeVisible();
    await page.getByRole('button', { name: 'Accepter' }).click();
    await expect(page.getByText('Commande acceptée')).toBeVisible();
    await page.getByRole('button', { name: 'Commencer la préparation' }).click();
    await page.getByRole('button', { name: 'Prête pour la collecte' }).click();
    await expect(page.getByText('Prête pour collecte').first()).toBeVisible();
    await page.getByRole('link', { name: 'Collectes' }).click();
    await expect(page.getByRole('row').filter({ hasText: order.subOrder })).toContainText('À planifier par YIANEN');
  });

  test('logistique : créneau de collecte, tournée, collecte par le livreur, réception, contrôle, emballage', async ({ page, request }) => {
    await login(page, ADMIN, E2E.admins[0]!.email, E2E.admins[0]!.password);
    await page.getByRole('link', { name: 'Logistique' }).click();
    const pickupRow = page.getByRole('row').filter({ hasText: order.subOrder });
    await pickupRow.getByRole('button', { name: 'Planifier' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Créneau enregistré')).toBeVisible();

    await page.getByRole('tab', { name: 'Tournées' }).click();
    await page.getByLabel('Livreur', { exact: true }).selectOption({ label: `${E2E.courier.firstName} Test · Z1 · Moto` });
    await page.getByRole('checkbox', { name: new RegExp(`Collecte ${order.subOrder}`) }).click();
    await page.getByRole('button', { name: 'Planifier la tournée' }).click();
    await expect(page.getByText('Tournée planifiée')).toBeVisible();

    // Le livreur collecte avec son application (API)
    const auth = await apiLogin(request, E2E.courier.phone, E2E.courier.password);
    const prisma = createPrismaClient(DB);
    try {
      const pickup = await prisma.pickupRequest.findFirstOrThrow({ where: { subOrderId: order.subOrderId }, include: { items: { include: { orderItem: true } } } });
      const assignment = await prisma.deliveryAssignment.findFirstOrThrow({ where: { pickupRequestId: pickup.id }, include: { route: true } });
      expect((await request.post(`${API}/courier/routes/${assignment.route.publicId}/start`, { headers: auth })).status()).toBe(200);
      const collect = await request.post(`${API}/courier/pickups/${pickup.publicId}/collect`, { headers: auth, data: { items: pickup.items.map((i) => ({ orderItemId: i.orderItem.publicId, quantity: i.qtyExpected })) } });
      expect(collect.status()).toBe(200);
    } finally {
      await prisma.$disconnect();
    }

    await page.getByRole('tab', { name: 'Hub et contrôle' }).click();
    const toReceive = page.locator('section').filter({ has: page.getByRole('heading', { name: 'À réceptionner' }) });
    await toReceive.locator('div').filter({ hasText: order.subOrder }).getByRole('button', { name: 'Réceptionner' }).click();
    await expect(page.getByText('Réception enregistrée')).toBeVisible();
    await page.reload();
    const toCheck = page.locator('section').filter({ has: page.getByRole('heading', { name: 'À contrôler' }) });
    await toCheck.locator('div').filter({ hasText: order.subOrder }).getByRole('button', { name: 'Contrôler' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer le contrôle' }).click();
    await expect(page.getByText('Contrôle enregistré')).toBeVisible();

    await page.getByRole('tab', { name: 'Emballage' }).click();
    const packCard = page.locator('div').filter({ has: page.getByRole('heading', { name: `Commande ${order.orderNumber}` }) }).filter({ has: page.getByRole('button', { name: 'Emballer' }) }).last();
    await packCard.getByRole('button', { name: 'Emballer' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Hub').selectOption({ label: `${E2E.hub.name} (${E2E.hub.code})` });
    await dialog.getByLabel('Longueur (cm)').fill('30');
    await dialog.getByLabel('Largeur (cm)').fill('25');
    await dialog.getByLabel('Hauteur (cm)').fill('10');
    await dialog.getByRole('button', { name: 'Créer l’envoi' }).click();
    await expect(page.getByText('Envoi créé')).toBeVisible();

    await page.getByRole('tab', { name: 'Envois' }).click();
    await page.getByRole('button', { name: 'Emballé' }).click();
    const shipRow = page.getByRole('row').filter({ hasText: order.orderNumber });
    await expect(shipRow).toContainText('Emballé');
    await shipRow.getByRole('button', { name: /^YN/ }).click();
    await expect(page.getByRole('dialog')).toContainText('Marge logistique');
  });

  test('finance : règle de commission proposée puis approuvée par une autre personne (double validation)', async ({ page, browser }) => {
    await login(page, ADMIN, E2E.admins[0]!.email, E2E.admins[0]!.password);
    await page.getByRole('link', { name: 'Commissions' }).click();
    await page.getByRole('button', { name: 'Proposer une règle' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Portée').selectOption('CATEGORY');
    await d.getByLabel(/^Catégorie/).selectOption({ label: E2E.category.name });
    await d.getByLabel('Taux (%)').fill('10');
    const current = await d.getByLabel('Remplace la règle (nouvelle version)').locator('option').filter({ hasText: E2E.category.name }).first().getAttribute('value');
    await d.getByLabel('Remplace la règle (nouvelle version)').selectOption(current!);
    await d.getByLabel('Justification').fill('Reconduction du taux maison (tests)');
    await d.getByRole('button', { name: 'Proposer' }).click();
    await expect(page.getByText('Règle proposée')).toBeVisible();

    await page.getByRole('button', { name: 'À approuver' }).click();
    const row = page.getByRole('row').filter({ hasText: 'Reconduction du taux maison (tests)' }).first();
    await row.getByRole('button', { name: 'Approuver' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Approuver' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/autre personne|auteur/i);
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();

    const checker = await browser.newPage();
    await login(checker, ADMIN, E2E.admins[1]!.email, E2E.admins[1]!.password);
    await checker.getByRole('link', { name: 'Commissions' }).click();
    await checker.getByRole('button', { name: 'À approuver' }).click();
    await checker.getByRole('row').filter({ hasText: 'Reconduction du taux maison (tests)' }).first().getByRole('button', { name: 'Approuver' }).click();
    await checker.getByRole('dialog').getByRole('button', { name: 'Approuver' }).click();
    await expect(checker.getByText('Règle approuvée')).toBeVisible();
    await checker.close();
  });

  test('tableaux de bord : files d’attente du back-office et comptabilité équilibrée', async ({ page }) => {
    await login(page, ADMIN, E2E.admins[1]!.email, E2E.admins[1]!.password);
    await expect(page.getByRole('heading', { name: 'Files d’attente' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Produits à modérer/ })).toBeVisible();
    await page.getByRole('link', { name: 'Comptabilité' }).click();
    await expect(page.getByText('Balance équilibrée')).toBeVisible();
    await expect(page.getByText('Portefeuilles conformes')).toBeVisible();
    // Notifications exclues : en cours d'animation (opacité), axe mesure une couleur intermédiaire
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).exclude('[data-sonner-toaster]').analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });
});

test.describe('Portail vendeur sur mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'Navigation tiroir');

  test('le menu s’ouvre en tiroir et mène aux finances', async ({ page }) => {
    await login(page, SELLER, E2E.seller.localPhone, E2E.seller.password);
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
    await page.getByRole('button', { name: 'Ouvrir la navigation' }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'Finances' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Finances' })).toBeVisible();
    await expect(page.getByText('Disponible').first()).toBeVisible();
  });
});
