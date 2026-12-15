/* Terminal pseudonymous authentication records are reconciliation evidence.
 * Refuse rollback once any flow has been created. */
LOCK TABLES booking_public_reservation_resume_flows WRITE, booking_public_reservation_completion_proofs READ, booking_resources READ, booking_quotes READ, booking_holds READ, booking_reservation_intakes READ;
SET @booking_0010_resume_flow_count = (SELECT COUNT(*) FROM booking_public_reservation_resume_flows);
SET @booking_0010_confirm_proof_count = (SELECT COUNT(*) FROM booking_public_reservation_completion_proofs WHERE public_protocol_id = 'booking.public-reservation.confirm');
/* v10 expiry cleanup may retain released holds after expiry; v9 cannot. */
SET @booking_0010_hold_v9_incompatible_count = (SELECT COUNT(*) FROM booking_holds WHERE NOT (
  created_at <= updated_at AND updated_at < expires_at
  AND (released_at IS NULL OR released_at = updated_at)
  AND (confirmed_at IS NULL OR confirmed_at = updated_at)
));
SET @booking_0010_resume_drop = IF(@booking_0010_resume_flow_count = 0 AND @booking_0010_confirm_proof_count = 0 AND @booking_0010_hold_v9_incompatible_count = 0, 'DROP TABLE booking_public_reservation_resume_flows', 'DO 0');
PREPARE booking_0010_resume_drop_stmt FROM @booking_0010_resume_drop;
EXECUTE booking_0010_resume_drop_stmt;
DEALLOCATE PREPARE booking_0010_resume_drop_stmt;
UNLOCK TABLES;
DROP TEMPORARY TABLE IF EXISTS booking_0010_rollback_guard;
CREATE TEMPORARY TABLE booking_0010_rollback_guard (violation TINYINT NOT NULL, CONSTRAINT booking_0010_rollback_guard_ck CHECK (violation = 0)) ENGINE=InnoDB;
INSERT INTO booking_0010_rollback_guard (violation) SELECT IF(@booking_0010_resume_flow_count = 0 AND @booking_0010_confirm_proof_count = 0 AND @booking_0010_hold_v9_incompatible_count = 0, 0, 1);
DROP TEMPORARY TABLE booking_0010_rollback_guard;
ALTER TABLE booking_holds DROP INDEX booking_holds_resource_id_id_quote_hash_unique;
ALTER TABLE booking_quotes DROP INDEX booking_quotes_resource_id_snapshot_unique;
SET @booking_0010_holds_timestamp_order_rollback = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_holds DROP CONSTRAINT booking_holds_timestamp_order_ck, ADD CONSTRAINT booking_holds_timestamp_order_ck CHECK (created_at <= updated_at AND updated_at < expires_at AND (released_at IS NULL OR released_at = updated_at) AND (confirmed_at IS NULL OR confirmed_at = updated_at))',
  'ALTER TABLE booking_holds DROP CHECK booking_holds_timestamp_order_ck, ADD CONSTRAINT booking_holds_timestamp_order_ck CHECK (created_at <= updated_at AND updated_at < expires_at AND (released_at IS NULL OR released_at = updated_at) AND (confirmed_at IS NULL OR confirmed_at = updated_at))'
);
PREPARE booking_0010_holds_timestamp_order_rollback_stmt FROM @booking_0010_holds_timestamp_order_rollback;
EXECUTE booking_0010_holds_timestamp_order_rollback_stmt;
DEALLOCATE PREPARE booking_0010_holds_timestamp_order_rollback_stmt;
/* Both resume rows and the v10 confirmation protocol rows are absent above.
 * Restore the immutable v9 submit-only protocol shape. */
SET @booking_0010_completion_protocol_rollback = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_public_reservation_completion_proofs DROP CONSTRAINT booking_public_reservation_completion_proofs_protocol_ck, MODIFY public_protocol_id CHAR(33) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, ADD CONSTRAINT booking_public_reservation_completion_proofs_protocol_ck CHECK (public_protocol_id = ''booking.public-reservation.submit'')',
  'ALTER TABLE booking_public_reservation_completion_proofs DROP CHECK booking_public_reservation_completion_proofs_protocol_ck, MODIFY public_protocol_id CHAR(33) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, ADD CONSTRAINT booking_public_reservation_completion_proofs_protocol_ck CHECK (public_protocol_id = ''booking.public-reservation.submit'')'
);
PREPARE booking_0010_completion_protocol_rollback_stmt FROM @booking_0010_completion_protocol_rollback;
EXECUTE booking_0010_completion_protocol_rollback_stmt;
DEALLOCATE PREPARE booking_0010_completion_protocol_rollback_stmt;
