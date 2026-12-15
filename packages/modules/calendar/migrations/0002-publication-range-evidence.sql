ALTER TABLE calendar_publications
  ADD COLUMN start_date DATE NULL AFTER evidence_hash,
  ADD COLUMN end_date DATE NULL AFTER start_date,
  ADD CONSTRAINT calendar_publications_dates_ck CHECK (
    (start_date IS NULL AND end_date IS NULL)
    OR (
      start_date IS NOT NULL AND end_date IS NOT NULL
      AND start_date >= '1000-01-01'
      AND LAST_DAY(start_date) IS NOT NULL
      AND DAY(start_date) BETWEEN 1 AND DAY(LAST_DAY(start_date))
      AND LAST_DAY(end_date) IS NOT NULL
      AND DAY(end_date) BETWEEN 1 AND DAY(LAST_DAY(end_date))
      AND end_date > start_date
    )
  );
