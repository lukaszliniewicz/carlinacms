ALTER TABLE navigation_items
  ADD INDEX navigation_locale_status_order_idx (
    locale,
    status,
    sort_order
  );

ALTER TABLE media_assets
  ADD INDEX media_assets_created_id_idx (
    created_at,
    id
  );

ALTER TABLE media_jobs
  ADD INDEX media_jobs_status_lease_attempts_idx (
    status,
    locked_at,
    attempts
  );
