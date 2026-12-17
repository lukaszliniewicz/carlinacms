CREATE TABLE `collection_publications` (
	`id` varchar(36) NOT NULL,
	`record_id` varchar(36) NOT NULL,
	`collection_id` varchar(48) NOT NULL,
	`locale` varchar(35) NOT NULL,
	`slug` varchar(180),
	`title` varchar(255) NOT NULL,
	`tags` json NOT NULL,
	`snapshot` json NOT NULL,
	`published_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`first_published_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`published_by` varchar(36),
	CONSTRAINT `collection_publications_id` PRIMARY KEY(`id`),
	CONSTRAINT `collection_publications_record_unique` UNIQUE(`record_id`),
	CONSTRAINT `collection_publications_slug_unique` UNIQUE(`collection_id`,`locale`,`slug`)
);
--> statement-breakpoint
CREATE TABLE `collection_records` (
	`id` varchar(36) NOT NULL,
	`collection_id` varchar(48) NOT NULL,
	`locale` varchar(35) NOT NULL,
	`translation_group_id` varchar(36) NOT NULL,
	`source_id` varchar(36),
	`status` varchar(16) NOT NULL DEFAULT 'draft',
	`slug` varchar(180),
	`title` varchar(255) NOT NULL,
	`sort_key` int NOT NULL DEFAULT 0,
	`tags` json NOT NULL,
	`payload` json NOT NULL,
	`needs_review` boolean NOT NULL DEFAULT false,
	`translation_status` varchar(24) NOT NULL DEFAULT 'current',
	`source_content_hash` varchar(64),
	`source_snapshot` json,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_by` varchar(36),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `collection_records_id` PRIMARY KEY(`id`),
	CONSTRAINT `collection_records_slug_unique` UNIQUE(`collection_id`,`locale`,`slug`),
	CONSTRAINT `collection_records_group_locale_unique` UNIQUE(`translation_group_id`,`locale`)
);
--> statement-breakpoint
ALTER TABLE `collection_publications` ADD CONSTRAINT `collection_publications_record_id_collection_records_id_fk` FOREIGN KEY (`record_id`) REFERENCES `collection_records`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `collection_publications` ADD CONSTRAINT `collection_publications_locale_site_locales_code_fk` FOREIGN KEY (`locale`) REFERENCES `site_locales`(`code`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `collection_records` ADD CONSTRAINT `collection_records_locale_site_locales_code_fk` FOREIGN KEY (`locale`) REFERENCES `site_locales`(`code`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `collection_publications_date_idx` ON `collection_publications` (`collection_id`,`locale`,`first_published_at`);--> statement-breakpoint
CREATE INDEX `collection_records_order_idx` ON `collection_records` (`collection_id`,`locale`,`sort_key`);--> statement-breakpoint
CREATE INDEX `collection_records_source_idx` ON `collection_records` (`source_id`);