import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { isSafeKey, LocalFiles, signGrant, verifyGrant } from './local-storage';

const KEY = 'cle-de-test-cle-de-test-cle-de-test-01';

describe('clés de stockage', () => {
  it('acceptent les clés produites par l’API', () => {
    expect(isSafeKey('sellers/01JABC/products/01JXYZ')).toBe(true);
    expect(isSafeKey('kyc/01JABC/ID_CARD-01J.pdf')).toBe(true);
  });
  it('refusent toute tentative de sortie du dossier', () => {
    for (const k of ['../x', 'a/../b', '/etc/passwd', 'a\\b', 'C:/x', 'a//b', '.', 'a/./b', '.hidden', 'a/...', '', 'a/b/']) expect(isSafeKey(k)).toBe(false);
  });
});

describe('liens signés', () => {
  const now = 1_800_000_000;
  it('aller-retour, échéance, falsification', () => {
    const t = signGrant(KEY, { a: 'u', b: 'public', k: 'a/b', m: 10, e: now + 60 });
    expect(verifyGrant(KEY, t, now)).toEqual({ a: 'u', b: 'public', k: 'a/b', m: 10, e: now + 60 });
    expect(verifyGrant(KEY, t, now + 61)).toBeNull();
    expect(verifyGrant('une-autre-cle-une-autre-cle-une-autre', t, now)).toBeNull();
    const [p, m] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ a: 'u', b: 'private', k: 'a/b', m: 10, e: now + 60 })).toString('base64url');
    expect(verifyGrant(KEY, `${forged}.${m}`, now)).toBeNull();
    expect(verifyGrant(KEY, `${p}.${m}.x`, now)).toBeNull();
    expect(verifyGrant(KEY, 'n-importe-quoi', now)).toBeNull();
  });
  it('refuse une clé dangereuse même correctement signée', () => {
    expect(verifyGrant(KEY, signGrant(KEY, { a: 'd', b: 'private', k: '../secrets', e: now + 60 }), now)).toBeNull();
  });
});

describe('fichiers locaux', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yianen-lf-'));
  const files = new LocalFiles(dir);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('écrit, lit une plage, supprime', async () => {
    expect(await files.write('public', 'a/b/c', Readable.from([Buffer.from('bonjour'), Buffer.from(' le monde')]), 100)).toEqual({ ok: true, size: 16 });
    expect(await files.head('public', 'a/b/c')).toEqual({ size: 16 });
    expect((await files.read('public', 'a/b/c', 'bytes=0-6')).toString()).toBe('bonjour');
    expect((await files.read('public', 'a/b/c')).toString()).toBe('bonjour le monde');
    await files.remove('public', 'a/b/c');
    expect(await files.head('public', 'a/b/c')).toBeNull();
  });
  it('trop gros ou vide : rien n’est écrit', async () => {
    expect(await files.write('private', 'x', Readable.from([Buffer.alloc(60), Buffer.alloc(60)]), 100)).toEqual({ ok: false, reason: 'TOO_LARGE' });
    expect(await files.write('private', 'y', Readable.from([]), 100)).toEqual({ ok: false, reason: 'EMPTY' });
    expect(await files.head('private', 'x')).toBeNull();
    expect(await files.head('private', 'y')).toBeNull();
  });
  it('refuse un dossier racine relatif et une clé hors du dossier', () => {
    expect(() => new LocalFiles('relatif')).toThrow();
    expect(() => files.path('public', '../x')).toThrow();
  });
});
