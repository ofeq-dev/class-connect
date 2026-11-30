ALTER TABLE `review` ADD `checked_at` integer;--> statement-breakpoint
UPDATE `review` SET `checked_at` = coalesce(`edited_at`, `created_at`) WHERE `author` = 'lecturer' OR `edited_at` IS NOT NULL;
