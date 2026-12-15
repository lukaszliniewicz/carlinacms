SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE
    WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'The People locale-order index already exists; verify migration history before adopting it.'
  END AS message
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name = 'team_members'
  AND index_name = 'team_locale_order_idx';
