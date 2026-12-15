ALTER TABLE crm_interactions
  DROP INDEX crm_interactions_request_id_unique,
  DROP COLUMN request_id;
