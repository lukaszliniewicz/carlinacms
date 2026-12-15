/*
 * Consent 0006 adds the non-unique workflow trace to document receipts.
 * Historical rows cannot be assigned a truthful trace, so the preflight
 * requires an exact v5 receipt table with no existing evidence.
 */
ALTER TABLE consent_document_receipts
  MODIFY occurred_at DATETIME(6) NOT NULL,
  ADD COLUMN correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL
    AFTER request_id,
  ADD CONSTRAINT consent_document_receipts_correlation_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(correlation_id)) > 0);
