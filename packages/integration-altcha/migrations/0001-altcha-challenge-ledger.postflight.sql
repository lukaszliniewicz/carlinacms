/* Exact ALTCHA 0001 schema oracle for the supported MariaDB/MySQL engines. */
SET SESSION group_concat_max_len = 1048576;
SET @altcha_0001_is_mariadb = IF(LOWER(@@version_comment) LIKE '%mariadb%', 1, 0);
SET @altcha_0001_supported_engine = IF(
  (@altcha_0001_is_mariadb = 1 AND @@version LIKE '11.8.%')
  OR (@altcha_0001_is_mariadb = 0 AND @@version LIKE '8.4.%'),
  1, 0
);

SET @altcha_0001_check_enforcement_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'TABLE_CONSTRAINTS'
    AND UPPER(column_name) = 'ENFORCED'
);
SET @altcha_0001_enforced_check_count = 0;
SET @altcha_0001_enforcement_query = CASE
  WHEN @altcha_0001_check_enforcement_metadata_capable = 1 THEN
    'SELECT COUNT(*) INTO @altcha_0001_enforced_check_count FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = ''altcha_challenges'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES'''
  WHEN @altcha_0001_is_mariadb = 1 THEN
    'SELECT COUNT(*) INTO @altcha_0001_enforced_check_count FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = ''altcha_challenges'' AND constraint_type = ''CHECK'''
  ELSE
    'SELECT 0 INTO @altcha_0001_enforced_check_count'
END;
PREPARE altcha_0001_enforcement_stmt FROM @altcha_0001_enforcement_query;
EXECUTE altcha_0001_enforcement_stmt;
DEALLOCATE PREPARE altcha_0001_enforcement_stmt;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_altcha_columns;
CREATE TEMPORARY TABLE carlinacms_0001_altcha_columns (
  row_count INT NOT NULL,
  fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0001_altcha_columns
SELECT COUNT(*), CONVERT(SHA2(GROUP_CONCAT(CONCAT_WS(':',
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
    WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin'
    WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin'
      AND column_name = 'protocol_id' THEN 'utf8mb4:utf8mb4_bin'
    WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((
      SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()
    )) THEN '<DEFAULT>'
    ELSE CONCAT(LOWER(character_set_name), ':', LOWER(collation_name))
  END,
  REPLACE(LOWER(extra), 'default_generated', '')
) ORDER BY ordinal_position SEPARATOR '|'), 256) USING ascii) COLLATE ascii_bin
FROM information_schema.columns
WHERE table_schema = DATABASE() AND table_name = 'altcha_challenges';

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_altcha_indexes;
CREATE TEMPORARY TABLE carlinacms_0001_altcha_indexes LIKE carlinacms_0001_altcha_columns;
INSERT INTO carlinacms_0001_altcha_indexes
SELECT COUNT(*), CONVERT(SHA2(GROUP_CONCAT(CONCAT_WS(':',
  index_name, non_unique, index_type, seq_in_index,
  COALESCE(column_name, '<NULL>'), COALESCE(sub_part, 0), COALESCE(collation, '-')
) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256) USING ascii) COLLATE ascii_bin
FROM information_schema.statistics
WHERE table_schema = DATABASE() AND table_name = 'altcha_challenges';

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_altcha_checks;
CREATE TEMPORARY TABLE carlinacms_0001_altcha_checks LIKE carlinacms_0001_altcha_columns;
INSERT INTO carlinacms_0001_altcha_checks
SELECT COUNT(*), CONVERT(SHA2(GROUP_CONCAT(CONCAT_WS('=',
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
  AND tc.table_name = 'altcha_challenges'
  AND tc.constraint_type = 'CHECK'
  AND (SELECT COUNT(*) FROM information_schema.table_constraints AS same_name
       WHERE same_name.constraint_schema = tc.constraint_schema
         AND same_name.constraint_name = tc.constraint_name
         AND same_name.constraint_type = 'CHECK') = 1;

SET @altcha_0001_namespace_table_count = (
  SELECT COUNT(*) FROM information_schema.tables
  WHERE table_schema = DATABASE() AND LEFT(table_name, 7) = 'altcha_'
);
SET @altcha_0001_engine = (
  SELECT engine FROM information_schema.tables
  WHERE table_schema = DATABASE() AND table_name = 'altcha_challenges'
);
SET @altcha_0001_foreign_key_count = (
  SELECT COUNT(*) FROM information_schema.key_column_usage
  WHERE table_schema = DATABASE()
    AND table_name = 'altcha_challenges'
    AND referenced_table_name IS NOT NULL
);
SET @altcha_0001_column_match = (
  SELECT COUNT(*) FROM carlinacms_0001_altcha_columns
  WHERE row_count = 9
    AND fingerprint = '6cb562981fa434b7838970e24a6df72f6fdd78b511dc960da8f94f6f7c3fe386'
);
SET @altcha_0001_index_match = (
  SELECT COUNT(*) FROM carlinacms_0001_altcha_indexes
  WHERE row_count = 7
    AND fingerprint = '54d9b97d9979c2b6fa83a0e33b1831a5221aea101995aa1b4f0307e2146febfa'
);
SET @altcha_0001_check_match = (
  SELECT COUNT(*) FROM carlinacms_0001_altcha_checks
  WHERE row_count = 5
    AND fingerprint = IF(
      @altcha_0001_is_mariadb = 1,
      '92f5e9603ce08f065d3106546da0cc94495c420a672f207d1272774c7f768f0b',
      '804c9917540aab91e94f288fd94cc40c0c625d83654ebc82f8afc6862fecd267'
    )
);

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_altcha_postflight_guard;
CREATE TEMPORARY TABLE carlinacms_0001_altcha_postflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT altcha_0001_postflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0001_altcha_postflight_guard (violation)
VALUES (IF(
  @altcha_0001_supported_engine = 1
  AND @altcha_0001_namespace_table_count = 1
  AND @altcha_0001_engine = 'InnoDB'
  AND @altcha_0001_foreign_key_count = 0
  AND @altcha_0001_column_match = 1
  AND @altcha_0001_index_match = 1
  AND @altcha_0001_check_match = 1
  AND @altcha_0001_enforced_check_count = 5,
  0, 1
));

SELECT 1 AS ok, 'exact-altcha-v1' AS message;

DROP TEMPORARY TABLE carlinacms_0001_altcha_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0001_altcha_checks;
DROP TEMPORARY TABLE carlinacms_0001_altcha_indexes;
DROP TEMPORARY TABLE carlinacms_0001_altcha_columns;
