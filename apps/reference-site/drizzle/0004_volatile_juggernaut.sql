CREATE INDEX `media_assets_created_id_idx` ON `media_assets` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `media_jobs_status_lease_attempts_idx` ON `media_jobs` (`status`,`locked_at`,`attempts`);--> statement-breakpoint
CREATE INDEX `navigation_locale_status_order_idx` ON `navigation_items` (`locale`,`status`,`sort_order`);