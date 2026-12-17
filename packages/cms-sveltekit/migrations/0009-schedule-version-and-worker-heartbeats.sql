ALTER TABLE page_publication_schedules
  ADD COLUMN version INT NOT NULL DEFAULT 0,
  ADD COLUMN review_acknowledged BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE worker_heartbeats (
  queue varchar(40) NOT NULL,
  worker_id varchar(80) NOT NULL,
  runtime varchar(16) NOT NULL,
  seen_at datetime NOT NULL,
  PRIMARY KEY (queue)
) ENGINE=InnoDB;
