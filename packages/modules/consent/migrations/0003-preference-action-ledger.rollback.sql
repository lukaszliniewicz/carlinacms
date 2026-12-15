DROP TEMPORARY TABLE IF EXISTS consent_0003_rollback_guard;
CREATE TEMPORARY TABLE consent_0003_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT consent_0003_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO consent_0003_rollback_guard (violation)
  SELECT 1 FROM consent_preference_actions LIMIT 1;
INSERT INTO consent_0003_rollback_guard (violation)
  SELECT 1 FROM consent_purpose_events
   WHERE MICROSECOND(occurred_at) <> 0
   LIMIT 1;
DROP TEMPORARY TABLE consent_0003_rollback_guard;
DROP TABLE IF EXISTS consent_preference_actions;
ALTER TABLE consent_purpose_events
  MODIFY occurred_at DATETIME NOT NULL;
