CREATE TABLE crm_party_privacy_actions (
  id VARCHAR(36) NOT NULL,
  party_id VARCHAR(36) NOT NULL,
  operation VARCHAR(32) NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  request_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  subject_version INT NOT NULL,
  outcome VARCHAR(16) NOT NULL,
  actor_id VARCHAR(120) NOT NULL,
  audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_privacy_actions_pk PRIMARY KEY (id),
  CONSTRAINT crm_party_privacy_actions_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_privacy_actions_request_id_unique UNIQUE (request_id),
  CONSTRAINT crm_privacy_actions_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(id)) > 0),
  CONSTRAINT crm_privacy_actions_operation_ck
    CHECK (operation IN ('export', 'restrict', 'rectify', 'anonymize', 'place-legal-hold', 'release-legal-hold')),
  CONSTRAINT crm_privacy_actions_request_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
  CONSTRAINT crm_privacy_actions_request_hash_ck CHECK (request_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT crm_privacy_actions_subject_version_ck CHECK (subject_version > 0),
  CONSTRAINT crm_privacy_actions_outcome_ck
    CHECK (outcome IN ('completed', 'pending', 'blocked', 'unavailable', 'not-found')),
  CONSTRAINT crm_privacy_actions_actor_nonblank_ck CHECK (CHAR_LENGTH(TRIM(actor_id)) > 0),
  CONSTRAINT crm_privacy_actions_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(audit_correlation_id)) > 0),
  INDEX crm_privacy_actions_party_created_idx (party_id, created_at, id),
  INDEX crm_privacy_actions_operation_created_idx (operation, created_at, id)
) ENGINE=InnoDB;

CREATE TABLE crm_party_privacy_action_blockers (
  action_id VARCHAR(36) NOT NULL,
  position INT NOT NULL,
  code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  CONSTRAINT crm_party_privacy_action_blockers_pk PRIMARY KEY (action_id, position),
  CONSTRAINT crm_party_privacy_action_blockers_action_fk
    FOREIGN KEY (action_id) REFERENCES crm_party_privacy_actions(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_privacy_action_blockers_action_code_unique UNIQUE (action_id, code),
  CONSTRAINT crm_privacy_action_blockers_position_ck CHECK (position BETWEEN 0 AND 15),
  CONSTRAINT crm_privacy_action_blockers_code_ck
    CHECK (code REGEXP '^[a-z][a-z0-9-]{0,127}$')
) ENGINE=InnoDB;

CREATE TABLE crm_party_privacy_action_fields (
  action_id VARCHAR(36) NOT NULL,
  position INT NOT NULL,
  field_code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  CONSTRAINT crm_party_privacy_action_fields_pk PRIMARY KEY (action_id, position),
  CONSTRAINT crm_party_privacy_action_fields_action_fk
    FOREIGN KEY (action_id) REFERENCES crm_party_privacy_actions(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_privacy_action_fields_action_code_unique UNIQUE (action_id, field_code),
  CONSTRAINT crm_privacy_action_fields_position_ck CHECK (position BETWEEN 0 AND 127),
  CONSTRAINT crm_privacy_action_fields_code_ck
    CHECK (field_code REGEXP '^[A-Za-z][A-Za-z0-9._-]{0,127}$')
) ENGINE=InnoDB;

CREATE TABLE crm_party_legal_hold_state (
  party_id VARCHAR(36) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  lock_version INT NOT NULL DEFAULT 1,
  placed_at DATETIME NOT NULL,
  placed_by VARCHAR(120) NOT NULL,
  placed_audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  released_at DATETIME NULL,
  released_by VARCHAR(120) NULL,
  released_audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_legal_hold_state_pk PRIMARY KEY (party_id),
  CONSTRAINT crm_legal_hold_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_legal_hold_lock_version_ck CHECK (lock_version > 0),
  CONSTRAINT crm_legal_hold_placed_by_nonblank_ck CHECK (CHAR_LENGTH(TRIM(placed_by)) > 0),
  CONSTRAINT crm_legal_hold_placed_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(placed_audit_correlation_id)) > 0),
  CONSTRAINT crm_legal_hold_released_by_nonblank_ck
    CHECK (released_by IS NULL OR CHAR_LENGTH(TRIM(released_by)) > 0),
  CONSTRAINT crm_legal_hold_released_audit_nonblank_ck
    CHECK (released_audit_correlation_id IS NULL OR CHAR_LENGTH(TRIM(released_audit_correlation_id)) > 0),
  CONSTRAINT crm_legal_hold_release_consistency_ck
    CHECK (
      (active = TRUE AND released_at IS NULL AND released_by IS NULL AND released_audit_correlation_id IS NULL)
      OR
      (active = FALSE AND released_at IS NOT NULL AND released_at >= placed_at AND released_by IS NOT NULL AND released_audit_correlation_id IS NOT NULL)
    ),
  INDEX crm_legal_hold_active_party_idx (active, party_id)
) ENGINE=InnoDB;

CREATE TABLE crm_party_privacy_export_reviews (
  id VARCHAR(36) NOT NULL,
  token_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  party_id VARCHAR(36) NOT NULL,
  subject_version INT NOT NULL,
  family_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  actor_id VARCHAR(120) NOT NULL,
  audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_privacy_export_reviews_pk PRIMARY KEY (id),
  CONSTRAINT crm_party_privacy_export_reviews_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_privacy_export_reviews_token_hash_unique UNIQUE (token_hash),
  CONSTRAINT crm_privacy_export_reviews_request_id_unique UNIQUE (request_id),
  CONSTRAINT crm_privacy_export_reviews_token_hash_ck CHECK (token_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT crm_privacy_export_reviews_request_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
  CONSTRAINT crm_privacy_export_reviews_subject_version_ck CHECK (subject_version > 0),
  CONSTRAINT crm_privacy_export_reviews_family_hash_ck CHECK (family_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT crm_privacy_export_reviews_id_nonblank_ck CHECK (CHAR_LENGTH(TRIM(id)) > 0),
  CONSTRAINT crm_privacy_export_reviews_actor_nonblank_ck CHECK (CHAR_LENGTH(TRIM(actor_id)) > 0),
  CONSTRAINT crm_privacy_export_reviews_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(audit_correlation_id)) > 0),
  CONSTRAINT crm_privacy_export_reviews_expiry_ck CHECK (expires_at > created_at),
  CONSTRAINT crm_privacy_export_reviews_consumed_ck CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at <= expires_at)),
  INDEX crm_privacy_export_reviews_expiry_idx (expires_at, consumed_at),
  INDEX crm_privacy_export_reviews_party_created_idx (party_id, created_at, id)
) ENGINE=InnoDB;
