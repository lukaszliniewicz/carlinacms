SELECT
  CASE WHEN COUNT(*) = 15 THEN 1 ELSE 0 END AS ok,
  CASE
    WHEN COUNT(*) = 15 THEN 'ready'
    ELSE 'The site presentation tables or their required columns are incomplete.'
  END AS message
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name IN (
      'site_brand_profiles',
      'site_theme_settings',
      'site_seo_settings'
    )
  AND column_name IN (
      'id',
      'payload',
      'lock_version',
      'created_at',
      'updated_at'
    );
