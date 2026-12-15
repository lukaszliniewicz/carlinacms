/* One locked snapshot governs the destructive drop. An unsafe rollback is a
 * literal no-op and raises the named guard only after locks are released. */
LOCK TABLES
  calendar_connections WRITE,
  calendar_sync_states WRITE,
  calendar_events WRITE,
  calendar_publications WRITE,
  calendar_command_receipts WRITE,
  calendar_transition_audits WRITE;
SET @calendar_0001_rollback_safe = (
  (SELECT COUNT(*) FROM calendar_connections)
  + (SELECT COUNT(*) FROM calendar_sync_states)
  + (SELECT COUNT(*) FROM calendar_events)
  + (SELECT COUNT(*) FROM calendar_publications)
  + (SELECT COUNT(*) FROM calendar_command_receipts)
  + (SELECT COUNT(*) FROM calendar_transition_audits)
) = 0;
SET @calendar_0001_rollback_drop = IF(
  @calendar_0001_rollback_safe,
  'DROP TABLE calendar_transition_audits, calendar_command_receipts, calendar_publications, calendar_events, calendar_sync_states, calendar_connections',
  'DO 0'
);
PREPARE calendar_0001_rollback_drop_stmt FROM @calendar_0001_rollback_drop;
EXECUTE calendar_0001_rollback_drop_stmt;
DEALLOCATE PREPARE calendar_0001_rollback_drop_stmt;
UNLOCK TABLES;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0001_calendar_rollback_guard;
CREATE TEMPORARY TABLE carlinacms_0001_calendar_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT calendar_0001_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0001_calendar_rollback_guard (violation)
VALUES (IF(@calendar_0001_rollback_safe, 0, 1));
DROP TEMPORARY TABLE carlinacms_0001_calendar_rollback_guard;
