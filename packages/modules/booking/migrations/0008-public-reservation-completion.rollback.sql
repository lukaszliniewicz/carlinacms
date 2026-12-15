/*
 * Public completion proofs are durable handoff evidence.  A rollback may
 * remove the table only while it is empty; it must never silently discard a
 * proof for a confirmed reservation.
 */
/*
 * The exclusive child lock and parent read lock block the whole confirmation
 * write path while the emptiness guard and DROP execute. Without them, a
 * proof could commit after COUNT(*) and be destroyed by the following DDL.
 */
LOCK TABLES
  booking_public_reservation_completion_proofs WRITE,
  booking_reservations READ;

SET @booking_0008_rollback_proof_count = (
  SELECT COUNT(*) FROM booking_public_reservation_completion_proofs
);
SET @booking_0008_rollback_drop = IF(
  @booking_0008_rollback_proof_count = 0,
  'DROP TABLE booking_public_reservation_completion_proofs',
  'DO 0'
);
PREPARE booking_0008_rollback_drop_stmt FROM @booking_0008_rollback_drop;
EXECUTE booking_0008_rollback_drop_stmt;
DEALLOCATE PREPARE booking_0008_rollback_drop_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS booking_0008_rollback_guard;
CREATE TEMPORARY TABLE booking_0008_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0008_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0008_rollback_guard (violation)
  SELECT IF(@booking_0008_rollback_proof_count = 0, 0, 1);
DROP TEMPORARY TABLE booking_0008_rollback_guard;
