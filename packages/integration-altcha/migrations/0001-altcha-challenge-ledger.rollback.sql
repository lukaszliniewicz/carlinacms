/* A locked snapshot governs the destructive drop. An unsafe rollback is a
 * literal no-op and raises the named guard only after locks are released. */
LOCK TABLES altcha_challenges WRITE;
SET @altcha_0001_rollback_safe = (SELECT COUNT(*) FROM altcha_challenges) = 0;
SET @altcha_0001_rollback_drop = IF(
  @altcha_0001_rollback_safe,
  'DROP TABLE altcha_challenges',
  'DO 0'
);
PREPARE altcha_0001_rollback_drop_stmt FROM @altcha_0001_rollback_drop;
EXECUTE altcha_0001_rollback_drop_stmt;
DEALLOCATE PREPARE altcha_0001_rollback_drop_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_altcha_rollback_guard;
CREATE TEMPORARY TABLE carlinacms_0001_altcha_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT altcha_0001_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0001_altcha_rollback_guard (violation)
VALUES (IF(@altcha_0001_rollback_safe, 0, 1));
DROP TEMPORARY TABLE carlinacms_0001_altcha_rollback_guard;
