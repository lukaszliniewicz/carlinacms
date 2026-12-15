/*
 * Serialized private booking holds and confirmed reservations.
 *
 * Holds are quote-bound, expiring state. Reservations are created only by
 * confirming an active, unexpired hold. Neither table contains guest identity,
 * payment, provider, or public-booking data.
 */
ALTER TABLE booking_quotes
  ADD CONSTRAINT booking_quotes_resource_id_hash_dates_unique
    UNIQUE (resource_id, id, snapshot_hash, arrival, departure);

CREATE TABLE booking_holds (
  id VARCHAR(36) NOT NULL,
  resource_id VARCHAR(36) NOT NULL,
  quote_id VARCHAR(36) NOT NULL,
  quote_snapshot_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  arrival DATE NOT NULL,
  departure DATE NOT NULL,
  state VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'active',
  expires_at DATETIME(6) NOT NULL,
  released_at DATETIME(6) NULL,
  confirmed_at DATETIME(6) NULL,
  lock_version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT booking_holds_pk PRIMARY KEY (id),
  CONSTRAINT booking_holds_resource_fk
    FOREIGN KEY (resource_id) REFERENCES booking_resources(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT booking_holds_quote_fk
    FOREIGN KEY (resource_id, quote_id, quote_snapshot_hash, arrival, departure)
    REFERENCES booking_quotes(resource_id, id, snapshot_hash, arrival, departure)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT booking_holds_quote_unique UNIQUE (quote_id),
  CONSTRAINT booking_holds_resource_id_quote_hash_dates_unique
    UNIQUE (resource_id, id, quote_id, quote_snapshot_hash, arrival, departure),
  INDEX booking_holds_resource_state_dates_idx
    (resource_id, state, arrival, departure, id),
  INDEX booking_holds_resource_state_expiry_idx
    (resource_id, state, expires_at, id),
  CONSTRAINT booking_holds_hash_ck
    CHECK (quote_snapshot_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT booking_holds_dates_ck
    CHECK (arrival >= '1000-01-01' AND departure <= '9999-12-31' AND departure > arrival),
  CONSTRAINT booking_holds_state_ck
    CHECK (state IN ('active', 'released', 'confirmed')),
  CONSTRAINT booking_holds_lifecycle_ck
    CHECK (
      (state = 'active' AND released_at IS NULL AND confirmed_at IS NULL)
      OR (state = 'released' AND released_at IS NOT NULL AND confirmed_at IS NULL)
      OR (state = 'confirmed' AND released_at IS NULL AND confirmed_at IS NOT NULL)
    ),
  CONSTRAINT booking_holds_timestamp_domain_ck
    CHECK (
      expires_at >= '1000-01-01 00:00:00'
      AND expires_at <= '9999-12-31 23:59:59.999999'
      AND created_at >= '1000-01-01 00:00:00'
      AND created_at <= '9999-12-31 23:59:59.999999'
      AND updated_at >= '1000-01-01 00:00:00'
      AND updated_at <= '9999-12-31 23:59:59.999999'
      AND (released_at IS NULL OR (released_at >= '1000-01-01 00:00:00' AND released_at <= '9999-12-31 23:59:59.999999'))
      AND (confirmed_at IS NULL OR (confirmed_at >= '1000-01-01 00:00:00' AND confirmed_at <= '9999-12-31 23:59:59.999999'))
    ),
  CONSTRAINT booking_holds_timestamp_order_ck
    CHECK (
      created_at <= updated_at
      AND updated_at < expires_at
      AND (released_at IS NULL OR released_at = updated_at)
      AND (confirmed_at IS NULL OR confirmed_at = updated_at)
    ),
  CONSTRAINT booking_holds_lock_ck CHECK (lock_version >= 1)
) ENGINE=InnoDB;
CREATE TABLE booking_reservations (
  id VARCHAR(36) NOT NULL,
  resource_id VARCHAR(36) NOT NULL,
  hold_id VARCHAR(36) NOT NULL,
  quote_id VARCHAR(36) NOT NULL,
  quote_snapshot_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  arrival DATE NOT NULL,
  departure DATE NOT NULL,
  state VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'confirmed',
  lock_version INT UNSIGNED NOT NULL DEFAULT 1,
  confirmed_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT booking_reservations_pk PRIMARY KEY (id),
  CONSTRAINT booking_reservations_hold_fk
    FOREIGN KEY (resource_id, hold_id, quote_id, quote_snapshot_hash, arrival, departure)
    REFERENCES booking_holds(resource_id, id, quote_id, quote_snapshot_hash, arrival, departure)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT booking_reservations_hold_unique UNIQUE (hold_id),
  INDEX booking_reservations_resource_state_dates_idx
    (resource_id, state, arrival, departure, id),
  INDEX booking_reservations_quote_idx
    (resource_id, quote_id, quote_snapshot_hash, id),
  CONSTRAINT booking_reservations_hash_ck
    CHECK (quote_snapshot_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT booking_reservations_dates_ck
    CHECK (arrival >= '1000-01-01' AND departure <= '9999-12-31' AND departure > arrival),
  CONSTRAINT booking_reservations_state_ck CHECK (state = 'confirmed'),
  CONSTRAINT booking_reservations_timestamp_domain_ck
    CHECK (
      confirmed_at >= '1000-01-01 00:00:00'
      AND confirmed_at <= '9999-12-31 23:59:59.999999'
      AND created_at >= '1000-01-01 00:00:00'
      AND created_at <= '9999-12-31 23:59:59.999999'
      AND updated_at >= '1000-01-01 00:00:00'
      AND updated_at <= '9999-12-31 23:59:59.999999'
    ),
  CONSTRAINT booking_reservations_timestamp_order_ck
    CHECK (confirmed_at = created_at AND updated_at = created_at),
  CONSTRAINT booking_reservations_lock_ck CHECK (lock_version = 1)
) ENGINE=InnoDB;
