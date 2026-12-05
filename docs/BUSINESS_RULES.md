# YIANEN MARKETPLACE — RÈGLES MÉTIER ET WORKFLOWS (Phase 1)

Version : 0.1 — à valider
Devise : XOF (FCFA) — **0 décimale** en usage courant.

---

## 1. Règles monétaires transverses

| Règle | Décision proposée |
|---|---|
| Stockage | `DECIMAL(15,2)` partout (jamais FLOAT/DOUBLE) ; `DECIMAL(7,4)` pour les taux en %. |
| Arrondi des montants facturés | À l'unité FCFA, **arrondi au plus proche, demi vers le haut**, au niveau de **la ligne**. |
| Commission | `commission = ARRONDI(base × taux / 100)` ; `net_vendeur = base − commission` (par soustraction, pour que base = commission + net exactement). |
| Remise panier répartie sur lignes | Prorata de la valeur des lignes ; le reliquat d'arrondi est affecté à la ligne de plus forte valeur. |
| Calculs | Exclusivement dans `packages/domain` avec une bibliothèque décimale (decimal.js / Prisma.Decimal). Jamais `number` JS pour l'argent. |
| Taxes | TVA collectée séparément exclue de la base commissionnable. Traitement TVA de la commission YIANEN et des frais de livraison → **à confirmer par l'expert-comptable** (question de validation). |

---

## 2. Comptes et rôles

### 2.1 Types d'acteurs
Client, Vendeur (et ses collaborateurs), Livreur, Personnel YIANEN (Super admin, Admin, Resp. commercial, Resp. financier, Resp. logistique, Resp. support, Modérateur catalogue, Agent support).

Un même `user` peut cumuler un profil client et un profil vendeur.

### 2.2 Matrice de permissions (extrait)

| Permission | SA | Admin | Com. | Fin. | Log. | Supp. | Modo |
|---|---|---|---|---|---|---|---|
| sellers:approve | ✓ | ✓ | ✓ | | | | |
| products:moderate | ✓ | ✓ | ✓ | | | | ✓ |
| commission_rules:write | ✓ | | | ✓ (maker) | | | |
| commission_rules:approve | ✓ | ✓ (checker) | | | | | |
| delivery_rates:write | ✓ | | | | ✓ | | |
| payouts:prepare | ✓ | | | ✓ | | | |
| payouts:approve | ✓ | | | ✓ (≠ préparateur) | | | |
| refunds:approve | ✓ | | | ✓ | | ✓ (≤ plafond) | |
| holds:create / release | ✓ | | | ✓ | | ✓ (create) | |
| shipments:assign | ✓ | | | | ✓ | | |
| audit_logs:read | ✓ | ✓ | | ✓ | | | |
| settings:write | ✓ | | | | | | |

Les rôles sont des données (table `roles`), la matrice est éditable par le Super admin, sauf les permissions système verrouillées.

---

## 3. Vendeurs

### 3.1 Cycle de vie
```
DRAFT ──soumettre──► PENDING ──approuver──► APPROVED ──suspendre──► SUSPENDED ──réactiver──► APPROVED
  ▲                    │  │                    │                       │
  └──compléter── NEEDS_COMPLETION ◄─demander─┘  └──fermer──► CLOSED     └──fermer──► CLOSED
                       │
                       └──refuser (motif obligatoire)──► REJECTED (nouvelle candidature possible après délai paramétrable)
```
- Toute transition : auteur, date, motif, pièces → `seller_validation_history`.
- Seul `APPROVED` peut publier et vendre. `SUSPENDED` : produits masqués, commandes en cours honorées, reversements **gelés par défaut** (paramétrable).
- Documents KYC selon type : particulier (CNI/passeport, justificatif domicile, numéro Mobile Money au même nom) ; entreprise (RCCM, DFE/NCC, pièce du gérant, RIB). Liste paramétrable par type de vendeur.

### 3.2 Produits
```
DRAFT → PENDING_REVIEW → PUBLISHED ↔ UNPUBLISHED
                  └→ REJECTED (motif) → DRAFT
PUBLISHED → ARCHIVED (suppression logique)
```
- Modification d'un champ sensible (titre, catégorie, images, description) d'un produit publié → nouvelle revue (paramétrable par catégorie ; prix et stock ne repassent pas en revue).
- Prix et stock portés par la **variante** (un produit simple = une variante par défaut). SKU unique par vendeur.

---

## 4. Panier et checkout multivendeur

### 4.1 Panier (implémenté en Phase 7)
- Panier invité identifié par un jeton opaque (en-tête `X-Cart-Token`, stocké haché) ; fusionné au panier du compte à la connexion (quantités additionnées, bornées au stock).
- Le panier ne réserve **pas** de stock ; il affiche le prix **actuel**, la disponibilité et les anomalies par ligne (indisponible, rupture, quantité réduite, prix modifié). 50 lignes et 99 unités par ligne au maximum.

### 4.2 Checkout (implémenté en Phase 7)
1. `POST /me/checkout/preview` : tout est recalculé côté serveur (prix, stock, coupon, devis de livraison, total, disponibilité du COD). Un panier avec anomalie (hors changement de prix) est refusé (`409 CART_HAS_ISSUES`).
2. `POST /me/checkout` avec `Idempotency-Key` et le total affiché (`expectedTotal`) : si le total recalculé diffère → `409 PRICE_CHANGED` avec le nouveau total (le client reconfirme).
3. Coupon (V1 : financé par YIANEN) : remise sur les marchandises, arrondie à l'unité inférieure, plafonnée ; répartie au prorata des lignes (reliquat d'arrondi à la plus grosse ligne) ; **ne réduit pas la base commissionnable du vendeur** ; limites globale et par client contrôlées dans la transaction.
4. Devis logistique (§6) figé dans `delivery_quotes` (+ lignes détaillées, coût interne estimé si une grille « coût » est active).
5. **Transaction unique** : `orders` + `sub_orders` (1 par vendeur) + `order_items` (instantanés titre, SKU, options, prix, poids, dimensions) + `order_item_commissions` (règle, version, taux, base, commission, net — figés) + réservations atomiques (mise à jour conditionnelle `on_hand − reserved ≥ q`, ordre de verrouillage fixe ; une rupture annule tout) + historique + `outbox_events: order.placed`. Le panier passe `CONVERTED`.
6. Paiement électronique : commande `PENDING_PAYMENT`, expiration à `checkout.reservation_ttl_minutes` ; le paiement est initié et confirmé par l'API de paiement (Phase 9), **jamais depuis le navigateur**. À expiration : `EXPIRED`, stock libéré, coupon rendu.
7. Paiement à la livraison : uniquement si `cod.enabled`, zone dans `cod.allowed_zones`, commune autorisée et total ≤ `cod.max_order_amount` (obligatoire, aucun plafond implicite) ; la commande est alors confirmée immédiatement (stock consommé), le paiement reste non encaissé jusqu'à la livraison.
8. Confirmation (COD ou paiement vérifié) : réservations consommées (`on_hand` et `reserved` diminués), sous-commandes `PENDING_SELLER` avec échéance `seller.accept_deadline_hours`, `order.confirmed`.
9. Annulation : client tant qu'aucune sous-commande n'est acceptée ; administration jusqu'à la collecte ; refus vendeur avec motif ; délai vendeur dépassé → annulation automatique. Le stock consommé est remis (`RETURN`), le remboursement des sous-commandes payées est traité en Phase 9.

### 4.3 Statuts
**Commande principale** (`orders.status`) : `PENDING_PAYMENT → PAID | PAYMENT_FAILED | EXPIRED | CANCELLED` puis statut agrégé `PROCESSING → PARTIALLY_DELIVERED → COMPLETED`, `PARTIALLY_REFUNDED`, `REFUNDED`.

**Sous-commande** (`sub_orders.status`) :
```
AWAITING_PAYMENT → PENDING_SELLER → ACCEPTED → PREPARING → READY_FOR_PICKUP → PICKED_UP
→ AT_HUB → QC_PASSED → OUT_FOR_DELIVERY → DELIVERED → (CLOSED après fenêtre de retour)
Branches : REJECTED_BY_SELLER, CANCELLED, QC_FAILED, DELIVERY_FAILED → RETURNED_TO_SELLER
```
- Délai d'acceptation vendeur paramétrable (ex. 24 h) → au-delà : relance puis annulation automatique + remboursement de la sous-commande.
- Le statut de la commande principale est **dérivé** des sous-commandes (jamais saisi).
- Chaque transition : `order_status_history` (ancien, nouveau, acteur, motif, horodatage Africa/Abidjan stocké en UTC).

---

## 5. Moteur de commission

### 5.1 Résolution (première règle active trouvée)
1. Règle `PRODUCT` (product_id)
2. Règle `SELLER_CATEGORY` (seller_id + category_id)
3. Règle `CATEGORY` (category_id, **en remontant l'arborescence** jusqu'à la racine)
4. Règle `DEFAULT`

« Active » = `status = ACTIVE` et `valid_from ≤ date_commande < valid_to` (valid_to NULL = sans fin).
S'il n'existe aucune règle DEFAULT active : **le checkout est bloqué** (erreur de configuration, alerte admin) — jamais de taux implicite.

### 5.2 Calcul
```
base_commissionnable = prix_unitaire_remisé × quantité   (hors livraison, hors taxes collectées séparément)
commission           = ARRONDI(base × taux / 100)
net_vendeur          = base − commission
```
Remise financée par YIANEN (coupon plateforme) vs remise vendeur → **à arbitrer** : proposition = la remise vendeur réduit la base ; la remise plateforme ne la réduit pas (le vendeur est commissionné sur son prix, YIANEN absorbe son coupon). Question de validation n°4.

### 5.3 Snapshot
`order_item_commissions` : base, taux, commission, net_vendeur, `commission_rule_id`, `rule_type`, `rule_version`. Immuable ; un retour génère une ligne d'ajustement négative, jamais un UPDATE.

### 5.4 Gouvernance (implémentée en Phase 8)
- Création/modification d'une règle = nouvelle version (l'ancienne est bornée par `valid_to`), double validation, `audit_logs`.
- Interdiction de chevauchement de périodes pour une même cible (contrôle applicatif + index).
- Écran « simulateur » : pour un produit et une date, afficher la règle qui s'appliquerait.
- Implémentation : `POST /admin/commission-rules` (proposition, `commission_rules:write`) → `approve` / `reject` (`commission_rules:approve`, autre personne que l'auteur) ; nouvelle version = `supersedes` + date d'effet future (jamais rétroactive) ; l'approbation borne la version précédente (`valid_to` = date d'effet) ; `end` clôt une règle à l'instant ; `GET simulate`.
- Les commissions déjà figées sur les commandes ne changent jamais.

---

## 6. Tarification logistique

### 6.1 Référentiel
- `delivery_zones` (Z1, Z2, Z3 créées par seed, éditables) → `delivery_locations` (commune / localité, hiérarchie, rattachées à une zone).
- `delivery_rate_cards` versionnées par zone (et optionnellement par zone d'origine), validité datée.
- `delivery_weight_ranges` : tranches de poids facturable → prix de base + prix/kg au-delà.
- `delivery_surcharges` : collecte, préparation, colis supplémentaire, fragile, hors gabarit, zone difficile, etc. (type : fixe / % / par kg / par colis).
- Coefficient volumétrique dans `business_settings` (ex. 5000 cm³/kg — **valeur à fixer par l'administration**).

### 6.2 Calcul d'un devis
```
pour chaque colis prévu :
  poids_volumétrique = L × l × H / coefficient
  poids_facturable   = MAX(poids_réel, poids_volumétrique)   (arrondi à la tranche supérieure paramétrable, ex. 0,5 kg)
frais_client = tarif_tranche(zone_destination, Σ poids_facturables) + Σ suppléments applicables
coût_estimé  = barème de coûts internes (même structure, table distincte)
marge_logistique = frais_client − coût_réel (le coût réel est connu après livraison → shipment_costs)
```
- Produits sans dimensions/poids : **publication bloquée** (champs obligatoires pour vendre).
- Regroupement : les articles de plusieurs vendeurs pour une même commande et une même adresse sont **consolidés au hub** en un seul envoi final si la catégorie le permet (non fragile, non hors gabarit) ; la collecte reste une collecte par vendeur. Le devis client est calculé sur l'envoi consolidé prévu ; les frais de collecte sont comptés par vendeur.
- Le devis figé (`delivery_quotes` + `delivery_quote_items`) est référencé par la commande ; les frais facturés ne changent jamais après paiement.

### 6.3 Workflow logistique (implémenté en Phase 10)
```
Commande confirmée → Sous-commande transmise au vendeur → Acceptée → Préparée
→ « Prêt pour collecte » → pickup_request (créneau) → Collecte (scan, contrôle quantité)
→ Arrivée hub → Contrôle qualité (QC_PASSED / QC_FAILED) → Consolidation éventuelle
→ Colis final (shipment + packages + étiquette) → Affectation tournée/livreur
→ Livraison : OTP client (code envoyé par SMS) ou photo + signature → delivery_proofs
→ DELIVERED (delivered_confirmed_at = horodatage de la preuve)
Échec : tentative n (max paramétrable, ex. 3) → retour au hub → retour vendeur
```
- Géolocalisation du livreur uniquement pendant les tournées, avec consentement explicite enregistré.
- Implémentation (Phase 10) :
  - « Prête pour collecte » crée automatiquement la demande de collecte (adresse figée) ; la logistique fixe un créneau (12 h max) et l'affecte à une tournée.
  - Collecte : le livreur confirme chaque article à la quantité commandée ; sinon il signale un échec motivé (la collecte est replanifiée).
  - Hub : réception, contrôle qualité article par article (motif obligatoire en cas de refus). Refus → sous-commande annulée, article rendu au vendeur **hors stock vendable**.
  - Emballage : toutes les sous-commandes contrôlées d'une commande dans un même envoi (consolidation) ; si d'autres vendeurs ne sont pas encore au hub, l'emballage exige un choix explicite « partiel ». Chaque article est placé exactement une fois ; poids facturable calculé par colis ; étiquettes `<n° de suivi>-1, -2…`.
  - Numéro de suivi `YN` + 10 caractères + caractère de contrôle (fautes de frappe détectées).
  - Livraison : code à 6 chiffres envoyé au destinataire au départ de la tournée (haché, 5 essais, validité `logistics.delivery_otp_ttl_hours`, 3 envois / 24 h) ; à défaut, photo + nom du réceptionnaire si `logistics.photo_proof_allowed`.
  - Échec : motif codifié ; au-delà de `logistics.max_delivery_attempts`, retour au hub puis au vendeur (remis en stock). La logistique peut aussi renoncer plus tôt.
  - Livraison confirmée = horodatage de la preuve → ouverture du délai de reversement.
- **COD (implémenté en Phase 10)** : montant à encaisser = articles de l'envoi + frais de livraison sur le premier envoi ; le livreur doit déclarer exactement ce montant. Remise au hub encaissement par encaissement ; tout écart est signalé (DISCREPANCY). La finance rapproche ; un écart est soit régularisé par le livreur, soit passé en perte (`6400-COST-CASH-DISCREPANCY`), **jamais imputé au vendeur**. L'encaissement entre au grand livre (`1210-CASH-HUB`) quand toute la commande est livrée ou close et rapprochée ; c'est seulement alors que le délai des 48 h peut libérer les fonds.
- Coûts réels par envoi (`shipment_costs`) et marge logistique par commande = frais facturés − coûts réels (comptabilisation des coûts : avec l'expert-comptable).
- **Paiement à la livraison (COD)** : le livreur encaisse → `cash_collections` (montant, livreur, tournée) → remise de caisse au hub → rapprochement par le Resp. financier. Tant que non rapproché, les fonds vendeurs de ces sous-commandes restent `PENDING`.

---

## 7. Reversements vendeurs (48 h)

### 7.1 États des fonds vendeur
| État | Signification |
|---|---|
| PENDING | Vente payée, pas encore livrée ou délai de 48 h non écoulé |
| AVAILABLE | Éligible et non bloqué ; peut être reversé |
| BLOCKED | Retenu (litige, retour, fraude suspectée, encaissement non rapproché) — à hauteur du montant concerné uniquement |
| PAID_OUT | Reversé (transaction confirmée) |

### 7.2 Éligibilité (implémentée en Phase 8)
```
eligible_at = delivery_confirmed_at + 48 h    (délai lu dans business_settings)
Éligible si : now ≥ eligible_at
           ET paiement de la commande rapproché (Mobile Money/carte confirmés par le PSP ; COD remis et rapproché)
           ET pas de hold actif sur la ligne
           ET vendeur non suspendu (si gel paramétré)
montant_éligible = Σ net_vendeur des lignes livrées − ajustements (retours/remboursements) − holds actifs
```
- Job BullMQ `payouts-eligibility` toutes les 15 min (`PAYOUT_ELIGIBILITY_INTERVAL_MS`, exécution unique, verrous `SKIP LOCKED`) : passe les montants échus en AVAILABLE (et la part retenue en BLOCKED) par écritures du grand livre.
- La ligne d'éligibilité est ouverte par la confirmation de livraison (`recordDeliveryConfirmed`, appelée par la logistique en Phase 10) ; le paiement est « rapproché » dès que l'écriture d'encaissement existe (paiement PSP vérifié en Phase 9, espèces COD remises et rapprochées en Phase 10).
- **Fenêtre de retour vs 48 h** : si la politique de retour est plus longue que 48 h, un retour accepté après reversement crée une **dette vendeur** (solde négatif) compensée sur les reversements suivants. → Question de validation n°5 (alternative : réserve glissante de X %).

### 7.3 Blocages (`payout_holds`) — implémentés en Phase 8
- Créés manuellement (support/finance) ou automatiquement (ouverture litige, demande de retour, alerte fraude, COD non rapproché).
- Champs : périmètre (order_item / sub_order), montant, motif typé + commentaire, créateur, date ; levée : auteur, date, motif. Jamais supprimés.
- Le montant bloqué ne dépasse jamais le montant de la ligne concernée ; le reste de la sous-commande reste libérable.
- V1 : retenue posée sur une **ligne de commande**. Avant l'échéance, elle réduit le montant libéré (la part retenue passe en BLOCKED à l'échéance) ; après, les fonds disponibles passent immédiatement en BLOCKED. La levée remet les fonds en AVAILABLE. Si les fonds ont déjà été reversés, la retenue est refusée (traitement en dette vendeur avec les retours).

### 7.4 Exécution (implémentée en Phase 8, mode manuel contrôlé)
- Demande par le vendeur (montant ≤ AVAILABLE, minimum paramétrable) **ou** cycle automatique (ex. quotidien) — paramétrable.
- Préparation (finance) → approbation (autre personne) → exécution :
  - via API de reversement du PSP **si elle existe et est contractualisée** (à vérifier en Phase 9, aucune hypothèse) ;
  - sinon exécution manuelle hors plateforme puis saisie de la référence opérateur + justificatif.
- Idempotence : `seller_payouts.idempotency_key` UNIQUE ; un payout ne peut passer en `PROCESSING` qu'une fois (UPDATE conditionnel sur le statut). Un échec = `FAILED` + contre-écriture, jamais de nouvel envoi automatique sans contrôle.
- Moyens : Orange Money, MTN MoMo, Wave, virement bancaire (`seller_payout_methods`, chiffrés, changement de méthode = re-vérification + délai de sécurité paramétrable).

---

## 8. Système financier (partie double)

### 8.1 Plan de comptes minimal (`financial_accounts`)
| Code | Compte | Nature |
|---|---|---|
| 1100-PSP-{provider} | Créances / fonds chez le PSP | Actif |
| 1200-CASH-COD | Espèces à remettre (livreurs) | Actif |
| 1300-BANK | Banque YIANEN | Actif |
| 2100-SELLER-PENDING | Dû vendeurs — en attente | Passif |
| 2110-SELLER-AVAILABLE | Dû vendeurs — disponible | Passif |
| 2120-SELLER-BLOCKED | Dû vendeurs — bloqué | Passif |
| 2200-CUSTOMER-REFUND | Remboursements clients à payer | Passif |
| 4100-REV-COMMISSION | Produit commissions | Produit |
| 4200-REV-DELIVERY | Produit frais de livraison facturés | Produit |
| 6100-COST-DELIVERY | Coûts logistiques réels | Charge |
| 6200-COST-PSP-FEES | Frais PSP | Charge |
| 6300-COST-PROMO | Coupons financés par YIANEN | Charge |

Les sous-comptes vendeurs sont portés par une dimension `seller_id` sur les lignes (pas un compte par vendeur).

### 8.2 Écritures types (implémentées en Phase 8 : encaissement, éligibilité, blocage/déblocage, reversement)
| Événement | Débit | Crédit |
|---|---|---|
| Paiement confirmé (10 000 marchandises + 1 500 livraison, commission 1 000) | PSP 11 500 | SELLER-PENDING 9 000 · REV-COMMISSION 1 000 · REV-DELIVERY 1 500 |
| Frais PSP connus | COST-PSP-FEES | PSP |
| Éligibilité 48 h | SELLER-PENDING | SELLER-AVAILABLE |
| Blocage | SELLER-AVAILABLE (ou PENDING) | SELLER-BLOCKED |
| Reversement confirmé | SELLER-AVAILABLE | PSP ou BANK |
| Remboursement retour | SELLER-* (net) + REV-COMMISSION (commission rendue, selon politique) | CUSTOMER-REFUND |

- Contrainte : Σ débits = Σ crédits par `journal_entry` (contrôle applicatif + test d'intégrité nocturne).
- Immuabilité : aucun UPDATE/DELETE sur `journal_entries` / `journal_entry_lines` (droit MySQL de l'utilisateur applicatif restreint à INSERT/SELECT sur ces tables).
- Correction = écriture d'extourne liée (`reverses_entry_id`).
- `seller_wallets` = projection (cache) recalculable à partir du ledger ; un job de contrôle compare chaque nuit et alerte en cas d'écart.
- Commission rendue au vendeur en cas de retour : **à arbitrer** (question n°6).
- Encaissement d'une commande dont des articles ont été annulés avant l'encaissement : leur part est créditée à `2200-CUSTOMER-REFUND` (remboursement en Phase 9) ; si tout est annulé, la totalité (livraison comprise) est due au client. Si une partie seulement est annulée, les frais de livraison restent acquis — **à valider** (question n°11).

### 8.3 Rapprochements
- PSP : import/consultation des transactions du jour (API ou export CSV selon le PSP) vs `payment_transactions` → statut MATCHED / MISSING / AMOUNT_MISMATCH.
- COD : remises de caisse livreurs vs `cash_collections`.
- Écarts → `financial_reconciliations` + tâche pour la finance ; les fonds vendeurs concernés restent bloqués.

---

## 9. Paiements

- Interface `PaymentGateway` : `initialize()`, `verify(reference)`, `parseWebhook(headers, body)`, `refund()` (si supporté), `capabilities()`.
- Adaptateurs : `CinetPayAdapter`, `PayDunyaAdapter`, `CashOnDeliveryAdapter`. **Endpoints, paramètres, schémas de signature : rédigés uniquement à partir des documentations officielles en Phase 9** — rien n'est supposé ici, ni le paiement fractionné, ni le reversement automatique, ni le remboursement par API.
- Un paiement n'est `SUCCEEDED` qu'après vérification serveur : référence, montant exact, devise XOF, statut final, signature/authenticité.
- Paiement reçu sur une commande expirée/annulée → stock re-réservé si possible, sinon remboursement automatique + alerte.
- Doublons de webhook : ignorés grâce à la contrainte UNIQUE et à la machine à états (transition déjà faite = no-op).

---

## 10. Retours et litiges

- Politique paramétrable par catégorie : délai (jours après livraison), conditions (emballage d'origine, non utilisé), catégories exclues (hygiène, alimentaire…), frais de retour à la charge de (client / vendeur / YIANEN selon motif).
- Workflow : demande (motif, photos) → hold automatique sur la ligne → acceptation/refus (motivé) → collecte retour → contrôle au hub → remboursement (total/partiel) → écritures correctives (commission, net vendeur) → restock éventuel → clôture.
- Litige : ouverture par client ou vendeur, échanges dans la conversation liée, décision par le support (plafond) ou finance, issue tracée ; hold levé ou converti.

**Implémenté en Phase 12 (litiges ouverts par le client) :**
- Ouverture sur une **sous-commande livrée**, dans le délai `disputes.open_window_days` (jours après la confirmation de livraison) — paramètre **à fixer avec les CGV** : tant qu'il est vide, l'ouverture est refusée (503 `SETTING_MISSING`). Un seul litige en cours par sous-commande. Motifs : non conforme, endommagé, articles manquants, mauvais article, contrefaçon suspectée, autre ; description de 20 caractères minimum.
- À l'ouverture, le **net vendeur de chaque ligne active est bloqué** (`payout_holds`, motif DISPUTE, dans la limite de ce qui n'est pas déjà retenu). Si les fonds sont déjà reversés, le litige s'ouvre quand même et la régularisation passera par une dette vendeur.
- Conversation à trois : le client écrit → « attente vendeur » ; le vendeur répond → « en arbitrage » ; le support écrit (`tickets:handle`) sans changer d'interlocuteur. Le client voit « Support YIANEN » (pas le nom de l'agent).
- Décision motivée (10 caractères minimum) par un responsable (`disputes:decide`), une seule fois : **en faveur du vendeur** → retenues levées (fonds rendus selon leur état) ; **en faveur du client** → retenues conservées jusqu'au remboursement (Phase 9), événement `dispute.decided` avec `refundRequired`. Décision journalisée (audit) ; litige clos ensuite (plus de messages).
- Conformité aux obligations légales ivoiriennes (loi n° 2013-546 sur les transactions électroniques, droit de la consommation) : **à faire valider par un juriste** avant mise en production.

---

## 11. Notifications

| Événement | Client | Vendeur | Interne |
|---|---|---|---|
| Inscription / OTP | SMS + email | SMS + email | |
| Dossier vendeur (soumis, complément, approuvé, refusé) | | email + in-app | in-app (file de revue) |
| Commande créée / payée | email + SMS | in-app + SMS (nouvelle commande) | |
| Paiement échoué | email + SMS | | |
| Collecte planifiée | | SMS + in-app | logistique |
| Expédition / en livraison | SMS (+ WhatsApp si opt-in) | | |
| Livrée | SMS + email | in-app | |
| Reversement exécuté | | SMS + email | |
| Réclamation / retour / remboursement | email + SMS | in-app | support |

- Préférences et opt-in WhatsApp par utilisateur. Templates versionnés.
- BullMQ : 5 tentatives, backoff exponentiel, bascule de canal (WhatsApp → SMS) si échec définitif, file `dead-letter` visible dans l'admin.
