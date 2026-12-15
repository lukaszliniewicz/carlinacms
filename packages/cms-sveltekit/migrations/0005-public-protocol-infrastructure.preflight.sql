SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'Public protocol infrastructure tables already exist; verify migration history before adopting them.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'public_protocol_rate_limits',
    'public_protocol_idempotency_claims',
    'public_protocol_audit_events'
  );
