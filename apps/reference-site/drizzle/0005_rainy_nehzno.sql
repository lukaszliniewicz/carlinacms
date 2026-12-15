CREATE TABLE `durable_inbox_receipts` (
	`id` varchar(36) NOT NULL,
	`source` varchar(120) NOT NULL,
	`external_event_id` varchar(191) NOT NULL,
	`event_type` varchar(160) NOT NULL,
	`payload` json,
	`payload_classification` varchar(48) NOT NULL,
	`payload_hash` varchar(64) NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'accepted',
	`accepted_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`processed_at` datetime,
	`rejected_at` datetime,
	`retention_expires_at` datetime NOT NULL,
	`payload_redacted_at` datetime,
	`last_error_code` varchar(80),
	`last_error_diagnostic` varchar(500),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `durable_inbox_receipts_id` PRIMARY KEY(`id`),
	CONSTRAINT `durable_inbox_source_event_unique` UNIQUE(`source`,`external_event_id`)
) ENGINE=InnoDB;
--> statement-breakpoint
CREATE TABLE `durable_outbox_jobs` (
	`id` varchar(36) NOT NULL,
	`owner` varchar(120) NOT NULL,
	`topic` varchar(160) NOT NULL,
	`payload` json,
	`payload_classification` varchar(48) NOT NULL,
	`payload_hash` varchar(64) NOT NULL,
	`deduplication_key` varchar(191) NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'queued',
	`attempts` int NOT NULL DEFAULT 0,
	`max_attempts` int NOT NULL DEFAULT 8,
	`available_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`retention_expires_at` datetime NOT NULL,
	`payload_redacted_at` datetime,
	`lease_owner` varchar(120),
	`lease_token` varchar(36),
	`lease_expires_at` datetime,
	`completed_at` datetime,
	`dead_lettered_at` datetime,
	`last_error_code` varchar(80),
	`last_error_diagnostic` varchar(500),
	`correlation_id` varchar(120),
	`inbox_receipt_id` varchar(36),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `durable_outbox_jobs_id` PRIMARY KEY(`id`),
	CONSTRAINT `durable_outbox_owner_dedupe_unique` UNIQUE(`owner`,`deduplication_key`)
) ENGINE=InnoDB;
--> statement-breakpoint
CREATE INDEX `durable_inbox_status_retention_idx` ON `durable_inbox_receipts` (`status`,`retention_expires_at`);--> statement-breakpoint
CREATE INDEX `durable_inbox_retention_idx` ON `durable_inbox_receipts` (`retention_expires_at`,`payload_redacted_at`);--> statement-breakpoint
CREATE INDEX `durable_inbox_health_idx` ON `durable_inbox_receipts` (`status`,`accepted_at`);--> statement-breakpoint
CREATE INDEX `durable_outbox_claim_idx` ON `durable_outbox_jobs` (`status`,`available_at`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `durable_outbox_recovery_idx` ON `durable_outbox_jobs` (`status`,`lease_expires_at`,`attempts`);--> statement-breakpoint
CREATE INDEX `durable_outbox_retention_idx` ON `durable_outbox_jobs` (`retention_expires_at`,`payload_redacted_at`);--> statement-breakpoint
CREATE INDEX `durable_outbox_health_idx` ON `durable_outbox_jobs` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `durable_outbox_inbox_idx` ON `durable_outbox_jobs` (`inbox_receipt_id`);
