/*
 * Restore the v6 whole-second default only when no v7-created timestamp would
 * lose precision. The chronology check is removed in the same schema change;
 * no other receipt invariant or column is touched.
 */
DROP TEMPORARY TABLE IF EXISTS consent_0007_rollback_guard;
CREATE TEMPORARY TABLE consent_0007_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT consent_0007_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;

INSERT INTO consent_0007_rollback_guard (violation)
  SELECT 1
    FROM consent_document_receipts
   WHERE MICROSECOND(created_at) <> 0
   LIMIT 1;

DROP TEMPORARY TABLE consent_0007_rollback_guard;

ALTER TABLE consent_document_receipts
  DROP CONSTRAINT consent_document_receipts_timestamp_order_ck,
  MODIFY created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
