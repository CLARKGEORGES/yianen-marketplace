import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { once } from 'node:events';
import type { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';

export type Bucket = 'public' | 'private';

/**
 * Lien signé du stockage local : l'équivalent des formulaires et liens présignés S3.
 * u = envoi d'un fichier (taille maximale m), d = consultation d'un fichier privé.
 */
export interface StorageGrant { a: 'u' | 'd'; b: Bucket; k: string; m?: number; e: number }

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*(\/[A-Za-z0-9][A-Za-z0-9_.-]*)*$/;

/** Clé de stockage sûre : segments simples, jamais « .. », ni chemin absolu, ni antislash. */
export function isSafeKey(key: string): boolean {
  return key.length <= 300 && KEY_PATTERN.test(key) && !key.split('/').some((s) => s === '.' || s === '..' || /^\.+$/.test(s));
}

const b64 = (b: Buffer) => b.toString('base64url');

export function signGrant(secret: string, grant: StorageGrant): string {
  const payload = b64(Buffer.from(JSON.stringify(grant), 'utf8'));
  const mac = b64(createHmac('sha256', secret).update(payload).digest());
  return `${payload}.${mac}`;
}

/** Vérifie la signature et l'échéance ; null si le lien est faux, modifié ou expiré. */
export function verifyGrant(secret: string, token: string, nowSeconds = Math.floor(Date.now() / 1000)): StorageGrant | null {
  const [payload, mac, extra] = token.split('.');
  if (!payload || !mac || extra !== undefined || token.length > 2000) return null;
  const expected = createHmac('sha256', secret).update(payload).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let g: StorageGrant;
  try { g = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as StorageGrant; } catch { return null; }
  if ((g.a !== 'u' && g.a !== 'd') || (g.b !== 'public' && g.b !== 'private') || typeof g.k !== 'string' || !isSafeKey(g.k)) return null;
  if (typeof g.e !== 'number' || g.e < nowSeconds) return null;
  if (g.a === 'u' && (typeof g.m !== 'number' || g.m < 1)) return null;
  return g;
}

/** Fichiers sur le disque du serveur : <racine>/public (servi par IIS sous /media) et <racine>/private. */
export class LocalFiles {
  constructor(private readonly root: string) {
    if (!isAbsolute(root)) throw new Error('STORAGE_LOCAL_DIR doit être un chemin absolu');
  }

  /** Chemin d'un fichier, garanti à l'intérieur du dossier du bucket. */
  path(b: Bucket, key: string): string {
    if (!isSafeKey(key)) throw new Error('Clé de stockage invalide');
    const base = resolve(this.root, b);
    const full = resolve(base, ...key.split('/'));
    const rel = relative(base, full);
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) throw new Error('Clé de stockage hors du dossier');
    return full;
  }

  async head(b: Bucket, key: string): Promise<{ size: number } | null> {
    try {
      const s = await stat(this.path(b, key));
      return s.isFile() ? { size: s.size } : null;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  /** Lecture complète, ou d'une plage « bytes=début-fin » (comme S3). */
  async read(b: Bucket, key: string, range?: string): Promise<Buffer> {
    const fh = await open(this.path(b, key), 'r');
    try {
      const size = (await fh.stat()).size;
      let start = 0;
      let end = size - 1;
      const m = range?.match(/^bytes=(\d+)-(\d*)$/);
      if (range && !m) throw new Error('Plage invalide');
      if (m) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
      if (start > end) return Buffer.alloc(0);
      const buf = Buffer.alloc(end - start + 1);
      const { bytesRead } = await fh.read(buf, 0, buf.length, start);
      return buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
  }

  stream(b: Bucket, key: string): Readable {
    return createReadStream(this.path(b, key));
  }

  async remove(b: Bucket, key: string): Promise<void> {
    await rm(this.path(b, key), { force: true });
  }

  /**
   * Écrit un flux dans un fichier temporaire puis le renomme : jamais de fichier à moitié écrit visible.
   * Renvoie false (et n'écrit rien) si le flux dépasse maxBytes.
   */
  async write(b: Bucket, key: string, source: Readable, maxBytes: number): Promise<{ ok: true; size: number } | { ok: false; reason: 'TOO_LARGE' | 'EMPTY' }> {
    const target = this.path(b, key);
    await mkdir(dirname(target), { recursive: true });
    const tmp = `${target}.${randomBytes(6).toString('hex')}.part`;
    let size = 0;
    let tooLarge = false;
    const out = createWriteStream(tmp, { flags: 'wx' });
    try {
      for await (const chunk of source) {
        const c = chunk as Buffer;
        size += c.length;
        if (size > maxBytes) { tooLarge = true; continue; } // on vide le flux sans rien écrire de plus
        if (!out.write(c)) await once(out, 'drain');
      }
      out.end();
      await finished(out);
      if (tooLarge) { await rm(tmp, { force: true }); return { ok: false, reason: 'TOO_LARGE' }; }
      if (size === 0) { await rm(tmp, { force: true }); return { ok: false, reason: 'EMPTY' }; }
      await rename(tmp, target);
      return { ok: true, size };
    } catch (e) {
      out.destroy();
      await rm(tmp, { force: true });
      throw e;
    }
  }
}
