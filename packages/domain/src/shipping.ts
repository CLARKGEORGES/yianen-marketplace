import { Dec, DomainError, MoneyInput, dec, sum } from './money';

// ---------------------------------------------------------------------------------------------------------------
// Colis (shipments) : de l'emballage au hub jusqu'à la livraison ou au retour
// ---------------------------------------------------------------------------------------------------------------
export type ShipmentStatus = 'CREATED' | 'AWAITING_PICKUPS' | 'AT_HUB' | 'PACKED' | 'ASSIGNED' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED_ATTEMPT' | 'RETURNING' | 'RETURNED' | 'CANCELLED';
export type ShipmentAction = 'ASSIGN' | 'UNASSIGN' | 'START' | 'DELIVER' | 'FAIL' | 'RELEASE' | 'GIVE_UP' | 'RECEIVE_RETURN' | 'CANCEL';

/**
 * Transition d'un colis. `attempts` = tentatives déjà échouées (avant l'action), `maxAttempts` = paramètre
 * `logistics.max_delivery_attempts` : à la dernière tentative échouée, le colis repart vers le hub puis le vendeur.
 */
export function nextShipmentStatus(from: ShipmentStatus, action: ShipmentAction, ctx: { attempts: number; maxAttempts?: number | null }): ShipmentStatus {
  const idle: ShipmentStatus = ctx.attempts > 0 ? 'FAILED_ATTEMPT' : 'PACKED';
  const fail = (): ShipmentStatus => {
    if (!ctx.maxAttempts || ctx.maxAttempts < 1) throw new DomainError('SETTING_MISSING', 'Nombre maximum de tentatives de livraison non paramétré');
    return ctx.attempts + 1 >= ctx.maxAttempts ? 'RETURNING' : 'FAILED_ATTEMPT';
  };
  const table: Record<ShipmentAction, Partial<Record<ShipmentStatus, () => ShipmentStatus>>> = {
    ASSIGN: { PACKED: () => 'ASSIGNED', FAILED_ATTEMPT: () => 'ASSIGNED' },
    UNASSIGN: { ASSIGNED: () => idle },
    START: { ASSIGNED: () => 'OUT_FOR_DELIVERY' },
    DELIVER: { OUT_FOR_DELIVERY: () => 'DELIVERED' },
    FAIL: { OUT_FOR_DELIVERY: fail },
    RELEASE: { OUT_FOR_DELIVERY: () => idle },
    GIVE_UP: { FAILED_ATTEMPT: () => 'RETURNING' },
    RECEIVE_RETURN: { RETURNING: () => 'RETURNED' },
    CANCEL: { PACKED: () => 'CANCELLED' },
  };
  const to = table[action][from];
  if (!to) throw new DomainError('INVALID_TRANSITION', `Action ${action} impossible sur un colis au statut ${from}`);
  return to();
}

// ---------------------------------------------------------------------------------------------------------------
// Numéro de suivi : YN + 10 caractères Crockford base 32 + 1 caractère de contrôle (détecte toute faute de frappe simple)
// ---------------------------------------------------------------------------------------------------------------
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const checkChar = (body: string): string => {
  let acc = 0;
  for (const [i, ch] of [...body].entries()) acc = (acc + (ALPHABET.indexOf(ch) + 1) * (i + 2)) % 37;
  return (ALPHABET + '*~$=U')[acc]!;
};

/** `randomIndex(n)` renvoie un entier aléatoire dans [0, n[ (fourni par l'appelant : crypto côté serveur). */
export function generateTrackingNumber(randomIndex: (n: number) => number): string {
  let body = '';
  for (let i = 0; i < 10; i++) body += ALPHABET[randomIndex(ALPHABET.length)]!;
  return `YN${body}${checkChar(body)}`;
}

export function isValidTrackingNumber(value: string): boolean {
  const v = value.trim().toUpperCase();
  if (!/^YN[0-9A-HJKMNP-TV-Z]{10}[0-9A-HJKMNP-TV-Z*~$=U]$/.test(v)) return false;
  return checkChar(v.slice(2, 12)) === v[12];
}

// ---------------------------------------------------------------------------------------------------------------
// Emballage : chaque article à expédier doit être placé exactement une fois, dans des colis non vides
// ---------------------------------------------------------------------------------------------------------------
export interface PackingLine { orderItemId: string; quantity: number }

export function validatePacking(expected: PackingLine[], packages: { items: PackingLine[] }[]): void {
  if (packages.length === 0) throw new DomainError('PACKING_EMPTY', 'Au moins un colis est nécessaire');
  const want = new Map(expected.map((e) => [e.orderItemId, e.quantity]));
  const got = new Map<string, number>();
  for (const p of packages) {
    if (p.items.length === 0) throw new DomainError('PACKING_EMPTY', 'Colis vide');
    for (const it of p.items) {
      if (!Number.isInteger(it.quantity) || it.quantity < 1) throw new DomainError('PACKING_MISMATCH', 'Quantité invalide');
      if (!want.has(it.orderItemId)) throw new DomainError('PACKING_MISMATCH', `Article ${it.orderItemId} étranger à cet envoi`);
      got.set(it.orderItemId, (got.get(it.orderItemId) ?? 0) + it.quantity);
    }
  }
  for (const [id, q] of want) {
    if ((got.get(id) ?? 0) !== q) throw new DomainError('PACKING_MISMATCH', `Article ${id} : ${got.get(id) ?? 0} emballé(s) pour ${q} attendu(s)`);
  }
}

/**
 * Montant à encaisser à la livraison (COD) pour un envoi : articles actifs qu'il contient,
 * plus les frais de livraison s'il est le premier envoi de la commande (ils ne sont dus qu'une fois).
 */
export function codAmountForShipment(lineTotals: MoneyInput[], deliveryFee: MoneyInput, firstShipmentOfOrder: boolean): Dec {
  return sum(lineTotals).plus(firstShipmentOfOrder ? dec(deliveryFee) : 0);
}

// ---------------------------------------------------------------------------------------------------------------
// Caisse COD : comparaison du montant compté au hub et du montant déclaré encaissé par le livreur
// ---------------------------------------------------------------------------------------------------------------
export function compareRemittance(collected: MoneyInput, remitted: MoneyInput): { status: 'REMITTED' | 'DISCREPANCY'; shortfall: Dec; surplus: Dec } {
  const c = dec(collected);
  const r = dec(remitted);
  if (r.isNegative()) throw new DomainError('INVALID_AMOUNT', 'Montant remis négatif');
  return { status: r.equals(c) ? 'REMITTED' : 'DISCREPANCY', shortfall: c.gt(r) ? c.minus(r) : dec(0), surplus: r.gt(c) ? r.minus(c) : dec(0) };
}
