/*
 * Opaque, short-lived review/resume flows for public Booking offers.  The
 * bearer token itself is never persisted; resume_token_hash is purpose-
 * separated keyed pseudonymous authentication material.  There is no party,
 * guest, email, address, CRM, payment, or provider linkage in this table.
 */
/* MySQL calls this DROP CHECK; MariaDB retains DROP CONSTRAINT. */
SET @booking_0010_completion_protocol_alter = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_public_reservation_completion_proofs DROP CONSTRAINT booking_public_reservation_completion_proofs_protocol_ck, MODIFY public_protocol_id CHAR(34) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, ADD CONSTRAINT booking_public_reservation_completion_proofs_protocol_ck CHECK (public_protocol_id IN (''booking.public-reservation.submit'', ''booking.public-reservation.confirm''))',
  'ALTER TABLE booking_public_reservation_completion_proofs DROP CHECK booking_public_reservation_completion_proofs_protocol_ck, MODIFY public_protocol_id CHAR(34) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, ADD CONSTRAINT booking_public_reservation_completion_proofs_protocol_ck CHECK (public_protocol_id IN (''booking.public-reservation.submit'', ''booking.public-reservation.confirm''))'
);
PREPARE booking_0010_completion_protocol_stmt FROM @booking_0010_completion_protocol_alter;
EXECUTE booking_0010_completion_protocol_stmt;
DEALLOCATE PREPARE booking_0010_completion_protocol_stmt;

/* Expiry cleanup may release a previously active hold after its deadline.
 * Preserve ordering, but do not require terminal maintenance before expiry. */
SET @booking_0010_holds_timestamp_order_alter = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_holds DROP CONSTRAINT booking_holds_timestamp_order_ck, ADD CONSTRAINT booking_holds_timestamp_order_ck CHECK (created_at <= updated_at AND expires_at > created_at AND (state <> ''active'' OR updated_at < expires_at) AND (released_at IS NULL OR (released_at = updated_at AND released_at >= created_at)) AND (confirmed_at IS NULL OR (confirmed_at = updated_at AND confirmed_at >= created_at AND confirmed_at < expires_at)))',
  'ALTER TABLE booking_holds DROP CHECK booking_holds_timestamp_order_ck, ADD CONSTRAINT booking_holds_timestamp_order_ck CHECK (created_at <= updated_at AND expires_at > created_at AND (state <> ''active'' OR updated_at < expires_at) AND (released_at IS NULL OR (released_at = updated_at AND released_at >= created_at)) AND (confirmed_at IS NULL OR (confirmed_at = updated_at AND confirmed_at >= created_at AND confirmed_at < expires_at)))'
);
PREPARE booking_0010_holds_timestamp_order_stmt FROM @booking_0010_holds_timestamp_order_alter;
EXECUTE booking_0010_holds_timestamp_order_stmt;
DEALLOCATE PREPARE booking_0010_holds_timestamp_order_stmt;

/* MySQL requires referenced composite keys to be unique.  These are minimal
 * v10 parent identities for the resume aggregate, separate from the longer
 * date-bound keys retained by holds/intakes. */
ALTER TABLE booking_quotes
  ADD CONSTRAINT booking_quotes_resource_id_snapshot_unique
    UNIQUE (resource_id, id, snapshot_hash);
ALTER TABLE booking_holds
  ADD CONSTRAINT booking_holds_resource_id_id_quote_hash_unique
    UNIQUE (resource_id, id, quote_id, quote_snapshot_hash);

CREATE TABLE booking_public_reservation_resume_flows (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  resume_key_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  resume_token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  resource_id VARCHAR(36) NOT NULL,
  quote_id VARCHAR(36) NOT NULL,
  quote_snapshot_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  hold_id VARCHAR(36) NOT NULL,
  intake_id VARCHAR(36) NOT NULL,
  locale VARCHAR(35) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  public_protocol_correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'active',
  expires_at DATETIME(6) NOT NULL,
  completed_at DATETIME(6) NULL,
  revoked_at DATETIME(6) NULL,
  lock_version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT booking_public_resume_flows_pk PRIMARY KEY (id),
  CONSTRAINT booking_public_resume_flows_resource_fk FOREIGN KEY (resource_id) REFERENCES booking_resources(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT booking_public_resume_flows_quote_fk FOREIGN KEY (resource_id, quote_id, quote_snapshot_hash) REFERENCES booking_quotes(resource_id, id, snapshot_hash) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT booking_public_resume_flows_hold_fk FOREIGN KEY (resource_id, hold_id, quote_id, quote_snapshot_hash) REFERENCES booking_holds(resource_id, id, quote_id, quote_snapshot_hash) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT booking_public_resume_flows_intake_fk FOREIGN KEY (intake_id) REFERENCES booking_reservation_intakes(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE KEY booking_public_resume_flows_key_hash_unique (resume_key_id, resume_token_hash),
  UNIQUE KEY booking_public_resume_flows_intake_unique (intake_id),
  KEY booking_public_resume_flows_quote_fk_idx (resource_id, quote_id, quote_snapshot_hash),
  KEY booking_public_resume_flows_hold_fk_idx (resource_id, hold_id, quote_id, quote_snapshot_hash),
  KEY booking_public_resume_flows_lookup_idx (resume_key_id, resume_token_hash, locale, state, expires_at, id),
  KEY booking_public_resume_flows_expiry_idx (state, expires_at, id),
  CONSTRAINT booking_public_resume_flows_id_uuid_ck CHECK (id REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT booking_public_resume_flows_key_id_ck CHECK (resume_key_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'),
  CONSTRAINT booking_public_resume_flows_hash_ck CHECK (resume_token_hash REGEXP '^[0-9a-f]{64}$' AND quote_snapshot_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT booking_public_resume_flows_locale_ck CHECK (locale REGEXP '^[A-Za-z][A-Za-z0-9-]{0,34}$'),
  CONSTRAINT booking_public_resume_flows_correlation_ck CHECK (public_protocol_correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'),
  CONSTRAINT booking_public_resume_flows_nonblank_ck CHECK (CHAR_LENGTH(TRIM(resource_id)) > 0 AND CHAR_LENGTH(TRIM(quote_id)) > 0 AND CHAR_LENGTH(TRIM(hold_id)) > 0 AND CHAR_LENGTH(TRIM(intake_id)) > 0),
  CONSTRAINT booking_public_resume_flows_state_ck CHECK (state IN ('active', 'completed', 'expired', 'revoked')),
  CONSTRAINT booking_public_resume_flows_lifecycle_ck CHECK ((state = 'active' AND completed_at IS NULL AND revoked_at IS NULL) OR (state = 'completed' AND completed_at IS NOT NULL AND revoked_at IS NULL) OR (state = 'expired' AND completed_at IS NULL AND revoked_at IS NULL) OR (state = 'revoked' AND completed_at IS NULL AND revoked_at IS NOT NULL)),
  CONSTRAINT booking_public_resume_flows_lock_ck CHECK (lock_version >= 1),
  CONSTRAINT booking_public_resume_flows_timestamp_domain_ck CHECK (expires_at >= '1000-01-01 00:00:00.000000' AND expires_at <= '9999-12-31 23:59:59.999999' AND created_at >= '1000-01-01 00:00:00.000000' AND created_at <= '9999-12-31 23:59:59.999999' AND updated_at >= '1000-01-01 00:00:00.000000' AND updated_at <= '9999-12-31 23:59:59.999999' AND (completed_at IS NULL OR (completed_at >= '1000-01-01 00:00:00.000000' AND completed_at <= '9999-12-31 23:59:59.999999')) AND (revoked_at IS NULL OR (revoked_at >= '1000-01-01 00:00:00.000000' AND revoked_at <= '9999-12-31 23:59:59.999999'))),
  CONSTRAINT booking_public_resume_flows_timestamp_order_ck CHECK (expires_at >= created_at AND updated_at >= created_at AND (completed_at IS NULL OR (completed_at >= created_at AND completed_at <= updated_at)) AND (revoked_at IS NULL OR (revoked_at >= created_at AND revoked_at <= updated_at)))
) ENGINE=InnoDB;
