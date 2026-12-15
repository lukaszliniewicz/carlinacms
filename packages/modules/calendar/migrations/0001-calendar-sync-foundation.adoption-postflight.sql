/*
 * Exact Calendar 0001 schema oracle. Every owned table, column, declared index
 * keypart, foreign key, and named CHECK is compared against the catalog shape
 * observed on the supported MariaDB 11.8 and MySQL 8.4 engines. CHECK clauses
 * use separate exact engine fingerprints; no permissive expression rewriting
 * is performed.
 */
SET SESSION group_concat_max_len = 1048576;
SET @calendar_0001_is_mariadb = IF(LOWER(@@version_comment) LIKE '%mariadb%', 1, 0);
SET @calendar_0001_supported_engine = IF(
  (@calendar_0001_is_mariadb = 1 AND @@version LIKE '11.8.%')
  OR (@calendar_0001_is_mariadb = 0 AND @@version LIKE '8.4.%'),
  1, 0
);

SET @calendar_0001_check_enforcement_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'TABLE_CONSTRAINTS'
    AND UPPER(column_name) = 'ENFORCED'
);
SET @calendar_0001_check_count = (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND LEFT(table_name, 9) = 'calendar_'
    AND constraint_type = 'CHECK'
);
SET @calendar_0001_enforced_check_count = 0;
SET @calendar_0001_enforcement_query = CASE
  WHEN @calendar_0001_check_enforcement_metadata_capable = 1 THEN
    'SELECT COUNT(*) INTO @calendar_0001_enforced_check_count FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND LEFT(table_name, 9) = ''calendar_'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES'''
  WHEN @calendar_0001_is_mariadb = 1 THEN
    'SELECT COUNT(*) INTO @calendar_0001_enforced_check_count FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND LEFT(table_name, 9) = ''calendar_'' AND constraint_type = ''CHECK'''
  ELSE
    'SELECT 0 INTO @calendar_0001_enforced_check_count'
END;
PREPARE calendar_0001_enforcement_stmt FROM @calendar_0001_enforcement_query;
EXECUTE calendar_0001_enforcement_stmt;
DEALLOCATE PREPARE calendar_0001_enforcement_stmt;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_calendar_expected;
CREATE TEMPORARY TABLE carlinacms_0001_calendar_expected (
  table_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  column_count INT NOT NULL,
  column_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  index_row_count INT NOT NULL,
  index_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  foreign_key_count INT NOT NULL,
  foreign_key_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  check_count INT NOT NULL,
  mariadb_check_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  mysql_check_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (table_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0001_calendar_expected VALUES
  ('calendar_command_receipts', 7, 'c17d4fab81eee0da21e7395be3235771853c4e4905230f8341da5aa0ea6dca30', 4, 'e21b2275fa6dc7a5e189e16b04ba61cf4cbedca26524fccc3e8cb7f5e08556f6', 0, NULL, 5, 'bce290c31aa4c7ec5f467032286cfaffb885d6170e6540c8dfd8d8e8e80e7a66', '2550e32ed1d9517e82dd5af0ddf02674dceee960578686f193b29f5dc0bcbbf5'),
  ('calendar_connections', 15, '6078cc7d53e8602e93b4380840104f7ee3ded8d5ca78abf078a17e31c58b9549', 11, 'a6626db5f4c21cb3c8fbdb06e68c567fec874808bc419fd06a8f5996df262401', 0, NULL, 12, '391c3b752ec74dd7f935675b2672cb59248512e4f5ad0063f8e17d6b20c64697', 'f01c3089da004cf35d43413ee2e32170a2557e22fd11d2595a32b13c94b292bf'),
  ('calendar_events', 28, '29e597bdfaa6ad5183285c662958b335d3355d944dd6c42946aeef66202667d7', 11, 'f8909df759a21ee99f9b304464c2a42e775145dcadde36a37e29cfcfa0fb609c', 1, 'a6c7c2b185a0c5cbec8dbbaa9cd7d237ff44b464b6239f2a4b1be2b1f0c24da6', 12, '2a0e0116223598131b73b806989656fda0f50fa02427e6dfbf5846f60864a08f', 'f187157de6e70a3697c6670a0ed4c0ee51f6268f10cb0a53a83c7fc5d12ea20c'),
  ('calendar_publications', 17, '41d5879ab154d9cd940093f4f41b47c2eef192bdc9392de8beb2e672cbf34219', 7, 'c957b296fc9cb4204a1618ff40ec4be8cafe80b40531257a2a7b078ec99f5b59', 1, 'f42e5ef9050f19596009f5dfe7846890e6584dc73384beea98592b0606c836a8', 8, '2fe02a6870fb68976ebef5d02fbbe6880145796e7548a36516d5e7ad91215490', 'dbb90a9fbe699d097a32eaea25034373e9de0f76cd87d658ca6e5d5568a125eb'),
  ('calendar_sync_states', 14, 'da068ae9b9bfbfd7427f6af4c2ea584726deae46e7a87b156772db5470ab7ab6', 4, '9b86cf04bb4620f5b6b0f51c8cb5be1b459240e828e979b81327bafbdaa03811', 1, '23829ec20920a3c0dcbc868635004818fe484efb845721eb40c8205eb4587b3e', 5, '96d2112d5bb8086939c4033efa9a9a57939d817e9f5217b70dacc5465bd1118a', '2f787c1ab33b43fe3ac4fd9b248e42b39374ba941ec52bcbd965fb9d78b2e17f'),
  ('calendar_transition_audits', 13, 'c49e8f24207d0d75cab13daefb52d064b2cf4ba706eca902ebaaf162ceeed6b0', 7, 'a8c57780c256b1ef40be120adba48aea6c8e6d1bdee9518c976974248e64945d', 0, NULL, 5, 'eefce86dac751b5faab9d96c01b55e721a2afacd36b865113ad9e73b64d4dc83', 'a2ed11207acf04f83f6c3634f41aa8cdaf4a354f65a7cfe398c853412ba6da6c');

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_calendar_columns;
CREATE TEMPORARY TABLE carlinacms_0001_calendar_columns (
  table_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  row_count INT NOT NULL,
  fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (table_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0001_calendar_columns
SELECT CONVERT(table_name USING ascii) COLLATE ascii_bin, COUNT(*),
  CONVERT(SHA2(GROUP_CONCAT(CONCAT_WS(':',
    ordinal_position,
    column_name,
    CASE
      WHEN data_type IN ('int', 'bigint') THEN CONCAT(data_type, IF(LOCATE('unsigned', column_type) > 0, ' unsigned', ''))
      ELSE column_type
    END,
    is_nullable,
    CASE
      WHEN column_default IS NULL OR UPPER(column_default) = 'NULL' THEN '<NULL>'
      ELSE TRIM(BOTH '''' FROM LOWER(column_default))
    END,
    CASE
      WHEN character_set_name IS NULL THEN '<DEFAULT>'
      WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin'
        THEN 'ascii:ascii_bin'
      WHEN LOWER(character_set_name) = 'utf8mb4'
        AND LOWER(collation_name) = 'utf8mb4_bin'
        AND (table_name, column_name) IN (
          ('calendar_connections', 'code'),
          ('calendar_connections', 'resource_reference'),
          ('calendar_sync_states', 'cursor_ciphertext'),
          ('calendar_events', 'provider_event_ciphertext'),
          ('calendar_events', 'ical_uid_ciphertext'),
          ('calendar_events', 'provider_etag_ciphertext'),
          ('calendar_events', 'constraint_reference'),
          ('calendar_publications', 'provider_event_ciphertext'),
          ('calendar_publications', 'provider_etag_ciphertext'),
          ('calendar_command_receipts', 'request_id'),
          ('calendar_transition_audits', 'request_id'),
          ('calendar_transition_audits', 'correlation_id'),
          ('calendar_transition_audits', 'actor_id')
        ) THEN 'utf8mb4:utf8mb4_bin'
      WHEN LOWER(character_set_name) = 'utf8mb4'
        AND LOWER(collation_name) = LOWER((
          SELECT default_collation_name
          FROM information_schema.schemata
          WHERE schema_name = DATABASE()
        )) THEN '<DEFAULT>'
      ELSE CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
    END,
    REPLACE(LOWER(extra), 'default_generated', '')
  ) ORDER BY ordinal_position SEPARATOR '|'), 256) USING ascii) COLLATE ascii_bin
FROM information_schema.columns
WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'calendar_'
GROUP BY table_name;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_calendar_indexes;
CREATE TEMPORARY TABLE carlinacms_0001_calendar_indexes LIKE carlinacms_0001_calendar_columns;
INSERT INTO carlinacms_0001_calendar_indexes
SELECT CONVERT(table_name USING ascii) COLLATE ascii_bin, COUNT(*),
  CONVERT(SHA2(GROUP_CONCAT(CONCAT_WS(':',
    index_name, non_unique, index_type, seq_in_index,
    COALESCE(column_name, '<NULL>'), COALESCE(sub_part, 0), COALESCE(collation, '-')
  ) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256) USING ascii) COLLATE ascii_bin
FROM information_schema.statistics
WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'calendar_'
GROUP BY table_name;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_calendar_foreign_keys;
CREATE TEMPORARY TABLE carlinacms_0001_calendar_foreign_keys LIKE carlinacms_0001_calendar_columns;
INSERT INTO carlinacms_0001_calendar_foreign_keys
SELECT CONVERT(k.table_name USING ascii) COLLATE ascii_bin, COUNT(*),
  CONVERT(SHA2(GROUP_CONCAT(CONCAT_WS(':',
    k.constraint_name, k.ordinal_position, k.column_name,
    k.referenced_table_name, k.referenced_column_name,
    r.update_rule, r.delete_rule
  ) ORDER BY BINARY k.constraint_name, k.ordinal_position SEPARATOR '|'), 256) USING ascii) COLLATE ascii_bin
FROM information_schema.key_column_usage AS k
JOIN information_schema.referential_constraints AS r
  ON r.constraint_schema = k.constraint_schema
 AND r.constraint_name = k.constraint_name
 AND r.table_name = k.table_name
WHERE k.table_schema = DATABASE()
  AND LEFT(k.table_name, 9) = 'calendar_'
  AND k.referenced_table_name IS NOT NULL
GROUP BY k.table_name;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_calendar_checks;
CREATE TEMPORARY TABLE carlinacms_0001_calendar_checks LIKE carlinacms_0001_calendar_columns;
INSERT INTO carlinacms_0001_calendar_checks
SELECT CONVERT(tc.table_name USING ascii) COLLATE ascii_bin, COUNT(*),
  CONVERT(SHA2(GROUP_CONCAT(CONCAT_WS('=',
    tc.constraint_name,
    LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      cc.check_clause,
      CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''),
      ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), ''))
  ) ORDER BY BINARY tc.constraint_name SEPARATOR '|'), 256) USING ascii) COLLATE ascii_bin
FROM information_schema.table_constraints AS tc
JOIN information_schema.check_constraints AS cc
  ON cc.constraint_schema = tc.constraint_schema
 AND cc.constraint_name = tc.constraint_name
WHERE tc.constraint_schema = DATABASE()
  AND LEFT(tc.table_name, 9) = 'calendar_'
  AND tc.constraint_type = 'CHECK'
  AND (SELECT COUNT(*) FROM information_schema.table_constraints AS same_name
       WHERE same_name.constraint_schema = tc.constraint_schema
         AND same_name.constraint_name = tc.constraint_name
         AND same_name.constraint_type = 'CHECK') = 1
GROUP BY tc.table_name;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_calendar_matches;
CREATE TEMPORARY TABLE carlinacms_0001_calendar_matches (
  table_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  matched TINYINT NOT NULL,
  PRIMARY KEY (table_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0001_calendar_matches
SELECT expected.table_name,
  IF(
    table_meta.engine = 'InnoDB'
    AND columns_actual.row_count = expected.column_count
    AND columns_actual.fingerprint = expected.column_fingerprint
    AND indexes_actual.row_count = expected.index_row_count
    AND indexes_actual.fingerprint = expected.index_fingerprint
    AND COALESCE(fks_actual.row_count, 0) = expected.foreign_key_count
    AND (expected.foreign_key_count = 0 OR fks_actual.fingerprint = expected.foreign_key_fingerprint)
    AND checks_actual.row_count = expected.check_count
    AND checks_actual.fingerprint = IF(
      @calendar_0001_is_mariadb = 1,
      expected.mariadb_check_fingerprint,
      expected.mysql_check_fingerprint
    ),
    1, 0
  )
FROM carlinacms_0001_calendar_expected AS expected
LEFT JOIN information_schema.tables AS table_meta
  ON table_meta.table_schema = DATABASE() AND table_meta.table_name = expected.table_name
LEFT JOIN carlinacms_0001_calendar_columns AS columns_actual
  ON columns_actual.table_name = expected.table_name
LEFT JOIN carlinacms_0001_calendar_indexes AS indexes_actual
  ON indexes_actual.table_name = expected.table_name
LEFT JOIN carlinacms_0001_calendar_foreign_keys AS fks_actual
  ON fks_actual.table_name = expected.table_name
LEFT JOIN carlinacms_0001_calendar_checks AS checks_actual
  ON checks_actual.table_name = expected.table_name;

SET @calendar_0001_namespace_table_count = (
  SELECT COUNT(*) FROM information_schema.tables
  WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'calendar_'
);
SET @calendar_0001_match_count = (
  SELECT COUNT(*) FROM carlinacms_0001_calendar_matches WHERE matched = 1
);
SET @calendar_0001_column_count = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'calendar_'
);
SET @calendar_0001_index_row_count = (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND LEFT(table_name, 9) = 'calendar_'
);
SET @calendar_0001_foreign_key_count = (
  SELECT COUNT(*) FROM information_schema.key_column_usage
  WHERE table_schema = DATABASE()
    AND LEFT(table_name, 9) = 'calendar_'
    AND referenced_table_name IS NOT NULL
);

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_calendar_postflight_guard;
CREATE TEMPORARY TABLE carlinacms_0001_calendar_postflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT calendar_0001_postflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0001_calendar_postflight_guard (violation)
SELECT IF(
  @calendar_0001_supported_engine = 1
  AND @calendar_0001_namespace_table_count = 6
  AND @calendar_0001_match_count = 6
  AND @calendar_0001_column_count = 94
  AND @calendar_0001_index_row_count = 44
  AND @calendar_0001_foreign_key_count = 3
  AND @calendar_0001_check_count = 47
  AND @calendar_0001_enforced_check_count = 47,
  0, 1
);

SELECT 1 AS ok, 'exact-calendar-v1' AS message;

DROP TEMPORARY TABLE carlinacms_0001_calendar_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0001_calendar_matches;
DROP TEMPORARY TABLE carlinacms_0001_calendar_checks;
DROP TEMPORARY TABLE carlinacms_0001_calendar_foreign_keys;
DROP TEMPORARY TABLE carlinacms_0001_calendar_indexes;
DROP TEMPORARY TABLE carlinacms_0001_calendar_columns;
DROP TEMPORARY TABLE carlinacms_0001_calendar_expected;
