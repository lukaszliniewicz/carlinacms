SELECT
  CASE WHEN
    SUM(
      table_name = 'navigation_items'
      AND index_name = 'navigation_locale_status_order_idx'
      AND (
        (seq_in_index = 1 AND column_name = 'locale')
        OR (seq_in_index = 2 AND column_name = 'status')
        OR (seq_in_index = 3 AND column_name = 'sort_order')
      )
    ) = 3
    AND SUM(
      table_name = 'media_assets'
      AND index_name = 'media_assets_created_id_idx'
      AND (
        (seq_in_index = 1 AND column_name = 'created_at')
        OR (seq_in_index = 2 AND column_name = 'id')
      )
    ) = 2
    AND SUM(
      table_name = 'media_jobs'
      AND index_name = 'media_jobs_status_lease_attempts_idx'
      AND (
        (seq_in_index = 1 AND column_name = 'status')
        OR (seq_in_index = 2 AND column_name = 'locked_at')
        OR (seq_in_index = 3 AND column_name = 'attempts')
      )
    ) = 3
  THEN 1 ELSE 0 END AS ok,
  CASE
    WHEN
      SUM(
        table_name = 'navigation_items'
        AND index_name = 'navigation_locale_status_order_idx'
        AND (
          (seq_in_index = 1 AND column_name = 'locale')
          OR (seq_in_index = 2 AND column_name = 'status')
          OR (seq_in_index = 3 AND column_name = 'sort_order')
        )
      ) = 3
      AND SUM(
        table_name = 'media_assets'
        AND index_name = 'media_assets_created_id_idx'
        AND (
          (seq_in_index = 1 AND column_name = 'created_at')
          OR (seq_in_index = 2 AND column_name = 'id')
        )
      ) = 2
      AND SUM(
        table_name = 'media_jobs'
        AND index_name = 'media_jobs_status_lease_attempts_idx'
        AND (
          (seq_in_index = 1 AND column_name = 'status')
          OR (seq_in_index = 2 AND column_name = 'locked_at')
          OR (seq_in_index = 3 AND column_name = 'attempts')
        )
      ) = 3
    THEN 'ready'
    ELSE 'One or more CarlinaCMS query-path indexes are missing.'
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
