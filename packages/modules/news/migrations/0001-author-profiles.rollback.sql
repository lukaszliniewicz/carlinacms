UPDATE content_entries AS entry
LEFT JOIN (
  SELECT
    author_id,
    MIN(display_name) AS display_name
  FROM news_author_localizations
  GROUP BY author_id
) AS localized
  ON localized.author_id = entry.author_profile_id
SET entry.author_name = COALESCE(
  NULLIF(TRIM(entry.author_name), ''),
  localized.display_name
)
WHERE entry.attribution_mode = 'profile';

ALTER TABLE content_entries
  DROP FOREIGN KEY content_entries_author_profile_fk,
  DROP INDEX content_entries_author_profile_idx,
  DROP COLUMN author_profile_id,
  DROP COLUMN attribution_mode;

DROP TABLE IF EXISTS news_author_localizations;
DROP TABLE IF EXISTS news_authors;
