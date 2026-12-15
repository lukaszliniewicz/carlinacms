/* Guarded rollback: retain the v14 CHECK and every v2 schedule row unless
 * the locked schedule snapshot proves that reverting is safe. */
LOCK TABLES booking_payment_schedules WRITE;

SET @booking_0014_rollback_check_exact = (
  SELECT COUNT(*)
  FROM information_schema.check_constraints AS cc
  JOIN information_schema.table_constraints AS tc
    ON tc.constraint_schema = cc.constraint_schema
   AND tc.constraint_name = cc.constraint_name
   AND tc.constraint_type = 'CHECK'
  WHERE cc.constraint_schema = DATABASE()
    AND tc.table_name = 'booking_payment_schedules'
    AND cc.constraint_name = 'booking_payment_schedules_snapshot_version_ck'
    AND LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''),
      '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), ''))
      IN (
        'snapshot_versionin(''booking-payment-schedule-v1'',''booking-payment-schedule-v2'')',
        '(snapshot_versionin(''booking-payment-schedule-v1'',''booking-payment-schedule-v2''))'
      )
) = 1;

SET @booking_0014_rollback_v2_rows = 1;
SET @booking_0014_rollback_data_guard = IF(
  @booking_0014_rollback_check_exact = 1,
  'SELECT COUNT(*) INTO @booking_0014_rollback_v2_rows FROM booking_payment_schedules WHERE snapshot_version = ''booking-payment-schedule-v2''',
  'SET @booking_0014_rollback_v2_rows = 1'
);
PREPARE booking_0014_rollback_data_guard_stmt FROM @booking_0014_rollback_data_guard;
EXECUTE booking_0014_rollback_data_guard_stmt;
DEALLOCATE PREPARE booking_0014_rollback_data_guard_stmt;

SET @booking_0014_rollback_safe = (
  @booking_0014_rollback_check_exact = 1
  AND @booking_0014_rollback_v2_rows = 0
);
SET @booking_0014_rollback_alter = IF(
  @booking_0014_rollback_safe,
  IF(
    LOWER(@@version_comment) LIKE '%mariadb%',
    'ALTER TABLE booking_payment_schedules DROP CONSTRAINT booking_payment_schedules_snapshot_version_ck, ADD CONSTRAINT booking_payment_schedules_snapshot_version_ck CHECK (snapshot_version = ''booking-payment-schedule-v1'')',
    'ALTER TABLE booking_payment_schedules DROP CHECK booking_payment_schedules_snapshot_version_ck, ADD CONSTRAINT booking_payment_schedules_snapshot_version_ck CHECK (snapshot_version = ''booking-payment-schedule-v1'')'
  ),
  'DO 0'
);
PREPARE booking_0014_rollback_alter_stmt FROM @booking_0014_rollback_alter;
EXECUTE booking_0014_rollback_alter_stmt;
DEALLOCATE PREPARE booking_0014_rollback_alter_stmt;

UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS booking_0014_rollback_guard;
CREATE TEMPORARY TABLE booking_0014_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0014_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0014_rollback_guard (violation)
VALUES (IF(@booking_0014_rollback_safe, 0, 1));
DROP TEMPORARY TABLE booking_0014_rollback_guard;
