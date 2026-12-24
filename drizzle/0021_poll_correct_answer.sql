ALTER TABLE `poll` ADD `explanation` text;--> statement-breakpoint
ALTER TABLE `poll_option` ADD `correct` integer DEFAULT false NOT NULL;