CREATE TABLE `audit_links` (
	`id` text PRIMARY KEY NOT NULL,
	`audit_id` text NOT NULL,
	`source_page_id` text NOT NULL,
	`source_url` text NOT NULL,
	`target_url` text NOT NULL,
	`anchor` text,
	`is_internal` integer DEFAULT true NOT NULL,
	`is_nofollow` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`audit_id`) REFERENCES `audits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_page_id`) REFERENCES `audit_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `audit_links_audit_target_idx` ON `audit_links` (`audit_id`,`target_url`);--> statement-breakpoint
CREATE INDEX `audit_links_source_page_id_idx` ON `audit_links` (`source_page_id`);--> statement-breakpoint
ALTER TABLE `rank_check_runs` ADD `provider` text DEFAULT 'dataforseo' NOT NULL;--> statement-breakpoint
ALTER TABLE `rank_tracking_keywords` ADD `target_url` text;--> statement-breakpoint
ALTER TABLE `audit_pages` ADD `script_count` integer;