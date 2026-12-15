/*
 * Restore v7 precision only when every publication timestamp is whole-second.
 * Hold the write lock from inspection through the conditional ALTER. An unsafe
 * branch raises the guard error without changing data or shape; the executor's
 * connection cleanup releases its lock on failure.
 */
DROP TEMPORARY TABLE IF EXISTS consent_0008_rollback_guard;
CREATE TEMPORARY TABLE consent_0008_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT consent_0008_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;

LOCK TABLES consent_document_versions WRITE;
SET @consent_0008_rollback_safe = (
  SELECT COUNT(*) = 0
    FROM consent_document_versions
   WHERE MICROSECOND(effective_at) <> 0 OR MICROSECOND(published_at) <> 0
);
SET @consent_0008_rollback_ddl = IF(@consent_0008_rollback_safe,
  'ALTER TABLE consent_document_versions MODIFY effective_at DATETIME NULL, MODIFY published_at DATETIME NULL',
  'DO 0'
);
PREPARE consent_0008_rollback_stmt FROM @consent_0008_rollback_ddl;
EXECUTE consent_0008_rollback_stmt;
DEALLOCATE PREPARE consent_0008_rollback_stmt;

INSERT INTO consent_0008_rollback_guard (violation)
SELECT IF(@consent_0008_rollback_safe, 0, 1);
DROP TEMPORARY TABLE consent_0008_rollback_guard;
UNLOCK TABLES;
