/*
 * Communication dispatch rows are private delivery evidence. Rollback is
 * allowed only when the table is empty, and locks the parent reservation and
 * outbox tables while checking so a dispatch cannot commit between the guard
 * and DROP TABLE.
 */
LOCK TABLES
  booking_communication_dispatches WRITE,
  booking_reservations READ,
  durable_outbox_jobs READ;

SET @booking_0009_rollback_dispatch_count = (
  SELECT COUNT(*) FROM booking_communication_dispatches
);
SET @booking_0009_rollback_drop = IF(
  @booking_0009_rollback_dispatch_count = 0,
  'DROP TABLE booking_communication_dispatches',
  'DO 0'
);
PREPARE booking_0009_rollback_drop_stmt FROM @booking_0009_rollback_drop;
EXECUTE booking_0009_rollback_drop_stmt;
DEALLOCATE PREPARE booking_0009_rollback_drop_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS booking_0009_rollback_guard;
CREATE TEMPORARY TABLE booking_0009_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0009_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0009_rollback_guard (violation)
  SELECT IF(@booking_0009_rollback_dispatch_count = 0, 0, 1);
DROP TEMPORARY TABLE booking_0009_rollback_guard;
