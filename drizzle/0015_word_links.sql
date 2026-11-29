CREATE TABLE `word_link` (
	`words` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`target_id` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `word_link_target` ON `word_link` (`kind`,`target_id`);