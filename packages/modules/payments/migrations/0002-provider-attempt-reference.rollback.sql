/* Guarded rollback: removing this non-destructive uniqueness aid is allowed
 * only when the exact named index is present. */
DROP TEMPORARY TABLE IF EXISTS payments_0002_rollback_guard;
CREATE TEMPORARY TABLE payments_0002_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT payments_0002_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO payments_0002_rollback_guard (violation)
SELECT CASE WHEN COUNT(DISTINCT index_name) = 1
    AND COUNT(*) = 2
    AND SUM(CASE WHEN non_unique = 0 THEN 1 ELSE 0 END) = 2
    AND SUM(CASE WHEN seq_in_index = 1
          AND column_name = 'provider_key'
          AND index_type = 'BTREE'
          AND sub_part IS NULL
          AND collation = 'A'
        THEN 1 ELSE 0 END) = 1
    AND SUM(CASE WHEN seq_in_index = 2
          AND column_name = 'provider_attempt_reference'
          AND index_type = 'BTREE'
          AND sub_part IS NULL
          AND collation = 'A'
        THEN 1 ELSE 0 END) = 1
  THEN 0 ELSE 1 END
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name = 'payments_collection_attempts'
  AND index_name = 'payments_attempts_provider_reference_unique';
DROP TEMPORARY TABLE payments_0002_rollback_guard;
ALTER TABLE payments_collection_attempts
  DROP INDEX payments_attempts_provider_reference_unique;
