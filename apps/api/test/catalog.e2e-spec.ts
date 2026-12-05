import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createPrismaClient, Prisma, type PrismaClient } from '@yianen/database';
import { MeiliClient, ProductIndexer } from '@yianen/search';
import { ulid } from 'ulid';
import { PasswordService } from '../src/security/password.service';
import { buildApp, CapturingOtpSender, flushRateLimits, PASSWORD, uniquePhone, uniqueEmail } from './helpers';
import { ensureBuckets, pdf, png, uploadPresigned } from './fixtures';

const DB = process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen';
let app: NestExpressApplication;
let otp: CapturingOtpSender;
let prisma: PrismaClient;
let indexer: ProductIndexer;
let meili: MeiliClient;
const http = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  await ensureBuckets();
  ({ app, otp } = await buildApp());
  prisma = createPrismaClient(DB);
  meili = new MeiliClient(process.env.MEILISEARCH_HOST ?? 'http://127.0.0.1:7700', process.env.MEILISEARCH_API_KEY ?? 'dev_master_key_change_me_32chars_min');
  await meili.request('DELETE', '/indexes/test_products').catch(() => undefined);
  await meili.ensureProductsIndex('test_products');
  indexer = new ProductIndexer(prisma, meili, 'test_products'); // simule le worker (événements outbox)
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });
beforeEach(flushRateLimits);

async function customer() {
  const phone = uniquePhone();
  await http().post('/v1/auth/register').send({ firstName: 'Adjoua', lastName: 'Koffi', phone, password: PASSWORD }).expect(202);
  await http().post('/v1/auth/verify').send({ identifier: phone, code: otp.last(`+225${phone}`) }).expect(200);
  const r = await http().post('/v1/auth/login').send({ identifier: phone, password: PASSWORD }).expect(200);
  return { token: r.body.accessToken as string, userPublicId: r.body.user.publicId as string };
}
async function staff(role: string) {
  const email = uniqueEmail();
  const r = await prisma.role.findUniqueOrThrow({ where: { code: role } });
  await prisma.user.create({ data: { publicId: ulid(), email, passwordHash: await new PasswordService().hash(PASSWORD), emailVerifiedAt: new Date(), userRoles: { create: { roleId: r.id } } } });
  return (await http().post('/v1/auth/login').send({ identifier: email, password: PASSWORD }).expect(200)).body.accessToken as string;
}
async function locationId(name = 'Cocody') {
  return (await prisma.deliveryLocation.findFirstOrThrow({ where: { name } })).id.toString();
}
const application = async (over: Record<string, unknown> = {}) => ({
  type: 'INDIVIDUAL', legalName: 'Adjoua Koffi', store: { name: `Maison Adjoua ${ulid().slice(-5)}` },
  pickup: { locationId: await locationId(), street: 'Angré 8e tranche, villa 12', landmark: 'Près de la pharmacie', recipientName: 'Adjoua', phone: '0707123456' }, ...over,
});
async function uploadDoc(token: string, documentType: string, body: Buffer, mime: string) {
  const r = await http().post('/v1/seller/application/documents').set(auth(token)).send({ documentType }).expect(201);
  await uploadPresigned(r.body.upload, body, mime);
  return http().post(`/v1/seller/application/documents/${r.body.documentId}/confirm`).set(auth(token));
}
/** Vendeur approuvé prêt à vendre. */
async function approvedSeller(admin: string) {
  const c = await customer();
  const a = await http().put('/v1/seller/application').set(auth(c.token)).send(await application()).expect(200);
  await uploadDoc(c.token, 'ID_CARD', pdf(), 'application/pdf').then((r) => expect(r.status).toBe(200));
  await uploadDoc(c.token, 'PROOF_OF_ADDRESS', png(300, 300), 'image/png').then((r) => expect(r.status).toBe(200));
  await http().post('/v1/seller/application/submit').set(auth(c.token)).expect(200);
  const detail = await http().get(`/v1/admin/sellers/${a.body.id}`).set(auth(admin)).expect(200);
  for (const d of detail.body.documents) await http().post(`/v1/admin/sellers/${a.body.id}/documents/${d.id}/review`).set(auth(admin)).send({ decision: 'ACCEPTED' }).expect(200);
  await http().post(`/v1/admin/sellers/${a.body.id}/transition`).set(auth(admin)).send({ action: 'APPROVE' }).expect(200);
  return { ...c, sellerId: a.body.id as string, storeSlug: a.body.store.slug as string };
}
async function productImage(token: string, w = 800, h = 800) {
  const r = await http().post('/v1/seller/uploads').set(auth(token)).send({ purpose: 'PRODUCT_IMAGE' }).expect(201);
  await uploadPresigned(r.body.upload, png(w, h), 'image/png');
  return r.body.key as string;
}
const variant = (over = {}) => ({ sku: `WAX-${ulid().slice(-6)}`, price: '15000', compareAtPrice: '20000', weightKg: '0.6', lengthCm: 30, widthCm: 25, heightCm: 4, ...over });

// ------------------------------------------------------------------------------------------------
describe('Candidature vendeur et validation', () => {
  it('parcours complet : brouillon → pièces → soumission → examen → approbation', async () => {
    const admin = await staff('COMMERCIAL_MANAGER');
    const c = await customer();
    await http().get('/v1/seller/application').set(auth(c.token)).expect(404);
    expect((await http().put('/v1/seller/application').set(auth(c.token)).send(await application({ type: 'COMPANY' })).expect(422)).body.error.details[0].path).toBe('rccm');

    const a = await http().put('/v1/seller/application').set(auth(c.token)).send(await application()).expect(200);
    expect(a.body).toMatchObject({ status: 'DRAFT', requiredDocuments: ['ID_CARD', 'PROOF_OF_ADDRESS'], pickup: { locationName: 'Cocody', phone: '+2250707123456' } });
    expect(a.body.store.slug).toMatch(/^maison-adjoua-/);

    const missing = await http().post('/v1/seller/application/submit').set(auth(c.token)).expect(422);
    expect(missing.body.error.details.missing).toEqual(['ID_CARD', 'PROOF_OF_ADDRESS']);

    expect((await uploadDoc(c.token, 'ID_CARD', pdf(), 'application/pdf')).body).toMatchObject({ documentType: 'ID_CARD', mime: 'application/pdf', scanStatus: 'CLEAN' });
    await http().post('/v1/seller/application/submit').set(auth(c.token)).expect(422);
    await uploadDoc(c.token, 'PROOF_OF_ADDRESS', png(300, 300), 'image/png').then((r) => expect(r.status).toBe(200));
    const submitted = await http().post('/v1/seller/application/submit').set(auth(c.token)).expect(200);
    expect(submitted.body.status).toBe('PENDING');
    expect((await http().put('/v1/seller/application').set(auth(c.token)).send(await application()).expect(409)).body.error.code).toBe('APPLICATION_LOCKED');

    // Pas encore vendeur : aucun accès à l'espace vendeur
    await http().get('/v1/seller/store').set(auth(c.token)).expect(403);

    const queue = await http().get('/v1/admin/sellers').query({ status: 'PENDING' }).set(auth(admin)).expect(200);
    expect(queue.body.data.map((s: { id: string }) => s.id)).toContain(a.body.id);
    const detail = await http().get(`/v1/admin/sellers/${a.body.id}`).set(auth(admin)).expect(200);
    const file = await fetch(detail.body.documents[0].downloadUrl);
    expect(Buffer.from(await file.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');

    expect((await http().post(`/v1/admin/sellers/${a.body.id}/transition`).set(auth(admin)).send({ action: 'APPROVE' }).expect(422)).body.error.code).toBe('DOCUMENTS_NOT_ACCEPTED');
    expect((await http().post(`/v1/admin/sellers/${a.body.id}/transition`).set(auth(admin)).send({ action: 'REQUEST_COMPLETION' }).expect(409)).body.error.code).toBe('REASON_REQUIRED');
    await http().post(`/v1/admin/sellers/${a.body.id}/documents/${detail.body.documents[1].id}/review`).set(auth(admin)).send({ decision: 'REJECTED' }).expect(422);
    for (const d of detail.body.documents) await http().post(`/v1/admin/sellers/${a.body.id}/documents/${d.id}/review`).set(auth(admin)).send({ decision: 'ACCEPTED' }).expect(200);

    const finance = await staff('FINANCE_MANAGER');
    await http().post(`/v1/admin/sellers/${a.body.id}/transition`).set(auth(finance)).send({ action: 'APPROVE' }).expect(403);
    await http().post(`/v1/admin/sellers/${a.body.id}/transition`).set(auth(admin)).send({ action: 'APPROVE' }).expect(200);

    // Même jeton : les droits vendeur sont actifs immédiatement
    const store = await http().get('/v1/seller/store').set(auth(c.token)).expect(200);
    expect(store.body).toMatchObject({ status: 'ACTIVE', sellerStatus: 'APPROVED' });
    const after = await http().get('/v1/seller/application').set(auth(c.token)).expect(200);
    expect(after.body.history.map((h: { to: string }) => h.to)).toEqual(['DRAFT', 'PENDING', 'APPROVED']);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: a.body.id, eventType: { in: ['seller.submitted', 'seller.approve'] } } })).toBe(2);
    expect(await prisma.sellerWallet.count({ where: { seller: { publicId: a.body.id } } })).toBe(1);
  });

  it('fichiers : type réel contrôlé, virus détecté, fichier refusé supprimé', async () => {
    const c = await customer();
    await http().put('/v1/seller/application').set(auth(c.token)).send(await application()).expect(200);
    const exe = await uploadDoc(c.token, 'ID_CARD', Buffer.concat([Buffer.from('MZ\x90\0'), Buffer.alloc(500)]), 'application/pdf');
    expect(exe.status).toBe(422);
    expect(exe.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const virus = await uploadDoc(c.token, 'ID_CARD', pdf('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'), 'application/pdf');
    expect(virus.status).toBe(422);
    expect(virus.body.error.code).toBe('FILE_INFECTED');
    const docs = await prisma.sellerDocument.findMany({ where: { seller: { user: { publicId: c.userPublicId } } } });
    expect(docs.map((d) => d.scanStatus).sort()).toEqual(['ERROR', 'INFECTED']);
    expect(await prisma.auditLog.count({ where: { action: 'seller.document_infected', resourceId: { in: docs.map((d) => d.publicId) } } })).toBe(1);
    const missingUpload = await http().post('/v1/seller/application/documents').set(auth(c.token)).send({ documentType: 'ID_CARD' }).expect(201);
    expect((await http().post(`/v1/seller/application/documents/${missingUpload.body.documentId}/confirm`).set(auth(c.token)).expect(422)).body.error.code).toBe('UPLOAD_MISSING');
  });

  it('refus puis nouvelle candidature : délai configurable obligatoire', async () => {
    const admin = await staff('COMMERCIAL_MANAGER');
    const c = await customer();
    const a = await http().put('/v1/seller/application').set(auth(c.token)).send(await application()).expect(200);
    await uploadDoc(c.token, 'ID_CARD', pdf(), 'application/pdf');
    await uploadDoc(c.token, 'PROOF_OF_ADDRESS', pdf(), 'application/pdf');
    await http().post('/v1/seller/application/submit').set(auth(c.token)).expect(200);
    await http().post(`/v1/admin/sellers/${a.body.id}/transition`).set(auth(admin)).send({ action: 'REJECT', reason: 'Pièce d’identité expirée en 2024' }).expect(200);
    const view = await http().get('/v1/seller/application').set(auth(c.token)).expect(200);
    expect(view.body).toMatchObject({ status: 'REJECTED', statusReason: 'Pièce d’identité expirée en 2024' });
    // Paramètre non configuré par l'administration → refus explicite
    expect((await http().put('/v1/seller/application').set(auth(c.token)).send(await application()).expect(503)).body.error.code).toBe('SETTING_MISSING');
    await prisma.businessSetting.update({ where: { key: 'seller.reapply_delay_days' }, data: { value: 0 } });
    try {
      expect((await http().put('/v1/seller/application').set(auth(c.token)).send(await application()).expect(200)).body.status).toBe('DRAFT');
    } finally {
      await prisma.businessSetting.update({ where: { key: 'seller.reapply_delay_days' }, data: { value: Prisma.JsonNull } });
    }
  });
});

// ------------------------------------------------------------------------------------------------
describe('Catalogue, modération, stock, recherche', () => {
  let admin: string;
  let moderator: string;
  let parentCat: string;
  let childCat: string;
  let brandId: string;

  beforeAll(async () => {
    admin = await staff('SUPER_ADMIN');
    moderator = await staff('CATALOG_MODERATOR');
    const suffix = ulid().slice(-6).toLowerCase();
    parentCat = (await http().post('/v1/admin/categories').set(auth(admin)).send({ name: `Mode ${suffix}` }).expect(201)).body.id;
    childCat = (await http().post('/v1/admin/categories').set(auth(admin)).send({ name: `Pagnes ${suffix}`, parentId: parentCat }).expect(201)).body.id;
    brandId = (await http().post('/v1/admin/brands').set(auth(admin)).send({ name: `Uniwax ${suffix}` }).expect(201)).body.id;
  });

  it('catégories : arbre public, déplacement sans cycle', async () => {
    await http().patch(`/v1/admin/categories/${parentCat}`).set(auth(admin)).send({ parentId: childCat }).expect(409);
    const tree = await http().get('/v1/public/categories').expect(200);
    const parent = tree.body.find((c: { id: string }) => c.id === parentCat);
    expect(parent.children.map((c: { id: string }) => c.id)).toEqual([childCat]);
    await http().post('/v1/admin/categories').set(auth(moderator)).send({ name: `Accessoires ${ulid().slice(-6)}` }).expect(201); // le modérateur gère les catégories
    const customerToken = (await customer()).token;
    await http().post('/v1/admin/categories').set(auth(customerToken)).send({ name: 'Interdit' }).expect(403);
  });

  it('produit : création, contrôles images, assainissement, soumission, modération, publication, recherche', async () => {
    const seller = await approvedSeller(admin);
    const other = await approvedSeller(admin);
    const img = await productImage(seller.token);
    const small = await productImage(seller.token, 120, 120);
    const otherImg = await productImage(other.token);

    const base = { title: 'Pagne wax 6 yards motif hirondelles', categoryId: childCat, brandId, variants: [variant()] };
    expect((await http().post('/v1/seller/products').set(auth(seller.token)).send({ ...base, images: [{ key: small }] }).expect(422)).body.error.code).toBe('IMAGE_TOO_SMALL');
    expect((await http().post('/v1/seller/products').set(auth(seller.token)).send({ ...base, images: [{ key: otherImg }] }).expect(422)).body.error.code).toBe('IMAGE_NOT_OWNED');

    const created = await http().post('/v1/seller/products').set(auth(seller.token))
      .send({ ...base, description: '<p onclick="vol()">Court</p><script>alert(1)</script>', images: [{ key: img, alt: 'Pagne déplié' }] }).expect(201);
    const p = created.body;
    expect(p).toMatchObject({ status: 'DRAFT', description: '<p>Court</p>', slug: 'pagne-wax-6-yards-motif-hirondelles' });
    expect(p.images[0].url).toContain(img);

    // Isolation entre vendeurs
    await http().get(`/v1/seller/products/${p.id}`).set(auth(other.token)).expect(404);
    await http().put(`/v1/seller/inventory/${p.variants[0].id}`).set(auth(other.token)).send({ onHand: 5, reason: 'tentative' }).expect(404);

    const incomplete = await http().post(`/v1/seller/products/${p.id}/submit`).set(auth(seller.token)).expect(422);
    expect(incomplete.body.error.details.problems).toEqual(['Description trop courte (30 caractères minimum)']);
    const complete = { ...base, description: '<p>Pagne 100 % coton, impression double face, 6 yards.</p>', images: [{ key: img }], variants: [{ ...base.variants[0], id: p.variants[0].id }] };
    await http().put(`/v1/seller/products/${p.id}`).set(auth(seller.token)).send(complete).expect(200);
    expect((await http().post(`/v1/seller/products/${p.id}/submit`).set(auth(seller.token)).expect(200)).body.status).toBe('PENDING_REVIEW');
    expect((await http().put(`/v1/seller/products/${p.id}`).set(auth(seller.token)).send(complete).expect(409)).body.error.code).toBe('PRODUCT_LOCKED');

    const queue = await http().get('/v1/admin/products').set(auth(moderator)).expect(200);
    expect(queue.body.map((x: { id: string }) => x.id)).toContain(p.id);
    await http().post(`/v1/admin/products/${p.id}/reject`).set(auth(moderator)).send({ reason: 'court' }).expect(422);
    await http().post(`/v1/admin/products/${p.id}/reject`).set(auth(moderator)).send({ reason: 'Photo floue, merci de la remplacer' }).expect(200);
    expect((await http().get(`/v1/seller/products/${p.id}`).set(auth(seller.token)).expect(200)).body).toMatchObject({ status: 'REJECTED', moderationReason: 'Photo floue, merci de la remplacer' });
    await http().post(`/v1/seller/products/${p.id}/submit`).set(auth(seller.token)).expect(200);
    await http().post(`/v1/admin/products/${p.id}/approve`).set(auth(moderator)).expect(200);
    await http().get(`/v1/public/products/${p.id}`).expect(200);

    // Stock
    const stock = await http().put(`/v1/seller/inventory/${p.variants[0].id}`).set(auth(seller.token)).send({ onHand: 14, reason: 'Réception' }).expect(200);
    expect(stock.body).toMatchObject({ onHand: 14, reserved: 0, available: 14 });
    expect(await prisma.stockMovement.count({ where: { inventory: { variant: { publicId: p.variants[0].id } } } })).toBe(1);

    // Événements outbox → index (simulation du worker)
    const events = await prisma.outboxEvent.findMany({ where: { aggregateId: p.id }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.eventType)).toEqual(['product.submitted', 'product.rejected', 'product.submitted', 'product.published', 'product.stock_changed']);
    expect(await indexer.syncProduct(p.id, true)).toBe('upserted');

    const byParent = await http().get('/v1/public/products').query({ category: parentCat, inStock: 'true', sort: 'price_asc' }).expect(200);
    expect(byParent.body.data.map((x: { id: string }) => x.id)).toEqual([p.id]);
    expect(byParent.body.data[0]).toMatchObject({ price: '15000', compareAtPrice: '20000', discountPercent: 25, inStock: true, storeSlug: seller.storeSlug });
    const text = await http().get('/v1/public/products').query({ q: 'hirondelle', priceMax: 10000 }).expect(200);
    expect(text.body.total).toBe(0);
    const suggest = await http().get('/v1/public/search/suggest').query({ q: 'Pagne wax' }).expect(200);
    expect(suggest.body.find((s: { kind: string; id: string }) => s.kind === 'product' && s.id === p.id).href).toBe(`/p/pagne-wax-6-yards-motif-hirondelles-${p.id}`);
    await http().get('/v1/public/products').query({ category: '1 OR 1=1' }).expect(422);

    const detail = await http().get(`/v1/public/products/${p.id}`).expect(200);
    expect(detail.body.variants[0]).toMatchObject({ inStock: true, availableQuantity: 14, lowStock: false });
    expect(detail.body.breadcrumb.map((b: { id: string }) => b.id)).toEqual([parentCat, childCat]);

    // Modification du prix seul : reste en ligne ; modification du titre : retour en modération et retrait de la recherche
    const priced = { ...complete, variants: [{ ...complete.variants[0], price: '14000' }] };
    expect((await http().put(`/v1/seller/products/${p.id}`).set(auth(seller.token)).send(priced).expect(200)).body.status).toBe('PUBLISHED');
    const retitled = await http().put(`/v1/seller/products/${p.id}`).set(auth(seller.token)).send({ ...priced, title: 'Pagne wax 6 yards — nouvelle collection' }).expect(200);
    expect(retitled.body.status).toBe('PENDING_REVIEW');
    expect(await indexer.syncProduct(p.id, true)).toBe('removed');
    await http().get(`/v1/public/products/${p.id}`).expect(404);
    await http().post(`/v1/admin/products/${p.id}/approve`).set(auth(moderator)).expect(200);
    await indexer.syncProduct(p.id, true);

    // Suspension du vendeur : produits masqués, plus de republication possible
    await http().post(`/v1/admin/sellers/${seller.sellerId}/transition`).set(auth(admin)).send({ action: 'SUSPEND', reason: 'Réclamations répétées à vérifier' }).expect(200);
    await indexer.syncSeller(seller.sellerId, true);
    expect((await http().get('/v1/public/products').query({ category: parentCat }).expect(200)).body.total).toBe(0);
    await http().get(`/v1/public/products/${p.id}`).expect(404);
    await http().post(`/v1/seller/products/${p.id}/unpublish`).set(auth(seller.token)).expect(200);
    expect((await http().post(`/v1/seller/products/${p.id}/republish`).set(auth(seller.token)).expect(403)).body.error.code).toBe('SELLER_NOT_APPROVED');
    await http().post(`/v1/admin/sellers/${seller.sellerId}/transition`).set(auth(admin)).send({ action: 'REACTIVATE' }).expect(200);
    await http().post(`/v1/seller/products/${p.id}/republish`).set(auth(seller.token)).expect(200);
    await indexer.syncSeller(seller.sellerId, true);
    expect((await http().get('/v1/public/products').query({ category: parentCat }).expect(200)).body.total).toBe(1);
  });

  it('stock : jamais en dessous des quantités réservées ; SKU unique par boutique ; archivage', async () => {
    const seller = await approvedSeller(admin);
    const img = await productImage(seller.token);
    const sku = `SKU-${ulid().slice(-6)}`;
    const body = { title: 'Beurre de karité pur 500 g', categoryId: childCat, images: [{ key: img }], variants: [variant({ sku })] };
    const p = (await http().post('/v1/seller/products').set(auth(seller.token)).send(body).expect(201)).body;
    expect((await http().post('/v1/seller/products').set(auth(seller.token)).send(body).expect(409)).body.error.code).toBe('SKU_TAKEN');
    await http().put(`/v1/seller/inventory/${p.variants[0].id}`).set(auth(seller.token)).send({ onHand: 10, reason: 'Réception' }).expect(200);
    await prisma.inventory.updateMany({ where: { variant: { publicId: p.variants[0].id } }, data: { reserved: 6 } });
    const below = await http().put(`/v1/seller/inventory/${p.variants[0].id}`).set(auth(seller.token)).send({ onHand: 4, reason: 'Inventaire' }).expect(409);
    expect(below.body.error).toMatchObject({ code: 'STOCK_BELOW_RESERVED', details: { reserved: 6 } });
    await prisma.inventory.updateMany({ where: { variant: { publicId: p.variants[0].id } }, data: { reserved: 0 } });
    expect((await http().delete(`/v1/seller/products/${p.id}`).set(auth(seller.token)).expect(200)).body.status).toBe('ARCHIVED');
    const list = await http().get('/v1/seller/products').set(auth(seller.token)).expect(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).not.toContain(p.id);
  });

  it('boutique : logo vérifié, mode vacances', async () => {
    const seller = await approvedSeller(admin);
    const up = await http().post('/v1/seller/uploads').set(auth(seller.token)).send({ purpose: 'STORE_LOGO' }).expect(201);
    await uploadPresigned(up.body.upload, png(256, 256), 'image/png');
    const s = await http().patch('/v1/seller/store').set(auth(seller.token)).send({ logoKey: up.body.key, vacationMode: true, description: 'Pagnes et tissus' }).expect(200);
    expect(s.body).toMatchObject({ status: 'VACATION', description: 'Pagnes et tissus' });
    expect(s.body.logoUrl).toContain(up.body.key);
    expect((await http().get(`/v1/public/stores/${seller.storeSlug}`).expect(200)).body.onVacation).toBe(true);
  });
});
