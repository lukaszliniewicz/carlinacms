DROP TEMPORARY TABLE IF EXISTS crm_0004_rollback_guard;

CREATE TEMPORARY TABLE crm_0004_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT crm_0004_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;

/*
 * A failed/interrupted apply may leave any empty prefix of the owned tables.
 * Build the row probe only from tables that actually exist so this rollback
 * never references a missing table. The whitelist is fixed by this migration.
 */
SET @crm_0004_row_probe = (
  SELECT GROUP_CONCAT(
    CONCAT('SELECT EXISTS (SELECT 1 FROM `', table_name, '` LIMIT 1) AS has_rows')
    ORDER BY FIELD(
      table_name,
      'crm_party_privacy_action_blockers',
      'crm_party_privacy_action_fields',
      'crm_party_privacy_export_reviews',
      'crm_party_legal_hold_state',
      'crm_party_privacy_actions'
    )
    SEPARATOR ' UNION ALL '
  )
  FROM information_schema.tables
  WHERE table_schema = DATABASE()
    AND table_name IN (
      'crm_party_privacy_actions',
      'crm_party_privacy_action_blockers',
      'crm_party_privacy_action_fields',
      'crm_party_legal_hold_state',
      'crm_party_privacy_export_reviews'
    )
);
SET @crm_0004_row_probe = COALESCE(@crm_0004_row_probe, 'SELECT 0 AS has_rows');
SET @crm_0004_row_guard = CONCAT(
  'INSERT INTO crm_0004_rollback_guard (violation) ',
  'SELECT 1 FROM (', @crm_0004_row_probe, ') AS existing_owned ',
  'WHERE has_rows = 1 LIMIT 1'
);
PREPARE crm_0004_row_guard_stmt FROM @crm_0004_row_guard;
EXECUTE crm_0004_row_guard_stmt;
DEALLOCATE PREPARE crm_0004_row_guard_stmt;

DROP TEMPORARY TABLE crm_0004_rollback_guard;

DROP TABLE IF EXISTS crm_party_privacy_action_fields;
DROP TABLE IF EXISTS crm_party_privacy_action_blockers;
DROP TABLE IF EXISTS crm_party_privacy_export_reviews;
DROP TABLE IF EXISTS crm_party_legal_hold_state;
DROP TABLE IF EXISTS crm_party_privacy_actions;
