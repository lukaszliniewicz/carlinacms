/* Evidence-preserving rollback: do not discard receipts, events, or holds. */
SET @consent_0001_rows = (
  (SELECT COUNT(*) FROM consent_document_receipts)
  + (SELECT COUNT(*) FROM consent_purpose_events)
  + (SELECT COUNT(*) FROM consent_privacy_action_blockers)
  + (SELECT COUNT(*) FROM consent_legal_hold_states)
  + (SELECT COUNT(*) FROM consent_privacy_actions)
  + (SELECT COUNT(*) FROM consent_document_localizations)
  + (SELECT COUNT(*) FROM consent_subjects)
  + (SELECT COUNT(*) FROM consent_purposes)
  + (SELECT COUNT(*) FROM consent_document_versions)
  + (SELECT COUNT(*) FROM consent_documents)
);
DROP TEMPORARY TABLE IF EXISTS consent_0001_rollback_guard;
CREATE TEMPORARY TABLE consent_0001_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT consent_0001_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO consent_0001_rollback_guard (violation) VALUES (IF(@consent_0001_rows > 0, 1, 0));
DROP TEMPORARY TABLE consent_0001_rollback_guard;

DROP TABLE consent_legal_hold_states;
DROP TABLE consent_privacy_action_blockers;
DROP TABLE consent_purpose_events;
DROP TABLE consent_document_receipts;
DROP TABLE consent_privacy_actions;
DROP TABLE consent_document_localizations;
DROP TABLE consent_subjects;
DROP TABLE consent_purposes;
DROP TABLE consent_document_versions;
DROP TABLE consent_documents;
