/* Never discard new-kind rules or immutable quote history to roll back. Application writers must remain fenced. */
SET @booking_0022_drop_check = IF(
  LOWER(CONCAT(@@version, ' ', @@version_comment)) LIKE '%mariadb%',
  'DROP CONSTRAINT', 'DROP CHECK'
);
LOCK TABLES booking_pricing_rules WRITE, booking_quotes READ;
SET @booking_0022_rollback_safe = (
  SELECT NOT EXISTS (SELECT 1 FROM booking_pricing_rules WHERE kind IN ('length-of-stay-discount', 'stay-discount-exclusion'))
  AND NOT EXISTS (
    SELECT 1 FROM booking_quotes
    WHERE JSON_SEARCH(snapshot, 'one', 'length-of-stay-discount', NULL, '$.pricingPlan.rules[*].kind') IS NOT NULL
       OR JSON_SEARCH(snapshot, 'one', 'stay-discount-exclusion', NULL, '$.pricingPlan.rules[*].kind') IS NOT NULL
  )
);
SET @booking_0022_rollback_ddl = IF(@booking_0022_rollback_safe, CONCAT(
  'ALTER TABLE booking_pricing_rules ',
  @booking_0022_drop_check,
  ' booking_pricing_rules_kind_ck, ADD CONSTRAINT booking_pricing_rules_kind_ck CHECK (kind IN (''nightly-base'', ''nightly-season'', ''nightly-date-override'', ''minimum-stay'', ''cleaning-fee'', ''occupancy-surcharge'', ''pet-surcharge'', ''full-payment-discount''))',
  ', ',
  @booking_0022_drop_check,
  ' booking_pricing_rules_kind_shape_ck, ADD CONSTRAINT booking_pricing_rules_kind_shape_ck CHECK ((kind = ''nightly-base'' AND rate_minor IS NOT NULL AND start_date IS NULL AND end_date IS NULL AND override_date IS NULL AND basis IS NULL AND amount_minor IS NULL AND min_guests IS NULL AND max_guests IS NULL AND included_guests IS NULL AND minimum_nights IS NULL AND discount_mode IS NULL AND basis_points IS NULL) OR (kind = ''nightly-season'' AND rate_minor IS NOT NULL AND start_date IS NOT NULL AND end_date IS NOT NULL AND override_date IS NULL AND basis IS NULL AND amount_minor IS NULL AND min_guests IS NULL AND max_guests IS NULL AND included_guests IS NULL AND minimum_nights IS NULL AND discount_mode IS NULL AND basis_points IS NULL) OR (kind = ''nightly-date-override'' AND rate_minor IS NOT NULL AND start_date IS NULL AND end_date IS NULL AND override_date IS NOT NULL AND weekday_mask IS NULL AND basis IS NULL AND amount_minor IS NULL AND min_guests IS NULL AND max_guests IS NULL AND included_guests IS NULL AND minimum_nights IS NULL AND discount_mode IS NULL AND basis_points IS NULL) OR (kind = ''minimum-stay'' AND rate_minor IS NULL AND override_date IS NULL AND basis IS NULL AND amount_minor IS NULL AND min_guests IS NULL AND max_guests IS NULL AND included_guests IS NULL AND minimum_nights IS NOT NULL AND discount_mode IS NULL AND basis_points IS NULL) OR (kind = ''cleaning-fee'' AND rate_minor IS NULL AND start_date IS NULL AND end_date IS NULL AND override_date IS NULL AND weekday_mask IS NULL AND basis IS NOT NULL AND amount_minor IS NOT NULL AND included_guests IS NULL AND minimum_nights IS NULL AND discount_mode IS NULL AND basis_points IS NULL) OR (kind = ''occupancy-surcharge'' AND rate_minor IS NULL AND start_date IS NULL AND end_date IS NULL AND override_date IS NULL AND weekday_mask IS NULL AND basis IS NOT NULL AND amount_minor IS NOT NULL AND min_guests IS NULL AND max_guests IS NULL AND included_guests IS NOT NULL AND minimum_nights IS NULL AND discount_mode IS NULL AND basis_points IS NULL) OR (kind = ''pet-surcharge'' AND rate_minor IS NULL AND start_date IS NULL AND end_date IS NULL AND override_date IS NULL AND weekday_mask IS NULL AND basis IS NOT NULL AND amount_minor IS NOT NULL AND min_guests IS NULL AND max_guests IS NULL AND included_guests IS NULL AND minimum_nights IS NULL AND discount_mode IS NULL AND basis_points IS NULL) OR (kind = ''full-payment-discount'' AND rate_minor IS NULL AND start_date IS NULL AND end_date IS NULL AND override_date IS NULL AND weekday_mask IS NULL AND basis IS NULL AND min_guests IS NULL AND max_guests IS NULL AND included_guests IS NULL AND minimum_nights IS NULL AND discount_mode IS NOT NULL AND ((discount_mode = ''fixed-minor'' AND amount_minor IS NOT NULL AND basis_points IS NULL) OR (discount_mode = ''basis-points'' AND amount_minor IS NULL AND basis_points IS NOT NULL))))'
), 'DO 0');
PREPARE booking_0022_rollback_stmt FROM @booking_0022_rollback_ddl;
EXECUTE booking_0022_rollback_stmt;
DEALLOCATE PREPARE booking_0022_rollback_stmt;
UNLOCK TABLES;
DROP TEMPORARY TABLE IF EXISTS booking_0022_rollback_guard;
CREATE TEMPORARY TABLE booking_0022_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0022_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0022_rollback_guard (violation)
SELECT IF(@booking_0022_rollback_safe, 0, 1);
DROP TEMPORARY TABLE booking_0022_rollback_guard;
