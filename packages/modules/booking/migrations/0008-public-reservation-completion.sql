/*
 * Booking-owned durable completion evidence for the public reservation
 * protocol.  A row is inserted only after a reservation has been confirmed,
 * in the same transaction as that confirmation.  It is completed-only and
 * contains no guest, request, token, or provider payload data.
 *
 * One reservation may have at most one public completion proof.  That
 * reservation UNIQUE contract is intentional: a retry reuses the guard's
 * correlation and durable handoff proof instead of creating another proof.
 */
CREATE TABLE booking_public_reservation_completion_proofs (
  handoff_proof_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reservation_id VARCHAR(36) NOT NULL,
  public_protocol_id CHAR(33) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  completed_at DATETIME(6) NOT NULL,
  CONSTRAINT booking_public_reservation_completion_proofs_pk PRIMARY KEY (handoff_proof_id),
  CONSTRAINT booking_public_reservation_completion_proofs_reservation_fk FOREIGN KEY (reservation_id) REFERENCES booking_reservations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE KEY booking_public_reservation_completion_proofs_reservation_unique (reservation_id),
  UNIQUE KEY booking_public_completion_protocol_correlation_unique (public_protocol_id, correlation_id),
  CONSTRAINT booking_public_reservation_completion_proofs_handoff_uuid_ck CHECK (handoff_proof_id REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT booking_public_reservation_completion_reservation_nonblank_ck CHECK (CHAR_LENGTH(TRIM(reservation_id)) > 0),
  CONSTRAINT booking_public_reservation_completion_proofs_protocol_ck CHECK (public_protocol_id = 'booking.public-reservation.submit'),
  CONSTRAINT booking_public_reservation_completion_proofs_correlation_ck CHECK (correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'),
  CONSTRAINT booking_public_reservation_completion_proofs_timestamp_domain_ck CHECK (created_at >= '1000-01-01 00:00:00.000000' AND created_at <= '9999-12-31 23:59:59.999999' AND completed_at >= '1000-01-01 00:00:00.000000' AND completed_at <= '9999-12-31 23:59:59.999999'),
  CONSTRAINT booking_public_reservation_completion_proofs_timestamp_order_ck CHECK (completed_at >= created_at)
) ENGINE=InnoDB;
