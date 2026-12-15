/* Booking v14: allow payment schedules to persist the immutable v2 snapshot.
 * Effective CHECK contract: CHECK (snapshot_version IN ('booking-payment-schedule-v1', 'booking-payment-schedule-v2')). */
SET @booking_0014_snapshot_version_alter = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_payment_schedules DROP CONSTRAINT booking_payment_schedules_snapshot_version_ck, ADD CONSTRAINT booking_payment_schedules_snapshot_version_ck CHECK (snapshot_version IN (''booking-payment-schedule-v1'', ''booking-payment-schedule-v2''))',
  'ALTER TABLE booking_payment_schedules DROP CHECK booking_payment_schedules_snapshot_version_ck, ADD CONSTRAINT booking_payment_schedules_snapshot_version_ck CHECK (snapshot_version IN (''booking-payment-schedule-v1'', ''booking-payment-schedule-v2''))'
);
PREPARE booking_0014_snapshot_version_stmt FROM @booking_0014_snapshot_version_alter;
EXECUTE booking_0014_snapshot_version_stmt;
DEALLOCATE PREPARE booking_0014_snapshot_version_stmt;
