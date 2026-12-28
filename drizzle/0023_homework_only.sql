ALTER TABLE `course` ADD `homework_only` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `submission` ADD `by_lecturer` integer DEFAULT false NOT NULL;