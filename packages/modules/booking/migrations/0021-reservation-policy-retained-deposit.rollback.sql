/* Restore v1/v2 and remove resolution only when no new history is present. */
SET @booking_0021_drop_check = IF(
  LOWER(CONCAT(@@version, ' ', @@version_comment)) LIKE '%mariadb%',
  'DROP CONSTRAINT',
  'DROP CHECK'
);
LOCK TABLES booking_reservation_policies WRITE, booking_quotes READ, booking_cancellation_requests WRITE;
SET @booking_0021_rollback_safe = (
  SELECT NOT EXISTS (
    SELECT 1 FROM booking_reservation_policies
    WHERE snapshot_version NOT IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2')
  )
  AND NOT EXISTS (
    SELECT 1 FROM booking_quotes
    WHERE JSON_EXTRACT(snapshot, '$.reservationPolicy.snapshotVersion') IS NOT NULL
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(snapshot, '$.reservationPolicy.snapshotVersion')), '')
        NOT IN ('booking-reservation-policy-v1', 'booking-reservation-policy-v2')
  )
  AND NOT EXISTS (
    SELECT 1 FROM booking_cancellation_requests
    WHERE resolution IS NOT NULL
  )
);
SET @booking_0021_policy_rollback_ddl = IF(
  @booking_0021_rollback_safe,
  CONCAT(
    'ALTER TABLE booking_reservation_policies ',
    @booking_0021_drop_check,
    ' booking_reservation_policies_snapshot_version_ck, ',
    'ADD CONSTRAINT booking_reservation_policies_snapshot_version_ck ',
    'CHECK (snapshot_version IN (''booking-reservation-policy-v1'', ''booking-reservation-policy-v2''))'
  ),
  'DO 0'
);
PREPARE booking_0021_policy_rollback_stmt FROM @booking_0021_policy_rollback_ddl;
EXECUTE booking_0021_policy_rollback_stmt;
DEALLOCATE PREPARE booking_0021_policy_rollback_stmt;
SET @booking_0021_resolution_rollback_ddl = IF(
  @booking_0021_rollback_safe,
  CONCAT(
    'ALTER TABLE booking_cancellation_requests ',
    @booking_0021_drop_check,
    ' booking_cancellation_requests_resolution_ck, DROP COLUMN resolution'
  ),
  'DO 0'
);
PREPARE booking_0021_resolution_rollback_stmt FROM @booking_0021_resolution_rollback_ddl;
EXECUTE booking_0021_resolution_rollback_stmt;
DEALLOCATE PREPARE booking_0021_resolution_rollback_stmt;
UNLOCK TABLES;
DROP TEMPORARY TABLE IF EXISTS booking_0021_rollback_guard;
CREATE TEMPORARY TABLE booking_0021_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0021_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0021_rollback_guard (violation)
SELECT IF(@booking_0021_rollback_safe, 0, 1);
DROP TEMPORARY TABLE booking_0021_rollback_guard;
