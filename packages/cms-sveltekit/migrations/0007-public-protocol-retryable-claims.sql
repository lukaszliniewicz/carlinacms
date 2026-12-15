/*
 * Extend the durable public-protocol claim state machine without changing its
 * storage shape. A retryable row is an unexpired, response-less claim whose
 * private token has been rotated by the guard before a transient dependency
 * failure is exposed to the browser.
 */
ALTER TABLE public_protocol_idempotency_claims
  DROP CONSTRAINT public_protocol_idempotency_status_ck,
  DROP CONSTRAINT public_protocol_idempotency_lifecycle_ck,
  ADD CONSTRAINT public_protocol_idempotency_status_ck
    CHECK (status IN ('claimed', 'retryable', 'completed')),
  ADD CONSTRAINT public_protocol_idempotency_lifecycle_ck CHECK (
    (status IN ('claimed', 'retryable') AND response_status IS NULL AND response IS NULL AND completed_at IS NULL)
    OR (status = 'completed' AND response_status BETWEEN 200 AND 499 AND response IS NOT NULL AND completed_at IS NOT NULL)
  );

ALTER TABLE public_protocol_audit_events
  DROP CONSTRAINT public_protocol_audit_outcome_ck,
  ADD CONSTRAINT public_protocol_audit_outcome_ck
    CHECK (outcome IN ('accepted', 'replayed', 'rejected', 'rate-limited', 'idempotency-conflict', 'idempotency-in-progress', 'durable-handoff-unproven', 'completed', 'retry-released'));
