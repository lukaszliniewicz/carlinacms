/*
 * Exact 0005 postflight for the policy table and quote policy evidence.
 * Counts alone cannot prove that an adopted installation has the immutable
 * policy revision, optimistic lock revision, or four-part quote identity.
 */
SET SESSION group_concat_max_len = 1048576;

SET @booking_0005_check_table_metadata_capable = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'CHECK_CONSTRAINTS'
    AND UPPER(column_name) = 'TABLE_NAME'
);
DROP TEMPORARY TABLE IF EXISTS carlinacms_0005_booking_check_rows;
CREATE TEMPORARY TABLE carlinacms_0005_booking_check_rows (
  table_name VARCHAR(64) NOT NULL,
  constraint_name VARCHAR(64) NOT NULL,
  normalized_clause LONGTEXT NOT NULL
) ENGINE=InnoDB;
SET @booking_0005_check_rows_query = CASE
  WHEN @booking_0005_check_table_metadata_capable = 1 THEN
    'INSERT INTO carlinacms_0005_booking_check_rows (table_name, constraint_name, normalized_clause) SELECT tc.table_name, cc.constraint_name, LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''''), CHAR(92), ''''), ''_utf8mb4'', ''''), ''_latin1'', ''''), ''_ascii'', ''''), '' '', ''''), CHAR(10), ''''), CHAR(13), ''''), CHAR(9), '''')) FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.table_name = cc.table_name AND tc.constraint_type = ''CHECK'' WHERE cc.constraint_schema = DATABASE() AND tc.table_name IN (''booking_reservation_policies'', ''booking_quotes'')'
  ELSE
    'INSERT INTO carlinacms_0005_booking_check_rows (table_name, constraint_name, normalized_clause) SELECT tc.table_name, cc.constraint_name, LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''''), CHAR(92), ''''), ''_utf8mb4'', ''''), ''_latin1'', ''''), ''_ascii'', ''''), '' '', ''''), CHAR(10), ''''), CHAR(13), ''''), CHAR(9), '''')) FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.constraint_type = ''CHECK'' WHERE cc.constraint_schema = DATABASE() AND tc.table_name IN (''booking_reservation_policies'', ''booking_quotes'')'
END;
PREPARE booking_0005_check_rows_stmt FROM @booking_0005_check_rows_query;
EXECUTE booking_0005_check_rows_stmt;
DEALLOCATE PREPARE booking_0005_check_rows_stmt;

/* MySQL cannot reopen one temporary table in sibling scalar subqueries. */
SET @booking_0005_policy_check_count = (
  SELECT COUNT(*) FROM carlinacms_0005_booking_check_rows
  WHERE table_name = 'booking_reservation_policies'
    AND LEFT(constraint_name, 29) = 'booking_reservation_policies_'
    AND RIGHT(constraint_name, 3) = '_ck'
);
SET @booking_0005_policy_named_check_count = (
  SELECT COUNT(*) FROM carlinacms_0005_booking_check_rows WHERE table_name = 'booking_reservation_policies' AND (
    (constraint_name = 'booking_reservation_policies_label_nonblank_ck' AND normalized_clause LIKE '%char_length%trim%label%>0%')
    OR (constraint_name = 'booking_reservation_policies_state_ck' AND normalized_clause LIKE '%state%in%draft%active%retired%')
    OR (constraint_name = 'booking_reservation_policies_snapshot_version_ck' AND normalized_clause LIKE '%snapshot_version%booking-reservation-policy-v1%')
    OR (constraint_name = 'booking_reservation_policies_snapshot_hash_ck' AND normalized_clause LIKE '%snapshot_hash%64%')
    OR (constraint_name = 'booking_reservation_policies_snapshot_json_ck' AND normalized_clause LIKE '%json_valid%snapshot%')
    OR (constraint_name = 'booking_reservation_policies_snapshot_size_ck' AND normalized_clause LIKE '%length%snapshot%1048576%')
    OR (constraint_name = 'booking_reservation_policies_lifecycle_ck' AND normalized_clause LIKE '%state=''draft''%active_resource_idisnull%state=''active''%state=''retired''%')
    OR (constraint_name = 'booking_reservation_policies_lock_ck' AND normalized_clause LIKE '%lock_version%>=1%')
    OR (constraint_name = 'booking_reservation_policies_policy_version_ck' AND normalized_clause LIKE '%policy_version%>=1%')
    OR (constraint_name = 'booking_reservation_policies_timestamp_domain_ck' AND normalized_clause LIKE '%created_at%9999-12-31%updated_at%')
    OR (constraint_name = 'booking_reservation_policies_timestamp_order_ck' AND normalized_clause LIKE '%created_at<=updated_at%published_at%retired_at%')
  )
);
SET @booking_0005_quote_named_check_count = (
  SELECT COUNT(*) FROM carlinacms_0005_booking_check_rows WHERE table_name = 'booking_quotes' AND (
    (constraint_name = 'booking_quotes_snapshot_version_ck' AND normalized_clause LIKE '%snapshot_versionin(''booking-quote-snapshot-v1'',''booking-quote-snapshot-v2'')%')
    OR (constraint_name = 'booking_quotes_policy_shape_ck' AND normalized_clause LIKE '%reservation_policy_id%reservation_policy_version%reservation_policy_hash%')
  )
);

SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies' AND UPPER(engine) = 'INNODB') = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies') = 14
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies' AND (
    (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
    OR (column_name = 'resource_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
    OR (column_name = 'label' AND column_type = 'varchar(255)' AND is_nullable = 'NO' AND column_default IS NULL)
    OR (column_name = 'state' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND LOWER(REPLACE(COALESCE(column_default, ''), '''', '')) = 'draft')
    OR (column_name = 'active_resource_id' AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL'))
    OR (column_name = 'policy_version' AND column_type IN ('int unsigned', 'int(10) unsigned') AND is_nullable = 'NO' AND COALESCE(column_default, '') IN ('1', '1.0'))
    OR (column_name = 'snapshot_version' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL)
    OR (column_name = 'snapshot_hash' AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL)
    OR (column_name = 'snapshot' AND LOWER(data_type) IN ('json', 'longtext') AND is_nullable = 'NO' AND column_default IS NULL)
    OR (column_name = 'lock_version' AND column_type IN ('int unsigned', 'int(10) unsigned') AND is_nullable = 'NO' AND COALESCE(column_default, '') IN ('1', '1.0'))
    OR (column_name = 'created_at' AND column_type IN ('datetime(6)', 'datetime') AND is_nullable = 'NO' AND UPPER(REPLACE(COALESCE(column_default, ''), '()', '')) = 'CURRENT_TIMESTAMP(6)')
    OR (column_name = 'updated_at' AND column_type IN ('datetime(6)', 'datetime') AND is_nullable = 'NO' AND UPPER(REPLACE(COALESCE(column_default, ''), '()', '')) = 'CURRENT_TIMESTAMP(6)')
    OR (column_name = 'published_at' AND column_type IN ('datetime(6)', 'datetime') AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL'))
    OR (column_name = 'retired_at' AND column_type IN ('datetime(6)', 'datetime') AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL'))
  )) = 14
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND column_name IN ('reservation_policy_id', 'reservation_policy_version', 'reservation_policy_hash')) = 3
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND (
    (column_name = 'reservation_policy_id' AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL'))
    OR (column_name = 'reservation_policy_version' AND column_type IN ('int unsigned', 'int(10) unsigned') AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL'))
    OR (column_name = 'reservation_policy_hash' AND column_type = 'varchar(64)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL'))
  )) = 3
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies' AND index_name = 'PRIMARY') = '0:id'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies' AND index_name = 'booking_reservation_policies_resource_id_unique') = '0:resource_id,0:id'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies' AND index_name = 'booking_reservation_policies_resource_evidence_unique') = '0:resource_id,0:id,0:policy_version,0:snapshot_hash'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies' AND index_name = 'booking_reservation_policies_active_resource_unique') = '0:active_resource_id'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies' AND index_name = 'booking_reservation_policies_resource_state_updated_idx') = '1:resource_id,1:state,1:updated_at,1:id'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND index_name = 'booking_quotes_policy_evidence_idx') = '1:resource_id,1:reservation_policy_id,1:reservation_policy_version,1:reservation_policy_hash'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND index_name = 'booking_quotes_policy_issued_idx') = '1:reservation_policy_id,1:issued_at,1:id'
  AND (SELECT GROUP_CONCAT(kcu.column_name ORDER BY kcu.ordinal_position SEPARATOR ',') FROM information_schema.key_column_usage AS kcu WHERE kcu.constraint_schema = DATABASE() AND kcu.constraint_name = 'booking_reservation_policies_resource_fk' AND kcu.table_name = 'booking_reservation_policies') = 'resource_id'
  AND (SELECT GROUP_CONCAT(kcu.referenced_column_name ORDER BY kcu.ordinal_position SEPARATOR ',') FROM information_schema.key_column_usage AS kcu WHERE kcu.constraint_schema = DATABASE() AND kcu.constraint_name = 'booking_reservation_policies_resource_fk' AND kcu.table_name = 'booking_reservation_policies') = 'id'
  AND (SELECT CONCAT(rc.delete_rule, ':', rc.update_rule) FROM information_schema.referential_constraints AS rc WHERE rc.constraint_schema = DATABASE() AND rc.constraint_name = 'booking_reservation_policies_resource_fk') = 'RESTRICT:RESTRICT'
  AND (SELECT GROUP_CONCAT(kcu.column_name ORDER BY kcu.ordinal_position SEPARATOR ',') FROM information_schema.key_column_usage AS kcu WHERE kcu.constraint_schema = DATABASE() AND kcu.constraint_name = 'booking_reservation_policies_active_resource_fk' AND kcu.table_name = 'booking_reservation_policies') = 'active_resource_id'
  AND (SELECT GROUP_CONCAT(kcu.referenced_column_name ORDER BY kcu.ordinal_position SEPARATOR ',') FROM information_schema.key_column_usage AS kcu WHERE kcu.constraint_schema = DATABASE() AND kcu.constraint_name = 'booking_reservation_policies_active_resource_fk' AND kcu.table_name = 'booking_reservation_policies') = 'id'
  AND (SELECT CONCAT(rc.delete_rule, ':', rc.update_rule) FROM information_schema.referential_constraints AS rc WHERE rc.constraint_schema = DATABASE() AND rc.constraint_name = 'booking_reservation_policies_active_resource_fk') = 'RESTRICT:RESTRICT'
  AND (SELECT GROUP_CONCAT(kcu.column_name ORDER BY kcu.ordinal_position SEPARATOR ',') FROM information_schema.key_column_usage AS kcu WHERE kcu.constraint_schema = DATABASE() AND kcu.constraint_name = 'booking_quotes_resource_policy_fk' AND kcu.table_name = 'booking_quotes') = 'resource_id,reservation_policy_id,reservation_policy_version,reservation_policy_hash'
  AND (SELECT GROUP_CONCAT(kcu.referenced_column_name ORDER BY kcu.ordinal_position SEPARATOR ',') FROM information_schema.key_column_usage AS kcu WHERE kcu.constraint_schema = DATABASE() AND kcu.constraint_name = 'booking_quotes_resource_policy_fk' AND kcu.table_name = 'booking_quotes') = 'resource_id,id,policy_version,snapshot_hash'
  AND (SELECT CONCAT(rc.delete_rule, ':', rc.update_rule) FROM information_schema.referential_constraints AS rc WHERE rc.constraint_schema = DATABASE() AND rc.constraint_name = 'booking_quotes_resource_policy_fk') = 'RESTRICT:RESTRICT'
  AND @booking_0005_policy_check_count = 11
  AND @booking_0005_policy_named_check_count = 11
  AND @booking_0005_quote_named_check_count = 2,
  1, 0
) AS ok,
IF((SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies') = 1,
  'ready',
  'Booking 0005 requires the exact reservation-policy revision/lock schema, evidence identity, quote FK, and named checks.') AS message;
DROP TEMPORARY TABLE carlinacms_0005_booking_check_rows;
