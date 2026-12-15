SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE
    WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'One or more CarlinaCMS query-path indexes already exist; verify migration history before adopting them.'
  END AS message
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND (
    (table_name = 'navigation_items'
      AND index_name = 'navigation_locale_status_order_idx')
    OR (table_name = 'media_assets'
      AND index_name = 'media_assets_created_id_idx')
    OR (table_name = 'media_jobs'
      AND index_name = 'media_jobs_status_lease_attempts_idx')
  );
