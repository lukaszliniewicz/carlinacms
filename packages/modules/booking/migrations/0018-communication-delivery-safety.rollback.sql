/* Refuse to discard delivery evidence or new-topic rows. Keep the table locked through the guarded DDL. */
LOCK TABLES booking_communication_dispatches WRITE, booking_reservations READ, durable_outbox_jobs READ;
SET @booking_0018_rollback_safe = (
  SELECT COUNT(*) = 0 FROM booking_communication_dispatches
  WHERE send_started_at IS NOT NULL OR send_attempt_id IS NOT NULL OR failure_code IS NOT NULL
    OR dispatch_state NOT IN ('queued', 'accepted', 'suppressed')
    OR topic NOT IN ('reservation-confirmation', 'reservation-internal-notification')
);
SET @booking_0018_rollback_ddl = IF(@booking_0018_rollback_safe,
  IF(LOWER(@@version_comment) LIKE '%mariadb%',
    'ALTER TABLE booking_communication_dispatches
    DROP COLUMN failure_code,
    DROP COLUMN send_attempt_id,
    DROP COLUMN send_started_at,
    DROP CONSTRAINT booking_communication_dispatches_topic_ck,
    DROP CONSTRAINT booking_communication_dispatches_topic_recipient_kind_ck,
    DROP CONSTRAINT booking_communication_dispatches_state_ck,
    DROP CONSTRAINT booking_communication_dispatches_acceptance_ck,
    DROP CONSTRAINT booking_communication_dispatches_timestamp_domain_ck,
    DROP CONSTRAINT booking_communication_dispatches_timestamp_order_ck,
    DROP CONSTRAINT booking_communication_dispatches_send_attempt_ck,
    DROP CONSTRAINT booking_communication_dispatches_failure_code_ck,
    DROP CONSTRAINT booking_communication_dispatches_send_lifecycle_ck,
    ADD CONSTRAINT booking_communication_dispatches_topic_ck CHECK (topic IN (''reservation-confirmation'', ''reservation-internal-notification'')),
    ADD CONSTRAINT booking_communication_dispatches_topic_recipient_kind_ck CHECK ((topic = ''reservation-confirmation'' AND recipient_kind = ''guest'') OR (topic = ''reservation-internal-notification'' AND recipient_kind = ''internal'')),
    ADD CONSTRAINT booking_communication_dispatches_state_ck CHECK (dispatch_state IN (''queued'', ''accepted'', ''suppressed'')),
    ADD CONSTRAINT booking_communication_dispatches_acceptance_ck CHECK ((dispatch_state = ''accepted'' AND accepted_at IS NOT NULL) OR (dispatch_state IN (''queued'', ''suppressed'') AND accepted_at IS NULL AND provider_message_reference IS NULL AND crm_recorded_at IS NULL)),
    ADD CONSTRAINT booking_communication_dispatches_timestamp_domain_ck CHECK (created_at >= ''1000-01-01 00:00:00.000000'' AND created_at <= ''9999-12-31 23:59:59.999999'' AND retention_expires_at >= ''1000-01-01 00:00:00.000000'' AND retention_expires_at <= ''9999-12-31 23:59:59.999999'' AND (accepted_at IS NULL OR (accepted_at >= ''1000-01-01 00:00:00.000000'' AND accepted_at <= ''9999-12-31 23:59:59.999999'')) AND (crm_recorded_at IS NULL OR (crm_recorded_at >= ''1000-01-01 00:00:00.000000'' AND crm_recorded_at <= ''9999-12-31 23:59:59.999999'')) AND (payload_redacted_at IS NULL OR (payload_redacted_at >= ''1000-01-01 00:00:00.000000'' AND payload_redacted_at <= ''9999-12-31 23:59:59.999999''))),
    ADD CONSTRAINT booking_communication_dispatches_timestamp_order_ck CHECK (created_at <= retention_expires_at AND (accepted_at IS NULL OR accepted_at >= created_at) AND (crm_recorded_at IS NULL OR (accepted_at IS NOT NULL AND crm_recorded_at >= accepted_at)) AND (payload_redacted_at IS NULL OR payload_redacted_at >= created_at))',
    'ALTER TABLE booking_communication_dispatches
    DROP COLUMN failure_code,
    DROP COLUMN send_attempt_id,
    DROP COLUMN send_started_at,
    DROP CHECK booking_communication_dispatches_topic_ck,
    DROP CHECK booking_communication_dispatches_topic_recipient_kind_ck,
    DROP CHECK booking_communication_dispatches_state_ck,
    DROP CHECK booking_communication_dispatches_acceptance_ck,
    DROP CHECK booking_communication_dispatches_timestamp_domain_ck,
    DROP CHECK booking_communication_dispatches_timestamp_order_ck,
    DROP CHECK booking_communication_dispatches_send_attempt_ck,
    DROP CHECK booking_communication_dispatches_failure_code_ck,
    DROP CHECK booking_communication_dispatches_send_lifecycle_ck,
    ADD CONSTRAINT booking_communication_dispatches_topic_ck CHECK (topic IN (''reservation-confirmation'', ''reservation-internal-notification'')),
    ADD CONSTRAINT booking_communication_dispatches_topic_recipient_kind_ck CHECK ((topic = ''reservation-confirmation'' AND recipient_kind = ''guest'') OR (topic = ''reservation-internal-notification'' AND recipient_kind = ''internal'')),
    ADD CONSTRAINT booking_communication_dispatches_state_ck CHECK (dispatch_state IN (''queued'', ''accepted'', ''suppressed'')),
    ADD CONSTRAINT booking_communication_dispatches_acceptance_ck CHECK ((dispatch_state = ''accepted'' AND accepted_at IS NOT NULL) OR (dispatch_state IN (''queued'', ''suppressed'') AND accepted_at IS NULL AND provider_message_reference IS NULL AND crm_recorded_at IS NULL)),
    ADD CONSTRAINT booking_communication_dispatches_timestamp_domain_ck CHECK (created_at >= ''1000-01-01 00:00:00.000000'' AND created_at <= ''9999-12-31 23:59:59.999999'' AND retention_expires_at >= ''1000-01-01 00:00:00.000000'' AND retention_expires_at <= ''9999-12-31 23:59:59.999999'' AND (accepted_at IS NULL OR (accepted_at >= ''1000-01-01 00:00:00.000000'' AND accepted_at <= ''9999-12-31 23:59:59.999999'')) AND (crm_recorded_at IS NULL OR (crm_recorded_at >= ''1000-01-01 00:00:00.000000'' AND crm_recorded_at <= ''9999-12-31 23:59:59.999999'')) AND (payload_redacted_at IS NULL OR (payload_redacted_at >= ''1000-01-01 00:00:00.000000'' AND payload_redacted_at <= ''9999-12-31 23:59:59.999999''))),
    ADD CONSTRAINT booking_communication_dispatches_timestamp_order_ck CHECK (created_at <= retention_expires_at AND (accepted_at IS NULL OR accepted_at >= created_at) AND (crm_recorded_at IS NULL OR (accepted_at IS NOT NULL AND crm_recorded_at >= accepted_at)) AND (payload_redacted_at IS NULL OR payload_redacted_at >= created_at))'),
  'DO 0'
);
PREPARE booking_0018_rollback_stmt FROM @booking_0018_rollback_ddl;
EXECUTE booking_0018_rollback_stmt;
DEALLOCATE PREPARE booking_0018_rollback_stmt;
UNLOCK TABLES;
DROP TEMPORARY TABLE IF EXISTS booking_0018_rollback_guard;
CREATE TEMPORARY TABLE booking_0018_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0018_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0018_rollback_guard (violation)
SELECT IF(@booking_0018_rollback_safe, 0, 1);
DROP TEMPORARY TABLE booking_0018_rollback_guard;
