/*
 * This release is not allowed to rewrite historical evidence identities.
 * Non-empty ledgers fail preflight and require an installation-specific,
 * audited remediation before this package can be adopted.
 */

ALTER TABLE consent_preference_actions
  DROP CONSTRAINT consent_preference_actions_request_nonblank_ck,
  MODIFY request_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ADD UNIQUE INDEX consent_preference_actions_protocol_correlation_unique (protocol_id, correlation_id),
  ADD CONSTRAINT consent_preference_actions_request_id_uuid_ck
    CHECK (request_id REGEXP '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');
