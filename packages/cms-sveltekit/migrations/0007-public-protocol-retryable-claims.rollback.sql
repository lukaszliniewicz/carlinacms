/*
 * Retryable rows are transient public-workflow state and cannot be safely
 * interpreted by the previous package. Serialize the count with both tables'
 * DDL. The temporary CHECK intentionally raises after locks are released when
 * retryable rows or their audit evidence remain, leaving the v8 schema
 * untouched. Audit evidence is never deleted by rollback.
 */
LOCK TABLES public_protocol_idempotency_claims WRITE, public_protocol_audit_events WRITE;

SET @sveltekit_0007_retryable_count = (
  SELECT COUNT(*) FROM public_protocol_idempotency_claims WHERE status = 'retryable'
);
SET @sveltekit_0007_retry_audit_count = (
  SELECT COUNT(*) FROM public_protocol_audit_events WHERE outcome = 'retry-released'
);
SET @sveltekit_0007_claim_restore = IF(
  @sveltekit_0007_retryable_count = 0 AND @sveltekit_0007_retry_audit_count = 0,
  'ALTER TABLE public_protocol_idempotency_claims DROP CONSTRAINT public_protocol_idempotency_status_ck, DROP CONSTRAINT public_protocol_idempotency_lifecycle_ck, ADD CONSTRAINT public_protocol_idempotency_status_ck CHECK (status IN (''claimed'', ''completed'')), ADD CONSTRAINT public_protocol_idempotency_lifecycle_ck CHECK ((status = ''claimed'' AND response_status IS NULL AND response IS NULL AND completed_at IS NULL) OR (status = ''completed'' AND response_status BETWEEN 200 AND 499 AND response IS NOT NULL AND completed_at IS NOT NULL))',
  'DO 0'
);
PREPARE sveltekit_0007_claim_restore_stmt FROM @sveltekit_0007_claim_restore;
EXECUTE sveltekit_0007_claim_restore_stmt;
DEALLOCATE PREPARE sveltekit_0007_claim_restore_stmt;

SET @sveltekit_0007_audit_restore = IF(
  @sveltekit_0007_retryable_count = 0 AND @sveltekit_0007_retry_audit_count = 0,
  'ALTER TABLE public_protocol_audit_events DROP CONSTRAINT public_protocol_audit_outcome_ck, ADD CONSTRAINT public_protocol_audit_outcome_ck CHECK (outcome IN (''accepted'', ''replayed'', ''rejected'', ''rate-limited'', ''idempotency-conflict'', ''idempotency-in-progress'', ''durable-handoff-unproven'', ''completed''))',
  'DO 0'
);
PREPARE sveltekit_0007_audit_restore_stmt FROM @sveltekit_0007_audit_restore;
EXECUTE sveltekit_0007_audit_restore_stmt;
DEALLOCATE PREPARE sveltekit_0007_audit_restore_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS sveltekit_0007_rollback_guard;
CREATE TEMPORARY TABLE sveltekit_0007_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT sveltekit_0007_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO sveltekit_0007_rollback_guard (violation)
  VALUES (IF(@sveltekit_0007_retryable_count = 0 AND @sveltekit_0007_retry_audit_count = 0, 0, 1));
DROP TEMPORARY TABLE sveltekit_0007_rollback_guard;
