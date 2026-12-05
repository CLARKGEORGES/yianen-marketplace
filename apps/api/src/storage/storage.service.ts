import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable } from '@nestjs/common';
import { API_ENV, type ApiEnv } from '../config/env';

export type Bucket = 'public' | 'private';

/**
 * Stockage S3 (S3 en production, MinIO en développement).
 * Les fichiers ne transitent pas par l'API : le navigateur les envoie directement grâce à un
 * formulaire présigné (taille et type bornés par S3), puis l'API vérifie le contenu réel.
 */
@Injectable()
export class StorageService {
  readonly s3: S3Client;

  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {
    this.s3 = new S3Client({
      region: env.S3_REGION,
      ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      ...(env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
        ? { credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY } }
        : {}),
    });
  }

  bucket(b: Bucket) {
    return b === 'public' ? this.env.S3_BUCKET_PUBLIC : this.env.S3_BUCKET_PRIVATE;
  }

  /** Formulaire d'envoi direct, valable 10 min, limité en taille. */
  async presignUpload(b: Bucket, key: string, maxBytes: number) {
    const post = await createPresignedPost(this.s3, {
      Bucket: this.bucket(b), Key: key, Expires: 600,
      Conditions: [['content-length-range', 1, maxBytes], ['starts-with', '$Content-Type', '']],
    });
    return { url: post.url, fields: post.fields, expiresInSeconds: 600 };
  }

  async head(b: Bucket, key: string): Promise<{ size: number } | null> {
    try {
      const h = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket(b), Key: key }));
      return { size: Number(h.ContentLength ?? 0) };
    } catch (e) {
      if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404 || (e as Error).name === 'NotFound') return null;
      throw e;
    }
  }

  async read(b: Bucket, key: string, range?: string): Promise<Buffer> {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket(b), Key: key, ...(range ? { Range: range } : {}) }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async remove(b: Bucket, key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket(b), Key: key }));
  }

  /** Lien de consultation temporaire (pièces KYC : 5 min, bucket privé). */
  presignDownload(key: string, seconds = 300): Promise<string> {
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket('private'), Key: key }), { expiresIn: seconds });
  }

  /** URL publique (CloudFront en production). */
  publicUrl(key: string): string {
    return `${this.env.PUBLIC_ASSETS_BASE_URL.replace(/\/$/, '')}/${key}`;
  }
}
