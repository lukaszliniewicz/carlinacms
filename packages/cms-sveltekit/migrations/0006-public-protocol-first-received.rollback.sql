/*
 * This timestamp is execution-only. A completed row may lose it because the
 * old package can replay its stored response without rerunning the command.
 * Claimed rows must be retained: an in-flight command may still need its
 * original receipt time. The exclusive table lock serializes the count with
 * the conditional ALTER; it is released before the deliberate guard failure.
 */
LOCK TABLES public_protocol_idempotency_claims WRITE;

SET @sveltekit_0006_claimed_count = (
  SELECT COUNT(*) FROM public_protocol_idempotency_claims WHERE status = 'claimed'
);
SET @sveltekit_0006_drop = IF(
  @sveltekit_0006_claimed_count = 0,
  'ALTER TABLE public_protocol_idempotency_claims DROP CONSTRAINT public_protocol_idempotency_received_claimed_ck, DROP COLUMN received_at',
  'DO 0'
);
PREPARE sveltekit_0006_drop_stmt FROM @sveltekit_0006_drop;
EXECUTE sveltekit_0006_drop_stmt;
DEALLOCATE PREPARE sveltekit_0006_drop_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS sveltekit_0006_rollback_guard;
CREATE TEMPORARY TABLE sveltekit_0006_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT sveltekit_0006_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO sveltekit_0006_rollback_guard (violation)
  SELECT IF(@sveltekit_0006_claimed_count = 0, 0, 1);
DROP TEMPORARY TABLE sveltekit_0006_rollback_guard;
