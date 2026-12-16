/*
 * Collection drafts and publications are user-authored content and cannot be
 * safely interpreted by the previous package. Serialize row counts with both
 * tables' DDL, the media usage protection evidence and any site table
 * that references them. The conditional DROP
 * statements execute using prepared statements while the lock is held; both
 * supported engines permit DDL on write-locked tables here. The temporary
 * CHECK intentionally raises after locks are released when collection rows or
 * their media usage evidence remain, leaving the v9 schema and data untouched.
 */
LOCK TABLES collection_publications WRITE, collection_records WRITE, media_usages READ;

SET @sveltekit_0008_publication_count = (
  SELECT COUNT(*) FROM collection_publications
);
SET @sveltekit_0008_record_count = (
  SELECT COUNT(*) FROM collection_records
);
SET @sveltekit_0008_media_usage_count = (
  SELECT COUNT(*) FROM media_usages WHERE owner_type = 'collection_record'
);
-- A site table that references the collection tables would refuse the
-- second DROP after the first succeeded; refuse before dropping either.
SET @sveltekit_0008_foreign_reference_count = (
  SELECT COUNT(*)
  FROM information_schema.referential_constraints
  WHERE constraint_schema = DATABASE()
    AND referenced_table_name IN ('collection_records', 'collection_publications')
    AND table_name <> 'collection_publications'
);
SET @sveltekit_0008_drop_publications = IF(
  @sveltekit_0008_publication_count = 0
    AND @sveltekit_0008_record_count = 0
    AND @sveltekit_0008_media_usage_count = 0
    AND @sveltekit_0008_foreign_reference_count = 0,
  'DROP TABLE collection_publications',
  'DO 0'
);
PREPARE sveltekit_0008_drop_publications_stmt FROM @sveltekit_0008_drop_publications;
EXECUTE sveltekit_0008_drop_publications_stmt;
DEALLOCATE PREPARE sveltekit_0008_drop_publications_stmt;

SET @sveltekit_0008_drop_records = IF(
  @sveltekit_0008_publication_count = 0
    AND @sveltekit_0008_record_count = 0
    AND @sveltekit_0008_media_usage_count = 0
    AND @sveltekit_0008_foreign_reference_count = 0,
  'DROP TABLE collection_records',
  'DO 0'
);
PREPARE sveltekit_0008_drop_records_stmt FROM @sveltekit_0008_drop_records;
EXECUTE sveltekit_0008_drop_records_stmt;
DEALLOCATE PREPARE sveltekit_0008_drop_records_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS sveltekit_0008_rollback_guard;
CREATE TEMPORARY TABLE sveltekit_0008_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT sveltekit_0008_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO sveltekit_0008_rollback_guard (violation)
  VALUES (IF(
    @sveltekit_0008_publication_count = 0
      AND @sveltekit_0008_record_count = 0
      AND @sveltekit_0008_media_usage_count = 0
      AND @sveltekit_0008_foreign_reference_count = 0,
    0,
    1
  ));
DROP TEMPORARY TABLE sveltekit_0008_rollback_guard;
