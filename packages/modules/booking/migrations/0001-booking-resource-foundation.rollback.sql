/* Guarded rollback: foundation data must be explicitly removed before schema removal. */
DROP TEMPORARY TABLE IF EXISTS booking_0001_rollback_guard;
CREATE TEMPORARY TABLE booking_0001_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0001_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0001_rollback_guard (violation)
  SELECT IF(
    (SELECT COUNT(*) FROM booking_command_receipts) = 0
    AND (SELECT COUNT(*) FROM booking_availability_blocks) = 0
    AND (SELECT COUNT(*) FROM booking_resources) = 0,
    0, 1
  );
DROP TEMPORARY TABLE booking_0001_rollback_guard;
DROP TABLE IF EXISTS booking_command_receipts;
DROP TABLE IF EXISTS booking_availability_blocks;
DROP TABLE IF EXISTS booking_resources;
