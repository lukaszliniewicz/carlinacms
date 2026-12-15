CREATE TABLE `site_brand_profiles` (
	`id` varchar(32) NOT NULL,
	`payload` json NOT NULL,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `site_brand_profiles_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `site_seo_settings` (
	`id` varchar(32) NOT NULL,
	`payload` json NOT NULL,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `site_seo_settings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `site_theme_settings` (
	`id` varchar(32) NOT NULL,
	`payload` json NOT NULL,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `site_theme_settings_id` PRIMARY KEY(`id`)
);
