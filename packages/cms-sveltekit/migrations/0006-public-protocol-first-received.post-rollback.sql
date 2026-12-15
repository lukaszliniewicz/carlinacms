SELECT
  CASE WHEN column_count = 16 AND received_column_count = 0 AND chronology_check_count = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN column_count = 16 AND received_column_count = 0 AND chronology_check_count = 0 THEN 'ready'
    ELSE 'The public-protocol first-received column or chronology check remains after rollback.'
  END AS message
FROM (
  SELECT
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims') AS column_count,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND column_name = 'received_at') AS received_column_count,
    (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'public_protocol_idempotency_claims' AND constraint_name = 'public_protocol_idempotency_received_claimed_ck') AS chronology_check_count
) AS rollback_shape;
