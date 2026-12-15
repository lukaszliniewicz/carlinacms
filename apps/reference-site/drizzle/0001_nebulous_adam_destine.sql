CREATE TABLE `carlinacms_migrations` (
	`id` varchar(191) NOT NULL,
	`owner` varchar(191) NOT NULL,
	`package_version` varchar(64) NOT NULL,
	`checksum` varchar(64) NOT NULL,
	`applied_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`execution_ms` int,
	CONSTRAINT `carlinacms_migrations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `carlinacms_migrations_owner_idx` ON `carlinacms_migrations` (`owner`,`applied_at`);