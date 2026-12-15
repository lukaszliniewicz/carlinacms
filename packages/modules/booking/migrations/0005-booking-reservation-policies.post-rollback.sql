/* Exact v4 restoration oracle for 0005 rollback. */
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies') = 0
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND column_name IN ('reservation_policy_id', 'reservation_policy_version', 'reservation_policy_hash')) = 0
  AND (SELECT COUNT(*) FROM information_schema.table_constraints WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND constraint_name = 'booking_quotes_policy_shape_ck') = 0
  AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND constraint_name = 'booking_quotes_resource_policy_fk') = 0
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_quotes' AND index_name IN ('booking_quotes_policy_issued_idx', 'booking_quotes_policy_evidence_idx')) = 0
  AND (SELECT COUNT(*) FROM information_schema.table_constraints AS tc JOIN information_schema.check_constraints AS cc ON cc.constraint_schema = tc.constraint_schema AND cc.constraint_name = tc.constraint_name WHERE tc.constraint_schema = DATABASE() AND tc.table_name = 'booking_quotes' AND tc.constraint_name = 'booking_quotes_snapshot_version_ck' AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(cc.check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), '') IN ('snapshot_version=''booking-quote-snapshot-v1''', '(snapshot_version=''booking-quote-snapshot-v1'')')) = 1,
  1, 0
) AS ok,
IF((SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_policies') = 0,
  'ready',
  'Booking 0005 rollback left reservation-policy objects or failed to restore the v1 quote check.') AS message;
