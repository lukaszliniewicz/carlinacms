/*
 * Keep the first public-protocol receipt separate from the mutable lease
 * timestamp. Existing rows are backfilled from the earliest trustworthy
 * timestamp available to the v5 schema: the immutable second-precision row
 * creation time or the fractional lease claim time.
 */
ALTER TABLE public_protocol_idempotency_claims
  ADD COLUMN received_at DATETIME(6) NULL AFTER claim_token_hash;

UPDATE public_protocol_idempotency_claims
SET received_at = CASE
  WHEN CAST(created_at AS DATETIME(6)) <= claimed_at
    THEN CAST(created_at AS DATETIME(6))
  ELSE claimed_at
END
WHERE received_at IS NULL;

ALTER TABLE public_protocol_idempotency_claims
  MODIFY COLUMN received_at DATETIME(6) NOT NULL,
  ADD CONSTRAINT public_protocol_idempotency_received_claimed_ck
    CHECK (received_at <= claimed_at);
