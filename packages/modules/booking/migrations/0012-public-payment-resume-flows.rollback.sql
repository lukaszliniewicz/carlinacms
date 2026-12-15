/* One locked snapshot governs each destructive statement.  Every unsafe
 * branch is a literal DO 0; the named guard is raised only after unlock. */
LOCK TABLES booking_public_reservation_resume_flows WRITE, booking_payment_holds WRITE;
SET @booking_0012_rollback_safe = (
  SELECT COUNT(*) FROM booking_public_reservation_resume_flows
  WHERE payment_hold_id IS NOT NULL OR payment_public_protocol_correlation_id IS NOT NULL OR details_public_protocol_correlation_id IS NOT NULL OR stage <> 'offer-review'
) = 0;
SET @booking_0012_rollback_drop_checks = IF(
  @booking_0012_rollback_safe,
  IF(LOWER(@@version_comment) LIKE '%mariadb%',
    'ALTER TABLE booking_public_reservation_resume_flows DROP CONSTRAINT booking_public_resume_flows_payment_stage_ck, DROP CONSTRAINT booking_public_resume_flows_details_correlation_ck, DROP CONSTRAINT booking_public_resume_flows_payment_correlation_ck, DROP CONSTRAINT booking_public_resume_flows_stage_ck',
    'ALTER TABLE booking_public_reservation_resume_flows DROP CHECK booking_public_resume_flows_payment_stage_ck, DROP CHECK booking_public_resume_flows_details_correlation_ck, DROP CHECK booking_public_resume_flows_payment_correlation_ck, DROP CHECK booking_public_resume_flows_stage_ck'
  ),
  'DO 0'
);
PREPARE booking_0012_rollback_drop_checks_stmt FROM @booking_0012_rollback_drop_checks;
EXECUTE booking_0012_rollback_drop_checks_stmt;
DEALLOCATE PREPARE booking_0012_rollback_drop_checks_stmt;
SET @booking_0012_rollback_drop_fk = IF(@booking_0012_rollback_safe, 'ALTER TABLE booking_public_reservation_resume_flows DROP FOREIGN KEY booking_public_resume_flows_payment_hold_fk', 'DO 0');
PREPARE booking_0012_rollback_drop_fk_stmt FROM @booking_0012_rollback_drop_fk;
EXECUTE booking_0012_rollback_drop_fk_stmt;
DEALLOCATE PREPARE booking_0012_rollback_drop_fk_stmt;
SET @booking_0012_rollback_drop_indexes = IF(@booking_0012_rollback_safe, 'ALTER TABLE booking_public_reservation_resume_flows DROP INDEX booking_public_resume_flows_payment_hold_unique, DROP INDEX booking_public_resume_flows_payment_hold_fk_idx', 'DO 0');
PREPARE booking_0012_rollback_drop_indexes_stmt FROM @booking_0012_rollback_drop_indexes;
EXECUTE booking_0012_rollback_drop_indexes_stmt;
DEALLOCATE PREPARE booking_0012_rollback_drop_indexes_stmt;
SET @booking_0012_rollback_drop_columns = IF(@booking_0012_rollback_safe, 'ALTER TABLE booking_public_reservation_resume_flows DROP COLUMN payment_hold_id, DROP COLUMN payment_public_protocol_correlation_id, DROP COLUMN details_public_protocol_correlation_id, DROP COLUMN stage', 'DO 0');
PREPARE booking_0012_rollback_drop_columns_stmt FROM @booking_0012_rollback_drop_columns;
EXECUTE booking_0012_rollback_drop_columns_stmt;
DEALLOCATE PREPARE booking_0012_rollback_drop_columns_stmt;
SET @booking_0012_rollback_drop_parent_identity = IF(@booking_0012_rollback_safe, 'ALTER TABLE booking_payment_holds DROP INDEX booking_payment_holds_resume_identity_unique', 'DO 0');
PREPARE booking_0012_rollback_drop_parent_identity_stmt FROM @booking_0012_rollback_drop_parent_identity;
EXECUTE booking_0012_rollback_drop_parent_identity_stmt;
DEALLOCATE PREPARE booking_0012_rollback_drop_parent_identity_stmt;
UNLOCK TABLES;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0012_rollback_guard;
CREATE TEMPORARY TABLE carlinacms_0012_rollback_guard (violation TINYINT NOT NULL, CONSTRAINT booking_0012_rollback_guard_ck CHECK (violation = 0)) ENGINE=InnoDB;
INSERT INTO carlinacms_0012_rollback_guard (violation) VALUES (IF(@booking_0012_rollback_safe, 0, 1));
DROP TEMPORARY TABLE carlinacms_0012_rollback_guard;
