/* Guarded rollback: never remove policy evidence or v2 quote header data. */
DROP TEMPORARY TABLE IF EXISTS booking_0005_rollback_guard;
CREATE TEMPORARY TABLE booking_0005_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0005_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0005_rollback_guard (violation)
  SELECT IF(
    (SELECT COUNT(*) FROM booking_reservation_policies) = 0
    AND (SELECT COUNT(*) FROM booking_quotes WHERE snapshot_version = 'booking-quote-snapshot-v2' OR reservation_policy_id IS NOT NULL OR reservation_policy_version IS NOT NULL OR reservation_policy_hash IS NOT NULL) = 0,
    0, 1
  );
DROP TEMPORARY TABLE booking_0005_rollback_guard;
ALTER TABLE booking_quotes
  DROP CONSTRAINT booking_quotes_policy_shape_ck,
  DROP FOREIGN KEY booking_quotes_resource_policy_fk,
  DROP CONSTRAINT booking_quotes_snapshot_version_ck,
  DROP INDEX booking_quotes_policy_evidence_idx,
  DROP INDEX booking_quotes_policy_issued_idx,
  DROP COLUMN reservation_policy_hash,
  DROP COLUMN reservation_policy_version,
  DROP COLUMN reservation_policy_id;
ALTER TABLE booking_quotes
  ADD CONSTRAINT booking_quotes_snapshot_version_ck CHECK (snapshot_version = 'booking-quote-snapshot-v1');
DROP TABLE booking_reservation_policies;
