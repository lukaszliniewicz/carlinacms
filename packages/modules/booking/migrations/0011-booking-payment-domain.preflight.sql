/* v11 is deliberately additive.  Refuse partial payment-domain objects and
 * require the precise v10 owned namespace before ALTER/CREATE can begin. */
DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_preflight_guard;
CREATE TEMPORARY TABLE carlinacms_0011_preflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0011_preflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_preflight_guard (violation)
SELECT IF(
  (SELECT GROUP_CONCAT(table_name ORDER BY BINARY table_name SEPARATOR '|')
     FROM information_schema.tables
    WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') =
  'booking_availability_blocks|booking_command_receipts|booking_communication_dispatches|booking_holds|booking_party_legal_hold_states|booking_pricing_plans|booking_pricing_rules|booking_privacy_action_blockers|booking_privacy_actions|booking_public_reservation_completion_proofs|booking_public_reservation_resume_flows|booking_quotes|booking_reservation_guest_snapshots|booking_reservation_intakes|booking_reservation_legal_receipt_snapshots|booking_reservation_policies|booking_reservation_retained_legal_evidence|booking_reservation_special_wishes|booking_reservations|booking_resources'
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes' AND column_name = 'payment_hold_id') = 0
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND column_name = 'payment_hold_id') = 0
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name IN ('booking_reservation_intakes', 'booking_reservations') AND index_name IN ('booking_reservation_intakes_payment_hold_unique', 'booking_reservation_intakes_payment_hold_identity_unique', 'booking_reservations_payment_hold_unique', 'booking_reservation_intakes_payment_hold_fk_idx', 'booking_reservations_payment_hold_fk_idx')) = 0
  AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND constraint_name IN ('booking_reservation_intakes_payment_hold_fk', 'booking_reservations_payment_hold_fk')) = 0,
  0, 1
);
DROP TEMPORARY TABLE carlinacms_0011_preflight_guard;

SELECT CASE WHEN
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') = 20
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_payment_holds','booking_payment_schedules','booking_payment_schedule_items','booking_payment_settlement_receipts','booking_payment_reconciliation_cases')) = 0
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name IN ('booking_reservation_intakes','booking_reservations') AND column_name = 'payment_hold_id') = 0
THEN 1 ELSE 0 END AS ok,
CASE WHEN
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') = 20
THEN 'ready' ELSE 'Booking 0011 requires the exact v10 namespace and no payment-domain partial objects.' END AS message;
