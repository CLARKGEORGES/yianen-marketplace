/** Libellés français des statuts et énumérations de l'API (affichage seulement). */
type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
export type StatusMap = Record<string, [label: string, tone: Tone]>;

export const SELLER_STATUS: StatusMap = {
  DRAFT: ['Brouillon', 'neutral'], PENDING: ['En examen', 'info'], NEEDS_COMPLETION: ['À compléter', 'warning'], APPROVED: ['Approuvé', 'success'],
  SUSPENDED: ['Suspendu', 'danger'], REJECTED: ['Refusé', 'danger'], CLOSED: ['Fermé', 'neutral'],
};
export const PRODUCT_STATUS: StatusMap = {
  DRAFT: ['Brouillon', 'neutral'], PENDING_REVIEW: ['En modération', 'info'], PUBLISHED: ['En ligne', 'success'], UNPUBLISHED: ['Hors ligne', 'warning'],
  REJECTED: ['Refusé', 'danger'], ARCHIVED: ['Archivé', 'neutral'],
};
export const SUB_ORDER_STATUS: StatusMap = {
  AWAITING_PAYMENT: ['Attente paiement', 'neutral'], PENDING_SELLER: ['À accepter', 'warning'], ACCEPTED: ['Acceptée', 'info'], REJECTED_BY_SELLER: ['Refusée', 'danger'],
  PREPARING: ['En préparation', 'info'], READY_FOR_PICKUP: ['Prête pour collecte', 'primary'], PICKED_UP: ['Collectée', 'primary'], AT_HUB: ['Au hub', 'primary'],
  QC_PASSED: ['Contrôle OK', 'primary'], QC_FAILED: ['Contrôle refusé', 'danger'], OUT_FOR_DELIVERY: ['En livraison', 'primary'], DELIVERED: ['Livrée', 'success'],
  DELIVERY_FAILED: ['Échec de livraison', 'warning'], RETURNED_TO_SELLER: ['Retournée', 'neutral'], CANCELLED: ['Annulée', 'neutral'],
};
export const ORDER_STATUS: StatusMap = {
  PENDING_PAYMENT: ['Attente paiement', 'neutral'], PAYMENT_FAILED: ['Paiement échoué', 'danger'], EXPIRED: ['Expirée', 'neutral'], CANCELLED: ['Annulée', 'neutral'],
  PAID: ['Payée', 'info'], PROCESSING: ['En cours', 'info'], PARTIALLY_DELIVERED: ['Partiellement livrée', 'primary'], COMPLETED: ['Livrée', 'success'],
  PARTIALLY_REFUNDED: ['Partiellement remboursée', 'warning'], REFUNDED: ['Remboursée', 'warning'],
};
export const PICKUP_STATUS: StatusMap = {
  REQUESTED: ['À planifier', 'warning'], SCHEDULED: ['Planifiée', 'info'], ASSIGNED: ['Livreur assigné', 'primary'], PICKED_UP: ['Collectée', 'success'], FAILED: ['Échec', 'danger'], CANCELLED: ['Annulée', 'neutral'],
};
export const SHIPMENT_STATUS: StatusMap = {
  CREATED: ['Créé', 'neutral'], AWAITING_PICKUPS: ['Attente collectes', 'neutral'], AT_HUB: ['Au hub', 'info'], PACKED: ['Emballé', 'info'], ASSIGNED: ['Assigné', 'primary'],
  OUT_FOR_DELIVERY: ['En livraison', 'primary'], DELIVERED: ['Livré', 'success'], FAILED_ATTEMPT: ['Tentative échouée', 'warning'], RETURNING: ['Retour au hub', 'warning'],
  RETURNED: ['Retourné', 'neutral'], CANCELLED: ['Annulé', 'neutral'],
};
export const ROUTE_STATUS: StatusMap = { PLANNED: ['Planifiée', 'info'], IN_PROGRESS: ['En cours', 'primary'], COMPLETED: ['Terminée', 'success'], CANCELLED: ['Annulée', 'neutral'] };
export const PAYOUT_STATUS: StatusMap = {
  REQUESTED: ['Demandé', 'warning'], PREPARED: ['Préparé', 'info'], APPROVED: ['Approuvé', 'primary'], PROCESSING: ['En cours', 'primary'], PAID: ['Payé', 'success'],
  FAILED: ['Échec', 'danger'], CANCELLED: ['Annulé', 'neutral'],
};
export const PAYOUT_METHOD_STATUS: StatusMap = { PENDING_VERIFICATION: ['À vérifier', 'warning'], ACTIVE: ['Actif', 'success'], DISABLED: ['Désactivé', 'neutral'] };
export const ELIGIBILITY_STATUS: StatusMap = {
  WAITING: ['Délai en cours', 'neutral'], ELIGIBLE: ['Éligible', 'success'], BLOCKED: ['Bloqué', 'danger'], RELEASED: ['Disponible', 'success'], PAID: ['Reversé', 'primary'], CANCELLED: ['Annulé', 'neutral'],
};
export const HOLD_STATUS: StatusMap = { ACTIVE: ['Active', 'warning'], RELEASED: ['Levée', 'success'], CONVERTED: ['Convertie', 'neutral'] };
export const CONFIG_STATUS: StatusMap = { DRAFT: ['Brouillon', 'neutral'], PENDING_APPROVAL: ['À approuver', 'warning'], ACTIVE: ['En vigueur', 'success'], RETIRED: ['Retirée', 'neutral'] };
export const CASH_STATUS: StatusMap = { COLLECTED: ['Encaissé', 'warning'], REMITTED: ['Remis', 'info'], RECONCILED: ['Rapproché', 'success'], DISCREPANCY: ['Écart', 'danger'] };
export const DISPUTE_STATUS: StatusMap = {
  OPEN: ['Ouvert', 'warning'], AWAITING_SELLER: ['Attente vendeur', 'warning'], AWAITING_CUSTOMER: ['Attente client', 'info'], UNDER_REVIEW: ['En arbitrage', 'info'],
  RESOLVED_CUSTOMER: ['Tranché : client', 'primary'], RESOLVED_SELLER: ['Tranché : vendeur', 'success'], CLOSED: ['Clos', 'neutral'],
};
export const DOC_REVIEW_STATUS: StatusMap = { PENDING: ['À examiner', 'warning'], ACCEPTED: ['Acceptée', 'success'], REJECTED: ['Refusée', 'danger'] };
export const COURIER_STATUS: StatusMap = { ACTIVE: ['Actif', 'success'], INACTIVE: ['Inactif', 'neutral'], SUSPENDED: ['Suspendu', 'danger'] };

export const DOCUMENT_LABELS: Record<string, string> = {
  ID_CARD: 'Pièce d’identité (CNI)', PASSPORT: 'Passeport', PROOF_OF_ADDRESS: 'Justificatif de domicile', RCCM: 'Registre du commerce (RCCM)',
  TAX_ID_CERT: 'Attestation fiscale (NCC)', MANAGER_ID: 'Pièce du gérant', BANK_RIB: 'RIB', OTHER: 'Autre pièce',
};
export const PAYMENT_LABELS: Record<string, string> = {
  CASH_ON_DELIVERY: 'Paiement à la livraison', ORANGE_MONEY: 'Orange Money', MTN_MOMO: 'MTN MoMo', WAVE: 'Wave', CARD: 'Carte bancaire', BANK_TRANSFER: 'Virement bancaire',
};
export const DISPUTE_REASON_LABELS: Record<string, string> = {
  NOT_AS_DESCRIBED: 'Non conforme à la description', DAMAGED: 'Article endommagé', MISSING_ITEMS: 'Articles manquants', WRONG_ITEM: 'Mauvais article', COUNTERFEIT: 'Contrefaçon suspectée', OTHER: 'Autre',
};
export const optionsOf = (m: StatusMap | Record<string, string>) => Object.entries(m).map(([value, v]) => ({ value, label: Array.isArray(v) ? v[0] : v }));
