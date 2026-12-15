/* Nullable matching mode preserves legacy rules and every immutable quote. */
ALTER TABLE booking_pricing_rules
  ADD COLUMN date_match VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD CONSTRAINT booking_pricing_rules_date_match_ck CHECK (date_match IS NULL OR (kind = 'minimum-stay' AND date_match IN ('arrival', 'any-night')));
