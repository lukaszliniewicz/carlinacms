/* Expand only the named reservation-policy snapshot CHECK for security-deposit snapshots. */
SET @booking_0020_drop_check = IF(
  LOWER(CONCAT(@@version, ' ', @@version_comment)) LIKE '%mariadb%',
  'DROP CONSTRAINT',
  'DROP CHECK'
);
SET @booking_0020_ddl = CONCAT(
  'ALTER TABLE booking_reservation_policies ',
  @booking_0020_drop_check,
  ' booking_reservation_policies_snapshot_version_ck, ',
  'ADD CONSTRAINT booking_reservation_policies_snapshot_version_ck ',
  'CHECK (snapshot_version IN (''booking-reservation-policy-v1'', ''booking-reservation-policy-v2''))'
);
PREPARE booking_0020_stmt FROM @booking_0020_ddl;
EXECUTE booking_0020_stmt;
DEALLOCATE PREPARE booking_0020_stmt;
