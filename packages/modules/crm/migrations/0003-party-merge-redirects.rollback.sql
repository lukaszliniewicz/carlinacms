-- Refuse data-destructive rollback before touching persistent schema. The
-- temporary guard can remain only in this connection after a failed INSERT;
-- the leading DROP makes a deliberate retry safe, while no permanent guard
-- constraints are left behind on the still-current v3 contract.
DROP TEMPORARY TABLE IF EXISTS crm_0003_rollback_guard;

CREATE TEMPORARY TABLE crm_0003_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT crm_0003_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;

INSERT INTO crm_0003_rollback_guard (violation)
SELECT 1
 WHERE EXISTS (SELECT 1 FROM crm_party_merge_redirects LIMIT 1)
    OR EXISTS (SELECT 1 FROM crm_party_merge_reviews LIMIT 1)
    OR EXISTS (
      SELECT 1
        FROM crm_interactions
       WHERE origin_party_id IS NOT NULL
       LIMIT 1
    )
    OR EXISTS (
      SELECT 1
        FROM crm_parties
       WHERE state = 'merged'
       LIMIT 1
    );

DROP TEMPORARY TABLE crm_0003_rollback_guard;

DROP TABLE crm_party_merge_reviews;
DROP TABLE crm_party_merge_redirects;

ALTER TABLE crm_interactions
  DROP FOREIGN KEY crm_interactions_origin_party_fk,
  DROP INDEX crm_interactions_origin_party_idx,
  DROP COLUMN origin_party_id;

ALTER TABLE crm_parties
  DROP CONSTRAINT crm_parties_state_ck,
  ADD CONSTRAINT crm_parties_state_ck
    CHECK (state IN ('active', 'restricted', 'anonymized'));
