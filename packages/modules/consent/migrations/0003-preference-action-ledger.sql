ALTER TABLE consent_purpose_events
  MODIFY occurred_at DATETIME(6) NOT NULL;

CREATE TABLE consent_preference_actions (
  id VARCHAR(36) NOT NULL,
  handoff_proof_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  request_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject_id VARCHAR(36) NOT NULL,
  protocol_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  correlation_id VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  policy_version VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  locale VARCHAR(35) NOT NULL,
  channel_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  occurred_at DATETIME(6) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_preference_actions_pk PRIMARY KEY (id),
  CONSTRAINT consent_preference_actions_handoff_proof_unique UNIQUE (handoff_proof_id),
  CONSTRAINT consent_preference_actions_request_id_unique UNIQUE (request_id),
  CONSTRAINT consent_preference_actions_subject_fk
    FOREIGN KEY (subject_id) REFERENCES consent_subjects(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  INDEX consent_preference_actions_subject_occurred_idx (subject_id, occurred_at, id),
  CONSTRAINT consent_preference_actions_request_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
  CONSTRAINT consent_preference_actions_handoff_proof_ck
    CHECK (handoff_proof_id REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT consent_preference_actions_request_hash_ck
    CHECK (request_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT consent_preference_actions_protocol_ck
    CHECK (protocol_id REGEXP '^[A-Za-z][A-Za-z0-9._:-]{0,119}$'),
  CONSTRAINT consent_preference_actions_correlation_ck
    CHECK (correlation_id REGEXP '^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'),
  CONSTRAINT consent_preference_actions_policy_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(policy_version)) > 0),
  CONSTRAINT consent_preference_actions_channel_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(channel_code)) > 0)
) ENGINE=InnoDB;
