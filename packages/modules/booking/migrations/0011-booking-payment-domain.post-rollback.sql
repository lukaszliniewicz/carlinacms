/* The previous immutable v10 contract is restored exactly: the complete
 * physical namespace is v10's 19-table aggregate plus its resume-flow table. */
DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_post_rollback_guard;
CREATE TEMPORARY TABLE carlinacms_0011_post_rollback_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0011_post_rollback_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_post_rollback_guard (violation)
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') = 20
  AND (SELECT GROUP_CONCAT(table_name ORDER BY BINARY table_name SEPARATOR '|') FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') =
    'booking_availability_blocks|booking_command_receipts|booking_communication_dispatches|booking_holds|booking_party_legal_hold_states|booking_pricing_plans|booking_pricing_rules|booking_privacy_action_blockers|booking_privacy_actions|booking_public_reservation_completion_proofs|booking_public_reservation_resume_flows|booking_quotes|booking_reservation_guest_snapshots|booking_reservation_intakes|booking_reservation_legal_receipt_snapshots|booking_reservation_policies|booking_reservation_retained_legal_evidence|booking_reservation_special_wishes|booking_reservations|booking_resources'
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name IN ('booking_reservation_intakes','booking_reservations') AND column_name = 'payment_hold_id') = 0
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes' AND index_name = 'booking_reservation_intakes_payment_hold_identity_unique') = 0
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_payment_holds','booking_payment_schedules','booking_payment_schedule_items','booking_payment_settlement_receipts','booking_payment_reconciliation_cases')) = 0,
  0, 1
);
SELECT 1 AS ok, 'ready' AS message;
DROP TEMPORARY TABLE carlinacms_0011_post_rollback_guard;
