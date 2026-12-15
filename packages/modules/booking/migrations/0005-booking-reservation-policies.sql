/*
 * Quote-bound reservation policy snapshots. A policy is controller-authored
 * machine data only: legal terms, CRM identity, and payment-provider data do
 * not belong in this module.
 */
CREATE TABLE booking_reservation_policies (
  id VARCHAR(36) NOT NULL,
  resource_id VARCHAR(36) NOT NULL,
  label VARCHAR(255) NOT NULL,
  state VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',
  active_resource_id VARCHAR(36) NULL,
  policy_version INT UNSIGNED NOT NULL DEFAULT 1,
  snapshot_version VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  snapshot_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  snapshot JSON NOT NULL,
  lock_version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  published_at DATETIME(6) NULL,
  retired_at DATETIME(6) NULL,
  CONSTRAINT booking_reservation_policies_pk PRIMARY KEY (id),
  CONSTRAINT booking_reservation_policies_resource_fk FOREIGN KEY (resource_id) REFERENCES booking_resources(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT booking_reservation_policies_active_resource_fk FOREIGN KEY (active_resource_id) REFERENCES booking_resources(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE KEY booking_reservation_policies_resource_id_unique (resource_id, id),
  UNIQUE KEY booking_reservation_policies_resource_evidence_unique (resource_id, id, policy_version, snapshot_hash),
  UNIQUE KEY booking_reservation_policies_active_resource_unique (active_resource_id),
  INDEX booking_reservation_policies_resource_state_updated_idx (resource_id, state, updated_at, id),
  CONSTRAINT booking_reservation_policies_label_nonblank_ck CHECK (CHAR_LENGTH(TRIM(label)) > 0),
  CONSTRAINT booking_reservation_policies_state_ck CHECK (state IN ('draft', 'active', 'retired')),
  CONSTRAINT booking_reservation_policies_snapshot_version_ck CHECK (snapshot_version = 'booking-reservation-policy-v1'),
  CONSTRAINT booking_reservation_policies_snapshot_hash_ck CHECK (snapshot_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT booking_reservation_policies_snapshot_json_ck CHECK (JSON_VALID(snapshot)),
  CONSTRAINT booking_reservation_policies_snapshot_size_ck CHECK (OCTET_LENGTH(CAST(snapshot AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 1048576),
  CONSTRAINT booking_reservation_policies_lifecycle_ck CHECK ((state = 'draft' AND active_resource_id IS NULL AND published_at IS NULL AND retired_at IS NULL) OR (state = 'active' AND active_resource_id = resource_id AND published_at IS NOT NULL AND retired_at IS NULL) OR (state = 'retired' AND active_resource_id IS NULL AND published_at IS NOT NULL AND retired_at IS NOT NULL AND retired_at >= published_at)),
  CONSTRAINT booking_reservation_policies_lock_ck CHECK (lock_version >= 1),
  CONSTRAINT booking_reservation_policies_policy_version_ck CHECK (policy_version >= 1),
  CONSTRAINT booking_reservation_policies_timestamp_domain_ck CHECK (created_at >= '1000-01-01 00:00:00' AND created_at <= '9999-12-31 23:59:59.999999' AND updated_at >= '1000-01-01 00:00:00' AND updated_at <= '9999-12-31 23:59:59.999999' AND (published_at IS NULL OR (published_at >= '1000-01-01 00:00:00' AND published_at <= '9999-12-31 23:59:59.999999')) AND (retired_at IS NULL OR (retired_at >= '1000-01-01 00:00:00' AND retired_at <= '9999-12-31 23:59:59.999999'))),
  CONSTRAINT booking_reservation_policies_timestamp_order_ck CHECK (created_at <= updated_at AND (published_at IS NULL OR published_at >= created_at) AND (retired_at IS NULL OR retired_at >= published_at))
) ENGINE=InnoDB;

ALTER TABLE booking_quotes
  DROP CONSTRAINT booking_quotes_snapshot_version_ck,
  ADD CONSTRAINT booking_quotes_snapshot_version_ck CHECK (snapshot_version IN ('booking-quote-snapshot-v1', 'booking-quote-snapshot-v2')),
  ADD reservation_policy_id VARCHAR(36) NULL AFTER pricing_plan_version,
  ADD reservation_policy_version INT UNSIGNED NULL AFTER reservation_policy_id,
  ADD reservation_policy_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER reservation_policy_version,
  ADD CONSTRAINT booking_quotes_resource_policy_fk FOREIGN KEY (resource_id, reservation_policy_id, reservation_policy_version, reservation_policy_hash) REFERENCES booking_reservation_policies(resource_id, id, policy_version, snapshot_hash) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD INDEX booking_quotes_policy_evidence_idx (resource_id, reservation_policy_id, reservation_policy_version, reservation_policy_hash),
  ADD INDEX booking_quotes_policy_issued_idx (reservation_policy_id, issued_at, id),
  ADD CONSTRAINT booking_quotes_policy_shape_ck CHECK ((snapshot_version = 'booking-quote-snapshot-v1' AND reservation_policy_id IS NULL AND reservation_policy_version IS NULL AND reservation_policy_hash IS NULL) OR (snapshot_version = 'booking-quote-snapshot-v2' AND reservation_policy_id IS NOT NULL AND reservation_policy_version IS NOT NULL AND reservation_policy_hash REGEXP '^[0-9a-f]{64}$'));
