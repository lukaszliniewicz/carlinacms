ALTER TABLE crm_party_privacy_actions
  ADD COLUMN family_commitment VARCHAR(64)
    CHARACTER SET ascii COLLATE ascii_bin NOT NULL
    AFTER request_hash,
  ADD CONSTRAINT crm_privacy_actions_family_commitment_ck
    CHECK (family_commitment REGEXP '^[0-9a-f]{64}$');
