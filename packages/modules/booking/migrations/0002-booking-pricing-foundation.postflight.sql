/*
 * Exact aggregate booking:0001-0002 schema oracle for supported MariaDB and
 * MySQL engines. Inherited nonbinary collations normalize to <DEFAULT>;
 * explicit binary machine-identity columns remain part of the fingerprint.
 */
SET SESSION group_concat_max_len = 32768;

SET @booking_0002_check_enforcement_metadata_capable = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'TABLE_CONSTRAINTS'
    AND UPPER(column_name) = 'ENFORCED'
);
SET @booking_0002_check_enforcement_metadata_mariadb = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  1,
  0
);
SET @booking_0002_check_count = (
  SELECT COUNT(*)
  FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND LEFT(table_name, 8) = 'booking_'
    AND constraint_type = 'CHECK'
);
SET @booking_0002_enforced_check_count = 0;
SET @booking_0002_enforcement_probe = CASE
  WHEN @booking_0002_check_enforcement_metadata_capable = 1 THEN
    'SELECT COUNT(*) INTO @booking_0002_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = ''booking_'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES'''
  WHEN @booking_0002_check_enforcement_metadata_mariadb = 1 THEN
    'SELECT COUNT(*) INTO @booking_0002_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = ''booking_'' AND constraint_type = ''CHECK'''
  ELSE
    'SELECT 0 INTO @booking_0002_enforced_check_count'
END;
PREPARE booking_0002_enforcement_probe_stmt FROM @booking_0002_enforcement_probe;
EXECUTE booking_0002_enforcement_probe_stmt;
DEALLOCATE PREPARE booking_0002_enforcement_probe_stmt;
SET @booking_0002_unenforced_check_count =
  @booking_0002_check_count - @booking_0002_enforced_check_count;

WITH expected_contract AS (
  SELECT 'booking_resources' AS table_name, 11 AS column_count,
    '07972ba42f7b5ad738d2100b63665acf4a54da1372f8c7b9132f4417a7b08c7e' AS mariadb_column_fingerprint,
    '07972ba42f7b5ad738d2100b63665acf4a54da1372f8c7b9132f4417a7b08c7e' AS mysql_column_fingerprint,
    4 AS index_count, 6 AS index_part_count,
    '0b17f60c6c9d369d0d80763224945dadf658244b37a2598065fb1626d16d9595' AS index_fingerprint,
    0 AS foreign_key_count, NULL AS foreign_key_fingerprint,
    7 AS check_count,
    '87dc1e479ec2e8d35904434ecd368f9bd1c9f2aa79f9d5c9f7f175b32825e7ef' AS mariadb_check_fingerprint,
    '37343f651d2901ae60ab591ca1dbbf37cd83920f1427e1ca7be83dfc4d541b1c' AS mysql_check_fingerprint
  UNION ALL
  SELECT 'booking_availability_blocks', 16,
    'f9f8ca305ffd8ee80e6999633e90f3cff4266fdb22b420503b7e6b29a3b36529',
    'f9f8ca305ffd8ee80e6999633e90f3cff4266fdb22b420503b7e6b29a3b36529',
    5, 11,
    'f7cfcc0971052cb61d1167f2c5cc271c63bbfae298a1bac8b5a3a4627f0ffb08',
    1, '8a7ffe33f5d27410d8ef7e8841dc9f783e94baec42d5d4dc9d8763349156f891',
    8,
    '1ee842e7bdf2813e2cb72f0bc53fb396be6455e5249a688da8e9eba14b6a14c1',
    '36067fc0ffa0ce1a6c8f3d32859ed4b5d67f19b96df7a1b45f075f6863c7ac2f'
  UNION ALL
  SELECT 'booking_pricing_plans', 11,
    'b697e2946a7859fb4df11e9fe949d802eb2070bb0572bcf99b4012e1267d5b7d',
    'b697e2946a7859fb4df11e9fe949d802eb2070bb0572bcf99b4012e1267d5b7d',
    3, 6,
    'ad71ef16c627fb7b98e4de50fb41ce23ea14894d7cf691ae38da613848182a5c',
    2, '87d368fd9dc7a14c84251a3d141a619622a03da022e3ad0d0ab028f6b9eb1ac5',
    5,
    'b286964c657fd87b1c131c7c6469e3505023d40fefcd7756cfa90539f5d86b8c',
    'e02144fc0ac24257020bf03b651cc65674b09eb88017d4625bf1d016ce14fb0d'
  UNION ALL
  SELECT 'booking_pricing_rules', 20,
    '13aec4705a0a80ab86be0e3fde9d841e79ba121860db51067ecc78daf9ee8941',
    '9c65112b874f135496d5ddc1d702be5de85a9287922d4a14b1532244cb8bddd9',
    2, 5,
    'a5e6981debd30fc2af1b465046b1c5b21f837f55aa33268b69da513d439d91f2',
    1, '5fc5813388188d044a93de5652b2e3c7c3d12e60d2a24eda158fe2c3e860f56d',
    11,
    '98bdfb8d3c8c8c61c079bf0b0df40e19cdba819e842f16e220690443fbd6db0d',
    '46944afdb1441d6567d81694fa1b24a9fa633ce5a0ae1d9920ae4a889c9d3983'
  UNION ALL
  SELECT 'booking_command_receipts', 9,
    'ebcec9181f122f3d19fdb423902acc903bfcf3e2599202413006aa3787e6d939',
    'ebcec9181f122f3d19fdb423902acc903bfcf3e2599202413006aa3787e6d939',
    3, 6,
    '2fecc0f9e470db758c3984c55d3bb94b6af4b03b4977aec78985aa78ced35a2a',
    0, NULL,
    2,
    'f88edf9fe17080bb6e8e8f55258708a998ecdabc12ffd0ef7fac3e7132ef58a6',
    '0a21d12926f628ad0cba10d7b979d3976cfecc8423d6109d53ba9bce84aa8b53'
), actual_columns AS (
  SELECT table_name, COUNT(*) AS column_count,
    SHA2(GROUP_CONCAT(CONCAT(
      column_name, '=', ordinal_position, ':',
      CASE
        WHEN LOWER(data_type) = 'int' THEN
          CASE
            WHEN LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned'
            WHEN LOCATE('zerofill', LOWER(column_type)) > 0 THEN 'int zerofill'
            ELSE 'int'
          END
        ELSE LOWER(column_type)
      END, ':', is_nullable, ':',
      CASE
        WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP' THEN 'CURRENT_TIMESTAMP'
        ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR))
      END, ':',
      CASE
        WHEN LOWER(character_set_name) = 'utf8mb4'
          AND LOWER(collation_name) = 'utf8mb4_bin'
          AND (table_name, column_name) IN (('booking_resources', 'code'), ('booking_resources', 'create_request_id'), ('booking_availability_blocks', 'source_code'), ('booking_availability_blocks', 'source_key'), ('booking_availability_blocks', 'create_request_id'), ('booking_availability_blocks', 'release_request_id'), ('booking_command_receipts', 'request_id'))
          THEN 'utf8mb4:utf8mb4_bin'
        WHEN collation_name IS NULL THEN '<DEFAULT>'
        WHEN LOWER(character_set_name) = 'utf8mb4'
          AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()))
          THEN '<DEFAULT>'
        WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin'
          THEN 'ascii:ascii_bin'
        ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, '')))
      END
    ) ORDER BY ordinal_position SEPARATOR '|'), 256) AS column_fingerprint
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name IN (SELECT table_name FROM expected_contract)
  GROUP BY table_name
), actual_indexes AS (
  SELECT table_name,
    COUNT(DISTINCT index_name) AS index_count,
    COUNT(*) AS index_part_count,
    SHA2(GROUP_CONCAT(CONCAT(
      index_name, '=', non_unique, ':', seq_in_index, ':',
      COALESCE(column_name, 'NULL'), ':', COALESCE(index_type, 'NULL'), ':',
      COALESCE(CAST(sub_part AS CHAR), 'NULL'), ':', COALESCE(collation, 'NULL')
    ) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256) AS index_fingerprint
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name IN (SELECT table_name FROM expected_contract)
  GROUP BY table_name
), actual_foreign_keys AS (
  SELECT rc.table_name,
    COUNT(DISTINCT rc.constraint_name) AS foreign_key_count,
    SHA2(GROUP_CONCAT(CONCAT(
      rc.constraint_name, ':', kcu.column_name, '>',
      kcu.referenced_table_name, '.', kcu.referenced_column_name, ':',
      rc.delete_rule, ':', rc.update_rule
    ) ORDER BY BINARY rc.constraint_name, kcu.ordinal_position SEPARATOR '|'), 256)
      AS foreign_key_fingerprint
  FROM information_schema.referential_constraints AS rc
  JOIN information_schema.key_column_usage AS kcu
    ON kcu.constraint_schema = rc.constraint_schema
   AND kcu.constraint_name = rc.constraint_name
   AND kcu.table_name = rc.table_name
  WHERE rc.constraint_schema = DATABASE()
    AND rc.table_name IN (SELECT table_name FROM expected_contract)
  GROUP BY rc.table_name
), normalized_check_rows AS (
  SELECT tc.table_name, cc.constraint_name,
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      LOWER(cc.check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''),
      '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')
      AS normalized_clause
  FROM information_schema.check_constraints AS cc
  JOIN information_schema.table_constraints AS tc
    ON tc.constraint_schema = cc.constraint_schema
   AND tc.constraint_name = cc.constraint_name
   AND tc.constraint_type = 'CHECK'
  WHERE cc.constraint_schema = DATABASE()
    AND tc.table_name IN (SELECT table_name FROM expected_contract)
), actual_checks AS (
  SELECT table_name, COUNT(*) AS check_count,
    SHA2(GROUP_CONCAT(CONCAT(
      constraint_name, '=', SHA2(normalized_clause, 256)
    ) ORDER BY BINARY constraint_name SEPARATOR '|'), 256) AS check_fingerprint
  FROM normalized_check_rows
  GROUP BY table_name
), matched_contract AS (
  SELECT COUNT(*) AS matched_table_contract_count
  FROM expected_contract AS expected
  JOIN actual_columns AS columns ON columns.table_name = expected.table_name
  JOIN actual_indexes AS indexes ON indexes.table_name = expected.table_name
  LEFT JOIN actual_foreign_keys AS foreign_keys ON foreign_keys.table_name = expected.table_name
  JOIN actual_checks AS checks ON checks.table_name = expected.table_name
  WHERE columns.column_count = expected.column_count
    AND columns.column_fingerprint IN (
      expected.mariadb_column_fingerprint,
      expected.mysql_column_fingerprint
    )
    AND indexes.index_count = expected.index_count
    AND indexes.index_part_count = expected.index_part_count
    AND indexes.index_fingerprint = expected.index_fingerprint
    AND COALESCE(foreign_keys.foreign_key_count, 0) = expected.foreign_key_count
    AND foreign_keys.foreign_key_fingerprint <=> expected.foreign_key_fingerprint
    AND checks.check_count = expected.check_count
    AND checks.check_fingerprint IN (
      expected.mariadb_check_fingerprint,
      expected.mysql_check_fingerprint
    )
), measured_namespace AS (
  SELECT COUNT(*) AS owned_table_count,
    COALESCE(SUM(UPPER(engine) = 'INNODB'), 0) AS owned_table_engine_count
  FROM information_schema.tables
  WHERE table_schema = DATABASE()
    AND LEFT(table_name, 8) = 'booking_'
), measured_totals AS (
  SELECT
    (SELECT COUNT(*) FROM information_schema.columns
      WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') AS owned_column_count,
    (SELECT COUNT(DISTINCT CONCAT(table_name, CHAR(0), index_name))
      FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') AS owned_index_count,
    (SELECT COUNT(*) FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') AS owned_index_part_count,
    (SELECT COUNT(*) FROM information_schema.referential_constraints
      WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') AS foreign_key_count,
    (SELECT COUNT(*) FROM information_schema.key_column_usage
      WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_'
        AND referenced_table_name IS NOT NULL) AS foreign_key_part_count,
    (SELECT COUNT(*) FROM information_schema.key_column_usage
      WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_'
        AND referenced_table_name IS NOT NULL
        AND (referenced_table_schema IS NULL OR referenced_table_schema <> DATABASE()))
      AS cross_schema_foreign_key_count
), evaluated AS (
  SELECT CASE WHEN namespace.owned_table_count = 5
      AND namespace.owned_table_engine_count = 5
      AND totals.owned_column_count = 67
      AND totals.owned_index_count = 17
      AND totals.owned_index_part_count = 34
      AND totals.foreign_key_count = 4
      AND totals.foreign_key_part_count = 4
      AND totals.cross_schema_foreign_key_count = 0
      AND @booking_0002_check_count = 33
      AND (@booking_0002_check_enforcement_metadata_capable = 1
        OR @booking_0002_check_enforcement_metadata_mariadb = 1)
      AND @booking_0002_unenforced_check_count = 0
      AND matched.matched_table_contract_count = 5
    THEN 1 ELSE 0 END AS contract_ok,
    namespace.owned_table_count,
    namespace.owned_table_engine_count,
    totals.*,
    matched.matched_table_contract_count
  FROM measured_namespace AS namespace
  CROSS JOIN measured_totals AS totals
  CROSS JOIN matched_contract AS matched
)
SELECT contract_ok AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready'
    ELSE 'Booking 0002 requires the exact five-table InnoDB resource, availability, pricing-plan, pricing-rule, and receipt schema contract.'
  END AS message,
  owned_table_count, owned_table_engine_count, owned_column_count,
  owned_index_count, owned_index_part_count, foreign_key_count,
  foreign_key_part_count, cross_schema_foreign_key_count,
  @booking_0002_check_count AS check_count,
  @booking_0002_check_enforcement_metadata_capable AS check_enforced_metadata_capable,
  @booking_0002_check_enforcement_metadata_mariadb AS check_enforced_metadata_mariadb,
  @booking_0002_enforced_check_count AS enforced_check_count,
  @booking_0002_unenforced_check_count AS unenforced_check_count,
  matched_table_contract_count
FROM evaluated;
