import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { imageSize } from 'image-size';
import { ulid } from 'ulid';
import { UPLOAD_RULES, detectFileType, type UploadPurpose } from '../storage/file-inspection';
import { StorageService } from '../storage/storage.service';

const MIN_SIDE: Record<Exclude<UploadPurpose, 'KYC_DOCUMENT'>, number> = { PRODUCT_IMAGE: 500, STORE_LOGO: 200, STORE_BANNER: 800 };
const FOLDER: Record<Exclude<UploadPurpose, 'KYC_DOCUMENT'>, string> = { PRODUCT_IMAGE: 'products', STORE_LOGO: 'store', STORE_BANNER: 'store' };

/** Images publiques des vendeurs (produits, logo, bannière). */
@Injectable()
export class MediaService {
  constructor(private readonly storage: StorageService) {}

  /** La clé est préfixée par l'identifiant du vendeur : un vendeur ne peut jamais rattacher l'image d'un autre. */
  async requestUpload(sellerPublicId: string, purpose: Exclude<UploadPurpose, 'KYC_DOCUMENT'>) {
    const key = `sellers/${sellerPublicId}/${FOLDER[purpose]}/${ulid()}`;
    return { key, upload: await this.storage.presignUpload('public', key, UPLOAD_RULES[purpose].maxBytes) };
  }

  /** Vérifie une image avant de la rattacher : propriétaire, présence, taille, type réel, dimensions minimales. */
  async validateImage(sellerPublicId: string, key: string, purpose: Exclude<UploadPurpose, 'KYC_DOCUMENT'>): Promise<{ width: number; height: number; mime: string }> {
    const fail = (code: string, message: string): never => { throw new UnprocessableEntityException({ code, message, details: { key } }); };
    if (!key.startsWith(`sellers/${sellerPublicId}/${FOLDER[purpose]}/`) || key.includes('..')) fail('IMAGE_NOT_OWNED', 'Image inconnue');
    const head = await this.storage.head('public', key);
    if (!head) return fail('IMAGE_MISSING', 'Image non reçue');
    if (head.size > UPLOAD_RULES[purpose].maxBytes) fail('FILE_TOO_LARGE', 'Image trop volumineuse');
    const data = await this.storage.read('public', key, 'bytes=0-262143');
    const type = detectFileType(data.subarray(0, 16));
    if (!type || !(UPLOAD_RULES[purpose].types as readonly string[]).includes(type)) {
      await this.storage.remove('public', key).catch(() => undefined);
      fail('FILE_TYPE_NOT_ALLOWED', 'Formats acceptés : JPEG, PNG, WebP');
    }
    let dims: { width?: number; height?: number };
    try { dims = imageSize(data); } catch { return fail('IMAGE_UNREADABLE', 'Image illisible'); }
    const min = MIN_SIDE[purpose];
    if (!dims.width || !dims.height || dims.width < min || dims.height < min) fail('IMAGE_TOO_SMALL', `Image trop petite (${min} × ${min} pixels minimum)`);
    return { width: dims.width!, height: dims.height!, mime: type! };
  }

  url(key: string | null | undefined): string | null {
    return key ? this.storage.publicUrl(key) : null;
  }
}
