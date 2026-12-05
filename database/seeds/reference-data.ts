// Données de RÉFÉRENCE uniquement (jamais de données fictives) — idempotentes.
// Les valeurs commerciales (taux de commission, tarifs de livraison, coefficient
// volumétrique, plafonds COD…) ne sont PAS fixées ici : l'administration les saisit.

export const PERMISSIONS: Record<string, string> = {
  // Utilisateurs & accès
  'users:read': 'Consulter les comptes', 'users:write': 'Modifier / verrouiller les comptes',
  'roles:read': 'Consulter les rôles', 'roles:write': 'Gérer les rôles et permissions',
  'audit_logs:read': "Consulter le journal d'audit",
  // Vendeurs
  'sellers:read': 'Consulter les vendeurs', 'sellers:approve': 'Approuver / refuser / demander des compléments',
  'sellers:suspend': 'Suspendre / réactiver / fermer un vendeur', 'seller_documents:read': 'Consulter les pièces KYC',
  // Catalogue
  'categories:write': 'Gérer les catégories', 'brands:write': 'Gérer les marques',
  'products:read': 'Consulter tous les produits', 'products:moderate': 'Valider / refuser les produits',
  // Commandes
  'orders:read': 'Consulter les commandes', 'orders:cancel': 'Annuler une (sous-)commande',
  // Commissions
  'commission_rules:read': 'Consulter les règles de commission', 'commission_rules:write': 'Proposer une règle de commission',
  'commission_rules:approve': 'Approuver une règle de commission',
  // Paiements & finance
  'payments:read': 'Consulter les paiements', 'payments:reverify': 'Relancer une vérification PSP',
  'refunds:request': 'Demander un remboursement', 'refunds:approve': 'Approuver un remboursement',
  'finance:read': 'Consulter le grand livre et les soldes', 'reconciliations:write': 'Effectuer les rapprochements',
  'payouts:read': 'Consulter les reversements', 'payouts:prepare': 'Préparer un reversement',
  'payouts:approve': 'Approuver un reversement', 'payouts:execute': 'Marquer un reversement payé / échoué',
  'holds:create': 'Bloquer des fonds vendeur', 'holds:release': 'Lever un blocage',
  // Logistique
  'delivery_config:read': 'Consulter zones et tarifs', 'delivery_config:write': 'Proposer zones / tarifs / suppléments',
  'delivery_config:approve': 'Approuver une grille tarifaire', 'logistics:operate': 'Collectes, QC, colis, tournées',
  'couriers:manage': 'Gérer les livreurs', 'cod:remit': 'Enregistrer les remises de caisse COD',
  // Retours, litiges, support
  'returns:decide': 'Accepter / refuser un retour', 'disputes:decide': 'Trancher un litige',
  'tickets:handle': 'Traiter les tickets support',
  // Marketing & contenu
  'promotions:write': 'Gérer promotions et coupons plateforme', 'content:write': 'Gérer bannières et pages',
  // Paramètres
  'settings:read': 'Consulter les paramètres métier', 'settings:write': 'Modifier les paramètres métier',
  'reports:read': 'Consulter les tableaux de bord',
  // Espace vendeur (portée = boutique)
  'seller:store:manage': 'Gérer sa boutique', 'seller:products:manage': 'Gérer ses produits',
  'seller:orders:manage': 'Traiter ses commandes', 'seller:finance:read': 'Consulter ses finances',
  'seller:payouts:request': 'Demander un reversement', 'seller:team:manage': 'Gérer ses collaborateurs',
  // Livreur
  'courier:deliver': 'Exécuter ses tournées', 'courier:cash:collect': 'Encaisser le paiement à la livraison',
};

// Permissions non retirables du Super administrateur
export const LOCKED_PERMISSIONS = ['roles:write', 'settings:write', 'audit_logs:read'];

type RoleDef = { label: string; scope: 'PLATFORM' | 'SELLER' | 'COURIER' | 'CUSTOMER'; permissions: string[] | 'ALL_PLATFORM' };

export const ROLES: Record<string, RoleDef> = {
  SUPER_ADMIN: { label: 'Super administrateur', scope: 'PLATFORM', permissions: 'ALL_PLATFORM' },
  ADMIN: {
    label: 'Administrateur', scope: 'PLATFORM',
    permissions: ['users:read', 'users:write', 'roles:read', 'audit_logs:read', 'sellers:read', 'sellers:approve', 'sellers:suspend',
      'seller_documents:read', 'categories:write', 'brands:write', 'products:read', 'products:moderate', 'orders:read', 'orders:cancel',
      'commission_rules:read', 'commission_rules:approve', 'payments:read', 'finance:read', 'payouts:read', 'delivery_config:read',
      'delivery_config:approve', 'returns:decide', 'disputes:decide', 'tickets:handle', 'promotions:write', 'content:write',
      'settings:read', 'reports:read'],
  },
  COMMERCIAL_MANAGER: {
    label: 'Responsable commercial', scope: 'PLATFORM',
    permissions: ['sellers:read', 'sellers:approve', 'seller_documents:read', 'products:read', 'products:moderate', 'categories:write',
      'brands:write', 'orders:read', 'commission_rules:read', 'promotions:write', 'content:write', 'reports:read'],
  },
  FINANCE_MANAGER: {
    label: 'Responsable financier', scope: 'PLATFORM',
    permissions: ['orders:read', 'payments:read', 'payments:reverify', 'refunds:request', 'refunds:approve', 'finance:read',
      'reconciliations:write', 'payouts:read', 'payouts:prepare', 'payouts:approve', 'payouts:execute', 'holds:create',
      'holds:release', 'commission_rules:read', 'commission_rules:write', 'sellers:read', 'cod:remit', 'audit_logs:read',
      'settings:read', 'reports:read'],
  },
  LOGISTICS_MANAGER: {
    label: 'Responsable logistique', scope: 'PLATFORM',
    permissions: ['orders:read', 'delivery_config:read', 'delivery_config:write', 'logistics:operate', 'couriers:manage',
      'cod:remit', 'returns:decide', 'settings:read', 'reports:read'],
  },
  SUPPORT_MANAGER: {
    label: 'Responsable support', scope: 'PLATFORM',
    permissions: ['users:read', 'orders:read', 'payments:read', 'refunds:request', 'refunds:approve', 'holds:create',
      'returns:decide', 'disputes:decide', 'tickets:handle', 'sellers:read', 'reports:read'],
  },
  SUPPORT_AGENT: {
    label: 'Agent de support', scope: 'PLATFORM',
    permissions: ['users:read', 'orders:read', 'payments:read', 'refunds:request', 'holds:create', 'tickets:handle', 'sellers:read'],
  },
  CATALOG_MODERATOR: {
    label: 'Modérateur catalogue', scope: 'PLATFORM',
    permissions: ['products:read', 'products:moderate', 'categories:write', 'brands:write', 'sellers:read'],
  },
  SELLER_OWNER: {
    label: 'Vendeur (titulaire)', scope: 'SELLER',
    permissions: ['seller:store:manage', 'seller:products:manage', 'seller:orders:manage', 'seller:finance:read',
      'seller:payouts:request', 'seller:team:manage'],
  },
  SELLER_STAFF: {
    label: 'Collaborateur vendeur', scope: 'SELLER',
    permissions: ['seller:products:manage', 'seller:orders:manage'],
  },
  COURIER: { label: 'Livreur', scope: 'COURIER', permissions: ['courier:deliver', 'courier:cash:collect'] },
  CUSTOMER: { label: 'Client', scope: 'CUSTOMER', permissions: [] },
};

// Zones initiales (cahier des charges) — localités modifiables par l'administration
export const ZONES = [
  { code: 'Z1', name: 'Abidjan intra-urbain', description: 'Communes du district d’Abidjan' },
  { code: 'Z2', name: 'Grand Abidjan et périphérie', description: 'Communes et villes périphériques' },
  { code: 'Z3', name: 'Intérieur de la Côte d’Ivoire', description: 'Villes de l’intérieur du pays' },
] as const;

// Liste de départ à valider/compléter par le Responsable logistique (localités, quartiers).
export const LOCATIONS: { zone: 'Z1' | 'Z2' | 'Z3'; city: string; communes: string[] }[] = [
  { zone: 'Z1', city: 'Abidjan', communes: ['Abobo', 'Adjamé', 'Attécoubé', 'Cocody', 'Koumassi', 'Marcory', 'Plateau', 'Port-Bouët', 'Treichville', 'Yopougon'] },
  { zone: 'Z2', city: 'Grand Abidjan', communes: ['Anyama', 'Bingerville', 'Songon', 'Grand-Bassam', 'Bonoua', 'Dabou', 'Jacqueville'] },
  { zone: 'Z3', city: 'Intérieur', communes: ['Yamoussoukro', 'Bouaké', 'Daloa', 'San-Pédro', 'Korhogo', 'Man', 'Gagnoa', 'Abengourou', 'Divo', 'Soubré', 'Agboville', 'Bondoukou', 'Odienné', 'Séguéla', 'Ferkessédougou'] },
];

export const ACCOUNTS: { code: string; name: string; type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE'; normalSide: 'DEBIT' | 'CREDIT' }[] = [
  { code: '1100-PSP-CINETPAY', name: 'Fonds chez CinetPay', type: 'ASSET', normalSide: 'DEBIT' },
  { code: '1100-PSP-PAYDUNYA', name: 'Fonds chez PayDunya', type: 'ASSET', normalSide: 'DEBIT' },
  { code: '1200-CASH-COD', name: 'Espèces COD à remettre (livreurs)', type: 'ASSET', normalSide: 'DEBIT' },
  { code: '1210-CASH-HUB', name: 'Caisse hub', type: 'ASSET', normalSide: 'DEBIT' },
  { code: '1300-BANK', name: 'Banque YIANEN', type: 'ASSET', normalSide: 'DEBIT' },
  { code: '1400-SELLER-RECEIVABLE', name: 'Créances vendeurs (dettes après reversement)', type: 'ASSET', normalSide: 'DEBIT' },
  { code: '2100-SELLER-PENDING', name: 'Dû vendeurs — en attente', type: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '2110-SELLER-AVAILABLE', name: 'Dû vendeurs — disponible', type: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '2120-SELLER-BLOCKED', name: 'Dû vendeurs — bloqué', type: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '2200-CUSTOMER-REFUND', name: 'Remboursements clients à payer', type: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '2300-TAX-COLLECTED', name: 'Taxes collectées (à paramétrer avec l’expert-comptable)', type: 'LIABILITY', normalSide: 'CREDIT' },
  { code: '3000-EQUITY', name: 'Capitaux propres', type: 'EQUITY', normalSide: 'CREDIT' },
  { code: '4100-REV-COMMISSION', name: 'Produits — commissions', type: 'REVENUE', normalSide: 'CREDIT' },
  { code: '4200-REV-DELIVERY', name: 'Produits — frais de livraison facturés', type: 'REVENUE', normalSide: 'CREDIT' },
  { code: '6100-COST-DELIVERY', name: 'Charges — coûts logistiques réels', type: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '6200-COST-PSP-FEES', name: 'Charges — frais PSP', type: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '6300-COST-PROMO', name: 'Charges — remises financées par YIANEN', type: 'EXPENSE', normalSide: 'DEBIT' },
  { code: '6400-COST-CASH-DISCREPANCY', name: 'Charges — écarts de caisse', type: 'EXPENSE', normalSide: 'DEBIT' },
];

// value = null => paramètre OBLIGATOIRE à saisir par l'administration avant ouverture
// (le service concerné refuse de fonctionner tant qu'il est null).
export const BUSINESS_SETTINGS: { key: string; value: unknown; valueType: string; description: string }[] = [
  { key: 'payout.delay_hours', value: 48, valueType: 'INT', description: 'Délai de reversement après confirmation de livraison (décision commerciale V1)' },
  { key: 'payout.min_amount', value: null, valueType: 'DECIMAL', description: 'Montant minimum d’une demande de reversement (FCFA)' },
  { key: 'payout.mode', value: 'MANUAL_CONTROLLED', valueType: 'STRING', description: 'MANUAL_CONTROLLED tant que l’API de reversement PSP n’est pas vérifiée' },
  { key: 'payout.freeze_on_suspension', value: true, valueType: 'BOOL', description: 'Geler les reversements d’un vendeur suspendu' },
  { key: 'payout.method_change_cooldown_hours', value: null, valueType: 'INT', description: 'Délai de sécurité après changement de moyen de reversement' },
  { key: 'disputes.open_window_days', value: null, valueType: 'INT', description: 'Délai (jours après livraison) pour ouvrir un litige — à fixer avec les CGV' },
  { key: 'returns.commission_refund_mode', value: null, valueType: 'STRING', description: 'FULL | NONE | PERCENT — commission rendue au vendeur lors d’un retour (décision n°6)' },
  { key: 'returns.commission_refund_percent', value: null, valueType: 'DECIMAL', description: 'Si mode PERCENT' },
  { key: 'returns.post_payout_strategy', value: 'SELLER_DEBT', valueType: 'STRING', description: 'SELLER_DEBT (défaut proposé) | ROLLING_RESERVE' },
  { key: 'logistics.volumetric_divisor', value: null, valueType: 'INT', description: 'Coefficient du poids volumétrique (cm³/kg)' },
  { key: 'logistics.weight_rounding_step_kg', value: null, valueType: 'DECIMAL', description: 'Arrondi du poids facturable à la tranche supérieure (ex. 0.5)' },
  { key: 'logistics.max_delivery_attempts', value: null, valueType: 'INT', description: 'Nombre maximum de tentatives de livraison' },
  { key: 'logistics.delivery_otp_ttl_hours', value: 24, valueType: 'INT', description: 'Validité du code de livraison envoyé au client' },
  { key: 'logistics.photo_proof_allowed', value: false, valueType: 'BOOL', description: 'Autoriser la preuve par photo + nom du réceptionnaire quand le client ne peut pas donner son code' },
  { key: 'logistics.consolidation_enabled', value: true, valueType: 'BOOL', description: 'Regroupement au hub des articles multi-vendeurs' },
  { key: 'checkout.reservation_ttl_minutes', value: 30, valueType: 'INT', description: 'Durée de réservation du stock en attente de paiement' },
  { key: 'checkout.quote_ttl_minutes', value: 30, valueType: 'INT', description: 'Validité d’un devis de livraison' },
  { key: 'cod.enabled', value: false, valueType: 'BOOL', description: 'Paiement à la livraison actif (activer après paramétrage)' },
  { key: 'cod.allowed_zones', value: [], valueType: 'JSON', description: 'Zones où le COD est autorisé (décision n°7)' },
  { key: 'cod.max_order_amount', value: null, valueType: 'DECIMAL', description: 'Plafond de commande en COD (FCFA)' },
  { key: 'seller.accept_deadline_hours', value: null, valueType: 'INT', description: 'Délai d’acceptation d’une sous-commande par le vendeur' },
  { key: 'seller.required_documents', value: { INDIVIDUAL: ['ID_CARD', 'PROOF_OF_ADDRESS'], COMPANY: ['RCCM', 'TAX_ID_CERT', 'MANAGER_ID'] }, valueType: 'JSON', description: 'Pièces justificatives exigées par type de vendeur (modifiable par l’administration)' },
  { key: 'seller.reapply_delay_days', value: null, valueType: 'INT', description: 'Délai avant nouvelle candidature après refus' },
  { key: 'money.rounding', value: 'HALF_UP_UNIT', valueType: 'STRING', description: 'Arrondi des montants FCFA à l’unité, demi vers le haut' },
  { key: 'loyalty.enabled', value: false, valueType: 'BOOL', description: 'Programme de fidélité (désactivé en V1)' },
  { key: 'ads.enabled', value: false, valueType: 'BOOL', description: 'Publicité payante — V2 uniquement' },
];
