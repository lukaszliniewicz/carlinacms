CREATE TABLE crm_parties (
  id VARCHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'active',
  preferred_locale VARCHAR(35) NULL,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_parties_pk PRIMARY KEY (id),
  CONSTRAINT crm_parties_locale_fk
    FOREIGN KEY (preferred_locale) REFERENCES site_locales(code)
      ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT crm_parties_kind_ck CHECK (kind IN ('person', 'organization')),
  CONSTRAINT crm_parties_state_ck
    CHECK (state IN ('active', 'restricted', 'anonymized')),
  INDEX crm_parties_kind_state_idx (kind, state),
  INDEX crm_parties_locale_idx (preferred_locale)
) ENGINE=InnoDB;

CREATE TABLE crm_party_names (
  id VARCHAR(36) NOT NULL,
  party_id VARCHAR(36) NOT NULL,
  purpose VARCHAR(16) NOT NULL,
  given_name VARCHAR(120) NULL,
  family_name VARCHAR(120) NULL,
  organization_name VARCHAR(180) NULL,
  display_name VARCHAR(240) NULL,
  locale VARCHAR(35) NULL,
  preferred BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL DEFAULT 0,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_names_pk PRIMARY KEY (id),
  CONSTRAINT crm_party_names_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT crm_party_names_locale_fk
    FOREIGN KEY (locale) REFERENCES site_locales(code)
      ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT crm_party_names_purpose_ck
    CHECK (purpose IN ('display', 'legal', 'alias')),
  CONSTRAINT crm_party_names_nonblank_ck
    CHECK (COALESCE(
      NULLIF(TRIM(given_name), ''),
      NULLIF(TRIM(family_name), ''),
      NULLIF(TRIM(organization_name), ''),
      NULLIF(TRIM(display_name), '')
    ) IS NOT NULL),
  INDEX crm_party_names_party_order_idx (party_id, preferred, sort_order, id),
  INDEX crm_party_names_locale_idx (locale)
) ENGINE=InnoDB;

CREATE TABLE crm_contact_points (
  id VARCHAR(36) NOT NULL,
  party_id VARCHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  value VARCHAR(500) NOT NULL,
  label VARCHAR(120) NULL,
  lookup_key VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  preferred BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at DATETIME NULL,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_contact_points_pk PRIMARY KEY (id),
  CONSTRAINT crm_contact_points_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT crm_contact_points_kind_ck CHECK (kind IN ('email', 'phone')),
  CONSTRAINT crm_contact_value_nonblank_ck CHECK (CHAR_LENGTH(TRIM(value)) > 0),
  CONSTRAINT crm_contact_lookup_nonblank_ck CHECK (CHAR_LENGTH(TRIM(lookup_key)) > 0),
  CONSTRAINT crm_contact_party_kind_lookup_unique
    UNIQUE (party_id, kind, lookup_key),
  INDEX crm_contact_kind_lookup_idx (kind, lookup_key),
  INDEX crm_contact_party_preferred_idx (party_id, preferred)
) ENGINE=InnoDB;

CREATE TABLE crm_addresses (
  id VARCHAR(36) NOT NULL,
  line1 VARCHAR(255) NOT NULL,
  line2 VARCHAR(255) NULL,
  locality VARCHAR(120) NULL,
  region VARCHAR(120) NULL,
  postal_code VARCHAR(32) NULL,
  country_code VARCHAR(2) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lookup_key VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_addresses_pk PRIMARY KEY (id),
  CONSTRAINT crm_addresses_line1_nonblank_ck CHECK (CHAR_LENGTH(TRIM(line1)) > 0),
  CONSTRAINT crm_addresses_country_code_ck CHECK (country_code REGEXP '^[A-Z]{2}$'),
  INDEX crm_addresses_country_postal_idx (country_code, postal_code),
  INDEX crm_addresses_lookup_idx (lookup_key)
) ENGINE=InnoDB;

CREATE TABLE crm_party_addresses (
  id VARCHAR(36) NOT NULL,
  party_id VARCHAR(36) NOT NULL,
  address_id VARCHAR(36) NOT NULL,
  role VARCHAR(16) NOT NULL,
  label VARCHAR(120) NULL,
  preferred BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL DEFAULT 0,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_addresses_pk PRIMARY KEY (id),
  CONSTRAINT crm_party_addresses_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT crm_party_addresses_address_fk
    FOREIGN KEY (address_id) REFERENCES crm_addresses(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT crm_party_addresses_role_ck
    CHECK (role IN ('home', 'billing', 'business', 'other')),
  CONSTRAINT crm_party_address_role_unique UNIQUE (party_id, address_id, role),
  INDEX crm_party_addresses_party_order_idx
    (party_id, preferred, sort_order, id),
  INDEX crm_party_addresses_address_idx (address_id)
) ENGINE=InnoDB;

CREATE TABLE crm_party_relationships (
  id VARCHAR(36) NOT NULL,
  source_party_id VARCHAR(36) NOT NULL,
  target_party_id VARCHAR(36) NOT NULL,
  relation_type VARCHAR(64) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_relationships_pk PRIMARY KEY (id),
  CONSTRAINT crm_relationship_source_fk
    FOREIGN KEY (source_party_id) REFERENCES crm_parties(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT crm_relationship_target_fk
    FOREIGN KEY (target_party_id) REFERENCES crm_parties(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT crm_relationship_distinct_parties_ck
    CHECK (source_party_id <> target_party_id),
  CONSTRAINT crm_relationship_type_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(relation_type)) > 0),
  CONSTRAINT crm_relationship_source_target_type_unique
    UNIQUE (source_party_id, target_party_id, relation_type),
  INDEX crm_relationship_target_source_idx (target_party_id, source_party_id)
) ENGINE=InnoDB;

CREATE TABLE crm_tags (
  id VARCHAR(36) NOT NULL,
  normalized_key VARCHAR(120) NOT NULL,
  label VARCHAR(120) NOT NULL,
  color VARCHAR(16) NULL,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_tags_pk PRIMARY KEY (id),
  CONSTRAINT crm_tags_normalized_key_unique UNIQUE (normalized_key),
  CONSTRAINT crm_tags_key_nonblank_ck CHECK (CHAR_LENGTH(TRIM(normalized_key)) > 0),
  CONSTRAINT crm_tags_label_nonblank_ck CHECK (CHAR_LENGTH(TRIM(label)) > 0)
) ENGINE=InnoDB;

CREATE TABLE crm_party_tags (
  party_id VARCHAR(36) NOT NULL,
  tag_id VARCHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_tags_pk PRIMARY KEY (party_id, tag_id),
  CONSTRAINT crm_party_tags_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT crm_party_tags_tag_fk
    FOREIGN KEY (tag_id) REFERENCES crm_tags(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  INDEX crm_party_tags_tag_party_idx (tag_id, party_id)
) ENGINE=InnoDB;

CREATE TABLE crm_interactions (
  id VARCHAR(36) NOT NULL,
  party_id VARCHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  occurred_at DATETIME NOT NULL,
  title VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  locale VARCHAR(35) NULL,
  sensitivity VARCHAR(16) NOT NULL DEFAULT 'personal',
  actor_id VARCHAR(120) NULL,
  correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_interactions_pk PRIMARY KEY (id),
  CONSTRAINT crm_interactions_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT crm_interactions_locale_fk
    FOREIGN KEY (locale) REFERENCES site_locales(code)
      ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT crm_interactions_kind_ck
    CHECK (kind IN ('note', 'email', 'phone', 'meeting', 'system')),
  CONSTRAINT crm_interactions_sensitivity_ck
    CHECK (sensitivity IN ('personal', 'restricted')),
  CONSTRAINT crm_interactions_title_nonblank_ck CHECK (CHAR_LENGTH(TRIM(title)) > 0),
  CONSTRAINT crm_interactions_body_nonblank_ck CHECK (CHAR_LENGTH(TRIM(body)) > 0),
  INDEX crm_interactions_party_timeline_idx (party_id, occurred_at, id),
  INDEX crm_interactions_correlation_idx (correlation_id)
) ENGINE=InnoDB;

CREATE TABLE crm_party_sources (
  id VARCHAR(36) NOT NULL,
  party_id VARCHAR(36) NOT NULL,
  source VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  source_key VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_sources_pk PRIMARY KEY (id),
  CONSTRAINT crm_party_sources_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT crm_party_sources_source_key_unique UNIQUE (source, source_key),
  CONSTRAINT crm_party_sources_source_nonblank_ck CHECK (CHAR_LENGTH(TRIM(source)) > 0),
  CONSTRAINT crm_party_sources_key_nonblank_ck CHECK (CHAR_LENGTH(TRIM(source_key)) > 0),
  INDEX crm_party_sources_party_idx (party_id),
  INDEX crm_party_sources_correlation_idx (correlation_id)
) ENGINE=InnoDB;
