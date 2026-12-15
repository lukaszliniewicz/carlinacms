ALTER TABLE crm_parties
  DROP CONSTRAINT crm_parties_state_ck,
  ADD CONSTRAINT crm_parties_state_ck
    CHECK (state IN ('active', 'restricted', 'anonymized', 'merged'));

ALTER TABLE crm_interactions
  ADD COLUMN origin_party_id VARCHAR(36) NULL AFTER party_id,
  ADD INDEX crm_interactions_origin_party_idx (origin_party_id),
  ADD CONSTRAINT crm_interactions_origin_party_fk
    FOREIGN KEY (origin_party_id) REFERENCES crm_parties(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE crm_party_merge_redirects (
  id VARCHAR(36) NOT NULL,
  loser_party_id VARCHAR(36) NOT NULL,
  survivor_party_id VARCHAR(36) NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  loser_commitment_version INT NOT NULL,
  survivor_commitment_version INT NOT NULL,
  plan_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  actor_id VARCHAR(120) NOT NULL,
  audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  merged_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_merge_redirects_pk PRIMARY KEY (id),
  CONSTRAINT crm_party_merge_redirects_loser_fk
    FOREIGN KEY (loser_party_id) REFERENCES crm_parties(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_party_merge_redirects_survivor_fk
    FOREIGN KEY (survivor_party_id) REFERENCES crm_parties(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_party_merge_redirects_distinct_parties_ck
    CHECK (loser_party_id <> survivor_party_id),
  CONSTRAINT crm_party_merge_redirects_loser_unique
    UNIQUE (loser_party_id),
  CONSTRAINT crm_party_merge_redirects_request_id_unique
    UNIQUE (request_id),
  INDEX crm_party_merge_redirects_survivor_idx (survivor_party_id),
  INDEX crm_party_merge_redirects_merged_idx (merged_at, id)
) ENGINE=InnoDB;

CREATE TABLE crm_party_merge_reviews (
  id VARCHAR(36) NOT NULL,
  token_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  loser_party_id VARCHAR(36) NOT NULL,
  survivor_party_id VARCHAR(36) NOT NULL,
  loser_commitment_version INT NOT NULL,
  survivor_commitment_version INT NOT NULL,
  plan_hash VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  actor_id VARCHAR(120) NOT NULL,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_merge_reviews_pk PRIMARY KEY (id),
  CONSTRAINT crm_party_merge_reviews_loser_fk
    FOREIGN KEY (loser_party_id) REFERENCES crm_parties(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_party_merge_reviews_survivor_fk
    FOREIGN KEY (survivor_party_id) REFERENCES crm_parties(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_party_merge_reviews_distinct_parties_ck
    CHECK (loser_party_id <> survivor_party_id),
  CONSTRAINT crm_party_merge_reviews_token_hash_unique
    UNIQUE (token_hash),
  CONSTRAINT crm_party_merge_reviews_request_id_unique
    UNIQUE (request_id),
  INDEX crm_party_merge_reviews_expiry_idx (expires_at, consumed_at),
  INDEX crm_party_merge_reviews_created_idx (created_at, id),
  INDEX crm_party_merge_reviews_loser_idx (loser_party_id),
  INDEX crm_party_merge_reviews_survivor_idx (survivor_party_id)
) ENGINE=InnoDB;
