/*
 * Consent 0007 preserves the legal-receipt chronology at microsecond
 * precision. The v6 column was whole-second precision, so first widen the
 * column, then repair only sub-second inversions caused by the legacy
 * whole-second default, and finally enforce the invariant for future writes.
 * Preflight rejects larger inversions because their provenance cannot be
 * inferred safely.
 */
ALTER TABLE consent_document_receipts
  MODIFY created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);

UPDATE consent_document_receipts
   SET created_at = occurred_at
 WHERE created_at < occurred_at
   AND occurred_at < DATE_ADD(created_at, INTERVAL 1 SECOND);

ALTER TABLE consent_document_receipts
  ADD CONSTRAINT consent_document_receipts_timestamp_order_ck
    CHECK (created_at >= occurred_at);
