/* Booking v12: provider-neutral continuation of an existing public offer. */
ALTER TABLE booking_payment_holds
  ADD CONSTRAINT booking_payment_holds_resume_identity_unique UNIQUE (resource_id, id, quote_id, quote_snapshot_hash);

ALTER TABLE booking_public_reservation_resume_flows
  ADD COLUMN payment_hold_id VARCHAR(36) NULL AFTER hold_id,
  ADD COLUMN payment_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER public_protocol_correlation_id,
  ADD COLUMN details_public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER payment_public_protocol_correlation_id,
  ADD COLUMN stage VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'offer-review' AFTER state,
  ADD CONSTRAINT booking_public_resume_flows_payment_hold_unique UNIQUE (payment_hold_id),
  ADD KEY booking_public_resume_flows_payment_hold_fk_idx (resource_id, payment_hold_id, quote_id, quote_snapshot_hash),
  ADD CONSTRAINT booking_public_resume_flows_payment_hold_fk FOREIGN KEY (resource_id, payment_hold_id, quote_id, quote_snapshot_hash) REFERENCES booking_payment_holds(resource_id, id, quote_id, quote_snapshot_hash) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT booking_public_resume_flows_stage_ck CHECK (stage IN ('offer-review', 'payment-pending')),
  ADD CONSTRAINT booking_public_resume_flows_payment_correlation_ck CHECK (payment_public_protocol_correlation_id IS NULL OR payment_public_protocol_correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'),
  ADD CONSTRAINT booking_public_resume_flows_details_correlation_ck CHECK (details_public_protocol_correlation_id IS NULL OR details_public_protocol_correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'),
  ADD CONSTRAINT booking_public_resume_flows_payment_stage_ck CHECK ((stage = 'offer-review' AND payment_hold_id IS NULL AND payment_public_protocol_correlation_id IS NULL) OR (stage = 'payment-pending' AND payment_hold_id IS NOT NULL AND payment_public_protocol_correlation_id IS NOT NULL AND details_public_protocol_correlation_id IS NOT NULL));
