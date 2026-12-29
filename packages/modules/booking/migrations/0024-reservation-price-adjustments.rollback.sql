/* Never discard confirmed reservation adjustments or schedule amounts. Application writers must remain fenced. */
SET @booking_0024_drop_check = IF(
  LOWER(CONCAT(@@version, ' ', @@version_comment)) LIKE '%mariadb%',
  'DROP CONSTRAINT', 'DROP CHECK'
);
LOCK TABLES booking_reservation_adjustments WRITE, booking_payment_schedule_items WRITE;
SET @booking_0024_rollback_safe = (
  SELECT NOT EXISTS (SELECT 1 FROM booking_reservation_adjustments)
  AND NOT EXISTS (
    SELECT 1 FROM booking_payment_schedule_items WHERE adjusted_minor <> 0
  )
);
SET @booking_0024_rollback_table_ddl = IF(
  @booking_0024_rollback_safe,
  'DROP TABLE booking_reservation_adjustments',
  'DO 0'
);
PREPARE booking_0024_rollback_table_stmt FROM @booking_0024_rollback_table_ddl;
EXECUTE booking_0024_rollback_table_stmt;
DEALLOCATE PREPARE booking_0024_rollback_table_stmt;
SET @booking_0024_rollback_ddl = IF(@booking_0024_rollback_safe, CONCAT(
  'ALTER TABLE booking_payment_schedule_items ', @booking_0024_drop_check,
  ' booking_payment_schedule_items_adjusted_ck, DROP COLUMN adjusted_minor'
), 'DO 0');
PREPARE booking_0024_rollback_stmt FROM @booking_0024_rollback_ddl;
EXECUTE booking_0024_rollback_stmt;
DEALLOCATE PREPARE booking_0024_rollback_stmt;
UNLOCK TABLES;
DROP TEMPORARY TABLE IF EXISTS booking_0024_rollback_guard;
CREATE TEMPORARY TABLE booking_0024_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0024_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0024_rollback_guard (violation)
SELECT IF(@booking_0024_rollback_safe, 0, 1);
DROP TEMPORARY TABLE booking_0024_rollback_guard;
