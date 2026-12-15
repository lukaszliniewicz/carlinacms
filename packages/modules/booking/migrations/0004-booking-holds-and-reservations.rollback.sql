/* Guarded rollback: hold/reservation rows and command evidence must be absent. */
DROP TEMPORARY TABLE IF EXISTS booking_0004_rollback_guard;
CREATE TEMPORARY TABLE booking_0004_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0004_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0004_rollback_guard (violation)
  SELECT IF(
    (SELECT COUNT(*) FROM booking_reservations) = 0
    AND (SELECT COUNT(*) FROM booking_holds) = 0
    AND (SELECT COUNT(*) FROM booking_command_receipts WHERE entity_type IN ('booking_hold', 'booking_reservation')) = 0,
    0, 1
  );
DROP TEMPORARY TABLE booking_0004_rollback_guard;
DROP TABLE IF EXISTS booking_reservations;
DROP TABLE IF EXISTS booking_holds;
ALTER TABLE booking_quotes DROP INDEX booking_quotes_resource_id_hash_dates_unique;
