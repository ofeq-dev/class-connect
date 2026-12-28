CREATE TABLE `account` (
	`lecturer_id` integer PRIMARY KEY NOT NULL,
	`admin` integer DEFAULT false NOT NULL,
	`password_hash` text,
	`config_hash` text,
	`session_version` integer DEFAULT 0 NOT NULL,
	`paused_at` integer,
	`last_sign_in_at` integer,
	`told_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `password_link` (
	`lecturer_id` integer PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `password_link_token_hash_unique` ON `password_link` (`token_hash`);--> statement-breakpoint
CREATE TABLE `admin_visit` (
	`id` integer PRIMARY KEY NOT NULL,
	`admin_id` integer NOT NULL,
	`lecturer_id` integer NOT NULL,
	`started_at` integer NOT NULL,
	`ends_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `admin_visit_lecturer` ON `admin_visit` (`lecturer_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `admin_visit_change` (
	`id` integer PRIMARY KEY NOT NULL,
	`visit_id` integer NOT NULL,
	`at` integer NOT NULL,
	`course` text,
	`what` text NOT NULL,
	FOREIGN KEY (`visit_id`) REFERENCES `admin_visit`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admin_visit_change_visit` ON `admin_visit_change` (`visit_id`);--> statement-breakpoint
CREATE TABLE `llm_usage_by_lecturer` (
	`day` text NOT NULL,
	`lecturer_id` integer NOT NULL,
	`requests` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `lecturer_id`)
);
