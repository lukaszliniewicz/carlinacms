/*
 * The package-owned migration may be applied to a schema-v6 site-history database
 * that already contains claims. Keep this generated site migration safe for
 * the same upgrade shape: add nullable, backfill from the earlier trustworthy
 * timestamp, then enforce NOT NULL and chronology.
 */
ALTER TABLE `public_protocol_idempotency_claims`
  ADD `received_at` datetime(6) NULL AFTER `claim_token_hash`;
--> statement-breakpoint
UPDATE `public_protocol_idempotency_claims`
SET `received_at` = CASE
  WHEN CAST(`created_at` AS datetime(6)) <= `claimed_at`
    THEN CAST(`created_at` AS datetime(6))
  ELSE `claimed_at`
END
WHERE `received_at` IS NULL;
--> statement-breakpoint
ALTER TABLE `public_protocol_idempotency_claims`
  MODIFY `received_at` datetime(6) NOT NULL;
--> statement-breakpoint
ALTER TABLE `public_protocol_idempotency_claims`
  ADD CONSTRAINT `public_protocol_idempotency_received_claimed_ck`
    CHECK (`public_protocol_idempotency_claims`.`received_at` <= `public_protocol_idempotency_claims`.`claimed_at`);
