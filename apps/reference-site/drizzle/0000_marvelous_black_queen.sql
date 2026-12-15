CREATE TABLE `api_idempotency_keys` (
	`id` varchar(36) NOT NULL,
	`api_key_id` varchar(36) NOT NULL,
	`idempotency_key` varchar(120) NOT NULL,
	`request_hash` varchar(64) NOT NULL,
	`status_code` int NOT NULL,
	`response` json NOT NULL,
	`expires_at` datetime NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `api_idempotency_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_idempotency_key_unique` UNIQUE(`api_key_id`,`idempotency_key`)
);
--> statement-breakpoint
CREATE TABLE `api_keys` (
	`id` varchar(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`token_prefix` varchar(20) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`scopes` json NOT NULL,
	`created_by` varchar(36) NOT NULL,
	`expires_at` datetime,
	`revoked_at` datetime,
	`last_used_at` datetime,
	`last_used_ip` varchar(64),
	`rate_limit_per_minute` int NOT NULL DEFAULT 60,
	`rate_window_started_at` datetime,
	`rate_window_count` int NOT NULL DEFAULT 0,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `api_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_keys_token_hash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` varchar(36) NOT NULL,
	`actor_id` varchar(36),
	`action` varchar(120) NOT NULL,
	`entity_type` varchar(40),
	`entity_id` varchar(36),
	`payload` json,
	`ip_address` varchar(64),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `audit_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` varchar(36) NOT NULL,
	`email` varchar(320) NOT NULL,
	`role` varchar(40) NOT NULL DEFAULT 'editor',
	`token_hash` varchar(64) NOT NULL,
	`expires_at` datetime NOT NULL,
	`accepted_at` datetime,
	`invited_by` varchar(36) NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `invitations_id` PRIMARY KEY(`id`),
	CONSTRAINT `invitations_token_hash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `locale_messages` (
	`locale` varchar(35) NOT NULL,
	`payload` json NOT NULL,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `locale_messages_locale` PRIMARY KEY(`locale`)
);
--> statement-breakpoint
CREATE TABLE `media_asset_localizations` (
	`id` varchar(36) NOT NULL,
	`media_id` varchar(36) NOT NULL,
	`locale` varchar(35) NOT NULL,
	`alt` varchar(500) NOT NULL DEFAULT '',
	`lock_version` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `media_asset_localizations_id` PRIMARY KEY(`id`),
	CONSTRAINT `media_asset_locale_unique` UNIQUE(`media_id`,`locale`)
);
--> statement-breakpoint
CREATE TABLE `media_assets` (
	`id` varchar(36) NOT NULL,
	`seed_key` varchar(100),
	`checksum` varchar(64) NOT NULL,
	`original_filename` varchar(255) NOT NULL,
	`stored_filename` varchar(255) NOT NULL,
	`mime_type` varchar(120) NOT NULL,
	`byte_size` bigint NOT NULL,
	`width` int,
	`height` int,
	`source_url` varchar(1000),
	`credit` varchar(500),
	`credit_pending` boolean NOT NULL DEFAULT false,
	`alt_en` varchar(500) NOT NULL DEFAULT '',
	`alt_de` varchar(500) NOT NULL DEFAULT '',
	`focal_x` int NOT NULL DEFAULT 50,
	`focal_y` int NOT NULL DEFAULT 50,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_by` varchar(36),
	`seed_owned` boolean NOT NULL DEFAULT false,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `media_assets_id` PRIMARY KEY(`id`),
	CONSTRAINT `media_checksum_unique` UNIQUE(`checksum`)
);
--> statement-breakpoint
CREATE TABLE `media_jobs` (
	`id` varchar(36) NOT NULL,
	`media_id` varchar(36) NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'queued',
	`attempts` int NOT NULL DEFAULT 0,
	`error` text,
	`locked_at` datetime,
	`locked_by` varchar(80),
	`completed_at` datetime,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `media_jobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `media_usages` (
	`id` varchar(36) NOT NULL,
	`media_id` varchar(36) NOT NULL,
	`owner_type` varchar(40) NOT NULL,
	`owner_id` varchar(36) NOT NULL,
	`field` varchar(80) NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `media_usages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `media_variants` (
	`id` varchar(36) NOT NULL,
	`media_id` varchar(36) NOT NULL,
	`kind` varchar(40) NOT NULL,
	`format` varchar(16) NOT NULL,
	`width` int NOT NULL,
	`height` int NOT NULL,
	`byte_size` bigint NOT NULL,
	`stored_filename` varchar(255) NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `media_variants_id` PRIMARY KEY(`id`),
	CONSTRAINT `media_variant_unique` UNIQUE(`media_id`,`kind`,`format`,`width`)
);
--> statement-breakpoint
CREATE TABLE `navigation_items` (
	`id` varchar(36) NOT NULL,
	`seed_key` varchar(100),
	`translation_group_id` varchar(100),
	`locale` varchar(35) NOT NULL,
	`area` varchar(20) NOT NULL,
	`label` varchar(120) NOT NULL,
	`href` varchar(500) NOT NULL,
	`external` boolean NOT NULL DEFAULT false,
	`sort_order` int NOT NULL DEFAULT 0,
	`status` varchar(16) NOT NULL DEFAULT 'draft',
	`lock_version` int NOT NULL DEFAULT 1,
	`seed_owned` boolean NOT NULL DEFAULT false,
	`edited_since_seed` boolean NOT NULL DEFAULT false,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `navigation_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `navigation_group_locale_unique` UNIQUE(`translation_group_id`,`locale`)
);
--> statement-breakpoint
CREATE TABLE `page_groups` (
	`id` varchar(36) NOT NULL,
	`default_locale` varchar(35) NOT NULL DEFAULT 'en',
	`source_page_id` varchar(36),
	`created_by` varchar(36),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `page_groups_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `page_publication_schedules` (
	`id` varchar(36) NOT NULL,
	`page_id` varchar(36) NOT NULL,
	`page_group_id` varchar(36) NOT NULL,
	`snapshot` json NOT NULL,
	`publish_at` datetime NOT NULL,
	`scheduled_by` varchar(36),
	`claimed_at` datetime,
	`claimed_by` varchar(80),
	`completed_at` datetime,
	`cancelled_at` datetime,
	`error` text,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `page_publication_schedules_id` PRIMARY KEY(`id`),
	CONSTRAINT `page_publication_schedules_page_unique` UNIQUE(`page_id`)
);
--> statement-breakpoint
CREATE TABLE `page_publications` (
	`id` varchar(36) NOT NULL,
	`page_id` varchar(36) NOT NULL,
	`page_group_id` varchar(36) NOT NULL,
	`locale` varchar(35) NOT NULL,
	`slug` varchar(180) NOT NULL,
	`kind` varchar(32) NOT NULL,
	`snapshot` json NOT NULL,
	`published_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`published_by` varchar(36),
	CONSTRAINT `page_publications_id` PRIMARY KEY(`id`),
	CONSTRAINT `page_publications_page_unique` UNIQUE(`page_id`),
	CONSTRAINT `page_publications_locale_slug_unique` UNIQUE(`locale`,`slug`),
	CONSTRAINT `page_publications_group_locale_unique` UNIQUE(`page_group_id`,`locale`)
);
--> statement-breakpoint
CREATE TABLE `pages` (
	`id` varchar(36) NOT NULL,
	`seed_key` varchar(100),
	`page_group_id` varchar(36) NOT NULL,
	`locale` varchar(35) NOT NULL,
	`slug` varchar(180) NOT NULL,
	`kind` varchar(32) NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'draft',
	`needs_review` boolean NOT NULL DEFAULT false,
	`translation_status` varchar(24) NOT NULL DEFAULT 'current',
	`source_page_id` varchar(36),
	`source_revision_number` int,
	`translation_block_state` json,
	`translation_field_state` json,
	`h1` varchar(255) NOT NULL,
	`eyebrow` varchar(120),
	`introduction` text NOT NULL,
	`body_html` longtext NOT NULL,
	`hero_variant` varchar(32) NOT NULL DEFAULT 'split',
	`hero_media_id` varchar(36),
	`hero_alt` varchar(500),
	`hero_decorative` boolean NOT NULL DEFAULT false,
	`hero_focal_x` int NOT NULL DEFAULT 50,
	`hero_focal_y` int NOT NULL DEFAULT 50,
	`seo_title` varchar(255) NOT NULL,
	`meta_description` varchar(500) NOT NULL,
	`social_title` varchar(255),
	`social_description` varchar(500),
	`social_media_id` varchar(36),
	`social_image_alt` varchar(500) NOT NULL,
	`exclude_from_search` boolean NOT NULL DEFAULT false,
	`lock_version` int NOT NULL DEFAULT 1,
	`published_at` datetime,
	`published_by` varchar(36),
	`seed_owned` boolean NOT NULL DEFAULT false,
	`edited_since_seed` boolean NOT NULL DEFAULT false,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `pages_id` PRIMARY KEY(`id`),
	CONSTRAINT `pages_locale_slug_unique` UNIQUE(`locale`,`slug`),
	CONSTRAINT `pages_group_locale_unique` UNIQUE(`page_group_id`,`locale`),
	CONSTRAINT `pages_seed_key_locale_unique` UNIQUE(`seed_key`,`locale`)
);
--> statement-breakpoint
CREATE TABLE `redirects` (
	`id` varchar(36) NOT NULL,
	`from_path` varchar(500) NOT NULL,
	`to_path` varchar(500) NOT NULL,
	`status_code` int NOT NULL DEFAULT 308,
	`active` boolean NOT NULL DEFAULT true,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_by` varchar(36),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `redirects_id` PRIMARY KEY(`id`),
	CONSTRAINT `redirects_from_path_unique` UNIQUE(`from_path`)
);
--> statement-breakpoint
CREATE TABLE `revisions` (
	`id` varchar(36) NOT NULL,
	`entity_type` varchar(40) NOT NULL,
	`entity_id` varchar(36) NOT NULL,
	`locale` varchar(35),
	`revision_number` int NOT NULL,
	`snapshot` json NOT NULL,
	`created_by` varchar(36),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `revisions_id` PRIMARY KEY(`id`),
	CONSTRAINT `revision_entity_number_unique` UNIQUE(`entity_type`,`entity_id`,`revision_number`)
);
--> statement-breakpoint
CREATE TABLE `seed_runs` (
	`id` varchar(100) NOT NULL,
	`version` varchar(60) NOT NULL,
	`applied_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`manifest` json NOT NULL,
	CONSTRAINT `seed_runs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `site_configuration` (
	`id` varchar(32) NOT NULL,
	`primary_locale` varchar(35) NOT NULL DEFAULT 'en',
	`news_enabled` boolean NOT NULL DEFAULT true,
	`news_slug` varchar(180) NOT NULL DEFAULT 'news',
	`translation_review_policy` varchar(16) NOT NULL DEFAULT 'advisory',
	`lock_version` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `site_configuration_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `site_locales` (
	`code` varchar(35) NOT NULL,
	`english_name` varchar(120) NOT NULL,
	`native_name` varchar(120) NOT NULL,
	`direction` varchar(3) NOT NULL DEFAULT 'ltr',
	`og_locale` varchar(35) NOT NULL,
	`status` varchar(16) NOT NULL DEFAULT 'draft',
	`sort_order` int NOT NULL DEFAULT 0,
	`lock_version` int NOT NULL DEFAULT 1,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `site_locales_code` PRIMARY KEY(`code`)
);
--> statement-breakpoint
CREATE TABLE `site_settings` (
	`id` varchar(36) NOT NULL,
	`seed_key` varchar(100),
	`locale` varchar(35) NOT NULL,
	`payload` json NOT NULL,
	`lock_version` int NOT NULL DEFAULT 1,
	`seed_owned` boolean NOT NULL DEFAULT false,
	`edited_since_seed` boolean NOT NULL DEFAULT false,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `site_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `site_settings_locale_unique` UNIQUE(`locale`)
);
--> statement-breakpoint
CREATE TABLE `user_provisioning` (
	`user_id` varchar(36) NOT NULL,
	`method` varchar(32) NOT NULL DEFAULT 'email_link',
	`must_change_password` boolean NOT NULL DEFAULT false,
	`provisioned_by` varchar(36),
	`password_changed_at` datetime,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `user_provisioning_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `account` (
	`id` varchar(36) NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` timestamp(3),
	`refresh_token_expires_at` timestamp(3),
	`scope` text,
	`password` text,
	`created_at` timestamp(3) NOT NULL DEFAULT (now()),
	`updated_at` timestamp(3) NOT NULL,
	CONSTRAINT `account_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `jwks` (
	`id` varchar(36) NOT NULL,
	`public_key` text NOT NULL,
	`private_key` text NOT NULL,
	`created_at` timestamp(3) NOT NULL,
	`expires_at` timestamp(3),
	CONSTRAINT `jwks_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `oauth_access_token` (
	`id` varchar(36) NOT NULL,
	`token` varchar(255),
	`client_id` varchar(255) NOT NULL,
	`session_id` varchar(36),
	`user_id` varchar(36),
	`reference_id` text,
	`refresh_id` varchar(36),
	`expires_at` timestamp(3),
	`created_at` timestamp(3),
	`scopes` json NOT NULL,
	CONSTRAINT `oauth_access_token_id` PRIMARY KEY(`id`),
	CONSTRAINT `oauth_access_token_token_unique` UNIQUE(`token`)
);
--> statement-breakpoint
CREATE TABLE `oauth_client` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(255) NOT NULL,
	`client_secret` text,
	`disabled` boolean DEFAULT false,
	`skip_consent` boolean,
	`enable_end_session` boolean,
	`subject_type` text,
	`scopes` json,
	`user_id` varchar(36),
	`created_at` timestamp(3),
	`updated_at` timestamp(3),
	`name` text,
	`uri` text,
	`icon` text,
	`contacts` json,
	`tos` text,
	`policy` text,
	`software_id` text,
	`software_version` text,
	`software_statement` text,
	`redirect_uris` json NOT NULL,
	`post_logout_redirect_uris` json,
	`token_endpoint_auth_method` text,
	`grant_types` json,
	`response_types` json,
	`public` boolean,
	`type` text,
	`require_pkce` boolean,
	`reference_id` text,
	`metadata` json,
	CONSTRAINT `oauth_client_id` PRIMARY KEY(`id`),
	CONSTRAINT `oauth_client_client_id_unique` UNIQUE(`client_id`)
);
--> statement-breakpoint
CREATE TABLE `oauth_consent` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(255) NOT NULL,
	`user_id` varchar(36),
	`reference_id` text,
	`scopes` json NOT NULL,
	`created_at` timestamp(3),
	`updated_at` timestamp(3),
	CONSTRAINT `oauth_consent_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `oauth_refresh_token` (
	`id` varchar(36) NOT NULL,
	`token` varchar(255) NOT NULL,
	`client_id` varchar(255) NOT NULL,
	`session_id` varchar(36),
	`user_id` varchar(36) NOT NULL,
	`reference_id` text,
	`expires_at` timestamp(3),
	`created_at` timestamp(3),
	`revoked` timestamp(3),
	`auth_time` timestamp(3),
	`scopes` json NOT NULL,
	CONSTRAINT `oauth_refresh_token_id` PRIMARY KEY(`id`),
	CONSTRAINT `oauth_refresh_token_token_unique` UNIQUE(`token`)
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` varchar(36) NOT NULL,
	`expires_at` timestamp(3) NOT NULL,
	`token` varchar(255) NOT NULL,
	`created_at` timestamp(3) NOT NULL DEFAULT (now()),
	`updated_at` timestamp(3) NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` varchar(36) NOT NULL,
	`impersonated_by` text,
	CONSTRAINT `session_id` PRIMARY KEY(`id`),
	CONSTRAINT `session_token_unique` UNIQUE(`token`)
);
--> statement-breakpoint
CREATE TABLE `two_factor` (
	`id` varchar(36) NOT NULL,
	`secret` varchar(255) NOT NULL,
	`backup_codes` text NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`verified` boolean DEFAULT true,
	`failed_verification_count` int DEFAULT 0,
	`locked_until` timestamp(3),
	CONSTRAINT `two_factor_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user` (
	`id` varchar(36) NOT NULL,
	`name` varchar(255) NOT NULL,
	`email` varchar(255) NOT NULL,
	`email_verified` boolean NOT NULL DEFAULT false,
	`image` text,
	`created_at` timestamp(3) NOT NULL DEFAULT (now()),
	`updated_at` timestamp(3) NOT NULL DEFAULT (now()),
	`role` text,
	`banned` boolean DEFAULT false,
	`ban_reason` text,
	`ban_expires` timestamp(3),
	`two_factor_enabled` boolean DEFAULT false,
	CONSTRAINT `user_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `verification` (
	`id` varchar(36) NOT NULL,
	`identifier` varchar(255) NOT NULL,
	`value` text NOT NULL,
	`expires_at` timestamp(3) NOT NULL,
	`created_at` timestamp(3) NOT NULL DEFAULT (now()),
	`updated_at` timestamp(3) NOT NULL DEFAULT (now()),
	CONSTRAINT `verification_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `locale_messages` ADD CONSTRAINT `locale_messages_locale_site_locales_code_fk` FOREIGN KEY (`locale`) REFERENCES `site_locales`(`code`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `media_asset_localizations` ADD CONSTRAINT `media_asset_localizations_media_id_media_assets_id_fk` FOREIGN KEY (`media_id`) REFERENCES `media_assets`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `media_asset_localizations` ADD CONSTRAINT `media_asset_localizations_locale_site_locales_code_fk` FOREIGN KEY (`locale`) REFERENCES `site_locales`(`code`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `media_jobs` ADD CONSTRAINT `media_jobs_media_id_media_assets_id_fk` FOREIGN KEY (`media_id`) REFERENCES `media_assets`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `media_usages` ADD CONSTRAINT `media_usages_media_id_media_assets_id_fk` FOREIGN KEY (`media_id`) REFERENCES `media_assets`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `media_variants` ADD CONSTRAINT `media_variants_media_id_media_assets_id_fk` FOREIGN KEY (`media_id`) REFERENCES `media_assets`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `navigation_items` ADD CONSTRAINT `navigation_items_locale_site_locales_code_fk` FOREIGN KEY (`locale`) REFERENCES `site_locales`(`code`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `page_publication_schedules` ADD CONSTRAINT `page_publication_schedules_page_id_pages_id_fk` FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `page_publication_schedules` ADD CONSTRAINT `page_publication_schedules_page_group_id_page_groups_id_fk` FOREIGN KEY (`page_group_id`) REFERENCES `page_groups`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `page_publication_schedules` ADD CONSTRAINT `page_publication_schedules_scheduled_by_user_id_fk` FOREIGN KEY (`scheduled_by`) REFERENCES `user`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `page_publications` ADD CONSTRAINT `page_publications_page_id_pages_id_fk` FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `page_publications` ADD CONSTRAINT `page_publications_page_group_id_page_groups_id_fk` FOREIGN KEY (`page_group_id`) REFERENCES `page_groups`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `page_publications` ADD CONSTRAINT `page_publications_locale_site_locales_code_fk` FOREIGN KEY (`locale`) REFERENCES `site_locales`(`code`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pages` ADD CONSTRAINT `pages_page_group_id_page_groups_id_fk` FOREIGN KEY (`page_group_id`) REFERENCES `page_groups`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pages` ADD CONSTRAINT `pages_locale_site_locales_code_fk` FOREIGN KEY (`locale`) REFERENCES `site_locales`(`code`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `site_settings` ADD CONSTRAINT `site_settings_locale_site_locales_code_fk` FOREIGN KEY (`locale`) REFERENCES `site_locales`(`code`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_provisioning` ADD CONSTRAINT `user_provisioning_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `account` ADD CONSTRAINT `account_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_access_token` ADD CONSTRAINT `oauth_access_token_client_id_oauth_client_client_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_access_token` ADD CONSTRAINT `oauth_access_token_session_id_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_access_token` ADD CONSTRAINT `oauth_access_token_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_access_token` ADD CONSTRAINT `oauth_access_token_refresh_id_oauth_refresh_token_id_fk` FOREIGN KEY (`refresh_id`) REFERENCES `oauth_refresh_token`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_client` ADD CONSTRAINT `oauth_client_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_consent` ADD CONSTRAINT `oauth_consent_client_id_oauth_client_client_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_consent` ADD CONSTRAINT `oauth_consent_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD CONSTRAINT `oauth_refresh_token_client_id_oauth_client_client_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD CONSTRAINT `oauth_refresh_token_session_id_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD CONSTRAINT `oauth_refresh_token_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `session` ADD CONSTRAINT `session_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `two_factor` ADD CONSTRAINT `two_factor_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `api_idempotency_expiry_idx` ON `api_idempotency_keys` (`expires_at`);--> statement-breakpoint
CREATE INDEX `api_keys_created_by_idx` ON `api_keys` (`created_by`);--> statement-breakpoint
CREATE INDEX `audit_entity_idx` ON `audit_events` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `audit_created_idx` ON `audit_events` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `media_jobs_status_idx` ON `media_jobs` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `media_usages_media_idx` ON `media_usages` (`media_id`);--> statement-breakpoint
CREATE INDEX `media_usages_owner_idx` ON `media_usages` (`owner_type`,`owner_id`);--> statement-breakpoint
CREATE INDEX `navigation_locale_area_idx` ON `navigation_items` (`locale`,`area`);--> statement-breakpoint
CREATE INDEX `page_groups_source_page_idx` ON `page_groups` (`source_page_id`);--> statement-breakpoint
CREATE INDEX `page_publication_schedules_due_idx` ON `page_publication_schedules` (`completed_at`,`cancelled_at`,`publish_at`);--> statement-breakpoint
CREATE INDEX `page_publications_locale_kind_date_idx` ON `page_publications` (`locale`,`kind`,`published_at`,`id`);--> statement-breakpoint
CREATE INDEX `pages_status_idx` ON `pages` (`status`);--> statement-breakpoint
CREATE INDEX `pages_translation_source_idx` ON `pages` (`source_page_id`);--> statement-breakpoint
CREATE INDEX `pages_locale_kind_status_updated_idx` ON `pages` (`locale`,`kind`,`status`,`updated_at`,`id`);--> statement-breakpoint
CREATE INDEX `site_locales_status_order_idx` ON `site_locales` (`status`,`sort_order`);--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_clientId_idx` ON `oauth_access_token` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_sessionId_idx` ON `oauth_access_token` (`session_id`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_userId_idx` ON `oauth_access_token` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_refreshId_idx` ON `oauth_access_token` (`refresh_id`);--> statement-breakpoint
CREATE INDEX `oauthClient_userId_idx` ON `oauth_client` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauthConsent_clientId_idx` ON `oauth_consent` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauthConsent_userId_idx` ON `oauth_consent` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauthRefreshToken_clientId_idx` ON `oauth_refresh_token` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauthRefreshToken_sessionId_idx` ON `oauth_refresh_token` (`session_id`);--> statement-breakpoint
CREATE INDEX `oauthRefreshToken_userId_idx` ON `oauth_refresh_token` (`user_id`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE INDEX `twoFactor_secret_idx` ON `two_factor` (`secret`);--> statement-breakpoint
CREATE INDEX `twoFactor_userId_idx` ON `two_factor` (`user_id`);--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);