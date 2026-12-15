/* Never discard rules or immutable quote history. Application writers must remain fenced. */
SET @booking_0023_drop_check = IF(
  LOWER(CONCAT(@@version, ' ', @@version_comment)) LIKE '%mariadb%',
  'DROP CONSTRAINT', 'DROP CHECK'
);
LOCK TABLES booking_pricing_rules WRITE, booking_quotes READ;
SET @booking_0023_rollback_safe = (
  SELECT NOT EXISTS (SELECT 1 FROM booking_pricing_rules WHERE date_match IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM booking_quotes
    WHERE JSON_CONTAINS_PATH(snapshot, 'one', '$.pricingPlan.rules[*].dateMatch') = 1
  )
);
SET @booking_0023_rollback_ddl = IF(@booking_0023_rollback_safe, CONCAT(
  'ALTER TABLE booking_pricing_rules ', @booking_0023_drop_check,
  ' booking_pricing_rules_date_match_ck, DROP COLUMN date_match'
), 'DO 0');
PREPARE booking_0023_rollback_stmt FROM @booking_0023_rollback_ddl;
EXECUTE booking_0023_rollback_stmt;
DEALLOCATE PREPARE booking_0023_rollback_stmt;
UNLOCK TABLES;
DROP TEMPORARY TABLE IF EXISTS booking_0023_rollback_guard;
CREATE TEMPORARY TABLE booking_0023_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0023_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0023_rollback_guard (violation)
SELECT IF(@booking_0023_rollback_safe, 0, 1);
DROP TEMPORARY TABLE booking_0023_rollback_guard;
