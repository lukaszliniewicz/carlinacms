/*
 * Payment-domain history is immutable evidence. Rollback uses one locked
 * snapshot for both its refusal decision and every destructive statement: a
 * live writer cannot create payment history or linkage between the count and
 * the corresponding DDL. An unsafe snapshot executes only no-op prepared
 * statements, then raises the named post-unlock CHECK guard without changing
 * the v11 shape.
 */
LOCK TABLES
  booking_payment_reconciliation_cases WRITE,
  booking_payment_settlement_receipts WRITE,
  booking_payment_schedule_items WRITE,
  booking_payment_schedules WRITE,
  booking_payment_holds WRITE,
  booking_reservation_intakes WRITE,
  booking_reservations WRITE;
SET @booking_0011_rollback_safe = (
  SELECT (SELECT COUNT(*) FROM booking_payment_reconciliation_cases) = 0
     AND (SELECT COUNT(*) FROM booking_payment_settlement_receipts) = 0
     AND (SELECT COUNT(*) FROM booking_payment_schedule_items) = 0
     AND (SELECT COUNT(*) FROM booking_payment_schedules) = 0
     AND (SELECT COUNT(*) FROM booking_payment_holds) = 0
     AND (SELECT COUNT(*) FROM booking_reservation_intakes WHERE payment_hold_id IS NOT NULL) = 0
     AND (SELECT COUNT(*) FROM booking_reservations WHERE payment_hold_id IS NOT NULL) = 0
);

SET @booking_0011_rollback_reconciliation_cases = IF(@booking_0011_rollback_safe, 'DROP TABLE booking_payment_reconciliation_cases', 'DO 0');
PREPARE booking_0011_rollback_reconciliation_cases_stmt FROM @booking_0011_rollback_reconciliation_cases;
EXECUTE booking_0011_rollback_reconciliation_cases_stmt;
DEALLOCATE PREPARE booking_0011_rollback_reconciliation_cases_stmt;

SET @booking_0011_rollback_settlement_receipts = IF(@booking_0011_rollback_safe, 'DROP TABLE booking_payment_settlement_receipts', 'DO 0');
PREPARE booking_0011_rollback_settlement_receipts_stmt FROM @booking_0011_rollback_settlement_receipts;
EXECUTE booking_0011_rollback_settlement_receipts_stmt;
DEALLOCATE PREPARE booking_0011_rollback_settlement_receipts_stmt;

SET @booking_0011_rollback_schedule_items = IF(@booking_0011_rollback_safe, 'DROP TABLE booking_payment_schedule_items', 'DO 0');
PREPARE booking_0011_rollback_schedule_items_stmt FROM @booking_0011_rollback_schedule_items;
EXECUTE booking_0011_rollback_schedule_items_stmt;
DEALLOCATE PREPARE booking_0011_rollback_schedule_items_stmt;

SET @booking_0011_rollback_schedules = IF(@booking_0011_rollback_safe, 'DROP TABLE booking_payment_schedules', 'DO 0');
PREPARE booking_0011_rollback_schedules_stmt FROM @booking_0011_rollback_schedules;
EXECUTE booking_0011_rollback_schedules_stmt;
DEALLOCATE PREPARE booking_0011_rollback_schedules_stmt;

SET @booking_0011_rollback_intakes_links = IF(
  @booking_0011_rollback_safe,
  'ALTER TABLE booking_reservation_intakes DROP FOREIGN KEY booking_reservation_intakes_payment_hold_fk, DROP INDEX booking_reservation_intakes_payment_hold_unique, DROP INDEX booking_reservation_intakes_payment_hold_identity_unique, DROP INDEX booking_reservation_intakes_payment_hold_fk_idx',
  'DO 0'
);
PREPARE booking_0011_rollback_intakes_links_stmt FROM @booking_0011_rollback_intakes_links;
EXECUTE booking_0011_rollback_intakes_links_stmt;
DEALLOCATE PREPARE booking_0011_rollback_intakes_links_stmt;

SET @booking_0011_rollback_reservations_links = IF(
  @booking_0011_rollback_safe,
  'ALTER TABLE booking_reservations DROP FOREIGN KEY booking_reservations_payment_hold_fk, DROP INDEX booking_reservations_payment_hold_unique, DROP INDEX booking_reservations_payment_hold_fk_idx',
  'DO 0'
);
PREPARE booking_0011_rollback_reservations_links_stmt FROM @booking_0011_rollback_reservations_links;
EXECUTE booking_0011_rollback_reservations_links_stmt;
DEALLOCATE PREPARE booking_0011_rollback_reservations_links_stmt;

SET @booking_0011_rollback_intakes_column = IF(@booking_0011_rollback_safe, 'ALTER TABLE booking_reservation_intakes DROP COLUMN payment_hold_id', 'DO 0');
PREPARE booking_0011_rollback_intakes_column_stmt FROM @booking_0011_rollback_intakes_column;
EXECUTE booking_0011_rollback_intakes_column_stmt;
DEALLOCATE PREPARE booking_0011_rollback_intakes_column_stmt;

SET @booking_0011_rollback_reservations_column = IF(@booking_0011_rollback_safe, 'ALTER TABLE booking_reservations DROP COLUMN payment_hold_id', 'DO 0');
PREPARE booking_0011_rollback_reservations_column_stmt FROM @booking_0011_rollback_reservations_column;
EXECUTE booking_0011_rollback_reservations_column_stmt;
DEALLOCATE PREPARE booking_0011_rollback_reservations_column_stmt;

SET @booking_0011_rollback_holds = IF(@booking_0011_rollback_safe, 'DROP TABLE booking_payment_holds', 'DO 0');
PREPARE booking_0011_rollback_holds_stmt FROM @booking_0011_rollback_holds;
EXECUTE booking_0011_rollback_holds_stmt;
DEALLOCATE PREPARE booking_0011_rollback_holds_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_rollback_guard;
CREATE TEMPORARY TABLE carlinacms_0011_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0011_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_rollback_guard (violation) VALUES (IF(@booking_0011_rollback_safe, 0, 1));
DROP TEMPORARY TABLE carlinacms_0011_rollback_guard;
