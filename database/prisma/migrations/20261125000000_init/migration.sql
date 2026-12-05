-- Migration initiale YIANEN (générée depuis schema.prisma, conventions Prisma Migrate)

-- User
CREATE TABLE `users` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `email` VARCHAR(191) NULL,
    `phone_e164` VARCHAR(20) NULL,
    `password_hash` VARCHAR(255) NULL,
    `first_name` VARCHAR(100) NULL,
    `last_name` VARCHAR(100) NULL,
    `status` ENUM('ACTIVE', 'LOCKED', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
    `email_verified_at` DATETIME(3) NULL,
    `phone_verified_at` DATETIME(3) NULL,
    `last_login_at` DATETIME(3) NULL,
    `failed_login_count` INTEGER NOT NULL DEFAULT 0,
    `locked_until` DATETIME(3) NULL,
    `locale` VARCHAR(10) NOT NULL DEFAULT 'fr-CI',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,
    UNIQUE INDEX `users_public_id_key`(`public_id`),
    UNIQUE INDEX `users_email_key`(`email`),
    UNIQUE INDEX `users_phone_e164_key`(`phone_e164`),
    INDEX `users_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Role
CREATE TABLE `roles` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(64) NOT NULL,
    `label` VARCHAR(120) NOT NULL,
    `scope` ENUM('PLATFORM', 'SELLER', 'COURIER', 'CUSTOMER') NOT NULL,
    `is_system` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `roles_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Permission
CREATE TABLE `permissions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(100) NOT NULL,
    `description` VARCHAR(255) NOT NULL,
    `is_locked` BOOLEAN NOT NULL DEFAULT false,
    UNIQUE INDEX `permissions_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- RolePermission
CREATE TABLE `role_permissions` (
    `role_id` BIGINT UNSIGNED NOT NULL,
    `permission_id` BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (`role_id`, `permission_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- UserRole
CREATE TABLE `user_roles` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `role_id` BIGINT UNSIGNED NOT NULL,
    `seller_id` BIGINT UNSIGNED NULL,
    `granted_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `user_roles_user_id_role_id_seller_id_key`(`user_id`, `role_id`, `seller_id`),
    INDEX `user_roles_seller_id_idx`(`seller_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Session
CREATE TABLE `sessions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `ip` VARCHAR(45) NULL,
    `user_agent` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `revoked_at` DATETIME(3) NULL,
    UNIQUE INDEX `sessions_public_id_key`(`public_id`),
    INDEX `sessions_user_id_revoked_at_idx`(`user_id`, `revoked_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- RefreshToken
CREATE TABLE `refresh_tokens` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `session_id` BIGINT UNSIGNED NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `family_id` CHAR(26) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `revoked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `refresh_tokens_token_hash_key`(`token_hash`),
    INDEX `refresh_tokens_family_id_idx`(`family_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- OtpCode
CREATE TABLE `otp_codes` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NULL,
    `target` VARCHAR(191) NOT NULL,
    `purpose` ENUM('VERIFY_EMAIL', 'VERIFY_PHONE', 'LOGIN', 'PASSWORD_RESET', 'DELIVERY_CONFIRMATION', 'PAYOUT_METHOD_CHANGE') NOT NULL,
    `code_hash` CHAR(64) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `expires_at` DATETIME(3) NOT NULL,
    `consumed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `otp_codes_target_purpose_created_at_idx`(`target`, `purpose`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Address
CREATE TABLE `addresses` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `label` VARCHAR(60) NULL,
    `recipient_name` VARCHAR(150) NOT NULL,
    `phone_e164` VARCHAR(20) NOT NULL,
    `delivery_location_id` BIGINT UNSIGNED NOT NULL,
    `street` VARCHAR(255) NULL,
    `landmark` VARCHAR(255) NULL,
    `latitude` DECIMAL(9, 6) NULL,
    `longitude` DECIMAL(9, 6) NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,
    UNIQUE INDEX `addresses_public_id_key`(`public_id`),
    INDEX `addresses_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Seller
CREATE TABLE `sellers` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `type` ENUM('INDIVIDUAL', 'COMPANY') NOT NULL,
    `legal_name` VARCHAR(200) NOT NULL,
    `trade_name` VARCHAR(200) NULL,
    `rccm` VARCHAR(60) NULL,
    `tax_id` VARCHAR(60) NULL,
    `status` ENUM('DRAFT', 'PENDING', 'NEEDS_COMPLETION', 'APPROVED', 'SUSPENDED', 'REJECTED', 'CLOSED') NOT NULL DEFAULT 'DRAFT',
    `status_reason` VARCHAR(500) NULL,
    `submitted_at` DATETIME(3) NULL,
    `approved_at` DATETIME(3) NULL,
    `approved_by` BIGINT UNSIGNED NULL,
    `suspended_at` DATETIME(3) NULL,
    `payouts_frozen` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    UNIQUE INDEX `sellers_public_id_key`(`public_id`),
    UNIQUE INDEX `sellers_user_id_key`(`user_id`),
    INDEX `sellers_status_submitted_at_idx`(`status`, `submitted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- SellerDocument
CREATE TABLE `seller_documents` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `document_type` VARCHAR(60) NOT NULL,
    `s3_key` VARCHAR(500) NOT NULL,
    `mime` VARCHAR(100) NOT NULL,
    `size_bytes` INTEGER UNSIGNED NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `scan_status` ENUM('PENDING', 'CLEAN', 'INFECTED', 'ERROR') NOT NULL DEFAULT 'PENDING',
    `review_status` ENUM('PENDING', 'ACCEPTED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `review_note` VARCHAR(500) NULL,
    `reviewer_id` BIGINT UNSIGNED NULL,
    `reviewed_at` DATETIME(3) NULL,
    `expires_at` DATE NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `seller_documents_public_id_key`(`public_id`),
    INDEX `seller_documents_seller_id_document_type_idx`(`seller_id`, `document_type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- SellerVerification
CREATE TABLE `seller_verification` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `checklist` JSON NOT NULL,
    `risk_level` VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    `verified_phone` BOOLEAN NOT NULL DEFAULT false,
    `verified_payout_method` BOOLEAN NOT NULL DEFAULT false,
    `notes` TEXT NULL,
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `seller_verification_seller_id_key`(`seller_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- SellerValidationHistory
CREATE TABLE `seller_validation_history` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `from_status` ENUM('DRAFT', 'PENDING', 'NEEDS_COMPLETION', 'APPROVED', 'SUSPENDED', 'REJECTED', 'CLOSED') NULL,
    `to_status` ENUM('DRAFT', 'PENDING', 'NEEDS_COMPLETION', 'APPROVED', 'SUSPENDED', 'REJECTED', 'CLOSED') NOT NULL,
    `reason` VARCHAR(1000) NULL,
    `actor_id` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `seller_validation_history_seller_id_created_at_idx`(`seller_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- SellerPayoutMethod
CREATE TABLE `seller_payout_methods` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `method` ENUM('ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'BANK_TRANSFER') NOT NULL,
    `account_holder` VARCHAR(200) NOT NULL,
    `account_identifier_enc` VARCHAR(512) NOT NULL,
    `account_last4` VARCHAR(4) NOT NULL,
    `bank_name` VARCHAR(120) NULL,
    `status` ENUM('PENDING_VERIFICATION', 'ACTIVE', 'DISABLED') NOT NULL DEFAULT 'PENDING_VERIFICATION',
    `verified_at` DATETIME(3) NULL,
    `cooldown_until` DATETIME(3) NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `seller_payout_methods_public_id_key`(`public_id`),
    INDEX `seller_payout_methods_seller_id_status_idx`(`seller_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Store
CREATE TABLE `stores` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `slug` VARCHAR(120) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` TEXT NULL,
    `logo_key` VARCHAR(500) NULL,
    `banner_key` VARCHAR(500) NULL,
    `email` VARCHAR(191) NULL,
    `phone_e164` VARCHAR(20) NULL,
    `pickup_address_id` BIGINT UNSIGNED NULL,
    `rating_avg` DECIMAL(3, 2) NOT NULL DEFAULT 0,
    `rating_count` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `status` ENUM('ACTIVE', 'VACATION', 'HIDDEN', 'CLOSED') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `stores_public_id_key`(`public_id`),
    UNIQUE INDEX `stores_seller_id_key`(`seller_id`),
    UNIQUE INDEX `stores_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- StoreSetting
CREATE TABLE `store_settings` (
    `store_id` BIGINT UNSIGNED NOT NULL,
    `handling_time_hours` INTEGER NOT NULL DEFAULT 24,
    `vacation_mode` BOOLEAN NOT NULL DEFAULT false,
    `return_address_id` BIGINT UNSIGNED NULL,
    `policies` JSON NULL,
    `updated_at` DATETIME(3) NOT NULL,
    PRIMARY KEY (`store_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Category
CREATE TABLE `categories` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `parent_id` BIGINT UNSIGNED NULL,
    `slug` VARCHAR(150) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `path` VARCHAR(500) NOT NULL,
    `depth` TINYINT UNSIGNED NOT NULL DEFAULT 0,
    `position` INTEGER NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `requires_review_on_edit` BOOLEAN NOT NULL DEFAULT true,
    `return_policy_id` BIGINT UNSIGNED NULL,
    `attribute_schema` JSON NULL,
    `seo_title` VARCHAR(200) NULL,
    `seo_description` VARCHAR(320) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `categories_slug_key`(`slug`),
    INDEX `categories_parent_id_position_idx`(`parent_id`, `position`),
    INDEX `categories_path_idx`(`path`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Brand
CREATE TABLE `brands` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `slug` VARCHAR(150) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `logo_key` VARCHAR(500) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `brands_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Product
CREATE TABLE `products` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `store_id` BIGINT UNSIGNED NOT NULL,
    `category_id` BIGINT UNSIGNED NOT NULL,
    `brand_id` BIGINT UNSIGNED NULL,
    `slug` VARCHAR(200) NOT NULL,
    `title` VARCHAR(250) NOT NULL,
    `description` MEDIUMTEXT NULL,
    `status` ENUM('DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'UNPUBLISHED', 'REJECTED', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT',
    `moderation_reason` VARCHAR(1000) NULL,
    `published_at` DATETIME(3) NULL,
    `rating_avg` DECIMAL(3, 2) NOT NULL DEFAULT 0,
    `rating_count` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `sales_count` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,
    UNIQUE INDEX `products_public_id_key`(`public_id`),
    UNIQUE INDEX `products_store_id_slug_key`(`store_id`, `slug`),
    INDEX `products_category_id_status_idx`(`category_id`, `status`),
    INDEX `products_seller_id_status_idx`(`seller_id`, `status`),
    INDEX `products_status_published_at_idx`(`status`, `published_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ProductVariant
CREATE TABLE `product_variants` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `sku` VARCHAR(80) NOT NULL,
    `option_values` JSON NULL,
    `price` DECIMAL(15, 2) NOT NULL,
    `compare_at_price` DECIMAL(15, 2) NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'XOF',
    `weight_kg` DECIMAL(10, 3) NOT NULL,
    `length_cm` DECIMAL(8, 2) NOT NULL,
    `width_cm` DECIMAL(8, 2) NOT NULL,
    `height_cm` DECIMAL(8, 2) NOT NULL,
    `is_fragile` BOOLEAN NOT NULL DEFAULT false,
    `is_oversize` BOOLEAN NOT NULL DEFAULT false,
    `barcode` VARCHAR(64) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,
    UNIQUE INDEX `product_variants_public_id_key`(`public_id`),
    UNIQUE INDEX `product_variants_seller_id_sku_key`(`seller_id`, `sku`),
    INDEX `product_variants_product_id_idx`(`product_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ProductImage
CREATE TABLE `product_images` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `variant_id` BIGINT UNSIGNED NULL,
    `s3_key` VARCHAR(500) NOT NULL,
    `alt` VARCHAR(250) NULL,
    `position` INTEGER NOT NULL DEFAULT 0,
    `width` INTEGER UNSIGNED NULL,
    `height` INTEGER UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `product_images_product_id_position_idx`(`product_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ProductAttribute
CREATE TABLE `product_attributes` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `attribute_code` VARCHAR(64) NOT NULL,
    `value` VARCHAR(191) NOT NULL,
    UNIQUE INDEX `product_attributes_product_id_attribute_code_value_key`(`product_id`, `attribute_code`, `value`),
    INDEX `product_attributes_attribute_code_value_idx`(`attribute_code`, `value`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Warehouse
CREATE TABLE `warehouses` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `type` ENUM('YIANEN_HUB', 'SELLER_LOCATION') NOT NULL,
    `location_id` BIGINT UNSIGNED NOT NULL,
    `address` VARCHAR(255) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `warehouses_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Inventory
CREATE TABLE `inventory` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `variant_id` BIGINT UNSIGNED NOT NULL,
    `warehouse_id` BIGINT UNSIGNED NOT NULL,
    `on_hand` INTEGER NOT NULL DEFAULT 0,
    `reserved` INTEGER NOT NULL DEFAULT 0,
    `low_stock_threshold` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `inventory_variant_id_warehouse_id_key`(`variant_id`, `warehouse_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- StockMovement
CREATE TABLE `stock_movements` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `inventory_id` BIGINT UNSIGNED NOT NULL,
    `type` ENUM('IN', 'OUT', 'ADJUST', 'RESERVE', 'RELEASE', 'CONSUME', 'RETURN') NOT NULL,
    `quantity` INTEGER NOT NULL,
    `reason` VARCHAR(255) NULL,
    `ref_type` VARCHAR(40) NULL,
    `ref_id` BIGINT UNSIGNED NULL,
    `actor_id` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `stock_movements_inventory_id_created_at_idx`(`inventory_id`, `created_at`),
    INDEX `stock_movements_ref_type_ref_id_idx`(`ref_type`, `ref_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- StockReservation
CREATE TABLE `stock_reservations` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `variant_id` BIGINT UNSIGNED NOT NULL,
    `inventory_id` BIGINT UNSIGNED NOT NULL,
    `order_item_id` BIGINT UNSIGNED NOT NULL,
    `quantity` INTEGER NOT NULL,
    `status` ENUM('ACTIVE', 'CONSUMED', 'RELEASED', 'EXPIRED') NOT NULL DEFAULT 'ACTIVE',
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `stock_reservations_order_item_id_key`(`order_item_id`),
    INDEX `stock_reservations_status_expires_at_idx`(`status`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Cart
CREATE TABLE `carts` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `user_id` BIGINT UNSIGNED NULL,
    `guest_token` CHAR(64) NULL,
    `status` ENUM('ACTIVE', 'CHECKING_OUT', 'CONVERTED', 'ABANDONED') NOT NULL DEFAULT 'ACTIVE',
    `coupon_code` VARCHAR(40) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `carts_public_id_key`(`public_id`),
    UNIQUE INDEX `carts_guest_token_key`(`guest_token`),
    INDEX `carts_user_id_status_idx`(`user_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CartItem
CREATE TABLE `cart_items` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `cart_id` BIGINT UNSIGNED NOT NULL,
    `variant_id` BIGINT UNSIGNED NOT NULL,
    `quantity` INTEGER NOT NULL,
    `added_price` DECIMAL(15, 2) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `cart_items_cart_id_variant_id_key`(`cart_id`, `variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Order
CREATE TABLE `orders` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `order_number` VARCHAR(32) NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `status` ENUM('PENDING_PAYMENT', 'PAYMENT_FAILED', 'EXPIRED', 'CANCELLED', 'PAID', 'PROCESSING', 'PARTIALLY_DELIVERED', 'COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED') NOT NULL DEFAULT 'PENDING_PAYMENT',
    `currency` CHAR(3) NOT NULL DEFAULT 'XOF',
    `items_subtotal` DECIMAL(15, 2) NOT NULL,
    `discount_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `delivery_fee_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `grand_total` DECIMAL(15, 2) NOT NULL,
    `payment_method` ENUM('ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'MOOV_MONEY', 'CARD', 'CASH_ON_DELIVERY') NOT NULL,
    `shipping_address_snapshot` JSON NOT NULL,
    `destination_location_id` BIGINT UNSIGNED NOT NULL,
    `delivery_quote_id` BIGINT UNSIGNED NULL,
    `coupon_id` BIGINT UNSIGNED NULL,
    `idempotency_key` VARCHAR(64) NOT NULL,
    `placed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NULL,
    `paid_at` DATETIME(3) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `cancel_reason` VARCHAR(500) NULL,
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `orders_public_id_key`(`public_id`),
    UNIQUE INDEX `orders_order_number_key`(`order_number`),
    UNIQUE INDEX `orders_delivery_quote_id_key`(`delivery_quote_id`),
    UNIQUE INDEX `orders_idempotency_key_key`(`idempotency_key`),
    INDEX `orders_user_id_placed_at_idx`(`user_id`, `placed_at`),
    INDEX `orders_status_placed_at_idx`(`status`, `placed_at`),
    INDEX `orders_status_expires_at_idx`(`status`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- SubOrder
CREATE TABLE `sub_orders` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `sub_order_number` VARCHAR(40) NOT NULL,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `status` ENUM('AWAITING_PAYMENT', 'PENDING_SELLER', 'ACCEPTED', 'REJECTED_BY_SELLER', 'PREPARING', 'READY_FOR_PICKUP', 'PICKED_UP', 'AT_HUB', 'QC_PASSED', 'QC_FAILED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RETURNED_TO_SELLER', 'CANCELLED', 'CLOSED') NOT NULL DEFAULT 'AWAITING_PAYMENT',
    `items_subtotal` DECIMAL(15, 2) NOT NULL,
    `discount_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `seller_accept_deadline` DATETIME(3) NULL,
    `accepted_at` DATETIME(3) NULL,
    `ready_at` DATETIME(3) NULL,
    `delivered_confirmed_at` DATETIME(3) NULL,
    `closed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    UNIQUE INDEX `sub_orders_public_id_key`(`public_id`),
    UNIQUE INDEX `sub_orders_sub_order_number_key`(`sub_order_number`),
    INDEX `sub_orders_order_id_idx`(`order_id`),
    INDEX `sub_orders_seller_id_status_created_at_idx`(`seller_id`, `status`, `created_at`),
    INDEX `sub_orders_status_seller_accept_deadline_idx`(`status`, `seller_accept_deadline`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- OrderItem
CREATE TABLE `order_items` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `sub_order_id` BIGINT UNSIGNED NOT NULL,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `variant_id` BIGINT UNSIGNED NOT NULL,
    `category_id` BIGINT UNSIGNED NOT NULL,
    `sku_snapshot` VARCHAR(80) NOT NULL,
    `title_snapshot` VARCHAR(250) NOT NULL,
    `options_snapshot` JSON NULL,
    `unit_price` DECIMAL(15, 2) NOT NULL,
    `seller_discount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `platform_discount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `quantity` INTEGER NOT NULL,
    `line_total` DECIMAL(15, 2) NOT NULL,
    `weight_kg_snapshot` DECIMAL(10, 3) NOT NULL,
    `dims_snapshot` JSON NOT NULL,
    `status` ENUM('ACTIVE', 'CANCELLED', 'RETURNED', 'REFUNDED') NOT NULL DEFAULT 'ACTIVE',
    `quantity_returned` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `order_items_public_id_key`(`public_id`),
    INDEX `order_items_sub_order_id_idx`(`sub_order_id`),
    INDEX `order_items_variant_id_idx`(`variant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- OrderStatusHistory
CREATE TABLE `order_status_history` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `order_id` BIGINT UNSIGNED NULL,
    `sub_order_id` BIGINT UNSIGNED NULL,
    `from_status` VARCHAR(32) NULL,
    `to_status` VARCHAR(32) NOT NULL,
    `actor_type` ENUM('CUSTOMER', 'SELLER', 'ADMIN', 'COURIER', 'SYSTEM') NOT NULL,
    `actor_id` BIGINT UNSIGNED NULL,
    `reason` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `order_status_history_order_id_created_at_idx`(`order_id`, `created_at`),
    INDEX `order_status_history_sub_order_id_created_at_idx`(`sub_order_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- IdempotencyKey
CREATE TABLE `idempotency_keys` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `key` VARCHAR(64) NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL DEFAULT '0',
    `route` VARCHAR(120) NOT NULL,
    `request_hash` CHAR(64) NOT NULL,
    `response_status` INTEGER NULL,
    `response_body` JSON NULL,
    `locked_until` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `idempotency_keys_key_user_id_route_key`(`key`, `user_id`, `route`),
    INDEX `idempotency_keys_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CommissionRule
CREATE TABLE `commission_rules` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `rule_type` ENUM('PRODUCT', 'SELLER_CATEGORY', 'CATEGORY', 'DEFAULT') NOT NULL,
    `product_id` BIGINT UNSIGNED NULL,
    `seller_id` BIGINT UNSIGNED NULL,
    `category_id` BIGINT UNSIGNED NULL,
    `rate_percent` DECIMAL(7, 4) NOT NULL,
    `valid_from` DATETIME(3) NOT NULL,
    `valid_to` DATETIME(3) NULL,
    `status` ENUM('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'RETIRED') NOT NULL DEFAULT 'DRAFT',
    `version` INTEGER NOT NULL DEFAULT 1,
    `supersedes_rule_id` BIGINT UNSIGNED NULL,
    `note` VARCHAR(500) NULL,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `approved_by` BIGINT UNSIGNED NULL,
    `approved_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `commission_rules_public_id_key`(`public_id`),
    INDEX `commission_rules_rule_type_status_product_id_valid_from_idx`(`rule_type`, `status`, `product_id`, `valid_from`),
    INDEX `commission_rules_rule_type_status_seller_id_category_id_valid_fr`(`rule_type`, `status`, `seller_id`, `category_id`, `valid_from`),
    INDEX `commission_rules_rule_type_status_category_id_valid_from_idx`(`rule_type`, `status`, `category_id`, `valid_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- OrderItemCommission
CREATE TABLE `order_item_commissions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `order_item_id` BIGINT UNSIGNED NOT NULL,
    `entry_type` ENUM('INITIAL', 'ADJUSTMENT') NOT NULL,
    `base_amount` DECIMAL(15, 2) NOT NULL,
    `rate_percent` DECIMAL(7, 4) NOT NULL,
    `commission_amount` DECIMAL(15, 2) NOT NULL,
    `seller_net_amount` DECIMAL(15, 2) NOT NULL,
    `commission_rule_id` BIGINT UNSIGNED NOT NULL,
    `rule_type` ENUM('PRODUCT', 'SELLER_CATEGORY', 'CATEGORY', 'DEFAULT') NOT NULL,
    `rule_version` INTEGER NOT NULL,
    `reason` VARCHAR(255) NULL,
    `calculated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `order_item_commissions_order_item_id_idx`(`order_item_id`),
    INDEX `order_item_commissions_commission_rule_id_idx`(`commission_rule_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Payment
CREATE TABLE `payments` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `provider` ENUM('CINETPAY', 'PAYDUNYA', 'COD') NOT NULL,
    `method` ENUM('ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'MOOV_MONEY', 'CARD', 'CASH_ON_DELIVERY') NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'XOF',
    `status` ENUM('PENDING', 'SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED') NOT NULL DEFAULT 'PENDING',
    `merchant_reference` VARCHAR(64) NOT NULL,
    `provider_reference` VARCHAR(128) NULL,
    `fee_amount` DECIMAL(15, 2) NULL,
    `verified_at` DATETIME(3) NULL,
    `failure_reason` VARCHAR(500) NULL,
    `idempotency_key` VARCHAR(64) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `payments_public_id_key`(`public_id`),
    UNIQUE INDEX `payments_merchant_reference_key`(`merchant_reference`),
    UNIQUE INDEX `payments_idempotency_key_key`(`idempotency_key`),
    UNIQUE INDEX `payments_provider_provider_reference_key`(`provider`, `provider_reference`),
    INDEX `payments_order_id_idx`(`order_id`),
    INDEX `payments_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- PaymentTransaction
CREATE TABLE `payment_transactions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `payment_id` BIGINT UNSIGNED NOT NULL,
    `type` ENUM('INIT', 'VERIFY', 'CAPTURE', 'REFUND') NOT NULL,
    `request` JSON NULL,
    `response` JSON NULL,
    `http_status` INTEGER NULL,
    `provider_status` VARCHAR(64) NULL,
    `duration_ms` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `payment_transactions_payment_id_created_at_idx`(`payment_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- PaymentWebhook
CREATE TABLE `payment_webhooks` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `provider` ENUM('CINETPAY', 'PAYDUNYA', 'COD') NOT NULL,
    `provider_event_key` VARCHAR(191) NOT NULL,
    `signature_valid` BOOLEAN NULL,
    `headers` JSON NOT NULL,
    `raw_body` MEDIUMTEXT NOT NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processed_at` DATETIME(3) NULL,
    `processing_status` ENUM('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED') NOT NULL DEFAULT 'RECEIVED',
    `error` VARCHAR(1000) NULL,
    UNIQUE INDEX `payment_webhooks_provider_provider_event_key_key`(`provider`, `provider_event_key`),
    INDEX `payment_webhooks_processing_status_received_at_idx`(`processing_status`, `received_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Refund
CREATE TABLE `refunds` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `payment_id` BIGINT UNSIGNED NOT NULL,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `return_request_id` BIGINT UNSIGNED NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'XOF',
    `reason` VARCHAR(500) NOT NULL,
    `method` ENUM('PSP', 'MOBILE_MONEY_MANUAL', 'BANK_TRANSFER', 'CASH') NOT NULL,
    `status` ENUM('REQUESTED', 'APPROVED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'REQUESTED',
    `provider_reference` VARCHAR(128) NULL,
    `idempotency_key` VARCHAR(64) NOT NULL,
    `requested_by` BIGINT UNSIGNED NOT NULL,
    `approved_by` BIGINT UNSIGNED NULL,
    `approved_at` DATETIME(3) NULL,
    `completed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `refunds_public_id_key`(`public_id`),
    UNIQUE INDEX `refunds_idempotency_key_key`(`idempotency_key`),
    INDEX `refunds_order_id_idx`(`order_id`),
    INDEX `refunds_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- RefundItem
CREATE TABLE `refund_items` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `refund_id` BIGINT UNSIGNED NOT NULL,
    `order_item_id` BIGINT UNSIGNED NOT NULL,
    `quantity` INTEGER NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    UNIQUE INDEX `refund_items_refund_id_order_item_id_key`(`refund_id`, `order_item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- FinancialAccount
CREATE TABLE `financial_accounts` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(40) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `type` ENUM('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE') NOT NULL,
    `normal_side` ENUM('DEBIT', 'CREDIT') NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `financial_accounts_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- JournalEntry
CREATE TABLE `journal_entries` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `entry_date` DATETIME(3) NOT NULL,
    `event_type` VARCHAR(64) NOT NULL,
    `ref_type` VARCHAR(40) NULL,
    `ref_id` BIGINT UNSIGNED NULL,
    `description` VARCHAR(500) NOT NULL,
    `reverses_entry_id` BIGINT UNSIGNED NULL,
    `idempotency_key` VARCHAR(128) NOT NULL,
    `created_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `journal_entries_public_id_key`(`public_id`),
    UNIQUE INDEX `journal_entries_reverses_entry_id_key`(`reverses_entry_id`),
    UNIQUE INDEX `journal_entries_idempotency_key_key`(`idempotency_key`),
    INDEX `journal_entries_event_type_entry_date_idx`(`event_type`, `entry_date`),
    INDEX `journal_entries_ref_type_ref_id_idx`(`ref_type`, `ref_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- JournalEntryLine
CREATE TABLE `journal_entry_lines` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `journal_entry_id` BIGINT UNSIGNED NOT NULL,
    `account_id` BIGINT UNSIGNED NOT NULL,
    `seller_id` BIGINT UNSIGNED NULL,
    `order_id` BIGINT UNSIGNED NULL,
    `sub_order_id` BIGINT UNSIGNED NULL,
    `order_item_id` BIGINT UNSIGNED NULL,
    `debit` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `credit` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `currency` CHAR(3) NOT NULL DEFAULT 'XOF',
    INDEX `journal_entry_lines_journal_entry_id_idx`(`journal_entry_id`),
    INDEX `journal_entry_lines_account_id_seller_id_idx`(`account_id`, `seller_id`),
    INDEX `journal_entry_lines_seller_id_account_id_idx`(`seller_id`, `account_id`),
    INDEX `journal_entry_lines_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- SellerWallet
CREATE TABLE `seller_wallets` (
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'XOF',
    `pending_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `available_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `blocked_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `paid_out_total` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `debt_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `last_entry_id` BIGINT UNSIGNED NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,
    PRIMARY KEY (`seller_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- WalletEntry
CREATE TABLE `wallet_entries` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `bucket` ENUM('PENDING', 'AVAILABLE', 'BLOCKED', 'PAID_OUT', 'DEBT') NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `journal_entry_id` BIGINT UNSIGNED NOT NULL,
    `ref_type` VARCHAR(40) NULL,
    `ref_id` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `wallet_entries_seller_id_created_at_idx`(`seller_id`, `created_at`),
    INDEX `wallet_entries_journal_entry_id_idx`(`journal_entry_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- PayoutHold
CREATE TABLE `payout_holds` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `sub_order_id` BIGINT UNSIGNED NULL,
    `order_item_id` BIGINT UNSIGNED NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `reason_type` ENUM('DISPUTE', 'RETURN', 'FRAUD', 'UNRECONCILED', 'OTHER') NOT NULL,
    `reason_text` VARCHAR(1000) NOT NULL,
    `status` ENUM('ACTIVE', 'RELEASED', 'CONVERTED') NOT NULL DEFAULT 'ACTIVE',
    `created_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `released_by` BIGINT UNSIGNED NULL,
    `released_at` DATETIME(3) NULL,
    `release_reason` VARCHAR(1000) NULL,
    UNIQUE INDEX `payout_holds_public_id_key`(`public_id`),
    INDEX `payout_holds_seller_id_status_idx`(`seller_id`, `status`),
    INDEX `payout_holds_order_item_id_status_idx`(`order_item_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- PayoutEligibility
CREATE TABLE `payout_eligibilities` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `order_item_id` BIGINT UNSIGNED NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `delivery_confirmed_at` DATETIME(3) NOT NULL,
    `eligible_at` DATETIME(3) NOT NULL,
    `gross_net_amount` DECIMAL(15, 2) NOT NULL,
    `eligible_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `blocked_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `payment_reconciled` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('WAITING', 'ELIGIBLE', 'BLOCKED', 'RELEASED', 'PAID', 'CANCELLED') NOT NULL DEFAULT 'WAITING',
    `released_at` DATETIME(3) NULL,
    `payout_id` BIGINT UNSIGNED NULL,
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `payout_eligibilities_order_item_id_key`(`order_item_id`),
    INDEX `payout_eligibilities_status_eligible_at_idx`(`status`, `eligible_at`),
    INDEX `payout_eligibilities_seller_id_status_idx`(`seller_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- SellerPayout
CREATE TABLE `seller_payouts` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `payout_method_id` BIGINT UNSIGNED NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `fee_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `currency` CHAR(3) NOT NULL DEFAULT 'XOF',
    `status` ENUM('REQUESTED', 'PREPARED', 'APPROVED', 'PROCESSING', 'PAID', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'REQUESTED',
    `idempotency_key` VARCHAR(64) NOT NULL,
    `requested_by` BIGINT UNSIGNED NOT NULL,
    `prepared_by` BIGINT UNSIGNED NULL,
    `approved_by` BIGINT UNSIGNED NULL,
    `operator_reference` VARCHAR(128) NULL,
    `proof_key` VARCHAR(500) NULL,
    `failure_reason` VARCHAR(500) NULL,
    `paid_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `seller_payouts_public_id_key`(`public_id`),
    UNIQUE INDEX `seller_payouts_idempotency_key_key`(`idempotency_key`),
    INDEX `seller_payouts_seller_id_status_idx`(`seller_id`, `status`),
    INDEX `seller_payouts_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- PayoutTransaction
CREATE TABLE `payout_transactions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `payout_id` BIGINT UNSIGNED NOT NULL,
    `attempt_no` INTEGER NOT NULL,
    `request` JSON NULL,
    `response` JSON NULL,
    `status` VARCHAR(32) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `payout_transactions_payout_id_attempt_no_key`(`payout_id`, `attempt_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CashCollection
CREATE TABLE `cash_collections` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `shipment_id` BIGINT UNSIGNED NOT NULL,
    `sub_order_id` BIGINT UNSIGNED NULL,
    `courier_id` BIGINT UNSIGNED NOT NULL,
    `amount_expected` DECIMAL(15, 2) NOT NULL,
    `amount_collected` DECIMAL(15, 2) NOT NULL,
    `collected_at` DATETIME(3) NOT NULL,
    `remitted_at` DATETIME(3) NULL,
    `remittance_ref` VARCHAR(64) NULL,
    `status` ENUM('COLLECTED', 'REMITTED', 'RECONCILED', 'DISCREPANCY') NOT NULL DEFAULT 'COLLECTED',
    `reconciled_by` BIGINT UNSIGNED NULL,
    `idempotency_key` VARCHAR(64) NOT NULL,
    UNIQUE INDEX `cash_collections_public_id_key`(`public_id`),
    UNIQUE INDEX `cash_collections_idempotency_key_key`(`idempotency_key`),
    INDEX `cash_collections_courier_id_status_idx`(`courier_id`, `status`),
    INDEX `cash_collections_status_collected_at_idx`(`status`, `collected_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- FinancialReconciliation
CREATE TABLE `financial_reconciliations` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `source` ENUM('CINETPAY', 'PAYDUNYA', 'COD', 'BANK') NOT NULL,
    `period_start` DATETIME(3) NOT NULL,
    `period_end` DATETIME(3) NOT NULL,
    `status` ENUM('OPEN', 'IN_PROGRESS', 'CLOSED') NOT NULL DEFAULT 'OPEN',
    `matched_count` INTEGER NOT NULL DEFAULT 0,
    `mismatch_count` INTEGER NOT NULL DEFAULT 0,
    `details` JSON NULL,
    `performed_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `closed_at` DATETIME(3) NULL,
    UNIQUE INDEX `financial_reconciliations_public_id_key`(`public_id`),
    INDEX `financial_reconciliations_source_period_start_idx`(`source`, `period_start`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryZone
CREATE TABLE `delivery_zones` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(16) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` VARCHAR(500) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `delivery_zones_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryLocation
CREATE TABLE `delivery_locations` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `parent_id` BIGINT UNSIGNED NULL,
    `type` ENUM('REGION', 'CITY', 'COMMUNE', 'LOCALITY') NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `zone_id` BIGINT UNSIGNED NOT NULL,
    `is_serviceable` BOOLEAN NOT NULL DEFAULT true,
    `cod_allowed` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `delivery_locations_parent_id_type_name_key`(`parent_id`, `type`, `name`),
    INDEX `delivery_locations_zone_id_idx`(`zone_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryRateCard
CREATE TABLE `delivery_rate_cards` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `zone_id` BIGINT UNSIGNED NOT NULL,
    `origin_zone_id` BIGINT UNSIGNED NULL,
    `name` VARCHAR(150) NOT NULL,
    `kind` ENUM('CUSTOMER_PRICE', 'INTERNAL_COST') NOT NULL,
    `valid_from` DATETIME(3) NOT NULL,
    `valid_to` DATETIME(3) NULL,
    `status` ENUM('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'RETIRED') NOT NULL DEFAULT 'DRAFT',
    `version` INTEGER NOT NULL DEFAULT 1,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `approved_by` BIGINT UNSIGNED NULL,
    `approved_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `delivery_rate_cards_public_id_key`(`public_id`),
    INDEX `delivery_rate_cards_zone_id_kind_status_valid_from_idx`(`zone_id`, `kind`, `status`, `valid_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryWeightRange
CREATE TABLE `delivery_weight_ranges` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `rate_card_id` BIGINT UNSIGNED NOT NULL,
    `min_kg` DECIMAL(10, 3) NOT NULL,
    `max_kg` DECIMAL(10, 3) NULL,
    `base_price` DECIMAL(15, 2) NOT NULL,
    `price_per_extra_kg` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    UNIQUE INDEX `delivery_weight_ranges_rate_card_id_min_kg_key`(`rate_card_id`, `min_kg`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliverySurcharge
CREATE TABLE `delivery_surcharges` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `rate_card_id` BIGINT UNSIGNED NULL,
    `code` VARCHAR(40) NOT NULL,
    `label` VARCHAR(150) NOT NULL,
    `line_type` ENUM('BASE', 'PICKUP', 'PREPARATION', 'TRANSPORT', 'SURCHARGE') NOT NULL DEFAULT 'SURCHARGE',
    `calc_type` ENUM('FIXED', 'PERCENT', 'PER_KG', 'PER_PARCEL') NOT NULL,
    `value` DECIMAL(15, 4) NOT NULL,
    `applies_when` JSON NULL,
    `valid_from` DATETIME(3) NOT NULL,
    `valid_to` DATETIME(3) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    INDEX `delivery_surcharges_rate_card_id_code_valid_from_idx`(`rate_card_id`, `code`, `valid_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryQuote
CREATE TABLE `delivery_quotes` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `cart_id` BIGINT UNSIGNED NULL,
    `destination_location_id` BIGINT UNSIGNED NOT NULL,
    `zone_id` BIGINT UNSIGNED NOT NULL,
    `rate_card_id` BIGINT UNSIGNED NOT NULL,
    `cost_rate_card_id` BIGINT UNSIGNED NULL,
    `volumetric_divisor` INTEGER NOT NULL,
    `total_billable_kg` DECIMAL(10, 3) NOT NULL,
    `parcels_count` INTEGER NOT NULL,
    `sellers_count` INTEGER NOT NULL,
    `customer_fee` DECIMAL(15, 2) NOT NULL,
    `estimated_cost` DECIMAL(15, 2) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `delivery_quotes_public_id_key`(`public_id`),
    INDEX `delivery_quotes_cart_id_created_at_idx`(`cart_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryQuoteItem
CREATE TABLE `delivery_quote_items` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `quote_id` BIGINT UNSIGNED NOT NULL,
    `seller_id` BIGINT UNSIGNED NULL,
    `line_type` ENUM('BASE', 'PICKUP', 'PREPARATION', 'TRANSPORT', 'SURCHARGE') NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `label` VARCHAR(150) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `detail` JSON NULL,
    INDEX `delivery_quote_items_quote_id_idx`(`quote_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Shipment
CREATE TABLE `shipments` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `tracking_number` VARCHAR(32) NOT NULL,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `type` ENUM('OUTBOUND', 'RETURN') NOT NULL DEFAULT 'OUTBOUND',
    `status` ENUM('CREATED', 'AWAITING_PICKUPS', 'AT_HUB', 'PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_ATTEMPT', 'RETURNING', 'RETURNED', 'CANCELLED') NOT NULL DEFAULT 'CREATED',
    `warehouse_id` BIGINT UNSIGNED NULL,
    `destination_address_snapshot` JSON NOT NULL,
    `carrier` VARCHAR(60) NOT NULL DEFAULT 'INTERNAL',
    `attempts_count` INTEGER NOT NULL DEFAULT 0,
    `cod_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `delivered_confirmed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `shipments_public_id_key`(`public_id`),
    UNIQUE INDEX `shipments_tracking_number_key`(`tracking_number`),
    INDEX `shipments_order_id_idx`(`order_id`),
    INDEX `shipments_status_updated_at_idx`(`status`, `updated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ShipmentPackage
CREATE TABLE `shipment_packages` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `shipment_id` BIGINT UNSIGNED NOT NULL,
    `label_code` VARCHAR(40) NOT NULL,
    `weight_kg` DECIMAL(10, 3) NOT NULL,
    `length_cm` DECIMAL(8, 2) NOT NULL,
    `width_cm` DECIMAL(8, 2) NOT NULL,
    `height_cm` DECIMAL(8, 2) NOT NULL,
    `billable_kg` DECIMAL(10, 3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `shipment_packages_label_code_key`(`label_code`),
    INDEX `shipment_packages_shipment_id_idx`(`shipment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ShipmentItem
CREATE TABLE `shipment_items` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `package_id` BIGINT UNSIGNED NOT NULL,
    `order_item_id` BIGINT UNSIGNED NOT NULL,
    `quantity` INTEGER NOT NULL,
    UNIQUE INDEX `shipment_items_package_id_order_item_id_key`(`package_id`, `order_item_id`),
    INDEX `shipment_items_order_item_id_idx`(`order_item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ShipmentCost
CREATE TABLE `shipment_costs` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `shipment_id` BIGINT UNSIGNED NOT NULL,
    `cost_type` VARCHAR(40) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `supplier` VARCHAR(150) NULL,
    `incurred_at` DATETIME(3) NOT NULL,
    `created_by` BIGINT UNSIGNED NULL,
    INDEX `shipment_costs_shipment_id_idx`(`shipment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- PickupRequest
CREATE TABLE `pickup_requests` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `sub_order_id` BIGINT UNSIGNED NOT NULL,
    `seller_id` BIGINT UNSIGNED NOT NULL,
    `pickup_address_snapshot` JSON NOT NULL,
    `window_start` DATETIME(3) NULL,
    `window_end` DATETIME(3) NULL,
    `status` ENUM('REQUESTED', 'SCHEDULED', 'ASSIGNED', 'PICKED_UP', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'REQUESTED',
    `picked_up_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `pickup_requests_public_id_key`(`public_id`),
    INDEX `pickup_requests_seller_id_status_idx`(`seller_id`, `status`),
    INDEX `pickup_requests_status_window_start_idx`(`status`, `window_start`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- PickupItem
CREATE TABLE `pickup_items` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `pickup_request_id` BIGINT UNSIGNED NOT NULL,
    `order_item_id` BIGINT UNSIGNED NOT NULL,
    `qty_expected` INTEGER NOT NULL,
    `qty_received` INTEGER NULL,
    `qc_status` ENUM('PENDING', 'PASSED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `qc_note` VARCHAR(500) NULL,
    UNIQUE INDEX `pickup_items_pickup_request_id_order_item_id_key`(`pickup_request_id`, `order_item_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryAgent
CREATE TABLE `delivery_agents` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `type` ENUM('EMPLOYEE', 'FREELANCE', 'PARTNER') NOT NULL,
    `vehicle` VARCHAR(60) NULL,
    `zone_ids` JSON NULL,
    `status` ENUM('ACTIVE', 'INACTIVE', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
    `geoloc_consent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `delivery_agents_user_id_key`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryRoute
CREATE TABLE `delivery_routes` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `route_date` DATE NOT NULL,
    `agent_id` BIGINT UNSIGNED NOT NULL,
    `zone_id` BIGINT UNSIGNED NULL,
    `status` ENUM('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PLANNED',
    `started_at` DATETIME(3) NULL,
    `ended_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `delivery_routes_public_id_key`(`public_id`),
    INDEX `delivery_routes_agent_id_route_date_idx`(`agent_id`, `route_date`),
    INDEX `delivery_routes_route_date_status_idx`(`route_date`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryAssignment
CREATE TABLE `delivery_assignments` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `route_id` BIGINT UNSIGNED NOT NULL,
    `kind` ENUM('PICKUP', 'DELIVERY', 'RETURN_PICKUP') NOT NULL,
    `shipment_id` BIGINT UNSIGNED NULL,
    `pickup_request_id` BIGINT UNSIGNED NULL,
    `sequence` INTEGER NOT NULL,
    `status` ENUM('PENDING', 'DONE', 'FAILED', 'SKIPPED') NOT NULL DEFAULT 'PENDING',
    `completed_at` DATETIME(3) NULL,
    `failure_reason` VARCHAR(255) NULL,
    UNIQUE INDEX `delivery_assignments_route_id_sequence_key`(`route_id`, `sequence`),
    INDEX `delivery_assignments_shipment_id_idx`(`shipment_id`),
    INDEX `delivery_assignments_pickup_request_id_idx`(`pickup_request_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- TrackingEvent
CREATE TABLE `tracking_events` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `shipment_id` BIGINT UNSIGNED NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `label` VARCHAR(200) NOT NULL,
    `location_text` VARCHAR(200) NULL,
    `latitude` DECIMAL(9, 6) NULL,
    `longitude` DECIMAL(9, 6) NULL,
    `actor_id` BIGINT UNSIGNED NULL,
    `occurred_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `tracking_events_shipment_id_occurred_at_idx`(`shipment_id`, `occurred_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- DeliveryProof
CREATE TABLE `delivery_proofs` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `shipment_id` BIGINT UNSIGNED NOT NULL,
    `type` ENUM('OTP', 'PHOTO', 'SIGNATURE') NOT NULL,
    `otp_verified_at` DATETIME(3) NULL,
    `photo_key` VARCHAR(500) NULL,
    `signature_key` VARCHAR(500) NULL,
    `recipient_name` VARCHAR(150) NULL,
    `latitude` DECIMAL(9, 6) NULL,
    `longitude` DECIMAL(9, 6) NULL,
    `captured_by` BIGINT UNSIGNED NOT NULL,
    `captured_at` DATETIME(3) NOT NULL,
    INDEX `delivery_proofs_shipment_id_idx`(`shipment_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ReturnPolicy
CREATE TABLE `return_policies` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(40) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `window_days` INTEGER NOT NULL,
    `returnable` BOOLEAN NOT NULL DEFAULT true,
    `conditions` JSON NULL,
    `fee_payer_rules` JSON NULL,
    `valid_from` DATETIME(3) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `return_policies_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ReturnRequest
CREATE TABLE `return_requests` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `order_item_id` BIGINT UNSIGNED NOT NULL,
    `customer_id` BIGINT UNSIGNED NOT NULL,
    `quantity` INTEGER NOT NULL,
    `reason_code` VARCHAR(40) NOT NULL,
    `description` TEXT NULL,
    `photos` JSON NULL,
    `status` ENUM('REQUESTED', 'ACCEPTED', 'REJECTED', 'PICKUP_SCHEDULED', 'RECEIVED', 'INSPECTED', 'REFUNDED', 'CLOSED') NOT NULL DEFAULT 'REQUESTED',
    `decision_reason` VARCHAR(1000) NULL,
    `decided_by` BIGINT UNSIGNED NULL,
    `decided_at` DATETIME(3) NULL,
    `return_shipment_id` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `return_requests_public_id_key`(`public_id`),
    INDEX `return_requests_order_item_id_idx`(`order_item_id`),
    INDEX `return_requests_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Promotion
CREATE TABLE `promotions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `scope` ENUM('PRODUCT', 'CATEGORY', 'STORE', 'PLATFORM') NOT NULL,
    `funded_by` ENUM('SELLER', 'PLATFORM') NOT NULL,
    `seller_id` BIGINT UNSIGNED NULL,
    `type` ENUM('PERCENT', 'FIXED') NOT NULL,
    `value` DECIMAL(15, 4) NOT NULL,
    `max_discount` DECIMAL(15, 2) NULL,
    `starts_at` DATETIME(3) NOT NULL,
    `ends_at` DATETIME(3) NOT NULL,
    `status` ENUM('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'RETIRED') NOT NULL DEFAULT 'DRAFT',
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `promotions_public_id_key`(`public_id`),
    INDEX `promotions_status_starts_at_ends_at_idx`(`status`, `starts_at`, `ends_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- PromotionTarget
CREATE TABLE `promotion_targets` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `promotion_id` BIGINT UNSIGNED NOT NULL,
    `target_type` VARCHAR(20) NOT NULL,
    `target_id` BIGINT UNSIGNED NOT NULL,
    UNIQUE INDEX `promotion_targets_promotion_id_target_type_target_id_key`(`promotion_id`, `target_type`, `target_id`),
    INDEX `promotion_targets_target_type_target_id_idx`(`target_type`, `target_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Coupon
CREATE TABLE `coupons` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(40) NOT NULL,
    `type` ENUM('PERCENT', 'FIXED') NOT NULL,
    `value` DECIMAL(15, 4) NOT NULL,
    `funded_by` ENUM('SELLER', 'PLATFORM') NOT NULL DEFAULT 'PLATFORM',
    `min_order_amount` DECIMAL(15, 2) NULL,
    `max_discount` DECIMAL(15, 2) NULL,
    `usage_limit` INTEGER NULL,
    `per_user_limit` INTEGER NOT NULL DEFAULT 1,
    `used_count` INTEGER NOT NULL DEFAULT 0,
    `starts_at` DATETIME(3) NOT NULL,
    `ends_at` DATETIME(3) NOT NULL,
    `status` ENUM('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'RETIRED') NOT NULL DEFAULT 'DRAFT',
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `coupons_code_key`(`code`),
    INDEX `coupons_status_starts_at_ends_at_idx`(`status`, `starts_at`, `ends_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CouponRedemption
CREATE TABLE `coupon_redemptions` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `coupon_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `coupon_redemptions_order_id_key`(`order_id`),
    INDEX `coupon_redemptions_coupon_id_user_id_idx`(`coupon_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Campaign
CREATE TABLE `campaigns` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(150) NOT NULL,
    `type` ENUM('EMAIL', 'SMS', 'HOME_BANNER') NOT NULL,
    `status` ENUM('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'RETIRED') NOT NULL DEFAULT 'DRAFT',
    `content` JSON NULL,
    `starts_at` DATETIME(3) NULL,
    `ends_at` DATETIME(3) NULL,
    `created_by` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- LoyaltyPoint
CREATE TABLE `loyalty_points` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `delta` INTEGER NOT NULL,
    `reason` VARCHAR(100) NOT NULL,
    `ref_type` VARCHAR(40) NULL,
    `ref_id` BIGINT UNSIGNED NULL,
    `expires_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `loyalty_points_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Review
CREATE TABLE `reviews` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `order_item_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `rating` TINYINT UNSIGNED NOT NULL,
    `title` VARCHAR(150) NULL,
    `body` TEXT NULL,
    `status` ENUM('PENDING', 'PUBLISHED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `seller_reply` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `reviews_public_id_key`(`public_id`),
    UNIQUE INDEX `reviews_order_item_id_key`(`order_item_id`),
    INDEX `reviews_product_id_status_created_at_idx`(`product_id`, `status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Favorite
CREATE TABLE `favorites` (
    `user_id` BIGINT UNSIGNED NOT NULL,
    `product_id` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `favorites_product_id_idx`(`product_id`),
    PRIMARY KEY (`user_id`, `product_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Conversation
CREATE TABLE `conversations` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `type` ENUM('CUSTOMER_SELLER', 'SUPPORT', 'DISPUTE') NOT NULL,
    `order_id` BIGINT UNSIGNED NULL,
    `subject` VARCHAR(200) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `conversations_public_id_key`(`public_id`),
    INDEX `conversations_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ConversationParticipant
CREATE TABLE `conversation_participants` (
    `conversation_id` BIGINT UNSIGNED NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `role` VARCHAR(20) NOT NULL,
    `last_read_at` DATETIME(3) NULL,
    INDEX `conversation_participants_user_id_idx`(`user_id`),
    PRIMARY KEY (`conversation_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Message
CREATE TABLE `messages` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `conversation_id` BIGINT UNSIGNED NOT NULL,
    `sender_id` BIGINT UNSIGNED NOT NULL,
    `body` TEXT NOT NULL,
    `attachments` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `messages_conversation_id_created_at_idx`(`conversation_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- SupportTicket
CREATE TABLE `support_tickets` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `category` VARCHAR(60) NOT NULL,
    `subject` VARCHAR(200) NOT NULL,
    `priority` ENUM('LOW', 'NORMAL', 'HIGH', 'URGENT') NOT NULL DEFAULT 'NORMAL',
    `status` ENUM('OPEN', 'PENDING_CUSTOMER', 'PENDING_INTERNAL', 'RESOLVED', 'CLOSED') NOT NULL DEFAULT 'OPEN',
    `assignee_id` BIGINT UNSIGNED NULL,
    `order_id` BIGINT UNSIGNED NULL,
    `sla_due_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `closed_at` DATETIME(3) NULL,
    UNIQUE INDEX `support_tickets_public_id_key`(`public_id`),
    INDEX `support_tickets_status_priority_sla_due_at_idx`(`status`, `priority`, `sla_due_at`),
    INDEX `support_tickets_assignee_id_status_idx`(`assignee_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Dispute
CREATE TABLE `disputes` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `public_id` CHAR(26) NOT NULL,
    `order_id` BIGINT UNSIGNED NOT NULL,
    `sub_order_id` BIGINT UNSIGNED NULL,
    `opened_by` BIGINT UNSIGNED NOT NULL,
    `opened_by_type` ENUM('CUSTOMER', 'SELLER', 'ADMIN', 'COURIER', 'SYSTEM') NOT NULL,
    `reason` VARCHAR(60) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('OPEN', 'AWAITING_SELLER', 'AWAITING_CUSTOMER', 'UNDER_REVIEW', 'RESOLVED_CUSTOMER', 'RESOLVED_SELLER', 'CLOSED') NOT NULL DEFAULT 'OPEN',
    `resolution` TEXT NULL,
    `amount_in_dispute` DECIMAL(15, 2) NOT NULL,
    `hold_id` BIGINT UNSIGNED NULL,
    `conversation_id` BIGINT UNSIGNED NULL,
    `decided_by` BIGINT UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `closed_at` DATETIME(3) NULL,
    UNIQUE INDEX `disputes_public_id_key`(`public_id`),
    INDEX `disputes_status_created_at_idx`(`status`, `created_at`),
    INDEX `disputes_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Notification
CREATE TABLE `notifications` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `template_code` VARCHAR(80) NOT NULL,
    `payload` JSON NOT NULL,
    `title` VARCHAR(200) NULL,
    `body` TEXT NULL,
    `read_at` DATETIME(3) NULL,
    `dedup_key` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `notifications_dedup_key_key`(`dedup_key`),
    INDEX `notifications_user_id_read_at_created_at_idx`(`user_id`, `read_at`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- NotificationDelivery
CREATE TABLE `notification_deliveries` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `notification_id` BIGINT UNSIGNED NOT NULL,
    `channel` ENUM('EMAIL', 'SMS', 'WHATSAPP', 'IN_APP') NOT NULL,
    `provider` VARCHAR(60) NULL,
    `attempt` INTEGER NOT NULL DEFAULT 1,
    `status` ENUM('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'READ') NOT NULL DEFAULT 'QUEUED',
    `provider_message_id` VARCHAR(128) NULL,
    `error` VARCHAR(1000) NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `notification_deliveries_notification_id_idx`(`notification_id`),
    INDEX `notification_deliveries_status_created_at_idx`(`status`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AuditLog
CREATE TABLE `audit_logs` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `actor_id` BIGINT UNSIGNED NULL,
    `actor_role` VARCHAR(64) NULL,
    `action` VARCHAR(100) NOT NULL,
    `resource_type` VARCHAR(60) NOT NULL,
    `resource_id` VARCHAR(64) NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `ip` VARCHAR(45) NULL,
    `user_agent` VARCHAR(255) NULL,
    `request_id` VARCHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `audit_logs_resource_type_resource_id_created_at_idx`(`resource_type`, `resource_id`, `created_at`),
    INDEX `audit_logs_actor_id_created_at_idx`(`actor_id`, `created_at`),
    INDEX `audit_logs_action_created_at_idx`(`action`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- SystemSetting
CREATE TABLE `system_settings` (
    `key` VARCHAR(100) NOT NULL,
    `value` JSON NOT NULL,
    `updated_by` BIGINT UNSIGNED NULL,
    `updated_at` DATETIME(3) NOT NULL,
    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- BusinessSetting
CREATE TABLE `business_settings` (
    `key` VARCHAR(100) NOT NULL,
    `value` JSON NOT NULL,
    `value_type` VARCHAR(20) NOT NULL,
    `description` VARCHAR(500) NOT NULL,
    `valid_from` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_by` BIGINT UNSIGNED NULL,
    `updated_at` DATETIME(3) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- BusinessSettingHistory
CREATE TABLE `business_setting_history` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `key` VARCHAR(100) NOT NULL,
    `old_value` JSON NULL,
    `new_value` JSON NOT NULL,
    `changed_by` BIGINT UNSIGNED NULL,
    `reason` VARCHAR(500) NULL,
    `changed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `business_setting_history_key_changed_at_idx`(`key`, `changed_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- OutboxEvent
CREATE TABLE `outbox_events` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `event_id` CHAR(26) NOT NULL,
    `aggregate_type` VARCHAR(60) NOT NULL,
    `aggregate_id` VARCHAR(64) NOT NULL,
    `event_type` VARCHAR(100) NOT NULL,
    `payload` JSON NOT NULL,
    `status` ENUM('PENDING', 'PUBLISHED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(1000) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `published_at` DATETIME(3) NULL,
    UNIQUE INDEX `outbox_events_event_id_key`(`event_id`),
    INDEX `outbox_events_status_created_at_idx`(`status`, `created_at`),
    INDEX `outbox_events_aggregate_type_aggregate_id_idx`(`aggregate_type`, `aggregate_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Clés étrangères
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_permission_id_fkey` FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `user_roles` ADD CONSTRAINT `user_roles_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `user_roles` ADD CONSTRAINT `user_roles_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `user_roles` ADD CONSTRAINT `user_roles_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `refresh_tokens` ADD CONSTRAINT `refresh_tokens_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `otp_codes` ADD CONSTRAINT `otp_codes_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `addresses` ADD CONSTRAINT `addresses_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `addresses` ADD CONSTRAINT `addresses_delivery_location_id_fkey` FOREIGN KEY (`delivery_location_id`) REFERENCES `delivery_locations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `sellers` ADD CONSTRAINT `sellers_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `seller_documents` ADD CONSTRAINT `seller_documents_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `seller_verification` ADD CONSTRAINT `seller_verification_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `seller_validation_history` ADD CONSTRAINT `seller_validation_history_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `seller_payout_methods` ADD CONSTRAINT `seller_payout_methods_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `stores` ADD CONSTRAINT `stores_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `stores` ADD CONSTRAINT `stores_pickup_address_id_fkey` FOREIGN KEY (`pickup_address_id`) REFERENCES `addresses`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `store_settings` ADD CONSTRAINT `store_settings_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `store_settings` ADD CONSTRAINT `store_settings_return_address_id_fkey` FOREIGN KEY (`return_address_id`) REFERENCES `addresses`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `categories` ADD CONSTRAINT `categories_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `categories` ADD CONSTRAINT `categories_return_policy_id_fkey` FOREIGN KEY (`return_policy_id`) REFERENCES `return_policies`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `products` ADD CONSTRAINT `products_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `products` ADD CONSTRAINT `products_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `products` ADD CONSTRAINT `products_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `products` ADD CONSTRAINT `products_brand_id_fkey` FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `product_variants` ADD CONSTRAINT `product_variants_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `product_variants` ADD CONSTRAINT `product_variants_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `product_images` ADD CONSTRAINT `product_images_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `product_images` ADD CONSTRAINT `product_images_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `product_attributes` ADD CONSTRAINT `product_attributes_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `warehouses` ADD CONSTRAINT `warehouses_location_id_fkey` FOREIGN KEY (`location_id`) REFERENCES `delivery_locations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `inventory` ADD CONSTRAINT `inventory_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `inventory` ADD CONSTRAINT `inventory_warehouse_id_fkey` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_inventory_id_fkey` FOREIGN KEY (`inventory_id`) REFERENCES `inventory`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `stock_reservations` ADD CONSTRAINT `stock_reservations_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `stock_reservations` ADD CONSTRAINT `stock_reservations_inventory_id_fkey` FOREIGN KEY (`inventory_id`) REFERENCES `inventory`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `stock_reservations` ADD CONSTRAINT `stock_reservations_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `carts` ADD CONSTRAINT `carts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_cart_id_fkey` FOREIGN KEY (`cart_id`) REFERENCES `carts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `cart_items` ADD CONSTRAINT `cart_items_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `orders` ADD CONSTRAINT `orders_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `orders` ADD CONSTRAINT `orders_destination_location_id_fkey` FOREIGN KEY (`destination_location_id`) REFERENCES `delivery_locations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `orders` ADD CONSTRAINT `orders_delivery_quote_id_fkey` FOREIGN KEY (`delivery_quote_id`) REFERENCES `delivery_quotes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `orders` ADD CONSTRAINT `orders_coupon_id_fkey` FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `sub_orders` ADD CONSTRAINT `sub_orders_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `sub_orders` ADD CONSTRAINT `sub_orders_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_sub_order_id_fkey` FOREIGN KEY (`sub_order_id`) REFERENCES `sub_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_variant_id_fkey` FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `order_status_history` ADD CONSTRAINT `order_status_history_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `order_status_history` ADD CONSTRAINT `order_status_history_sub_order_id_fkey` FOREIGN KEY (`sub_order_id`) REFERENCES `sub_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `commission_rules` ADD CONSTRAINT `commission_rules_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `commission_rules` ADD CONSTRAINT `commission_rules_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `commission_rules` ADD CONSTRAINT `commission_rules_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `commission_rules` ADD CONSTRAINT `commission_rules_supersedes_rule_id_fkey` FOREIGN KEY (`supersedes_rule_id`) REFERENCES `commission_rules`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `order_item_commissions` ADD CONSTRAINT `order_item_commissions_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `order_item_commissions` ADD CONSTRAINT `order_item_commissions_commission_rule_id_fkey` FOREIGN KEY (`commission_rule_id`) REFERENCES `commission_rules`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `payments` ADD CONSTRAINT `payments_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `payment_transactions` ADD CONSTRAINT `payment_transactions_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_payment_id_fkey` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_return_request_id_fkey` FOREIGN KEY (`return_request_id`) REFERENCES `return_requests`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `refund_items` ADD CONSTRAINT `refund_items_refund_id_fkey` FOREIGN KEY (`refund_id`) REFERENCES `refunds`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `refund_items` ADD CONSTRAINT `refund_items_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_reverses_entry_id_fkey` FOREIGN KEY (`reverses_entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `journal_entry_lines` ADD CONSTRAINT `journal_entry_lines_journal_entry_id_fkey` FOREIGN KEY (`journal_entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `journal_entry_lines` ADD CONSTRAINT `journal_entry_lines_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `journal_entry_lines` ADD CONSTRAINT `journal_entry_lines_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `journal_entry_lines` ADD CONSTRAINT `journal_entry_lines_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `journal_entry_lines` ADD CONSTRAINT `journal_entry_lines_sub_order_id_fkey` FOREIGN KEY (`sub_order_id`) REFERENCES `sub_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `journal_entry_lines` ADD CONSTRAINT `journal_entry_lines_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `seller_wallets` ADD CONSTRAINT `seller_wallets_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `wallet_entries` ADD CONSTRAINT `wallet_entries_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `wallet_entries` ADD CONSTRAINT `wallet_entries_journal_entry_id_fkey` FOREIGN KEY (`journal_entry_id`) REFERENCES `journal_entries`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `payout_holds` ADD CONSTRAINT `payout_holds_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `payout_holds` ADD CONSTRAINT `payout_holds_sub_order_id_fkey` FOREIGN KEY (`sub_order_id`) REFERENCES `sub_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `payout_holds` ADD CONSTRAINT `payout_holds_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `payout_eligibilities` ADD CONSTRAINT `payout_eligibilities_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `payout_eligibilities` ADD CONSTRAINT `payout_eligibilities_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `payout_eligibilities` ADD CONSTRAINT `payout_eligibilities_payout_id_fkey` FOREIGN KEY (`payout_id`) REFERENCES `seller_payouts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `seller_payouts` ADD CONSTRAINT `seller_payouts_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `seller_payouts` ADD CONSTRAINT `seller_payouts_payout_method_id_fkey` FOREIGN KEY (`payout_method_id`) REFERENCES `seller_payout_methods`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `payout_transactions` ADD CONSTRAINT `payout_transactions_payout_id_fkey` FOREIGN KEY (`payout_id`) REFERENCES `seller_payouts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `cash_collections` ADD CONSTRAINT `cash_collections_shipment_id_fkey` FOREIGN KEY (`shipment_id`) REFERENCES `shipments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `cash_collections` ADD CONSTRAINT `cash_collections_sub_order_id_fkey` FOREIGN KEY (`sub_order_id`) REFERENCES `sub_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `cash_collections` ADD CONSTRAINT `cash_collections_courier_id_fkey` FOREIGN KEY (`courier_id`) REFERENCES `delivery_agents`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_locations` ADD CONSTRAINT `delivery_locations_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `delivery_locations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_locations` ADD CONSTRAINT `delivery_locations_zone_id_fkey` FOREIGN KEY (`zone_id`) REFERENCES `delivery_zones`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_rate_cards` ADD CONSTRAINT `delivery_rate_cards_zone_id_fkey` FOREIGN KEY (`zone_id`) REFERENCES `delivery_zones`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_rate_cards` ADD CONSTRAINT `delivery_rate_cards_origin_zone_id_fkey` FOREIGN KEY (`origin_zone_id`) REFERENCES `delivery_zones`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_weight_ranges` ADD CONSTRAINT `delivery_weight_ranges_rate_card_id_fkey` FOREIGN KEY (`rate_card_id`) REFERENCES `delivery_rate_cards`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_surcharges` ADD CONSTRAINT `delivery_surcharges_rate_card_id_fkey` FOREIGN KEY (`rate_card_id`) REFERENCES `delivery_rate_cards`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_quotes` ADD CONSTRAINT `delivery_quotes_destination_location_id_fkey` FOREIGN KEY (`destination_location_id`) REFERENCES `delivery_locations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_quotes` ADD CONSTRAINT `delivery_quotes_zone_id_fkey` FOREIGN KEY (`zone_id`) REFERENCES `delivery_zones`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_quotes` ADD CONSTRAINT `delivery_quotes_rate_card_id_fkey` FOREIGN KEY (`rate_card_id`) REFERENCES `delivery_rate_cards`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_quote_items` ADD CONSTRAINT `delivery_quote_items_quote_id_fkey` FOREIGN KEY (`quote_id`) REFERENCES `delivery_quotes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `shipments` ADD CONSTRAINT `shipments_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `shipments` ADD CONSTRAINT `shipments_warehouse_id_fkey` FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `shipment_packages` ADD CONSTRAINT `shipment_packages_shipment_id_fkey` FOREIGN KEY (`shipment_id`) REFERENCES `shipments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `shipment_items` ADD CONSTRAINT `shipment_items_package_id_fkey` FOREIGN KEY (`package_id`) REFERENCES `shipment_packages`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `shipment_items` ADD CONSTRAINT `shipment_items_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `shipment_costs` ADD CONSTRAINT `shipment_costs_shipment_id_fkey` FOREIGN KEY (`shipment_id`) REFERENCES `shipments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `pickup_requests` ADD CONSTRAINT `pickup_requests_sub_order_id_fkey` FOREIGN KEY (`sub_order_id`) REFERENCES `sub_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `pickup_requests` ADD CONSTRAINT `pickup_requests_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `pickup_items` ADD CONSTRAINT `pickup_items_pickup_request_id_fkey` FOREIGN KEY (`pickup_request_id`) REFERENCES `pickup_requests`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `pickup_items` ADD CONSTRAINT `pickup_items_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_agents` ADD CONSTRAINT `delivery_agents_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_routes` ADD CONSTRAINT `delivery_routes_agent_id_fkey` FOREIGN KEY (`agent_id`) REFERENCES `delivery_agents`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_routes` ADD CONSTRAINT `delivery_routes_zone_id_fkey` FOREIGN KEY (`zone_id`) REFERENCES `delivery_zones`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_assignments` ADD CONSTRAINT `delivery_assignments_route_id_fkey` FOREIGN KEY (`route_id`) REFERENCES `delivery_routes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_assignments` ADD CONSTRAINT `delivery_assignments_shipment_id_fkey` FOREIGN KEY (`shipment_id`) REFERENCES `shipments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_assignments` ADD CONSTRAINT `delivery_assignments_pickup_request_id_fkey` FOREIGN KEY (`pickup_request_id`) REFERENCES `pickup_requests`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `tracking_events` ADD CONSTRAINT `tracking_events_shipment_id_fkey` FOREIGN KEY (`shipment_id`) REFERENCES `shipments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `delivery_proofs` ADD CONSTRAINT `delivery_proofs_shipment_id_fkey` FOREIGN KEY (`shipment_id`) REFERENCES `shipments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `return_requests` ADD CONSTRAINT `return_requests_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `return_requests` ADD CONSTRAINT `return_requests_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `return_requests` ADD CONSTRAINT `return_requests_return_shipment_id_fkey` FOREIGN KEY (`return_shipment_id`) REFERENCES `shipments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `promotions` ADD CONSTRAINT `promotions_seller_id_fkey` FOREIGN KEY (`seller_id`) REFERENCES `sellers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `promotion_targets` ADD CONSTRAINT `promotion_targets_promotion_id_fkey` FOREIGN KEY (`promotion_id`) REFERENCES `promotions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `coupon_redemptions` ADD CONSTRAINT `coupon_redemptions_coupon_id_fkey` FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `coupon_redemptions` ADD CONSTRAINT `coupon_redemptions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `coupon_redemptions` ADD CONSTRAINT `coupon_redemptions_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `loyalty_points` ADD CONSTRAINT `loyalty_points_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `favorites` ADD CONSTRAINT `favorites_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `favorites` ADD CONSTRAINT `favorites_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `conversations` ADD CONSTRAINT `conversations_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `conversation_participants` ADD CONSTRAINT `conversation_participants_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `conversation_participants` ADD CONSTRAINT `conversation_participants_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `messages` ADD CONSTRAINT `messages_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `messages` ADD CONSTRAINT `messages_sender_id_fkey` FOREIGN KEY (`sender_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `support_tickets` ADD CONSTRAINT `support_tickets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `support_tickets` ADD CONSTRAINT `support_tickets_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `support_tickets` ADD CONSTRAINT `support_tickets_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `disputes` ADD CONSTRAINT `disputes_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `disputes` ADD CONSTRAINT `disputes_sub_order_id_fkey` FOREIGN KEY (`sub_order_id`) REFERENCES `sub_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `disputes` ADD CONSTRAINT `disputes_hold_id_fkey` FOREIGN KEY (`hold_id`) REFERENCES `payout_holds`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `disputes` ADD CONSTRAINT `disputes_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `notification_deliveries` ADD CONSTRAINT `notification_deliveries_notification_id_fkey` FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `business_setting_history` ADD CONSTRAINT `business_setting_history_key_fkey` FOREIGN KEY (`key`) REFERENCES `business_settings`(`key`) ON DELETE RESTRICT ON UPDATE CASCADE;
