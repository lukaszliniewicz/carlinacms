CREATE TABLE `public_protocol_audit_events` (
	`id` varchar(36) NOT NULL,
	`protocol_id` varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`correlation_id` varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`outcome` varchar(32) NOT NULL,
	`facts` json NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `public_protocol_audit_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `public_protocol_audit_protocol_ck` CHECK(`public_protocol_audit_events`.`protocol_id` REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'),
	CONSTRAINT `public_protocol_audit_correlation_ck` CHECK(`public_protocol_audit_events`.`correlation_id` REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'),
	CONSTRAINT `public_protocol_audit_outcome_ck` CHECK(`public_protocol_audit_events`.`outcome` IN ('accepted', 'replayed', 'rejected', 'rate-limited', 'idempotency-conflict', 'idempotency-in-progress', 'durable-handoff-unproven', 'completed'))
) ENGINE=InnoDB;
--> statement-breakpoint
CREATE TABLE `public_protocol_idempotency_claims` (
	`id` varchar(36) NOT NULL,
	`protocol_id` varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`partition_hash` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`key_hash` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`payload_hash` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'claimed',
	`claim_token_hash` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`correlation_id` varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`response_status` int,
	`response` json,
	`claimed_at` datetime(6) NOT NULL,
	`completed_at` datetime(6),
	`expires_at` datetime(6) NOT NULL,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `public_protocol_idempotency_claims_id` PRIMARY KEY(`id`),
	CONSTRAINT `public_protocol_idempotency_key_unique` UNIQUE(`protocol_id`,`partition_hash`,`key_hash`),
	CONSTRAINT `public_protocol_idempotency_claim_token_unique` UNIQUE(`claim_token_hash`),
	CONSTRAINT `public_protocol_idempotency_protocol_ck` CHECK(`public_protocol_idempotency_claims`.`protocol_id` REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'),
	CONSTRAINT `public_protocol_idempotency_partition_ck` CHECK(`public_protocol_idempotency_claims`.`partition_hash` REGEXP '^[0-9a-f]{64}$'),
	CONSTRAINT `public_protocol_idempotency_key_ck` CHECK(`public_protocol_idempotency_claims`.`key_hash` REGEXP '^[0-9a-f]{64}$'),
	CONSTRAINT `public_protocol_idempotency_payload_ck` CHECK(`public_protocol_idempotency_claims`.`payload_hash` REGEXP '^[0-9a-f]{64}$'),
	CONSTRAINT `public_protocol_idempotency_claim_ck` CHECK(`public_protocol_idempotency_claims`.`claim_token_hash` REGEXP '^[0-9a-f]{64}$'),
	CONSTRAINT `public_protocol_idempotency_correlation_ck` CHECK(`public_protocol_idempotency_claims`.`correlation_id` REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'),
	CONSTRAINT `public_protocol_idempotency_status_ck` CHECK(`public_protocol_idempotency_claims`.`status` IN ('claimed', 'completed')),
	CONSTRAINT `public_protocol_idempotency_lifecycle_ck` CHECK((`public_protocol_idempotency_claims`.`status` = 'claimed' AND `public_protocol_idempotency_claims`.`response_status` IS NULL AND `public_protocol_idempotency_claims`.`response` IS NULL AND `public_protocol_idempotency_claims`.`completed_at` IS NULL)
        OR (`public_protocol_idempotency_claims`.`status` = 'completed' AND `public_protocol_idempotency_claims`.`response_status` BETWEEN 200 AND 499 AND `public_protocol_idempotency_claims`.`response` IS NOT NULL AND `public_protocol_idempotency_claims`.`completed_at` IS NOT NULL)),
	CONSTRAINT `public_protocol_idempotency_expiry_ck` CHECK(`public_protocol_idempotency_claims`.`expires_at` > `public_protocol_idempotency_claims`.`claimed_at`),
	CONSTRAINT `public_protocol_idempotency_lock_ck` CHECK(`public_protocol_idempotency_claims`.`lock_version` >= 1)
) ENGINE=InnoDB;
--> statement-breakpoint
CREATE TABLE `public_protocol_rate_limits` (
	`id` varchar(36) NOT NULL,
	`protocol_id` varchar(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`partition_hash` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`window_started_at` datetime(6) NOT NULL,
	`window_expires_at` datetime(6) NOT NULL,
	`request_count` int NOT NULL DEFAULT 0,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `public_protocol_rate_limits_id` PRIMARY KEY(`id`),
	CONSTRAINT `public_protocol_rate_limit_key_unique` UNIQUE(`protocol_id`,`partition_hash`),
	CONSTRAINT `public_protocol_rate_limit_protocol_ck` CHECK(`public_protocol_rate_limits`.`protocol_id` REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'),
	CONSTRAINT `public_protocol_rate_limit_partition_ck` CHECK(`public_protocol_rate_limits`.`partition_hash` REGEXP '^[0-9a-f]{64}$'),
	CONSTRAINT `public_protocol_rate_limit_window_ck` CHECK(`public_protocol_rate_limits`.`window_expires_at` > `public_protocol_rate_limits`.`window_started_at`),
	CONSTRAINT `public_protocol_rate_limit_count_ck` CHECK(`public_protocol_rate_limits`.`request_count` >= 0),
	CONSTRAINT `public_protocol_rate_limit_lock_ck` CHECK(`public_protocol_rate_limits`.`lock_version` >= 1)
) ENGINE=InnoDB;
--> statement-breakpoint
CREATE INDEX `public_protocol_audit_protocol_idx` ON `public_protocol_audit_events` (`protocol_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `public_protocol_audit_retention_idx` ON `public_protocol_audit_events` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `public_protocol_idempotency_expiry_idx` ON `public_protocol_idempotency_claims` (`expires_at`);--> statement-breakpoint
CREATE INDEX `public_protocol_rate_limit_expiry_idx` ON `public_protocol_rate_limits` (`window_expires_at`);
