/* Cancellation completion is durable evidence; payment schedules and holds retain their v16 shape. */
SET @booking_0017_apply_1 = IF(LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_reservations
  ADD COLUMN cancelled_at DATETIME(6) NULL AFTER completed_at,
  DROP CONSTRAINT booking_reservations_state_ck,
  DROP CONSTRAINT booking_reservations_lifecycle_ck,
  ADD CONSTRAINT booking_reservations_state_ck CHECK (state IN (''confirmed'', ''checked-in'', ''completed'', ''cancelled'')),
  ADD CONSTRAINT booking_reservations_cancelled_domain_ck CHECK (cancelled_at IS NULL OR (cancelled_at >= ''1000-01-01 00:00:00'' AND cancelled_at <= ''9999-12-31 23:59:59.999999'')),
  ADD CONSTRAINT booking_reservations_lifecycle_ck CHECK ((state = ''confirmed'' AND checked_in_at IS NULL AND completed_at IS NULL AND cancelled_at IS NULL AND lock_version = 1 AND updated_at = created_at) OR (state = ''checked-in'' AND checked_in_at IS NOT NULL AND completed_at IS NULL AND cancelled_at IS NULL AND lock_version = 2 AND checked_in_at >= confirmed_at AND updated_at = checked_in_at) OR (state = ''completed'' AND checked_in_at IS NOT NULL AND completed_at IS NOT NULL AND cancelled_at IS NULL AND lock_version = 3 AND checked_in_at >= confirmed_at AND completed_at >= checked_in_at AND updated_at = completed_at) OR (state = ''cancelled'' AND checked_in_at IS NULL AND completed_at IS NULL AND cancelled_at IS NOT NULL AND lock_version = 2 AND cancelled_at >= confirmed_at AND updated_at = cancelled_at))',
  'ALTER TABLE booking_reservations
  ADD COLUMN cancelled_at DATETIME(6) NULL AFTER completed_at,
  DROP CHECK booking_reservations_state_ck,
  DROP CHECK booking_reservations_lifecycle_ck,
  ADD CONSTRAINT booking_reservations_state_ck CHECK (state IN (''confirmed'', ''checked-in'', ''completed'', ''cancelled'')),
  ADD CONSTRAINT booking_reservations_cancelled_domain_ck CHECK (cancelled_at IS NULL OR (cancelled_at >= ''1000-01-01 00:00:00'' AND cancelled_at <= ''9999-12-31 23:59:59.999999'')),
  ADD CONSTRAINT booking_reservations_lifecycle_ck CHECK ((state = ''confirmed'' AND checked_in_at IS NULL AND completed_at IS NULL AND cancelled_at IS NULL AND lock_version = 1 AND updated_at = created_at) OR (state = ''checked-in'' AND checked_in_at IS NOT NULL AND completed_at IS NULL AND cancelled_at IS NULL AND lock_version = 2 AND checked_in_at >= confirmed_at AND updated_at = checked_in_at) OR (state = ''completed'' AND checked_in_at IS NOT NULL AND completed_at IS NOT NULL AND cancelled_at IS NULL AND lock_version = 3 AND checked_in_at >= confirmed_at AND completed_at >= checked_in_at AND updated_at = completed_at) OR (state = ''cancelled'' AND checked_in_at IS NULL AND completed_at IS NULL AND cancelled_at IS NOT NULL AND lock_version = 2 AND cancelled_at >= confirmed_at AND updated_at = cancelled_at))'
);
PREPARE booking_0017_apply_stmt FROM @booking_0017_apply_1;
EXECUTE booking_0017_apply_stmt;
DEALLOCATE PREPARE booking_0017_apply_stmt;

SET @booking_0017_apply_2 = IF(LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_cancellation_requests
  ADD COLUMN completed_at DATETIME(6) NULL AFTER updated_at,
  ADD COLUMN financial_proof JSON NULL AFTER completed_at,
  ADD COLUMN financial_proof_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER financial_proof,
  DROP CONSTRAINT booking_cancellation_requests_state_ck,
  DROP CONSTRAINT booking_cancellation_requests_lifecycle_ck,
  DROP CONSTRAINT booking_cancellation_requests_timestamp_domain_ck,
  ADD CONSTRAINT booking_cancellation_requests_state_ck CHECK (state IN (''requested'', ''collection-stopped'', ''completed'')),
  ADD CONSTRAINT booking_cancellation_requests_financial_proof_ck CHECK ((financial_proof IS NULL OR (JSON_VALID(financial_proof) AND OCTET_LENGTH(CAST(financial_proof AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 32768)) AND (financial_proof_hash IS NULL OR financial_proof_hash REGEXP ''^[0-9a-f]{64}$'')),
  ADD CONSTRAINT booking_cancellation_requests_lifecycle_ck CHECK ((state = ''requested'' AND lock_version = 1 AND collection_stopped_at IS NULL AND completed_at IS NULL AND financial_proof IS NULL AND financial_proof_hash IS NULL AND updated_at = requested_at) OR (state = ''collection-stopped'' AND lock_version = 2 AND collection_stopped_at IS NOT NULL AND collection_stopped_at >= requested_at AND completed_at IS NULL AND financial_proof IS NULL AND financial_proof_hash IS NULL AND updated_at >= collection_stopped_at) OR (state = ''completed'' AND lock_version = 3 AND collection_stopped_at IS NOT NULL AND collection_stopped_at >= requested_at AND completed_at IS NOT NULL AND completed_at >= collection_stopped_at AND financial_proof IS NOT NULL AND financial_proof_hash IS NOT NULL AND updated_at = completed_at)),
  ADD CONSTRAINT booking_cancellation_requests_timestamp_domain_ck CHECK (requested_at >= ''1000-01-01 00:00:00.000000'' AND requested_at <= ''9999-12-31 23:59:59.999999'' AND updated_at >= ''1000-01-01 00:00:00.000000'' AND updated_at <= ''9999-12-31 23:59:59.999999'' AND (collection_stopped_at IS NULL OR (collection_stopped_at >= ''1000-01-01 00:00:00.000000'' AND collection_stopped_at <= ''9999-12-31 23:59:59.999999'')) AND (completed_at IS NULL OR (completed_at >= ''1000-01-01 00:00:00.000000'' AND completed_at <= ''9999-12-31 23:59:59.999999'')))',
  'ALTER TABLE booking_cancellation_requests
  ADD COLUMN completed_at DATETIME(6) NULL AFTER updated_at,
  ADD COLUMN financial_proof JSON NULL AFTER completed_at,
  ADD COLUMN financial_proof_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER financial_proof,
  DROP CHECK booking_cancellation_requests_state_ck,
  DROP CHECK booking_cancellation_requests_lifecycle_ck,
  DROP CHECK booking_cancellation_requests_timestamp_domain_ck,
  ADD CONSTRAINT booking_cancellation_requests_state_ck CHECK (state IN (''requested'', ''collection-stopped'', ''completed'')),
  ADD CONSTRAINT booking_cancellation_requests_financial_proof_ck CHECK ((financial_proof IS NULL OR (JSON_VALID(financial_proof) AND OCTET_LENGTH(CAST(financial_proof AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 32768)) AND (financial_proof_hash IS NULL OR financial_proof_hash REGEXP ''^[0-9a-f]{64}$'')),
  ADD CONSTRAINT booking_cancellation_requests_lifecycle_ck CHECK ((state = ''requested'' AND lock_version = 1 AND collection_stopped_at IS NULL AND completed_at IS NULL AND financial_proof IS NULL AND financial_proof_hash IS NULL AND updated_at = requested_at) OR (state = ''collection-stopped'' AND lock_version = 2 AND collection_stopped_at IS NOT NULL AND collection_stopped_at >= requested_at AND completed_at IS NULL AND financial_proof IS NULL AND financial_proof_hash IS NULL AND updated_at >= collection_stopped_at) OR (state = ''completed'' AND lock_version = 3 AND collection_stopped_at IS NOT NULL AND collection_stopped_at >= requested_at AND completed_at IS NOT NULL AND completed_at >= collection_stopped_at AND financial_proof IS NOT NULL AND financial_proof_hash IS NOT NULL AND updated_at = completed_at)),
  ADD CONSTRAINT booking_cancellation_requests_timestamp_domain_ck CHECK (requested_at >= ''1000-01-01 00:00:00.000000'' AND requested_at <= ''9999-12-31 23:59:59.999999'' AND updated_at >= ''1000-01-01 00:00:00.000000'' AND updated_at <= ''9999-12-31 23:59:59.999999'' AND (collection_stopped_at IS NULL OR (collection_stopped_at >= ''1000-01-01 00:00:00.000000'' AND collection_stopped_at <= ''9999-12-31 23:59:59.999999'')) AND (completed_at IS NULL OR (completed_at >= ''1000-01-01 00:00:00.000000'' AND completed_at <= ''9999-12-31 23:59:59.999999'')))'
);
PREPARE booking_0017_apply_stmt FROM @booking_0017_apply_2;
EXECUTE booking_0017_apply_stmt;
DEALLOCATE PREPARE booking_0017_apply_stmt;
