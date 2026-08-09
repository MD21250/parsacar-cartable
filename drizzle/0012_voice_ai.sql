CREATE TABLE IF NOT EXISTS `voice_notes` (
  `id` text PRIMARY KEY NOT NULL,
  `object_key` text NOT NULL,
  `file_name` text NOT NULL,
  `content_type` text NOT NULL,
  `size_bytes` integer NOT NULL,
  `duration_seconds` integer,
  `transcript` text,
  `ai_status` text DEFAULT 'در انتظار پردازش' NOT NULL,
  `error_message` text,
  `uploaded_by` text NOT NULL,
  `processed_at` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE INDEX IF NOT EXISTS `voice_notes_created_idx` ON `voice_notes` (`created_at`);
CREATE TABLE IF NOT EXISTS `voice_proposals` (
  `id` text PRIMARY KEY NOT NULL,
  `voice_note_id` text NOT NULL,
  `sequence_no` integer NOT NULL DEFAULT 1,
  `action_type` text NOT NULL,
  `title` text NOT NULL,
  `summary` text,
  `data_json` text NOT NULL,
  `confidence` text DEFAULT 'باز/نیازمند بررسی' NOT NULL,
  `status` text DEFAULT 'پیش‌نویس' NOT NULL,
  `questions_json` text,
  `approved_by` text,
  `approved_at` text,
  `created_entity_type` text,
  `created_entity_id` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`voice_note_id`) REFERENCES `voice_notes`(`id`) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS `voice_proposals_note_idx` ON `voice_proposals` (`voice_note_id`,`sequence_no`);
CREATE INDEX IF NOT EXISTS `voice_proposals_status_idx` ON `voice_proposals` (`status`,`created_at`);
