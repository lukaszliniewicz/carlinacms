SELECT
  CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE
    WHEN COUNT(*) = 0 THEN 'ready'
    ELSE 'One or more site presentation tables already exist; use an adoption plan after verifying site history.'
  END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'site_brand_profiles',
    'site_theme_settings',
    'site_seo_settings'
  );
