import { DomainError } from './money';

// ---------------------------------------------------------------------------
// Cycle de vie d'un vendeur
// ---------------------------------------------------------------------------
export type SellerStatus = 'DRAFT' | 'PENDING' | 'NEEDS_COMPLETION' | 'APPROVED' | 'SUSPENDED' | 'REJECTED' | 'CLOSED';
export type SellerAction = 'SUBMIT' | 'REQUEST_COMPLETION' | 'APPROVE' | 'REJECT' | 'SUSPEND' | 'REACTIVATE' | 'CLOSE' | 'REOPEN';

const SELLER_TRANSITIONS: Record<SellerAction, Partial<Record<SellerStatus, SellerStatus>>> = {
  SUBMIT: { DRAFT: 'PENDING', NEEDS_COMPLETION: 'PENDING' },
  REQUEST_COMPLETION: { PENDING: 'NEEDS_COMPLETION' },
  APPROVE: { PENDING: 'APPROVED' },
  REJECT: { PENDING: 'REJECTED', NEEDS_COMPLETION: 'REJECTED' },
  SUSPEND: { APPROVED: 'SUSPENDED' },
  REACTIVATE: { SUSPENDED: 'APPROVED' },
  CLOSE: { APPROVED: 'CLOSED', SUSPENDED: 'CLOSED' },
  // Nouvelle candidature après un refus (sous réserve du délai paramétré)
  REOPEN: { REJECTED: 'DRAFT' },
};

/** Actions qui exigent un motif écrit (historisé et communiqué au vendeur). */
export const SELLER_ACTIONS_REQUIRING_REASON: SellerAction[] = ['REQUEST_COMPLETION', 'REJECT', 'SUSPEND', 'CLOSE'];

export function nextSellerStatus(from: SellerStatus, action: SellerAction, reason?: string | null): SellerStatus {
  const to = SELLER_TRANSITIONS[action][from];
  if (!to) throw new DomainError('INVALID_TRANSITION', `Action ${action} impossible depuis le statut ${from}`);
  if (SELLER_ACTIONS_REQUIRING_REASON.includes(action) && (!reason || reason.trim().length < 10)) {
    throw new DomainError('REASON_REQUIRED', 'Un motif d’au moins 10 caractères est obligatoire');
  }
  return to;
}

/** Seul un vendeur approuvé peut commercialiser. */
export const sellerCanSell = (s: SellerStatus) => s === 'APPROVED';
/** Le dossier (informations, pièces) n'est modifiable par le vendeur qu'en brouillon ou en complément. */
export const sellerApplicationEditable = (s: SellerStatus) => s === 'DRAFT' || s === 'NEEDS_COMPLETION';

/** Pièces manquantes : chaque type requis doit avoir au moins une pièce non refusée et saine. */
export function missingDocuments(required: string[], docs: { documentType: string; reviewStatus: string; scanStatus: string }[]): string[] {
  return required.filter((t) => !docs.some((d) => d.documentType === t && d.reviewStatus !== 'REJECTED' && d.scanStatus === 'CLEAN'));
}

/** À l'approbation, chaque pièce requise doit avoir été acceptée par l'examinateur. */
export function unacceptedDocuments(required: string[], docs: { documentType: string; reviewStatus: string }[]): string[] {
  return required.filter((t) => !docs.some((d) => d.documentType === t && d.reviewStatus === 'ACCEPTED'));
}

// ---------------------------------------------------------------------------
// Cycle de vie d'un produit
// ---------------------------------------------------------------------------
export type ProductStatus = 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'UNPUBLISHED' | 'REJECTED' | 'ARCHIVED';
export type ProductAction = 'SUBMIT' | 'APPROVE' | 'REJECT' | 'UNPUBLISH' | 'REPUBLISH' | 'ARCHIVE' | 'EDIT_SENSITIVE';

const PRODUCT_TRANSITIONS: Record<ProductAction, Partial<Record<ProductStatus, ProductStatus>>> = {
  SUBMIT: { DRAFT: 'PENDING_REVIEW', REJECTED: 'PENDING_REVIEW' },
  APPROVE: { PENDING_REVIEW: 'PUBLISHED' },
  REJECT: { PENDING_REVIEW: 'REJECTED' },
  UNPUBLISH: { PUBLISHED: 'UNPUBLISHED' },
  REPUBLISH: { UNPUBLISHED: 'PUBLISHED' },
  ARCHIVE: { DRAFT: 'ARCHIVED', PENDING_REVIEW: 'ARCHIVED', PUBLISHED: 'ARCHIVED', UNPUBLISHED: 'ARCHIVED', REJECTED: 'ARCHIVED' },
  // Modification d'un champ sensible d'un produit visible : retour en modération
  EDIT_SENSITIVE: { PUBLISHED: 'PENDING_REVIEW', UNPUBLISHED: 'PENDING_REVIEW', DRAFT: 'DRAFT', REJECTED: 'REJECTED' },
};

export function nextProductStatus(from: ProductStatus, action: ProductAction, reason?: string | null): ProductStatus {
  const to = PRODUCT_TRANSITIONS[action][from];
  if (!to) throw new DomainError('INVALID_TRANSITION', `Action ${action} impossible depuis le statut ${from}`);
  if (action === 'REJECT' && (!reason || reason.trim().length < 10)) {
    throw new DomainError('REASON_REQUIRED', 'Un motif d’au moins 10 caractères est obligatoire');
  }
  return to;
}

export const productEditable = (s: ProductStatus) => s !== 'ARCHIVED' && s !== 'PENDING_REVIEW';

/** Contrôles avant soumission : la publication exige des informations complètes pour vendre et livrer. */
export function productSubmissionProblems(p: {
  title: string; description: string | null; imagesCount: number;
  variants: { price: string; weightKg: string; lengthCm: string; widthCm: string; heightCm: string; isActive: boolean }[];
}): string[] {
  const problems: string[] = [];
  if (p.title.trim().length < 5) problems.push('Titre trop court (5 caractères minimum)');
  if (!p.description || p.description.replace(/<[^>]*>/g, '').trim().length < 30) problems.push('Description trop courte (30 caractères minimum)');
  if (p.imagesCount < 1) problems.push('Au moins une photo est obligatoire');
  const active = p.variants.filter((v) => v.isActive);
  if (active.length === 0) problems.push('Au moins une variante active est obligatoire');
  if (active.some((v) => !(Number(v.price) > 0))) problems.push('Chaque variante doit avoir un prix supérieur à 0');
  if (active.some((v) => [v.weightKg, v.lengthCm, v.widthCm, v.heightCm].some((x) => !(Number(x) > 0)))) {
    problems.push('Poids et dimensions obligatoires pour calculer la livraison');
  }
  return problems;
}

/** « Pagne wax 6 yards » → « pagne-wax-6-yards » (accents retirés, 200 caractères max). */
export function slugify(text: string): string {
  return text
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 200).replace(/-+$/, '') || 'produit';
}
