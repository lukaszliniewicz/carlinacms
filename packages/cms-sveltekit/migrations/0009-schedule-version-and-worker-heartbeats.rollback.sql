/*
 * Version counters and worker heartbeats are operational state that the
 * previous package neither reads nor depends on, so this rollback deliberately
 * drops them without a data-preservation guard. Losing that state is
 * acceptable; user-authored content is untouched.
 */
DROP TABLE IF EXISTS worker_heartbeats;

ALTER TABLE page_publication_schedules
  DROP COLUMN version,
  DROP COLUMN review_acknowledged;
