/* Refuse to discard scheduled-mail evidence; hold the table lock through the guard and DROP. */
LOCK TABLES booking_scheduled_mail_dispatches WRITE;
SET @booking_0019_rollback_safe = (
  SELECT COUNT(*) = 0 FROM booking_scheduled_mail_dispatches
);
SET @booking_0019_rollback_ddl = IF(@booking_0019_rollback_safe,
  'DROP TABLE booking_scheduled_mail_dispatches',
  'DO 0'
);
PREPARE booking_0019_rollback_stmt FROM @booking_0019_rollback_ddl;
EXECUTE booking_0019_rollback_stmt;
DEALLOCATE PREPARE booking_0019_rollback_stmt;
UNLOCK TABLES;
DROP TEMPORARY TABLE IF EXISTS booking_0019_rollback_guard;
CREATE TEMPORARY TABLE booking_0019_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0019_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0019_rollback_guard (violation)
SELECT IF(@booking_0019_rollback_safe, 0, 1);
DROP TEMPORARY TABLE booking_0019_rollback_guard;
