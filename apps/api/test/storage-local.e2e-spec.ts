import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { ulid } from 'ulid';
import { signGrant } from '../src/storage/local-storage';
import { StorageService } from '../src/storage/storage.service';
import { makeActors } from './actors';
import { buildApp, CapturingOtpSender, flushRateLimits } from './helpers';
import { pdf, uploadPresigned } from './fixtures';

/**
 * Stockage local (hébergement Windows sans S3) : le parcours vendeur complet (pièces KYC, image produit)
 * passe par les liens signés de l'API, les fichiers arrivent sur le disque, l'admin consulte une pièce privée.
 */
const DB = process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen';
const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const KEY = 'test-storage-key-test-storage-key-0123456';
const dir = mkdtempSync(join(tmpdir(), 'yianen-storage-'));
let app: NestExpressApplication;
let otp: CapturingOtpSender;
let prisma: PrismaClient;
const A = makeActors(() => ({ app, otp, prisma }));

const filesUnder = (sub: string): string[] => {
  const root = join(dir, sub);
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
};
async function post(url: string, body: Buffer, field = 'file') {
  const form = new FormData();
  form.append(field, new Blob([new Uint8Array(body)], { type: 'application/octet-stream' }), 'f');
  return fetch(url, { method: 'POST', body: form });
}

beforeAll(async () => {
  ({ app, otp } = await buildApp({ STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: dir, STORAGE_SIGNING_KEY: KEY, PUBLIC_API_URL: BASE, PUBLIC_ASSETS_BASE_URL: 'https://www.yianen.test/media' }));
  await app.listen(PORT, '127.0.0.1');
  prisma = createPrismaClient(DB);
  await flushRateLimits();
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); rmSync(dir, { recursive: true, force: true }); });
beforeEach(flushRateLimits);

describe('Stockage local', () => {
  it('parcours vendeur : pièces privées et image publique écrites sur le disque, pièce consultable par l’admin', async () => {
    const admin = await A.staff('SUPER_ADMIN');
    const seller = await A.approvedSeller(admin.token);
    const priv = filesUnder('private');
    expect(priv.length).toBeGreaterThanOrEqual(2);
    expect(priv.every((f) => !f.endsWith('.part'))).toBe(true);

    // Consultation d'une pièce privée par l'admin : lien signé vers l'API, type déduit du contenu
    const detail = await A.http().get(`/v1/admin/sellers/${seller.sellerPublicId}`).set(A.auth(admin.token)).expect(200);
    const link: string = detail.body.documents[0].downloadUrl;
    expect(link.startsWith(`${BASE}/v1/storage/files/`)).toBe(true);
    const file = await fetch(link);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toMatch(/^(application\/pdf|image\/png)/);
    expect(file.headers.get('cache-control')).toContain('no-store');
    // Lien modifié : refusé
    expect((await fetch(link.slice(0, -2) + (link.endsWith('AA') ? 'BB' : 'AA'))).status).toBe(403);

    // Image produit : dossier public, URL publique servie par IIS sous /media
    const cat = (await A.http().post('/v1/admin/categories').set(A.auth(admin.token)).send({ name: `Local ${ulid().slice(-6)}` }).expect(201)).body.id;
    const p = await A.product(seller, admin.token, cat, '12000', 3);
    const pub = await A.http().get(`/v1/public/products/${p.id}`).expect(200);
    const url: string = JSON.stringify(pub.body).match(/https:\/\/www\.yianen\.test\/media\/sellers\/[^"]+/)![0];
    const key = url.replace('https://www.yianen.test/media/', '');
    expect(existsSync(join(dir, 'public', ...key.split('/')))).toBe(true);
  }, 120_000);

  it('liens d’envoi : signature, échéance, taille, type de lien, chemin', async () => {
    const storage = app.get(StorageService);
    const up = await storage.presignUpload('private', `tests/${ulid()}`, 1000);
    expect(up.url.startsWith(`${BASE}/v1/storage/uploads/`)).toBe(true);

    expect((await post(up.url, Buffer.alloc(1001, 1))).status).toBe(413);
    expect((await post(up.url, Buffer.alloc(0))).status).toBe(400);
    expect((await post(up.url, Buffer.alloc(10, 1), 'autre')).status).toBe(400);
    expect(filesUnder('private').filter((f) => f.includes('tests'))).toHaveLength(0); // rien d'écrit, aucun reste .part
    await uploadPresigned(up, pdf(), 'application/pdf');
    expect(filesUnder('private').filter((f) => f.includes('tests'))).toHaveLength(1);

    const now = Math.floor(Date.now() / 1000);
    const expired = signGrant(KEY, { a: 'u', b: 'public', k: `tests/${ulid()}`, m: 1000, e: now - 1 });
    expect((await post(`${BASE}/v1/storage/uploads/${expired}`, Buffer.alloc(10, 1))).status).toBe(403);
    const forged = signGrant('autre-cle-autre-cle-autre-cle-autre-cle', { a: 'u', b: 'public', k: `tests/${ulid()}`, m: 1000, e: now + 60 });
    expect((await post(`${BASE}/v1/storage/uploads/${forged}`, Buffer.alloc(10, 1))).status).toBe(403);
    const traversal = signGrant(KEY, { a: 'u', b: 'public', k: '../../evil', m: 1000, e: now + 60 });
    expect((await post(`${BASE}/v1/storage/uploads/${traversal}`, Buffer.alloc(10, 1))).status).toBe(403);
    // Un lien de consultation ne permet pas d'envoyer, et inversement
    const download = signGrant(KEY, { a: 'd', b: 'private', k: 'tests/x', e: now + 60 });
    expect((await post(`${BASE}/v1/storage/uploads/${download}`, Buffer.alloc(10, 1))).status).toBe(403);
    expect((await fetch(up.url.replace('/uploads/', '/files/'))).status).toBe(403);
    expect((await fetch(`${BASE}/v1/storage/files/${signGrant(KEY, { a: 'd', b: 'private', k: 'tests/absent', e: now + 60 })}`)).status).toBe(404);
    expect(existsSync(join(dir, '..', 'evil'))).toBe(false);
  }, 60_000);

  it('image refusée (faux PNG) : supprimée du disque', async () => {
    const admin = await A.staff('SUPER_ADMIN');
    const seller = await A.approvedSeller(admin.token);
    const before = filesUnder('public').length;
    const up = await A.http().post('/v1/seller/uploads').set(A.auth(seller.token)).send({ purpose: 'PRODUCT_IMAGE' }).expect(201);
    await uploadPresigned(up.body.upload, Buffer.from('<html><script>alert(1)</script></html>'), 'image/png');
    expect(filesUnder('public').length).toBe(before + 1);
    const cat = (await A.http().post('/v1/admin/categories').set(A.auth(admin.token)).send({ name: `Local ${ulid().slice(-6)}` }).expect(201)).body.id;
    const r = await A.http().post('/v1/seller/products').set(A.auth(seller.token)).send({
      title: `Pagne ${ulid().slice(-6)}`, categoryId: cat, description: '<p>Pagne 100 % coton, impression double face.</p>', images: [{ key: up.body.key }],
      variants: [{ sku: `SKU-${ulid().slice(-8)}`, price: '9000', weightKg: '0.5', lengthCm: 30, widthCm: 25, heightCm: 4 }],
    }).expect(422);
    expect(r.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    expect(filesUnder('public').length).toBe(before);
  }, 120_000);
});
