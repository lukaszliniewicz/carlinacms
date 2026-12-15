/* Caller-controlled IDs are intentionally not recoverable; refuse destructive rollback when used. */
DROP TEMPORARY TABLE IF EXISTS consent_0005_rollback_guard;
CREATE TEMPORARY TABLE consent_0005_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT consent_0005_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO consent_0005_rollback_guard (violation)
  SELECT 1 FROM consent_preference_actions LIMIT 1;
DROP TEMPORARY TABLE consent_0005_rollback_guard;

ALTER TABLE consent_preference_actions
  DROP CONSTRAINT consent_preference_actions_request_id_uuid_ck,
  DROP INDEX consent_preference_actions_protocol_correlation_unique,
  MODIFY request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  ADD CONSTRAINT consent_preference_actions_request_nonblank_ck
    CHECK (CHAR_LENGTH(TRIM(request_id)) > 0);
