-- Issue #93: person-independent authorization/organization foundation.
-- Additive and safe to retry. This migration only defines the contract; it does
-- not activate or replace legacy authorization paths.

CREATE TABLE IF NOT EXISTS `authorization_roles` (
  `id` text PRIMARY KEY NOT NULL,
  `label_fa` text NOT NULL,
  `is_active` integer NOT NULL DEFAULT 1 CHECK (`is_active` IN (0, 1)),
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE IF NOT EXISTS `authorization_positions` (
  `id` text PRIMARY KEY NOT NULL,
  `label_fa` text NOT NULL,
  `is_active` integer NOT NULL DEFAULT 1 CHECK (`is_active` IN (0, 1)),
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE IF NOT EXISTS `authorization_capabilities` (
  `id` text PRIMARY KEY NOT NULL,
  `description` text NOT NULL,
  `sensitivity` text NOT NULL DEFAULT 'normal' CHECK (`sensitivity` IN ('normal', 'financial', 'manager_private', 'developer')),
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP)
);

CREATE TABLE IF NOT EXISTS `authorization_role_capabilities` (
  `role_id` text NOT NULL REFERENCES `authorization_roles` (`id`),
  `capability_id` text NOT NULL REFERENCES `authorization_capabilities` (`id`),
  PRIMARY KEY (`role_id`, `capability_id`)
);

CREATE TABLE IF NOT EXISTS `authorization_position_roles` (
  `position_id` text NOT NULL REFERENCES `authorization_positions` (`id`),
  `role_id` text NOT NULL REFERENCES `authorization_roles` (`id`),
  PRIMARY KEY (`position_id`, `role_id`)
);

CREATE TABLE IF NOT EXISTS `authorization_assignments` (
  `id` text PRIMARY KEY NOT NULL,
  `subject_id` text NOT NULL,
  `position_id` text REFERENCES `authorization_positions` (`id`),
  `role_id` text REFERENCES `authorization_roles` (`id`),
  `valid_from` text NOT NULL,
  `valid_to` text,
  `assigned_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CHECK ((`position_id` IS NOT NULL) != (`role_id` IS NOT NULL)),
  CHECK (`valid_to` IS NULL OR `valid_to` > `valid_from`)
);

CREATE INDEX IF NOT EXISTS `authorization_assignments_subject_time_idx`
ON `authorization_assignments` (`subject_id`, `valid_from`, `valid_to`);

CREATE TABLE IF NOT EXISTS `authorization_delegations` (
  `id` text PRIMARY KEY NOT NULL,
  `delegator_subject_id` text NOT NULL,
  `delegate_subject_id` text NOT NULL,
  `capability_id` text NOT NULL REFERENCES `authorization_capabilities` (`id`),
  `scope_json` text NOT NULL DEFAULT '{}',
  `valid_from` text NOT NULL,
  `valid_to` text NOT NULL,
  `created_by_subject_id` text NOT NULL,
  `reason` text NOT NULL,
  `revoked_at` text,
  `revoked_by_subject_id` text,
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  CHECK (`delegator_subject_id` != `delegate_subject_id`),
  CHECK (`valid_to` > `valid_from`)
);

CREATE INDEX IF NOT EXISTS `authorization_delegations_delegate_time_idx`
ON `authorization_delegations` (`delegate_subject_id`, `valid_from`, `valid_to`);
