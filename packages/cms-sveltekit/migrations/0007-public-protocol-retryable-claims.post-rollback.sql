SET SESSION group_concat_max_len = 1048576;

WITH shape AS (
  SELECT
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS claim_columns,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_audit_events') AS audit_columns,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND constraint_name = 'public_protocol_idempotency_received_claimed_ck') AS received_check,
    (SELECT REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '') FROM information_schema.check_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'public_protocol_idempotency_status_ck') AS status_clause,
    (SELECT REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '') FROM information_schema.check_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'public_protocol_idempotency_lifecycle_ck') AS lifecycle_clause,
    (SELECT REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(9), ''), CHAR(10), ''), CHAR(13), '') FROM information_schema.check_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'public_protocol_audit_outcome_ck') AS outcome_clause
)
SELECT
  CASE WHEN claim_columns = 17 AND audit_columns = 6 AND received_check = 1
    AND status_clause IN ('statusin(''claimed'',''completed'')', '(statusin(''claimed'',''completed''))')
    AND lifecycle_clause IN ('status=''claimed''andresponse_statusisnullandresponseisnullandcompleted_atisnullorstatus=''completed''andresponse_statusbetween200and499andresponseisnotnullandcompleted_atisnotnull', '(((status=''claimed'')and(response_statusisnull)and(responseisnull)and(completed_atisnull))or((status=''completed'')and(response_statusbetween200and499)and(responseisnotnull)and(completed_atisnotnull)))')
    AND outcome_clause IN ('outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed'')', '(outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed''))')
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN status_clause IN ('statusin(''claimed'',''completed'')', '(statusin(''claimed'',''completed''))')
    AND outcome_clause IN ('outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed'')', '(outcomein(''accepted'',''replayed'',''rejected'',''rate-limited'',''idempotency-conflict'',''idempotency-in-progress'',''durable-handoff-unproven'',''completed''))')
  THEN 'ready' ELSE 'The public-protocol v7 shape was not restored after rollback.' END AS message
FROM shape;
