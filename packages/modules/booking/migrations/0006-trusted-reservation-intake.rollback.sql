/* Guarded rollback: never remove trusted intake evidence or linked reservation evidence. */
DROP TEMPORARY TABLE IF EXISTS booking_0006_rollback_guard;
CREATE TEMPORARY TABLE booking_0006_rollback_guard (violation TINYINT NOT NULL, CONSTRAINT booking_0006_rollback_guard_ck CHECK (violation = 0)) ENGINE=InnoDB;
INSERT INTO booking_0006_rollback_guard (violation)
  SELECT IF(
    (SELECT COUNT(*) FROM booking_reservations WHERE intake_id IS NOT NULL OR intake_snapshot_hash IS NOT NULL) = 0
    AND (SELECT COUNT(*) FROM booking_reservation_legal_receipt_snapshots) = 0
    AND (SELECT COUNT(*) FROM booking_reservation_guest_snapshots) = 0
    AND (SELECT COUNT(*) FROM booking_reservation_special_wishes) = 0
    AND (SELECT COUNT(*) FROM booking_reservation_intakes) = 0,
    0, 1
  );
DROP TEMPORARY TABLE booking_0006_rollback_guard;
ALTER TABLE booking_reservations
  DROP FOREIGN KEY booking_reservations_intake_evidence_fk,
  DROP CONSTRAINT booking_reservations_intake_shape_ck,
  DROP INDEX booking_reservations_intake_unique,
  DROP INDEX booking_reservations_intake_evidence_idx,
  DROP COLUMN intake_snapshot_hash,
  DROP COLUMN intake_id;
DROP TABLE booking_reservation_legal_receipt_snapshots;
DROP TABLE booking_reservation_special_wishes;
DROP TABLE booking_reservation_guest_snapshots;
DROP TABLE booking_reservation_intakes;
