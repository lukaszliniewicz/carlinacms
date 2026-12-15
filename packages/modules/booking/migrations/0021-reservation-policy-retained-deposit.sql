/* Add bounded nullable cancellation resolution and extend the named policy snapshot CHECK. */
ALTER TABLE booking_cancellation_requests
  ADD COLUMN resolution JSON NULL AFTER financial_proof_hash,
  ADD CONSTRAINT booking_cancellation_requests_resolution_ck
    CHECK (resolution IS NULL OR (JSON_VALID(resolution) AND OCTET_LENGTH(CAST(resolution AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 1024));

SET @booking_0021_drop_check = IF(
  LOWER(CONCAT(@@version, ' ', @@version_comment)) LIKE '%mariadb%',
  'DROP CONSTRAINT',
  'DROP CHECK'
);
SET @booking_0021_ddl = CONCAT(
  'ALTER TABLE booking_reservation_policies ',
  @booking_0021_drop_check,
  ' booking_reservation_policies_snapshot_version_ck, ',
  'ADD CONSTRAINT booking_reservation_policies_snapshot_version_ck ',
  'CHECK (snapshot_version IN (''booking-reservation-policy-v1'', ''booking-reservation-policy-v2'', ''booking-reservation-policy-v3''))'
);
PREPARE booking_0021_stmt FROM @booking_0021_ddl;
EXECUTE booking_0021_stmt;
DEALLOCATE PREPARE booking_0021_stmt;
