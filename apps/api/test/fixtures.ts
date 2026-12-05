import { deflateSync } from 'node:zlib';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';

/** PNG valide d'une couleur unie (encodeur minimal) pour les tests d'images. */
export function png(width: number, height: number, rgb: [number, number, number] = [200, 120, 40]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3).map((_, i) => rgb[i % 3]!)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export const pdf = (extra = '') => Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n${extra}\n%%EOF\n`);

/** Envoi direct vers S3 avec le formulaire présigné renvoyé par l'API (comme le ferait le navigateur). */
export async function uploadPresigned(upload: { url: string; fields: Record<string, string> }, body: Buffer, contentType: string) {
  const form = new FormData();
  for (const [k, v] of Object.entries(upload.fields)) form.append(k, v);
  form.append('Content-Type', contentType);
  form.append('file', new Blob([new Uint8Array(body)], { type: contentType }), 'fichier');
  const res = await fetch(upload.url, { method: 'POST', body: form });
  if (res.status >= 300) throw new Error(`Envoi S3 refusé : ${res.status} ${await res.text()}`);
}

export async function ensureBuckets() {
  const s3 = new S3Client({ region: 'us-east-1', endpoint: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000', forcePathStyle: true, credentials: { accessKeyId: 'test', secretAccessKey: 'testtest' } });
  for (const b of ['test-yianen-public', 'test-yianen-private']) await s3.send(new CreateBucketCommand({ Bucket: b })).catch(() => undefined);
}
