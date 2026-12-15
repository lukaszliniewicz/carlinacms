/*
 * Guarded rollback. Privacy actions, legal holds, retained legal evidence,
 * restricted/anonymized intakes, and reservation links are never discarded by
 * a rollback. The database's CHECK constraint aborts the script before any
 * destructive DDL when one of those objects is populated.
 */
DROP TEMPORARY TABLE IF EXISTS booking_0007_rollback_guard;
CREATE TEMPORARY TABLE booking_0007_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0007_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0007_rollback_guard (violation)
  SELECT IF(
    (SELECT COUNT(*) FROM booking_privacy_actions) = 0
    AND (SELECT COUNT(*) FROM booking_privacy_action_blockers) = 0
    AND (SELECT COUNT(*) FROM booking_party_legal_hold_states) = 0
    AND (SELECT COUNT(*) FROM booking_reservation_retained_legal_evidence) = 0
    AND (SELECT COUNT(*) FROM booking_reservation_intakes WHERE privacy_state <> 'active' OR anonymized_at IS NOT NULL) = 0
    AND (SELECT COUNT(*) FROM booking_reservations WHERE intake_id IS NOT NULL OR intake_snapshot_hash IS NOT NULL) = 0,
    0, 1
  );
DROP TEMPORARY TABLE booking_0007_rollback_guard;

/* MySQL calls this DROP CHECK; MariaDB retains DROP CONSTRAINT. */
SET @booking_0007_rollback_intake_alter = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_reservation_intakes DROP CONSTRAINT booking_reservation_intakes_lifecycle_ck, DROP CONSTRAINT booking_reservation_intakes_privacy_state_ck, DROP INDEX booking_reservation_intakes_privacy_state_updated_idx, DROP COLUMN anonymized_at, DROP COLUMN privacy_state, ADD CONSTRAINT booking_reservation_intakes_lifecycle_ck CHECK ((state = ''draft'' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NULL AND snapshot IS NULL AND prepared_at IS NULL AND confirmed_at IS NULL) OR (state = ''prepared'' AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NULL) OR (state = ''confirmed'' AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NOT NULL AND confirmed_at >= prepared_at))',
  'ALTER TABLE booking_reservation_intakes DROP CHECK booking_reservation_intakes_lifecycle_ck, DROP CHECK booking_reservation_intakes_privacy_state_ck, DROP INDEX booking_reservation_intakes_privacy_state_updated_idx, DROP COLUMN anonymized_at, DROP COLUMN privacy_state, ADD CONSTRAINT booking_reservation_intakes_lifecycle_ck CHECK ((state = ''draft'' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NULL AND snapshot IS NULL AND prepared_at IS NULL AND confirmed_at IS NULL) OR (state = ''prepared'' AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NULL) OR (state = ''confirmed'' AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NOT NULL AND confirmed_at >= prepared_at))'
);
PREPARE booking_0007_rollback_intake_alter_stmt FROM @booking_0007_rollback_intake_alter;
EXECUTE booking_0007_rollback_intake_alter_stmt;
DEALLOCATE PREPARE booking_0007_rollback_intake_alter_stmt;

DROP TABLE booking_reservation_retained_legal_evidence;
DROP TABLE booking_party_legal_hold_states;
DROP TABLE booking_privacy_action_blockers;
DROP TABLE booking_privacy_actions;
