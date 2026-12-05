import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createPrismaClient, type PrismaClient } from '@yianen/database';
import { ulid } from 'ulid';
import { PasswordService } from '../src/security/password.service';
import { buildApp, CapturingOtpSender, cookiesOf, flushRateLimits, PASSWORD, uniqueEmail, uniquePhone } from './helpers';

let app: NestExpressApplication;
let otp: CapturingOtpSender;
let prisma: PrismaClient;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  ({ app, otp } = await buildApp());
  prisma = createPrismaClient(process.env.DATABASE_URL ?? 'mysql://yianen_app:devpass@127.0.0.1:3306/yianen');
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });
beforeEach(flushRateLimits);

/** Inscription + vérification + connexion ; renvoie jetons et cookies. */
async function signUp(opts: { email?: string; phone?: string } = {}) {
  const phone = opts.phone ?? (opts.email ? undefined : uniquePhone());
  const body = { firstName: 'Aya', lastName: 'Koné', password: PASSWORD, ...(opts.email ? { email: opts.email } : {}), ...(phone ? { phone } : {}) };
  await http().post('/v1/auth/register').send(body).expect(202);
  const identifier = opts.email ?? phone!;
  const target = opts.email ?? `+225${phone}`;
  await http().post('/v1/auth/verify').send({ identifier, code: otp.last(target) }).expect(200);
  return login(identifier);
}
async function login(identifier: string, password = PASSWORD) {
  const res = await http().post('/v1/auth/login').send({ identifier, password }).expect(200);
  const c = cookiesOf(res);
  return { identifier, access: res.body.accessToken as string, refresh: c.yn_rt!.value, csrf: c.yn_csrf!.value, user: res.body.user, raw: res };
}
const refreshCall = (refresh: string, csrf?: string) => {
  const r = http().post('/v1/auth/refresh').set('Cookie', [`yn_rt=${refresh}`, ...(csrf ? [`yn_csrf=${csrf}`] : [])]);
  return csrf ? r.set('X-CSRF-Token', csrf) : r;
};
async function makeUserWithRole(roleCode: string) {
  const email = uniqueEmail();
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  await prisma.user.create({ data: { publicId: ulid(), email, passwordHash: await new PasswordService().hash(PASSWORD), emailVerifiedAt: new Date(), firstName: 'Staff', userRoles: { create: { roleId: role.id } } } });
  return login(email);
}

describe('Inscription, vérification, connexion', () => {
  it('parcours complet par téléphone', async () => {
    const phone = uniquePhone();
    const reg = await http().post('/v1/auth/register').send({ firstName: 'Aya', lastName: 'Koné', phone, password: PASSWORD }).expect(202);
    expect(reg.body.status).toBe('accepted');
    const code = otp.last(`+225${phone}`, 'VERIFY_PHONE');
    expect(code).toMatch(/^\d{6}$/);

    const notVerified = await http().post('/v1/auth/login').send({ identifier: phone, password: PASSWORD }).expect(403);
    expect(notVerified.body.error.code).toBe('ACCOUNT_NOT_VERIFIED');

    const wrong = code === '000000' ? '111111' : '000000';
    expect((await http().post('/v1/auth/verify').send({ identifier: phone, code: wrong }).expect(422)).body.error.code).toBe('OTP_INVALID');
    await http().post('/v1/auth/verify').send({ identifier: phone, code }).expect(200);
    await http().post('/v1/auth/verify').send({ identifier: phone, code }).expect(422); // usage unique

    const s = await login(phone);
    expect(s.user).toMatchObject({ phone: `+225${phone}`, phoneVerified: true, roles: ['CUSTOMER'] });
    const c = cookiesOf(s.raw);
    expect(c.yn_rt!.attrs).toMatch(/HttpOnly/);
    expect(c.yn_rt!.attrs).toMatch(/Path=\/v1\/auth/);
    expect(c.yn_rt!.attrs).toMatch(/SameSite=Strict/);
    expect(c.yn_csrf!.attrs).not.toMatch(/HttpOnly/);

    const me = await http().get('/v1/me').set('Authorization', `Bearer ${s.access}`).expect(200);
    expect(me.body.permissions).toEqual([]);
    expect(JSON.stringify(me.body)).not.toMatch(/password/i);
  });

  it('pas d’énumération : inscription en double = même réponse, aucun code envoyé', async () => {
    const email = uniqueEmail();
    await signUp({ email });
    const before = otp.sent.length;
    const r = await http().post('/v1/auth/register').send({ firstName: 'X', lastName: 'Y', email, password: PASSWORD }).expect(202);
    expect(r.body.status).toBe('accepted');
    expect(otp.sent.length).toBe(before);
    const unknown = await http().post('/v1/auth/otp').send({ identifier: uniqueEmail(), purpose: 'PASSWORD_RESET' }).expect(202);
    expect(unknown.body).toEqual(r.body);
    const bad = await http().post('/v1/auth/login').send({ identifier: uniqueEmail(), password: PASSWORD }).expect(401);
    const badPwd = await http().post('/v1/auth/login').send({ identifier: email, password: 'Mauvais2026!' }).expect(401);
    expect(bad.body.error.code).toBe(badPwd.body.error.code);
  });

  it('validation : erreurs par champ', async () => {
    const r = await http().post('/v1/auth/register').send({ firstName: '', lastName: 'K', phone: '0907', password: 'court' }).expect(422);
    expect(r.body.error.details.map((d: { path: string }) => d.path)).toEqual(expect.arrayContaining(['firstName', 'phone', 'password']));
  });

  it('routes protégées : jeton absent, falsifié ou mal formé → 401', async () => {
    await http().get('/v1/me').expect(401);
    const s = await signUp();
    const tampered = s.access.slice(0, -3) + (s.access.endsWith('abc') ? 'xyz' : 'abc');
    expect((await http().get('/v1/me').set('Authorization', `Bearer ${tampered}`).expect(401)).body.error.code).toBe('ACCESS_TOKEN_INVALID');
    await http().get('/v1/me').set('Authorization', s.access).expect(401);
  });
});

describe('Jetons de rafraîchissement', () => {
  it('rotation avec CSRF obligatoire', async () => {
    const s = await signUp();
    expect((await refreshCall(s.refresh).expect(403)).body.error.code).toBe('CSRF_INVALID');
    expect((await refreshCall(s.refresh, s.csrf).set('X-CSRF-Token', 'autre').expect(403)).body.error.code).toBe('CSRF_INVALID');
    const r = await refreshCall(s.refresh, s.csrf).expect(200);
    const next = cookiesOf(r).yn_rt!.value;
    expect(next).not.toBe(s.refresh);
    await http().get('/v1/me').set('Authorization', `Bearer ${r.body.accessToken}`).expect(200);
  });

  it('réutilisation d’un jeton consommé (vol) : toute la session est révoquée', async () => {
    const s = await signUp();
    const r1 = await refreshCall(s.refresh, s.csrf).expect(200);
    const legit = cookiesOf(r1).yn_rt!.value;
    const reuse = await refreshCall(s.refresh, s.csrf).expect(401);
    expect(reuse.body.error.code).toBe('REFRESH_TOKEN_REUSED');
    await refreshCall(legit, s.csrf).expect(401); // le jeton « légitime » est aussi révoqué
    await http().get('/v1/me').set('Authorization', `Bearer ${r1.body.accessToken}`).expect(401); // accès coupé immédiatement
    const audit = await prisma.auditLog.findFirst({ where: { action: 'auth.refresh_reuse_detected', resourceId: s.user ? undefined : undefined }, orderBy: { id: 'desc' } });
    expect(audit).not.toBeNull();
  });

  it('deux rafraîchissements simultanés avec le même jeton : un seul réussit', async () => {
    const s = await signUp();
    const results = await Promise.all([refreshCall(s.refresh, s.csrf), refreshCall(s.refresh, s.csrf)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('déconnexion : la session ne peut plus être utilisée', async () => {
    const s = await signUp();
    await http().post('/v1/auth/logout').set('Cookie', [`yn_rt=${s.refresh}`, `yn_csrf=${s.csrf}`]).set('X-CSRF-Token', s.csrf).expect(200);
    await http().get('/v1/me').set('Authorization', `Bearer ${s.access}`).expect(401);
    await refreshCall(s.refresh, s.csrf).expect(401);
  });
});

describe('Protection contre la force brute', () => {
  it('verrouillage après 5 échecs, même avec le bon mot de passe ensuite', async () => {
    const s = await signUp({ email: uniqueEmail() });
    for (let i = 0; i < 5; i++) await http().post('/v1/auth/login').send({ identifier: s.identifier, password: 'Mauvais2026!' }).expect(401);
    const locked = await http().post('/v1/auth/login').send({ identifier: s.identifier, password: PASSWORD }).expect(423);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
    const user = await prisma.user.findFirstOrThrow({ where: { email: s.identifier } });
    expect(await prisma.auditLog.count({ where: { resourceId: user.publicId, action: 'auth.account_locked' } })).toBe(1);
  });

  it('limitation de débit par compte visé : 429 + Retry-After', async () => {
    const email = uniqueEmail();
    let last;
    for (let i = 0; i < 11; i++) last = await http().post('/v1/auth/login').send({ identifier: email, password: 'Mauvais2026!' });
    expect(last!.status).toBe(429);
    expect(Number(last!.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('code OTP : 5 essais maximum, puis même le bon code est refusé', async () => {
    const phone = uniquePhone();
    await http().post('/v1/auth/register').send({ firstName: 'A', lastName: 'B', phone, password: PASSWORD }).expect(202);
    const code = otp.last(`+225${phone}`)!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await http().post('/v1/auth/verify').send({ identifier: phone, code: wrong }).expect(422);
    await http().post('/v1/auth/verify').send({ identifier: phone, code }).expect(422);
  });

  it('nouveau code : délai d’une minute entre deux envois', async () => {
    const phone = uniquePhone();
    await http().post('/v1/auth/register').send({ firstName: 'A', lastName: 'B', phone, password: PASSWORD }).expect(202);
    const r = await http().post('/v1/auth/otp').send({ identifier: phone, purpose: 'VERIFY' }).expect(429);
    expect(r.body.error.code).toBe('OTP_COOLDOWN');
  });
});

describe('Mot de passe', () => {
  it('oublié : réinitialisation par code, toutes les sessions fermées', async () => {
    const s = await signUp({ email: uniqueEmail() });
    await prisma.otpCode.updateMany({ where: { target: s.identifier }, data: { createdAt: new Date(Date.now() - 120_000) } }); // fin du délai de renvoi
    await http().post('/v1/auth/otp').send({ identifier: s.identifier, purpose: 'PASSWORD_RESET' }).expect(202);
    const code = otp.last(s.identifier, 'PASSWORD_RESET')!;
    await http().post('/v1/auth/password/reset').send({ identifier: s.identifier, code, newPassword: 'Nouveau2026!x' }).expect(200);
    await http().get('/v1/me').set('Authorization', `Bearer ${s.access}`).expect(401);
    await http().post('/v1/auth/login').send({ identifier: s.identifier, password: PASSWORD }).expect(401);
    await login(s.identifier, 'Nouveau2026!x');
  });

  it('changement : les autres appareils sont déconnectés, pas l’appareil courant', async () => {
    const a = await signUp({ email: uniqueEmail() });
    const b = await login(a.identifier);
    await http().post('/v1/me/password').set('Authorization', `Bearer ${a.access}`).send({ currentPassword: 'faux', newPassword: 'Nouveau2026!x' }).expect(422);
    await http().post('/v1/me/password').set('Authorization', `Bearer ${a.access}`).send({ currentPassword: PASSWORD, newPassword: 'Nouveau2026!x' }).expect(200);
    await http().get('/v1/me').set('Authorization', `Bearer ${a.access}`).expect(200);
    await http().get('/v1/me').set('Authorization', `Bearer ${b.access}`).expect(401);
  });

  it('sessions : liste des appareils, impossible de fermer celle d’un autre utilisateur', async () => {
    const a = await signUp();
    const other = await signUp();
    const list = await http().get('/v1/me/sessions').set('Authorization', `Bearer ${a.access}`).expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].current).toBe(true);
    const otherSessions = await http().get('/v1/me/sessions').set('Authorization', `Bearer ${other.access}`).expect(200);
    await http().delete(`/v1/me/sessions/${otherSessions.body[0].publicId}`).set('Authorization', `Bearer ${a.access}`).expect(404);
    await http().get('/v1/me').set('Authorization', `Bearer ${other.access}`).expect(200);
  });
});

describe('Permissions (RBAC) et audit', () => {
  it('un client n’accède pas à l’administration', async () => {
    const s = await signUp();
    expect((await http().get('/v1/admin/roles').set('Authorization', `Bearer ${s.access}`).expect(403)).body.error.code).toBe('FORBIDDEN');
  });

  it('attribution et retrait d’un rôle : effet immédiat, journalisé', async () => {
    const admin = await makeUserWithRole('SUPER_ADMIN');
    const customer = await signUp();
    const roles = await http().get('/v1/admin/roles').set('Authorization', `Bearer ${admin.access}`).expect(200);
    expect(roles.body.find((r: { code: string }) => r.code === 'FINANCE_MANAGER').permissions).toContain('payouts:approve');

    await http().get('/v1/admin/audit-logs').set('Authorization', `Bearer ${customer.access}`).expect(403);
    await http().post(`/v1/admin/users/${customer.user.publicId}/roles`).set('Authorization', `Bearer ${admin.access}`).send({ roleCode: 'FINANCE_MANAGER' }).expect(200);
    await http().get('/v1/admin/audit-logs').set('Authorization', `Bearer ${customer.access}`).expect(200); // même jeton, droits mis à jour
    await http().post(`/v1/admin/users/${customer.user.publicId}/roles`).set('Authorization', `Bearer ${admin.access}`).send({ roleCode: 'FINANCE_MANAGER' }).expect(409);

    await http().delete(`/v1/admin/users/${customer.user.publicId}/roles/FINANCE_MANAGER`).set('Authorization', `Bearer ${admin.access}`).expect(200);
    await http().get('/v1/admin/audit-logs').set('Authorization', `Bearer ${customer.access}`).expect(403);

    const logs = await http().get('/v1/admin/audit-logs').query({ resourceId: customer.user.publicId }).set('Authorization', `Bearer ${admin.access}`).expect(200);
    expect(logs.body.data.map((l: { action: string }) => l.action)).toEqual(expect.arrayContaining(['access.role_granted', 'access.role_revoked', 'auth.phone_verified', 'auth.register']));
    expect(JSON.stringify(logs.body)).not.toContain(PASSWORD);
  });

  it('règles de sécurité sur les rôles', async () => {
    const finance = await makeUserWithRole('FINANCE_MANAGER');
    const admin = await makeUserWithRole('SUPER_ADMIN');
    const target = await signUp();
    // la finance ne peut pas attribuer de rôle
    await http().post(`/v1/admin/users/${target.user.publicId}/roles`).set('Authorization', `Bearer ${finance.access}`).send({ roleCode: 'ADMIN' }).expect(403);
    // rôle de boutique sans boutique
    const r = await http().post(`/v1/admin/users/${target.user.publicId}/roles`).set('Authorization', `Bearer ${admin.access}`).send({ roleCode: 'SELLER_STAFF' }).expect(400);
    expect(r.body.error.code).toBe('SELLER_REQUIRED');
    await http().post(`/v1/admin/users/${target.user.publicId}/roles`).set('Authorization', `Bearer ${admin.access}`).send({ roleCode: 'INEXISTANT' }).expect(404);
  });

  it('compte désactivé : accès coupé immédiatement', async () => {
    const admin = await makeUserWithRole('SUPER_ADMIN');
    const victim = await signUp();
    await http().post(`/v1/admin/users/${admin.user.publicId}/disable`).set('Authorization', `Bearer ${admin.access}`).expect(409);
    await http().post(`/v1/admin/users/${victim.user.publicId}/disable`).set('Authorization', `Bearer ${admin.access}`).expect(200);
    await http().get('/v1/me').set('Authorization', `Bearer ${victim.access}`).expect(401);
    await http().post('/v1/auth/login').send({ identifier: victim.identifier, password: PASSWORD }).expect(403);
  });
});

describe('Contenu du jeton d’accès', () => {
  it('ne contient aucun identifiant interne', async () => {
    const s = await signUp();
    const payload = JSON.parse(Buffer.from(s.access.split('.')[1]!, 'base64url').toString());
    expect(Object.keys(payload).sort()).toEqual(['aud', 'exp', 'iat', 'iss', 'sid', 'sub']);
    expect(payload.sub).toMatch(/^[0-9A-Z]{26}$/);
    expect(payload.exp - payload.iat).toBe(900);
  });
});
