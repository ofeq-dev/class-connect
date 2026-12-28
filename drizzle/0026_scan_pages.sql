CREATE TABLE `scan_page` (
	`id` integer PRIMARY KEY NOT NULL,
	`assignment_id` integer NOT NULL,
	`position` integer NOT NULL,
	`file_hash` text NOT NULL,
	`code` text,
	`roster_entry_id` integer,
	`page` integer,
	`other_assignment_id` integer,
	`confirmed_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`assignment_id`) REFERENCES `assignment`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scan_page_assignment` ON `scan_page` (`assignment_id`,`position`);