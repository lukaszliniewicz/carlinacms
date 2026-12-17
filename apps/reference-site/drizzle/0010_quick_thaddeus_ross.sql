CREATE TABLE `worker_heartbeats` (
	`queue` varchar(40) NOT NULL,
	`worker_id` varchar(80) NOT NULL,
	`runtime` varchar(16) NOT NULL,
	`seen_at` datetime NOT NULL,
	CONSTRAINT `worker_heartbeats_queue` PRIMARY KEY(`queue`)
) ENGINE=InnoDB;
--> statement-breakpoint
ALTER TABLE `page_publication_schedules` ADD `version` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `page_publication_schedules` ADD `review_acknowledged` boolean DEFAULT true NOT NULL;