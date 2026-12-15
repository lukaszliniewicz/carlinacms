/* Caller-controlled workflow traces are not recoverable; refuse rollback once used. */
DROP TEMPORARY TABLE IF EXISTS consent_0006_rollback_guard;
CREATE TEMPORARY TABLE consent_0006_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT consent_0006_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO consent_0006_rollback_guard (violation)
  SELECT 1 FROM consent_document_receipts LIMIT 1;
DROP TEMPORARY TABLE consent_0006_rollback_guard;

ALTER TABLE consent_document_receipts
  DROP CONSTRAINT consent_document_receipts_correlation_nonblank_ck,
  DROP COLUMN correlation_id,
  MODIFY occurred_at DATETIME NOT NULL;
