-- Phase 10 : remise et rapprochement des espèces COD
ALTER TABLE `cash_collections`
    ADD COLUMN `amount_remitted` DECIMAL(15, 2) NULL,
    ADD COLUMN `remitted_by` BIGINT UNSIGNED NULL,
    ADD COLUMN `reconciled_at` DATETIME(3) NULL,
    ADD COLUMN `resolution_note` VARCHAR(500) NULL;
