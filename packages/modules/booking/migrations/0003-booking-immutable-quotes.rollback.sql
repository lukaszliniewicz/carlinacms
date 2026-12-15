/* Guarded rollback: quote rows and quote command evidence must be absent. */
DROP TEMPORARY TABLE IF EXISTS booking_0003_rollback_guard;
CREATE TEMPORARY TABLE booking_0003_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0003_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0003_rollback_guard (violation)
  SELECT IF(
    (SELECT COUNT(*) FROM booking_quotes) = 0
    AND (SELECT COUNT(*) FROM booking_command_receipts WHERE entity_type = 'booking_quote') = 0,
    0, 1
  );
DROP TEMPORARY TABLE booking_0003_rollback_guard;
DROP TABLE IF EXISTS booking_quotes;
ALTER TABLE booking_pricing_plans DROP INDEX booking_pricing_plans_resource_id_unique;
