import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaClient } from '@yianen/database';
import { ulid } from 'ulid';
import { PasswordService } from '../src/security/password.service';
import { CapturingOtpSender, PASSWORD, uniqueEmail, uniquePhone } from './helpers';
import { pdf, png, uploadPresigned } from './fixtures';

/** Acteurs de test (client, personnel, vendeur approuvé, produit publié, achat) construits par l'API réelle. */
export function makeActors(ctx: () => { app: NestExpressApplication; otp: CapturingOtpSender; prisma: PrismaClient }) {
  const http = () => request(ctx().app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const key = () => `test-${ulid()}`;
  const prismaProxy = new Proxy({}, { get: (_t, p) => (ctx().prisma as never)[p] }) as PrismaClient;
  const otpProxy = { last: (t: string) => ctx().otp.last(t) };
  return ((prisma: PrismaClient, otp: { last: (t: string) => string | undefined }) => {
    async function customer() {
      const phone = uniquePhone();
      await http().post('/v1/auth/register').send({ firstName: 'Awa', lastName: 'Traoré', phone, password: PASSWORD }).expect(202);
      await http().post('/v1/auth/verify').send({ identifier: phone, code: otp.last(`+225${phone}`) }).expect(200);
      const r = await http().post('/v1/auth/login').send({ identifier: phone, password: PASSWORD }).expect(200);
      return { token: r.body.accessToken as string, userId: (await prisma.user.findUniqueOrThrow({ where: { publicId: r.body.user.publicId } })).id };
    }
    async function staff(role: string) {
      const email = uniqueEmail();
      const r = await prisma.role.findUniqueOrThrow({ where: { code: role } });
      const u = await prisma.user.create({ data: { publicId: ulid(), email, passwordHash: await new PasswordService().hash(PASSWORD), emailVerifiedAt: new Date(), userRoles: { create: { roleId: r.id } } } });
      return { token: (await http().post('/v1/auth/login').send({ identifier: email, password: PASSWORD }).expect(200)).body.accessToken as string, userId: u.id };
    }
    const locationId = async (name = 'Cocody') => (await prisma.deliveryLocation.findFirstOrThrow({ where: { name } })).id.toString();
    async function uploadDoc(token: string, documentType: string, body: Buffer, mime: string) {
      const r = await http().post('/v1/seller/application/documents').set(auth(token)).send({ documentType }).expect(201);
      await uploadPresigned(r.body.upload, body, mime);
      await http().post(`/v1/seller/application/documents/${r.body.documentId}/confirm`).set(auth(token)).expect(200);
    }
    async function approvedSeller(admin: string) {
      const c = await customer();
      const a = await http().put('/v1/seller/application').set(auth(c.token)).send({
        type: 'INDIVIDUAL', legalName: 'Koné Mariam', store: { name: `Boutique ${ulid().slice(-6)}` },
        pickup: { locationId: await locationId('Yopougon'), street: 'Siporex', landmark: 'Face à la pharmacie', recipientName: 'Mariam', phone: '0707000001' },
      }).expect(200);
      await uploadDoc(c.token, 'ID_CARD', pdf(), 'application/pdf');
      await uploadDoc(c.token, 'PROOF_OF_ADDRESS', png(300, 300), 'image/png');
      await http().post('/v1/seller/application/submit').set(auth(c.token)).expect(200);
      const detail = await http().get(`/v1/admin/sellers/${a.body.id}`).set(auth(admin)).expect(200);
      for (const d of detail.body.documents) await http().post(`/v1/admin/sellers/${a.body.id}/documents/${d.id}/review`).set(auth(admin)).send({ decision: 'ACCEPTED' }).expect(200);
      await http().post(`/v1/admin/sellers/${a.body.id}/transition`).set(auth(admin)).send({ action: 'APPROVE' }).expect(200);
      return { ...c, sellerPublicId: a.body.id as string };
    }
    /** Produit publié (passé par la modération) avec un stock donné. */
    async function product(seller: { token: string }, admin: string, categoryId: string, price: string, stock: number) {
      const up = await http().post('/v1/seller/uploads').set(auth(seller.token)).send({ purpose: 'PRODUCT_IMAGE' }).expect(201);
      await uploadPresigned(up.body.upload, png(800, 800), 'image/png');
      const p = await http().post('/v1/seller/products').set(auth(seller.token)).send({
        title: `Pagne wax ${ulid().slice(-6)}`, categoryId, description: '<p>Pagne 100 % coton, impression double face, 6 yards.</p>', images: [{ key: up.body.key }],
        variants: [{ sku: `SKU-${ulid().slice(-8)}`, price, weightKg: '0.6', lengthCm: 30, widthCm: 25, heightCm: 4 }],
      }).expect(201);
      await http().post(`/v1/seller/products/${p.body.id}/submit`).set(auth(seller.token)).expect(200);
      await http().post(`/v1/admin/products/${p.body.id}/approve`).set(auth(admin)).expect(200);
      await http().put(`/v1/seller/inventory/${p.body.variants[0].id}`).set(auth(seller.token)).send({ onHand: stock, reason: 'Réception' }).expect(200);
      return { id: p.body.id as string, variantId: p.body.variants[0].id as string };
    }
    async function addressOf(token: string, name = 'Cocody') {
      return (await http().post('/v1/me/addresses').set(auth(token)).send({ recipientName: 'Awa Traoré', phone: '0707112233', locationId: await locationId(name), street: 'Riviera 3', landmark: 'Près du supermarché' }).expect(201)).body.id as string;
    }
    const inventory = (variantId: string) => prisma.inventory.findFirstOrThrow({ where: { variant: { publicId: variantId } } });
    async function buy(token: string, items: { variantId: string; quantity: number }[], paymentMethod = 'ORANGE_MONEY', couponCode?: string) {
      for (const it of items) await http().post('/v1/cart/items').set(auth(token)).send(it).expect(201);
      const addressId = await addressOf(token);
      const pv = await http().post('/v1/me/checkout/preview').set(auth(token)).send({ addressId, paymentMethod, couponCode }).expect(200);
      return { addressId, preview: pv.body, place: (k = key()) => http().post('/v1/me/checkout').set(auth(token)).set('Idempotency-Key', k).send({ addressId, paymentMethod, couponCode, expectedTotal: pv.body.total }) };
    }
    return { http, auth, key, customer, staff, locationId, approvedSeller, product, addressOf, inventory, buy };
  })(prismaProxy, otpProxy);
}
