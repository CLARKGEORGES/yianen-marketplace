import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable } from '@nestjs/common';
import { API_ENV, type ApiEnv } from '../config/env';
import { LocalFiles, signGrant, type Bucket } from './local-storage';

export type { Bucket };

const UPLOAD_TTL = 600;

/**
 * Stockage des fichiers, deux pilotes au choix (STORAGE_DRIVER) :
 *  - s3 : S3 en production cloud, MinIO ou moto en développement ;
 *  - local : disque du serveur (hébergement Windows sans S3). Le dossier public est servi par IIS sous /media,
 *    le dossier privé n'est lu que par l'API, au travers de liens signés de courte durée.
 * Dans les deux cas le navigateur envoie le fichier lui-même grâce à un formulaire signé (taille bornée),
 * puis l'API vérifie le contenu réel avant de le rattacher.
 */
@Injectable()
export class StorageService {
  private s3client: S3Client | null = null;
  readonly local: LocalFiles | null;

  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {
    this.local = env.STORAGE_DRIVER === 'local' ? new LocalFiles(env.STORAGE_LOCAL_DIR!) : null;
  }

  get driver(): 's3' | 'local' {
    return this.local ? 'local' : 's3';
  }

  private get s3(): S3Client {
    if (!this.s3client) {
      const env = this.env;
      this.s3client = new S3Client({
        region: env.S3_REGION,
        ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
        forcePathStyle: env.S3_FORCE_PATH_STYLE,
        ...(env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
          ? { credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY } }
          : {}),
      });
    }
    return this.s3client;
  }

  bucket(b: Bucket) {
    return b === 'public' ? this.env.S3_BUCKET_PUBLIC : this.env.S3_BUCKET_PRIVATE;
  }

  private apiLink(kind: 'uploads' | 'files', token: string) {
    return `${this.env.PUBLIC_API_URL!.replace(/\/$/, '')}/v1/storage/${kind}/${token}`;
  }

  /** Formulaire d'envoi direct, valable 10 min, limité en taille. */
  async presignUpload(b: Bucket, key: string, maxBytes: number) {
    if (this.local) {
      const token = signGrant(this.env.STORAGE_SIGNING_KEY!, { a: 'u', b, k: key, m: maxBytes, e: Math.floor(Date.now() / 1000) + UPLOAD_TTL });
      return { url: this.apiLink('uploads', token), fields: {} as Record<string, string>, expiresInSeconds: UPLOAD_TTL };
    }
    const post = await createPresignedPost(this.s3, {
      Bucket: this.bucket(b), Key: key, Expires: UPLOAD_TTL,
      Conditions: [['content-length-range', 1, maxBytes], ['starts-with', '$Content-Type', '']],
    });
    return { url: post.url, fields: post.fields, expiresInSeconds: UPLOAD_TTL };
  }

  async head(b: Bucket, key: string): Promise<{ size: number } | null> {
    if (this.local) return this.local.head(b, key);
    try {
      const h = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket(b), Key: key }));
      return { size: Number(h.ContentLength ?? 0) };
    } catch (e) {
      if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404 || (e as Error).name === 'NotFound') return null;
      throw e;
    }
  }

  async read(b: Bucket, key: string, range?: string): Promise<Buffer> {
    if (this.local) return this.local.read(b, key, range);
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket(b), Key: key, ...(range ? { Range: range } : {}) }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async remove(b: Bucket, key: string) {
    if (this.local) return this.local.remove(b, key);
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket(b), Key: key }));
  }

  /** Lien de consultation temporaire d'un fichier privé (pièces KYC : 5 min). */
  async presignDownload(key: string, seconds = 300): Promise<string> {
    if (this.local) {
      return this.apiLink('files', signGrant(this.env.STORAGE_SIGNING_KEY!, { a: 'd', b: 'private', k: key, e: Math.floor(Date.now() / 1000) + seconds }));
    }
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket('private'), Key: key }), { expiresIn: seconds });
  }

  /** URL publique (CloudFront, ou dossier /media servi par IIS en stockage local). */
  publicUrl(key: string): string {
    return `${this.env.PUBLIC_ASSETS_BASE_URL.replace(/\/$/, '')}/${key}`;
  }
}
