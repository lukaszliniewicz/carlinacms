DROP TEMPORARY TABLE IF EXISTS crm_0005_rollback_guard;

CREATE TEMPORARY TABLE crm_0005_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT crm_0005_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;

SET @crm_0005_has_family_column = (
  SELECT COUNT(*)
    FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND table_name = 'crm_party_privacy_actions'
     AND column_name = 'family_commitment'
);
SET @crm_0005_row_probe = IF(
  @crm_0005_has_family_column = 1,
  'SELECT EXISTS (SELECT 1 FROM `crm_party_privacy_actions` LIMIT 1) AS has_rows',
  'SELECT 0 AS has_rows'
);
SET @crm_0005_row_guard = CONCAT(
  'INSERT INTO crm_0005_rollback_guard (violation) ',
  'SELECT 1 FROM (', @crm_0005_row_probe, ') AS current_actions ',
  'WHERE has_rows = 1 LIMIT 1'
);
PREPARE crm_0005_row_guard_stmt FROM @crm_0005_row_guard;
EXECUTE crm_0005_row_guard_stmt;
DEALLOCATE PREPARE crm_0005_row_guard_stmt;

DROP TEMPORARY TABLE crm_0005_rollback_guard;

SET @crm_0005_drop_check = IF(
  @crm_0005_has_family_column = 1
  AND (SELECT COUNT(*) FROM information_schema.check_constraints
       WHERE constraint_schema = DATABASE()
         AND constraint_name = 'crm_privacy_actions_family_commitment_ck') = 1,
  'ALTER TABLE crm_party_privacy_actions DROP CONSTRAINT crm_privacy_actions_family_commitment_ck',
  'SELECT 1'
);
PREPARE crm_0005_drop_check_stmt FROM @crm_0005_drop_check;
EXECUTE crm_0005_drop_check_stmt;
DEALLOCATE PREPARE crm_0005_drop_check_stmt;

SET @crm_0005_drop_column = IF(
  @crm_0005_has_family_column = 1,
  'ALTER TABLE crm_party_privacy_actions DROP COLUMN family_commitment',
  'SELECT 1'
);
PREPARE crm_0005_drop_column_stmt FROM @crm_0005_drop_column;
EXECUTE crm_0005_drop_column_stmt;
DEALLOCATE PREPARE crm_0005_drop_column_stmt;
