SET SESSION group_concat_max_len = 1048576;

WITH shape AS (
  SELECT
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'public_protocol_rate_limits') AS rate_engine,
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS claim_engine,
    (SELECT engine FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events') AS audit_engine,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_rate_limits') AS rate_columns,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS claim_columns,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events') AS audit_columns,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_rate_limits' AND constraint_type = 'CHECK') AS rate_checks,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND constraint_type = 'CHECK') AS claim_checks,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_audit_events' AND constraint_type = 'CHECK') AS audit_checks,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND constraint_name = 'public_protocol_idempotency_received_claimed_ck') AS received_check,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_rate_limits' AND index_name IN ('PRIMARY', 'public_protocol_rate_limit_key_unique', 'public_protocol_rate_limit_expiry_idx')) AS rate_indexes,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND index_name IN ('PRIMARY', 'public_protocol_idempotency_key_unique', 'public_protocol_idempotency_expiry_idx', 'public_protocol_idempotency_claim_token_unique')) AS claim_indexes,
    (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events' AND index_name IN ('PRIMARY', 'public_protocol_audit_protocol_idx', 'public_protocol_audit_retention_idx')) AS audit_indexes,
    (SELECT REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '') FROM information_schema.check_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'public_protocol_idempotency_status_ck') AS status_clause,
    (SELECT REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '') FROM information_schema.check_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'public_protocol_idempotency_lifecycle_ck') AS lifecycle_clause,
    (SELECT REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '') FROM information_schema.check_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'public_protocol_audit_outcome_ck') AS outcome_clause
)
SELECT
  CASE WHEN UPPER(rate_engine) = 'INNODB' AND UPPER(claim_engine) = 'INNODB' AND UPPER(audit_engine) = 'INNODB'
    AND rate_columns = 9 AND claim_columns = 17 AND audit_columns = 6
    AND rate_checks = 5 AND claim_checks IN (11, 12) AND audit_checks IN (3, 4)
    AND received_check = 1 AND rate_indexes = 3 AND claim_indexes = 4 AND audit_indexes = 3
    AND status_clause IN ('statusin(''claimed'',''retryable'',''completed'')', '(statusin(''claimed'',''retryable'',''completed''))')
    AND lifecycle_clause IN ('statusin(''claimed'',''retryable'')andresponse_statusisnullandresponseisnullandcompleted_atisnullorstatus=''completed''andresponse_statusbetween200and499andresponseisnotnullandcompleted_atisnotnull', '(((statusin(''claimed'',''retryable''))and(response_statusisnull)and(responseisnull)and(completed_atisnull))or((status=''completed'')and(response_statusbetween200and499)and(responseisnotnull)and(completed_atisnotnull)))')
    AND outcome_clause IN ('outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed'',''retry-released'')', '(outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed'',''retry-released''))')
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN status_clause IN ('statusin(''claimed'',''retryable'',''completed'')', '(statusin(''claimed'',''retryable'',''completed''))')
    AND lifecycle_clause IS NOT NULL
    AND outcome_clause IN ('outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed'',''retry-released'')', '(outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed'',''retry-released''))')
  THEN 'ready' ELSE 'The v8 public-protocol retryable claim or audit constraints are incomplete.' END AS message
FROM shape;
