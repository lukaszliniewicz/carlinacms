/* Booking v13: revisioned external availability constraints and publication evidence. */
ALTER TABLE booking_availability_blocks
  MODIFY COLUMN source_key VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  ADD COLUMN source_revision BIGINT UNSIGNED NOT NULL DEFAULT 0 AFTER source_key,
  ADD COLUMN source_evidence_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER source_revision,
  ADD COLUMN source_observed_at DATETIME(6) NULL AFTER source_evidence_hash,
  ADD CONSTRAINT booking_blocks_source_evidence_ck CHECK (
    (origin = 'manual' AND source_revision = 0 AND source_evidence_hash IS NULL AND source_observed_at IS NULL)
    OR
    (origin = 'external' AND CHAR_LENGTH(source_code) <= 64 AND (
      (source_revision = 0 AND source_evidence_hash IS NULL AND source_observed_at IS NULL)
      OR
      (source_revision BETWEEN 1 AND 9007199254740991 AND source_evidence_hash REGEXP '^[0-9a-f]{64}$' AND source_observed_at IS NOT NULL)
    ))
  );
