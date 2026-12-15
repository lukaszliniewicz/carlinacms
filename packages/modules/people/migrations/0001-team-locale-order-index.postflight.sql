SELECT
  CASE WHEN
    SUM(seq_in_index = 1 AND column_name = 'locale') = 1
    AND SUM(seq_in_index = 2 AND column_name = 'sort_order') = 1
    AND COUNT(*) = 2
  THEN 1 ELSE 0 END AS ok,
  CASE
    WHEN
      SUM(seq_in_index = 1 AND column_name = 'locale') = 1
      AND SUM(seq_in_index = 2 AND column_name = 'sort_order') = 1
      AND COUNT(*) = 2
    THEN 'ready'
    ELSE 'The People locale-order index is missing or incomplete.'
  END AS message
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name = 'team_members'
  AND index_name = 'team_locale_order_idx';
