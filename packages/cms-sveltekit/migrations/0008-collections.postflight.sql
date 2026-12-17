SET SESSION group_concat_max_len = 1048576;

WITH shape AS (
  SELECT
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'collection_records') AS records_engine,
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'collection_publications') AS publications_engine,
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('collection_records', 'collection_publications')) AS table_count,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'collection_records') AS records_column_count,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'collection_publications') AS publications_column_count,
    (SELECT GROUP_CONCAT(column_name ORDER BY ordinal_position SEPARATOR ',') FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'collection_records') AS records_column_order,
    (SELECT GROUP_CONCAT(column_name ORDER BY ordinal_position SEPARATOR ',') FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'collection_publications') AS publications_column_order,
    (SELECT SUM(
      (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'collection_id' AND column_type = 'varchar(48)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'locale' AND column_type = 'varchar(35)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'translation_group_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'source_id' AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'status' AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND LOWER(REPLACE(column_default, '''', '')) = 'draft')
      OR (column_name = 'slug' AND column_type = 'varchar(180)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'title' AND column_type = 'varchar(255)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'sort_key' AND data_type = 'int' AND is_nullable = 'NO' AND column_default = '0')
      OR (column_name = 'tags' AND is_nullable = 'NO'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL'
        AND (
          data_type = 'json'
          OR (data_type = 'longtext' AND EXISTS (
            SELECT 1
            FROM information_schema.table_constraints AS records_tags_tc
            JOIN information_schema.check_constraints AS records_tags_cc
              ON records_tags_cc.constraint_schema = records_tags_tc.constraint_schema
              AND records_tags_cc.constraint_name = records_tags_tc.constraint_name
            WHERE records_tags_tc.constraint_schema = DATABASE()
              AND records_tags_tc.table_name = 'collection_records'
              AND records_tags_tc.constraint_type = 'CHECK'
              AND REPLACE(REPLACE(LOWER(records_tags_cc.check_clause), '`', ''), ' ', '') = 'json_valid(tags)'
          ))
        ))
      OR (column_name = 'payload' AND is_nullable = 'NO'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL'
        AND (
          data_type = 'json'
          OR (data_type = 'longtext' AND EXISTS (
            SELECT 1
            FROM information_schema.table_constraints AS records_payload_tc
            JOIN information_schema.check_constraints AS records_payload_cc
              ON records_payload_cc.constraint_schema = records_payload_tc.constraint_schema
              AND records_payload_cc.constraint_name = records_payload_tc.constraint_name
            WHERE records_payload_tc.constraint_schema = DATABASE()
              AND records_payload_tc.table_name = 'collection_records'
              AND records_payload_tc.constraint_type = 'CHECK'
              AND REPLACE(REPLACE(LOWER(records_payload_cc.check_clause), '`', ''), ' ', '') = 'json_valid(payload)'
          ))
        ))
      OR (column_name = 'needs_review' AND column_type = 'tinyint(1)' AND is_nullable = 'NO'
        AND LOWER(REPLACE(COALESCE(column_default, ''), '''', '')) IN ('0', 'false'))
      OR (column_name = 'translation_status' AND column_type = 'varchar(24)' AND is_nullable = 'NO' AND LOWER(REPLACE(column_default, '''', '')) = 'current')
      OR (column_name = 'source_content_hash' AND column_type = 'varchar(64)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'source_snapshot' AND is_nullable = 'YES'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL'
        AND (
          data_type = 'json'
          OR (data_type = 'longtext' AND EXISTS (
            SELECT 1
            FROM information_schema.table_constraints AS records_snapshot_tc
            JOIN information_schema.check_constraints AS records_snapshot_cc
              ON records_snapshot_cc.constraint_schema = records_snapshot_tc.constraint_schema
              AND records_snapshot_cc.constraint_name = records_snapshot_tc.constraint_name
            WHERE records_snapshot_tc.constraint_schema = DATABASE()
              AND records_snapshot_tc.table_name = 'collection_records'
              AND records_snapshot_tc.constraint_type = 'CHECK'
              AND REPLACE(REPLACE(LOWER(records_snapshot_cc.check_clause), '`', ''), ' ', '') = 'json_valid(source_snapshot)'
          ))
        ))
      OR (column_name = 'lock_version' AND data_type = 'int' AND is_nullable = 'NO' AND column_default = '1')
      OR (column_name = 'created_by' AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'created_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      OR (column_name = 'updated_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
    )
    FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'collection_records'
  ) AS records_column_contract,
  (SELECT SUM(
      (column_name = 'id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'record_id' AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'collection_id' AND column_type = 'varchar(48)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'locale' AND column_type = 'varchar(35)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'slug' AND column_type = 'varchar(180)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
      OR (column_name = 'title' AND column_type = 'varchar(255)' AND is_nullable = 'NO' AND column_default IS NULL)
      OR (column_name = 'tags' AND is_nullable = 'NO'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL'
        AND (
          data_type = 'json'
          OR (data_type = 'longtext' AND EXISTS (
            SELECT 1
            FROM information_schema.table_constraints AS publications_tags_tc
            JOIN information_schema.check_constraints AS publications_tags_cc
              ON publications_tags_cc.constraint_schema = publications_tags_tc.constraint_schema
              AND publications_tags_cc.constraint_name = publications_tags_tc.constraint_name
            WHERE publications_tags_tc.constraint_schema = DATABASE()
              AND publications_tags_tc.table_name = 'collection_publications'
              AND publications_tags_tc.constraint_type = 'CHECK'
              AND REPLACE(REPLACE(LOWER(publications_tags_cc.check_clause), '`', ''), ' ', '') = 'json_valid(tags)'
          ))
        ))
      OR (column_name = 'snapshot' AND is_nullable = 'NO'
        AND COALESCE(UPPER(column_default), 'NULL') = 'NULL'
        AND (
          data_type = 'json'
          OR (data_type = 'longtext' AND EXISTS (
            SELECT 1
            FROM information_schema.table_constraints AS publications_snapshot_tc
            JOIN information_schema.check_constraints AS publications_snapshot_cc
              ON publications_snapshot_cc.constraint_schema = publications_snapshot_tc.constraint_schema
              AND publications_snapshot_cc.constraint_name = publications_snapshot_tc.constraint_name
            WHERE publications_snapshot_tc.constraint_schema = DATABASE()
              AND publications_snapshot_tc.table_name = 'collection_publications'
              AND publications_snapshot_tc.constraint_type = 'CHECK'
              AND REPLACE(REPLACE(LOWER(publications_snapshot_cc.check_clause), '`', ''), ' ', '') = 'json_valid(snapshot)'
          ))
        ))
      OR (column_name = 'published_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      OR (column_name = 'first_published_at' AND column_type = 'datetime' AND is_nullable = 'NO' AND UPPER(REPLACE(column_default, '()', '')) = 'CURRENT_TIMESTAMP')
      OR (column_name = 'published_by' AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND COALESCE(UPPER(column_default), 'NULL') = 'NULL')
    )
    FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'collection_publications'
  ) AS publications_column_contract,
  (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'collection_records' AND index_name = 'PRIMARY') AS records_primary,
  (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'collection_records' AND index_name = 'collection_records_slug_unique') AS records_slug_unique,
  (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'collection_records' AND index_name = 'collection_records_group_locale_unique') AS records_group_locale_unique,
  (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'collection_records' AND index_name = 'collection_records_order_idx') AS records_order,
  (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'collection_records' AND index_name = 'collection_records_source_idx') AS records_source,
  (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'collection_publications' AND index_name = 'PRIMARY') AS publications_primary,
  (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'collection_publications' AND index_name = 'collection_publications_record_unique') AS publications_record_unique,
  (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'collection_publications' AND index_name = 'collection_publications_slug_unique') AS publications_slug_unique,
  (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'collection_publications' AND index_name = 'collection_publications_date_idx') AS publications_date,
  (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name IN ('collection_records', 'collection_publications') AND sub_part IS NOT NULL) AS prefix_parts,
  (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'collection_records') AS records_fk_count,
  (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'collection_publications') AS publications_fk_count,
  (SELECT GROUP_CONCAT(CONCAT(kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', REPLACE(UPPER(rc.delete_rule), ' ', '')) ORDER BY kcu.constraint_name SEPARATOR '|')
    FROM information_schema.key_column_usage AS kcu
    JOIN information_schema.referential_constraints AS rc
      ON rc.constraint_schema = kcu.constraint_schema
      AND rc.constraint_name = kcu.constraint_name
      AND rc.table_name = kcu.table_name
    WHERE kcu.table_schema = DATABASE()
      AND kcu.table_name = 'collection_records'
      AND kcu.column_name = 'locale'
      AND kcu.referenced_table_name IS NOT NULL) AS records_locale_fk,
  (SELECT GROUP_CONCAT(CONCAT(kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', REPLACE(UPPER(rc.delete_rule), ' ', '')) ORDER BY kcu.constraint_name SEPARATOR '|')
    FROM information_schema.key_column_usage AS kcu
    JOIN information_schema.referential_constraints AS rc
      ON rc.constraint_schema = kcu.constraint_schema
      AND rc.constraint_name = kcu.constraint_name
      AND rc.table_name = kcu.table_name
    WHERE kcu.table_schema = DATABASE()
      AND kcu.table_name = 'collection_publications'
      AND kcu.column_name = 'record_id'
      AND kcu.referenced_table_name IS NOT NULL) AS publications_record_fk,
  (SELECT GROUP_CONCAT(CONCAT(kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', REPLACE(UPPER(rc.delete_rule), ' ', '')) ORDER BY kcu.constraint_name SEPARATOR '|')
    FROM information_schema.key_column_usage AS kcu
    JOIN information_schema.referential_constraints AS rc
      ON rc.constraint_schema = kcu.constraint_schema
      AND rc.constraint_name = kcu.constraint_name
      AND rc.table_name = kcu.table_name
    WHERE kcu.table_schema = DATABASE()
      AND kcu.table_name = 'collection_publications'
      AND kcu.column_name = 'locale'
      AND kcu.referenced_table_name IS NOT NULL) AS publications_locale_fk
)
SELECT
  CASE WHEN table_count = 2
    AND UPPER(records_engine) = 'INNODB' AND UPPER(publications_engine) = 'INNODB'
    AND records_column_count = 19 AND publications_column_count = 11
    AND records_column_contract = 19 AND publications_column_contract = 11
    AND records_column_order = 'id,collection_id,locale,translation_group_id,source_id,status,slug,title,sort_key,tags,payload,needs_review,translation_status,source_content_hash,source_snapshot,lock_version,created_by,created_at,updated_at'
    AND publications_column_order = 'id,record_id,collection_id,locale,slug,title,tags,snapshot,published_at,first_published_at,published_by'
    AND records_primary = '0:id' AND publications_primary = '0:id'
    AND records_slug_unique = '0:collection_id,0:locale,0:slug'
    AND records_group_locale_unique = '0:translation_group_id,0:locale'
    AND records_order = '1:collection_id,1:locale,1:sort_key'
    AND records_source = '1:source_id'
    AND publications_record_unique = '0:record_id'
    AND publications_slug_unique = '0:collection_id,0:locale,0:slug'
    AND publications_date = '1:collection_id,1:locale,1:first_published_at'
    AND prefix_parts = 0
    AND records_fk_count = 1 AND publications_fk_count = 2
    AND records_locale_fk IN ('site_locales.code:RESTRICT', 'site_locales.code:NOACTION')
    AND publications_record_fk = 'collection_records.id:CASCADE'
    AND publications_locale_fk IN ('site_locales.code:RESTRICT', 'site_locales.code:NOACTION')
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN table_count = 2
    AND UPPER(records_engine) = 'INNODB' AND UPPER(publications_engine) = 'INNODB'
    AND records_column_count = 19 AND publications_column_count = 11
    AND records_column_contract = 19 AND publications_column_contract = 11
    AND records_column_order = 'id,collection_id,locale,translation_group_id,source_id,status,slug,title,sort_key,tags,payload,needs_review,translation_status,source_content_hash,source_snapshot,lock_version,created_by,created_at,updated_at'
    AND publications_column_order = 'id,record_id,collection_id,locale,slug,title,tags,snapshot,published_at,first_published_at,published_by'
    AND records_primary = '0:id' AND publications_primary = '0:id'
    AND records_slug_unique = '0:collection_id,0:locale,0:slug'
    AND records_group_locale_unique = '0:translation_group_id,0:locale'
    AND records_order = '1:collection_id,1:locale,1:sort_key'
    AND records_source = '1:source_id'
    AND publications_record_unique = '0:record_id'
    AND publications_slug_unique = '0:collection_id,0:locale,0:slug'
    AND publications_date = '1:collection_id,1:locale,1:first_published_at'
    AND prefix_parts = 0
    AND records_fk_count = 1 AND publications_fk_count = 2
    AND records_locale_fk IN ('site_locales.code:RESTRICT', 'site_locales.code:NOACTION')
    AND publications_record_fk = 'collection_records.id:CASCADE'
    AND publications_locale_fk IN ('site_locales.code:RESTRICT', 'site_locales.code:NOACTION')
  THEN 'ready' ELSE 'The collection tables, exact column definitions, indexes, or foreign keys are incomplete.' END AS message
FROM shape;
