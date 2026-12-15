ALTER TABLE crm_interactions
  ADD COLUMN request_id VARCHAR(128)
    CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL
    AFTER correlation_id,
  ADD UNIQUE KEY crm_interactions_request_id_unique (request_id);
