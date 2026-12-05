/** Types de fichiers acceptés, reconnus par leur signature binaire (« magic bytes ») et non par l'extension ou l'en-tête déclaré. */
export type DetectedType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';

export function detectFileType(head: Uint8Array): DetectedType | null {
  const b = (i: number) => head[i];
  if (b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46 && b(4) === 0x2d) return 'application/pdf'; // %PDF-
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47 && b(4) === 0x0d && b(5) === 0x0a && b(6) === 0x1a && b(7) === 0x0a) return 'image/png';
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'image/webp';
  return null;
}

export const UPLOAD_RULES = {
  KYC_DOCUMENT: { types: ['application/pdf', 'image/jpeg', 'image/png'] as DetectedType[], maxBytes: 10 * 1024 * 1024 },
  PRODUCT_IMAGE: { types: ['image/jpeg', 'image/png', 'image/webp'] as DetectedType[], maxBytes: 5 * 1024 * 1024 },
  STORE_LOGO: { types: ['image/jpeg', 'image/png', 'image/webp'] as DetectedType[], maxBytes: 2 * 1024 * 1024 },
  STORE_BANNER: { types: ['image/jpeg', 'image/png', 'image/webp'] as DetectedType[], maxBytes: 5 * 1024 * 1024 },
} as const;
export type UploadPurpose = keyof typeof UPLOAD_RULES;

export const EXTENSIONS: Record<DetectedType, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
