/*
 * Rollback may remove the column only when the old occurred_at/id order is
 * exactly the persisted order. A mismatch means this column carries ordering
 * information that cannot be reconstructed after rollback. The guard is
 * temporary and is dropped before any schema mutation; no helper routine or
 * persistent table is created.
 */
DROP TEMPORARY TABLE IF EXISTS consent_0004_rollback_guard;
CREATE TEMPORARY TABLE consent_0004_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT consent_0004_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;

INSERT INTO consent_0004_rollback_guard (violation)
SELECT 1
FROM (
  SELECT
    id,
    subject_sequence,
    ROW_NUMBER() OVER (
      PARTITION BY subject_id
      ORDER BY occurred_at, BINARY id
    ) AS expected_sequence
  FROM consent_purpose_events
) AS ordered_events
WHERE ordered_events.subject_sequence <> ordered_events.expected_sequence
LIMIT 1;

DROP TEMPORARY TABLE consent_0004_rollback_guard;

ALTER TABLE consent_purpose_events
  DROP CONSTRAINT consent_purpose_events_subject_sequence_ck,
  DROP INDEX consent_purpose_events_subject_sequence_unique,
  DROP COLUMN subject_sequence;
