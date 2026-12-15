/* Guarded rollback: no pricing rows or pricing-plan command evidence may exist. */
DROP TEMPORARY TABLE IF EXISTS booking_0002_rollback_guard;
CREATE TEMPORARY TABLE booking_0002_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0002_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0002_rollback_guard (violation)
  SELECT IF(
    (SELECT COUNT(*) FROM booking_pricing_rules) = 0
    AND (SELECT COUNT(*) FROM booking_pricing_plans) = 0
    AND (SELECT COUNT(*) FROM booking_command_receipts WHERE entity_type = 'booking_pricing_plan') = 0,
    0, 1
  );
DROP TEMPORARY TABLE booking_0002_rollback_guard;
DROP TABLE IF EXISTS booking_pricing_rules;
DROP TABLE IF EXISTS booking_pricing_plans;
