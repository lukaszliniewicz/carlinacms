/* One locked snapshot governs every destructive v13 rollback statement. */
LOCK TABLES booking_availability_blocks WRITE;
SET @booking_0013_rollback_safe = (
  SELECT COUNT(*)
  FROM booking_availability_blocks
  WHERE source_revision <> 0
     OR source_evidence_hash IS NOT NULL
     OR source_observed_at IS NOT NULL
     OR CHAR_LENGTH(source_key) > 191
) = 0;
SET @booking_0013_rollback_drop_check = IF(
  @booking_0013_rollback_safe,
  IF(
    LOWER(@@version_comment) LIKE '%mariadb%',
    'ALTER TABLE booking_availability_blocks DROP CONSTRAINT booking_blocks_source_evidence_ck',
    'ALTER TABLE booking_availability_blocks DROP CHECK booking_blocks_source_evidence_ck'
  ),
  'DO 0'
);
PREPARE booking_0013_rollback_drop_check_stmt FROM @booking_0013_rollback_drop_check;
EXECUTE booking_0013_rollback_drop_check_stmt;
DEALLOCATE PREPARE booking_0013_rollback_drop_check_stmt;
SET @booking_0013_rollback_drop_columns = IF(
  @booking_0013_rollback_safe,
  'ALTER TABLE booking_availability_blocks DROP COLUMN source_observed_at, DROP COLUMN source_evidence_hash, DROP COLUMN source_revision',
  'DO 0'
);
PREPARE booking_0013_rollback_drop_columns_stmt FROM @booking_0013_rollback_drop_columns;
EXECUTE booking_0013_rollback_drop_columns_stmt;
DEALLOCATE PREPARE booking_0013_rollback_drop_columns_stmt;
SET @booking_0013_rollback_restore_source_key = IF(
  @booking_0013_rollback_safe,
  'ALTER TABLE booking_availability_blocks MODIFY COLUMN source_key VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL',
  'DO 0'
);
PREPARE booking_0013_rollback_restore_source_key_stmt FROM @booking_0013_rollback_restore_source_key;
EXECUTE booking_0013_rollback_restore_source_key_stmt;
DEALLOCATE PREPARE booking_0013_rollback_restore_source_key_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0013_rollback_guard;
CREATE TEMPORARY TABLE carlinacms_0013_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0013_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0013_rollback_guard (violation)
VALUES (IF(@booking_0013_rollback_safe, 0, 1));
DROP TEMPORARY TABLE carlinacms_0013_rollback_guard;
