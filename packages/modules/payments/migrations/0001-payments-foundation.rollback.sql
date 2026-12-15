SET @payments_0001_rows = (SELECT (SELECT COUNT(*) FROM payments_obligations) + (SELECT COUNT(*) FROM payments_collection_attempts) + (SELECT COUNT(*) FROM payments_provider_events) + (SELECT COUNT(*) FROM payments_settlements) + (SELECT COUNT(*) FROM payments_refunds) + (SELECT COUNT(*) FROM payments_disputes) + (SELECT COUNT(*) FROM payments_transition_audits));
DROP TEMPORARY TABLE IF EXISTS payments_0001_rollback_guard;
CREATE TEMPORARY TABLE payments_0001_rollback_guard (violation TINYINT NOT NULL, CONSTRAINT payments_0001_rollback_guard_ck CHECK (violation = 0)) ENGINE=InnoDB;
INSERT INTO payments_0001_rollback_guard (violation) VALUES (IF(@payments_0001_rows = 0, 0, 1));
DROP TEMPORARY TABLE payments_0001_rollback_guard;
DROP TABLE payments_transition_audits, payments_disputes, payments_refunds, payments_settlements, payments_provider_events, payments_collection_attempts, payments_obligations;
