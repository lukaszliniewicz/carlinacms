/* Persist only a provider-neutral commitment for the normalized reconciliation
 * evidence. NULL remains valid for legacy rows; new service writes are never
 * NULL and reconciliation refuses legacy rows without a commitment. */
ALTER TABLE payments_provider_events
  ADD COLUMN reconciliation_fingerprint CHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NULL
    AFTER occurred_at,
  ADD CONSTRAINT payments_provider_events_reconciliation_fingerprint_ck
    CHECK (
      reconciliation_fingerprint IS NULL
      OR reconciliation_fingerprint REGEXP '^[0-9a-f]{64}$'
    );
