-- 0003 only copies the legacy columns over the News row, and every release
-- that ships with those columns reads them as the source of truth. There is
-- no earlier row value to restore, and dropping the row would break the
-- previous release's dual write, so this rollback leaves the table and its
-- rows in place. It fails closed only when the table it must leave behind is
-- gone. The guard table's column is a PRIMARY KEY because a temporary table
-- without one is rejected under MySQL's sql_require_primary_key.
SET @news_table_exists := NULL;
SET @news_table_exists := (
  SELECT COUNT(*) FROM information_schema.tables
   WHERE table_schema = DATABASE()
     AND table_name = 'news_configuration'
);
DROP TEMPORARY TABLE IF EXISTS news_0003_rollback_guard;
CREATE TEMPORARY TABLE news_0003_rollback_guard (
  violation TINYINT NOT NULL PRIMARY KEY,
  CONSTRAINT news_0003_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO news_0003_rollback_guard (violation)
  VALUES (IF(@news_table_exists = 1, 0, 1));
DROP TEMPORARY TABLE news_0003_rollback_guard;
