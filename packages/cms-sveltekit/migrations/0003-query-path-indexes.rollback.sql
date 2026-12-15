ALTER TABLE media_jobs
  DROP INDEX media_jobs_status_lease_attempts_idx;

ALTER TABLE media_assets
  DROP INDEX media_assets_created_id_idx;

ALTER TABLE navigation_items
  DROP INDEX navigation_locale_status_order_idx;
