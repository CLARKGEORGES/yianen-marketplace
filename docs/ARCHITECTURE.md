# YIANEN MARKETPLACE — ARCHITECTURE (Phase 1)

Version : 0.1 — à valider
Date : 25/11/2026
Statut : PROPOSITION — aucune ligne de code métier écrite avant validation

---

## 0. Audit de l'environnement (étape 1 de la mission)

| Élément | Constat |
|---|---|
| Code existant | Aucun. Projet démarré from scratch. |
| Outils disponibles (poste de build) | Node.js 22 LTS, Docker 29 |
| Contraintes imposées | Stack obligatoire (Next.js / NestJS / Prisma / MySQL 8.4 LTS / Redis / BullMQ / Meilisearch / AWS) |
| Infrastructure déjà connue du porteur | VPS OVH + phpMyAdmin (utilisables en DEVELOPMENT / démo, pas en PRODUCTION cible) |
| Dépendances externes non contractualisées | CinetPay, PayDunya, fournisseur SMS, WhatsApp Business API, compte AWS, Cloudflare |

Conséquence : la Phase 1 produit les fondations documentaires ; les intégrations externes sont conçues derrière des interfaces (adaptateurs) et ne seront branchées qu'après lecture des documentations officielles et obtention des comptes sandbox.

---

## 1. Principes directeurs

1. **Monolithe modulaire** : un seul déployable API + un worker, découpés en modules NestJS aux frontières strictes (pas d'import croisé de repository entre modules ; communication par services publics ou événements internes).
2. **Cohérence financière avant tout** : toute opération touchant argent ou stock est transactionnelle (MySQL InnoDB, isolation READ COMMITTED + verrous ciblés), idempotente et journalisée.
3. **Paramétrage, jamais de valeurs en dur** : commissions, tarifs logistiques, coefficients volumétriques, délais de reversement, règles de retour → tables versionnées avec périodes de validité.
4. **Instantané (snapshot) au moment de la transaction** : chaque ligne de commande copie prix, taux, règle appliquée, tarif logistique. Une modification ultérieure ne réécrit jamais le passé.
5. **Le serveur fait foi** : prix, stocks, statut de paiement sont toujours recalculés / vérifiés côté API.
6. **Événements fiables** : pattern *Transactional Outbox* (table `outbox_events`) → BullMQ. Aucun événement perdu si Redis tombe.
7. **Extensibilité V2** : publicité, multi-pays, multi-devises prévus dans le modèle (champs `country_code`, `currency`) sans être développés.

---

## 2. Vue d'ensemble

```
                    ┌──────────────── Cloudflare (DNS, WAF, anti-DDoS) ───────────────┐
                    │                                                                 │
      ┌─────────────┴───────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
      │ storefront (Next.js)│  │ customer     │  │ seller       │  │ admin        │  │
      │ SSR/ISR, SEO        │  │ (Next.js)    │  │ (Next.js)    │  │ (Next.js)    │  │
      │ yianen.ci           │  │ compte.…     │  │ vendeur.…    │  │ admin.…      │  │
      └──────────┬──────────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  │
                 └─────────────┬──────┴─────────────────┴─────────────────┘          │
                               │ HTTPS / REST / JSON (packages/api-client typé)       │
                     ┌─────────▼──────────┐                                          │
                     │  ALB  →  api        │  NestJS (ECS Fargate, N tâches)          │
                     │  /v1/* + Swagger    │                                          │
                     └──┬──────┬──────┬───┘                                          │
                        │      │      │                                              │
              ┌─────────▼┐ ┌───▼────┐ ┌▼─────────────┐   ┌──────────────────────┐    │
              │ RDS MySQL│ │ Redis  │ │ Meilisearch  │   │ S3 (+ CloudFront)    │    │
              │ 8.4 LTS  │ │ BullMQ │ │ (index       │   │ images produits,     │    │
              │ Multi-AZ │ │ cache  │ │  catalogue)  │   │ documents vendeurs   │    │
              └─────▲────┘ └───▲────┘ └──────▲───────┘   │ (bucket privé)       │    │
                    │          │             │           └──────────────────────┘    │
                    │   ┌──────┴─────────────┴───┐                                   │
                    └───┤ worker (NestJS, BullMQ)│── emails / SMS / WhatsApp         │
                        │ outbox relay, payouts, │── PSP (vérifications, refunds)    │
                        │ expirations, indexing  │                                   │
                        └────────────────────────┘                                   │
         Webhooks PSP (CinetPay, PayDunya) ──► api /v1/webhooks/* ───────────────────┘
```

### Pourquoi 4 applications Next.js séparées (et non une seule)
- Surfaces de sécurité distinctes (admin isolé sur son sous-domaine, CSP et cookies propres).
- Déploiements indépendants, bundles plus légers.
- Code partagé via `packages/ui`, `packages/api-client`, `packages/validation`.

Alternative à arbitrer : fusionner `storefront` + `customer` dans une seule app (le parcours achat → compte est continu, SEO partagé). **Décision (Phase 3) : fusionnés** dans `apps/storefront` ; `seller` et `admin` restent séparés.

---

## 3. Monorepo

Outillage : **pnpm workspaces + Turborepo** (cache de build, pipelines par app).

```
YIANEN-MARKETPLACE/
  apps/
    storefront/        Next.js (App Router) — site public + espace client
    seller/            Next.js — portail vendeur
    admin/             Next.js — back-office
    api/               NestJS — API REST /v1
    worker/            NestJS standalone — consommateurs BullMQ + crons
  packages/
    ui/                Design system (Tailwind + shadcn/ui), tokens, composants
    types/             Types partagés (DTO générés depuis OpenAPI)
    validation/        Schémas Zod partagés front/back
    api-client/        Client typé généré (openapi-typescript) + hooks React Query
    config/            ESLint, TSConfig strict, Tailwind preset, Prettier
    utils/             Formatage FCFA, dates Africa/Abidjan, téléphone +225
    domain/            Fonctions pures métier testées (commission, tarification, arrondis)
  database/
    prisma/schema.prisma
    migrations/
    seeds/             Référentiels uniquement (zones, rôles, permissions) — jamais de fausses données en prod
    documentation/
  infrastructure/ docker/ terraform/ ci-cd/ monitoring/
  docs/
  tests/ (e2e Playwright, charge k6)
```

`packages/domain` est volontairement isolé : le calcul des commissions, du poids facturable et des arrondis FCFA y est écrit en fonctions pures, testées à 100 %, et utilisées par l'API (et affichables côté front pour les simulateurs admin).

---

## 4. Modules backend (bounded contexts)

| Module | Responsabilité | Tables principales |
|---|---|---|
| `identity` | Comptes, sessions, JWT/refresh, OTP, vérification | users, sessions, refresh_tokens, otp_codes |
| `access` | RBAC granulaire, politiques par ressource | roles, permissions, user_roles |
| `sellers` | Onboarding, KYC, validation, boutiques | sellers, seller_documents, seller_validation_history, stores |
| `catalog` | Catégories, marques, produits, variantes, modération | categories, brands, products, product_variants… |
| `inventory` | Stocks, mouvements, réservations | inventory, stock_movements, stock_reservations |
| `search` | Indexation Meilisearch, suggestions | (index externe) |

Phase 7 : les opérations de commande exécutées à la fois par l'API et par le worker (confirmation, expiration, annulation, remise en stock) vivent dans le paquet partagé `@yianen/commerce`, pour qu'une seule implémentation fasse foi.
| `cart` | Panier invité + connecté, fusion | carts, cart_items |
| `checkout` | Orchestration du checkout (saga) | — (utilise les autres) |
| `orders` | Commandes, sous-commandes, statuts | orders, sub_orders, order_items, order_status_history |
| `pricing` | Promotions, coupons | promotions, coupons, coupon_redemptions |
| `commission` | Moteur de commission | commission_rules, order_item_commissions |
| `payments` | Gateway abstraite + adaptateurs | payments, payment_transactions, payment_webhooks, refunds |
| `ledger` | Comptabilité en partie double | financial_accounts, journal_entries, journal_entry_lines |
| `wallets` | Soldes vendeurs (projection du ledger), blocages | seller_wallets, wallet_entries, payout_holds |
| `payouts` | Éligibilité 48 h, reversements | payout_eligibilities, seller_payouts, payout_transactions |
| `logistics` | Tarification, collectes, colis, tournées, preuves | delivery_*, shipments, pickup_*, tracking_events… |
| `returns` | Retours, litiges | return_requests, disputes |
| `support` | Tickets, messagerie | support_tickets, conversations, messages |
| `notifications` | Templates, canaux, envois, reprises | notifications, notification_deliveries |
| `settings` | Paramètres métier versionnés | business_settings, business_setting_history |
| `audit` | Journal des actions sensibles | audit_logs |
| `reporting` | KPI, tableaux de bord (lecture) | vues / tables d'agrégats |

Règle : un module n'écrit que dans ses propres tables. Les écritures multi-modules (ex. checkout) passent par une transaction Prisma `$transaction` orchestrée par un service applicatif qui appelle les services des modules avec le même client transactionnel.

---

## 5. Flux transverses critiques

### 5.1 Outbox
1. Dans la même transaction que le changement métier : `INSERT outbox_events (aggregate, type, payload, status=PENDING)`.
2. Le worker relaie toutes les ~1 s (`SELECT … FOR UPDATE SKIP LOCKED LIMIT 100`) vers les files BullMQ, marque `PUBLISHED`.
3. Les consommateurs sont idempotents (clé = `event_id`).

### 5.2 Idempotence HTTP
- En-tête `Idempotency-Key` obligatoire sur : checkout, initialisation paiement, remboursement, reversement, confirmation de livraison.
- Table `idempotency_keys (key, user_id, route, request_hash, response_snapshot, expires_at)` avec contrainte UNIQUE.

### 5.3 Concurrence sur le stock
- Réservation par `UPDATE inventory SET reserved = reserved + :q WHERE variant_id = :v AND (on_hand - reserved) >= :q` → 0 ligne affectée = rupture. Pas de lecture-puis-écriture.
- Réservations à durée de vie (`expires_at`, défaut paramétrable 30 min pour Mobile Money). Job d'expiration → libération + annulation commande non payée.

### 5.4 Webhooks PSP
- Stockage brut immédiat (`payment_webhooks`, UNIQUE sur `provider + provider_event_id` ou hash), réponse 200 rapide.
- Traitement asynchrone : **revérification serveur-à-serveur du statut auprès du PSP** (référence, montant, devise XOF, statut, signature) avant tout changement d'état.

---

## 6. Sécurité (résumé — détaillé dans SECURITY.md en Phase 5)

- Access token JWT court (15 min) en mémoire / cookie httpOnly ; refresh token **opaque**, haché en base, rotatif avec détection de réutilisation (révocation de toute la famille).
- Cookies `Secure; HttpOnly; SameSite=Lax` + jeton CSRF double-submit pour les apps qui utilisent les cookies.
- RBAC (permissions `resource:action`, ex. `payouts:approve`) + **contrôle d'appartenance** systématique (vendeur → `seller_id` du token, jamais du paramètre).
- Actions financières sensibles en **double validation** (maker/checker) : approbation de reversement, remboursement manuel, modification de taux.
- Documents KYC : bucket S3 privé, URLs présignées courtes, scan antivirus (ClamAV dans le worker), contrôle MIME réel.
- Chiffrement applicatif (AES-256-GCM, clé KMS) des données sensibles : numéros Mobile Money de reversement, RIB, pièces d'identité (métadonnées).
- Rate limiting Redis (login, OTP, recherche, webhooks), WAF Cloudflare.
- Conformité : loi ivoirienne n° 2013-450 relative à la protection des données à caractère personnel (autorité : ARTCI) — déclaration/autorisation des traitements, et **autorisation préalable pour transfert hors CEDEAO** si hébergement AWS Europe (voir risques). À valider avec un juriste.

---

## 7. Hébergement AWS — choix de région

AWS n'a pas de région en Afrique de l'Ouest. Options :
- `eu-west-3` (Paris) ou `eu-west-1` (Irlande) : généralement la meilleure latence depuis Abidjan (câbles sous-marins vers l'Europe).
- `af-south-1` (Le Cap) : sur le continent mais souvent plus lent depuis Abidjan, coûts plus élevés.

**Recommandation** : `eu-west-3` + Cloudflare/CloudFront pour le statique, sous réserve de l'autorisation ARTCI de transfert de données. Mesurer la latence réelle depuis Abidjan (Orange, MTN, Moov) avant décision finale.

---

## 8. Performance et capacité (10 000 → 100 000 clients)

Ordre de grandeur : 100 000 clients ≈ quelques centaines d'utilisateurs simultanés en pointe, < 50 commandes/minute. Un monolithe bien indexé le supporte largement.

- Storefront en ISR/SSR + cache CDN (pages catégories, fiches produits) ; invalidation sur événement `product.updated`.
- Recherche et listes filtrées → Meilisearch (jamais `LIKE %…%` sur MySQL).
- Images : S3 + CloudFront, formats WebP/AVIF via `next/image`, tailles multiples.
- Pagination par curseur pour les listes admin volumineuses.
- Réplica de lecture RDS seulement si les rapports l'exigent (pas au lancement).
- Optimisation mobile : budget JS < 200 Ko sur la page d'accueil, connexions 3G/4G ciblées.
