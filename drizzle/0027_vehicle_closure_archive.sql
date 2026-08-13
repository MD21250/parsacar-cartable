-- Canonical, non-destructive vehicle closure evidence.
-- A sold vehicle remains queryable; no operational history is deleted.

CREATE TABLE IF NOT EXISTS `vehicle_closures` (
  `id` text PRIMARY KEY NOT NULL,
  `vehicle_id` text NOT NULL UNIQUE,
  `sale_deal_id` text NOT NULL UNIQUE,
  `sales_operation_id` integer,
  `handover_movement_id` integer NOT NULL,
  `sale_price_rial` integer NOT NULL,
  `reconciled_rial` integer NOT NULL,
  `plate_transfer_status` text NOT NULL,
  `legal_obligation_open_count` integer DEFAULT 0 NOT NULL,
  `deal_obligation_open_count` integer DEFAULT 0 NOT NULL,
  `closure_note` text,
  `snapshot_json` text NOT NULL,
  `closed_by_user_id` text NOT NULL,
  `closed_by` text NOT NULL,
  `closed_at` text NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sale_deal_id`) REFERENCES `vehicle_deals`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`sales_operation_id`) REFERENCES `sales_operations`(`id`) ON DELETE SET NULL,
  FOREIGN KEY (`handover_movement_id`) REFERENCES `vehicle_movements`(`id`) ON DELETE RESTRICT,
  FOREIGN KEY (`closed_by_user_id`) REFERENCES `people`(`id`) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS `vehicle_closures_closed_at_idx`
ON `vehicle_closures` (`closed_at`,`vehicle_id`);
