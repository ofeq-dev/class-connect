CREATE TABLE `sheet` (
	`code` text PRIMARY KEY NOT NULL,
	`assignment_id` integer NOT NULL,
	`roster_entry_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`assignment_id`) REFERENCES `assignment`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sheet_assignment_student` ON `sheet` (`assignment_id`,`roster_entry_id`);--> statement-breakpoint
ALTER TABLE `assignment` ADD `sheet_file_hash` text;--> statement-breakpoint
ALTER TABLE `assignment` ADD `sheet_file_name` text;