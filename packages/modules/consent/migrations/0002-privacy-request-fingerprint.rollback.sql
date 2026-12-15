DROP TEMPORARY TABLE IF EXISTS consent_0002_rollback_guard;

CREATE TEMPORARY TABLE consent_0002_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT consent_0002_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;

SET @consent_0002_has_request_hash = (
  SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'consent_privacy_actions'
     AND column_name = 'request_hash'
);
SET @consent_0002_row_probe = IF(
  @consent_0002_has_request_hash = 1,
  'SELECT EXISTS (SELECT 1 FROM consent_privacy_actions LIMIT 1) AS has_rows',
  'SELECT 0 AS has_rows'
);
SET @consent_0002_row_guard = CONCAT(
  'INSERT INTO consent_0002_rollback_guard (violation) SELECT 1 FROM (',
  @consent_0002_row_probe,
  ') AS current_actions WHERE has_rows = 1 LIMIT 1'
);
PREPARE consent_0002_row_guard_stmt FROM @consent_0002_row_guard;
EXECUTE consent_0002_row_guard_stmt;
DEALLOCATE PREPARE consent_0002_row_guard_stmt;
DROP TEMPORARY TABLE consent_0002_rollback_guard;

SET @consent_0002_drop_check = IF(
  @consent_0002_has_request_hash = 1
  AND (SELECT COUNT(*) FROM information_schema.check_constraints
       WHERE constraint_schema = DATABASE()
         AND constraint_name = 'consent_privacy_actions_request_hash_ck') = 1,
  'ALTER TABLE consent_privacy_actions DROP CONSTRAINT consent_privacy_actions_request_hash_ck',
  'SELECT 1'
);
PREPARE consent_0002_drop_check_stmt FROM @consent_0002_drop_check;
EXECUTE consent_0002_drop_check_stmt;
DEALLOCATE PREPARE consent_0002_drop_check_stmt;

SET @consent_0002_drop_column = IF(
  @consent_0002_has_request_hash = 1,
  'ALTER TABLE consent_privacy_actions DROP COLUMN request_hash',
  'SELECT 1'
);
PREPARE consent_0002_drop_column_stmt FROM @consent_0002_drop_column;
EXECUTE consent_0002_drop_column_stmt;
DEALLOCATE PREPARE consent_0002_drop_column_stmt;
