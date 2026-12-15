/*
 * Add a database-owned, per-subject order to purpose evidence.  The temporary
 * backfill is deterministic on both supported engines: occurred_at is the
 * primary order and the immutable event id is the tie-breaker.
 */
ALTER TABLE consent_purpose_events
  ADD COLUMN subject_sequence BIGINT UNSIGNED NULL AFTER request_id;

DROP TEMPORARY TABLE IF EXISTS consent_0004_sequence_backfill;
CREATE TEMPORARY TABLE consent_0004_sequence_backfill (
  event_id VARCHAR(36) NOT NULL,
  subject_id VARCHAR(36) NOT NULL,
  subject_sequence BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (event_id),
  UNIQUE KEY consent_0004_sequence_backfill_subject_unique (subject_id, subject_sequence)
) ENGINE=InnoDB;

INSERT INTO consent_0004_sequence_backfill (event_id, subject_id, subject_sequence)
SELECT ranked.id, ranked.subject_id, ranked.subject_sequence
FROM (
  SELECT
    id,
    subject_id,
    ROW_NUMBER() OVER (
      PARTITION BY subject_id
      ORDER BY occurred_at, BINARY id
    ) AS subject_sequence
  FROM consent_purpose_events
) AS ranked;

UPDATE consent_purpose_events AS events
JOIN consent_0004_sequence_backfill AS backfill
  ON backfill.event_id = events.id
SET events.subject_sequence = backfill.subject_sequence;

DROP TEMPORARY TABLE consent_0004_sequence_backfill;

ALTER TABLE consent_purpose_events
  MODIFY subject_sequence BIGINT UNSIGNED NOT NULL,
  ADD UNIQUE INDEX consent_purpose_events_subject_sequence_unique (subject_id, subject_sequence),
  ADD CONSTRAINT consent_purpose_events_subject_sequence_ck CHECK (subject_sequence >= 1);
