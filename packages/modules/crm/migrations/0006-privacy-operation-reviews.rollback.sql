/*
 * Rollback is evidence-preserving. It refuses any row in the new operation
 * ledger, but it preserves rows in the exact legacy or retired table. Both
 * table handoffs use reserved names: the apply-side old-table handoff and the
 * rollback-side new-table handoff. The new table is renamed before probing so
 * writes that committed while RENAME waited remain visible in the retired
 * name, while later writers cannot reach the canonical name.
 *
 * Ambiguous canonical/retired pairs and malformed tables fail closed before
 * any destructive operation. If a post-rename guard fails, the new table is
 * renamed back before the deliberate failure. Only an exact empty
 * rollback-retired table may be dropped.
 */
SET @crm_0006_old_exists = (
  SELECT COUNT(*)
    FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'crm_party_privacy_export_reviews'
);
SET @crm_0006_retired_exists = (
  SELECT COUNT(*)
    FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'crm_party_privacy_export_reviews__0006_retired'
);
SET @crm_0006_new_exists = (
  SELECT COUNT(*)
    FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'crm_party_privacy_operation_reviews'
);
SET @crm_0006_new_retired_exists = (
  SELECT COUNT(*)
    FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'crm_party_privacy_operation_reviews__0006_rollback_retired'
);

/* Reject ambiguous handoff pairs before any rename or probe mutation. */
DROP TEMPORARY TABLE IF EXISTS crm_0006_initial_rollback_guard;
CREATE TEMPORARY TABLE crm_0006_initial_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT crm_0006_initial_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO crm_0006_initial_rollback_guard (violation)
VALUES (IF(
  (@crm_0006_old_exists = 1 AND @crm_0006_retired_exists = 1)
  OR (@crm_0006_new_exists = 1 AND @crm_0006_new_retired_exists = 1),
  1,
  0
));
DROP TEMPORARY TABLE crm_0006_initial_rollback_guard;

/* A canonical new table must enter the controlled rollback handoff first. */
SET @crm_0006_move_new_to_retired = IF(
  @crm_0006_new_exists = 1 AND @crm_0006_new_retired_exists = 0,
  'RENAME TABLE crm_party_privacy_operation_reviews TO crm_party_privacy_operation_reviews__0006_rollback_retired',
  'SELECT 1'
);
PREPARE crm_0006_move_new_to_retired_stmt FROM @crm_0006_move_new_to_retired;
EXECUTE crm_0006_move_new_to_retired_stmt;
DEALLOCATE PREPARE crm_0006_move_new_to_retired_stmt;

SET @crm_0006_new_name = IF(
  @crm_0006_new_exists = 1 OR @crm_0006_new_retired_exists = 1,
  'crm_party_privacy_operation_reviews__0006_rollback_retired',
  ''
);
SET @crm_0006_legacy_name = IF(
  @crm_0006_old_exists = 1,
  'crm_party_privacy_export_reviews',
  IF(@crm_0006_retired_exists = 1, 'crm_party_privacy_export_reviews__0006_retired', '')
);

SET @crm_0006_legacy_rows = 0;
SET @crm_0006_legacy_row_probe = IF(
  @crm_0006_legacy_name <> '',
  IF(
    @crm_0006_old_exists = 1,
    'SELECT COUNT(*) INTO @crm_0006_legacy_rows FROM crm_party_privacy_export_reviews',
    'SELECT COUNT(*) INTO @crm_0006_legacy_rows FROM crm_party_privacy_export_reviews__0006_retired'
  ),
  'SELECT 0 INTO @crm_0006_legacy_rows'
);
PREPARE crm_0006_legacy_row_probe_stmt FROM @crm_0006_legacy_row_probe;
EXECUTE crm_0006_legacy_row_probe_stmt;
DEALLOCATE PREPARE crm_0006_legacy_row_probe_stmt;

SET @crm_0006_new_rows = 0;
SET @crm_0006_new_row_probe = IF(
  @crm_0006_new_name <> '',
  'SELECT COUNT(*) INTO @crm_0006_new_rows FROM crm_party_privacy_operation_reviews__0006_rollback_retired',
  'SELECT 0 INTO @crm_0006_new_rows'
);
PREPARE crm_0006_new_row_probe_stmt FROM @crm_0006_new_row_probe;
EXECUTE crm_0006_new_row_probe_stmt;
DEALLOCATE PREPARE crm_0006_new_row_probe_stmt;

SET @crm_0006_legacy_contract = (
  SELECT CASE WHEN
    legacy_table_contract = 1
    AND legacy_table_engine_contract = 1
    AND legacy_columns = 11
    AND legacy_column_contract = 11
    AND legacy_indexes_contract = 'crm_privacy_export_reviews_expiry_idx=1:expires_at|crm_privacy_export_reviews_expiry_idx=1:consumed_at|crm_privacy_export_reviews_party_created_idx=1:party_id|crm_privacy_export_reviews_party_created_idx=1:created_at|crm_privacy_export_reviews_party_created_idx=1:id|crm_privacy_export_reviews_request_id_unique=0:request_id|crm_privacy_export_reviews_token_hash_unique=0:token_hash|PRIMARY=0:id'
    AND legacy_foreign_key_contract = 'crm_party_privacy_export_reviews_party_fk:crm_party_privacy_export_reviews.party_id>crm_parties.id:RESTRICT:RESTRICT'
    AND legacy_binary_identifier_contract = 4
    AND legacy_check_count = 9
    AND legacy_checks_contract = 'crm_privacy_export_reviews_actor_nonblank_ck=char_length(trim(actor_id))>0|crm_privacy_export_reviews_audit_nonblank_ck=char_length(trim(audit_correlation_id))>0|crm_privacy_export_reviews_consumed_ck=consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at|crm_privacy_export_reviews_expiry_ck=expires_at>created_at|crm_privacy_export_reviews_family_hash_ck=family_hashregexp''^[0-9a-f]{64}$''|crm_privacy_export_reviews_id_nonblank_ck=char_length(trim(id))>0|crm_privacy_export_reviews_request_id_nonblank_ck=char_length(trim(request_id))>0|crm_privacy_export_reviews_subject_version_ck=subject_version>0|crm_privacy_export_reviews_token_hash_ck=token_hashregexp''^[0-9a-f]{64}$'''
  THEN 1 ELSE 0 END
  FROM (
    SELECT
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = @crm_0006_legacy_name) AS legacy_table_contract,
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = @crm_0006_legacy_name
          AND UPPER(engine) = 'INNODB') AS legacy_table_engine_contract,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = @crm_0006_legacy_name) AS legacy_columns,
      (SELECT SUM(
        (column_name = 'id' AND ordinal_position = 1 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'token_hash' AND ordinal_position = 2 AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'request_id' AND ordinal_position = 3 AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'party_id' AND ordinal_position = 4 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'subject_version' AND ordinal_position = 5 AND data_type = 'int' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'family_hash' AND ordinal_position = 6 AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'actor_id' AND ordinal_position = 7 AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'audit_correlation_id' AND ordinal_position = 8 AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'expires_at' AND ordinal_position = 9 AND column_type = 'datetime' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'consumed_at' AND ordinal_position = 10 AND column_type = 'datetime' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'created_at' AND ordinal_position = 11 AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      ) FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = @crm_0006_legacy_name) AS legacy_column_contract,
      (SELECT GROUP_CONCAT(CONCAT(s.index_name, '=', s.non_unique, ':', s.column_name)
          ORDER BY s.index_name, s.seq_in_index SEPARATOR '|')
         FROM information_schema.statistics AS s
        WHERE s.table_schema = DATABASE()
          AND s.table_name = @crm_0006_legacy_name) AS legacy_indexes_contract,
      (SELECT GROUP_CONCAT(CONCAT(rc.constraint_name, ':', REPLACE(kcu.table_name, 'crm_party_privacy_export_reviews__0006_retired', 'crm_party_privacy_export_reviews'), '.', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule)
          ORDER BY rc.constraint_name SEPARATOR '|')
         FROM information_schema.referential_constraints AS rc
         JOIN information_schema.key_column_usage AS kcu
           ON kcu.constraint_schema = rc.constraint_schema
          AND kcu.constraint_name = rc.constraint_name
          AND kcu.table_name = rc.table_name
        WHERE rc.constraint_schema = DATABASE()
          AND rc.table_name = @crm_0006_legacy_name) AS legacy_foreign_key_contract,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = @crm_0006_legacy_name
          AND column_name IN ('token_hash', 'request_id', 'family_hash', 'audit_correlation_id')
          AND character_set_name = 'utf8mb4'
          AND collation_name = 'utf8mb4_bin') AS legacy_binary_identifier_contract,
      (SELECT COUNT(*) FROM information_schema.table_constraints
        WHERE constraint_schema = DATABASE()
          AND table_name = @crm_0006_legacy_name
          AND constraint_type = 'CHECK') AS legacy_check_count,
      (WITH raw_checks AS (
        SELECT
          tc.constraint_name,
          LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')) AS compact_clause
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.check_constraints AS cc
          ON cc.constraint_schema = tc.constraint_schema
         AND cc.constraint_name = tc.constraint_name
        WHERE tc.constraint_schema = DATABASE()
          AND tc.constraint_type = 'CHECK'
          AND tc.table_name = @crm_0006_legacy_name
      ), base_checks AS (
        SELECT
          constraint_name,
          CASE WHEN LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'
            THEN SUBSTRING(compact_clause, 2, CHAR_LENGTH(compact_clause) - 2)
            ELSE compact_clause
          END AS compact_clause
        FROM raw_checks
      ), canonical_checks AS (
        SELECT
          constraint_name,
          CASE constraint_name
            WHEN 'crm_privacy_export_reviews_family_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(family_hash,''^[0-9a-f]{64}$'')', 'family_hashregexp''^[0-9a-f]{64}$''')
            WHEN 'crm_privacy_export_reviews_token_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(token_hash,''^[0-9a-f]{64}$'')', 'token_hashregexp''^[0-9a-f]{64}$''')
            WHEN 'crm_privacy_export_reviews_consumed_ck' THEN REPLACE(compact_clause, '(consumed_atisnull)or((consumed_at>=created_at)and(consumed_at<=expires_at))', 'consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at')
            ELSE compact_clause
          END AS normalized_clause
        FROM base_checks
      )
      SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause)
          ORDER BY BINARY constraint_name SEPARATOR '|')
        FROM canonical_checks) AS legacy_checks_contract
  ) AS measured_contract
);

SET @crm_0006_new_contract = (
  SELECT CASE WHEN
    replacement_table_contract = 1
    AND replacement_table_engine_contract = 1
    AND replacement_columns = 13
    AND replacement_column_contract = 13
    AND replacement_indexes_contract = 'crm_privacy_operation_reviews_expiry_idx=1:expires_at|crm_privacy_operation_reviews_expiry_idx=1:consumed_at|crm_privacy_operation_reviews_party_operation_created_idx=1:party_id|crm_privacy_operation_reviews_party_operation_created_idx=1:operation|crm_privacy_operation_reviews_party_operation_created_idx=1:created_at|crm_privacy_operation_reviews_party_operation_created_idx=1:id|crm_privacy_operation_reviews_request_id_unique=0:request_id|crm_privacy_operation_reviews_token_hash_unique=0:token_hash|PRIMARY=0:id'
    AND replacement_foreign_key_contract = 'crm_party_privacy_operation_reviews_party_fk:crm_party_privacy_operation_reviews.party_id>crm_parties.id:RESTRICT:RESTRICT'
    AND replacement_utf8mb4_identifier_contract = 3
    AND replacement_ascii_identifier_contract = 4
    AND replacement_check_count = 11
    AND replacement_checks_contract = 'crm_privacy_operation_reviews_actor_nonblank_ck=char_length(trim(actor_id))>0|crm_privacy_operation_reviews_audit_nonblank_ck=char_length(trim(audit_correlation_id))>0|crm_privacy_operation_reviews_consumed_ck=consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at|crm_privacy_operation_reviews_expiry_ck=expires_at>created_at|crm_privacy_operation_reviews_family_commitment_ck=family_commitmentregexp''^[0-9a-f]{64}$''|crm_privacy_operation_reviews_id_nonblank_ck=char_length(trim(id))>0|crm_privacy_operation_reviews_operation_ck=operationin(''export'',''anonymize'')|crm_privacy_operation_reviews_request_hash_ck=request_hashregexp''^[0-9a-f]{64}$''|crm_privacy_operation_reviews_request_id_nonblank_ck=char_length(trim(request_id))>0|crm_privacy_operation_reviews_subject_version_ck=subject_version>0|crm_privacy_operation_reviews_token_hash_ck=token_hashregexp''^[0-9a-f]{64}$'''
  THEN 1 ELSE 0 END
  FROM (
    SELECT
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = @crm_0006_new_name) AS replacement_table_contract,
      (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = DATABASE()
          AND table_name = @crm_0006_new_name
          AND UPPER(engine) = 'INNODB') AS replacement_table_engine_contract,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = @crm_0006_new_name) AS replacement_columns,
      (SELECT SUM(
        (column_name = 'id' AND ordinal_position = 1 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'operation' AND ordinal_position = 2 AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND column_default IS NULL)
        OR (column_name = 'token_hash' AND ordinal_position = 3 AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND column_default IS NULL)
        OR (column_name = 'request_id' AND ordinal_position = 4 AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'request_hash' AND ordinal_position = 5 AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND column_default IS NULL)
        OR (column_name = 'party_id' AND ordinal_position = 6 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'subject_version' AND ordinal_position = 7 AND data_type = 'int' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'family_commitment' AND ordinal_position = 8 AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND column_default IS NULL)
        OR (column_name = 'actor_id' AND ordinal_position = 9 AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'audit_correlation_id' AND ordinal_position = 10 AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL)
        OR (column_name = 'expires_at' AND ordinal_position = 11 AND column_type = 'datetime' AND is_nullable = 'NO' AND column_default IS NULL)
        OR (column_name = 'consumed_at' AND ordinal_position = 12 AND column_type = 'datetime' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
        OR (column_name = 'created_at' AND ordinal_position = 13 AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      ) FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = @crm_0006_new_name) AS replacement_column_contract,
      (SELECT GROUP_CONCAT(CONCAT(s.index_name, '=', s.non_unique, ':', s.column_name)
          ORDER BY s.index_name, s.seq_in_index SEPARATOR '|')
         FROM information_schema.statistics AS s
        WHERE s.table_schema = DATABASE()
          AND s.table_name = @crm_0006_new_name) AS replacement_indexes_contract,
      (SELECT GROUP_CONCAT(CONCAT(rc.constraint_name, ':', REPLACE(kcu.table_name, 'crm_party_privacy_operation_reviews__0006_rollback_retired', 'crm_party_privacy_operation_reviews'), '.', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule)
          ORDER BY rc.constraint_name SEPARATOR '|')
         FROM information_schema.referential_constraints AS rc
         JOIN information_schema.key_column_usage AS kcu
           ON kcu.constraint_schema = rc.constraint_schema
          AND kcu.constraint_name = rc.constraint_name
          AND kcu.table_name = rc.table_name
        WHERE rc.constraint_schema = DATABASE()
          AND rc.table_name = @crm_0006_new_name) AS replacement_foreign_key_contract,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = @crm_0006_new_name
          AND column_name IN ('request_id', 'actor_id', 'audit_correlation_id')
          AND character_set_name = 'utf8mb4'
          AND collation_name = 'utf8mb4_bin') AS replacement_utf8mb4_identifier_contract,
      (SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = @crm_0006_new_name
          AND column_name IN ('operation', 'token_hash', 'request_hash', 'family_commitment')
          AND character_set_name = 'ascii'
          AND collation_name = 'ascii_bin') AS replacement_ascii_identifier_contract,
      (SELECT COUNT(*) FROM information_schema.table_constraints
        WHERE constraint_schema = DATABASE()
          AND table_name = @crm_0006_new_name
          AND constraint_type = 'CHECK') AS replacement_check_count,
      (WITH raw_checks AS (
        SELECT
          tc.constraint_name,
          LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')) AS compact_clause
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.check_constraints AS cc
          ON cc.constraint_schema = tc.constraint_schema
         AND cc.constraint_name = tc.constraint_name
        WHERE tc.constraint_schema = DATABASE()
          AND tc.constraint_type = 'CHECK'
          AND tc.table_name = @crm_0006_new_name
      ), base_checks AS (
        SELECT
          constraint_name,
          CASE WHEN LEFT(compact_clause, 1) = '(' AND RIGHT(compact_clause, 1) = ')'
            THEN SUBSTRING(compact_clause, 2, CHAR_LENGTH(compact_clause) - 2)
            ELSE compact_clause
          END AS compact_clause
        FROM raw_checks
      ), canonical_checks AS (
        SELECT
          constraint_name,
          CASE constraint_name
            WHEN 'crm_privacy_operation_reviews_family_commitment_ck' THEN REPLACE(compact_clause, 'regexp_like(family_commitment,''^[0-9a-f]{64}$'')', 'family_commitmentregexp''^[0-9a-f]{64}$''')
            WHEN 'crm_privacy_operation_reviews_request_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(request_hash,''^[0-9a-f]{64}$'')', 'request_hashregexp''^[0-9a-f]{64}$''')
            WHEN 'crm_privacy_operation_reviews_token_hash_ck' THEN REPLACE(compact_clause, 'regexp_like(token_hash,''^[0-9a-f]{64}$'')', 'token_hashregexp''^[0-9a-f]{64}$''')
            WHEN 'crm_privacy_operation_reviews_consumed_ck' THEN REPLACE(compact_clause, '(consumed_atisnull)or((consumed_at>=created_at)and(consumed_at<=expires_at))', 'consumed_atisnullorconsumed_at>=created_atandconsumed_at<=expires_at')
            ELSE compact_clause
          END AS normalized_clause
        FROM base_checks
      )
      SELECT GROUP_CONCAT(CONCAT(constraint_name, '=', normalized_clause)
          ORDER BY BINARY constraint_name SEPARATOR '|')
        FROM canonical_checks) AS replacement_checks_contract
  ) AS measured_contract
);

SET @crm_0006_rollback_violation = IF(
  (@crm_0006_new_name <> '' AND (@crm_0006_new_rows > 0 OR @crm_0006_new_contract <> 1))
  OR ((@crm_0006_old_exists = 1 OR @crm_0006_retired_exists = 1) AND @crm_0006_legacy_contract <> 1),
  1,
  0
);

/* Restore a raced/malformed new table before deliberately failing. */
SET @crm_0006_restore_new_on_failure = IF(
  @crm_0006_rollback_violation = 1
    AND @crm_0006_new_name = 'crm_party_privacy_operation_reviews__0006_rollback_retired',
  'RENAME TABLE crm_party_privacy_operation_reviews__0006_rollback_retired TO crm_party_privacy_operation_reviews',
  'SELECT 1'
);
PREPARE crm_0006_restore_new_on_failure_stmt FROM @crm_0006_restore_new_on_failure;
EXECUTE crm_0006_restore_new_on_failure_stmt;
DEALLOCATE PREPARE crm_0006_restore_new_on_failure_stmt;

/* This is the only deliberate failure point, after evidence restoration. */
DROP TEMPORARY TABLE IF EXISTS crm_0006_rollback_guard;
CREATE TEMPORARY TABLE crm_0006_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT crm_0006_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO crm_0006_rollback_guard (violation)
VALUES (@crm_0006_rollback_violation);
DROP TEMPORARY TABLE crm_0006_rollback_guard;

/* Only an exact empty rollback-retired new table may be dropped. */
SET @crm_0006_drop_new = IF(
  @crm_0006_new_name = 'crm_party_privacy_operation_reviews__0006_rollback_retired',
  'DROP TABLE crm_party_privacy_operation_reviews__0006_rollback_retired',
  'SELECT 1'
);
PREPARE crm_0006_drop_new_stmt FROM @crm_0006_drop_new;
EXECUTE crm_0006_drop_new_stmt;
DEALLOCATE PREPARE crm_0006_drop_new_stmt;

SET @crm_0006_restore_retired = IF(
  @crm_0006_retired_exists = 1 AND @crm_0006_old_exists = 0,
  'RENAME TABLE crm_party_privacy_export_reviews__0006_retired TO crm_party_privacy_export_reviews',
  'SELECT 1'
);
PREPARE crm_0006_restore_retired_stmt FROM @crm_0006_restore_retired;
EXECUTE crm_0006_restore_retired_stmt;
DEALLOCATE PREPARE crm_0006_restore_retired_stmt;

SET @crm_0006_create_old = IF(
  @crm_0006_old_exists = 0 AND @crm_0006_retired_exists = 0,
  'CREATE TABLE crm_party_privacy_export_reviews (
    id VARCHAR(36) NOT NULL,
    token_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    party_id VARCHAR(36) NOT NULL,
    subject_version INT NOT NULL,
    family_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    actor_id VARCHAR(120) NOT NULL,
    audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    expires_at DATETIME NOT NULL,
    consumed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT crm_party_privacy_export_reviews_pk PRIMARY KEY (id),
    CONSTRAINT crm_party_privacy_export_reviews_party_fk FOREIGN KEY (party_id) REFERENCES crm_parties(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT crm_privacy_export_reviews_token_hash_unique UNIQUE (token_hash),
    CONSTRAINT crm_privacy_export_reviews_request_id_unique UNIQUE (request_id),
    CONSTRAINT crm_privacy_export_reviews_token_hash_ck CHECK (token_hash REGEXP ''^[0-9a-f]{64}$''),
    CONSTRAINT crm_privacy_export_reviews_request_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
    CONSTRAINT crm_privacy_export_reviews_subject_version_ck CHECK (subject_version > 0),
    CONSTRAINT crm_privacy_export_reviews_family_hash_ck CHECK (family_hash REGEXP ''^[0-9a-f]{64}$''),
    CONSTRAINT crm_privacy_export_reviews_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(id)) > 0),
    CONSTRAINT crm_privacy_export_reviews_actor_nonblank_ck CHECK (CHAR_LENGTH(TRIM(actor_id)) > 0),
    CONSTRAINT crm_privacy_export_reviews_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(audit_correlation_id)) > 0),
    CONSTRAINT crm_privacy_export_reviews_expiry_ck CHECK (expires_at > created_at),
    CONSTRAINT crm_privacy_export_reviews_consumed_ck CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at <= expires_at)),
    INDEX crm_privacy_export_reviews_expiry_idx (expires_at, consumed_at),
    INDEX crm_privacy_export_reviews_party_created_idx (party_id, created_at, id)
  ) ENGINE=InnoDB',
  'SELECT 1'
);
PREPARE crm_0006_create_old_stmt FROM @crm_0006_create_old;
EXECUTE crm_0006_create_old_stmt;
DEALLOCATE PREPARE crm_0006_create_old_stmt;
