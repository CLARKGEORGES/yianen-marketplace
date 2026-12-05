# YIANEN MARKETPLACE — MODÈLE RELATIONNEL (Phase 1)

SGBD : MySQL 8.4 LTS (InnoDB, `utf8mb4_0900_ai_ci`), Prisma ORM + Prisma Migrate.
Version : 0.1 — à valider. Le `schema.prisma` complet sera généré en Phase 2 à partir de ce document.

---

## 1. Conventions

| Sujet | Convention |
|---|---|
| Clés primaires | `id BIGINT UNSIGNED AUTO_INCREMENT` (performance d'index InnoDB) + `public_id CHAR(26)` ULID UNIQUE exposé dans les API/URLs (jamais d'ID séquentiel public). |
| Montants | `DECIMAL(15,2)` ; taux `DECIMAL(7,4)` ; poids `DECIMAL(10,3)` kg ; dimensions `DECIMAL(8,2)` cm. |
| Devise | `currency CHAR(3) DEFAULT 'XOF'` sur toutes les tables monétaires (prépare le multi-pays). |
| Dates | `DATETIME(3)` en **UTC** ; conversion Africa/Abidjan (UTC+0, sans heure d'été) à l'affichage. |
| Statuts | Enum Prisma → colonne `ENUM` MySQL native (Phase 2). Ajouter une valeur en fin de liste est une opération instantanée ; ne jamais renommer/supprimer une valeur sans migration de données. Les historiques (`order_status_history`) stockent le statut en `VARCHAR(32)`. |
| Clés étrangères vers tables à CHECK | `onUpdate: Restrict` lorsque la colonne FK participe à un CHECK (limite MySQL), ex. `commission_rules`. |
| Suppression | Logique (`deleted_at`) pour les entités métier ; **interdite** pour finance et historiques. |
| Audit | `created_at`, `updated_at`, `created_by`, `updated_by` ; `version INT` pour le verrouillage optimiste des entités éditées en concurrence (produits, règles, paramètres). |
| Nommage | snake_case pluriel ; FK `<entité>_id` ; index `idx_<table>_<cols>` ; unique `uq_<table>_<cols>`. |
| Clés étrangères | `ON DELETE RESTRICT` par défaut (aucune cascade sur données financières). |

Légende des tables ci-dessous : **PK**, FK →, UQ = unique, IX = index.

---

## 2. Identité et accès

**users** : id, public_id UQ, email UQ NULL, phone_e164 UQ NULL (+225…), password_hash (argon2id), first_name, last_name, status (ACTIVE/LOCKED/DISABLED), email_verified_at, phone_verified_at, last_login_at, failed_login_count, locked_until, timestamps, deleted_at.
— CHECK applicatif : email ou téléphone obligatoire.

**roles** : id, code UQ, label, scope (PLATFORM / SELLER), is_system.
**permissions** : id, code UQ (`resource:action`), description.
**role_permissions** *(ajout)* : role_id →, permission_id → ; PK composite.
**user_roles** : user_id →, role_id →, seller_id → NULL (rôle limité à une boutique pour collaborateurs vendeurs) ; UQ(user_id, role_id, seller_id).
**sessions** : id, user_id →, ip, user_agent, created_at, last_seen_at, revoked_at.
**refresh_tokens** *(ajout)* : id, session_id →, token_hash UQ, family_id IX, expires_at, used_at, revoked_at.
**otp_codes** *(ajout)* : id, user_id → NULL, target, purpose, code_hash, attempts, expires_at, consumed_at ; IX(target, purpose).
**addresses** : id, user_id →, label, recipient_name, phone_e164, delivery_location_id → (commune/localité), street, landmark (repère — essentiel en CI), lat/lng NULL, is_default.

---

## 3. Vendeurs

**sellers** : id, public_id, user_id → (titulaire), type (INDIVIDUAL/COMPANY), legal_name, trade_name, rccm NULL, tax_id (NCC) NULL, status, status_reason, approved_at, approved_by, suspended_at, commission_profile NULL ; IX(status).
**seller_documents** : id, seller_id →, document_type, s3_key, mime, size_bytes, sha256, scan_status (PENDING/CLEAN/INFECTED), review_status (PENDING/ACCEPTED/REJECTED), reviewer_id, reviewed_at, expires_at NULL.
**seller_verification** : id, seller_id → UQ, checklist JSON, risk_level, verified_phone, verified_payout_method, notes.
**seller_validation_history** : id, seller_id → IX, from_status, to_status, reason, actor_id, created_at — *append-only*.
**seller_payout_methods** : id, seller_id →, method (ORANGE_MONEY/MTN_MOMO/WAVE/BANK_TRANSFER), account_holder, account_identifier_enc (chiffré), account_last4, bank_name NULL, status (PENDING_VERIFICATION/ACTIVE/DISABLED), verified_at, cooldown_until, is_default.
**stores** : id, seller_id → UQ (1 boutique/vendeur en V1, relation prête pour N), slug UQ, name, description, logo_key, banner_key, email, phone, pickup_address_id → (adresse de collecte), rating_avg, rating_count, status.
**store_settings** : store_id → PK, handling_time_hours, vacation_mode, return_address_id, policies JSON.

---

## 4. Catalogue

**categories** : id, parent_id → NULL, slug UQ, name, path (matérialisé `/1/5/23/`) IX, depth, position, is_active, requires_review_on_edit, return_policy_id → NULL, seo_title, seo_description, attribute_schema JSON.
**brands** : id, slug UQ, name, logo_key, is_active.
**products** : id, public_id, seller_id → IX, store_id →, category_id → IX, brand_id → NULL, slug, title, description (HTML assaini), status IX, moderation_reason, published_at, rating_avg, rating_count, version, deleted_at ; UQ(store_id, slug) ; IX(category_id, status).
**product_variants** : id, product_id → IX, sku, option_values JSON (ex. {taille: "M"}), price DECIMAL, compare_at_price NULL, weight_kg, length_cm, width_cm, height_cm, is_fragile, barcode NULL, is_active ; **UQ(seller_id, sku)** (seller_id dénormalisé).
**product_images** : id, product_id →, variant_id → NULL, s3_key, alt, position, width, height.
**product_attributes** : id, product_id →, attribute_code, value ; IX(attribute_code, value) (filtres).

---

## 5. Stock

**warehouses** : id, code UQ, name, type (YIANEN_HUB / SELLER_LOCATION), location_id →, address.
**inventory** : id, variant_id →, warehouse_id →, on_hand INT, reserved INT, low_stock_threshold ; **UQ(variant_id, warehouse_id)** ; CHECK(on_hand ≥ 0, reserved ≥ 0, reserved ≤ on_hand).
**stock_movements** : id, inventory_id →, type (IN/OUT/ADJUST/RESERVE/RELEASE/RETURN), quantity (signé), reason, ref_type, ref_id, actor_id, created_at — *append-only*.
**stock_reservations** : id, variant_id →, inventory_id →, order_item_id → UQ, quantity, status (ACTIVE/CONSUMED/RELEASED/EXPIRED), expires_at IX.

---

## 6. Panier et commandes

**carts** : id, user_id → NULL, guest_token UQ NULL, status (ACTIVE/CHECKING_OUT/CONVERTED/ABANDONED), coupon_code NULL, updated_at.
**cart_items** : id, cart_id →, variant_id →, quantity, added_price ; UQ(cart_id, variant_id).

**orders** : id, public_id, order_number UQ (ex. `YN-2611-000123`), user_id → IX, status IX, currency, items_subtotal, discount_total, delivery_fee_total, grand_total, payment_method, shipping_address_snapshot JSON, delivery_quote_id →, idempotency_key UQ, placed_at IX, expires_at, cancelled_at, cancel_reason.
**sub_orders** : id, order_id → IX, seller_id → IX, sub_order_number UQ, status IX, items_subtotal, discount_total, seller_accept_deadline, accepted_at, ready_at, delivered_confirmed_at, closed_at ; IX(seller_id, status, created_at).
**order_items** : id, sub_order_id → IX, variant_id →, product_id →, sku_snapshot, title_snapshot, options_snapshot JSON, unit_price, unit_discount, quantity, line_total, weight_kg_snapshot, dims_snapshot JSON, status (ACTIVE/CANCELLED/RETURNED/REFUNDED), quantity_returned.
**order_status_history** : id, order_id → NULL, sub_order_id → NULL, from_status, to_status, actor_type (CUSTOMER/SELLER/ADMIN/SYSTEM/COURIER), actor_id, reason, created_at — *append-only*.
**idempotency_keys** *(ajout)* : id, key, user_id, route, request_hash, response_status, response_body JSON, created_at, expires_at ; UQ(key, user_id, route).

---

## 7. Commissions

**commission_rules** : id, rule_type (PRODUCT/SELLER_CATEGORY/CATEGORY/DEFAULT), product_id NULL, seller_id NULL, category_id NULL, rate_percent DECIMAL(7,4), valid_from, valid_to NULL, status (DRAFT/PENDING_APPROVAL/ACTIVE/RETIRED), version, supersedes_rule_id NULL, created_by, approved_by, approved_at, note.
IX(rule_type, product_id, valid_from), IX(rule_type, seller_id, category_id, valid_from), IX(rule_type, category_id, valid_from).
CHECK(rate_percent BETWEEN 0 AND 100). Non-chevauchement vérifié en transaction avec verrou sur la cible.

**order_item_commissions** : id, order_item_id → IX, entry_type (INITIAL/ADJUSTMENT), base_amount, rate_percent, commission_amount, seller_net_amount, commission_rule_id →, rule_type, calculated_at — *append-only*.

---

## 8. Paiements

**payments** : id, public_id, order_id → IX, provider (CINETPAY/PAYDUNYA/COD), method (ORANGE_MONEY/MTN_MOMO/WAVE/CARD/CASH), amount, currency, status (PENDING/SUCCEEDED/FAILED/EXPIRED/CANCELLED/PARTIALLY_REFUNDED/REFUNDED), provider_reference UQ NULL, merchant_reference UQ, verified_at, failure_reason, fee_amount NULL.
**payment_transactions** : id, payment_id →, type (INIT/VERIFY/CAPTURE/REFUND), request JSON (secrets masqués), response JSON, http_status, provider_status, created_at — *append-only*.
**payment_webhooks** : id, provider, provider_event_key, signature_valid, headers JSON, raw_body MEDIUMTEXT, received_at, processed_at, processing_status, error ; **UQ(provider, provider_event_key)**.
**refunds** : id, public_id, payment_id →, order_id →, return_request_id NULL, amount, reason, method (PSP/MOBILE_MONEY_MANUAL/BANK/CASH), status (REQUESTED/APPROVED/PROCESSING/SUCCEEDED/FAILED), provider_reference, idempotency_key UQ, requested_by, approved_by.
**refund_items** *(ajout)* : refund_id →, order_item_id →, quantity, amount.

---

## 9. Finances

**financial_accounts** : id, code UQ, name, type (ASSET/LIABILITY/REVENUE/EXPENSE/EQUITY), normal_side (DEBIT/CREDIT), is_active.
**journal_entries** : id, public_id, entry_date, event_type, ref_type, ref_id, description, reverses_entry_id → NULL UQ, idempotency_key UQ, created_by, created_at — *immuable*.
**journal_entry_lines** : id, journal_entry_id → IX, account_id → IX, seller_id NULL IX, order_id NULL, sub_order_id NULL, order_item_id NULL, debit DECIMAL DEFAULT 0, credit DECIMAL DEFAULT 0, currency ; CHECK(debit ≥ 0 AND credit ≥ 0 AND (debit = 0) <> (credit = 0)).
**seller_wallets** : seller_id → PK, pending_amount, available_amount, blocked_amount, paid_out_total, debt_amount, last_entry_id, updated_at, version — *projection*.
**wallet_entries** : id, seller_id → IX, bucket (PENDING/AVAILABLE/BLOCKED/PAID_OUT/DEBT), amount (signé), journal_entry_id →, ref_type, ref_id, created_at — *append-only*.
**payout_holds** *(ajout, requis par la règle « blocage limité au montant concerné »)* : id, seller_id →, sub_order_id NULL, order_item_id NULL, amount, reason_type (DISPUTE/RETURN/FRAUD/UNRECONCILED/OTHER), reason_text, status (ACTIVE/RELEASED/CONVERTED), created_by, released_by, released_at, release_reason.
**payout_eligibilities** : id, order_item_id → UQ, seller_id → IX, delivery_confirmed_at, eligible_at IX, eligible_amount, blocked_amount, released_at NULL, payout_id NULL, status (WAITING/ELIGIBLE/BLOCKED/RELEASED/PAID).
**seller_payouts** : id, public_id, seller_id → IX, payout_method_id →, amount, fee_amount, status (REQUESTED/PREPARED/APPROVED/PROCESSING/PAID/FAILED/CANCELLED), requested_by, prepared_by, approved_by (≠ prepared_by), idempotency_key UQ, operator_reference, proof_key NULL, paid_at.
**payout_transactions** : id, payout_id →, attempt_no, request JSON, response JSON, status, created_at ; UQ(payout_id, attempt_no).
**cash_collections** *(ajout, COD)* : id, sub_order_id/shipment_id →, courier_id →, amount_expected, amount_collected, collected_at, remitted_at, remittance_id NULL, status (COLLECTED/REMITTED/RECONCILED/DISCREPANCY).
**financial_reconciliations** : id, source (CINETPAY/PAYDUNYA/COD/BANK), period_start, period_end, status, matched_count, mismatch_count, details JSON, performed_by, closed_at.

---

## 10. Logistique

**delivery_zones** : id, code UQ (Z1/Z2/Z3), name, is_active.
**delivery_locations** : id, parent_id NULL, type (REGION/CITY/COMMUNE/LOCALITY), name, zone_id →, is_serviceable ; IX(zone_id).
**delivery_rate_cards** : id, zone_id →, origin_zone_id NULL, name, kind (CUSTOMER_PRICE/INTERNAL_COST), valid_from, valid_to NULL, status, version, approved_by.
**delivery_weight_ranges** : id, rate_card_id →, min_kg, max_kg NULL, base_price, price_per_extra_kg ; UQ(rate_card_id, min_kg).
**delivery_surcharges** : id, rate_card_id → NULL (NULL = global), code, label, calc_type (FIXED/PERCENT/PER_KG/PER_PARCEL), value, applies_when JSON, valid_from, valid_to.
**delivery_quotes** : id, cart_id/order_id, destination_location_id →, zone_id, rate_card_id, volumetric_divisor, total_billable_kg, parcels_count, customer_fee, estimated_cost, created_at, expires_at.
**delivery_quote_items** : id, quote_id →, sub_order_ref/seller_id, line_type (BASE/PICKUP/PREPARATION/TRANSPORT/SURCHARGE), code, amount, detail JSON.
**shipments** : id, public_id, tracking_number UQ, order_id →, type (OUTBOUND/RETURN), status IX, warehouse_id, destination_address_snapshot JSON, attempts_count, delivered_confirmed_at, carrier (INTERNAL/partenaire).
**shipment_packages** : id, shipment_id →, label_code UQ, weight_kg, length/width/height, billable_kg.
**shipment_items** : id, package_id →, order_item_id →, quantity.
**shipment_costs** : id, shipment_id →, cost_type, amount, supplier, incurred_at — *coûts réels → marge*.
**pickup_requests** : id, sub_order_id →, seller_id →, pickup_address_snapshot JSON, window_start, window_end, status, courier_id NULL, picked_up_at.
**pickup_items** : id, pickup_request_id →, order_item_id →, qty_expected, qty_received, qc_status, qc_note.
**delivery_agents** : id, user_id → UQ, type (EMPLOYEE/FREELANCE/PARTNER), vehicle, zone_ids JSON, status, geoloc_consent_at.
**delivery_routes** : id, route_date, agent_id →, zone_id, status, started_at, ended_at.
**delivery_assignments** : id, route_id →, shipment_id / pickup_request_id, sequence, status ; UQ(route_id, sequence).
**tracking_events** : id, shipment_id → IX, code, label, location_text, lat, lng, actor_id, occurred_at — *append-only*.
**delivery_proofs** : id, shipment_id →, type (OTP/PHOTO/SIGNATURE), otp_verified_at, photo_key, signature_key, recipient_name, lat, lng, captured_at.
**return_requests** : id, public_id, order_item_id →, customer_id, quantity, reason_code, description, photos JSON, status (REQUESTED/ACCEPTED/REJECTED/PICKUP_SCHEDULED/RECEIVED/INSPECTED/REFUNDED/CLOSED), decision_reason, decided_by, return_shipment_id NULL.
**return_policies** *(ajout)* : id, name, window_days, conditions JSON, return_fee_payer_rules JSON, valid_from.

---

## 11. Marketing (V1 sans publicité payante)

**promotions** : id, scope (PRODUCT/CATEGORY/STORE/PLATFORM), owner (SELLER/PLATFORM), seller_id NULL, type (PERCENT/FIXED), value, starts_at, ends_at, status, funded_by.
**promotion_targets** *(ajout)* : promotion_id →, target_type, target_id.
**coupons** : id, code UQ, type, value, min_order_amount, max_discount, usage_limit, per_user_limit, starts_at, ends_at, funded_by, status.
**coupon_redemptions** *(ajout)* : coupon_id →, user_id →, order_id → UQ, amount.
**campaigns** : id, name, type (EMAIL/SMS/HOME_BANNER), status, schedule — *pas de CPC/CPM/enchères en V1*.
**loyalty_points** : id, user_id →, delta, reason, ref_id, expires_at — *table présente, fonctionnalité désactivée par paramètre en V1 (à confirmer)*.

---

## 12. Relation client

**reviews** : id, product_id →, order_item_id → UQ (avis uniquement après achat livré), user_id, rating TINYINT CHECK 1–5, title, body, status (PENDING/PUBLISHED/REJECTED), seller_reply.
**favorites** : user_id →, product_id → ; PK composite.
**conversations** : id, type (CUSTOMER_SELLER/SUPPORT/DISPUTE), order_id NULL, participants via table `conversation_participants` *(ajout)*.
**messages** : id, conversation_id → IX, sender_id, body, attachments JSON, created_at, read_at.
**support_tickets** : id, public_id, user_id, category, priority, status, assignee_id, order_id NULL, sla_due_at.
**disputes** : id, public_id, order_id, sub_order_id, opened_by, reason, status (OPEN/AWAITING_SELLER/AWAITING_CUSTOMER/UNDER_REVIEW/RESOLVED_CUSTOMER/RESOLVED_SELLER/CLOSED), resolution, amount_in_dispute, hold_id →.

---

## 13. Administration

**notifications** : id, user_id →, channel, template_code, payload JSON, status, read_at.
**notification_deliveries** *(ajout)* : id, notification_id →, channel, provider, attempt, status, provider_message_id, error, sent_at.
**audit_logs** : id, actor_id, actor_role, action, resource_type, resource_id, before JSON, after JSON, ip, user_agent, created_at — *append-only, partitionnement mensuel prévu*.
**system_settings** : key PK, value JSON, is_secret (non — les secrets vont dans Secrets Manager).
**business_settings** : key PK, value JSON, value_type, valid_from, updated_by, version.
**business_setting_history** : id, key, old_value, new_value, changed_by, changed_at, reason.
**outbox_events** : id, event_id CHAR(26) UQ, aggregate_type, aggregate_id, event_type, payload JSON, status (PENDING/PUBLISHED/FAILED), attempts, created_at IX(status, created_at), published_at.

Exemples de `business_settings` : `payout.delay_hours = 48`, `logistics.volumetric_divisor`, `checkout.reservation_ttl_minutes`, `cod.max_order_amount`, `seller.accept_deadline_hours`, `payout.min_amount`, `delivery.max_attempts`.

---

## 14. Intégrité et protections base de données

- Utilisateur MySQL applicatif sans droit `UPDATE/DELETE` sur : journal_entries, journal_entry_lines, wallet_entries, order_item_commissions, stock_movements, order_status_history, audit_logs, seller_validation_history, tracking_events.
- Toutes les FK en RESTRICT sur le périmètre financier.
- Contrôles nocturnes (job) : équilibre du ledger, cohérence wallets ↔ ledger, `inventory.reserved` ↔ Σ réservations actives, Σ commissions = Σ (base − net).
- Sauvegardes : RDS automatiques + PITR (rétention 14–35 j), snapshot manuel avant chaque migration de production.

Tables ajoutées par rapport au cahier des charges (justifiées ci-dessus) : role_permissions, refresh_tokens, otp_codes, idempotency_keys, refund_items, payout_holds, cash_collections, return_policies, promotion_targets, coupon_redemptions, conversation_participants, notification_deliveries.


## Migrations postérieures à l'initiale

| Migration | Contenu |
|---|---|
| `20261202000000_cod_remittance` (Phase 10) | `cash_collections` : montant remis au hub, auteur de la remise, date et note de rapprochement ; contrainte `chk_cash_remitted` (≥ 0). `delivery_proofs` passe en ajout seul (apply-sql). |
