/*
 * Booking's dependent privacy participant. This migration keeps only opaque
 * operation evidence and the minimum immutable legal evidence needed after
 * guest/contact snapshots have been erased. CRM remains the identity owner;
 * this schema intentionally has no party, token, IP, or free-text payload.
 */
CREATE TABLE booking_privacy_actions (
  id VARCHAR(36) NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  operation VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  outcome VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  family_commitment CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  canonical_version INT UNSIGNED NOT NULL,
  actor_id VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  retain_evidence BOOLEAN NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  completed_at DATETIME(6) NULL,
  CONSTRAINT booking_privacy_actions_pk PRIMARY KEY (id),
  UNIQUE KEY booking_privacy_actions_request_unique (request_id),
  INDEX booking_privacy_actions_operation_outcome_idx (operation, outcome, created_at, id),
  CONSTRAINT booking_privacy_actions_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(id)) > 0),
  CONSTRAINT booking_privacy_actions_request_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
  CONSTRAINT booking_privacy_actions_request_hash_ck CHECK (request_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT booking_privacy_actions_operation_ck CHECK (operation IN ('export', 'restrict', 'anonymize', 'place-legal-hold', 'release-legal-hold')),
  CONSTRAINT booking_privacy_actions_outcome_ck CHECK (outcome IN ('completed', 'pending', 'blocked', 'unavailable', 'not-found')),
  CONSTRAINT booking_privacy_actions_family_commitment_ck CHECK (family_commitment REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT booking_privacy_actions_canonical_version_ck CHECK (canonical_version >= 1),
  CONSTRAINT booking_privacy_actions_actor_nonblank_ck CHECK (CHAR_LENGTH(TRIM(actor_id)) > 0),
  CONSTRAINT booking_privacy_actions_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(audit_correlation_id)) > 0),
  CONSTRAINT booking_privacy_actions_retain_evidence_ck CHECK ((operation = 'anonymize' AND retain_evidence IN (0, 1)) OR (operation <> 'anonymize' AND retain_evidence IS NULL)),
  CONSTRAINT booking_privacy_actions_completed_pair_ck CHECK ((outcome = 'completed' AND completed_at IS NOT NULL) OR (outcome <> 'completed' AND completed_at IS NULL)),
  CONSTRAINT booking_privacy_actions_timestamp_domain_ck CHECK (created_at >= '1000-01-01 00:00:00.000000' AND created_at <= '9999-12-31 23:59:59.999999' AND (completed_at IS NULL OR (completed_at >= '1000-01-01 00:00:00.000000' AND completed_at <= '9999-12-31 23:59:59.999999'))),
  CONSTRAINT booking_privacy_actions_timestamp_order_ck CHECK (completed_at IS NULL OR completed_at >= created_at)
) ENGINE=InnoDB;

CREATE TABLE booking_privacy_action_blockers (
  action_id VARCHAR(36) NOT NULL,
  blocker_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT booking_privacy_action_blockers_pk PRIMARY KEY (action_id, blocker_code),
  CONSTRAINT booking_privacy_action_blockers_action_fk FOREIGN KEY (action_id) REFERENCES booking_privacy_actions(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  INDEX booking_privacy_action_blockers_blocker_idx (blocker_code, created_at, action_id),
  CONSTRAINT booking_privacy_action_blockers_action_nonblank_ck CHECK (CHAR_LENGTH(TRIM(action_id)) > 0),
  CONSTRAINT booking_privacy_action_blockers_code_ck CHECK (blocker_code IN ('participant-not-configured', 'participant-unavailable', 'subject-not-found', 'legal-hold-active', 'statutory-retention', 'external-retention', 'unsupported-operation', 'conflict', 'validation')),
  CONSTRAINT booking_privacy_action_blockers_timestamp_domain_ck CHECK (created_at >= '1000-01-01 00:00:00.000000' AND created_at <= '9999-12-31 23:59:59.999999')
) ENGINE=InnoDB;

CREATE TABLE booking_party_legal_hold_states (
  party_id VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  reason_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  placed_action_id VARCHAR(36) NOT NULL,
  placed_at DATETIME(6) NOT NULL,
  released_action_id VARCHAR(36) NULL,
  released_at DATETIME(6) NULL,
  lock_version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT booking_party_legal_hold_states_pk PRIMARY KEY (party_id),
  CONSTRAINT booking_party_legal_hold_states_placed_action_fk FOREIGN KEY (placed_action_id) REFERENCES booking_privacy_actions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT booking_party_legal_hold_states_released_action_fk FOREIGN KEY (released_action_id) REFERENCES booking_privacy_actions(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  INDEX booking_party_legal_hold_states_placed_action_idx (placed_action_id),
  INDEX booking_party_legal_hold_states_released_action_idx (released_action_id),
  INDEX booking_party_legal_hold_states_active_idx (active, party_id),
  CONSTRAINT booking_party_legal_hold_states_party_nonblank_ck CHECK (CHAR_LENGTH(TRIM(party_id)) > 0),
  CONSTRAINT booking_party_legal_hold_states_reason_nonblank_ck CHECK (CHAR_LENGTH(TRIM(reason_code)) > 0),
  CONSTRAINT booking_party_legal_hold_states_placed_action_nonblank_ck CHECK (CHAR_LENGTH(TRIM(placed_action_id)) > 0),
  CONSTRAINT booking_party_legal_hold_states_released_action_nonblank_ck CHECK (released_action_id IS NULL OR CHAR_LENGTH(TRIM(released_action_id)) > 0),
  CONSTRAINT booking_party_legal_hold_states_active_ck CHECK (active IN (0, 1)),
  CONSTRAINT booking_party_legal_hold_states_lifecycle_ck CHECK ((active = 1 AND released_action_id IS NULL AND released_at IS NULL) OR (active = 0 AND released_action_id IS NOT NULL AND released_at IS NOT NULL)),
  CONSTRAINT booking_party_legal_hold_states_timestamp_domain_ck CHECK (placed_at >= '1000-01-01 00:00:00.000000' AND placed_at <= '9999-12-31 23:59:59.999999' AND updated_at >= '1000-01-01 00:00:00.000000' AND updated_at <= '9999-12-31 23:59:59.999999' AND (released_at IS NULL OR (released_at >= '1000-01-01 00:00:00.000000' AND released_at <= '9999-12-31 23:59:59.999999'))),
  CONSTRAINT booking_party_legal_hold_states_timestamp_order_ck CHECK (placed_at <= updated_at AND (released_at IS NULL OR (released_at >= placed_at AND released_at <= updated_at))),
  CONSTRAINT booking_party_legal_hold_states_lock_ck CHECK (lock_version >= 1)
) ENGINE=InnoDB;

CREATE TABLE booking_reservation_retained_legal_evidence (
  intake_id VARCHAR(36) NOT NULL,
  requirement_code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  document_code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_label VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  locale VARCHAR(35) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  content_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  channel VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  occurred_at DATETIME(6) NOT NULL,
  recorded_at DATETIME(6) NOT NULL,
  retained_at DATETIME(6) NOT NULL,
  CONSTRAINT booking_reservation_retained_legal_evidence_pk PRIMARY KEY (intake_id, requirement_code),
  CONSTRAINT booking_reservation_retained_legal_evidence_intake_fk FOREIGN KEY (intake_id) REFERENCES booking_reservation_intakes(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  INDEX booking_retained_legal_evidence_document_idx (document_code, occurred_at, intake_id, requirement_code),
  CONSTRAINT booking_reservation_retained_legal_evidence_intake_nonblank_ck CHECK (CHAR_LENGTH(TRIM(intake_id)) > 0),
  CONSTRAINT booking_reservation_retained_legal_evidence_requirement_ck CHECK (requirement_code REGEXP '^[a-z][a-z0-9-]*$'),
  CONSTRAINT booking_reservation_retained_legal_evidence_document_ck CHECK (document_code REGEXP '^[a-z][a-z0-9-]*$'),
  CONSTRAINT booking_reservation_retained_legal_evidence_version_nonblank_ck CHECK (CHAR_LENGTH(TRIM(version_label)) > 0),
  CONSTRAINT booking_reservation_retained_legal_evidence_locale_nonblank_ck CHECK (CHAR_LENGTH(TRIM(locale)) > 0),
  CONSTRAINT booking_reservation_retained_legal_evidence_content_hash_ck CHECK (content_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT booking_reservation_retained_legal_evidence_kind_ck CHECK (kind IN ('presented', 'acknowledged')),
  CONSTRAINT booking_reservation_retained_legal_evidence_channel_ck CHECK (channel IN ('web', 'admin', 'api', 'email', 'sms', 'system', 'import')),
  CONSTRAINT booking_reservation_retained_legal_evidence_timestamp_domain_ck CHECK (occurred_at >= '1000-01-01 00:00:00.000000' AND occurred_at <= '9999-12-31 23:59:59.999999' AND recorded_at >= '1000-01-01 00:00:00.000000' AND recorded_at <= '9999-12-31 23:59:59.999999' AND retained_at >= '1000-01-01 00:00:00.000000' AND retained_at <= '9999-12-31 23:59:59.999999'),
  CONSTRAINT booking_reservation_retained_legal_evidence_timestamp_order_ck CHECK (occurred_at <= recorded_at AND recorded_at <= retained_at)
) ENGINE=InnoDB;

/* MySQL calls this DROP CHECK; MariaDB retains DROP CONSTRAINT. */
SET @booking_0007_intake_alter = IF(
  LOWER(@@version_comment) LIKE '%mariadb%',
  'ALTER TABLE booking_reservation_intakes DROP CONSTRAINT booking_reservation_intakes_lifecycle_ck, ADD privacy_state VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT ''active'' AFTER state, ADD anonymized_at DATETIME(6) NULL AFTER confirmed_at, ADD INDEX booking_reservation_intakes_privacy_state_updated_idx (privacy_state, updated_at, id), ADD CONSTRAINT booking_reservation_intakes_privacy_state_ck CHECK (privacy_state IN (''active'', ''restricted'', ''anonymized'')), ADD CONSTRAINT booking_reservation_intakes_lifecycle_ck CHECK ((state = ''draft'' AND privacy_state = ''active'' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NULL AND snapshot IS NULL AND prepared_at IS NULL AND confirmed_at IS NULL AND anonymized_at IS NULL) OR (state = ''prepared'' AND privacy_state IN (''active'', ''restricted'') AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NULL AND anonymized_at IS NULL) OR (state = ''confirmed'' AND privacy_state IN (''active'', ''restricted'') AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NOT NULL AND confirmed_at >= prepared_at AND anonymized_at IS NULL) OR (state = ''prepared'' AND privacy_state = ''anonymized'' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NOT NULL AND snapshot IS NULL AND prepared_at IS NOT NULL AND confirmed_at IS NULL AND anonymized_at IS NOT NULL AND anonymized_at >= prepared_at) OR (state = ''confirmed'' AND privacy_state = ''anonymized'' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NOT NULL AND snapshot IS NULL AND prepared_at IS NOT NULL AND confirmed_at IS NOT NULL AND confirmed_at >= prepared_at AND anonymized_at IS NOT NULL AND anonymized_at >= prepared_at))',
  'ALTER TABLE booking_reservation_intakes DROP CHECK booking_reservation_intakes_lifecycle_ck, ADD privacy_state VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT ''active'' AFTER state, ADD anonymized_at DATETIME(6) NULL AFTER confirmed_at, ADD INDEX booking_reservation_intakes_privacy_state_updated_idx (privacy_state, updated_at, id), ADD CONSTRAINT booking_reservation_intakes_privacy_state_ck CHECK (privacy_state IN (''active'', ''restricted'', ''anonymized'')), ADD CONSTRAINT booking_reservation_intakes_lifecycle_ck CHECK ((state = ''draft'' AND privacy_state = ''active'' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NULL AND snapshot IS NULL AND prepared_at IS NULL AND confirmed_at IS NULL AND anonymized_at IS NULL) OR (state = ''prepared'' AND privacy_state IN (''active'', ''restricted'') AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NULL AND anonymized_at IS NULL) OR (state = ''confirmed'' AND privacy_state IN (''active'', ''restricted'') AND party_id IS NOT NULL AND party_version IS NOT NULL AND snapshot_version IS NOT NULL AND snapshot_hash IS NOT NULL AND snapshot IS NOT NULL AND prepared_at IS NOT NULL AND confirmed_at IS NOT NULL AND confirmed_at >= prepared_at AND anonymized_at IS NULL) OR (state = ''prepared'' AND privacy_state = ''anonymized'' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NOT NULL AND snapshot IS NULL AND prepared_at IS NOT NULL AND confirmed_at IS NULL AND anonymized_at IS NOT NULL AND anonymized_at >= prepared_at) OR (state = ''confirmed'' AND privacy_state = ''anonymized'' AND party_id IS NULL AND party_version IS NULL AND snapshot_version IS NULL AND snapshot_hash IS NOT NULL AND snapshot IS NULL AND prepared_at IS NOT NULL AND confirmed_at IS NOT NULL AND confirmed_at >= prepared_at AND anonymized_at IS NOT NULL AND anonymized_at >= prepared_at))'
);
PREPARE booking_0007_intake_alter_stmt FROM @booking_0007_intake_alter;
EXECUTE booking_0007_intake_alter_stmt;
DEALLOCATE PREPARE booking_0007_intake_alter_stmt;
