# YIANEN MARKETPLACE — SPÉCIFICATION API (Phase 1, niveau contrat)

Base : `https://api.<domaine>/v1` — REST/JSON — OpenAPI 3.1 généré par `@nestjs/swagger` (Swagger UI désactivé en production, exposé en staging).
Version : 0.1 — à valider. Les DTO détaillés sont produits module par module à partir de la Phase 5.

---

## 1. Conventions

| Sujet | Règle |
|---|---|
| Identifiants | `public_id` (ULID) uniquement. |
| Montants | Chaîne décimale `"12500.00"` + `currency: "XOF"` (jamais de float JSON). |
| Dates | ISO 8601 UTC (`2026-11-25T14:58:00.000Z`). |
| Pagination | `?limit=20&cursor=…` → `{ data, nextCursor }` ; pages numérotées sur le storefront pour le SEO (`?page=`). |
| Erreurs | `{ "error": { "code": "STOCK_INSUFFICIENT", "message": "…", "details": {…}, "requestId": "…" } }` ; codes HTTP standard, 409 pour conflit métier, 422 pour validation. |
| Idempotence | En-tête `Idempotency-Key` (UUID) **obligatoire** sur les routes marquées 🔒. |
| Auth | `Authorization: Bearer <access>` ou cookie httpOnly ; refresh via `/auth/refresh`. |
| Préfixes | `/public` (anonyme), `/me` (client), `/seller` (vendeur), `/admin` (personnel), `/courier` (livreur), `/webhooks`. |
| Sécurité | Chaque route déclare sa permission (`@RequirePermission('payouts:approve')`) ; les routes `/seller/*` filtrent toujours par le `seller_id` du jeton. |

---

## 2. Authentification — `/auth` (✅ implémenté en Phase 5 — détail dans Swagger `/docs`)

| Méthode | Route | Description |
|---|---|---|
| POST | /auth/register | Inscription (e-mail et/ou téléphone) → code envoyé (réponse 202 générique) |
| POST | /auth/otp | Demander un code : `VERIFY` ou `PASSWORD_RESET` |
| POST | /auth/verify | Confirmer l'e-mail ou le téléphone |
| POST | /auth/login | Connexion → jeton d'accès (JSON) + cookie de rafraîchissement |
| POST | /auth/refresh | Rotation (cookie + `X-CSRF-Token`) |
| POST | /auth/logout | Fermer la session courante |
| POST | /auth/password/reset | Nouveau mot de passe avec le code |
| GET/PATCH | /me | Profil, rôles, permissions |
| POST | /me/password | Changer de mot de passe |
| GET · DELETE | /me/sessions · /me/sessions/:id | Appareils connectés |
| GET | /admin/roles · /admin/audit-logs | Rôles ; journal d'audit |
| GET · POST · DELETE | /admin/users/:id/roles[/:roleCode] | Rôles d'un utilisateur |
| POST | /admin/users/:id/disable | Désactiver un compte |

## 3. Public / Storefront — `/public` (✅ Phase 6 : catégories, marques, recherche, suggestions, fiche produit, boutique)

| Méthode | Route |
|---|---|
| GET | /public/categories (arbre) · /public/categories/:slug |
| GET | /public/brands · /public/brands/:slug |
| GET | /public/products?category=&brand=&seller=&priceMin=&priceMax=&rating=&inStock=&sort=&page= |
| GET | /public/products/:slug (fiche + variantes + avis résumé) |
| GET | /public/products/:slug/reviews |
| GET | /public/search?q= · /public/search/suggest?q= (Meilisearch) |
| GET | /public/stores/:slug · /public/stores/:slug/products |
| GET | /public/home (bannières, promos, nouveautés, meilleures ventes) |
| GET | /public/delivery/locations?parent= (communes/localités) |
| POST | /public/delivery/estimate (estimation indicative depuis la fiche produit) |
| GET | /public/pages/:slug (FAQ, CGV, mentions…) |
| POST | /public/contact |

## 3 bis. Public — ajouts Phase 11

| Méthode | Route | Notes |
|---|---|---|
| GET | /public/delivery-locations | communes desservies (formulaire d'adresse) |
| GET | /public/sitemap?type=products\|stores\|categories&page= | entrées du plan du site, 5 000 par page |

`POST /me/checkout/preview` : `paymentMethod` devient facultatif (la disponibilité du paiement à la livraison est toujours renvoyée) ; il reste obligatoire pour `POST /me/checkout`.

## 4. Client — `/me` (✅ Phase 7 : adresses, panier, récapitulatif, checkout, commandes, annulation)

Implémenté en Phase 7 (détail et schémas dans Swagger `/docs`) :

| Méthode | Route | Notes |
|---|---|---|
| GET/POST/PATCH/DELETE | /cart · /cart/items · /cart/items/:variantId | accessible sans compte : jeton `X-Cart-Token` renvoyé à la création |
| POST | /cart/merge | fusion du panier invité à la connexion |
| CRUD | /me/addresses | |
| POST | /me/checkout/preview | total recalculé, livraison détaillée, disponibilité COD |
| POST 🔒 | /me/checkout | `Idempotency-Key` obligatoire, `expectedTotal` contrôlé (409 `PRICE_CHANGED`) |
| GET | /me/orders · /me/orders/:id | |
| POST | /me/orders/:id/cancel | motif ≥ 5 caractères ; avant acceptation vendeur |

Contrat cible (phases suivantes) :

| Méthode | Route |
|---|---|
| GET/PATCH | /me · /me/notification-preferences |
| CRUD | /me/addresses |
| GET/POST/PATCH/DELETE | /me/cart · /me/cart/items · /me/cart/merge |
| POST | /me/checkout/quote (revalidation prix/stock + devis livraison) |
| POST 🔒 | /me/checkout (crée commande + sous-commandes + réservations) |
| POST 🔒 | /me/orders/:id/payments (initialise le paiement PSP → URL/instructions) |
| GET | /me/payments/:id (statut — lu en base, jamais déduit du navigateur) |
| GET | /me/orders · /me/orders/:id · /me/orders/:id/tracking · /me/orders/:id/invoice (PDF) |
| POST 🔒 | /me/orders/:id/cancel (si autorisé par le statut) |
| POST | /me/orders/:id/confirm-receipt |
| CRUD | /me/favorites |
| POST | /me/reviews |
| POST/GET | /me/returns · /me/returns/:id |
| POST/GET | /me/disputes · /me/tickets · /me/conversations/:id/messages |
| GET | /me/notifications · PATCH /me/notifications/:id/read |

## 4 bis. Client — litiges (✅ Phase 12)

| Méthode | Route |
|---|---|
| POST | /me/orders/:id/disputes `{subOrderId, reason, description}` — sous-commande livrée, dans `disputes.open_window_days` (503 si non paramétré) ; 409 `DISPUTE_ALREADY_OPEN`, 422 `NOT_DELIVERED` / `DISPUTE_WINDOW_CLOSED` |
| GET | /me/disputes · /me/disputes/:id (échanges ; l'agent apparaît « Support YIANEN ») |
| POST | /me/disputes/:id/messages `{body}` (409 `DISPUTE_CLOSED` après décision) |

## 5. Vendeur — `/seller` (✅ Phase 6 : candidature, pièces, boutique, images, produits, stocks ; ✅ Phase 7 : commandes ; ✅ Phase 8 : finances)

Implémenté en Phase 12 : `GET /seller/dashboard` (commandes par statut, catalogue, stock bas, ventes 30 j par jour, soldes si `seller:finance:read`), `GET /seller/disputes(+/:id)`, `POST /seller/disputes/:id/messages`.

Implémenté en Phase 8 : `GET /seller/finance/wallet · /entries · /commissions · /holds · /eligibilities · /payouts`, `GET/POST /seller/finance/payout-methods`, `DELETE /seller/finance/payout-methods/:id`, `POST /seller/finance/payouts` 🔒 (`Idempotency-Key`), `POST /seller/finance/payouts/:id/cancel`.


| Méthode | Route |
|---|---|
| POST | /seller/applications (création du dossier, DRAFT) |
| PATCH/POST | /seller/applications/current · /seller/applications/current/submit |
| POST | /seller/documents (URL présignée) · POST /seller/documents/:id/confirm |
| GET/PATCH | /seller/store · /seller/store/settings |
| GET | /seller/dashboard?from=&to= |
| CRUD | /seller/products · /seller/products/:id/variants · /seller/products/:id/images |
| POST | /seller/products/:id/submit · /seller/products/:id/unpublish |
| GET/PATCH | /seller/inventory · POST /seller/inventory/adjustments |
| CRUD | /seller/promotions |
| GET | /seller/orders?status= · /seller/orders/:subOrderId |
| POST | /seller/orders/:id/actions `{action: accept \| reject \| preparing \| ready, reason?}` (✅ Phase 7) |
| GET | /seller/pickups · /seller/shipments |
| GET/POST | /seller/returns · /seller/returns/:id/respond |
| GET | /seller/finance/wallet · /seller/finance/entries · /seller/finance/commissions · /seller/finance/holds |
| CRUD | /seller/payout-methods |
| POST 🔒 | /seller/payouts (demande de reversement) · GET /seller/payouts |
| CRUD | /seller/team (collaborateurs, rôles limités à la boutique) |

## 6. Administration — `/admin`

| Domaine | Routes principales |
|---|---|
| Tableau de bord | ✅ Phase 12 : GET /admin/dashboard (files d'attente et indicateurs 24 h, chaque bloc selon la permission). Cible : GET /admin/dashboard/kpis?from=&to= (GMV, CA, commissions, marge logistique, taux livraison/retour…) |
| Utilisateurs | /admin/users, /admin/users/:id/lock, /admin/roles, /admin/permissions |
| Vendeurs | /admin/sellers?status= · POST /:id/approve · /request-completion · /reject · /suspend · /reactivate · GET /:id/documents/:docId/url |
| Catalogue | /admin/categories (CRUD + arbre) · /admin/brands · /admin/products?status=PENDING_REVIEW · POST /:id/approve · /reject |
| Commissions | ✅ Phase 8 : GET/POST /admin/commission-rules · POST /:id/approve · /:id/reject · /:id/end · GET /admin/commission-rules/simulate?productId=&date= |
| Logistique (paramétrage) | ✅ Phase 7 : GET /admin/delivery/zones · PATCH /locations/:id · POST /rate-cards · POST /rate-cards/:id/approve (double validation) · GET /rate-cards/:id. Cible : /admin/delivery/zones · /locations · /rate-cards (+ /approve) · /weight-ranges · /surcharges · POST /admin/delivery/simulate |
| Logistique (opérations) | ✅ Phase 10 : GET/POST /admin/logistics/hubs · GET/POST /admin/logistics/couriers · PATCH /couriers/:userId · GET /pickups?status=&subOrderStatus= (✅ Phase 12 : file du hub) · GET /couriers/candidate?identifier= (✅ Phase 12) · POST /pickups/:id/schedule · POST /sub-orders/:id/receive · /sub-orders/:id/qc · /sub-orders/:id/qc-failure/resolve · GET /ready-to-pack · POST /orders/:id/pack · GET /shipments(+/:id) · POST /shipments/:id/costs · /give-up · /return-received · GET/POST /routes · POST /routes/:id/cancel · GET /cash · POST /cash/remit |
| Caisse COD (finance) | ✅ Phase 10 : POST /admin/finance/cod/reconcile · POST /admin/finance/cod/:id/resolve |
| Commandes | ✅ Phase 7 : /admin/orders · /admin/orders/:id · POST /admin/orders/:id/cancel · POST /admin/orders/sub-orders/:id/cancel |
| Coupons | ✅ Phase 7 : GET/POST /admin/coupons (financés par YIANEN) |
| Paiements | /admin/payments · POST /admin/payments/:id/reverify |
| Remboursements | /admin/refunds · POST /:id/approve 🔒 · /:id/mark-paid 🔒 |
| Finance | ✅ Phase 8 : GET /admin/finance/journal · /trial-balance · /sellers/:id/wallet · /wallets/verification. Cible : /admin/finance/journal · /accounts/:code/balance · /admin/finance/reconciliations (CRUD, import) · /admin/finance/cod-remittances |
| Reversements | ✅ Phase 8 : GET /admin/payouts(+/:id) · POST /:id/prepare · /:id/approve · /:id/mark-paid · /:id/fail · GET /admin/payout-methods/pending · POST /admin/payout-methods/:id/reveal · /:id/verify · GET/POST /admin/finance/holds · POST /admin/finance/holds/:id/release. Cible : /admin/payouts?status= · POST /:id/prepare 🔒 · /:id/approve 🔒 · /:id/mark-paid 🔒 · /:id/fail · /admin/holds (créer/lever) |
| Retours & litiges | ✅ Phase 12 : GET /admin/disputes?status= · GET /admin/disputes/:id · POST /:id/messages (`tickets:handle`) · POST /:id/decide `{outcome: CUSTOMER \| SELLER, resolution}` (`disputes:decide`). Cible : /admin/returns |
| Support | /admin/tickets · assignation, réponses |
| Paramètres | GET/PATCH /admin/settings/business (historisé) · /admin/notifications/templates |
| Audit | GET /admin/audit-logs?actor=&resource=&from= |
| Files | GET /admin/jobs/dead-letter · POST /admin/jobs/:id/retry |

## 7. Livreur — `/courier` (✅ Phase 10 — API de la PWA livreur)

| Méthode | Route | Notes |
|---|---|---|
| GET | /courier/me · /courier/routes(?date) · /courier/routes/:id | coordonnées des arrêts uniquement pendant une tournée non terminée |
| POST | /courier/consent | géolocalisation consentie / retirée |
| POST | /courier/routes/:id/start · /end | au départ, chaque destinataire reçoit son code de remise |
| POST | /courier/pickups/:id/collect · /fail | quantités = quantités commandées, sinon échec motivé |
| POST | /courier/shipments/:id/resend-code · /proof-upload | 3 envois de code / 24 h ; photo privée si autorisée |
| POST 🔒 | /courier/shipments/:id/deliver | code (ou photo + nom), montant COD exact, position si consentie |
| POST | /courier/shipments/:id/fail | motif ; retour automatique au-delà du maximum paramétré |

Suivi : `GET /tracking/:trackingNumber` (public, sans donnée personnelle), `GET /me/orders/:id/tracking`, `GET /seller/pickups`.

## 8. Webhooks — `/webhooks`

| Méthode | Route | Règle |
|---|---|---|
| POST | /webhooks/cinetpay | Stockage brut, signature vérifiée selon doc officielle, 200 rapide, traitement asynchrone + revérification serveur |
| POST | /webhooks/paydunya | idem |
| POST | /webhooks/sms/:provider · /webhooks/whatsapp | Accusés de réception |

Aucun format de payload PSP n'est décrit ici volontairement : il sera recopié de la documentation officielle en Phase 9.

## 9. Santé et exploitation

`GET /health/live`, `GET /health/ready` (MySQL, Redis, Meilisearch), métriques internes non exposées publiquement.
