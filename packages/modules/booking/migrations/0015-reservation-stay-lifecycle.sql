/* Keep v14 reservation rows intact while installing the strict v15 lifecycle. */
SET @booking_0015_apply = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_reservations
    ADD COLUMN checked_in_at DATETIME(6) NULL AFTER updated_at,
    ADD COLUMN completed_at DATETIME(6) NULL AFTER checked_in_at,
    ADD INDEX booking_reservations_created_id_idx (created_at, id),
    ADD INDEX booking_reservations_resource_created_id_idx (resource_id, created_at, id),
    DROP CONSTRAINT booking_reservations_state_ck,
    DROP CONSTRAINT booking_reservations_timestamp_order_ck,
    DROP CONSTRAINT booking_reservations_lock_ck,
    ADD CONSTRAINT booking_reservations_state_ck CHECK (state IN (''confirmed'', ''checked-in'', ''completed'')),
    ADD CONSTRAINT booking_reservations_timestamp_order_ck CHECK (confirmed_at = created_at AND updated_at >= created_at),
    ADD CONSTRAINT booking_reservations_lock_ck CHECK (lock_version >= 1),
    ADD CONSTRAINT booking_reservations_checked_in_domain_ck CHECK (checked_in_at IS NULL OR (checked_in_at >= ''1000-01-01 00:00:00'' AND checked_in_at <= ''9999-12-31 23:59:59.999999'')),
    ADD CONSTRAINT booking_reservations_completed_domain_ck CHECK (completed_at IS NULL OR (completed_at >= ''1000-01-01 00:00:00'' AND completed_at <= ''9999-12-31 23:59:59.999999'')),
    ADD CONSTRAINT booking_reservations_lifecycle_ck CHECK ((state = ''confirmed'' AND checked_in_at IS NULL AND completed_at IS NULL AND lock_version = 1 AND updated_at = created_at) OR (state = ''checked-in'' AND checked_in_at IS NOT NULL AND completed_at IS NULL AND lock_version = 2 AND checked_in_at >= confirmed_at AND updated_at = checked_in_at) OR (state = ''completed'' AND checked_in_at IS NOT NULL AND completed_at IS NOT NULL AND lock_version = 3 AND checked_in_at >= confirmed_at AND completed_at >= checked_in_at AND updated_at = completed_at))',
  'ALTER TABLE booking_reservations
    ADD COLUMN checked_in_at DATETIME(6) NULL AFTER updated_at,
    ADD COLUMN completed_at DATETIME(6) NULL AFTER checked_in_at,
    ADD INDEX booking_reservations_created_id_idx (created_at, id),
    ADD INDEX booking_reservations_resource_created_id_idx (resource_id, created_at, id),
    DROP CHECK booking_reservations_state_ck,
    DROP CHECK booking_reservations_timestamp_order_ck,
    DROP CHECK booking_reservations_lock_ck,
    ADD CONSTRAINT booking_reservations_state_ck CHECK (state IN (''confirmed'', ''checked-in'', ''completed'')),
    ADD CONSTRAINT booking_reservations_timestamp_order_ck CHECK (confirmed_at = created_at AND updated_at >= created_at),
    ADD CONSTRAINT booking_reservations_lock_ck CHECK (lock_version >= 1),
    ADD CONSTRAINT booking_reservations_checked_in_domain_ck CHECK (checked_in_at IS NULL OR (checked_in_at >= ''1000-01-01 00:00:00'' AND checked_in_at <= ''9999-12-31 23:59:59.999999'')),
    ADD CONSTRAINT booking_reservations_completed_domain_ck CHECK (completed_at IS NULL OR (completed_at >= ''1000-01-01 00:00:00'' AND completed_at <= ''9999-12-31 23:59:59.999999'')),
    ADD CONSTRAINT booking_reservations_lifecycle_ck CHECK ((state = ''confirmed'' AND checked_in_at IS NULL AND completed_at IS NULL AND lock_version = 1 AND updated_at = created_at) OR (state = ''checked-in'' AND checked_in_at IS NOT NULL AND completed_at IS NULL AND lock_version = 2 AND checked_in_at >= confirmed_at AND updated_at = checked_in_at) OR (state = ''completed'' AND checked_in_at IS NOT NULL AND completed_at IS NOT NULL AND lock_version = 3 AND checked_in_at >= confirmed_at AND completed_at >= checked_in_at AND updated_at = completed_at))'
);
PREPARE booking_0015_apply_stmt FROM @booking_0015_apply;
EXECUTE booking_0015_apply_stmt;
DEALLOCATE PREPARE booking_0015_apply_stmt;
