-- =====================================================================
-- YIANEN — Contraintes d'intégrité complémentaires (CHECK)
-- Prisma ne génère pas les CHECK : ce fichier est appliqué après les
-- migrations par scripts/apply-sql.mjs (idempotent : chaque contrainte
-- n'est ajoutée que si elle n'existe pas).
-- Format : une instruction par bloc, séparateur "-- @@".
-- Limite MySQL : une colonne utilisée dans un CHECK ne peut pas porter de
-- FK avec action référentielle CASCADE/SET NULL.
-- =====================================================================

-- @@ inventory
ALTER TABLE `inventory` ADD CONSTRAINT `chk_inventory_quantities`
  CHECK (`on_hand` >= 0 AND `reserved` >= 0 AND `reserved` <= `on_hand`);

-- @@ stock_reservations
ALTER TABLE `stock_reservations` ADD CONSTRAINT `chk_reservation_qty` CHECK (`quantity` > 0);

-- @@ cart_items
ALTER TABLE `cart_items` ADD CONSTRAINT `chk_cart_item_qty` CHECK (`quantity` > 0 AND `added_price` >= 0);

-- @@ product_variants
ALTER TABLE `product_variants` ADD CONSTRAINT `chk_variant_values`
  CHECK (`price` >= 0 AND (`compare_at_price` IS NULL OR `compare_at_price` >= 0)
         AND `weight_kg` > 0 AND `length_cm` > 0 AND `width_cm` > 0 AND `height_cm` > 0);

-- @@ orders
ALTER TABLE `orders` ADD CONSTRAINT `chk_order_totals`
  CHECK (`items_subtotal` >= 0 AND `discount_total` >= 0 AND `delivery_fee_total` >= 0
         AND `discount_total` <= `items_subtotal`
         AND `grand_total` = `items_subtotal` - `discount_total` + `delivery_fee_total`);

-- @@ sub_orders
ALTER TABLE `sub_orders` ADD CONSTRAINT `chk_sub_order_totals`
  CHECK (`items_subtotal` >= 0 AND `discount_total` >= 0 AND `discount_total` <= `items_subtotal`);

-- @@ order_items
ALTER TABLE `order_items` ADD CONSTRAINT `chk_order_item_values`
  CHECK (`quantity` > 0 AND `unit_price` >= 0 AND `seller_discount` >= 0 AND `platform_discount` >= 0
         AND `line_total` = `unit_price` * `quantity` - `seller_discount` - `platform_discount`
         AND `line_total` >= 0
         AND `quantity_returned` >= 0 AND `quantity_returned` <= `quantity`);

-- @@ commission_rules
ALTER TABLE `commission_rules` ADD CONSTRAINT `chk_commission_rate` CHECK (`rate_percent` >= 0 AND `rate_percent` <= 100);

-- @@ commission_rules
ALTER TABLE `commission_rules` ADD CONSTRAINT `chk_commission_validity` CHECK (`valid_to` IS NULL OR `valid_to` > `valid_from`);

-- @@ commission_rules
ALTER TABLE `commission_rules` ADD CONSTRAINT `chk_commission_target`
  CHECK (
    (`rule_type` = 'PRODUCT'         AND `product_id` IS NOT NULL AND `seller_id` IS NULL     AND `category_id` IS NULL) OR
    (`rule_type` = 'SELLER_CATEGORY' AND `product_id` IS NULL     AND `seller_id` IS NOT NULL AND `category_id` IS NOT NULL) OR
    (`rule_type` = 'CATEGORY'        AND `product_id` IS NULL     AND `seller_id` IS NULL     AND `category_id` IS NOT NULL) OR
    (`rule_type` = 'DEFAULT'         AND `product_id` IS NULL     AND `seller_id` IS NULL     AND `category_id` IS NULL)
  );

-- @@ order_item_commissions
ALTER TABLE `order_item_commissions` ADD CONSTRAINT `chk_commission_split`
  CHECK (`base_amount` = `commission_amount` + `seller_net_amount`
         AND `rate_percent` >= 0 AND `rate_percent` <= 100
         AND (`entry_type` = 'ADJUSTMENT' OR (`base_amount` >= 0 AND `commission_amount` >= 0 AND `seller_net_amount` >= 0)));

-- @@ payments
ALTER TABLE `payments` ADD CONSTRAINT `chk_payment_amount` CHECK (`amount` > 0 AND (`fee_amount` IS NULL OR `fee_amount` >= 0));

-- @@ refunds
ALTER TABLE `refunds` ADD CONSTRAINT `chk_refund_amount` CHECK (`amount` > 0);

-- @@ refund_items
ALTER TABLE `refund_items` ADD CONSTRAINT `chk_refund_item` CHECK (`quantity` >= 0 AND `amount` >= 0);

-- @@ journal_entry_lines
ALTER TABLE `journal_entry_lines` ADD CONSTRAINT `chk_journal_line_side`
  CHECK (`debit` >= 0 AND `credit` >= 0 AND ((`debit` = 0) <> (`credit` = 0)));

-- @@ seller_wallets
ALTER TABLE `seller_wallets` ADD CONSTRAINT `chk_wallet_non_negative`
  CHECK (`pending_amount` >= 0 AND `available_amount` >= 0 AND `blocked_amount` >= 0
         AND `paid_out_total` >= 0 AND `debt_amount` >= 0);

-- @@ payout_holds
ALTER TABLE `payout_holds` ADD CONSTRAINT `chk_hold_amount` CHECK (`amount` > 0);

-- @@ payout_eligibilities
ALTER TABLE `payout_eligibilities` ADD CONSTRAINT `chk_eligibility_amounts`
  CHECK (`gross_net_amount` >= 0 AND `eligible_amount` >= 0 AND `blocked_amount` >= 0
         AND `eligible_amount` + `blocked_amount` <= `gross_net_amount`
         AND `eligible_at` >= `delivery_confirmed_at`);

-- @@ seller_payouts
ALTER TABLE `seller_payouts` ADD CONSTRAINT `chk_payout_values`
  CHECK (`amount` > 0 AND `fee_amount` >= 0
         AND (`approved_by` IS NULL OR `prepared_by` IS NULL OR `approved_by` <> `prepared_by`));

-- @@ cash_collections
ALTER TABLE `cash_collections` ADD CONSTRAINT `chk_cash_amounts` CHECK (`amount_expected` >= 0 AND `amount_collected` >= 0);
ALTER TABLE `cash_collections` ADD CONSTRAINT `chk_cash_remitted` CHECK (`amount_remitted` IS NULL OR `amount_remitted` >= 0);

-- @@ delivery_weight_ranges
ALTER TABLE `delivery_weight_ranges` ADD CONSTRAINT `chk_weight_range`
  CHECK (`min_kg` >= 0 AND (`max_kg` IS NULL OR `max_kg` > `min_kg`) AND `base_price` >= 0 AND `price_per_extra_kg` >= 0);

-- @@ delivery_rate_cards
ALTER TABLE `delivery_rate_cards` ADD CONSTRAINT `chk_rate_card_validity` CHECK (`valid_to` IS NULL OR `valid_to` > `valid_from`);

-- @@ delivery_surcharges
ALTER TABLE `delivery_surcharges` ADD CONSTRAINT `chk_surcharge_values`
  CHECK (`value` >= 0 AND (`valid_to` IS NULL OR `valid_to` > `valid_from`));

-- @@ delivery_quotes
ALTER TABLE `delivery_quotes` ADD CONSTRAINT `chk_quote_values`
  CHECK (`customer_fee` >= 0 AND `total_billable_kg` >= 0 AND `parcels_count` >= 1 AND `volumetric_divisor` > 0);

-- @@ shipment_costs
ALTER TABLE `shipment_costs` ADD CONSTRAINT `chk_shipment_cost` CHECK (`amount` >= 0);

-- @@ promotions
ALTER TABLE `promotions` ADD CONSTRAINT `chk_promotion`
  CHECK (`value` > 0 AND `ends_at` > `starts_at` AND (`type` <> 'PERCENT' OR `value` <= 100));

-- @@ coupons
ALTER TABLE `coupons` ADD CONSTRAINT `chk_coupon`
  CHECK (`value` > 0 AND `ends_at` > `starts_at` AND (`type` <> 'PERCENT' OR `value` <= 100)
         AND `used_count` >= 0 AND (`usage_limit` IS NULL OR `used_count` <= `usage_limit`));

-- @@ reviews
ALTER TABLE `reviews` ADD CONSTRAINT `chk_review_rating` CHECK (`rating` BETWEEN 1 AND 5);

-- @@ return_requests
ALTER TABLE `return_requests` ADD CONSTRAINT `chk_return_qty` CHECK (`quantity` > 0);

-- @@ users
ALTER TABLE `users` ADD CONSTRAINT `chk_user_identifier` CHECK (`email` IS NOT NULL OR `phone_e164` IS NOT NULL);
