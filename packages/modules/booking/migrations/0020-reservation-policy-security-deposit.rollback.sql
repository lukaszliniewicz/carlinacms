/* Restore v1 only when neither policy nor nested quote history contains v2. */
SET @booking_0020_drop_check = IF(
  LOWER(CONCAT(@@version, ' ', @@version_comment)) LIKE '%mariadb%',
  'DROP CONSTRAINT',
  'DROP CHECK'
);
LOCK TABLES booking_reservation_policies WRITE, booking_quotes READ;
SET @booking_0020_rollback_safe = (
  SELECT NOT EXISTS (
    SELECT 1 FROM booking_reservation_policies
    WHERE snapshot_version <> 'booking-reservation-policy-v1'
  )
  AND NOT EXISTS (
    SELECT 1 FROM booking_quotes
    WHERE JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.reservationPolicy.snapshotVersion')) =
      'booking-reservation-policy-v2'
  )
);
SET @booking_0020_rollback_ddl = IF(
  @booking_0020_rollback_safe,
  CONCAT(
    'ALTER TABLE booking_reservation_policies ',
    @booking_0020_drop_check,
    ' booking_reservation_policies_snapshot_version_ck, ',
    'ADD CONSTRAINT booking_reservation_policies_snapshot_version_ck ',
    'CHECK (snapshot_version = ''booking-reservation-policy-v1'')'
  ),
  'DO 0'
);
PREPARE booking_0020_rollback_stmt FROM @booking_0020_rollback_ddl;
EXECUTE booking_0020_rollback_stmt;
DEALLOCATE PREPARE booking_0020_rollback_stmt;
UNLOCK TABLES;
DROP TEMPORARY TABLE IF EXISTS booking_0020_rollback_guard;
CREATE TEMPORARY TABLE booking_0020_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0020_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0020_rollback_guard (violation)
SELECT IF(@booking_0020_rollback_safe, 0, 1);
DROP TEMPORARY TABLE booking_0020_rollback_guard;
