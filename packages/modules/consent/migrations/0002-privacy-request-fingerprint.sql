ALTER TABLE consent_privacy_actions
  ADD COLUMN request_hash VARCHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL
    AFTER request_id,
  ADD CONSTRAINT consent_privacy_actions_request_hash_ck
    CHECK (request_hash REGEXP '^[0-9a-f]{64}$');
