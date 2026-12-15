/*
 * Exact aggregate Booking v1-v8 oracle. The legacy CTEs deliberately project
 * the v6 namespace from the v8 catalog by removing only the v7 and v8 additions and
 * restoring the immutable v6 intake lifecycle row. The remaining checks then
 * prove every v8 table, column, index, FK, named CHECK expression, and CHECK
 * enforcement. This works on MySQL's and MariaDB's JSON metadata variants.
 */
SET SESSION group_concat_max_len = 1048576;

SET @booking_0008_check_enforcement_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'TABLE_CONSTRAINTS'
    AND UPPER(column_name) = 'ENFORCED'
);
SET @booking_0008_check_enforcement_metadata_mariadb = IF(LOWER(@@version_comment) LIKE '%mariadb%', 1, 0);
SET @booking_0008_check_count = (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_' AND constraint_type = 'CHECK'
);
SET @booking_0008_enforced_check_count = 0;
SET @booking_0008_enforcement_probe = CASE
  WHEN @booking_0008_check_enforcement_metadata_capable = 1 THEN
    'SELECT COUNT(*) INTO @booking_0008_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = ''booking_'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES'''
  WHEN @booking_0008_check_enforcement_metadata_mariadb = 1 THEN
    'SELECT COUNT(*) INTO @booking_0008_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = ''booking_'' AND constraint_type = ''CHECK'''
  ELSE 'SELECT 0 INTO @booking_0008_enforced_check_count'
END;
PREPARE booking_0008_enforcement_stmt FROM @booking_0008_enforcement_probe;
EXECUTE booking_0008_enforcement_stmt;
DEALLOCATE PREPARE booking_0008_enforcement_stmt;
SET @booking_0008_unenforced_check_count = @booking_0008_check_count - @booking_0008_enforced_check_count;

SET @booking_0008_check_table_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'CHECK_CONSTRAINTS'
    AND UPPER(column_name) = 'TABLE_NAME'
);
DROP TEMPORARY TABLE IF EXISTS carlinacms_0008_booking_check_rows;
CREATE TEMPORARY TABLE carlinacms_0008_booking_check_rows (
  table_name VARCHAR(64) NOT NULL,
  constraint_name VARCHAR(64) NOT NULL,
  normalized_clause LONGTEXT NOT NULL
) ENGINE=InnoDB;
SET @booking_0008_check_rows_query = CASE
  WHEN @booking_0008_check_table_metadata_capable = 1 THEN
    'INSERT INTO carlinacms_0008_booking_check_rows (table_name, constraint_name, normalized_clause) SELECT tc.table_name, cc.constraint_name, LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''''), CHAR(92), ''''), ''_utf8mb4'', ''''), ''_latin1'', ''''), ''_ascii'', ''''), '' '', ''''), CHAR(10), ''''), CHAR(13), ''''), CHAR(9), '''')) FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.table_name = cc.table_name AND tc.constraint_type = ''CHECK'' WHERE cc.constraint_schema = DATABASE() AND LEFT(tc.table_name, 8) = ''booking_'''
  ELSE
    'INSERT INTO carlinacms_0008_booking_check_rows (table_name, constraint_name, normalized_clause) SELECT tc.table_name, cc.constraint_name, LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''''), CHAR(92), ''''), ''_utf8mb4'', ''''), ''_latin1'', ''''), ''_ascii'', ''''), '' '', ''''), CHAR(10), ''''), CHAR(13), ''''), CHAR(9), '''')) FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.constraint_type = ''CHECK'' WHERE cc.constraint_schema = DATABASE() AND LEFT(tc.table_name, 8) = ''booking_'''
END;
PREPARE booking_0008_check_rows_stmt FROM @booking_0008_check_rows_query;
EXECUTE booking_0008_check_rows_stmt;
DEALLOCATE PREPARE booking_0008_check_rows_stmt;

/* Reconstruct only the v6 lifecycle row that v7 intentionally replaces. */
INSERT INTO carlinacms_0008_booking_check_rows (table_name, constraint_name, normalized_clause) VALUES
('booking_reservation_intakes', 'booking_reservation_intakes_v6_lifecycle_ck', '((state=''draft''andparty_idisnullandparty_versionisnullandsnapshot_versionisnullandsnapshot_hashisnullandsnapshotisnullandprepared_atisnullandconfirmed_atisnull)or(state=''prepared''andparty_idisnotnullandparty_versionisnotnullandsnapshot_versionisnotnullandsnapshot_hashisnotnullandsnapshotisnotnullandprepared_atisnotnullandconfirmed_atisnull)or(state=''confirmed''andparty_idisnotnullandparty_versionisnotnullandsnapshot_versionisnotnullandsnapshot_hashisnotnullandsnapshotisnotnullandprepared_atisnotnullandconfirmed_atisnotnullandconfirmed_at>=prepared_at))');

/* MySQL cannot reopen one temporary table through two CTE branches. */
DROP TEMPORARY TABLE IF EXISTS carlinacms_0008_booking_new_check_rows;
CREATE TEMPORARY TABLE carlinacms_0008_booking_new_check_rows LIKE carlinacms_0008_booking_check_rows;
INSERT INTO carlinacms_0008_booking_new_check_rows SELECT * FROM carlinacms_0008_booking_check_rows;

WITH legacy_column_tables AS (
  SELECT table_name, COUNT(*) AS item_count,
    SHA2(GROUP_CONCAT(CONCAT(column_name, '=', CASE WHEN table_name = 'booking_reservation_intakes' AND ordinal_position > 8 THEN ordinal_position - 1 ELSE ordinal_position END, ':', CASE WHEN LOWER(data_type) = 'int' THEN CASE WHEN LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned' WHEN LOCATE('zerofill', LOWER(column_type)) > 0 THEN 'int zerofill' ELSE 'int' END ELSE LOWER(column_type) END, ':', is_nullable, ':', CASE WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>' WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)' WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP' THEN 'CURRENT_TIMESTAMP' ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END, ':', CASE WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin' AND (table_name, column_name) IN (('booking_resources', 'code'), ('booking_resources', 'create_request_id'), ('booking_availability_blocks', 'source_code'), ('booking_availability_blocks', 'source_key'), ('booking_availability_blocks', 'create_request_id'), ('booking_availability_blocks', 'release_request_id'), ('booking_command_receipts', 'request_id'), ('booking_quotes', 'resource_code'), ('booking_reservation_intakes', 'party_id'), ('booking_reservation_guest_snapshots', 'party_id'), ('booking_reservation_legal_receipt_snapshots', 'party_id'), ('booking_reservation_legal_receipt_snapshots', 'version_label'), ('booking_reservation_legal_receipt_snapshots', 'request_id'), ('booking_reservation_legal_receipt_snapshots', 'correlation_id'), ('booking_privacy_actions', 'request_id'), ('booking_privacy_actions', 'actor_id'), ('booking_privacy_actions', 'audit_correlation_id'), ('booking_party_legal_hold_states', 'party_id'), ('booking_reservation_retained_legal_evidence', 'version_label'), ('booking_quotes', 'snapshot'), ('booking_reservation_policies', 'snapshot'), ('booking_reservation_intakes', 'snapshot'), ('booking_reservation_guest_snapshots', 'snapshot'), ('booking_reservation_legal_receipt_snapshots', 'snapshot')) THEN 'utf8mb4:utf8mb4_bin' WHEN collation_name IS NULL THEN '<DEFAULT>' WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())) THEN '<DEFAULT>' WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin' ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, ''))) END) ORDER BY CASE WHEN table_name = 'booking_reservation_intakes' AND ordinal_position > 8 THEN ordinal_position - 1 ELSE ordinal_position END SEPARATOR '|'), 256) AS table_fingerprint
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_'
    AND table_name NOT IN ('booking_privacy_actions', 'booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence', 'booking_public_reservation_completion_proofs')
    AND NOT (table_name = 'booking_reservation_intakes' AND column_name IN ('privacy_state', 'anonymized_at'))
  GROUP BY table_name
), legacy_columns AS (
  SELECT COUNT(*) AS table_count, SUM(item_count) AS item_count,
    SHA2(GROUP_CONCAT(CONCAT(table_name, '=', item_count, ':', table_fingerprint) ORDER BY BINARY table_name SEPARATOR '|'), 256) AS namespace_fingerprint
  FROM legacy_column_tables
), legacy_index_tables AS (
  SELECT table_name, COUNT(DISTINCT index_name) AS index_count, COUNT(*) AS part_count,
    SHA2(GROUP_CONCAT(CONCAT(index_name, '=', non_unique, ':', seq_in_index, ':', COALESCE(column_name, 'NULL'), ':', COALESCE(index_type, 'NULL'), ':', COALESCE(CAST(sub_part AS CHAR), 'NULL'), ':', COALESCE(collation, 'NULL')) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256) AS table_fingerprint
  FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_'
    AND table_name NOT IN ('booking_privacy_actions', 'booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence', 'booking_public_reservation_completion_proofs')
    AND NOT (table_name = 'booking_reservation_intakes' AND index_name = 'booking_reservation_intakes_privacy_state_updated_idx')
  GROUP BY table_name
), legacy_indexes AS (
  SELECT SUM(index_count) AS index_count, SUM(part_count) AS part_count,
    SHA2(GROUP_CONCAT(CONCAT(table_name, '=', index_count, ':', part_count, ':', table_fingerprint) ORDER BY BINARY table_name SEPARATOR '|'), 256) AS namespace_fingerprint
  FROM legacy_index_tables
), legacy_foreign_key_tables AS (
  SELECT rc.table_name, COUNT(DISTINCT rc.constraint_name) AS foreign_key_count, COUNT(*) AS part_count,
    SHA2(GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY BINARY rc.constraint_name, kcu.ordinal_position SEPARATOR '|'), 256) AS table_fingerprint
  FROM information_schema.referential_constraints AS rc JOIN information_schema.key_column_usage AS kcu
    ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name
  WHERE rc.constraint_schema = DATABASE() AND LEFT(rc.table_name, 8) = 'booking_'
    AND rc.table_name NOT IN ('booking_privacy_actions', 'booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence', 'booking_public_reservation_completion_proofs')
  GROUP BY rc.table_name
), legacy_foreign_keys AS (
  SELECT SUM(foreign_key_count) AS foreign_key_count, SUM(part_count) AS part_count,
    SHA2(GROUP_CONCAT(CONCAT(table_name, '=', foreign_key_count, ':', part_count, ':', table_fingerprint) ORDER BY BINARY table_name SEPARATOR '|'), 256) AS namespace_fingerprint
  FROM legacy_foreign_key_tables
), legacy_check_tables AS (
  SELECT table_name, COUNT(*) AS check_count,
    SHA2(GROUP_CONCAT(CONCAT(CASE WHEN constraint_name = 'booking_reservation_intakes_v6_lifecycle_ck' THEN 'booking_reservation_intakes_lifecycle_ck' ELSE constraint_name END, '=', SHA2(normalized_clause, 256)) ORDER BY CASE WHEN constraint_name = 'booking_reservation_intakes_v6_lifecycle_ck' THEN 'booking_reservation_intakes_lifecycle_ck' ELSE constraint_name END SEPARATOR '|'), 256) AS table_fingerprint,
    SHA2(GROUP_CONCAT(CONCAT(CASE WHEN constraint_name = 'booking_reservation_intakes_v6_lifecycle_ck' THEN 'booking_reservation_intakes_lifecycle_ck' ELSE constraint_name END, '=', SHA2(CASE WHEN constraint_name = 'booking_reservation_intakes_v6_lifecycle_ck' THEN SUBSTRING(normalized_clause, 2, CHAR_LENGTH(normalized_clause) - 2) ELSE normalized_clause END, 256)) ORDER BY CASE WHEN constraint_name = 'booking_reservation_intakes_v6_lifecycle_ck' THEN 'booking_reservation_intakes_lifecycle_ck' ELSE constraint_name END SEPARATOR '|'), 256) AS table_fingerprint_alt
  FROM carlinacms_0008_booking_new_check_rows
  WHERE table_name NOT IN ('booking_privacy_actions', 'booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence', 'booking_public_reservation_completion_proofs')
    AND NOT (table_name = 'booking_reservation_intakes' AND constraint_name IN ('booking_reservation_intakes_privacy_state_ck', 'booking_reservation_intakes_lifecycle_ck'))
  GROUP BY table_name
), legacy_checks AS (
  SELECT SUM(check_count) AS check_count,
    SHA2(GROUP_CONCAT(CONCAT(table_name, '=', check_count, ':', table_fingerprint) ORDER BY BINARY table_name SEPARATOR '|'), 256) AS namespace_fingerprint,
    SHA2(GROUP_CONCAT(CONCAT(table_name, '=', check_count, ':', table_fingerprint_alt) ORDER BY BINARY table_name SEPARATOR '|'), 256) AS namespace_fingerprint_alt
  FROM legacy_check_tables
), namespace AS (
  SELECT COUNT(*) AS table_count, COALESCE(SUM(UPPER(engine) = 'INNODB'), 0) AS innodb_count,
    GROUP_CONCAT(table_name ORDER BY BINARY table_name SEPARATOR '|') AS table_names
  FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_'
), intake_columns AS (
  SELECT COUNT(*) AS column_count,
    SUM(column_name = 'privacy_state' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' AND LOWER(REPLACE(COALESCE(column_default, ''), '''', '')) = 'active') AS privacy_state_ok,
    SUM(column_name = 'anonymized_at' AND column_type IN ('datetime(6)', 'datetime') AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL')) AS anonymized_at_ok
  FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes'
), new_table_columns AS (
  SELECT table_name, COUNT(*) AS column_count,
    SUM((table_name = 'booking_privacy_actions' AND column_name IN ('id','request_id','request_hash','operation','outcome','family_commitment','canonical_version','actor_id','audit_correlation_id','retain_evidence','created_at','completed_at')) OR (table_name = 'booking_privacy_action_blockers' AND column_name IN ('action_id','blocker_code','created_at')) OR (table_name = 'booking_party_legal_hold_states' AND column_name IN ('party_id','active','reason_code','placed_action_id','placed_at','released_action_id','released_at','lock_version','updated_at')) OR (table_name = 'booking_reservation_retained_legal_evidence' AND column_name IN ('intake_id','requirement_code','document_code','version_label','locale','content_hash','kind','channel','occurred_at','recorded_at','retained_at')) OR (table_name = 'booking_public_reservation_completion_proofs' AND column_name IN ('handoff_proof_id','reservation_id','public_protocol_id','correlation_id','created_at','completed_at'))) AS named_count
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name IN ('booking_privacy_actions', 'booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence', 'booking_public_reservation_completion_proofs')
  GROUP BY table_name
), new_column_signatures AS (
  SELECT table_name,
    GROUP_CONCAT(CONCAT(column_name, '=', ordinal_position, ':',
      CASE WHEN LOWER(data_type) = 'int' THEN
        CASE WHEN LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned' WHEN LOCATE('zerofill', LOWER(column_type)) > 0 THEN 'int zerofill' ELSE 'int' END
      ELSE LOWER(column_type) END, ':', is_nullable, ':',
      CASE
        WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP' THEN 'CURRENT_TIMESTAMP'
        ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR))
      END, ':',
      CASE WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin' AND (table_name, column_name) IN (('booking_resources', 'code'), ('booking_resources', 'create_request_id'), ('booking_availability_blocks', 'source_code'), ('booking_availability_blocks', 'source_key'), ('booking_availability_blocks', 'create_request_id'), ('booking_availability_blocks', 'release_request_id'), ('booking_command_receipts', 'request_id'), ('booking_quotes', 'resource_code'), ('booking_reservation_intakes', 'party_id'), ('booking_reservation_guest_snapshots', 'party_id'), ('booking_reservation_legal_receipt_snapshots', 'party_id'), ('booking_reservation_legal_receipt_snapshots', 'version_label'), ('booking_reservation_legal_receipt_snapshots', 'request_id'), ('booking_reservation_legal_receipt_snapshots', 'correlation_id'), ('booking_privacy_actions', 'request_id'), ('booking_privacy_actions', 'actor_id'), ('booking_privacy_actions', 'audit_correlation_id'), ('booking_party_legal_hold_states', 'party_id'), ('booking_reservation_retained_legal_evidence', 'version_label')) THEN 'utf8mb4:utf8mb4_bin' WHEN collation_name IS NULL THEN '<DEFAULT>' WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())) THEN '<DEFAULT>' WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin' ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, ''))) END
    ) ORDER BY ordinal_position SEPARATOR '|') AS signature
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name IN ('booking_privacy_actions', 'booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence', 'booking_public_reservation_completion_proofs')
  GROUP BY table_name
), new_checks AS (
  SELECT
    COUNT(*) AS total_count,
    SUM(table_name = 'booking_privacy_actions') AS actions_count,
    SUM(table_name = 'booking_privacy_action_blockers') AS blockers_count,
    SUM(table_name = 'booking_party_legal_hold_states') AS hold_count,
    SUM(table_name = 'booking_reservation_retained_legal_evidence') AS evidence_count,
    SUM(table_name = 'booking_public_reservation_completion_proofs') AS proof_count,
    SUM((constraint_name = 'booking_reservation_intakes_privacy_state_ck' AND normalized_clause LIKE '%privacy_statein(''active'',''restricted'',''anonymized'')%') OR (constraint_name = 'booking_reservation_intakes_lifecycle_ck' AND normalized_clause LIKE '%state=''draft''%privacy_state=''active''%state=''prepared''%privacy_statein(''active'',''restricted'')%state=''confirmed''%privacy_statein(''active'',''restricted'')%state=''prepared''%privacy_state=''anonymized''%snapshot_hashisnotnull%state=''confirmed''%privacy_state=''anonymized''%snapshot_hashisnotnull%') OR (constraint_name = 'booking_privacy_actions_id_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(id))>0%') OR (constraint_name = 'booking_privacy_actions_request_id_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(request_id))>0%') OR (constraint_name = 'booking_privacy_actions_request_hash_ck' AND normalized_clause LIKE '%request_hash%^[0-9a-f]{64}$%') OR (constraint_name = 'booking_privacy_actions_operation_ck' AND normalized_clause LIKE '%operationin(''export'',''restrict'',''anonymize'',''place-legal-hold'',''release-legal-hold'')%') OR (constraint_name = 'booking_privacy_actions_outcome_ck' AND normalized_clause LIKE '%outcomein(''completed'',''pending'',''blocked'',''unavailable'',''not-found'')%') OR (constraint_name = 'booking_privacy_actions_family_commitment_ck' AND normalized_clause LIKE '%family_commitment%^[0-9a-f]{64}$%') OR (constraint_name = 'booking_privacy_actions_canonical_version_ck' AND normalized_clause LIKE '%canonical_version>=1%') OR (constraint_name = 'booking_privacy_actions_actor_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(actor_id))>0%') OR (constraint_name = 'booking_privacy_actions_audit_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(audit_correlation_id))>0%') OR (constraint_name = 'booking_privacy_actions_retain_evidence_ck' AND normalized_clause LIKE '%operation=''anonymize''%retain_evidencein(0,1)%operation<>''anonymize''%retain_evidenceisnull%') OR (constraint_name = 'booking_privacy_actions_completed_pair_ck' AND normalized_clause LIKE '%outcome=''completed''%completed_atisnotnull%outcome<>''completed''%completed_atisnull%') OR (constraint_name = 'booking_privacy_actions_timestamp_domain_ck' AND normalized_clause LIKE '%created_at>=''1000-01-01%created_at<=''9999-12-31%completed_at%9999-12-31%') OR (constraint_name = 'booking_privacy_actions_timestamp_order_ck' AND normalized_clause LIKE '%completed_atisnull%completed_at>=created_at%') OR (constraint_name = 'booking_privacy_action_blockers_action_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(action_id))>0%') OR (constraint_name = 'booking_privacy_action_blockers_code_ck' AND normalized_clause LIKE '%blocker_codein(''participant-not-configured'',''participant-unavailable'',''subject-not-found'',''legal-hold-active'',''statutory-retention'',''external-retention'',''unsupported-operation'',''conflict'',''validation'')%') OR (constraint_name = 'booking_privacy_action_blockers_timestamp_domain_ck' AND normalized_clause LIKE '%created_at>=''1000-01-01%created_at<=''9999-12-31%') OR (constraint_name = 'booking_party_legal_hold_states_party_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(party_id))>0%') OR (constraint_name = 'booking_party_legal_hold_states_reason_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(reason_code))>0%') OR (constraint_name = 'booking_party_legal_hold_states_placed_action_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(placed_action_id))>0%') OR (constraint_name = 'booking_party_legal_hold_states_released_action_nonblank_ck' AND normalized_clause LIKE '%released_action_idisnull%char_length(trim(released_action_id))>0%') OR (constraint_name = 'booking_party_legal_hold_states_active_ck' AND normalized_clause LIKE '%activein(0,1)%') OR (constraint_name = 'booking_party_legal_hold_states_lifecycle_ck' AND normalized_clause LIKE '%active=1%released_action_idisnull%released_atisnull%active=0%released_action_idisnotnull%released_atisnotnull%') OR (constraint_name = 'booking_party_legal_hold_states_timestamp_domain_ck' AND normalized_clause LIKE '%placed_at>=''1000-01-01%updated_at<=''9999-12-31%released_at%9999-12-31%') OR (constraint_name = 'booking_party_legal_hold_states_timestamp_order_ck' AND normalized_clause LIKE '%placed_at<=updated_at%released_at>=placed_at%released_at<=updated_at%') OR (constraint_name = 'booking_party_legal_hold_states_lock_ck' AND normalized_clause LIKE '%lock_version>=1%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_intake_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(intake_id))>0%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_requirement_ck' AND normalized_clause LIKE '%requirement_code%^[a-z][a-z0-9-]*$%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_document_ck' AND normalized_clause LIKE '%document_code%^[a-z][a-z0-9-]*$%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_version_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(version_label))>0%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_locale_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(locale))>0%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_content_hash_ck' AND normalized_clause LIKE '%content_hash%^[0-9a-f]{64}$%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_kind_ck' AND normalized_clause LIKE '%kindin(''presented'',''acknowledged'')%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_channel_ck' AND normalized_clause LIKE '%channelin(''web'',''admin'',''api'',''email'',''sms'',''system'',''import'')%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_timestamp_domain_ck' AND normalized_clause LIKE '%occurred_at>=''1000-01-01%recorded_at>=''1000-01-01%retained_at>=''1000-01-01%retained_at<=''9999-12-31%') OR (constraint_name = 'booking_reservation_retained_legal_evidence_timestamp_order_ck' AND normalized_clause LIKE '%occurred_at<=recorded_at%recorded_at<=retained_at%') OR (constraint_name = 'booking_public_reservation_completion_proofs_handoff_uuid_ck' AND normalized_clause LIKE '%handoff_proof_id%^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$%') OR (constraint_name = 'booking_public_reservation_completion_reservation_nonblank_ck' AND normalized_clause LIKE '%char_length(trim(reservation_id))>0%') OR (constraint_name = 'booking_public_reservation_completion_proofs_protocol_ck' AND normalized_clause LIKE '%public_protocol_id=''booking.public-reservation.submit''%') OR (constraint_name = 'booking_public_reservation_completion_proofs_correlation_ck' AND normalized_clause LIKE '%correlation_id%^[a-za-z0-9][a-za-z0-9._:-]{0,119}$%') OR (constraint_name = 'booking_public_reservation_completion_proofs_timestamp_domain_ck' AND normalized_clause LIKE '%created_at>=''1000-01-01%created_at<=''9999-12-31%completed_at>=''1000-01-01%completed_at<=''9999-12-31%') OR (constraint_name = 'booking_public_reservation_completion_proofs_timestamp_order_ck' AND normalized_clause LIKE '%completed_at>=created_at%')) AS named_count
  FROM carlinacms_0008_booking_check_rows
  WHERE table_name IN ('booking_privacy_actions', 'booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence', 'booking_public_reservation_completion_proofs')
    OR (table_name = 'booking_reservation_intakes' AND constraint_name IN ('booking_reservation_intakes_privacy_state_ck', 'booking_reservation_intakes_lifecycle_ck'))
), evaluated AS (
  SELECT CASE WHEN namespace.table_count = 18 AND namespace.innodb_count = 18
      AND namespace.table_names = 'booking_availability_blocks|booking_command_receipts|booking_holds|booking_party_legal_hold_states|booking_pricing_plans|booking_pricing_rules|booking_privacy_action_blockers|booking_privacy_actions|booking_public_reservation_completion_proofs|booking_quotes|booking_reservation_guest_snapshots|booking_reservation_intakes|booking_reservation_legal_receipt_snapshots|booking_reservation_policies|booking_reservation_retained_legal_evidence|booking_reservation_special_wishes|booking_reservations|booking_resources'
      AND legacy_columns.table_count = 13 AND legacy_columns.item_count = 197 AND legacy_columns.namespace_fingerprint IN ('42a14520645972672db36ebf31d8d78eeacbd9e4d7b89c8263ac0491e314d6d2', 'b2439efd498653186f07e1fab098e80bd26d18710729169980125e7d171786bb')
      AND legacy_indexes.index_count = 60 AND legacy_indexes.part_count = 160 AND legacy_indexes.namespace_fingerprint = '38bd058456b1be38dd829c4c0d8bdbb78faffb410c6df447257d3e394852084e'
      AND legacy_foreign_keys.foreign_key_count = 19 AND legacy_foreign_keys.part_count = 46 AND legacy_foreign_keys.namespace_fingerprint = '3d499e870f75a8538c1b1db90215ea2d43adffbdba40032d3736ef9ff19106d5'
      AND legacy_checks.check_count IN (117, 112) AND (legacy_checks.namespace_fingerprint IN ('321032aa0ba772e416799b7ea2f8f2c2b65231778827df45fd6296341cafb4ce', '52a22dff65a2726c4d0d5a203662c6794eb72423e836fda09f35e52c3a4bcbd6') OR legacy_checks.namespace_fingerprint_alt IN ('321032aa0ba772e416799b7ea2f8f2c2b65231778827df45fd6296341cafb4ce', '52a22dff65a2726c4d0d5a203662c6794eb72423e836fda09f35e52c3a4bcbd6'))
      AND intake_columns.column_count = 20 AND intake_columns.privacy_state_ok = 1 AND intake_columns.anonymized_at_ok = 1
      AND (SELECT COUNT(*) FROM new_table_columns) = 5
      AND (SELECT COUNT(*) FROM new_table_columns WHERE (table_name = 'booking_privacy_actions' AND column_count = 12 AND named_count = 12) OR (table_name = 'booking_privacy_action_blockers' AND column_count = 3 AND named_count = 3) OR (table_name = 'booking_party_legal_hold_states' AND column_count = 9 AND named_count = 9) OR (table_name = 'booking_reservation_retained_legal_evidence' AND column_count = 11 AND named_count = 11) OR (table_name = 'booking_public_reservation_completion_proofs' AND column_count = 6 AND named_count = 6)) = 5
      AND (SELECT signature FROM new_column_signatures WHERE table_name = 'booking_privacy_actions') = 'id=1:varchar(36):NO:<NULL>:<DEFAULT>|request_id=2:varchar(128):NO:<NULL>:utf8mb4:utf8mb4_bin|request_hash=3:char(64):NO:<NULL>:ascii:ascii_bin|operation=4:varchar(24):NO:<NULL>:ascii:ascii_bin|outcome=5:varchar(16):NO:<NULL>:ascii:ascii_bin|family_commitment=6:char(64):NO:<NULL>:ascii:ascii_bin|canonical_version=7:int unsigned:NO:<NULL>:<DEFAULT>|actor_id=8:varchar(120):NO:<NULL>:utf8mb4:utf8mb4_bin|audit_correlation_id=9:varchar(128):NO:<NULL>:utf8mb4:utf8mb4_bin|retain_evidence=10:tinyint(1):YES:<NULL>:<DEFAULT>|created_at=11:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>|completed_at=12:datetime(6):YES:<NULL>:<DEFAULT>'
      AND (SELECT signature FROM new_column_signatures WHERE table_name = 'booking_privacy_action_blockers') = 'action_id=1:varchar(36):NO:<NULL>:<DEFAULT>|blocker_code=2:varchar(64):NO:<NULL>:ascii:ascii_bin|created_at=3:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>'
      AND (SELECT signature FROM new_column_signatures WHERE table_name = 'booking_party_legal_hold_states') = 'party_id=1:varchar(120):NO:<NULL>:utf8mb4:utf8mb4_bin|active=2:tinyint(1):NO:1:<DEFAULT>|reason_code=3:varchar(64):NO:<NULL>:ascii:ascii_bin|placed_action_id=4:varchar(36):NO:<NULL>:<DEFAULT>|placed_at=5:datetime(6):NO:<NULL>:<DEFAULT>|released_action_id=6:varchar(36):YES:<NULL>:<DEFAULT>|released_at=7:datetime(6):YES:<NULL>:<DEFAULT>|lock_version=8:int unsigned:NO:1:<DEFAULT>|updated_at=9:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>'
      AND (SELECT signature FROM new_column_signatures WHERE table_name = 'booking_reservation_retained_legal_evidence') = 'intake_id=1:varchar(36):NO:<NULL>:<DEFAULT>|requirement_code=2:varchar(128):NO:<NULL>:ascii:ascii_bin|document_code=3:varchar(128):NO:<NULL>:ascii:ascii_bin|version_label=4:varchar(64):NO:<NULL>:utf8mb4:utf8mb4_bin|locale=5:varchar(35):NO:<NULL>:ascii:ascii_bin|content_hash=6:char(64):NO:<NULL>:ascii:ascii_bin|kind=7:varchar(16):NO:<NULL>:ascii:ascii_bin|channel=8:varchar(16):NO:<NULL>:ascii:ascii_bin|occurred_at=9:datetime(6):NO:<NULL>:<DEFAULT>|recorded_at=10:datetime(6):NO:<NULL>:<DEFAULT>|retained_at=11:datetime(6):NO:<NULL>:<DEFAULT>'
      AND (SELECT signature FROM new_column_signatures WHERE table_name = 'booking_public_reservation_completion_proofs') = 'handoff_proof_id=1:char(36):NO:<NULL>:ascii:ascii_bin|reservation_id=2:varchar(36):NO:<NULL>:<DEFAULT>|public_protocol_id=3:char(33):NO:<NULL>:ascii:ascii_bin|correlation_id=4:varchar(120):NO:<NULL>:ascii:ascii_bin|created_at=5:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>|completed_at=6:datetime(6):NO:<NULL>:<DEFAULT>'
      AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes') = 31
      AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes' AND index_name = 'booking_reservation_intakes_privacy_state_updated_idx' AND seq_in_index = 1 AND column_name = 'privacy_state') = 1
      AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_privacy_actions') = 6
      AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_privacy_action_blockers') = 5
      AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_party_legal_hold_states') = 5
      AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_retained_legal_evidence') = 6
      AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_completion_proofs') = 4
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_privacy_actions' AND index_name = 'PRIMARY') = '0:id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_privacy_actions' AND index_name = 'booking_privacy_actions_request_unique') = '0:request_id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_privacy_actions' AND index_name = 'booking_privacy_actions_operation_outcome_idx') = '1:operation,1:outcome,1:created_at,1:id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_privacy_action_blockers' AND index_name = 'PRIMARY') = '0:action_id,0:blocker_code'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_privacy_action_blockers' AND index_name = 'booking_privacy_action_blockers_blocker_idx') = '1:blocker_code,1:created_at,1:action_id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_party_legal_hold_states' AND index_name = 'PRIMARY') = '0:party_id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_party_legal_hold_states' AND index_name = 'booking_party_legal_hold_states_active_idx') = '1:active,1:party_id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_party_legal_hold_states' AND index_name = 'booking_party_legal_hold_states_placed_action_idx') = '1:placed_action_id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_party_legal_hold_states' AND index_name = 'booking_party_legal_hold_states_released_action_idx') = '1:released_action_id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_retained_legal_evidence' AND index_name = 'PRIMARY') = '0:intake_id,0:requirement_code'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_retained_legal_evidence' AND index_name = 'booking_retained_legal_evidence_document_idx') = '1:document_code,1:occurred_at,1:intake_id,1:requirement_code'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_completion_proofs' AND index_name = 'PRIMARY') = '0:handoff_proof_id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_completion_proofs' AND index_name = 'booking_public_reservation_completion_proofs_reservation_unique') = '0:reservation_id'
      AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_completion_proofs' AND index_name = 'booking_public_completion_protocol_correlation_unique') = '0:public_protocol_id,0:correlation_id'
      AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name IN ('booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence', 'booking_public_reservation_completion_proofs')) = 5
      AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_privacy_action_blockers_action_fk' AND table_name = 'booking_privacy_action_blockers' AND column_name = 'action_id' AND referenced_table_name = 'booking_privacy_actions' AND referenced_column_name = 'id') = 1
      AND (SELECT CONCAT(delete_rule, ':', update_rule) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_privacy_action_blockers_action_fk') = 'CASCADE:RESTRICT'
      AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_party_legal_hold_states_placed_action_fk' AND table_name = 'booking_party_legal_hold_states' AND column_name = 'placed_action_id' AND referenced_table_name = 'booking_privacy_actions' AND referenced_column_name = 'id') = 1
      AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_party_legal_hold_states_released_action_fk' AND table_name = 'booking_party_legal_hold_states' AND column_name = 'released_action_id' AND referenced_table_name = 'booking_privacy_actions' AND referenced_column_name = 'id') = 1
      AND (SELECT CONCAT(delete_rule, ':', update_rule) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_party_legal_hold_states_placed_action_fk') = 'RESTRICT:RESTRICT'
      AND (SELECT CONCAT(delete_rule, ':', update_rule) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_party_legal_hold_states_released_action_fk') = 'RESTRICT:RESTRICT'
      AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_reservation_retained_legal_evidence_intake_fk' AND table_name = 'booking_reservation_retained_legal_evidence' AND column_name = 'intake_id' AND referenced_table_name = 'booking_reservation_intakes' AND referenced_column_name = 'id') = 1
      AND (SELECT CONCAT(delete_rule, ':', update_rule) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_reservation_retained_legal_evidence_intake_fk') = 'RESTRICT:RESTRICT'
      AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_public_reservation_completion_proofs_reservation_fk' AND table_name = 'booking_public_reservation_completion_proofs' AND column_name = 'reservation_id' AND referenced_table_name = 'booking_reservations' AND referenced_column_name = 'id') = 1
      AND (SELECT CONCAT(delete_rule, ':', update_rule) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_public_reservation_completion_proofs_reservation_fk') = 'RESTRICT:RESTRICT'
      AND new_checks.total_count = 43 AND new_checks.actions_count = 13 AND new_checks.blockers_count = 3 AND new_checks.hold_count = 9 AND new_checks.evidence_count = 10 AND new_checks.proof_count = 6 AND new_checks.named_count = 43
      AND (@booking_0008_check_enforcement_metadata_capable = 1 OR @booking_0008_check_enforcement_metadata_mariadb = 1)
      AND @booking_0008_unenforced_check_count = 0
    THEN 1 ELSE 0 END AS contract_ok,
    namespace.table_count, namespace.innodb_count, namespace.table_names,
    legacy_columns.item_count AS legacy_column_count, legacy_columns.namespace_fingerprint AS legacy_column_fingerprint,
    legacy_indexes.index_count AS legacy_index_count, legacy_indexes.part_count AS legacy_index_part_count, legacy_indexes.namespace_fingerprint AS legacy_index_fingerprint,
    legacy_foreign_keys.foreign_key_count AS legacy_foreign_key_count, legacy_foreign_keys.part_count AS legacy_foreign_key_part_count, legacy_foreign_keys.namespace_fingerprint AS legacy_foreign_key_fingerprint,
    legacy_checks.check_count AS legacy_check_count, legacy_checks.namespace_fingerprint AS legacy_check_fingerprint,
    intake_columns.column_count AS intake_column_count, intake_columns.privacy_state_ok, intake_columns.anonymized_at_ok,
    (SELECT COUNT(*) FROM new_table_columns) AS new_table_count,
    (SELECT COUNT(*) FROM new_table_columns WHERE (table_name = 'booking_privacy_actions' AND column_count = 12 AND named_count = 12) OR (table_name = 'booking_privacy_action_blockers' AND column_count = 3 AND named_count = 3) OR (table_name = 'booking_party_legal_hold_states' AND column_count = 9 AND named_count = 9) OR (table_name = 'booking_reservation_retained_legal_evidence' AND column_count = 11 AND named_count = 11) OR (table_name = 'booking_public_reservation_completion_proofs' AND column_count = 6 AND named_count = 6)) AS new_table_shape_count,
    (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes') AS intake_index_part_count,
    (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name IN ('booking_privacy_action_blockers', 'booking_party_legal_hold_states', 'booking_reservation_retained_legal_evidence', 'booking_public_reservation_completion_proofs')) AS v8_foreign_key_count,
    new_checks.total_count AS v8_check_count, new_checks.named_count AS v8_named_check_count,
    @booking_0008_enforced_check_count AS enforced_check_count, @booking_0008_unenforced_check_count AS unenforced_check_count
  FROM namespace CROSS JOIN legacy_columns CROSS JOIN legacy_indexes CROSS JOIN legacy_foreign_keys CROSS JOIN legacy_checks CROSS JOIN intake_columns CROSS JOIN new_checks
)
SELECT contract_ok AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready' ELSE 'Booking 0008 requires the exact aggregate v1-v8 public-reservation completion schema contract.' END AS message,
  table_count AS owned_table_count, innodb_count AS owned_table_engine_count, table_names,
  legacy_column_count, legacy_column_fingerprint, legacy_index_count, legacy_index_part_count, legacy_index_fingerprint,
  legacy_foreign_key_count, legacy_foreign_key_part_count, legacy_foreign_key_fingerprint, legacy_check_count, legacy_check_fingerprint,
  intake_column_count, privacy_state_ok, anonymized_at_ok, new_table_count, new_table_shape_count,
  intake_index_part_count, v8_foreign_key_count, v8_check_count, v8_named_check_count,
  enforced_check_count, unenforced_check_count
FROM evaluated;
DROP TEMPORARY TABLE carlinacms_0008_booking_new_check_rows;
DROP TEMPORARY TABLE carlinacms_0008_booking_check_rows;
