/*
 * The 0004 export-review table is intentionally retired without a data
 * migration. It was an unused, empty foundation and its legacy family value
 * cannot be translated into the canonical family commitment contract. Create
 * the replacement first, then atomically move the legacy table to a controlled
 * retired name. The retired row probe is a race barrier: if a legacy writer
 * committed while the rename waited on metadata locks, the guarded apply fails
 * before dropping that evidence and the executor invokes the
 * evidence-preserving rollback artifact.
 *
 * The preflight is the authoritative guard for the old-table contract and
 * emptiness. Runtime callers must still use the preflight/postflight gate
 * before recording the migration.
 */
CREATE TABLE crm_party_privacy_operation_reviews (
  id VARCHAR(36) NOT NULL,
  operation VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  token_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  request_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  party_id VARCHAR(36) NOT NULL,
  subject_version INT NOT NULL,
  family_commitment VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_id VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  audit_correlation_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT crm_party_privacy_operation_reviews_pk PRIMARY KEY (id),
  CONSTRAINT crm_party_privacy_operation_reviews_party_fk
    FOREIGN KEY (party_id) REFERENCES crm_parties(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT crm_privacy_operation_reviews_token_hash_unique UNIQUE (token_hash),
  CONSTRAINT crm_privacy_operation_reviews_request_id_unique UNIQUE (request_id),
  CONSTRAINT crm_privacy_operation_reviews_operation_ck
    CHECK (operation IN ('export', 'anonymize')),
  CONSTRAINT crm_privacy_operation_reviews_token_hash_ck
    CHECK (token_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT crm_privacy_operation_reviews_request_id_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(request_id)) > 0),
  CONSTRAINT crm_privacy_operation_reviews_request_hash_ck
    CHECK (request_hash REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT crm_privacy_operation_reviews_subject_version_ck
    CHECK (subject_version > 0),
  CONSTRAINT crm_privacy_operation_reviews_family_commitment_ck
    CHECK (family_commitment REGEXP '^[0-9a-f]{64}$'),
  CONSTRAINT crm_privacy_operation_reviews_id_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(id)) > 0),
  CONSTRAINT crm_privacy_operation_reviews_actor_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(actor_id)) > 0),
  CONSTRAINT crm_privacy_operation_reviews_audit_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(audit_correlation_id)) > 0),
  CONSTRAINT crm_privacy_operation_reviews_expiry_ck
    CHECK (expires_at > created_at),
  CONSTRAINT crm_privacy_operation_reviews_consumed_ck
    CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at <= expires_at)),
  INDEX crm_privacy_operation_reviews_expiry_idx (expires_at, consumed_at),
  INDEX crm_privacy_operation_reviews_party_operation_created_idx (party_id, operation, created_at, id)
) ENGINE=InnoDB;

RENAME TABLE
  crm_party_privacy_export_reviews
  TO crm_party_privacy_export_reviews__0006_retired;

SET @crm_0006_retired_rows = (
  SELECT COUNT(*)
    FROM crm_party_privacy_export_reviews__0006_retired
);
DROP TEMPORARY TABLE IF EXISTS crm_0006_apply_guard;
CREATE TEMPORARY TABLE crm_0006_apply_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT crm_0006_apply_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO crm_0006_apply_guard (violation)
VALUES (IF(@crm_0006_retired_rows > 0, 1, 0));
DROP TEMPORARY TABLE crm_0006_apply_guard;

DROP TABLE crm_party_privacy_export_reviews__0006_retired;
