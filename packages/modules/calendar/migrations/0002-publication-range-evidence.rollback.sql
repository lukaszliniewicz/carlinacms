/* Preserve legacy unknown-range rows. Range-bearing publication evidence
 * forbids rollback. The one locked snapshot governs the conditional DDL. */
LOCK TABLES calendar_publications WRITE;
SET @calendar_0002_rollback_safe = (
  SELECT COUNT(*) FROM calendar_publications
  WHERE start_date IS NOT NULL OR end_date IS NOT NULL
) = 0;
SET @calendar_0002_rollback_ddl = IF(
  @calendar_0002_rollback_safe,
  'ALTER TABLE calendar_publications DROP CONSTRAINT calendar_publications_dates_ck, DROP COLUMN end_date, DROP COLUMN start_date',
  'DO 0'
);
PREPARE calendar_0002_rollback_stmt FROM @calendar_0002_rollback_ddl;
EXECUTE calendar_0002_rollback_stmt;
DEALLOCATE PREPARE calendar_0002_rollback_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0002_calendar_rollback_guard;
CREATE TEMPORARY TABLE carlinacms_0002_calendar_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT calendar_0002_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0002_calendar_rollback_guard (violation)
VALUES (IF(@calendar_0002_rollback_safe, 0, 1));
DROP TEMPORARY TABLE carlinacms_0002_calendar_rollback_guard;
