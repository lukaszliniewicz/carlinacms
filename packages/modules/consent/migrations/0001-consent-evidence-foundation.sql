/*
 * Consent evidence foundation. This is a neutral catalogue and evidence
 * ledger: it does not choose legal bases, cookie defaults, marketing policy,
 * or a CRM identity model. All external party references remain opaque.
 */
CREATE TABLE consent_documents (
  id VARCHAR(36) NOT NULL,
  code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_documents_pk PRIMARY KEY (id),
  CONSTRAINT consent_documents_code_unique UNIQUE (code),
  INDEX consent_documents_kind_enabled_idx (kind, enabled),
  CONSTRAINT consent_documents_code_nonblank_ck CHECK (CHAR_LENGTH(TRIM(code)) > 0),
  CONSTRAINT consent_documents_code_format_ck CHECK (code REGEXP '^[a-z][a-z0-9-]{0,127}$'),
  CONSTRAINT consent_documents_kind_ck CHECK (kind IN ('terms', 'privacy-notice', 'purpose-notice', 'other'))
) ENGINE=InnoDB;

CREATE TABLE consent_document_versions (
  id VARCHAR(36) NOT NULL,
  document_id VARCHAR(36) NOT NULL,
  version_label VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'draft',
  effective_at DATETIME NULL,
  published_at DATETIME NULL,
  published_by VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_document_versions_pk PRIMARY KEY (id),
  CONSTRAINT consent_document_versions_document_fk
    FOREIGN KEY (document_id) REFERENCES consent_documents(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT consent_document_versions_document_version_unique UNIQUE (document_id, version_label),
  INDEX consent_document_versions_document_state_idx (document_id, state, id),
  INDEX consent_document_versions_state_effective_idx (state, effective_at),
  CONSTRAINT consent_document_versions_version_nonblank_ck CHECK (CHAR_LENGTH(TRIM(version_label)) > 0),
  CONSTRAINT consent_document_versions_state_ck CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT consent_document_versions_publishing_ck CHECK (
    (state = 'draft' AND published_at IS NULL AND published_by IS NULL)
    OR (state IN ('published', 'retired') AND published_at IS NOT NULL AND published_by IS NOT NULL)
  ),
  CONSTRAINT consent_document_versions_effective_ck CHECK (
    effective_at IS NULL OR published_at IS NULL OR effective_at >= published_at
  )
) ENGINE=InnoDB;

CREATE TABLE consent_document_localizations (
  id VARCHAR(36) NOT NULL,
  version_id VARCHAR(36) NOT NULL,
  locale VARCHAR(35) NOT NULL,
  title VARCHAR(255) NOT NULL,
  body_html LONGTEXT NOT NULL,
  content_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_document_localizations_pk PRIMARY KEY (id),
  CONSTRAINT consent_document_localizations_version_fk
    FOREIGN KEY (version_id) REFERENCES consent_document_versions(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT consent_document_localizations_locale_fk
    FOREIGN KEY (locale) REFERENCES site_locales(code)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE KEY consent_document_localizations_version_locale_unique (version_id, locale),
  INDEX consent_document_localizations_version_idx (version_id),
  INDEX consent_document_localizations_locale_idx (locale),
  CONSTRAINT consent_document_localizations_title_nonblank_ck CHECK (CHAR_LENGTH(TRIM(title)) > 0),
  CONSTRAINT consent_document_localizations_body_nonblank_ck CHECK (CHAR_LENGTH(TRIM(body_html)) > 0),
  CONSTRAINT consent_document_localizations_hash_ck CHECK (content_hash REGEXP '^[0-9a-f]{64}$')
) ENGINE=InnoDB;

CREATE TABLE consent_purposes (
  id VARCHAR(36) NOT NULL,
  code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  category_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  policy_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  label_message_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  description_message_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_purposes_pk PRIMARY KEY (id),
  CONSTRAINT consent_purposes_code_unique UNIQUE (code),
  INDEX consent_purposes_active_order_idx (active, sort_order, id),
  INDEX consent_purposes_category_policy_idx (category_code, policy_code),
  CONSTRAINT consent_purposes_code_nonblank_ck CHECK (CHAR_LENGTH(TRIM(code)) > 0),
  CONSTRAINT consent_purposes_code_format_ck CHECK (code REGEXP '^[a-z][a-z0-9-]{0,127}$'),
  CONSTRAINT consent_purposes_category_nonblank_ck CHECK (CHAR_LENGTH(TRIM(category_code)) > 0),
  CONSTRAINT consent_purposes_policy_nonblank_ck CHECK (CHAR_LENGTH(TRIM(policy_code)) > 0),
  CONSTRAINT consent_purposes_label_key_nonblank_ck CHECK (CHAR_LENGTH(TRIM(label_message_key)) > 0)
) ENGINE=InnoDB;

CREATE TABLE consent_subjects (
  id VARCHAR(36) NOT NULL,
  token_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  token_key_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  party_id VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  state VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'active',
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_subjects_pk PRIMARY KEY (id),
  CONSTRAINT consent_subjects_token_hash_unique UNIQUE (token_hash),
  INDEX consent_subjects_party_idx (party_id),
  INDEX consent_subjects_state_idx (state),
  CONSTRAINT consent_subjects_state_ck CHECK (state IN ('active', 'restricted', 'anonymized')),
  CONSTRAINT consent_subjects_token_pair_ck CHECK (
    (token_hash IS NULL AND token_key_id IS NULL)
    OR (token_hash IS NOT NULL AND token_key_id IS NOT NULL)
  ),
  CONSTRAINT consent_subjects_token_hash_ck CHECK (
    token_hash IS NULL OR token_hash REGEXP '^[0-9a-f]{64}$'
  ),
  CONSTRAINT consent_subjects_state_identity_ck CHECK (
    (state = 'anonymized' AND token_hash IS NULL AND token_key_id IS NULL AND party_id IS NULL)
    OR (state IN ('active', 'restricted') AND (token_hash IS NOT NULL OR party_id IS NOT NULL))
  )
) ENGINE=InnoDB;

CREATE TABLE consent_privacy_actions (
  id VARCHAR(36) NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  operation VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  outcome VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  family_commitment VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  canonical_version INT NOT NULL,
  actor_id VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  retain_evidence BOOLEAN NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  CONSTRAINT consent_privacy_actions_pk PRIMARY KEY (id),
  CONSTRAINT consent_privacy_actions_request_id_unique UNIQUE (request_id),
  INDEX consent_privacy_actions_operation_outcome_idx (operation, outcome, created_at, id),
  CONSTRAINT consent_privacy_actions_request_nonblank_ck CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
  CONSTRAINT consent_privacy_actions_operation_ck CHECK (operation IN ('export', 'restrict', 'anonymize', 'place-legal-hold', 'release-legal-hold')),
  CONSTRAINT consent_privacy_actions_outcome_ck CHECK (outcome IN ('completed', 'pending', 'blocked', 'unavailable', 'not-found')),
  CONSTRAINT consent_privacy_actions_family_hash_ck CHECK (family_commitment REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT consent_privacy_actions_version_ck CHECK (canonical_version > 0),
  CONSTRAINT consent_privacy_actions_actor_nonblank_ck CHECK (CHAR_LENGTH(TRIM(actor_id)) > 0),
  CONSTRAINT consent_privacy_actions_audit_nonblank_ck CHECK (CHAR_LENGTH(TRIM(audit_correlation_id)) > 0),
  CONSTRAINT consent_privacy_actions_retain_evidence_ck CHECK (operation = 'anonymize' OR retain_evidence IS NULL),
  CONSTRAINT consent_privacy_actions_chronology_ck CHECK (completed_at IS NULL OR completed_at >= created_at)
) ENGINE=InnoDB;

CREATE TABLE consent_document_receipts (
  id VARCHAR(36) NOT NULL,
  subject_id VARCHAR(36) NOT NULL,
  document_localization_id VARCHAR(36) NOT NULL,
  document_code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_label VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  locale VARCHAR(35) NOT NULL,
  content_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  channel_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  occurred_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_document_receipts_pk PRIMARY KEY (id),
  CONSTRAINT consent_document_receipts_subject_fk
    FOREIGN KEY (subject_id) REFERENCES consent_subjects(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT consent_document_receipts_localization_fk
    FOREIGN KEY (document_localization_id) REFERENCES consent_document_localizations(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT consent_document_receipts_request_id_unique UNIQUE (request_id),
  INDEX consent_document_receipts_subject_occurred_idx (subject_id, occurred_at, id),
  INDEX consent_document_receipts_localization_idx (document_localization_id),
  CONSTRAINT consent_document_receipts_code_nonblank_ck CHECK (CHAR_LENGTH(TRIM(document_code)) > 0),
  CONSTRAINT consent_document_receipts_hash_ck CHECK (content_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT consent_document_receipts_kind_ck CHECK (kind IN ('presented', 'acknowledged')),
  CONSTRAINT consent_document_receipts_channel_nonblank_ck CHECK (CHAR_LENGTH(TRIM(channel_code)) > 0)
) ENGINE=InnoDB;

CREATE TABLE consent_purpose_events (
  id VARCHAR(36) NOT NULL,
  subject_id VARCHAR(36) NOT NULL,
  purpose_id VARCHAR(36) NOT NULL,
  action VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  document_localization_id VARCHAR(36) NULL,
  notice_document_code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NULL,
  notice_version_label VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  notice_locale VARCHAR(35) NULL,
  notice_content_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  channel_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  occurred_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_purpose_events_pk PRIMARY KEY (id),
  CONSTRAINT consent_purpose_events_request_id_unique UNIQUE (request_id),
  CONSTRAINT consent_purpose_events_subject_fk
    FOREIGN KEY (subject_id) REFERENCES consent_subjects(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT consent_purpose_events_purpose_fk
    FOREIGN KEY (purpose_id) REFERENCES consent_purposes(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT consent_purpose_events_localization_fk
    FOREIGN KEY (document_localization_id) REFERENCES consent_document_localizations(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  INDEX consent_purpose_events_subject_purpose_idx (subject_id, purpose_id, occurred_at, id),
  CONSTRAINT consent_purpose_events_action_ck CHECK (action IN ('granted', 'withdrawn')),
  CONSTRAINT consent_purpose_events_channel_nonblank_ck CHECK (CHAR_LENGTH(TRIM(channel_code)) > 0),
  CONSTRAINT consent_purpose_events_notice_tuple_ck CHECK (
    (document_localization_id IS NULL AND notice_document_code IS NULL AND notice_version_label IS NULL AND notice_locale IS NULL AND notice_content_hash IS NULL)
    OR (document_localization_id IS NOT NULL AND notice_document_code IS NOT NULL AND notice_version_label IS NOT NULL AND notice_locale IS NOT NULL AND notice_content_hash IS NOT NULL)
  ),
  CONSTRAINT consent_purpose_events_grant_notice_ck CHECK (
    action <> 'granted'
    OR (document_localization_id IS NOT NULL AND notice_document_code IS NOT NULL AND notice_version_label IS NOT NULL AND notice_locale IS NOT NULL AND notice_content_hash IS NOT NULL)
  ),
  CONSTRAINT consent_purpose_events_notice_hash_ck CHECK (
    notice_content_hash IS NULL OR notice_content_hash REGEXP '^[0-9a-f]{64}$'
  )
) ENGINE=InnoDB;

CREATE TABLE consent_privacy_action_blockers (
  action_id VARCHAR(36) NOT NULL,
  blocker_code VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_privacy_action_blockers_pk PRIMARY KEY (action_id, blocker_code),
  CONSTRAINT consent_privacy_action_blockers_action_fk
    FOREIGN KEY (action_id) REFERENCES consent_privacy_actions(id)
    ON DELETE CASCADE ON UPDATE RESTRICT,
  INDEX consent_privacy_action_blockers_code_idx (blocker_code, created_at),
  CONSTRAINT consent_privacy_action_blockers_code_ck CHECK (
    blocker_code IN ('participant-not-configured', 'participant-unavailable', 'subject-not-found', 'legal-hold-active', 'statutory-retention', 'external-retention', 'unsupported-operation', 'conflict', 'validation')
  )
) ENGINE=InnoDB;

CREATE TABLE consent_legal_hold_states (
  party_id VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  reason_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  placed_action_id VARCHAR(36) NULL,
  released_action_id VARCHAR(36) NULL,
  placed_at DATETIME NULL,
  released_at DATETIME NULL,
  lock_version INT NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consent_legal_hold_states_pk PRIMARY KEY (party_id),
  CONSTRAINT consent_legal_hold_states_placed_action_fk
    FOREIGN KEY (placed_action_id) REFERENCES consent_privacy_actions(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT consent_legal_hold_states_released_action_fk
    FOREIGN KEY (released_action_id) REFERENCES consent_privacy_actions(id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  INDEX consent_legal_hold_states_active_idx (active, updated_at),
  CONSTRAINT consent_legal_hold_states_reason_nonblank_ck CHECK (reason_code IS NULL OR CHAR_LENGTH(TRIM(reason_code)) > 0),
  CONSTRAINT consent_legal_hold_states_placed_pair_ck CHECK ((placed_action_id IS NULL AND placed_at IS NULL) OR (placed_action_id IS NOT NULL AND placed_at IS NOT NULL)),
  CONSTRAINT consent_legal_hold_states_released_pair_ck CHECK ((released_action_id IS NULL AND released_at IS NULL) OR (released_action_id IS NOT NULL AND released_at IS NOT NULL)),
  CONSTRAINT consent_legal_hold_states_active_ck CHECK (
    active = FALSE
    OR (reason_code IS NOT NULL AND placed_action_id IS NOT NULL AND placed_at IS NOT NULL AND released_action_id IS NULL AND released_at IS NULL)
  ),
  CONSTRAINT consent_legal_hold_states_inactive_ck CHECK (
    active = TRUE
    OR (reason_code IS NULL AND placed_action_id IS NULL AND placed_at IS NULL AND released_action_id IS NULL AND released_at IS NULL)
    OR (reason_code IS NOT NULL AND placed_action_id IS NOT NULL AND placed_at IS NOT NULL AND released_action_id IS NOT NULL AND released_at IS NOT NULL)
  ),
  CONSTRAINT consent_legal_hold_states_chronology_ck CHECK (released_at IS NULL OR placed_at IS NULL OR released_at >= placed_at),
  CONSTRAINT consent_legal_hold_states_party_nonblank_ck CHECK (CHAR_LENGTH(TRIM(party_id)) > 0)
) ENGINE=InnoDB;
