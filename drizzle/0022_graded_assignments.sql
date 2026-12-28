ALTER TABLE `assignment` ADD `graded` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `assignment` ADD `grading_notes` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `criterion` ADD `max_points` integer;--> statement-breakpoint
ALTER TABLE `criterion` ADD `guidance` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `review` ADD `grade_override` real;--> statement-breakpoint
ALTER TABLE `review_level` ADD `points` real;