CREATE TABLE `oauth_client_assertion` (
	`id` varchar(36) NOT NULL,
	`expires_at` timestamp(3) NOT NULL,
	CONSTRAINT `oauth_client_assertion_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `oauth_client_resource` (
	`id` varchar(36) NOT NULL,
	`client_id` varchar(191) NOT NULL,
	`resource_id` varchar(191) NOT NULL,
	`metadata` json,
	`created_at` timestamp(3),
	CONSTRAINT `oauth_client_resource_id` PRIMARY KEY(`id`),
	CONSTRAINT `oauthClientResource_clientId_resourceId_uidx` UNIQUE(`client_id`,`resource_id`)
);
--> statement-breakpoint
CREATE TABLE `oauth_resource` (
	`id` varchar(36) NOT NULL,
	`identifier` varchar(255) NOT NULL,
	`name` text NOT NULL,
	`access_token_ttl` int,
	`refresh_token_ttl` int,
	`signing_algorithm` text,
	`signing_key_id` text,
	`allowed_scopes` json,
	`custom_claims` json,
	`dpop_bound_access_tokens_required` boolean DEFAULT false,
	`disabled` boolean DEFAULT false,
	`created_at` timestamp(3),
	`updated_at` timestamp(3),
	`policy_version` int DEFAULT 1,
	`metadata` json,
	CONSTRAINT `oauth_resource_id` PRIMARY KEY(`id`),
	CONSTRAINT `oauth_resource_identifier_unique` UNIQUE(`identifier`)
);
--> statement-breakpoint
-- Better Auth 1.7 makes the token and consent timestamps NOT NULL. 1.6
-- always fills them and treats a token without an expiry as inactive, so a
-- row missing one is a leftover: an unusable token is removed (its access
-- tokens follow the refresh token) and a missing timestamp is filled, so the
-- column changes below cannot stop half-way on an existing row.
DELETE FROM `oauth_refresh_token` WHERE `expires_at` IS NULL;--> statement-breakpoint
DELETE FROM `oauth_access_token` WHERE `token` IS NULL OR `expires_at` IS NULL;--> statement-breakpoint
UPDATE `oauth_refresh_token` SET `created_at` = CURRENT_TIMESTAMP(3) WHERE `created_at` IS NULL;--> statement-breakpoint
UPDATE `oauth_access_token` SET `created_at` = CURRENT_TIMESTAMP(3) WHERE `created_at` IS NULL;--> statement-breakpoint
UPDATE `oauth_consent` SET `created_at` = COALESCE(`updated_at`, CURRENT_TIMESTAMP(3)) WHERE `created_at` IS NULL;--> statement-breakpoint
UPDATE `oauth_consent` SET `updated_at` = `created_at` WHERE `updated_at` IS NULL;--> statement-breakpoint
ALTER TABLE `oauth_access_token` MODIFY COLUMN `token` varchar(255) NOT NULL;--> statement-breakpoint
ALTER TABLE `oauth_access_token` MODIFY COLUMN `expires_at` timestamp(3) NOT NULL;--> statement-breakpoint
ALTER TABLE `oauth_access_token` MODIFY COLUMN `created_at` timestamp(3) NOT NULL;--> statement-breakpoint
ALTER TABLE `oauth_consent` MODIFY COLUMN `created_at` timestamp(3) NOT NULL;--> statement-breakpoint
ALTER TABLE `oauth_consent` MODIFY COLUMN `updated_at` timestamp(3) NOT NULL;--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` MODIFY COLUMN `expires_at` timestamp(3) NOT NULL;--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` MODIFY COLUMN `created_at` timestamp(3) NOT NULL;--> statement-breakpoint
ALTER TABLE `jwks` ADD `alg` text;--> statement-breakpoint
ALTER TABLE `jwks` ADD `crv` text;--> statement-breakpoint
ALTER TABLE `oauth_access_token` ADD `authorization_code_id` varchar(255);--> statement-breakpoint
ALTER TABLE `oauth_access_token` ADD `resources` json;--> statement-breakpoint
ALTER TABLE `oauth_access_token` ADD `requested_user_info_claims` json;--> statement-breakpoint
ALTER TABLE `oauth_access_token` ADD `revoked` timestamp(3);--> statement-breakpoint
ALTER TABLE `oauth_access_token` ADD `confirmation` json;--> statement-breakpoint
ALTER TABLE `oauth_client` ADD `client_discovery_id` text;--> statement-breakpoint
ALTER TABLE `oauth_client` ADD `client_credentials_scopes` json DEFAULT ('[]');--> statement-breakpoint
ALTER TABLE `oauth_client` ADD `backchannel_logout_uri` text;--> statement-breakpoint
ALTER TABLE `oauth_client` ADD `backchannel_logout_session_required` boolean;--> statement-breakpoint
ALTER TABLE `oauth_client` ADD `application_type` text;--> statement-breakpoint
ALTER TABLE `oauth_client` ADD `jwks` text;--> statement-breakpoint
ALTER TABLE `oauth_client` ADD `jwks_uri` text;--> statement-breakpoint
ALTER TABLE `oauth_client` ADD `dpop_bound_access_tokens` boolean DEFAULT false;--> statement-breakpoint
-- Better Auth 1.7 stores an OAuth client's registration across
-- `application_type` and `token_endpoint_auth_method` instead of `type` and
-- `public`. Existing clients keep their registration: a public client is a
-- native one, and every other client keeps its registered method (the
-- provider reads a null method as client_secret_basic). A client whose old
-- type is not a known value keeps a null application_type.
UPDATE `oauth_client`
SET `application_type` = CASE `type`
		WHEN 'web' THEN 'web'
		WHEN 'native' THEN 'native'
		WHEN 'user-agent-based' THEN 'native'
		ELSE NULL
	END
WHERE `application_type` IS NULL;--> statement-breakpoint
UPDATE `oauth_client`
SET `token_endpoint_auth_method` = 'none'
WHERE `public` = 1
	AND (
		`token_endpoint_auth_method` IS NULL
		OR `token_endpoint_auth_method` <> 'none'
	);--> statement-breakpoint
UPDATE `oauth_client`
SET `client_credentials_scopes` = '[]'
WHERE `client_credentials_scopes` IS NULL;--> statement-breakpoint
ALTER TABLE `oauth_consent` ADD `resources` json;--> statement-breakpoint
ALTER TABLE `oauth_consent` ADD `requested_user_info_claims` json;--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD `authorization_code_id` varchar(255);--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD `resources` json;--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD `requested_user_info_claims` json;--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD `rotated_at` timestamp(3);--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD `rotation_replay_response` text;--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD `rotation_replay_expires_at` timestamp(3);--> statement-breakpoint
ALTER TABLE `oauth_refresh_token` ADD `confirmation` json;--> statement-breakpoint
ALTER TABLE `oauth_client_resource` ADD CONSTRAINT `oauth_client_resource_client_id_oauth_client_client_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `oauth_client_resource` ADD CONSTRAINT `oauth_client_resource_resource_id_oauth_resource_identifier_fk` FOREIGN KEY (`resource_id`) REFERENCES `oauth_resource`(`identifier`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `oauthClientResource_clientId_idx` ON `oauth_client_resource` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauthClientResource_resourceId_idx` ON `oauth_client_resource` (`resource_id`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_authorizationCodeId_idx` ON `oauth_access_token` (`authorization_code_id`);--> statement-breakpoint
CREATE INDEX `oauthRefreshToken_authorizationCodeId_idx` ON `oauth_refresh_token` (`authorization_code_id`);--> statement-breakpoint
ALTER TABLE `oauth_client` DROP COLUMN `public`;--> statement-breakpoint
ALTER TABLE `oauth_client` DROP COLUMN `type`;