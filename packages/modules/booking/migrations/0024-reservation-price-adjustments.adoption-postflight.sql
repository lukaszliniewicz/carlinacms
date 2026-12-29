/* Verify the complete v24 Booking schema after applying 0024. */
/*
 * Complete v14 cumulative Booking oracle. Earlier package-owned schema
 * contracts remain closed by name; v14 changes only the payment-schedule
 * snapshot-version CHECK while retaining exact columns, indexes, FKs, and CHECKs.
 * CHECK clauses are compared as an exact, named contract: catalog
 * spelling variants are listed below as data, never inferred by a permissive
 * normalizer. Summaries are materialized in separate statements because
 * MySQL cannot reopen a temporary table through multiple CTE branches.
 */
SET SESSION group_concat_max_len = 1048576;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_expected_checks;
CREATE TEMPORARY TABLE carlinacms_0011_booking_expected_checks (
  table_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (table_name, constraint_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_expected_checks (table_name, constraint_name, normalized_clause) VALUES
  ('booking_payment_holds', 'booking_payment_holds_quote_hash_ck', 'quote_snapshot_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_payment_holds', 'booking_payment_holds_currency_ck', 'currencyregexp''^[a-z]{3}$'''),
  ('booking_payment_holds', 'booking_payment_holds_dates_ck', 'arrival>=''1000-01-01''anddeparture<=''9999-12-31''anddeparture>arrival'),
  ('booking_payment_holds', 'booking_payment_holds_state_ck', 'statein(''active'',''released'',''confirmed'',''expired'')'),
  ('booking_payment_holds', 'booking_payment_holds_lifecycle_ck', '(state=''active''andreleased_atisnullandconfirmed_atisnull)or(statein(''released'',''expired'')andreleased_atisnotnullandconfirmed_atisnull)or(state=''confirmed''andreleased_atisnullandconfirmed_atisnotnull)'),
  ('booking_payment_holds', 'booking_payment_holds_timestamp_order_ck', 'created_at<=updated_atandexpires_at>created_atand(state<>''active''orupdated_at<expires_at)and(released_atisnullor(released_at=updated_atandreleased_at>=created_at))and(confirmed_atisnullor(confirmed_at=updated_atandconfirmed_at>=created_atandconfirmed_at<expires_at))'),
  ('booking_payment_holds', 'booking_payment_holds_lock_ck', 'lock_version>=1'),
  ('booking_payment_schedules', 'booking_payment_schedules_snapshot_version_ck', 'snapshot_versionin(''booking-payment-schedule-v1'',''booking-payment-schedule-v2'')'),
  ('booking_payment_schedules', 'booking_payment_schedules_quote_snapshot_version_ck', 'quote_snapshot_version=''booking-quote-snapshot-v2'''),
  ('booking_payment_schedules', 'booking_payment_schedules_hashes_ck', 'quote_snapshot_hashregexp''^[0-9a-f]{64}$''andreservation_policy_hashregexp''^[0-9a-f]{64}$''andsnapshot_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_payment_schedules', 'booking_payment_schedules_currency_ck', 'currencyregexp''^[a-z]{3}$'''),
  ('booking_payment_schedules', 'booking_payment_schedules_dates_ck', 'arrival>=''1000-01-01''anddeparture<=''9999-12-31''anddeparture>arrival'),
  ('booking_payment_schedules', 'booking_payment_schedules_mode_ck', 'schedule_modein(''deposit'',''full'')androunding=''half-up'''),
  ('booking_payment_schedules', 'booking_payment_schedules_total_ck', 'total_minorbetween1and9007199254740991'),
  ('booking_payment_schedules', 'booking_payment_schedules_snapshot_json_ck', 'json_valid(snapshot)andoctet_length(cast(snapshotascharcharactersetutf8mb4))between1and131072'),
  ('booking_payment_schedules', 'booking_payment_schedules_state_ck', 'statein(''pending-binding'',''collectable'',''confirmed'',''expired'',''reconciled'')'),
  ('booking_payment_schedules', 'booking_payment_schedules_closed_ck', '(statein(''pending-binding'',''collectable'')andclosed_atisnull)or(statein(''confirmed'',''expired'',''reconciled'')andclosed_atisnotnull)'),
  ('booking_payment_schedules', 'booking_payment_schedules_lock_ck', 'lock_version>=1'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_owner_reference_ck', 'owner_referenceregexp''^booking:[0-9a-f-]{36}:[0-9]{1,2}$'''),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_request_hash_ck', 'obligation_create_request_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_kind_ck', 'kindin(''full'',''deposit'',''balance'')'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_due_kind_ck', 'due_kindin(''immediate'',''after-creation'',''local-date'')'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_due_shape_ck', '(due_kind=''immediate''anddue_ruleisnullanddue_atisnullanddue_offset_hoursisnullanddue_timezoneisnullanddue_local_dateisnullanddue_utc_offset_secondsisnull)or(due_kind=''after-creation''anddue_ruleisnullanddue_atisnullanddue_offset_hoursbetween1and8760anddue_timezoneisnullanddue_local_dateisnullanddue_utc_offset_secondsisnull)or(due_kind=''local-date''anddue_rulein(''on-arrival'',''days-before-arrival'')anddue_atisnotnullanddue_offset_hoursisnullanddue_timezoneisnotnullanddue_local_dateisnotnullanddue_utc_offset_secondsbetween-50400and50400)'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_amount_ck', 'amount_minorbetween1and9007199254740991andsettled_amount_minorbetween0andamount_minor'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_state_ck', 'statein(''pending-binding'',''provisioning'',''bound'',''bound-expired'',''expired-unprovisioned'',''partial'',''settled'')'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_binding_ck', '(state=''pending-binding''andobligation_idisnullandprovisioning_started_atisnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnull)or(state=''provisioning''andobligation_idisnullandprovisioning_started_atisnotnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnull)or(state=''expired-unprovisioned''andobligation_idisnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnull)or(statein(''bound'',''bound-expired'',''partial'',''settled'')andobligation_idisnotnullandprovisioning_started_atisnotnullandbound_atisnotnull)'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_settlement_ck', '(statein(''pending-binding'',''provisioning'',''bound-expired'',''expired-unprovisioned'')andsettled_amount_minor=0andsettled_atisnull)or(state=''bound''andsettled_amount_minor=0andsettled_atisnull)or(state=''partial''andsettled_amount_minor>0andsettled_amount_minor<amount_minorandsettled_atisnull)or(state=''settled''andsettled_amount_minor=amount_minorandsettled_atisnotnull)'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_timestamp_order_ck', '(provisioning_started_atisnullorprovisioning_started_at>=created_at)and(bound_atisnullor(provisioning_started_atisnotnullandbound_at>=provisioning_started_at))and(settled_atisnullor(bound_atisnotnullandsettled_at>=bound_at))'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_lock_ck', 'lock_version>=1'),
  ('booking_payment_settlement_receipts', 'booking_payment_settlement_receipts_hash_ck', 'evidence_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_payment_settlement_receipts', 'booking_payment_settlement_receipts_currency_ck', 'currencyregexp''^[a-z]{3}$'''),
  ('booking_payment_settlement_receipts', 'booking_payment_settlement_receipts_amount_ck', 'amount_minorbetween1and9007199254740991'),
  ('booking_payment_settlement_receipts', 'booking_payment_settlement_receipts_outcome_ck', 'outcomein(''recorded'',''confirmed'',''reconciled'')'),
  ('booking_payment_reconciliation_cases', 'booking_payment_reconciliation_cases_code_ck', 'case_codein(''late-settlement'',''excess-settlement'',''inactive-hold'',''availability-conflict'',''confirmation-unavailable'')'),
  ('booking_payment_reconciliation_cases', 'booking_payment_reconciliation_cases_state_ck', 'statein(''open'',''resolved'')'),
  ('booking_payment_reconciliation_cases', 'booking_payment_reconciliation_cases_closed_ck', '(state=''open''andclosed_atisnull)or(state=''resolved''andclosed_atisnotnull)');

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_check_variants;
CREATE TEMPORARY TABLE carlinacms_0011_booking_check_variants (
  table_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  variant_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  variant_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  canonical_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (table_name, constraint_name, variant_hash)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_check_variants
  (table_name, constraint_name, variant_hash, variant_clause, canonical_clause)
SELECT table_name, constraint_name, SHA2(normalized_clause, 256), normalized_clause, normalized_clause
FROM carlinacms_0011_booking_expected_checks;
/* Exact MySQL 8.4 REGEXP_LIKE catalog renderings. */
INSERT INTO carlinacms_0011_booking_check_variants
  (table_name, constraint_name, variant_hash, variant_clause, canonical_clause) VALUES
  ('booking_payment_holds', 'booking_payment_holds_quote_hash_ck', SHA2('regexp_like(quote_snapshot_hash,''^[0-9a-f]{64}$'')', 256), 'regexp_like(quote_snapshot_hash,''^[0-9a-f]{64}$'')', 'quote_snapshot_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_payment_holds', 'booking_payment_holds_currency_ck', SHA2('regexp_like(currency,''^[a-z]{3}$'')', 256), 'regexp_like(currency,''^[a-z]{3}$'')', 'currencyregexp''^[a-z]{3}$'''),
  ('booking_payment_schedules', 'booking_payment_schedules_hashes_ck', SHA2('regexp_like(quote_snapshot_hash,''^[0-9a-f]{64}$'')andregexp_like(reservation_policy_hash,''^[0-9a-f]{64}$'')andregexp_like(snapshot_hash,''^[0-9a-f]{64}$'')', 256), 'regexp_like(quote_snapshot_hash,''^[0-9a-f]{64}$'')andregexp_like(reservation_policy_hash,''^[0-9a-f]{64}$'')andregexp_like(snapshot_hash,''^[0-9a-f]{64}$'')', 'quote_snapshot_hashregexp''^[0-9a-f]{64}$''andreservation_policy_hashregexp''^[0-9a-f]{64}$''andsnapshot_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_payment_schedules', 'booking_payment_schedules_currency_ck', SHA2('regexp_like(currency,''^[a-z]{3}$'')', 256), 'regexp_like(currency,''^[a-z]{3}$'')', 'currencyregexp''^[a-z]{3}$'''),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_owner_reference_ck', SHA2('regexp_like(owner_reference,''^booking:[0-9a-f-]{36}:[0-9]{1,2}$'')', 256), 'regexp_like(owner_reference,''^booking:[0-9a-f-]{36}:[0-9]{1,2}$'')', 'owner_referenceregexp''^booking:[0-9a-f-]{36}:[0-9]{1,2}$'''),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_request_hash_ck', SHA2('regexp_like(obligation_create_request_hash,''^[0-9a-f]{64}$'')', 256), 'regexp_like(obligation_create_request_hash,''^[0-9a-f]{64}$'')', 'obligation_create_request_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_payment_settlement_receipts', 'booking_payment_settlement_receipts_hash_ck', SHA2('regexp_like(evidence_hash,''^[0-9a-f]{64}$'')', 256), 'regexp_like(evidence_hash,''^[0-9a-f]{64}$'')', 'evidence_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_payment_settlement_receipts', 'booking_payment_settlement_receipts_currency_ck', SHA2('regexp_like(currency,''^[a-z]{3}$'')', 256), 'regexp_like(currency,''^[a-z]{3}$'')', 'currencyregexp''^[a-z]{3}$''');
/* Exact MariaDB 11.8 lifecycle renderings with redundant OR-term wrappers omitted. */
INSERT INTO carlinacms_0011_booking_check_variants
  (table_name, constraint_name, variant_hash, variant_clause, canonical_clause) VALUES
  ('booking_payment_holds', 'booking_payment_holds_lifecycle_ck', SHA2('state=''active''andreleased_atisnullandconfirmed_atisnullorstatein(''released'',''expired'')andreleased_atisnotnullandconfirmed_atisnullorstate=''confirmed''andreleased_atisnullandconfirmed_atisnotnull', 256), 'state=''active''andreleased_atisnullandconfirmed_atisnullorstatein(''released'',''expired'')andreleased_atisnotnullandconfirmed_atisnullorstate=''confirmed''andreleased_atisnullandconfirmed_atisnotnull', '(state=''active''andreleased_atisnullandconfirmed_atisnull)or(statein(''released'',''expired'')andreleased_atisnotnullandconfirmed_atisnull)or(state=''confirmed''andreleased_atisnullandconfirmed_atisnotnull)'),
  ('booking_payment_schedules', 'booking_payment_schedules_closed_ck', SHA2('statein(''pending-binding'',''collectable'')andclosed_atisnullorstatein(''confirmed'',''expired'',''reconciled'')andclosed_atisnotnull', 256), 'statein(''pending-binding'',''collectable'')andclosed_atisnullorstatein(''confirmed'',''expired'',''reconciled'')andclosed_atisnotnull', '(statein(''pending-binding'',''collectable'')andclosed_atisnull)or(statein(''confirmed'',''expired'',''reconciled'')andclosed_atisnotnull)'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_due_shape_ck', SHA2('due_kind=''immediate''anddue_ruleisnullanddue_atisnullanddue_offset_hoursisnullanddue_timezoneisnullanddue_local_dateisnullanddue_utc_offset_secondsisnullordue_kind=''after-creation''anddue_ruleisnullanddue_atisnullanddue_offset_hoursbetween1and8760anddue_timezoneisnullanddue_local_dateisnullanddue_utc_offset_secondsisnullordue_kind=''local-date''anddue_rulein(''on-arrival'',''days-before-arrival'')anddue_atisnotnullanddue_offset_hoursisnullanddue_timezoneisnotnullanddue_local_dateisnotnullanddue_utc_offset_secondsbetween-50400and50400', 256), 'due_kind=''immediate''anddue_ruleisnullanddue_atisnullanddue_offset_hoursisnullanddue_timezoneisnullanddue_local_dateisnullanddue_utc_offset_secondsisnullordue_kind=''after-creation''anddue_ruleisnullanddue_atisnullanddue_offset_hoursbetween1and8760anddue_timezoneisnullanddue_local_dateisnullanddue_utc_offset_secondsisnullordue_kind=''local-date''anddue_rulein(''on-arrival'',''days-before-arrival'')anddue_atisnotnullanddue_offset_hoursisnullanddue_timezoneisnotnullanddue_local_dateisnotnullanddue_utc_offset_secondsbetween-50400and50400', '(due_kind=''immediate''anddue_ruleisnullanddue_atisnullanddue_offset_hoursisnullanddue_timezoneisnullanddue_local_dateisnullanddue_utc_offset_secondsisnull)or(due_kind=''after-creation''anddue_ruleisnullanddue_atisnullanddue_offset_hoursbetween1and8760anddue_timezoneisnullanddue_local_dateisnullanddue_utc_offset_secondsisnull)or(due_kind=''local-date''anddue_rulein(''on-arrival'',''days-before-arrival'')anddue_atisnotnullanddue_offset_hoursisnullanddue_timezoneisnotnullanddue_local_dateisnotnullanddue_utc_offset_secondsbetween-50400and50400)'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_binding_ck', SHA2('state=''pending-binding''andobligation_idisnullandprovisioning_started_atisnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnullorstate=''provisioning''andobligation_idisnullandprovisioning_started_atisnotnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnullorstate=''expired-unprovisioned''andobligation_idisnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnullorstatein(''bound'',''bound-expired'',''partial'',''settled'')andobligation_idisnotnullandprovisioning_started_atisnotnullandbound_atisnotnull', 256), 'state=''pending-binding''andobligation_idisnullandprovisioning_started_atisnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnullorstate=''provisioning''andobligation_idisnullandprovisioning_started_atisnotnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnullorstate=''expired-unprovisioned''andobligation_idisnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnullorstatein(''bound'',''bound-expired'',''partial'',''settled'')andobligation_idisnotnullandprovisioning_started_atisnotnullandbound_atisnotnull', '(state=''pending-binding''andobligation_idisnullandprovisioning_started_atisnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnull)or(state=''provisioning''andobligation_idisnullandprovisioning_started_atisnotnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnull)or(state=''expired-unprovisioned''andobligation_idisnullandbound_atisnullandsettled_amount_minor=0andsettled_atisnull)or(statein(''bound'',''bound-expired'',''partial'',''settled'')andobligation_idisnotnullandprovisioning_started_atisnotnullandbound_atisnotnull)'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_settlement_ck', SHA2('statein(''pending-binding'',''provisioning'',''bound-expired'',''expired-unprovisioned'')andsettled_amount_minor=0andsettled_atisnullorstate=''bound''andsettled_amount_minor=0andsettled_atisnullorstate=''partial''andsettled_amount_minor>0andsettled_amount_minor<amount_minorandsettled_atisnullorstate=''settled''andsettled_amount_minor=amount_minorandsettled_atisnotnull', 256), 'statein(''pending-binding'',''provisioning'',''bound-expired'',''expired-unprovisioned'')andsettled_amount_minor=0andsettled_atisnullorstate=''bound''andsettled_amount_minor=0andsettled_atisnullorstate=''partial''andsettled_amount_minor>0andsettled_amount_minor<amount_minorandsettled_atisnullorstate=''settled''andsettled_amount_minor=amount_minorandsettled_atisnotnull', '(statein(''pending-binding'',''provisioning'',''bound-expired'',''expired-unprovisioned'')andsettled_amount_minor=0andsettled_atisnull)or(state=''bound''andsettled_amount_minor=0andsettled_atisnull)or(state=''partial''andsettled_amount_minor>0andsettled_amount_minor<amount_minorandsettled_atisnull)or(state=''settled''andsettled_amount_minor=amount_minorandsettled_atisnotnull)'),
  ('booking_payment_schedule_items', 'booking_payment_schedule_items_timestamp_order_ck', SHA2('(provisioning_started_atisnullorprovisioning_started_at>=created_at)and(bound_atisnullorprovisioning_started_atisnotnullandbound_at>=provisioning_started_at)and(settled_atisnullorbound_atisnotnullandsettled_at>=bound_at)', 256), '(provisioning_started_atisnullorprovisioning_started_at>=created_at)and(bound_atisnullorprovisioning_started_atisnotnullandbound_at>=provisioning_started_at)and(settled_atisnullorbound_atisnotnullandsettled_at>=bound_at)', '(provisioning_started_atisnullorprovisioning_started_at>=created_at)and(bound_atisnullor(provisioning_started_atisnotnullandbound_at>=provisioning_started_at))and(settled_atisnullor(bound_atisnotnullandsettled_at>=bound_at))'),
  ('booking_payment_reconciliation_cases', 'booking_payment_reconciliation_cases_closed_ck', SHA2('state=''open''andclosed_atisnullorstate=''resolved''andclosed_atisnotnull', 256), 'state=''open''andclosed_atisnullorstate=''resolved''andclosed_atisnotnull', '(state=''open''andclosed_atisnull)or(state=''resolved''andclosed_atisnotnull)'),
  ('booking_payment_holds', 'booking_payment_holds_timestamp_order_ck', SHA2('created_at<=updated_atandexpires_at>created_atand(state<>''active''orupdated_at<expires_at)and(released_atisnullorreleased_at=updated_atandreleased_at>=created_at)and(confirmed_atisnullorconfirmed_at=updated_atandconfirmed_at>=created_atandconfirmed_at<expires_at)', 256), 'created_at<=updated_atandexpires_at>created_atand(state<>''active''orupdated_at<expires_at)and(released_atisnullorreleased_at=updated_atandreleased_at>=created_at)and(confirmed_atisnullorconfirmed_at=updated_atandconfirmed_at>=created_atandconfirmed_at<expires_at)', 'created_at<=updated_atandexpires_at>created_atand(state<>''active''orupdated_at<expires_at)and(released_atisnullor(released_at=updated_atandreleased_at>=created_at))and(confirmed_atisnullor(confirmed_at=updated_atandconfirmed_at>=created_atandconfirmed_at<expires_at))'),
  ('booking_payment_schedules', 'booking_payment_schedules_snapshot_json_ck', SHA2('json_valid(snapshot)andoctet_length(cast(snapshotascharcharsetutf8mb4))between1and131072', 256), 'json_valid(snapshot)andoctet_length(cast(snapshotascharcharsetutf8mb4))between1and131072', 'json_valid(snapshot)andoctet_length(cast(snapshotascharcharactersetutf8mb4))between1and131072');

/* Exact MySQL 8.4 redundant-parenthesis renderings, keyed by named clause hashes. */
DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_mysql_check_hashes;
CREATE TEMPORARY TABLE carlinacms_0011_booking_mysql_check_hashes (
  table_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  variant_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (table_name, constraint_name, variant_hash)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_mysql_check_hashes (table_name, constraint_name, variant_hash) VALUES
  ('booking_payment_holds','booking_payment_holds_dates_ck','d785279b050e1b06d40f64b86aa35ffe022da606225a34f55eb2f7c58a96a45b'),
  ('booking_payment_holds','booking_payment_holds_lifecycle_ck','a92787034b348ddadf3fe458923bc3c4ed17204f670e6d4b3ce5708e65c45f04'),
  ('booking_payment_holds','booking_payment_holds_lock_ck','b355a3622b829dd64e0f242d85e65c4e11dfa685a234db1160d6a7932db9b408'),
  ('booking_payment_holds','booking_payment_holds_state_ck','2cf5dec698398923b523403685bc69cbbd6d06714fd948c9928fef8739989e00'),
  ('booking_payment_holds','booking_payment_holds_timestamp_order_ck','ba38cc2bc62062cbc43bcfb7efaeb399f0b2552ad6498b74b0d7002bee68ed37'),
  ('booking_payment_reconciliation_cases','booking_payment_reconciliation_cases_closed_ck','c918d9853e9eff6151292cc220695ab43f1efc087ef21555afc009db2fe4e044'),
  ('booking_payment_reconciliation_cases','booking_payment_reconciliation_cases_code_ck','339525954e97692aa33249ba0c5cdcd65bddb0ca4e6e16d4933990bf820f7ef6'),
  ('booking_payment_reconciliation_cases','booking_payment_reconciliation_cases_state_ck','4ad7ea2c57e523791e745db35abdddecd9716ebfd491c4c75781873a7800739e'),
  ('booking_payment_schedule_items','booking_payment_schedule_items_amount_ck','d5dc4cb2161437445b3642daeab8197bd04fe6b698d47dd909af759c4ae609d2'),
  ('booking_payment_schedule_items','booking_payment_schedule_items_binding_ck','253d8fcff7e3a6a3384fffb056fc1240ebe5c0c36e6dec1540c9dacfaa8542c9'),
  ('booking_payment_schedule_items','booking_payment_schedule_items_due_kind_ck','bba267db88fbb2e2f04f042f8b59b172b5d28be147db33a2cda6bdce93278f04'),
  ('booking_payment_schedule_items','booking_payment_schedule_items_due_shape_ck','b508210ac57b88469cf9d083e61012819fe691f4c296ab3bcdf9285620fb75e2'),
  ('booking_payment_schedule_items','booking_payment_schedule_items_kind_ck','fd4d47896a7b07b8d16871cafab004d49bd12815923a92417c90c28c16a31a55'),
  ('booking_payment_schedule_items','booking_payment_schedule_items_lock_ck','b355a3622b829dd64e0f242d85e65c4e11dfa685a234db1160d6a7932db9b408'),
  ('booking_payment_schedule_items','booking_payment_schedule_items_settlement_ck','377c88e7dd4933e2f42d21d81241f136697eab617e3454e8484ee761a2608815'),
  ('booking_payment_schedule_items','booking_payment_schedule_items_state_ck','1f1af43bca47bca087944c1193d516decacba59990e79b3c7773c8f0db90e3f4'),
  ('booking_payment_schedule_items','booking_payment_schedule_items_timestamp_order_ck','6ecee22fb0a20efacb0decbb36663db32e1c38464bba4dffbc3149a69dcd88f0'),
  ('booking_payment_schedules','booking_payment_schedules_closed_ck','6cd86932815c88309ecd81fff609e65a900cc351abacc25099c6567fb6621267'),
  ('booking_payment_schedules','booking_payment_schedules_dates_ck','d785279b050e1b06d40f64b86aa35ffe022da606225a34f55eb2f7c58a96a45b'),
  ('booking_payment_schedules','booking_payment_schedules_hashes_ck','1d3771b5217bd1403fada88f00d242d626c0717de7386d1c4e36a2232f4df82a'),
  ('booking_payment_schedules','booking_payment_schedules_lock_ck','b355a3622b829dd64e0f242d85e65c4e11dfa685a234db1160d6a7932db9b408'),
  ('booking_payment_schedules','booking_payment_schedules_mode_ck','53f5f98c547fe52f5c73fe37e33d8642b97040027649515502a5f441e0544ea6'),
  ('booking_payment_schedules','booking_payment_schedules_quote_snapshot_version_ck','2059f34f558d28f1dadb67ad2b9e6ab6bb54aa9dcb620b8a13296c2df0a1d216'),
  ('booking_payment_schedules','booking_payment_schedules_snapshot_json_ck','0694e142953c21195048a935bd1967c53422891611af62a8ba56d781bec21ece'),
  ('booking_payment_schedules','booking_payment_schedules_snapshot_version_ck','934754ea45fe8e12cf0a4dab279e1caf6b498faf0194729374cdfc3f97d223f4'),
  ('booking_payment_schedules','booking_payment_schedules_state_ck','ca072488ebbe114fa77acf6f9ede44139ab3b4b262ca11e667e4432e6550ee97'),
  ('booking_payment_schedules','booking_payment_schedules_total_ck','b962cdf8a19edd8bb7e46be21631442681b869ebf22ae23fbc04b416904798e0'),
  ('booking_payment_settlement_receipts','booking_payment_settlement_receipts_amount_ck','6a483be1f1e36863d82653013f26e8dd644092ea54e90ceb1d21805a77aa6756'),
  ('booking_payment_settlement_receipts','booking_payment_settlement_receipts_outcome_ck','850a60b6a9fa1574229c3bad92977f4326f247aa399e2c5589f2475f9303b8b8');

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_checks;
CREATE TEMPORARY TABLE carlinacms_0011_booking_checks (
  table_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (table_name, constraint_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_checks (table_name, constraint_name, normalized_clause)
SELECT CONVERT(tc.table_name USING ascii) COLLATE ascii_bin,
  CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin,
  LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    CONVERT(cc.check_clause USING ascii) COLLATE ascii_bin,
    _ascii'`' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(92 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_utf8mb4' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_latin1' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_ascii' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii' ' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(10 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(13 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(9 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin))
FROM information_schema.check_constraints AS cc
JOIN information_schema.table_constraints AS tc
  ON CONVERT(tc.constraint_schema USING ascii) COLLATE ascii_bin = CONVERT(cc.constraint_schema USING ascii) COLLATE ascii_bin
 AND CONVERT(tc.constraint_name USING ascii) COLLATE ascii_bin = CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin
 AND CONVERT(tc.constraint_type USING ascii) COLLATE ascii_bin = _ascii'CHECK' COLLATE ascii_bin
WHERE CONVERT(cc.constraint_schema USING ascii) COLLATE ascii_bin = CONVERT(DATABASE() USING ascii) COLLATE ascii_bin
  AND CONVERT(tc.table_name USING ascii) COLLATE ascii_bin IN (
    _ascii'booking_payment_holds' COLLATE ascii_bin,
    _ascii'booking_payment_schedules' COLLATE ascii_bin,
    _ascii'booking_payment_schedule_items' COLLATE ascii_bin,
    _ascii'booking_payment_settlement_receipts' COLLATE ascii_bin,
    _ascii'booking_payment_reconciliation_cases' COLLATE ascii_bin
  )
  AND CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin <> _ascii'booking_payment_schedule_items_adjusted_ck' COLLATE ascii_bin
  AND (SELECT COUNT(*) FROM information_schema.table_constraints AS same_name
       WHERE CONVERT(same_name.constraint_schema USING ascii) COLLATE ascii_bin = CONVERT(tc.constraint_schema USING ascii) COLLATE ascii_bin
         AND CONVERT(same_name.constraint_name USING ascii) COLLATE ascii_bin = CONVERT(tc.constraint_name USING ascii) COLLATE ascii_bin
         AND CONVERT(same_name.constraint_type USING ascii) COLLATE ascii_bin = _ascii'CHECK' COLLATE ascii_bin) = 1;
UPDATE carlinacms_0011_booking_checks AS actual
JOIN carlinacms_0011_booking_check_variants AS variant
  ON variant.table_name = actual.table_name
 AND variant.constraint_name = actual.constraint_name
 AND variant.variant_hash = CONVERT(SHA2(actual.normalized_clause, 256) USING ascii) COLLATE ascii_bin
 AND variant.variant_clause = actual.normalized_clause
SET actual.normalized_clause = variant.canonical_clause;
UPDATE carlinacms_0011_booking_checks AS actual
JOIN carlinacms_0011_booking_mysql_check_hashes AS variant
  ON variant.table_name = actual.table_name
 AND variant.constraint_name = actual.constraint_name
 AND variant.variant_hash = CONVERT(SHA2(actual.normalized_clause, 256) USING ascii) COLLATE ascii_bin
JOIN carlinacms_0011_booking_expected_checks AS expected
  ON expected.table_name = actual.table_name
 AND expected.constraint_name = actual.constraint_name
SET actual.normalized_clause = expected.normalized_clause;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_check_summary;
CREATE TEMPORARY TABLE carlinacms_0011_booking_check_summary (
  table_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  check_count INT NOT NULL,
  check_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (table_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_check_summary
  (table_name, check_count, check_fingerprint)
SELECT table_name, COUNT(*),
  CONVERT(SHA2(GROUP_CONCAT(CONCAT(
    constraint_name,
    _ascii'=' COLLATE ascii_bin,
    CONVERT(SHA2(normalized_clause, 256) USING ascii) COLLATE ascii_bin
  ) ORDER BY BINARY constraint_name SEPARATOR '|'), 256) USING ascii) COLLATE ascii_bin
FROM carlinacms_0011_booking_checks
GROUP BY table_name;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_check_oracle;
CREATE TEMPORARY TABLE carlinacms_0011_booking_check_oracle (
  summary_count INT NOT NULL,
  payment_holds_check_count INT NULL,
  payment_holds_check_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  payment_schedules_check_count INT NULL,
  payment_schedules_check_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  payment_schedule_items_check_count INT NULL,
  payment_schedule_items_check_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  payment_settlement_receipts_check_count INT NULL,
  payment_settlement_receipts_check_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  payment_reconciliation_cases_check_count INT NULL,
  payment_reconciliation_cases_check_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_check_oracle
SELECT
  COUNT(*),
  MAX(CASE WHEN table_name = _ascii'booking_payment_holds' COLLATE ascii_bin THEN check_count END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_holds' COLLATE ascii_bin THEN check_fingerprint END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_schedules' COLLATE ascii_bin THEN check_count END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_schedules' COLLATE ascii_bin THEN check_fingerprint END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_schedule_items' COLLATE ascii_bin THEN check_count END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_schedule_items' COLLATE ascii_bin THEN check_fingerprint END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_settlement_receipts' COLLATE ascii_bin THEN check_count END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_settlement_receipts' COLLATE ascii_bin THEN check_fingerprint END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_reconciliation_cases' COLLATE ascii_bin THEN check_count END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_reconciliation_cases' COLLATE ascii_bin THEN check_fingerprint END)
FROM carlinacms_0011_booking_check_summary;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_check_matches;
CREATE TEMPORARY TABLE carlinacms_0011_booking_check_matches (
  matched_check_count INT NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_check_matches (matched_check_count)
SELECT COUNT(*)
FROM carlinacms_0011_booking_expected_checks AS expected
JOIN carlinacms_0011_booking_checks AS actual
  ON actual.table_name = expected.table_name
 AND actual.constraint_name = expected.constraint_name
 AND actual.normalized_clause = expected.normalized_clause;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_server;
CREATE TEMPORARY TABLE carlinacms_0011_booking_server (
  is_mariadb TINYINT NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_server (is_mariadb)
SELECT IF(
  LOCATE(_ascii'mariadb' COLLATE ascii_bin, CONVERT(LOWER(CONCAT(CAST(@@version AS CHAR), CAST(@@version_comment AS CHAR))) USING ascii) COLLATE ascii_bin) > 0,
  1,
  0
);
SELECT is_mariadb INTO @booking_0011_is_mariadb
FROM carlinacms_0011_booking_server;
DROP TEMPORARY TABLE carlinacms_0011_booking_server;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_columns;
CREATE TEMPORARY TABLE carlinacms_0011_booking_columns (
  table_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  signature LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (table_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_columns (table_name, signature)
SELECT CONVERT(c.table_name USING ascii) COLLATE ascii_bin,
  GROUP_CONCAT(CONCAT(
    CONVERT(c.column_name USING ascii) COLLATE ascii_bin,
    _ascii'=' COLLATE ascii_bin,
    CONVERT(c.ordinal_position USING ascii) COLLATE ascii_bin,
    _ascii':' COLLATE ascii_bin,
    CONVERT(CASE
      WHEN CONVERT(LOWER(c.data_type) USING ascii) COLLATE ascii_bin = _ascii'json' COLLATE ascii_bin
       AND CONVERT(c.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedules' COLLATE ascii_bin
       AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'snapshot' COLLATE ascii_bin THEN _ascii'json' COLLATE ascii_bin
      WHEN CONVERT(LOWER(c.data_type) USING ascii) COLLATE ascii_bin = _ascii'longtext' COLLATE ascii_bin
       AND CONVERT(c.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedules' COLLATE ascii_bin
       AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'snapshot' COLLATE ascii_bin
       AND @booking_0011_is_mariadb = 1 THEN _ascii'json' COLLATE ascii_bin
      WHEN CONVERT(LOWER(c.data_type) USING ascii) COLLATE ascii_bin = _ascii'int' COLLATE ascii_bin
       AND CONVERT(c.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedule_items' COLLATE ascii_bin
       AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'due_utc_offset_seconds' COLLATE ascii_bin
       AND LOCATE(_ascii'unsigned' COLLATE ascii_bin, CONVERT(LOWER(c.column_type) USING ascii) COLLATE ascii_bin) = 0 THEN _ascii'int' COLLATE ascii_bin
      WHEN CONVERT(LOWER(c.data_type) USING ascii) COLLATE ascii_bin = _ascii'int' COLLATE ascii_bin
       AND LOCATE(_ascii'unsigned' COLLATE ascii_bin, CONVERT(LOWER(c.column_type) USING ascii) COLLATE ascii_bin) > 0 THEN _ascii'int unsigned' COLLATE ascii_bin
      WHEN CONVERT(LOWER(c.data_type) USING ascii) COLLATE ascii_bin = _ascii'bigint' COLLATE ascii_bin
       AND LOCATE(_ascii'unsigned' COLLATE ascii_bin, CONVERT(LOWER(c.column_type) USING ascii) COLLATE ascii_bin) > 0
       AND (
         (CONVERT(c.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedules' COLLATE ascii_bin AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'total_minor' COLLATE ascii_bin)
         OR (CONVERT(c.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedule_items' COLLATE ascii_bin AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin IN (_ascii'amount_minor' COLLATE ascii_bin, _ascii'settled_amount_minor' COLLATE ascii_bin))
         OR (CONVERT(c.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_settlement_receipts' COLLATE ascii_bin AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'amount_minor' COLLATE ascii_bin)
       ) THEN _ascii'bigint unsigned' COLLATE ascii_bin
      ELSE CONVERT(LOWER(c.column_type) USING ascii) COLLATE ascii_bin
    END USING ascii) COLLATE ascii_bin,
    _ascii':' COLLATE ascii_bin,
    CONVERT(c.is_nullable USING ascii) COLLATE ascii_bin,
    _ascii':' COLLATE ascii_bin,
    CONVERT(CASE
      WHEN c.column_default IS NULL
        OR UPPER(TRIM(CONVERT(CAST(c.column_default AS CHAR) USING ascii) COLLATE ascii_bin)) = _ascii'NULL' COLLATE ascii_bin THEN _ascii'<NULL>' COLLATE ascii_bin
      WHEN UPPER(TRIM(CONVERT(CAST(c.column_default AS CHAR) USING ascii) COLLATE ascii_bin)) = _ascii'CURRENT_TIMESTAMP(6)' COLLATE ascii_bin THEN _ascii'CURRENT_TIMESTAMP(6)' COLLATE ascii_bin
      ELSE TRIM(BOTH CHAR(39 USING ascii) FROM CONVERT(CAST(c.column_default AS CHAR) USING ascii) COLLATE ascii_bin)
    END USING ascii) COLLATE ascii_bin,
    _ascii':' COLLATE ascii_bin,
    CONVERT(CASE
      WHEN CONVERT(c.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedules' COLLATE ascii_bin
       AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'snapshot' COLLATE ascii_bin
       AND CONVERT(LOWER(c.data_type) USING ascii) COLLATE ascii_bin = _ascii'longtext' COLLATE ascii_bin
       AND CONVERT(LOWER(c.character_set_name) USING ascii) COLLATE ascii_bin = _ascii'utf8mb4' COLLATE ascii_bin
       AND CONVERT(LOWER(c.collation_name) USING ascii) COLLATE ascii_bin = _ascii'utf8mb4_bin' COLLATE ascii_bin
       AND @booking_0011_is_mariadb = 1 THEN _ascii'<DEFAULT>' COLLATE ascii_bin
      WHEN c.collation_name IS NULL THEN _ascii'<DEFAULT>' COLLATE ascii_bin
      WHEN CONVERT(LOWER(c.character_set_name) USING ascii) COLLATE ascii_bin = _ascii'utf8mb4' COLLATE ascii_bin
       AND CONVERT(LOWER(c.collation_name) USING ascii) COLLATE ascii_bin = CONVERT(LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())) USING ascii) COLLATE ascii_bin
        THEN _ascii'<DEFAULT>' COLLATE ascii_bin
      WHEN CONVERT(LOWER(COALESCE(CONVERT(c.character_set_name USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)) USING ascii) COLLATE ascii_bin = _ascii'ascii' COLLATE ascii_bin
       AND CONVERT(LOWER(COALESCE(CONVERT(c.collation_name USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)) USING ascii) COLLATE ascii_bin = _ascii'ascii_bin' COLLATE ascii_bin
        THEN _ascii'ascii:ascii_bin' COLLATE ascii_bin
      ELSE CONCAT(CONVERT(LOWER(c.character_set_name) USING ascii) COLLATE ascii_bin, _ascii':' COLLATE ascii_bin, CONVERT(LOWER(c.collation_name) USING ascii) COLLATE ascii_bin)
    END USING ascii) COLLATE ascii_bin
  ) ORDER BY c.ordinal_position SEPARATOR '|')
FROM information_schema.columns AS c
WHERE CONVERT(c.table_schema USING ascii) COLLATE ascii_bin = CONVERT(DATABASE() USING ascii) COLLATE ascii_bin
  AND CONVERT(c.table_name USING ascii) COLLATE ascii_bin IN (
    _ascii'booking_payment_holds' COLLATE ascii_bin,
    _ascii'booking_payment_schedules' COLLATE ascii_bin,
    _ascii'booking_payment_schedule_items' COLLATE ascii_bin,
    _ascii'booking_payment_settlement_receipts' COLLATE ascii_bin,
    _ascii'booking_payment_reconciliation_cases' COLLATE ascii_bin
  )
  AND NOT (
    CONVERT(c.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedule_items' COLLATE ascii_bin
    AND CONVERT(c.column_name USING ascii) COLLATE ascii_bin = _ascii'adjusted_minor' COLLATE ascii_bin
  )
GROUP BY c.table_name;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_column_oracle;
CREATE TEMPORARY TABLE carlinacms_0011_booking_column_oracle (
  payment_holds_signature LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NULL,
  payment_schedules_signature LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NULL,
  payment_schedule_items_signature LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NULL,
  payment_settlement_receipts_signature LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NULL,
  payment_reconciliation_cases_signature LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_booking_column_oracle
SELECT
  MAX(CASE WHEN table_name = _ascii'booking_payment_holds' COLLATE ascii_bin THEN signature END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_schedules' COLLATE ascii_bin THEN signature END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_schedule_items' COLLATE ascii_bin THEN signature END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_settlement_receipts' COLLATE ascii_bin THEN signature END),
  MAX(CASE WHEN table_name = _ascii'booking_payment_reconciliation_cases' COLLATE ascii_bin THEN signature END)
FROM carlinacms_0011_booking_columns;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_indexes;
CREATE TEMPORARY TABLE carlinacms_0011_booking_indexes AS
SELECT table_name, index_name,
  GROUP_CONCAT(CONCAT(non_unique, ':', seq_in_index, ':', COALESCE(column_name, 'NULL')) ORDER BY seq_in_index SEPARATOR '|') AS signature
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name IN ('booking_payment_holds','booking_payment_schedules','booking_payment_schedule_items','booking_payment_settlement_receipts','booking_payment_reconciliation_cases','booking_reservation_intakes','booking_reservations')
GROUP BY table_name, index_name;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_booking_foreign_keys;
CREATE TEMPORARY TABLE carlinacms_0011_booking_foreign_keys AS
SELECT rc.table_name, rc.constraint_name,
  GROUP_CONCAT(CONCAT(kcu.ordinal_position, ':', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY kcu.ordinal_position SEPARATOR '|') AS signature
FROM information_schema.referential_constraints AS rc
JOIN information_schema.key_column_usage AS kcu
  ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name
WHERE rc.constraint_schema = DATABASE()
  AND rc.constraint_name IN (
    'booking_payment_holds_resource_fk','booking_payment_holds_offer_hold_fk',
    'booking_reservation_intakes_payment_hold_fk','booking_reservations_payment_hold_fk',
    'booking_payment_schedules_resource_fk','booking_payment_schedules_intake_fk','booking_payment_schedules_payment_hold_fk',
    'booking_payment_schedule_items_schedule_fk','booking_payment_settlement_receipts_item_fk','booking_payment_settlement_receipts_payment_hold_fk',
    'booking_payment_reconciliation_cases_receipt_fk','booking_payment_reconciliation_cases_schedule_fk','booking_payment_reconciliation_cases_payment_hold_fk'
  )
GROUP BY rc.table_name, rc.constraint_name;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0011_postflight_guard;
CREATE TEMPORARY TABLE carlinacms_0011_postflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0011_postflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0011_postflight_guard (violation)
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_' AND table_name <> 'booking_reservation_adjustments') = 27
  AND (SELECT GROUP_CONCAT(table_name ORDER BY BINARY table_name SEPARATOR '|') FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_' AND table_name <> 'booking_reservation_adjustments') =
    'booking_availability_blocks|booking_cancellation_requests|booking_command_receipts|booking_communication_dispatches|booking_holds|booking_party_legal_hold_states|booking_payment_holds|booking_payment_reconciliation_cases|booking_payment_schedule_items|booking_payment_schedules|booking_payment_settlement_receipts|booking_pricing_plans|booking_pricing_rules|booking_privacy_action_blockers|booking_privacy_actions|booking_public_reservation_completion_proofs|booking_public_reservation_resume_flows|booking_quotes|booking_reservation_guest_snapshots|booking_reservation_intakes|booking_reservation_legal_receipt_snapshots|booking_reservation_policies|booking_reservation_retained_legal_evidence|booking_reservation_special_wishes|booking_reservations|booking_resources|booking_scheduled_mail_dispatches'
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_payment_holds','booking_payment_schedules','booking_payment_schedule_items','booking_payment_settlement_receipts','booking_payment_reconciliation_cases') AND UPPER(engine) = 'INNODB') = 5
  AND (SELECT
    payment_holds_signature = _ascii'id=1:varchar(36):NO:<NULL>:<DEFAULT>|resource_id=2:varchar(36):NO:<NULL>:<DEFAULT>|offer_hold_id=3:varchar(36):NO:<NULL>:<DEFAULT>|quote_id=4:varchar(36):NO:<NULL>:<DEFAULT>|quote_snapshot_hash=5:varchar(64):NO:<NULL>:ascii:ascii_bin|arrival=6:date:NO:<NULL>:<DEFAULT>|departure=7:date:NO:<NULL>:<DEFAULT>|currency=8:varchar(3):NO:<NULL>:ascii:ascii_bin|state=9:varchar(16):NO:active:ascii:ascii_bin|expires_at=10:datetime(6):NO:<NULL>:<DEFAULT>|released_at=11:datetime(6):YES:<NULL>:<DEFAULT>|confirmed_at=12:datetime(6):YES:<NULL>:<DEFAULT>|lock_version=13:int unsigned:NO:1:<DEFAULT>|created_at=14:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>|updated_at=15:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>' COLLATE ascii_bin
    AND payment_schedules_signature = _ascii'id=1:varchar(36):NO:<NULL>:<DEFAULT>|resource_id=2:varchar(36):NO:<NULL>:<DEFAULT>|intake_id=3:varchar(36):NO:<NULL>:<DEFAULT>|payment_hold_id=4:varchar(36):NO:<NULL>:<DEFAULT>|quote_id=5:varchar(36):NO:<NULL>:<DEFAULT>|quote_snapshot_version=6:varchar(64):NO:<NULL>:ascii:ascii_bin|quote_snapshot_hash=7:varchar(64):NO:<NULL>:ascii:ascii_bin|resource_version=8:int unsigned:NO:<NULL>:<DEFAULT>|resource_timezone=9:varchar(64):NO:<NULL>:ascii:ascii_bin|pricing_plan_id=10:varchar(36):NO:<NULL>:<DEFAULT>|pricing_plan_version=11:int unsigned:NO:<NULL>:<DEFAULT>|reservation_policy_id=12:varchar(36):NO:<NULL>:<DEFAULT>|reservation_policy_version=13:int unsigned:NO:<NULL>:<DEFAULT>|reservation_policy_hash=14:char(64):NO:<NULL>:ascii:ascii_bin|currency=15:varchar(3):NO:<NULL>:ascii:ascii_bin|arrival=16:date:NO:<NULL>:<DEFAULT>|departure=17:date:NO:<NULL>:<DEFAULT>|schedule_mode=18:varchar(16):NO:<NULL>:ascii:ascii_bin|total_minor=19:bigint unsigned:NO:<NULL>:<DEFAULT>|rounding=20:varchar(16):NO:<NULL>:ascii:ascii_bin|snapshot_version=21:varchar(64):NO:<NULL>:ascii:ascii_bin|snapshot_hash=22:char(64):NO:<NULL>:ascii:ascii_bin|snapshot=23:json:NO:<NULL>:<DEFAULT>|state=24:varchar(16):NO:pending-binding:ascii:ascii_bin|lock_version=25:int unsigned:NO:1:<DEFAULT>|created_at=26:datetime(6):NO:<NULL>:<DEFAULT>|closed_at=27:datetime(6):YES:<NULL>:<DEFAULT>' COLLATE ascii_bin
    AND payment_schedule_items_signature = _ascii'id=1:varchar(36):NO:<NULL>:<DEFAULT>|schedule_id=2:varchar(36):NO:<NULL>:<DEFAULT>|position=3:int unsigned:NO:<NULL>:<DEFAULT>|owner_reference=4:varchar(191):NO:<NULL>:ascii:ascii_bin|kind=5:varchar(16):NO:<NULL>:ascii:ascii_bin|obligation_create_request_id=6:varchar(128):NO:<NULL>:ascii:ascii_bin|obligation_create_request_hash=7:char(64):NO:<NULL>:ascii:ascii_bin|obligation_id=8:varchar(128):YES:<NULL>:ascii:ascii_bin|due_kind=9:varchar(24):NO:<NULL>:ascii:ascii_bin|due_rule=10:varchar(32):YES:<NULL>:ascii:ascii_bin|due_at=11:datetime(6):YES:<NULL>:<DEFAULT>|due_offset_hours=12:int unsigned:YES:<NULL>:<DEFAULT>|due_timezone=13:varchar(64):YES:<NULL>:ascii:ascii_bin|due_local_date=14:date:YES:<NULL>:<DEFAULT>|due_utc_offset_seconds=15:int:YES:<NULL>:<DEFAULT>|amount_minor=16:bigint unsigned:NO:<NULL>:<DEFAULT>|settled_amount_minor=17:bigint unsigned:NO:0:<DEFAULT>|required_to_confirm=18:tinyint(1):NO:<NULL>:<DEFAULT>|state=19:varchar(32):NO:pending-binding:ascii:ascii_bin|lock_version=20:int unsigned:NO:1:<DEFAULT>|created_at=21:datetime(6):NO:<NULL>:<DEFAULT>|provisioning_started_at=22:datetime(6):YES:<NULL>:<DEFAULT>|bound_at=23:datetime(6):YES:<NULL>:<DEFAULT>|settled_at=24:datetime(6):YES:<NULL>:<DEFAULT>' COLLATE ascii_bin
    AND payment_settlement_receipts_signature = _ascii'id=1:varchar(36):NO:<NULL>:<DEFAULT>|schedule_item_id=2:varchar(36):NO:<NULL>:<DEFAULT>|payment_hold_id=3:varchar(36):NO:<NULL>:<DEFAULT>|settlement_id=4:varchar(128):NO:<NULL>:ascii:ascii_bin|obligation_id=5:varchar(128):NO:<NULL>:ascii:ascii_bin|idempotency_key=6:varchar(128):NO:<NULL>:ascii:ascii_bin|evidence_hash=7:char(64):NO:<NULL>:ascii:ascii_bin|amount_minor=8:bigint unsigned:NO:<NULL>:<DEFAULT>|currency=9:varchar(3):NO:<NULL>:ascii:ascii_bin|settled_at=10:datetime(6):NO:<NULL>:<DEFAULT>|outcome=11:varchar(16):NO:<NULL>:ascii:ascii_bin|created_at=12:datetime(6):NO:<NULL>:<DEFAULT>' COLLATE ascii_bin
    AND payment_reconciliation_cases_signature = _ascii'id=1:varchar(36):NO:<NULL>:<DEFAULT>|receipt_id=2:varchar(36):NO:<NULL>:<DEFAULT>|schedule_id=3:varchar(36):NO:<NULL>:<DEFAULT>|payment_hold_id=4:varchar(36):NO:<NULL>:<DEFAULT>|case_code=5:varchar(32):NO:<NULL>:ascii:ascii_bin|state=6:varchar(16):NO:open:ascii:ascii_bin|created_at=7:datetime(6):NO:<NULL>:<DEFAULT>|closed_at=8:datetime(6):YES:<NULL>:<DEFAULT>' COLLATE ascii_bin
  FROM carlinacms_0011_booking_column_oracle) = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_intakes' AND column_name = 'payment_hold_id' AND ordinal_position = 4 AND column_type = 'varchar(36)' AND is_nullable = 'YES') = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND column_name = 'payment_hold_id' AND ordinal_position = 4 AND column_type = 'varchar(36)' AND is_nullable = 'YES') = 1
  AND (SELECT COUNT(*) FROM carlinacms_0011_booking_indexes WHERE (table_name, index_name, signature) IN
    (('booking_payment_holds','PRIMARY','0:1:id'),('booking_payment_holds','booking_payment_holds_offer_hold_unique','0:1:offer_hold_id'),('booking_payment_holds','booking_payment_holds_resource_id_quote_dates_unique','0:1:resource_id|0:2:id|0:3:quote_id|0:4:quote_snapshot_hash|0:5:arrival|0:6:departure'),('booking_payment_holds','booking_payment_holds_resource_state_expiry_dates_idx','1:1:resource_id|1:2:state|1:3:expires_at|1:4:arrival|1:5:departure|1:6:id'),
     ('booking_payment_schedules','PRIMARY','0:1:id'),('booking_payment_schedules','booking_payment_schedules_intake_unique','0:1:intake_id'),('booking_payment_schedules','booking_payment_schedules_payment_hold_unique','0:1:payment_hold_id'),('booking_payment_schedules','booking_payment_schedules_snapshot_unique','0:1:snapshot_hash'),('booking_payment_schedules','booking_payment_schedules_resource_state_idx','1:1:resource_id|1:2:state|1:3:created_at|1:4:id'),
     ('booking_payment_schedule_items','PRIMARY','0:1:id'),('booking_payment_schedule_items','booking_payment_schedule_items_schedule_position_unique','0:1:schedule_id|0:2:position'),('booking_payment_schedule_items','booking_payment_schedule_items_owner_reference_unique','0:1:owner_reference'),('booking_payment_schedule_items','booking_payment_schedule_items_create_request_unique','0:1:obligation_create_request_id'),('booking_payment_schedule_items','booking_payment_schedule_items_obligation_unique','0:1:obligation_id'),('booking_payment_schedule_items','booking_payment_schedule_items_schedule_state_idx','1:1:schedule_id|1:2:state|1:3:position|1:4:id'),
     ('booking_payment_settlement_receipts','PRIMARY','0:1:id'),('booking_payment_settlement_receipts','booking_payment_settlement_receipts_idempotency_unique','0:1:idempotency_key'),('booking_payment_settlement_receipts','booking_payment_settlement_receipts_settlement_unique','0:1:settlement_id'),('booking_payment_settlement_receipts','booking_payment_settlement_receipts_item_idx','1:1:schedule_item_id|1:2:created_at|1:3:id'),
     ('booking_payment_reconciliation_cases','PRIMARY','0:1:id'),('booking_payment_reconciliation_cases','booking_payment_reconciliation_cases_receipt_unique','0:1:receipt_id'),('booking_payment_reconciliation_cases','booking_payment_reconciliation_cases_state_idx','1:1:state|1:2:created_at|1:3:id'),
     ('booking_reservation_intakes','booking_reservation_intakes_payment_hold_unique','0:1:payment_hold_id'),('booking_reservation_intakes','booking_reservation_intakes_payment_hold_identity_unique','0:1:resource_id|0:2:id|0:3:quote_id|0:4:quote_snapshot_hash|0:5:arrival|0:6:departure'),('booking_reservation_intakes','booking_reservation_intakes_payment_hold_fk_idx','1:1:resource_id|1:2:payment_hold_id|1:3:quote_id|1:4:quote_snapshot_hash|1:5:arrival|1:6:departure'),
     ('booking_reservations','booking_reservations_payment_hold_unique','0:1:payment_hold_id'),('booking_reservations','booking_reservations_payment_hold_fk_idx','1:1:resource_id|1:2:payment_hold_id|1:3:quote_id|1:4:quote_snapshot_hash|1:5:arrival|1:6:departure'))
  ) = 27
  AND (SELECT COUNT(*) FROM carlinacms_0011_booking_foreign_keys WHERE
       (constraint_name = 'booking_payment_holds_resource_fk' AND signature = '1:resource_id>booking_resources.id:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_holds_offer_hold_fk' AND signature = '1:resource_id>booking_holds.resource_id:RESTRICT:RESTRICT|2:offer_hold_id>booking_holds.id:RESTRICT:RESTRICT|3:quote_id>booking_holds.quote_id:RESTRICT:RESTRICT|4:quote_snapshot_hash>booking_holds.quote_snapshot_hash:RESTRICT:RESTRICT|5:arrival>booking_holds.arrival:RESTRICT:RESTRICT|6:departure>booking_holds.departure:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_reservation_intakes_payment_hold_fk' AND signature = '1:resource_id>booking_payment_holds.resource_id:RESTRICT:RESTRICT|2:payment_hold_id>booking_payment_holds.id:RESTRICT:RESTRICT|3:quote_id>booking_payment_holds.quote_id:RESTRICT:RESTRICT|4:quote_snapshot_hash>booking_payment_holds.quote_snapshot_hash:RESTRICT:RESTRICT|5:arrival>booking_payment_holds.arrival:RESTRICT:RESTRICT|6:departure>booking_payment_holds.departure:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_reservations_payment_hold_fk' AND signature = '1:resource_id>booking_payment_holds.resource_id:RESTRICT:RESTRICT|2:payment_hold_id>booking_payment_holds.id:RESTRICT:RESTRICT|3:quote_id>booking_payment_holds.quote_id:RESTRICT:RESTRICT|4:quote_snapshot_hash>booking_payment_holds.quote_snapshot_hash:RESTRICT:RESTRICT|5:arrival>booking_payment_holds.arrival:RESTRICT:RESTRICT|6:departure>booking_payment_holds.departure:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_schedules_resource_fk' AND signature = '1:resource_id>booking_resources.id:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_schedules_intake_fk' AND signature = '1:resource_id>booking_reservation_intakes.resource_id:RESTRICT:RESTRICT|2:intake_id>booking_reservation_intakes.id:RESTRICT:RESTRICT|3:quote_id>booking_reservation_intakes.quote_id:RESTRICT:RESTRICT|4:quote_snapshot_hash>booking_reservation_intakes.quote_snapshot_hash:RESTRICT:RESTRICT|5:arrival>booking_reservation_intakes.arrival:RESTRICT:RESTRICT|6:departure>booking_reservation_intakes.departure:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_schedules_payment_hold_fk' AND signature = '1:resource_id>booking_payment_holds.resource_id:RESTRICT:RESTRICT|2:payment_hold_id>booking_payment_holds.id:RESTRICT:RESTRICT|3:quote_id>booking_payment_holds.quote_id:RESTRICT:RESTRICT|4:quote_snapshot_hash>booking_payment_holds.quote_snapshot_hash:RESTRICT:RESTRICT|5:arrival>booking_payment_holds.arrival:RESTRICT:RESTRICT|6:departure>booking_payment_holds.departure:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_schedule_items_schedule_fk' AND signature = '1:schedule_id>booking_payment_schedules.id:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_settlement_receipts_item_fk' AND signature = '1:schedule_item_id>booking_payment_schedule_items.id:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_settlement_receipts_payment_hold_fk' AND signature = '1:payment_hold_id>booking_payment_holds.id:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_reconciliation_cases_receipt_fk' AND signature = '1:receipt_id>booking_payment_settlement_receipts.id:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_reconciliation_cases_schedule_fk' AND signature = '1:schedule_id>booking_payment_schedules.id:RESTRICT:RESTRICT') OR
       (constraint_name = 'booking_payment_reconciliation_cases_payment_hold_fk' AND signature = '1:payment_hold_id>booking_payment_holds.id:RESTRICT:RESTRICT')
  ) = 13
  /* Each named row must exactly equal its canonical normalized expression;
   * table fingerprints make a count-preserving swap fail closed as well. */
  AND (SELECT COUNT(*) FROM carlinacms_0011_booking_expected_checks) = 36
  AND (SELECT COUNT(*) FROM carlinacms_0011_booking_checks) = 36
  AND (SELECT matched_check_count FROM carlinacms_0011_booking_check_matches) = 36
  AND (SELECT
    summary_count = 5
    AND payment_holds_check_count = 7
    AND payment_holds_check_fingerprint = _ascii'e9bf4e561467cfcb27882556b95a586fa26fcc1c772b222a9da5ba53b00b98aa' COLLATE ascii_bin
    AND payment_schedules_check_count = 11
    AND payment_schedules_check_fingerprint = _ascii'a194703fc8220cdb0b95f975d5be36e0949377be3f40edc9a45a3dfd4565a027' COLLATE ascii_bin
    AND payment_schedule_items_check_count = 11
    AND payment_schedule_items_check_fingerprint = _ascii'98ab30c2cd53a1f147b240fe732da0c41568b18c20c73381ce2d34e0db95a28e' COLLATE ascii_bin
    AND payment_settlement_receipts_check_count = 4
    AND payment_settlement_receipts_check_fingerprint = _ascii'7674a9266b522b5dcc0f971c8c3868ff7ae79884e32579e65b566847462c0999' COLLATE ascii_bin
    AND payment_reconciliation_cases_check_count = 3
    AND payment_reconciliation_cases_check_fingerprint = _ascii'f565575d77fcd59463dd25a4349849fa88ded5abca4cf75f3647a5f5b00a6cd1' COLLATE ascii_bin
  FROM carlinacms_0011_booking_check_oracle) = 1,
  0, 1
);

/* Keep the embedded v11 proof diagnostic-only. The migration adapter requires
 * exactly one row named `ok` from the complete v12 validation artifact. */
SELECT 1 AS v11_aggregate_ready,
  'ready' AS message,
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'booking_') AS owned_table_count,
  (SELECT COUNT(*) FROM carlinacms_0011_booking_checks) AS v11_check_count,
  (SELECT COUNT(*) FROM carlinacms_0011_booking_foreign_keys) AS v11_foreign_key_count;
DROP TEMPORARY TABLE carlinacms_0011_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0011_booking_check_matches;
DROP TEMPORARY TABLE carlinacms_0011_booking_check_oracle;
DROP TEMPORARY TABLE carlinacms_0011_booking_check_summary;
DROP TEMPORARY TABLE carlinacms_0011_booking_foreign_keys;
DROP TEMPORARY TABLE carlinacms_0011_booking_indexes;
DROP TEMPORARY TABLE carlinacms_0011_booking_column_oracle;
DROP TEMPORARY TABLE carlinacms_0011_booking_columns;
DROP TEMPORARY TABLE carlinacms_0011_booking_mysql_check_hashes;
DROP TEMPORARY TABLE carlinacms_0011_booking_checks;
DROP TEMPORARY TABLE carlinacms_0011_booking_check_variants;
DROP TEMPORARY TABLE carlinacms_0011_booking_expected_checks;
/* v12 extends only the v10 public-resume aggregate.  The v11 oracle above
 * remains intentionally intact so payment-domain proof cannot be weakened by
 * this public continuation migration. Metadata is normalized only for the
 * reviewed MariaDB 11.8 and MySQL 8.4 catalogue spellings. */
SET @booking_0012_engine = CASE
  WHEN LOWER(@@version_comment) LIKE '%mariadb%' AND @@version LIKE '11.8.%' THEN 'mariadb-11.8'
  WHEN LOWER(@@version_comment) NOT LIKE '%mariadb%' AND @@version LIKE '8.4.%' THEN 'mysql-8.4'
  ELSE 'unsupported'
END;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0012_resume_oracle;
CREATE TEMPORARY TABLE carlinacms_0012_resume_oracle (
  index_name_count SMALLINT NOT NULL,
  index_part_count SMALLINT NOT NULL,
  index_expected_keypart_count SMALLINT NOT NULL,
  foreign_key_count SMALLINT NOT NULL,
  foreign_key_expected_count SMALLINT NOT NULL,
  check_count SMALLINT NOT NULL,
  check_expected_count SMALLINT NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0012_resume_oracle
SELECT
  (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows'),
  (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows'),
  (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows' AND (index_name, non_unique, seq_in_index, column_name) IN
    (('booking_public_resume_flows_payment_hold_unique', 0, 1, 'payment_hold_id'),
     ('booking_public_resume_flows_payment_hold_fk_idx', 1, 1, 'resource_id'),
     ('booking_public_resume_flows_payment_hold_fk_idx', 1, 2, 'payment_hold_id'),
     ('booking_public_resume_flows_payment_hold_fk_idx', 1, 3, 'quote_id'),
     ('booking_public_resume_flows_payment_hold_fk_idx', 1, 4, 'quote_snapshot_hash'))),
  (SELECT COUNT(*) FROM (SELECT rc.constraint_name FROM information_schema.referential_constraints AS rc WHERE rc.constraint_schema = DATABASE() AND rc.table_name = 'booking_public_reservation_resume_flows') AS resume_foreign_keys),
  (SELECT COUNT(*) FROM (
    SELECT rc.constraint_name, GROUP_CONCAT(CONCAT(kcu.ordinal_position, ':', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY kcu.ordinal_position SEPARATOR '|') AS signature
    FROM information_schema.referential_constraints AS rc
    JOIN information_schema.key_column_usage AS kcu ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name
    WHERE rc.constraint_schema = DATABASE() AND rc.table_name = 'booking_public_reservation_resume_flows'
    GROUP BY rc.constraint_name
  ) AS resume_foreign_keys WHERE constraint_name = 'booking_public_resume_flows_payment_hold_fk' AND signature = '1:resource_id>booking_payment_holds.resource_id:RESTRICT:RESTRICT|2:payment_hold_id>booking_payment_holds.id:RESTRICT:RESTRICT|3:quote_id>booking_payment_holds.quote_id:RESTRICT:RESTRICT|4:quote_snapshot_hash>booking_payment_holds.quote_snapshot_hash:RESTRICT:RESTRICT'),
  (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows' AND constraint_type = 'CHECK'),
  (SELECT COUNT(*) FROM (
    SELECT tc.constraint_name, LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')) AS normalized_clause
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.check_constraints AS cc ON cc.constraint_schema = tc.constraint_schema AND cc.constraint_name = tc.constraint_name
    WHERE tc.constraint_schema = DATABASE() AND tc.table_name = 'booking_public_reservation_resume_flows' AND tc.constraint_type = 'CHECK'
  ) AS resume_checks WHERE (constraint_name, normalized_clause) IN
    (('booking_public_resume_flows_stage_ck', 'stagein(''offer-review'',''payment-pending'')'),
     ('booking_public_resume_flows_stage_ck', '(stagein(''offer-review'',''payment-pending''))'),
     ('booking_public_resume_flows_payment_correlation_ck', '(payment_public_protocol_correlation_idisnullorpayment_public_protocol_correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')'),
     ('booking_public_resume_flows_payment_correlation_ck', 'payment_public_protocol_correlation_idisnullorpayment_public_protocol_correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'''),
     /* MySQL 8.4.11: parenthesized NULL operand, unwrapped REGEXP_LIKE. */
     ('booking_public_resume_flows_payment_correlation_ck', '((payment_public_protocol_correlation_idisnull)orregexp_like(payment_public_protocol_correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$''))'),
     ('booking_public_resume_flows_payment_correlation_ck', '((payment_public_protocol_correlation_idisnull)or(regexp_like(payment_public_protocol_correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')))'),
     ('booking_public_resume_flows_details_correlation_ck', '(details_public_protocol_correlation_idisnullordetails_public_protocol_correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')'),
     ('booking_public_resume_flows_details_correlation_ck', 'details_public_protocol_correlation_idisnullordetails_public_protocol_correlation_idregexp''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'''),
     /* MySQL 8.4.11: parenthesized NULL operand, unwrapped REGEXP_LIKE. */
     ('booking_public_resume_flows_details_correlation_ck', '((details_public_protocol_correlation_idisnull)orregexp_like(details_public_protocol_correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$''))'),
     ('booking_public_resume_flows_details_correlation_ck', '((details_public_protocol_correlation_idisnull)or(regexp_like(details_public_protocol_correlation_id,''^[a-za-z0-9][a-za-z0-9._:-]{0,119}$'')))'),
     ('booking_public_resume_flows_payment_stage_ck', '((stage=''offer-review''andpayment_hold_idisnullandpayment_public_protocol_correlation_idisnull)or(stage=''payment-pending''andpayment_hold_idisnotnullandpayment_public_protocol_correlation_idisnotnullanddetails_public_protocol_correlation_idisnotnull))'),
     ('booking_public_resume_flows_payment_stage_ck', '(stage=''offer-review''andpayment_hold_idisnullandpayment_public_protocol_correlation_idisnull)or(stage=''payment-pending''andpayment_hold_idisnotnullandpayment_public_protocol_correlation_idisnotnullanddetails_public_protocol_correlation_idisnotnull)'),
     ('booking_public_resume_flows_payment_stage_ck', 'stage=''offer-review''andpayment_hold_idisnullandpayment_public_protocol_correlation_idisnullorstage=''payment-pending''andpayment_hold_idisnotnullandpayment_public_protocol_correlation_idisnotnullanddetails_public_protocol_correlation_idisnotnull'),
     ('booking_public_resume_flows_payment_stage_ck', '(((stage=''offer-review'')and(payment_hold_idisnull)and(payment_public_protocol_correlation_idisnull))or((stage=''payment-pending'')and(payment_hold_idisnotnull)and(payment_public_protocol_correlation_idisnotnull)and(details_public_protocol_correlation_idisnotnull)))')))
;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0012_payment_hold_index_oracle;
CREATE TEMPORARY TABLE carlinacms_0012_payment_hold_index_oracle (
  resume_identity_part_count SMALLINT NOT NULL,
  resume_identity_expected_keypart_count SMALLINT NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0012_payment_hold_index_oracle
SELECT
  SUM(index_name = 'booking_payment_holds_resume_identity_unique'),
  SUM((index_name, non_unique, seq_in_index, column_name) IN
    (('booking_payment_holds_resume_identity_unique', 0, 1, 'resource_id'),
     ('booking_payment_holds_resume_identity_unique', 0, 2, 'id'),
     ('booking_payment_holds_resume_identity_unique', 0, 3, 'quote_id'),
     ('booking_payment_holds_resume_identity_unique', 0, 4, 'quote_snapshot_hash')))
FROM information_schema.statistics
WHERE table_schema = DATABASE() AND table_name = 'booking_payment_holds';
DROP TEMPORARY TABLE IF EXISTS carlinacms_0012_postflight_guard;
CREATE TEMPORARY TABLE carlinacms_0012_postflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0012_postflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0012_postflight_guard (violation)
SELECT IF(
  @booking_0012_engine IN ('mariadb-11.8', 'mysql-8.4')
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows') = 21
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows' AND column_name = 'payment_hold_id' AND ordinal_position = 8 AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND character_set_name = 'utf8mb4' AND collation_name = (SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()) AND ((@booking_0012_engine = 'mariadb-11.8' AND UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') OR (@booking_0012_engine = 'mysql-8.4' AND column_default IS NULL))) = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows' AND column_name = 'payment_public_protocol_correlation_id' AND ordinal_position = 12 AND column_type = 'varchar(120)' AND is_nullable = 'YES' AND ((@booking_0012_engine = 'mariadb-11.8' AND UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin') OR (@booking_0012_engine = 'mysql-8.4' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin'))) = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows' AND column_name = 'details_public_protocol_correlation_id' AND ordinal_position = 13 AND column_type = 'varchar(120)' AND is_nullable = 'YES' AND ((@booking_0012_engine = 'mariadb-11.8' AND UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin') OR (@booking_0012_engine = 'mysql-8.4' AND column_default IS NULL AND character_set_name = 'ascii' AND collation_name = 'ascii_bin'))) = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows' AND column_name = 'stage' AND ordinal_position = 15 AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND LOWER(TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR))) = 'offer-review' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin') = 1
  AND (SELECT resume_identity_part_count = 4 AND resume_identity_expected_keypart_count = 4 FROM carlinacms_0012_payment_hold_index_oracle) = 1
  AND (SELECT index_name_count = 9 AND index_part_count = 25 AND index_expected_keypart_count = 5 AND foreign_key_count = 5 AND foreign_key_expected_count = 1 AND check_count = 15 AND check_expected_count = 4 FROM carlinacms_0012_resume_oracle) = 1
  AND (SELECT COUNT(*) FROM booking_public_reservation_resume_flows WHERE NOT ((stage = 'offer-review' AND payment_hold_id IS NULL AND payment_public_protocol_correlation_id IS NULL) OR (stage = 'payment-pending' AND payment_hold_id IS NOT NULL AND payment_public_protocol_correlation_id IS NOT NULL AND details_public_protocol_correlation_id IS NOT NULL))) = 0,
  0, 1
);
SELECT 1 AS v12_aggregate_ok, 'exact-v12' AS message;
DROP TEMPORARY TABLE carlinacms_0012_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0012_resume_oracle;
DROP TEMPORARY TABLE carlinacms_0012_payment_hold_index_oracle;

/* v13 owns an exact extension of booking_availability_blocks. */
SET @booking_0013_engine = CASE
  WHEN LOWER(@@version_comment) LIKE '%mariadb%' AND @@version LIKE '11.8.%' THEN 'mariadb-11.8'
  WHEN LOWER(@@version_comment) NOT LIKE '%mariadb%' AND @@version LIKE '8.4.%' THEN 'mysql-8.4'
  ELSE 'unsupported'
END;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0013_block_checks;
CREATE TEMPORARY TABLE carlinacms_0013_block_checks (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (constraint_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0013_block_checks (constraint_name, normalized_clause)
SELECT
  CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin,
  CONVERT(LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    CAST(cc.check_clause AS CHAR CHARACTER SET utf8mb4),
    '`', ''),
    ' ', ''),
    CHAR(10), ''),
    CHAR(13), ''),
    CHAR(9), ''),
    '_utf8mb4', ''),
    '_latin1', ''),
    '_ascii', '')) USING ascii) COLLATE ascii_bin
FROM information_schema.check_constraints AS cc
JOIN information_schema.table_constraints AS tc
  ON tc.constraint_schema = cc.constraint_schema
 AND tc.constraint_name = cc.constraint_name
 AND tc.constraint_type = 'CHECK'
WHERE cc.constraint_schema = DATABASE()
  AND tc.table_name = 'booking_availability_blocks';

/* MySQL cannot reopen one temporary table through multiple scalar subqueries
 * in the same statement. Materialize all CHECK evidence in one read instead. */
SELECT
  COUNT(*),
  SUM(constraint_name IN (
    'booking_blocks_origin_ck',
    'booking_blocks_state_ck',
    'booking_blocks_source_nonblank_ck',
    'booking_blocks_dates_ck',
    'booking_blocks_create_hash_ck',
    'booking_blocks_release_pair_ck',
    'booking_blocks_state_release_ck',
    'booking_blocks_lock_ck',
    'booking_blocks_source_evidence_ck'
  )),
  MAX(CASE
    WHEN constraint_name = 'booking_blocks_source_evidence_ck'
    THEN SHA2(normalized_clause, 256)
    ELSE NULL
  END)
INTO
  @booking_0013_check_count,
  @booking_0013_named_check_count,
  @booking_0013_source_evidence_hash
FROM carlinacms_0013_block_checks;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0013_contract_oracle;
CREATE TEMPORARY TABLE carlinacms_0013_contract_oracle (
  contract_ok TINYINT NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0013_contract_oracle (contract_ok)
SELECT IF(
  @booking_0013_engine IN ('mariadb-11.8', 'mysql-8.4')
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks') = 19
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks' AND column_name = 'source_key' AND ordinal_position = 5 AND column_type = 'varchar(256)' AND is_nullable = 'NO' AND character_set_name = 'utf8mb4' AND collation_name = 'utf8mb4_bin' AND column_default IS NULL) = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks' AND column_name = 'source_revision' AND ordinal_position = 6 AND column_type IN ('bigint unsigned', 'bigint(20) unsigned') AND is_nullable = 'NO' AND CAST(column_default AS UNSIGNED) = 0 AND character_set_name IS NULL AND collation_name IS NULL) = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks' AND column_name = 'source_evidence_hash' AND ordinal_position = 7 AND column_type = 'char(64)' AND is_nullable = 'YES' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND ((@booking_0013_engine = 'mariadb-11.8' AND UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') OR (@booking_0013_engine = 'mysql-8.4' AND column_default IS NULL))) = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks' AND column_name = 'source_observed_at' AND ordinal_position = 8 AND column_type = 'datetime(6)' AND is_nullable = 'YES' AND character_set_name IS NULL AND collation_name IS NULL AND ((@booking_0013_engine = 'mariadb-11.8' AND UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') OR (@booking_0013_engine = 'mysql-8.4' AND column_default IS NULL))) = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks' AND column_name = 'start_date' AND ordinal_position = 9 AND column_type = 'date' AND is_nullable = 'NO') = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks' AND column_name = 'end_date' AND ordinal_position = 10 AND column_type = 'date' AND is_nullable = 'NO') = 1
  AND (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks') = 5
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks') = 11
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_availability_blocks' AND (index_name, non_unique, seq_in_index, column_name) IN (
    ('PRIMARY', 0, 1, 'id'),
    ('booking_blocks_resource_source_unique', 0, 1, 'resource_id'),
    ('booking_blocks_resource_source_unique', 0, 2, 'source_code'),
    ('booking_blocks_resource_source_unique', 0, 3, 'source_key'),
    ('booking_blocks_create_request_unique', 0, 1, 'create_request_id'),
    ('booking_blocks_release_request_unique', 0, 1, 'release_request_id'),
    ('booking_blocks_resource_state_dates_idx', 1, 1, 'resource_id'),
    ('booking_blocks_resource_state_dates_idx', 1, 2, 'state'),
    ('booking_blocks_resource_state_dates_idx', 1, 3, 'start_date'),
    ('booking_blocks_resource_state_dates_idx', 1, 4, 'end_date'),
    ('booking_blocks_resource_state_dates_idx', 1, 5, 'id')
  )) = 11
  AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_availability_blocks') = 1
  AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_availability_blocks' AND constraint_name = 'booking_blocks_resource_fk' AND referenced_table_name = 'booking_resources' AND update_rule = 'RESTRICT' AND delete_rule = 'RESTRICT') = 1
  AND @booking_0013_check_count = 9
  AND @booking_0013_named_check_count = 9
  AND @booking_0013_source_evidence_hash IN (
    /* MariaDB 11.8.9 and MySQL 8.4.11 exact catalogue renderings. */
    'ee2c2028d07e364d875d5a5c2325bb58bb1550aee80715e96fc64151022a2aea',
    '86a348d38b8a2b5381da56aef5739ebc26b84812fff5696c396e48ae7758f8f2'
  )
  AND (SELECT COUNT(*) FROM booking_availability_blocks WHERE NOT (
    (origin = 'manual' AND source_revision = 0 AND source_evidence_hash IS NULL AND source_observed_at IS NULL)
    OR
    (origin = 'external' AND CHAR_LENGTH(source_code) <= 64 AND (
      (source_revision = 0 AND source_evidence_hash IS NULL AND source_observed_at IS NULL)
      OR
      (source_revision BETWEEN 1 AND 9007199254740991 AND source_evidence_hash REGEXP '^[0-9a-f]{64}$' AND source_observed_at IS NOT NULL)
    ))
  )) = 0,
  1, 0
);

DROP TEMPORARY TABLE IF EXISTS carlinacms_0013_postflight_guard;
CREATE TEMPORARY TABLE carlinacms_0013_postflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0013_postflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0013_postflight_guard (violation)
SELECT IF(contract_ok = 1, 0, 1)
FROM carlinacms_0013_contract_oracle;
DROP TEMPORARY TABLE carlinacms_0013_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0013_contract_oracle;
DROP TEMPORARY TABLE carlinacms_0013_block_checks;

/* v14 changes only the named payment-schedule snapshot-version CHECK. The
 * materialized catalog row is compared against exact cross-engine renderings;
 * no permissive parser or count-only presence check can accept drift. */
SET @booking_0014_engine = CASE
  WHEN LOWER(@@version_comment) LIKE '%mariadb%' AND @@version LIKE '11.8.%' THEN 'mariadb-11.8'
  WHEN LOWER(@@version_comment) NOT LIKE '%mariadb%' AND @@version LIKE '8.4.%' THEN 'mysql-8.4'
  ELSE 'unsupported'
END;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0014_snapshot_version_check;
CREATE TEMPORARY TABLE carlinacms_0014_snapshot_version_check (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (constraint_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0014_snapshot_version_check (constraint_name, normalized_clause)
SELECT
  CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin,
  CONVERT(LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    CONVERT(cc.check_clause USING ascii) COLLATE ascii_bin,
    _ascii'`' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(92 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_utf8mb4' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_latin1' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_ascii' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii' ' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(10 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(13 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(9 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)) USING ascii) COLLATE ascii_bin
FROM information_schema.check_constraints AS cc
JOIN information_schema.table_constraints AS tc
  ON CONVERT(tc.constraint_schema USING ascii) COLLATE ascii_bin = CONVERT(cc.constraint_schema USING ascii) COLLATE ascii_bin
 AND CONVERT(tc.constraint_name USING ascii) COLLATE ascii_bin = CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin
 AND CONVERT(tc.constraint_type USING ascii) COLLATE ascii_bin = _ascii'CHECK' COLLATE ascii_bin
WHERE CONVERT(cc.constraint_schema USING ascii) COLLATE ascii_bin = CONVERT(DATABASE() USING ascii) COLLATE ascii_bin
  AND CONVERT(tc.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedules' COLLATE ascii_bin
  AND CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin = _ascii'booking_payment_schedules_snapshot_version_ck' COLLATE ascii_bin
  AND (SELECT COUNT(*) FROM information_schema.table_constraints AS same_name
       WHERE CONVERT(same_name.constraint_schema USING ascii) COLLATE ascii_bin = CONVERT(tc.constraint_schema USING ascii) COLLATE ascii_bin
         AND CONVERT(same_name.constraint_name USING ascii) COLLATE ascii_bin = CONVERT(tc.constraint_name USING ascii) COLLATE ascii_bin
         AND CONVERT(same_name.constraint_type USING ascii) COLLATE ascii_bin = _ascii'CHECK' COLLATE ascii_bin) = 1;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0014_snapshot_version_oracle;
CREATE TEMPORARY TABLE carlinacms_0014_snapshot_version_oracle (
  named_check_count SMALLINT NOT NULL,
  exact_clause_count SMALLINT NOT NULL,
  clause_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  invalid_row_count BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0014_snapshot_version_oracle
SELECT
  COUNT(*),
  COALESCE(SUM(normalized_clause IN ('snapshot_versionin(''booking-payment-schedule-v1'',''booking-payment-schedule-v2'')', '(snapshot_versionin(''booking-payment-schedule-v1'',''booking-payment-schedule-v2''))')), 0),
  MAX(SHA2(normalized_clause, 256)),
  (SELECT COUNT(*) FROM booking_payment_schedules WHERE snapshot_version NOT IN ('booking-payment-schedule-v1', 'booking-payment-schedule-v2'))
FROM carlinacms_0014_snapshot_version_check;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0014_postflight_guard;
CREATE TEMPORARY TABLE carlinacms_0014_postflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0014_postflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0014_postflight_guard (violation)
SELECT IF(
  @booking_0014_engine IN ('mariadb-11.8', 'mysql-8.4')
  AND named_check_count = 1
  AND exact_clause_count = 1
  AND clause_hash IN ('f90b0f731c850fbdd361a28d292b8434640026532d60d06d43012f09ceef6e73','934754ea45fe8e12cf0a4dab279e1caf6b498faf0194729374cdfc3f97d223f4')
  AND invalid_row_count = 0
  , 0, 1
)
FROM carlinacms_0014_snapshot_version_oracle;
SELECT IF(violation = 0, 1, 0) AS v14_aggregate_ok, 'exact-v14' AS v14_message
FROM carlinacms_0014_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0014_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0014_snapshot_version_oracle;
DROP TEMPORARY TABLE carlinacms_0014_snapshot_version_check;


/* v15 extends the exact v14 aggregate with the complete reservation shape and
 * immutable stay-lifecycle constraints. The predecessor result remains
 * diagnostic; this artifact emits one final typed `ok` row. */
SET @booking_0015_engine = CASE
  WHEN LOWER(@@version_comment) LIKE '%mariadb%' AND @@version LIKE '11.8.%' THEN 'mariadb-11.8'
  WHEN LOWER(@@version_comment) NOT LIKE '%mariadb%' AND @@version LIKE '8.4.%' THEN 'mysql-8.4'
  ELSE 'unsupported'
END;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0015_reservation_check_variants;
CREATE TEMPORARY TABLE carlinacms_0015_reservation_check_variants (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0015_reservation_check_variants (constraint_name, normalized_clause) VALUES
  ('booking_reservations_hash_ck', 'quote_snapshot_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_reservations_hash_ck', 'regexp_like(quote_snapshot_hash,''^[0-9a-f]{64}$'')'),
  ('booking_reservations_hash_ck', '(quote_snapshot_hashregexp''^[0-9a-f]{64}$'')'),
  ('booking_reservations_hash_ck', '(regexp_like(quote_snapshot_hash,''^[0-9a-f]{64}$''))'),
  ('booking_reservations_intake_shape_ck', '(intake_idisnullandintake_snapshot_hashisnull)or(intake_idisnotnullandintake_snapshot_hashregexp''^[0-9a-f]{64}$'')'),
  ('booking_reservations_intake_shape_ck', 'intake_idisnullandintake_snapshot_hashisnullorintake_idisnotnullandintake_snapshot_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_reservations_intake_shape_ck', '((intake_idisnull)and(intake_snapshot_hashisnull))or((intake_idisnotnull)andregexp_like(intake_snapshot_hash,''^[0-9a-f]{64}$''))'),
  ('booking_reservations_intake_shape_ck', '((intake_idisnullandintake_snapshot_hashisnull)or(intake_idisnotnullandregexp_like(intake_snapshot_hash,''^[0-9a-f]{64}$'')))'),
  ('booking_reservations_intake_shape_ck', '(((intake_idisnull)and(intake_snapshot_hashisnull))or((intake_idisnotnull)andregexp_like(intake_snapshot_hash,''^[0-9a-f]{64}$'')))'),
  ('booking_reservations_dates_ck', 'arrival>=''1000-01-01''anddeparture<=''9999-12-31''anddeparture>arrival'),
  ('booking_reservations_dates_ck', '(arrival>=''1000-01-01''anddeparture<=''9999-12-31''anddeparture>arrival)'),
  ('booking_reservations_dates_ck', '(arrival>=''1000-01-01'')and(departure<=''9999-12-31'')and(departure>arrival)'),
  ('booking_reservations_dates_ck', '((arrival>=''1000-01-01'')and(departure<=''9999-12-31'')and(departure>arrival))'),
  ('booking_reservations_state_ck', 'statein(''confirmed'',''checked-in'',''completed'',''cancelled'')'),
  ('booking_reservations_state_ck', '(statein(''confirmed'',''checked-in'',''completed'',''cancelled''))'),
  ('booking_reservations_timestamp_domain_ck', 'confirmed_at>=''1000-01-01 00:00:00''andconfirmed_at<=''9999-12-31 23:59:59.999999''andcreated_at>=''1000-01-01 00:00:00''andcreated_at<=''9999-12-31 23:59:59.999999''andupdated_at>=''1000-01-01 00:00:00''andupdated_at<=''9999-12-31 23:59:59.999999'''),
  ('booking_reservations_timestamp_domain_ck', '(confirmed_at>=''1000-01-01 00:00:00''andconfirmed_at<=''9999-12-31 23:59:59.999999''andcreated_at>=''1000-01-01 00:00:00''andcreated_at<=''9999-12-31 23:59:59.999999''andupdated_at>=''1000-01-01 00:00:00''andupdated_at<=''9999-12-31 23:59:59.999999'')'),
  ('booking_reservations_timestamp_domain_ck', '(confirmed_at>=''1000-01-01 00:00:00'')and(confirmed_at<=''9999-12-31 23:59:59.999999'')and(created_at>=''1000-01-01 00:00:00'')and(created_at<=''9999-12-31 23:59:59.999999'')and(updated_at>=''1000-01-01 00:00:00'')and(updated_at<=''9999-12-31 23:59:59.999999'')'),
  ('booking_reservations_timestamp_domain_ck', 'confirmed_at>=''1000-01-0100:00:00''andconfirmed_at<=''9999-12-3123:59:59.999999''andcreated_at>=''1000-01-0100:00:00''andcreated_at<=''9999-12-3123:59:59.999999''andupdated_at>=''1000-01-0100:00:00''andupdated_at<=''9999-12-3123:59:59.999999'''),
  ('booking_reservations_timestamp_domain_ck', '((confirmed_at>=''1000-01-0100:00:00'')and(confirmed_at<=''9999-12-3123:59:59.999999'')and(created_at>=''1000-01-0100:00:00'')and(created_at<=''9999-12-3123:59:59.999999'')and(updated_at>=''1000-01-0100:00:00'')and(updated_at<=''9999-12-3123:59:59.999999''))'),
  ('booking_reservations_timestamp_order_ck', 'confirmed_at=created_atandupdated_at>=created_at'),
  ('booking_reservations_timestamp_order_ck', '(confirmed_at=created_atandupdated_at>=created_at)'),
  ('booking_reservations_timestamp_order_ck', '(confirmed_at=created_at)and(updated_at>=created_at)'),
  ('booking_reservations_timestamp_order_ck', '((confirmed_at=created_at)and(updated_at>=created_at))'),
  ('booking_reservations_timestamp_order_ck', 'confirmed_at=created_atand(updated_at>=created_at)'),
  ('booking_reservations_lock_ck', 'lock_version>=1'),
  ('booking_reservations_lock_ck', '(lock_version>=1)'),
  ('booking_reservations_checked_in_domain_ck', 'checked_in_atisnullor(checked_in_at>=''1000-01-01 00:00:00''andchecked_in_at<=''9999-12-31 23:59:59.999999'')'),
  ('booking_reservations_checked_in_domain_ck', 'checked_in_atisnullorchecked_in_at>=''1000-01-0100:00:00''andchecked_in_at<=''9999-12-3123:59:59.999999'''),
  ('booking_reservations_checked_in_domain_ck', '(checked_in_atisnull)or(checked_in_at>=''1000-01-01 00:00:00''andchecked_in_at<=''9999-12-31 23:59:59.999999'')'),
  ('booking_reservations_checked_in_domain_ck', '((checked_in_atisnull)or(checked_in_at>=''1000-01-01 00:00:00''andchecked_in_at<=''9999-12-31 23:59:59.999999''))'),
  ('booking_reservations_checked_in_domain_ck', '(checked_in_atisnull)or((checked_in_at>=''1000-01-01 00:00:00'')and(checked_in_at<=''9999-12-31 23:59:59.999999''))'),
  ('booking_reservations_checked_in_domain_ck', '((checked_in_atisnull)or((checked_in_at>=''1000-01-0100:00:00'')and(checked_in_at<=''9999-12-3123:59:59.999999'')))'),
  ('booking_reservations_completed_domain_ck', 'completed_atisnullor(completed_at>=''1000-01-01 00:00:00''andcompleted_at<=''9999-12-31 23:59:59.999999'')'),
  ('booking_reservations_completed_domain_ck', 'completed_atisnullorcompleted_at>=''1000-01-0100:00:00''andcompleted_at<=''9999-12-3123:59:59.999999'''),
  ('booking_reservations_completed_domain_ck', '(completed_atisnull)or(completed_at>=''1000-01-01 00:00:00''andcompleted_at<=''9999-12-31 23:59:59.999999'')'),
  ('booking_reservations_completed_domain_ck', '((completed_atisnull)or(completed_at>=''1000-01-01 00:00:00''andcompleted_at<=''9999-12-31 23:59:59.999999''))'),
  ('booking_reservations_completed_domain_ck', '(completed_atisnull)or((completed_at>=''1000-01-01 00:00:00'')and(completed_at<=''9999-12-31 23:59:59.999999''))'),
  ('booking_reservations_completed_domain_ck', '((completed_atisnull)or((completed_at>=''1000-01-0100:00:00'')and(completed_at<=''9999-12-3123:59:59.999999'')))'),
  ('booking_reservations_cancelled_domain_ck', 'cancelled_atisnullor(cancelled_at>=''1000-01-01 00:00:00''andcancelled_at<=''9999-12-31 23:59:59.999999'')'),
  ('booking_reservations_cancelled_domain_ck', 'cancelled_atisnullorcancelled_at>=''1000-01-0100:00:00''andcancelled_at<=''9999-12-3123:59:59.999999'''),
  ('booking_reservations_cancelled_domain_ck', '(cancelled_atisnull)or(cancelled_at>=''1000-01-01 00:00:00''andcancelled_at<=''9999-12-31 23:59:59.999999'')'),
  ('booking_reservations_cancelled_domain_ck', '((cancelled_atisnull)or(cancelled_at>=''1000-01-01 00:00:00''andcancelled_at<=''9999-12-31 23:59:59.999999''))'),
  ('booking_reservations_cancelled_domain_ck', '(cancelled_atisnull)or((cancelled_at>=''1000-01-01 00:00:00'')and(cancelled_at<=''9999-12-31 23:59:59.999999''))'),
  ('booking_reservations_cancelled_domain_ck', '((cancelled_atisnull)or((cancelled_at>=''1000-01-0100:00:00'')and(cancelled_at<=''9999-12-3123:59:59.999999'')))'),
  ('booking_reservations_lifecycle_ck', '(((state=''confirmed'')and(checked_in_atisnull)and(completed_atisnull)and(cancelled_atisnull)and(lock_version=1)and(updated_at=created_at))or((state=''checked-in'')and(checked_in_atisnotnull)and(completed_atisnull)and(cancelled_atisnull)and(lock_version=2)and(checked_in_at>=confirmed_at)and(updated_at=checked_in_at))or((state=''completed'')and(checked_in_atisnotnull)and(completed_atisnotnull)and(cancelled_atisnull)and(lock_version=3)and(checked_in_at>=confirmed_at)and(completed_at>=checked_in_at)and(updated_at=completed_at))or((state=''cancelled'')and(checked_in_atisnull)and(completed_atisnull)and(cancelled_atisnotnull)and(lock_version=2)and(cancelled_at>=confirmed_at)and(updated_at=cancelled_at)))'),
  ('booking_reservations_lifecycle_ck', '(state=''confirmed''andchecked_in_atisnullandcompleted_atisnullandcancelled_atisnullandlock_version=1andupdated_at=created_at)or(state=''checked-in''andchecked_in_atisnotnullandcompleted_atisnullandcancelled_atisnullandlock_version=2andchecked_in_at>=confirmed_atandupdated_at=checked_in_at)or(state=''completed''andchecked_in_atisnotnullandcompleted_atisnotnullandcancelled_atisnullandlock_version=3andchecked_in_at>=confirmed_atandcompleted_at>=checked_in_atandupdated_at=completed_at)or(state=''cancelled''andchecked_in_atisnullandcompleted_atisnullandcancelled_atisnotnullandlock_version=2andcancelled_at>=confirmed_atandupdated_at=cancelled_at)'),
  ('booking_reservations_lifecycle_ck', '((state=''confirmed''andchecked_in_atisnullandcompleted_atisnullandcancelled_atisnullandlock_version=1andupdated_at=created_at)or(state=''checked-in''andchecked_in_atisnotnullandcompleted_atisnullandcancelled_atisnullandlock_version=2andchecked_in_at>=confirmed_atandupdated_at=checked_in_at)or(state=''completed''andchecked_in_atisnotnullandcompleted_atisnotnullandcancelled_atisnullandlock_version=3andchecked_in_at>=confirmed_atandcompleted_at>=checked_in_atandupdated_at=completed_at)or(state=''cancelled''andchecked_in_atisnullandcompleted_atisnullandcancelled_atisnotnullandlock_version=2andcancelled_at>=confirmed_atandupdated_at=cancelled_at))'),
  ('booking_reservations_lifecycle_ck', 'state=''confirmed''andchecked_in_atisnullandcompleted_atisnullandcancelled_atisnullandlock_version=1andupdated_at=created_atorstate=''checked-in''andchecked_in_atisnotnullandcompleted_atisnullandcancelled_atisnullandlock_version=2andchecked_in_at>=confirmed_atandupdated_at=checked_in_atorstate=''completed''andchecked_in_atisnotnullandcompleted_atisnotnullandcancelled_atisnullandlock_version=3andchecked_in_at>=confirmed_atandcompleted_at>=checked_in_atandupdated_at=completed_atorstate=''cancelled''andchecked_in_atisnullandcompleted_atisnullandcancelled_atisnotnullandlock_version=2andcancelled_at>=confirmed_atandupdated_at=cancelled_at'),
  ('booking_reservations_lifecycle_ck', '(((state=''confirmed'')and(checked_in_atisnull)and(completed_atisnull)and(cancelled_atisnull)and(lock_version=1)and(updated_at=created_at)))or(((state=''checked-in'')and(checked_in_atisnotnull)and(completed_atisnull)and(cancelled_atisnull)and(lock_version=2)and(checked_in_at>=confirmed_at)and(updated_at=checked_in_at)))or(((state=''completed'')and(checked_in_atisnotnull)and(completed_atisnotnull)and(cancelled_atisnull)and(lock_version=3)and(checked_in_at>=confirmed_at)and(completed_at>=checked_in_at)and(updated_at=completed_at)))or(((state=''cancelled'')and(checked_in_atisnull)and(completed_atisnull)and(cancelled_atisnotnull)and(lock_version=2)and(cancelled_at>=confirmed_at)and(updated_at=cancelled_at)))'),
  ('booking_reservations_lifecycle_ck', '((((state=''confirmed'')and(checked_in_atisnull)and(completed_atisnull)and(cancelled_atisnull)and(lock_version=1)and(updated_at=created_at)))or(((state=''checked-in'')and(checked_in_atisnotnull)and(completed_atisnull)and(cancelled_atisnull)and(lock_version=2)and(checked_in_at>=confirmed_at)and(updated_at=checked_in_at)))or(((state=''completed'')and(checked_in_atisnotnull)and(completed_atisnotnull)and(cancelled_atisnull)and(lock_version=3)and(checked_in_at>=confirmed_at)and(completed_at>=checked_in_at)and(updated_at=completed_at)))or(((state=''cancelled'')and(checked_in_atisnull)and(completed_atisnull)and(cancelled_atisnotnull)and(lock_version=2)and(cancelled_at>=confirmed_at)and(updated_at=cancelled_at))))');

DROP TEMPORARY TABLE IF EXISTS carlinacms_0015_reservation_checks;
CREATE TEMPORARY TABLE carlinacms_0015_reservation_checks (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (constraint_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0015_reservation_checks (constraint_name, normalized_clause)
SELECT
  CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin,
  CONVERT(LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    CONVERT(cc.check_clause USING ascii) COLLATE ascii_bin,
    _ascii'`' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(92 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_utf8mb4' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_latin1' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_ascii' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii' ' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(10 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(13 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(9 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)) USING ascii) COLLATE ascii_bin
FROM information_schema.check_constraints AS cc
JOIN information_schema.table_constraints AS tc
  ON CONVERT(tc.constraint_schema USING ascii) COLLATE ascii_bin = CONVERT(cc.constraint_schema USING ascii) COLLATE ascii_bin
 AND CONVERT(tc.constraint_name USING ascii) COLLATE ascii_bin = CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin
 AND CONVERT(tc.constraint_type USING ascii) COLLATE ascii_bin = _ascii'CHECK' COLLATE ascii_bin
WHERE CONVERT(cc.constraint_schema USING ascii) COLLATE ascii_bin = CONVERT(DATABASE() USING ascii) COLLATE ascii_bin
  AND CONVERT(tc.table_name USING ascii) COLLATE ascii_bin = _ascii'booking_reservations' COLLATE ascii_bin
  AND (SELECT COUNT(*) FROM information_schema.table_constraints AS same_name
       WHERE CONVERT(same_name.constraint_schema USING ascii) COLLATE ascii_bin = CONVERT(tc.constraint_schema USING ascii) COLLATE ascii_bin
         AND CONVERT(same_name.constraint_name USING ascii) COLLATE ascii_bin = CONVERT(tc.constraint_name USING ascii) COLLATE ascii_bin
         AND CONVERT(same_name.constraint_type USING ascii) COLLATE ascii_bin = _ascii'CHECK' COLLATE ascii_bin) = 1;

SET @booking_0015_reservation_check_count = (SELECT COUNT(*) FROM carlinacms_0015_reservation_checks);
SET @booking_0015_reservation_exact_check_count = (
  SELECT COUNT(DISTINCT actual.constraint_name)
  FROM carlinacms_0015_reservation_checks AS actual
  JOIN carlinacms_0015_reservation_check_variants AS expected
    ON expected.constraint_name = actual.constraint_name
   AND expected.normalized_clause = actual.normalized_clause
);

SET @booking_0015_fk_count = (
  SELECT COUNT(*) FROM information_schema.referential_constraints
  WHERE constraint_schema = DATABASE() AND table_name = 'booking_reservations'
);
SET @booking_0015_exact_fk_count = (
  SELECT COUNT(*) FROM (
    SELECT rc.constraint_name,
      GROUP_CONCAT(CONCAT(kcu.ordinal_position, ':', kcu.column_name, '>',
        kcu.referenced_table_name, '.', kcu.referenced_column_name, ':',
        rc.delete_rule, ':', rc.update_rule)
        ORDER BY kcu.ordinal_position SEPARATOR '|') AS signature
    FROM information_schema.referential_constraints AS rc
    JOIN information_schema.key_column_usage AS kcu
      ON kcu.constraint_schema = rc.constraint_schema
     AND kcu.constraint_name = rc.constraint_name
     AND kcu.table_name = rc.table_name
    WHERE rc.constraint_schema = DATABASE() AND rc.table_name = 'booking_reservations'
    GROUP BY rc.constraint_name
  ) AS reservation_fks
  WHERE (constraint_name, signature) IN (('booking_reservations_hold_fk','1:resource_id>booking_holds.resource_id:RESTRICT:RESTRICT|2:hold_id>booking_holds.id:RESTRICT:RESTRICT|3:quote_id>booking_holds.quote_id:RESTRICT:RESTRICT|4:quote_snapshot_hash>booking_holds.quote_snapshot_hash:RESTRICT:RESTRICT|5:arrival>booking_holds.arrival:RESTRICT:RESTRICT|6:departure>booking_holds.departure:RESTRICT:RESTRICT'),
    ('booking_reservations_payment_hold_fk','1:resource_id>booking_payment_holds.resource_id:RESTRICT:RESTRICT|2:payment_hold_id>booking_payment_holds.id:RESTRICT:RESTRICT|3:quote_id>booking_payment_holds.quote_id:RESTRICT:RESTRICT|4:quote_snapshot_hash>booking_payment_holds.quote_snapshot_hash:RESTRICT:RESTRICT|5:arrival>booking_payment_holds.arrival:RESTRICT:RESTRICT|6:departure>booking_payment_holds.departure:RESTRICT:RESTRICT'),
    ('booking_reservations_intake_evidence_fk','1:resource_id>booking_reservation_intakes.resource_id:RESTRICT:RESTRICT|2:intake_id>booking_reservation_intakes.id:RESTRICT:RESTRICT|3:quote_id>booking_reservation_intakes.quote_id:RESTRICT:RESTRICT|4:quote_snapshot_hash>booking_reservation_intakes.quote_snapshot_hash:RESTRICT:RESTRICT|5:arrival>booking_reservation_intakes.arrival:RESTRICT:RESTRICT|6:departure>booking_reservation_intakes.departure:RESTRICT:RESTRICT|7:intake_snapshot_hash>booking_reservation_intakes.snapshot_hash:RESTRICT:RESTRICT'))
);

DROP TEMPORARY TABLE IF EXISTS carlinacms_0015_reservation_contract;
CREATE TEMPORARY TABLE carlinacms_0015_reservation_contract (
  contract_ok TINYINT NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0015_reservation_contract (contract_ok)
SELECT IF(
  @booking_0015_engine IN ('mariadb-11.8', 'mysql-8.4')
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND UPPER(engine) = 'INNODB') = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') = 18
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND (
      (column_name = 'id' AND ordinal_position = 1 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())))
      OR (column_name = 'resource_id' AND ordinal_position = 2 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())))
      OR (column_name = 'hold_id' AND ordinal_position = 3 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())))
      OR (column_name = 'payment_hold_id' AND ordinal_position = 4 AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())))
      OR (column_name = 'quote_id' AND ordinal_position = 5 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())))
      OR (column_name = 'quote_snapshot_hash' AND ordinal_position = 6 AND column_type = 'varchar(64)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
      OR (column_name = 'arrival' AND ordinal_position = 7 AND column_type = 'date' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name IS NULL AND collation_name IS NULL)
      OR (column_name = 'departure' AND ordinal_position = 8 AND column_type = 'date' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name IS NULL AND collation_name IS NULL)
      OR (column_name = 'intake_id' AND ordinal_position = 9 AND column_type = 'varchar(36)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())))
      OR (column_name = 'intake_snapshot_hash' AND ordinal_position = 10 AND column_type = 'varchar(64)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
      OR (column_name = 'state' AND ordinal_position = 11 AND column_type = 'varchar(16)' AND is_nullable = 'NO' AND LOWER(TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR))) = 'confirmed' AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
      OR (column_name = 'lock_version' AND ordinal_position = 12 AND column_type IN ('int unsigned', 'int(10) unsigned') AND is_nullable = 'NO' AND CAST(column_default AS UNSIGNED) = 1 AND character_set_name IS NULL AND collation_name IS NULL)
      OR (column_name = 'confirmed_at' AND ordinal_position = 13 AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name IS NULL AND collation_name IS NULL)
      OR (column_name = 'created_at' AND ordinal_position = 14 AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' AND character_set_name IS NULL AND collation_name IS NULL)
      OR (column_name = 'updated_at' AND ordinal_position = 15 AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' AND character_set_name IS NULL AND collation_name IS NULL)
      OR (column_name = 'checked_in_at' AND ordinal_position = 16 AND column_type = 'datetime(6)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND character_set_name IS NULL AND collation_name IS NULL)
      OR (column_name = 'completed_at' AND ordinal_position = 17 AND column_type = 'datetime(6)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND character_set_name IS NULL AND collation_name IS NULL)
      OR (column_name = 'cancelled_at' AND ordinal_position = 18 AND column_type = 'datetime(6)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND character_set_name IS NULL AND collation_name IS NULL)
  )) = 18
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations' AND (index_name, non_unique, seq_in_index, column_name) IN (
    ('PRIMARY', 0, 1, 'id'),
    ('booking_reservations_hold_fk', 1, 1, 'resource_id'),
    ('booking_reservations_hold_fk', 1, 2, 'hold_id'),
    ('booking_reservations_hold_fk', 1, 3, 'quote_id'),
    ('booking_reservations_hold_fk', 1, 4, 'quote_snapshot_hash'),
    ('booking_reservations_hold_fk', 1, 5, 'arrival'),
    ('booking_reservations_hold_fk', 1, 6, 'departure'),
    ('booking_reservations_hold_unique', 0, 1, 'hold_id'),
    ('booking_reservations_payment_hold_unique', 0, 1, 'payment_hold_id'),
    ('booking_reservations_payment_hold_fk_idx', 1, 1, 'resource_id'),
    ('booking_reservations_payment_hold_fk_idx', 1, 2, 'payment_hold_id'),
    ('booking_reservations_payment_hold_fk_idx', 1, 3, 'quote_id'),
    ('booking_reservations_payment_hold_fk_idx', 1, 4, 'quote_snapshot_hash'),
    ('booking_reservations_payment_hold_fk_idx', 1, 5, 'arrival'),
    ('booking_reservations_payment_hold_fk_idx', 1, 6, 'departure'),
    ('booking_reservations_intake_unique', 0, 1, 'intake_id'),
    ('booking_reservations_intake_evidence_idx', 1, 1, 'resource_id'),
    ('booking_reservations_intake_evidence_idx', 1, 2, 'intake_id'),
    ('booking_reservations_intake_evidence_idx', 1, 3, 'quote_id'),
    ('booking_reservations_intake_evidence_idx', 1, 4, 'quote_snapshot_hash'),
    ('booking_reservations_intake_evidence_idx', 1, 5, 'arrival'),
    ('booking_reservations_intake_evidence_idx', 1, 6, 'departure'),
    ('booking_reservations_intake_evidence_idx', 1, 7, 'intake_snapshot_hash'),
    ('booking_reservations_resource_state_dates_idx', 1, 1, 'resource_id'),
    ('booking_reservations_resource_state_dates_idx', 1, 2, 'state'),
    ('booking_reservations_resource_state_dates_idx', 1, 3, 'arrival'),
    ('booking_reservations_resource_state_dates_idx', 1, 4, 'departure'),
    ('booking_reservations_resource_state_dates_idx', 1, 5, 'id'),
    ('booking_reservations_quote_idx', 1, 1, 'resource_id'),
    ('booking_reservations_quote_idx', 1, 2, 'quote_id'),
    ('booking_reservations_quote_idx', 1, 3, 'quote_snapshot_hash'),
    ('booking_reservations_quote_idx', 1, 4, 'id'),
    ('booking_reservations_created_id_idx', 1, 1, 'created_at'),
    ('booking_reservations_created_id_idx', 1, 2, 'id'),
    ('booking_reservations_resource_created_id_idx', 1, 1, 'resource_id'),
    ('booking_reservations_resource_created_id_idx', 1, 2, 'created_at'),
    ('booking_reservations_resource_created_id_idx', 1, 3, 'id')
  )) = 37
  AND (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') = 11
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservations') = 37
  AND @booking_0015_fk_count = 3
  AND @booking_0015_exact_fk_count = 3
  AND @booking_0015_reservation_check_count = 11
  AND @booking_0015_reservation_exact_check_count = 11
  AND (SELECT COUNT(*) FROM booking_reservations WHERE NOT (
    (state = 'confirmed' AND checked_in_at IS NULL AND completed_at IS NULL AND cancelled_at IS NULL AND lock_version = 1 AND updated_at = created_at)
    OR (state = 'checked-in' AND checked_in_at IS NOT NULL AND completed_at IS NULL AND cancelled_at IS NULL AND lock_version = 2 AND checked_in_at >= confirmed_at AND updated_at = checked_in_at)
    OR (state = 'completed' AND checked_in_at IS NOT NULL AND completed_at IS NOT NULL AND cancelled_at IS NULL AND lock_version = 3 AND checked_in_at >= confirmed_at AND completed_at >= checked_in_at AND updated_at = completed_at)
    OR (state = 'cancelled' AND checked_in_at IS NULL AND completed_at IS NULL AND cancelled_at IS NOT NULL AND lock_version = 2 AND cancelled_at >= confirmed_at AND updated_at = cancelled_at)
  )) = 0
  AND (SELECT COUNT(*) FROM booking_reservations WHERE checked_in_at IS NOT NULL AND NOT (checked_in_at >= '1000-01-01 00:00:00' AND checked_in_at <= '9999-12-31 23:59:59.999999')) = 0
  AND (SELECT COUNT(*) FROM booking_reservations WHERE completed_at IS NOT NULL AND NOT (completed_at >= '1000-01-01 00:00:00' AND completed_at <= '9999-12-31 23:59:59.999999')) = 0
  AND (SELECT COUNT(*) FROM booking_reservations WHERE cancelled_at IS NOT NULL AND NOT (cancelled_at >= '1000-01-01 00:00:00' AND cancelled_at <= '9999-12-31 23:59:59.999999')) = 0,
  1, 0
);

DROP TEMPORARY TABLE IF EXISTS carlinacms_0015_postflight_guard;
CREATE TEMPORARY TABLE carlinacms_0015_postflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0015_postflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0015_postflight_guard (violation)
SELECT IF(contract_ok = 1, 0, 1) FROM carlinacms_0015_reservation_contract;
SELECT violation INTO @booking_0017_predecessor_violation
FROM carlinacms_0015_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0015_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0015_reservation_contract;
DROP TEMPORARY TABLE carlinacms_0015_reservation_checks;
DROP TEMPORARY TABLE carlinacms_0015_reservation_check_variants;

/* v16 owns only this table; v15 above remains the complete predecessor oracle. */
DROP TEMPORARY TABLE IF EXISTS carlinacms_0017_check_variants;
CREATE TEMPORARY TABLE carlinacms_0017_check_variants (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO carlinacms_0017_check_variants (constraint_name, normalized_clause) VALUES
  ('booking_cancellation_requests_version_ck', 'reservation_versionbetween1and2147483647'),
  ('booking_cancellation_requests_version_ck', '(reservation_versionbetween1and2147483647)'),
  ('booking_cancellation_requests_version_ck', '(reservation_versionbetween1and2147483647)'),
  ('booking_cancellation_requests_hashes_ck', 'quote_snapshot_hashregexp''^[0-9a-f]{64}$''andschedule_snapshot_hashregexp''^[0-9a-f]{64}$''andbindings_hashregexp''^[0-9a-f]{64}$''andrequest_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_cancellation_requests_hashes_ck', '(quote_snapshot_hashregexp''^[0-9a-f]{64}$''andschedule_snapshot_hashregexp''^[0-9a-f]{64}$''andbindings_hashregexp''^[0-9a-f]{64}$''andrequest_hashregexp''^[0-9a-f]{64}$'')'),
  ('booking_cancellation_requests_hashes_ck', 'regexp_like(quote_snapshot_hash,''^[0-9a-f]{64}$'')andregexp_like(schedule_snapshot_hash,''^[0-9a-f]{64}$'')andregexp_like(bindings_hash,''^[0-9a-f]{64}$'')andregexp_like(request_hash,''^[0-9a-f]{64}$'')'),
  ('booking_cancellation_requests_hashes_ck', '(regexp_like(quote_snapshot_hash,''^[0-9a-f]{64}$'')andregexp_like(schedule_snapshot_hash,''^[0-9a-f]{64}$'')andregexp_like(bindings_hash,''^[0-9a-f]{64}$'')andregexp_like(request_hash,''^[0-9a-f]{64}$''))'),
  ('booking_cancellation_requests_hashes_ck', '(regexp_like(quote_snapshot_hash,''^[0-9a-f]{64}$''))and(regexp_like(schedule_snapshot_hash,''^[0-9a-f]{64}$''))and(regexp_like(bindings_hash,''^[0-9a-f]{64}$''))and(regexp_like(request_hash,''^[0-9a-f]{64}$''))'),
  ('booking_cancellation_requests_bindings_ck', 'json_valid(bindings)andoctet_length(cast(bindingsascharcharactersetutf8mb4))between1and16384'),
  ('booking_cancellation_requests_bindings_ck', '(json_valid(bindings)andoctet_length(cast(bindingsascharcharactersetutf8mb4))between1and16384)'),
  ('booking_cancellation_requests_bindings_ck', 'json_valid(bindings)andoctet_length(cast(bindingsascharcharsetutf8mb4))between1and16384'),
  ('booking_cancellation_requests_bindings_ck', '(json_valid(bindings)andoctet_length(cast(bindingsascharcharsetutf8mb4))between1and16384)'),
  ('booking_cancellation_requests_bindings_ck', '(json_valid(bindings))and(octet_length(cast(bindingsascharcharsetutf8mb4))between1and16384)'),
  ('booking_cancellation_requests_bindings_ck', '(json_valid(bindings)and(length(cast(bindingsascharcharsetutf8mb4))between1and16384))'),
  ('booking_cancellation_requests_nonblank_ck', 'char_length(trim(request_id))>0andchar_length(trim(actor_reference))>0andchar_length(trim(correlation_id))>0'),
  ('booking_cancellation_requests_nonblank_ck', '(char_length(trim(request_id))>0andchar_length(trim(actor_reference))>0andchar_length(trim(correlation_id))>0)'),
  ('booking_cancellation_requests_nonblank_ck', '(char_length(trim(request_id))>0)and(char_length(trim(actor_reference))>0)and(char_length(trim(correlation_id))>0)'),
  ('booking_cancellation_requests_nonblank_ck', '((char_length(trim(request_id))>0)and(char_length(trim(actor_reference))>0)and(char_length(trim(correlation_id))>0))'),
  ('booking_cancellation_requests_state_ck', 'statein(''requested'',''collection-stopped'',''completed'')'),
  ('booking_cancellation_requests_state_ck', '(statein(''requested'',''collection-stopped'',''completed''))'),
  ('booking_cancellation_requests_state_ck', '(statein(''requested'',''collection-stopped'',''completed''))'),
  ('booking_cancellation_requests_financial_proof_ck', '(((financial_proofisnull)or(json_valid(financial_proof)and(length(cast(financial_proofascharcharsetutf8mb4))between1and32768)))and((financial_proof_hashisnull)orregexp_like(financial_proof_hash,''^[0-9a-f]{64}$'')))'),
  ('booking_cancellation_requests_financial_proof_ck', '(financial_proofisnullor(json_valid(financial_proof)andoctet_length(cast(financial_proofascharcharactersetutf8mb4))between1and32768))and(financial_proof_hashisnullorfinancial_proof_hashregexp''^[0-9a-f]{64}$'')'),
  ('booking_cancellation_requests_financial_proof_ck', '((financial_proofisnullor(json_valid(financial_proof)andoctet_length(cast(financial_proofascharcharactersetutf8mb4))between1and32768))and(financial_proof_hashisnullorfinancial_proof_hashregexp''^[0-9a-f]{64}$''))'),
  ('booking_cancellation_requests_financial_proof_ck', '(financial_proofisnullor(json_valid(financial_proof)andoctet_length(cast(financial_proofascharcharsetutf8mb4))between1and32768))and(financial_proof_hashisnullorfinancial_proof_hashregexp''^[0-9a-f]{64}$'')'),
  ('booking_cancellation_requests_financial_proof_ck', '(financial_proofisnullor(json_valid(financial_proof)andlength(cast(financial_proofascharcharsetutf8mb4))between1and32768))and(financial_proof_hashisnullorfinancial_proof_hashregexp''^[0-9a-f]{64}$'')'),
  ('booking_cancellation_requests_financial_proof_ck', '((financial_proofisnull)or((json_valid(financial_proof))and(octet_length(cast(financial_proofascharcharsetutf8mb4))between1and32768)))and((financial_proof_hashisnull)or(regexp_like(financial_proof_hash,''^[0-9a-f]{64}$'')))'),
  ('booking_cancellation_requests_financial_proof_ck', '(financial_proofisnullorjson_valid(financial_proof)andoctet_length(cast(financial_proofascharcharsetutf8mb4))between1and32768)and(financial_proof_hashisnullorfinancial_proof_hashregexp''^[0-9a-f]{64}$'')'),
  ('booking_cancellation_requests_resolution_ck', 'resolutionisnullor(json_valid(resolution)andoctet_length(cast(resolutionascharcharactersetutf8mb4))between1and1024'),
  ('booking_cancellation_requests_resolution_ck', '(resolutionisnullor(json_valid(resolution)andoctet_length(cast(resolutionascharcharactersetutf8mb4))between1and1024))'),
  ('booking_cancellation_requests_resolution_ck', 'resolutionisnullor(json_valid(resolution)andoctet_length(cast(resolutionascharcharsetutf8mb4))between1and1024'),
  ('booking_cancellation_requests_resolution_ck', '(resolutionisnullor(json_valid(resolution)andoctet_length(cast(resolutionascharcharsetutf8mb4))between1and1024))'),
  ('booking_cancellation_requests_resolution_ck', '(resolutionisnullor(json_valid(resolution)andlength(cast(resolutionascharcharsetutf8mb4))between1and1024)'),
  ('booking_cancellation_requests_resolution_ck', '((resolutionisnull)or(json_valid(resolution)and(length(cast(resolutionascharcharsetutf8mb4))between1and1024)))'),
  ('booking_cancellation_requests_resolution_ck', '((resolutionisnull)or(json_valid(resolution)andoctet_length(cast(resolutionascharcharsetutf8mb4))between1and1024))'),
  ('booking_cancellation_requests_resolution_ck', 'resolutionisnullorjson_valid(resolution)andoctet_length(cast(resolutionascharcharsetutf8mb4))between1and1024'),
  ('booking_cancellation_requests_lifecycle_ck', '(((state=''requested'')and(lock_version=1)and(collection_stopped_atisnull)and(completed_atisnull)and(financial_proofisnull)and(financial_proof_hashisnull)and(updated_at=requested_at))or((state=''collection-stopped'')and(lock_version=2)and(collection_stopped_atisnotnull)and(collection_stopped_at>=requested_at)and(completed_atisnull)and(financial_proofisnull)and(financial_proof_hashisnull)and(updated_at>=collection_stopped_at))or((state=''completed'')and(lock_version=3)and(collection_stopped_atisnotnull)and(collection_stopped_at>=requested_at)and(completed_atisnotnull)and(completed_at>=collection_stopped_at)and(financial_proofisnotnull)and(financial_proof_hashisnotnull)and(updated_at=completed_at)))'),
  ('booking_cancellation_requests_lifecycle_ck', '(state=''requested''andlock_version=1andcollection_stopped_atisnullandcompleted_atisnullandfinancial_proofisnullandfinancial_proof_hashisnullandupdated_at=requested_at)or(state=''collection-stopped''andlock_version=2andcollection_stopped_atisnotnullandcollection_stopped_at>=requested_atandcompleted_atisnullandfinancial_proofisnullandfinancial_proof_hashisnullandupdated_at>=collection_stopped_at)or(state=''completed''andlock_version=3andcollection_stopped_atisnotnullandcollection_stopped_at>=requested_atandcompleted_atisnotnullandcompleted_at>=collection_stopped_atandfinancial_proofisnotnullandfinancial_proof_hashisnotnullandupdated_at=completed_at)'),
  ('booking_cancellation_requests_lifecycle_ck', '((state=''requested''andlock_version=1andcollection_stopped_atisnullandcompleted_atisnullandfinancial_proofisnullandfinancial_proof_hashisnullandupdated_at=requested_at)or(state=''collection-stopped''andlock_version=2andcollection_stopped_atisnotnullandcollection_stopped_at>=requested_atandcompleted_atisnullandfinancial_proofisnullandfinancial_proof_hashisnullandupdated_at>=collection_stopped_at)or(state=''completed''andlock_version=3andcollection_stopped_atisnotnullandcollection_stopped_at>=requested_atandcompleted_atisnotnullandcompleted_at>=collection_stopped_atandfinancial_proofisnotnullandfinancial_proof_hashisnotnullandupdated_at=completed_at))'),
  ('booking_cancellation_requests_lifecycle_ck', 'state=''requested''andlock_version=1andcollection_stopped_atisnullandcompleted_atisnullandfinancial_proofisnullandfinancial_proof_hashisnullandupdated_at=requested_atorstate=''collection-stopped''andlock_version=2andcollection_stopped_atisnotnullandcollection_stopped_at>=requested_atandcompleted_atisnullandfinancial_proofisnullandfinancial_proof_hashisnullandupdated_at>=collection_stopped_atorstate=''completed''andlock_version=3andcollection_stopped_atisnotnullandcollection_stopped_at>=requested_atandcompleted_atisnotnullandcompleted_at>=collection_stopped_atandfinancial_proofisnotnullandfinancial_proof_hashisnotnullandupdated_at=completed_at'),
  ('booking_cancellation_requests_lifecycle_ck', '(((state=''requested'')and(lock_version=1)and(collection_stopped_atisnull)and(completed_atisnull)and(financial_proofisnull)and(financial_proof_hashisnull)and(updated_at=requested_at)))or(((state=''collection-stopped'')and(lock_version=2)and(collection_stopped_atisnotnull)and(collection_stopped_at>=requested_at)and(completed_atisnull)and(financial_proofisnull)and(financial_proof_hashisnull)and(updated_at>=collection_stopped_at)))or(((state=''completed'')and(lock_version=3)and(collection_stopped_atisnotnull)and(collection_stopped_at>=requested_at)and(completed_atisnotnull)and(completed_at>=collection_stopped_at)and(financial_proofisnotnull)and(financial_proof_hashisnotnull)and(updated_at=completed_at)))'),
  ('booking_cancellation_requests_lifecycle_ck', '((((state=''requested'')and(lock_version=1)and(collection_stopped_atisnull)and(completed_atisnull)and(financial_proofisnull)and(financial_proof_hashisnull)and(updated_at=requested_at)))or(((state=''collection-stopped'')and(lock_version=2)and(collection_stopped_atisnotnull)and(collection_stopped_at>=requested_at)and(completed_atisnull)and(financial_proofisnull)and(financial_proof_hashisnull)and(updated_at>=collection_stopped_at)))or(((state=''completed'')and(lock_version=3)and(collection_stopped_atisnotnull)and(collection_stopped_at>=requested_at)and(completed_atisnotnull)and(completed_at>=collection_stopped_at)and(financial_proofisnotnull)and(financial_proof_hashisnotnull)and(updated_at=completed_at))))'),
  ('booking_cancellation_requests_timestamp_domain_ck', '((requested_at>=''1000-01-0100:00:00.000000'')and(requested_at<=''9999-12-3123:59:59.999999'')and(updated_at>=''1000-01-0100:00:00.000000'')and(updated_at<=''9999-12-3123:59:59.999999'')and((collection_stopped_atisnull)or((collection_stopped_at>=''1000-01-0100:00:00.000000'')and(collection_stopped_at<=''9999-12-3123:59:59.999999'')))and((completed_atisnull)or((completed_at>=''1000-01-0100:00:00.000000'')and(completed_at<=''9999-12-3123:59:59.999999''))))'),
  ('booking_cancellation_requests_timestamp_domain_ck', 'requested_at>=''1000-01-0100:00:00.000000''andrequested_at<=''9999-12-3123:59:59.999999''andupdated_at>=''1000-01-0100:00:00.000000''andupdated_at<=''9999-12-3123:59:59.999999''and(collection_stopped_atisnullor(collection_stopped_at>=''1000-01-0100:00:00.000000''andcollection_stopped_at<=''9999-12-3123:59:59.999999''))and(completed_atisnullor(completed_at>=''1000-01-0100:00:00.000000''andcompleted_at<=''9999-12-3123:59:59.999999''))'),
  ('booking_cancellation_requests_timestamp_domain_ck', '(requested_at>=''1000-01-0100:00:00.000000''andrequested_at<=''9999-12-3123:59:59.999999''andupdated_at>=''1000-01-0100:00:00.000000''andupdated_at<=''9999-12-3123:59:59.999999''and(collection_stopped_atisnullor(collection_stopped_at>=''1000-01-0100:00:00.000000''andcollection_stopped_at<=''9999-12-3123:59:59.999999''))and(completed_atisnullor(completed_at>=''1000-01-0100:00:00.000000''andcompleted_at<=''9999-12-3123:59:59.999999'')))'),
  ('booking_cancellation_requests_timestamp_domain_ck', 'requested_at>=''1000-01-0100:00:00.000000''andrequested_at<=''9999-12-3123:59:59.999999''andupdated_at>=''1000-01-0100:00:00.000000''andupdated_at<=''9999-12-3123:59:59.999999''and(collection_stopped_atisnullorcollection_stopped_at>=''1000-01-0100:00:00.000000''andcollection_stopped_at<=''9999-12-3123:59:59.999999'')and(completed_atisnullorcompleted_at>=''1000-01-0100:00:00.000000''andcompleted_at<=''9999-12-3123:59:59.999999'')'),
  ('bindings', 'json_valid(bindings)'),
  ('financial_proof', 'json_valid(financial_proof)'),
  ('resolution', 'json_valid(resolution)');


DROP TEMPORARY TABLE IF EXISTS carlinacms_0017_checks;
CREATE TEMPORARY TABLE carlinacms_0017_checks (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (constraint_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0017_checks (constraint_name, normalized_clause)
SELECT CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin,
  CONVERT(LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    CONVERT(cc.check_clause USING ascii) COLLATE ascii_bin,
    _ascii'`' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(92 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_utf8mb4' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_latin1' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_ascii' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii' ' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(10 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(13 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(9 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)) USING ascii) COLLATE ascii_bin
FROM information_schema.check_constraints AS cc
JOIN information_schema.table_constraints AS tc
  ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name
 AND tc.constraint_type = 'CHECK'
WHERE tc.constraint_schema = DATABASE() AND tc.table_name = 'booking_cancellation_requests';

SET @booking_0017_check_count = (SELECT COUNT(*) FROM carlinacms_0017_checks);
SET @booking_0017_matched_check_count = (
  SELECT COUNT(DISTINCT actual.constraint_name)
  FROM carlinacms_0017_checks AS actual
  JOIN carlinacms_0017_check_variants AS expected
    ON actual.constraint_name = expected.constraint_name
   AND actual.normalized_clause = expected.normalized_clause
);
DROP TEMPORARY TABLE IF EXISTS carlinacms_0017_contract;
CREATE TEMPORARY TABLE carlinacms_0017_contract (contract_ok TINYINT NOT NULL) ENGINE=InnoDB;
INSERT INTO carlinacms_0017_contract (contract_ok)
SELECT IF(
  @booking_0017_predecessor_violation = 0
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_cancellation_requests' AND UPPER(engine) = 'INNODB') = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_cancellation_requests') = 21
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_cancellation_requests' AND (
(column_name = 'id' AND ordinal_position = 1 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())))
    OR (column_name = 'reservation_id' AND ordinal_position = 2 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())))
    OR (column_name = 'schedule_id' AND ordinal_position = 3 AND column_type = 'varchar(36)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())))
    OR (column_name = 'reservation_version' AND ordinal_position = 4 AND column_type IN ('int unsigned', 'int(10) unsigned') AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name IS NULL AND collation_name IS NULL)
    OR (column_name = 'quote_snapshot_hash' AND ordinal_position = 5 AND column_type = 'char(64)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
    OR (column_name = 'schedule_snapshot_hash' AND ordinal_position = 6 AND column_type = 'char(64)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
    OR (column_name = 'bindings' AND ordinal_position = 7 AND ((@booking_0015_engine = 'mysql-8.4' AND column_type = 'json') OR (@booking_0015_engine = 'mariadb-11.8' AND column_type = 'longtext')) AND is_nullable = 'NO' AND column_default IS NULL AND ((character_set_name IS NULL AND collation_name IS NULL) OR (LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin')))
    OR (column_name = 'bindings_hash' AND ordinal_position = 8 AND column_type = 'char(64)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
    OR (column_name = 'request_id' AND ordinal_position = 9 AND column_type = 'varchar(128)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
    OR (column_name = 'request_hash' AND ordinal_position = 10 AND column_type = 'char(64)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
    OR (column_name = 'actor_reference' AND ordinal_position = 11 AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
    OR (column_name = 'correlation_id' AND ordinal_position = 12 AND column_type = 'varchar(120)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
    OR (column_name = 'state' AND ordinal_position = 13 AND column_type = 'varchar(32)' AND is_nullable = 'NO' AND column_default IS NULL AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
    OR (column_name = 'lock_version' AND ordinal_position = 14 AND column_type IN ('int unsigned', 'int(10) unsigned') AND is_nullable = 'NO' AND CAST(column_default AS UNSIGNED) = 1 AND character_set_name IS NULL AND collation_name IS NULL)
    OR (column_name = 'requested_at' AND ordinal_position = 15 AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name IS NULL AND collation_name IS NULL)
    OR (column_name = 'collection_stopped_at' AND ordinal_position = 16 AND column_type = 'datetime(6)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND character_set_name IS NULL AND collation_name IS NULL)
    OR (column_name = 'updated_at' AND ordinal_position = 17 AND column_type = 'datetime(6)' AND is_nullable = 'NO' AND column_default IS NULL AND character_set_name IS NULL AND collation_name IS NULL)
    OR (column_name = 'completed_at' AND ordinal_position = 18 AND column_type = 'datetime(6)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND character_set_name IS NULL AND collation_name IS NULL)
    OR (column_name = 'financial_proof' AND ordinal_position = 19 AND ((@booking_0015_engine = 'mysql-8.4' AND column_type = 'json') OR (@booking_0015_engine = 'mariadb-11.8' AND column_type = 'longtext')) AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND ((character_set_name IS NULL AND collation_name IS NULL) OR (LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin')))
    OR (column_name = 'financial_proof_hash' AND ordinal_position = 20 AND column_type = 'char(64)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin')
    OR (column_name = 'resolution' AND ordinal_position = 21 AND ((@booking_0015_engine = 'mysql-8.4' AND column_type = 'json') OR (@booking_0015_engine = 'mariadb-11.8' AND column_type = 'longtext')) AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL') AND ((character_set_name IS NULL AND collation_name IS NULL) OR (LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin')))
  )) = 21
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_cancellation_requests') = 7
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_cancellation_requests' AND sub_part IS NULL AND index_type = 'BTREE' AND collation = 'A' AND (index_name, non_unique, seq_in_index, column_name) IN (
    ('PRIMARY', 0, 1, 'id'),
    ('booking_cancellation_requests_reservation_unique', 0, 1, 'reservation_id'),
    ('booking_cancellation_requests_schedule_unique', 0, 1, 'schedule_id'),
    ('booking_cancellation_requests_request_unique', 0, 1, 'request_id'),
    ('booking_cancellation_requests_state_requested_idx', 1, 1, 'state'),
    ('booking_cancellation_requests_state_requested_idx', 1, 2, 'requested_at'),
    ('booking_cancellation_requests_state_requested_idx', 1, 3, 'id')
  )) = 7
  AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_cancellation_requests') = 2
  AND (SELECT COUNT(*) FROM (
    SELECT rc.constraint_name,
      GROUP_CONCAT(CONCAT(kcu.ordinal_position, ':', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY kcu.ordinal_position SEPARATOR '|') AS signature
    FROM information_schema.referential_constraints AS rc
    JOIN information_schema.key_column_usage AS kcu
      ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name
    WHERE rc.constraint_schema = DATABASE() AND rc.table_name = 'booking_cancellation_requests'
    GROUP BY rc.constraint_name
  ) AS fks WHERE (constraint_name, signature) IN (
    ('booking_cancellation_requests_reservation_fk', '1:reservation_id>booking_reservations.id:RESTRICT:RESTRICT'),
    ('booking_cancellation_requests_schedule_fk', '1:schedule_id>booking_payment_schedules.id:RESTRICT:RESTRICT')
  )) = 2
  AND @booking_0017_check_count = IF(@booking_0015_engine = 'mariadb-11.8', 12, 9)
  AND @booking_0017_matched_check_count = IF(@booking_0015_engine = 'mariadb-11.8', 12, 9)
  AND (SELECT COUNT(*) FROM booking_cancellation_requests WHERE NOT (
    (state = 'requested' AND lock_version = 1 AND collection_stopped_at IS NULL AND completed_at IS NULL AND financial_proof IS NULL AND financial_proof_hash IS NULL AND updated_at = requested_at)
    OR (state = 'collection-stopped' AND lock_version = 2 AND collection_stopped_at IS NOT NULL AND collection_stopped_at >= requested_at AND completed_at IS NULL AND financial_proof IS NULL AND financial_proof_hash IS NULL AND updated_at >= collection_stopped_at)
    OR (state = 'completed' AND lock_version = 3 AND collection_stopped_at IS NOT NULL AND collection_stopped_at >= requested_at AND completed_at IS NOT NULL AND completed_at >= collection_stopped_at AND financial_proof IS NOT NULL AND financial_proof_hash IS NOT NULL AND updated_at = completed_at)
  )) = 0
  AND (SELECT COUNT(*) FROM booking_cancellation_requests WHERE completed_at IS NOT NULL AND NOT (completed_at >= '1000-01-01 00:00:00.000000' AND completed_at <= '9999-12-31 23:59:59.999999')) = 0
  AND (SELECT COUNT(*) FROM booking_cancellation_requests WHERE resolution IS NOT NULL AND NOT (JSON_VALID(resolution) AND OCTET_LENGTH(CAST(resolution AS CHAR CHARACTER SET utf8mb4)) BETWEEN 1 AND 1024)) = 0,
  1, 0
);
DROP TEMPORARY TABLE IF EXISTS carlinacms_0017_postflight_guard;
CREATE TEMPORARY TABLE carlinacms_0017_postflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0017_postflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0017_postflight_guard (violation)
SELECT IF(contract_ok = 1, 0, 1) FROM carlinacms_0017_contract;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0017_postflight_guard;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0017_contract;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0017_checks;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0017_check_variants;

/* Compare the v18 dispatch shape, preserved indexes/FKs, named checks and row lifecycle. */
SET SESSION group_concat_max_len = 1048576;
SET @booking_0018_column_signature = (
  SELECT GROUP_CONCAT(CONCAT(column_name, '=', ordinal_position, ':',
    CASE WHEN LOWER(data_type) = 'int' AND LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned' ELSE LOWER(column_type) END,
    ':', is_nullable, ':',
    CASE WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>'
      WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
      ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END,
    ':', CASE WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin'
      WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin' THEN 'utf8mb4:utf8mb4_bin'
      WHEN collation_name IS NULL OR (LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()))) THEN '<DEFAULT>'
      ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, ''))) END
  ) ORDER BY ordinal_position SEPARATOR '|')
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches'
);
DROP TEMPORARY TABLE IF EXISTS carlinacms_0018_checks;
CREATE TEMPORARY TABLE carlinacms_0018_checks (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (constraint_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0018_checks (constraint_name, normalized_clause)
SELECT CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin,
  CONVERT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    CONVERT(cc.check_clause USING ascii) COLLATE ascii_bin,
    _ascii'`' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(92 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_utf8mb4' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_latin1' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_ascii' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii' ' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(10 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(13 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(9 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin) USING ascii) COLLATE ascii_bin
FROM information_schema.check_constraints AS cc
JOIN information_schema.table_constraints AS tc
  ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name
 AND tc.constraint_type = 'CHECK'
WHERE tc.constraint_schema = DATABASE() AND tc.table_name = 'booking_communication_dispatches';
/* Exact named, case-preserving CHECK spellings observed on supported MySQL and MariaDB catalogues. */
DROP TEMPORARY TABLE IF EXISTS carlinacms_0018_expected_checks;
CREATE TEMPORARY TABLE carlinacms_0018_expected_checks (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  variant_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (constraint_name, variant_hash)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0018_expected_checks (constraint_name, variant_hash, normalized_clause) VALUES
  ('booking_communication_dispatches_acceptance_ck', SHA2('(((dispatch_state=''accepted'')and(accepted_atisnotnull))or((dispatch_statein(''queued'',''sending'',''suppressed'',''failed'',''uncertain''))and(accepted_atisnull)and(provider_message_referenceisnull)and(crm_recorded_atisnull)))', 256), '(((dispatch_state=''accepted'')and(accepted_atisnotnull))or((dispatch_statein(''queued'',''sending'',''suppressed'',''failed'',''uncertain''))and(accepted_atisnull)and(provider_message_referenceisnull)and(crm_recorded_atisnull)))'),
  ('booking_communication_dispatches_acceptance_ck', SHA2('dispatch_state=''accepted''andaccepted_atisnotnullordispatch_statein(''queued'',''sending'',''suppressed'',''failed'',''uncertain'')andaccepted_atisnullandprovider_message_referenceisnullandcrm_recorded_atisnull', 256), 'dispatch_state=''accepted''andaccepted_atisnotnullordispatch_statein(''queued'',''sending'',''suppressed'',''failed'',''uncertain'')andaccepted_atisnullandprovider_message_referenceisnullandcrm_recorded_atisnull'),
  ('booking_communication_dispatches_correlation_id_ck', SHA2('correlation_idregexp''^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$''', 256), 'correlation_idregexp''^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'''),
  ('booking_communication_dispatches_correlation_id_ck', SHA2('regexp_like(correlation_id,''^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'')', 256), 'regexp_like(correlation_id,''^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'')'),
  ('booking_communication_dispatches_crm_recorded_ck', SHA2('((crm_recorded_atisnull)or(dispatch_state=''accepted''))', 256), '((crm_recorded_atisnull)or(dispatch_state=''accepted''))'),
  ('booking_communication_dispatches_crm_recorded_ck', SHA2('crm_recorded_atisnullordispatch_state=''accepted''', 256), 'crm_recorded_atisnullordispatch_state=''accepted'''),
  ('booking_communication_dispatches_deduplication_key_ck', SHA2('deduplication_keyregexp''^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$''', 256), 'deduplication_keyregexp''^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$'''),
  ('booking_communication_dispatches_deduplication_key_ck', SHA2('regexp_like(deduplication_key,''^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$'')', 256), 'regexp_like(deduplication_key,''^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$'')'),
  ('booking_communication_dispatches_failure_code_ck', SHA2('((failure_codeisnull)or(failure_codein(''retryable'',''permanent'',''uncertain'')))', 256), '((failure_codeisnull)or(failure_codein(''retryable'',''permanent'',''uncertain'')))'),
  ('booking_communication_dispatches_failure_code_ck', SHA2('failure_codeisnullorfailure_codein(''retryable'',''permanent'',''uncertain'')', 256), 'failure_codeisnullorfailure_codein(''retryable'',''permanent'',''uncertain'')'),
  ('booking_communication_dispatches_id_uuid_ck', SHA2('idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$''', 256), 'idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'''),
  ('booking_communication_dispatches_id_uuid_ck', SHA2('regexp_like(id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')', 256), 'regexp_like(id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')'),
  ('booking_communication_dispatches_locale_ck', SHA2('localeregexp''^[A-Za-z][A-Za-z0-9-]{0,34}$''', 256), 'localeregexp''^[A-Za-z][A-Za-z0-9-]{0,34}$'''),
  ('booking_communication_dispatches_locale_ck', SHA2('regexp_like(locale,''^[A-Za-z][A-Za-z0-9-]{0,34}$'')', 256), 'regexp_like(locale,''^[A-Za-z][A-Za-z0-9-]{0,34}$'')'),
  ('booking_communication_dispatches_message_id_ck', SHA2('message_idregexp''^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$''', 256), 'message_idregexp''^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$'''),
  ('booking_communication_dispatches_message_id_ck', SHA2('regexp_like(message_id,''^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$'')', 256), 'regexp_like(message_id,''^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$'')'),
  ('booking_communication_dispatches_outbox_job_nonblank_ck', SHA2('(char_length(trim(outbox_job_id))>0)', 256), '(char_length(trim(outbox_job_id))>0)'),
  ('booking_communication_dispatches_outbox_job_nonblank_ck', SHA2('char_length(trim(outbox_job_id))>0', 256), 'char_length(trim(outbox_job_id))>0'),
  ('booking_communication_dispatches_party_nonblank_ck', SHA2('((party_idisnull)or(char_length(trim(party_id))>0))', 256), '((party_idisnull)or(char_length(trim(party_id))>0))'),
  ('booking_communication_dispatches_party_nonblank_ck', SHA2('party_idisnullorchar_length(trim(party_id))>0', 256), 'party_idisnullorchar_length(trim(party_id))>0'),
  ('booking_communication_dispatches_privacy_payload_ck', SHA2('(((privacy_statein(''active'',''restricted''))and(party_idisnotnull)and(recipientisnotnull)and(rendered_subjectisnotnull)and(rendered_textisnotnull)and(rendered_hashisnotnull)and(payload_redacted_atisnull))or((privacy_state=''anonymized'')and(party_idisnull)and(recipientisnull)and(rendered_subjectisnull)and(rendered_textisnull)and(rendered_hashisnull)and(provider_message_referenceisnull)and(payload_redacted_atisnotnull)))', 256), '(((privacy_statein(''active'',''restricted''))and(party_idisnotnull)and(recipientisnotnull)and(rendered_subjectisnotnull)and(rendered_textisnotnull)and(rendered_hashisnotnull)and(payload_redacted_atisnull))or((privacy_state=''anonymized'')and(party_idisnull)and(recipientisnull)and(rendered_subjectisnull)and(rendered_textisnull)and(rendered_hashisnull)and(provider_message_referenceisnull)and(payload_redacted_atisnotnull)))'),
  ('booking_communication_dispatches_privacy_payload_ck', SHA2('privacy_statein(''active'',''restricted'')andparty_idisnotnullandrecipientisnotnullandrendered_subjectisnotnullandrendered_textisnotnullandrendered_hashisnotnullandpayload_redacted_atisnullorprivacy_state=''anonymized''andparty_idisnullandrecipientisnullandrendered_subjectisnullandrendered_textisnullandrendered_hashisnullandprovider_message_referenceisnullandpayload_redacted_atisnotnull', 256), 'privacy_statein(''active'',''restricted'')andparty_idisnotnullandrecipientisnotnullandrendered_subjectisnotnullandrendered_textisnotnullandrendered_hashisnotnullandpayload_redacted_atisnullorprivacy_state=''anonymized''andparty_idisnullandrecipientisnullandrendered_subjectisnullandrendered_textisnullandrendered_hashisnullandprovider_message_referenceisnullandpayload_redacted_atisnotnull'),
  ('booking_communication_dispatches_privacy_state_ck', SHA2('(privacy_statein(''active'',''restricted'',''anonymized''))', 256), '(privacy_statein(''active'',''restricted'',''anonymized''))'),
  ('booking_communication_dispatches_privacy_state_ck', SHA2('privacy_statein(''active'',''restricted'',''anonymized'')', 256), 'privacy_statein(''active'',''restricted'',''anonymized'')'),
  ('booking_communication_dispatches_privacy_version_ck', SHA2('(privacy_version>=1)', 256), '(privacy_version>=1)'),
  ('booking_communication_dispatches_privacy_version_ck', SHA2('privacy_version>=1', 256), 'privacy_version>=1'),
  ('booking_communication_dispatches_provider_reference_ck', SHA2('((provider_message_referenceisnull)or((char_length(trim(provider_message_reference))between1and255)and(dispatch_state=''accepted'')))', 256), '((provider_message_referenceisnull)or((char_length(trim(provider_message_reference))between1and255)and(dispatch_state=''accepted'')))'),
  ('booking_communication_dispatches_provider_reference_ck', SHA2('provider_message_referenceisnullorchar_length(trim(provider_message_reference))between1and255anddispatch_state=''accepted''', 256), 'provider_message_referenceisnullorchar_length(trim(provider_message_reference))between1and255anddispatch_state=''accepted'''),
  ('booking_communication_dispatches_recipient_email_ck', SHA2('((recipientisnull)or(regexp_like(recipient,''^[^@]+@[^@]+[.][^@]+$'')and(char_length(trim(recipient))between3and320)))', 256), '((recipientisnull)or(regexp_like(recipient,''^[^@]+@[^@]+[.][^@]+$'')and(char_length(trim(recipient))between3and320)))'),
  ('booking_communication_dispatches_recipient_email_ck', SHA2('recipientisnullorrecipientregexp''^[^@]+@[^@]+[.][^@]+$''andchar_length(trim(recipient))between3and320', 256), 'recipientisnullorrecipientregexp''^[^@]+@[^@]+[.][^@]+$''andchar_length(trim(recipient))between3and320'),
  ('booking_communication_dispatches_recipient_kind_ck', SHA2('(recipient_kindin(''guest'',''internal''))', 256), '(recipient_kindin(''guest'',''internal''))'),
  ('booking_communication_dispatches_recipient_kind_ck', SHA2('recipient_kindin(''guest'',''internal'')', 256), 'recipient_kindin(''guest'',''internal'')'),
  ('booking_communication_dispatches_rendered_hash_ck', SHA2('((rendered_hashisnull)orregexp_like(rendered_hash,''^[0-9a-f]{64}$''))', 256), '((rendered_hashisnull)orregexp_like(rendered_hash,''^[0-9a-f]{64}$''))'),
  ('booking_communication_dispatches_rendered_hash_ck', SHA2('rendered_hashisnullorrendered_hashregexp''^[0-9a-f]{64}$''', 256), 'rendered_hashisnullorrendered_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_communication_dispatches_rendered_subject_size_ck', SHA2('((rendered_subjectisnull)or(length(cast(rendered_subjectascharcharsetutf8mb4))between1and255))', 256), '((rendered_subjectisnull)or(length(cast(rendered_subjectascharcharsetutf8mb4))between1and255))'),
  ('booking_communication_dispatches_rendered_subject_size_ck', SHA2('rendered_subjectisnulloroctet_length(cast(rendered_subjectascharcharsetutf8mb4))between1and255', 256), 'rendered_subjectisnulloroctet_length(cast(rendered_subjectascharcharsetutf8mb4))between1and255'),
  ('booking_communication_dispatches_rendered_text_size_ck', SHA2('((rendered_textisnull)or(length(cast(rendered_textascharcharsetutf8mb4))between1and65535))', 256), '((rendered_textisnull)or(length(cast(rendered_textascharcharsetutf8mb4))between1and65535))'),
  ('booking_communication_dispatches_rendered_text_size_ck', SHA2('rendered_textisnulloroctet_length(cast(rendered_textascharcharsetutf8mb4))between1and65535', 256), 'rendered_textisnulloroctet_length(cast(rendered_textascharcharsetutf8mb4))between1and65535'),
  ('booking_communication_dispatches_reservation_nonblank_ck', SHA2('(char_length(trim(reservation_id))>0)', 256), '(char_length(trim(reservation_id))>0)'),
  ('booking_communication_dispatches_reservation_nonblank_ck', SHA2('char_length(trim(reservation_id))>0', 256), 'char_length(trim(reservation_id))>0'),
  ('booking_communication_dispatches_send_attempt_ck', SHA2('(((send_started_atisnull)and(send_attempt_idisnull))or((send_started_atisnotnull)and(send_attempt_idisnotnull)andregexp_like(send_attempt_id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')))', 256), '(((send_started_atisnull)and(send_attempt_idisnull))or((send_started_atisnotnull)and(send_attempt_idisnotnull)andregexp_like(send_attempt_id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')))'),
  ('booking_communication_dispatches_send_attempt_ck', SHA2('send_started_atisnullandsend_attempt_idisnullorsend_started_atisnotnullandsend_attempt_idisnotnullandsend_attempt_idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$''', 256), 'send_started_atisnullandsend_attempt_idisnullorsend_started_atisnotnullandsend_attempt_idisnotnullandsend_attempt_idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'''),
  ('booking_communication_dispatches_send_lifecycle_ck', SHA2('(((dispatch_state=''queued'')and(send_started_atisnull)and(send_attempt_idisnull)and((failure_codeisnull)or(failure_code=''retryable'')))or((dispatch_state=''suppressed'')and(failure_codeisnull))or((dispatch_state=''sending'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnull))or((dispatch_state=''accepted'')and(failure_codeisnull)and(((send_started_atisnull)and(send_attempt_idisnull))or((send_started_atisnotnull)and(send_attempt_idisnotnull))))or((dispatch_state=''failed'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnotnull)and(failure_code=''permanent''))or((dispatch_state=''uncertain'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnotnull)and(failure_code=''uncertain'')))', 256), '(((dispatch_state=''queued'')and(send_started_atisnull)and(send_attempt_idisnull)and((failure_codeisnull)or(failure_code=''retryable'')))or((dispatch_state=''suppressed'')and(failure_codeisnull))or((dispatch_state=''sending'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnull))or((dispatch_state=''accepted'')and(failure_codeisnull)and(((send_started_atisnull)and(send_attempt_idisnull))or((send_started_atisnotnull)and(send_attempt_idisnotnull))))or((dispatch_state=''failed'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnotnull)and(failure_code=''permanent''))or((dispatch_state=''uncertain'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnotnull)and(failure_code=''uncertain'')))'),
  ('booking_communication_dispatches_send_lifecycle_ck', SHA2('dispatch_state=''queued''andsend_started_atisnullandsend_attempt_idisnulland(failure_codeisnullorfailure_code=''retryable'')ordispatch_state=''suppressed''andfailure_codeisnullordispatch_state=''sending''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnullordispatch_state=''accepted''andfailure_codeisnulland(send_started_atisnullandsend_attempt_idisnullorsend_started_atisnotnullandsend_attempt_idisnotnull)ordispatch_state=''failed''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnotnullandfailure_code=''permanent''ordispatch_state=''uncertain''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnotnullandfailure_code=''uncertain''', 256), 'dispatch_state=''queued''andsend_started_atisnullandsend_attempt_idisnulland(failure_codeisnullorfailure_code=''retryable'')ordispatch_state=''suppressed''andfailure_codeisnullordispatch_state=''sending''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnullordispatch_state=''accepted''andfailure_codeisnulland(send_started_atisnullandsend_attempt_idisnullorsend_started_atisnotnullandsend_attempt_idisnotnull)ordispatch_state=''failed''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnotnullandfailure_code=''permanent''ordispatch_state=''uncertain''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnotnullandfailure_code=''uncertain'''),
  ('booking_communication_dispatches_state_ck', SHA2('(dispatch_statein(''queued'',''sending'',''accepted'',''suppressed'',''failed'',''uncertain''))', 256), '(dispatch_statein(''queued'',''sending'',''accepted'',''suppressed'',''failed'',''uncertain''))'),
  ('booking_communication_dispatches_state_ck', SHA2('dispatch_statein(''queued'',''sending'',''accepted'',''suppressed'',''failed'',''uncertain'')', 256), 'dispatch_statein(''queued'',''sending'',''accepted'',''suppressed'',''failed'',''uncertain'')'),
  ('booking_communication_dispatches_template_hash_ck', SHA2('regexp_like(template_hash,''^[0-9a-f]{64}$'')', 256), 'regexp_like(template_hash,''^[0-9a-f]{64}$'')'),
  ('booking_communication_dispatches_template_hash_ck', SHA2('template_hashregexp''^[0-9a-f]{64}$''', 256), 'template_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_communication_dispatches_template_id_ck', SHA2('regexp_like(template_id,''^[a-z][a-z0-9._-]{0,127}$'')', 256), 'regexp_like(template_id,''^[a-z][a-z0-9._-]{0,127}$'')'),
  ('booking_communication_dispatches_template_id_ck', SHA2('template_idregexp''^[a-z][a-z0-9._-]{0,127}$''', 256), 'template_idregexp''^[a-z][a-z0-9._-]{0,127}$'''),
  ('booking_communication_dispatches_template_version_ck', SHA2('(template_version>=1)', 256), '(template_version>=1)'),
  ('booking_communication_dispatches_template_version_ck', SHA2('template_version>=1', 256), 'template_version>=1'),
  ('booking_communication_dispatches_timestamp_domain_ck', SHA2('((created_at>=''1000-01-0100:00:00.000000'')and(created_at<=''9999-12-3123:59:59.999999'')and(retention_expires_at>=''1000-01-0100:00:00.000000'')and(retention_expires_at<=''9999-12-3123:59:59.999999'')and((send_started_atisnull)or((send_started_at>=''1000-01-0100:00:00.000000'')and(send_started_at<=''9999-12-3123:59:59.999999'')))and((accepted_atisnull)or((accepted_at>=''1000-01-0100:00:00.000000'')and(accepted_at<=''9999-12-3123:59:59.999999'')))and((crm_recorded_atisnull)or((crm_recorded_at>=''1000-01-0100:00:00.000000'')and(crm_recorded_at<=''9999-12-3123:59:59.999999'')))and((payload_redacted_atisnull)or((payload_redacted_at>=''1000-01-0100:00:00.000000'')and(payload_redacted_at<=''9999-12-3123:59:59.999999''))))', 256), '((created_at>=''1000-01-0100:00:00.000000'')and(created_at<=''9999-12-3123:59:59.999999'')and(retention_expires_at>=''1000-01-0100:00:00.000000'')and(retention_expires_at<=''9999-12-3123:59:59.999999'')and((send_started_atisnull)or((send_started_at>=''1000-01-0100:00:00.000000'')and(send_started_at<=''9999-12-3123:59:59.999999'')))and((accepted_atisnull)or((accepted_at>=''1000-01-0100:00:00.000000'')and(accepted_at<=''9999-12-3123:59:59.999999'')))and((crm_recorded_atisnull)or((crm_recorded_at>=''1000-01-0100:00:00.000000'')and(crm_recorded_at<=''9999-12-3123:59:59.999999'')))and((payload_redacted_atisnull)or((payload_redacted_at>=''1000-01-0100:00:00.000000'')and(payload_redacted_at<=''9999-12-3123:59:59.999999''))))'),
  ('booking_communication_dispatches_timestamp_domain_ck', SHA2('created_at>=''1000-01-0100:00:00.000000''andcreated_at<=''9999-12-3123:59:59.999999''andretention_expires_at>=''1000-01-0100:00:00.000000''andretention_expires_at<=''9999-12-3123:59:59.999999''and(send_started_atisnullorsend_started_at>=''1000-01-0100:00:00.000000''andsend_started_at<=''9999-12-3123:59:59.999999'')and(accepted_atisnulloraccepted_at>=''1000-01-0100:00:00.000000''andaccepted_at<=''9999-12-3123:59:59.999999'')and(crm_recorded_atisnullorcrm_recorded_at>=''1000-01-0100:00:00.000000''andcrm_recorded_at<=''9999-12-3123:59:59.999999'')and(payload_redacted_atisnullorpayload_redacted_at>=''1000-01-0100:00:00.000000''andpayload_redacted_at<=''9999-12-3123:59:59.999999'')', 256), 'created_at>=''1000-01-0100:00:00.000000''andcreated_at<=''9999-12-3123:59:59.999999''andretention_expires_at>=''1000-01-0100:00:00.000000''andretention_expires_at<=''9999-12-3123:59:59.999999''and(send_started_atisnullorsend_started_at>=''1000-01-0100:00:00.000000''andsend_started_at<=''9999-12-3123:59:59.999999'')and(accepted_atisnulloraccepted_at>=''1000-01-0100:00:00.000000''andaccepted_at<=''9999-12-3123:59:59.999999'')and(crm_recorded_atisnullorcrm_recorded_at>=''1000-01-0100:00:00.000000''andcrm_recorded_at<=''9999-12-3123:59:59.999999'')and(payload_redacted_atisnullorpayload_redacted_at>=''1000-01-0100:00:00.000000''andpayload_redacted_at<=''9999-12-3123:59:59.999999'')'),
  ('booking_communication_dispatches_timestamp_order_ck', SHA2('((created_at<=retention_expires_at)and((send_started_atisnull)or((send_started_at>=created_at)and(send_started_at<retention_expires_at)))and((accepted_atisnull)or((accepted_at>=created_at)and((send_started_atisnull)or(accepted_at>=send_started_at))))and((crm_recorded_atisnull)or((accepted_atisnotnull)and(crm_recorded_at>=accepted_at)))and((payload_redacted_atisnull)or(payload_redacted_at>=created_at)))', 256), '((created_at<=retention_expires_at)and((send_started_atisnull)or((send_started_at>=created_at)and(send_started_at<retention_expires_at)))and((accepted_atisnull)or((accepted_at>=created_at)and((send_started_atisnull)or(accepted_at>=send_started_at))))and((crm_recorded_atisnull)or((accepted_atisnotnull)and(crm_recorded_at>=accepted_at)))and((payload_redacted_atisnull)or(payload_redacted_at>=created_at)))'),
  ('booking_communication_dispatches_timestamp_order_ck', SHA2('created_at<=retention_expires_atand(send_started_atisnullorsend_started_at>=created_atandsend_started_at<retention_expires_at)and(accepted_atisnulloraccepted_at>=created_atand(send_started_atisnulloraccepted_at>=send_started_at))and(crm_recorded_atisnulloraccepted_atisnotnullandcrm_recorded_at>=accepted_at)and(payload_redacted_atisnullorpayload_redacted_at>=created_at)', 256), 'created_at<=retention_expires_atand(send_started_atisnullorsend_started_at>=created_atandsend_started_at<retention_expires_at)and(accepted_atisnulloraccepted_at>=created_atand(send_started_atisnulloraccepted_at>=send_started_at))and(crm_recorded_atisnulloraccepted_atisnotnullandcrm_recorded_at>=accepted_at)and(payload_redacted_atisnullorpayload_redacted_at>=created_at)'),
  ('booking_communication_dispatches_topic_ck', SHA2('(topicin(''reservation-confirmation'',''reservation-internal-notification'',''payment-reminder'',''payment-overdue-internal-notification'',''reservation-cancellation'',''reservation-cancellation-internal-notification''))', 256), '(topicin(''reservation-confirmation'',''reservation-internal-notification'',''payment-reminder'',''payment-overdue-internal-notification'',''reservation-cancellation'',''reservation-cancellation-internal-notification''))'),
  ('booking_communication_dispatches_topic_ck', SHA2('topicin(''reservation-confirmation'',''reservation-internal-notification'',''payment-reminder'',''payment-overdue-internal-notification'',''reservation-cancellation'',''reservation-cancellation-internal-notification'')', 256), 'topicin(''reservation-confirmation'',''reservation-internal-notification'',''payment-reminder'',''payment-overdue-internal-notification'',''reservation-cancellation'',''reservation-cancellation-internal-notification'')'),
  ('booking_communication_dispatches_topic_recipient_kind_ck', SHA2('(((topicin(''reservation-confirmation'',''payment-reminder'',''reservation-cancellation''))and(recipient_kind=''guest''))or((topicin(''reservation-internal-notification'',''payment-overdue-internal-notification'',''reservation-cancellation-internal-notification''))and(recipient_kind=''internal'')))', 256), '(((topicin(''reservation-confirmation'',''payment-reminder'',''reservation-cancellation''))and(recipient_kind=''guest''))or((topicin(''reservation-internal-notification'',''payment-overdue-internal-notification'',''reservation-cancellation-internal-notification''))and(recipient_kind=''internal'')))'),
  ('booking_communication_dispatches_topic_recipient_kind_ck', SHA2('topicin(''reservation-confirmation'',''payment-reminder'',''reservation-cancellation'')andrecipient_kind=''guest''ortopicin(''reservation-internal-notification'',''payment-overdue-internal-notification'',''reservation-cancellation-internal-notification'')andrecipient_kind=''internal''', 256), 'topicin(''reservation-confirmation'',''payment-reminder'',''reservation-cancellation'')andrecipient_kind=''guest''ortopicin(''reservation-internal-notification'',''payment-overdue-internal-notification'',''reservation-cancellation-internal-notification'')andrecipient_kind=''internal''');
SET @booking_0018_matched_checks = (
  SELECT COUNT(*)
  FROM carlinacms_0018_checks AS actual
  JOIN carlinacms_0018_expected_checks AS expected
    ON expected.constraint_name = actual.constraint_name
   AND expected.variant_hash = CONVERT(SHA2(actual.normalized_clause, 256) USING ascii) COLLATE ascii_bin
   AND expected.normalized_clause = actual.normalized_clause
);
SET @booking_0021_scheduled_column_signature = (
  SELECT GROUP_CONCAT(CONCAT(column_name, '=', ordinal_position, ':',
    CASE WHEN LOWER(data_type) = 'int' AND LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned' ELSE LOWER(column_type) END,
    ':', is_nullable, ':',
    CASE WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>'
      WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
      ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END,
    ':', CASE WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin'
      WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin' THEN 'utf8mb4:utf8mb4_bin'
      WHEN collation_name IS NULL OR (LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()))) THEN '<DEFAULT>'
      ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, ''))) END
  ) ORDER BY ordinal_position SEPARATOR '|')
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches'
);
DROP TEMPORARY TABLE IF EXISTS carlinacms_0021_scheduled_checks;
CREATE TEMPORARY TABLE carlinacms_0021_scheduled_checks (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (constraint_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0021_scheduled_checks (constraint_name, normalized_clause)
SELECT CONVERT(cc.constraint_name USING ascii) COLLATE ascii_bin,
  CONVERT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
    CONVERT(cc.check_clause USING ascii) COLLATE ascii_bin,
    _ascii'`' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(92 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_utf8mb4' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_latin1' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii'_ascii' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    _ascii' ' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(10 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(13 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
    CHAR(9 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin) USING ascii) COLLATE ascii_bin
FROM information_schema.check_constraints AS cc
JOIN information_schema.table_constraints AS tc
  ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name
 AND tc.constraint_type = 'CHECK'
WHERE tc.constraint_schema = DATABASE() AND tc.table_name = 'booking_scheduled_mail_dispatches';
DROP TEMPORARY TABLE IF EXISTS carlinacms_0021_scheduled_expected_checks;
CREATE TEMPORARY TABLE carlinacms_0021_scheduled_expected_checks (
  constraint_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  variant_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  normalized_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (constraint_name, variant_hash)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0021_scheduled_expected_checks (constraint_name, variant_hash, normalized_clause) VALUES
  ('booking_scheduled_mail_dispatches_acceptance_ck', SHA2('(((dispatch_state=''accepted'')and(accepted_atisnotnull))or((dispatch_statein(''queued'',''sending'',''suppressed'',''failed'',''uncertain''))and(accepted_atisnull)and(provider_message_referenceisnull)and(crm_recorded_atisnull)))', 256), '(((dispatch_state=''accepted'')and(accepted_atisnotnull))or((dispatch_statein(''queued'',''sending'',''suppressed'',''failed'',''uncertain''))and(accepted_atisnull)and(provider_message_referenceisnull)and(crm_recorded_atisnull)))'),
  ('booking_scheduled_mail_dispatches_acceptance_ck', SHA2('dispatch_state=''accepted''andaccepted_atisnotnullordispatch_statein(''queued'',''sending'',''suppressed'',''failed'',''uncertain'')andaccepted_atisnullandprovider_message_referenceisnullandcrm_recorded_atisnull', 256), 'dispatch_state=''accepted''andaccepted_atisnotnullordispatch_statein(''queued'',''sending'',''suppressed'',''failed'',''uncertain'')andaccepted_atisnullandprovider_message_referenceisnullandcrm_recorded_atisnull'),
  ('booking_scheduled_mail_dispatches_correlation_id_ck', SHA2('correlation_idregexp''^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$''', 256), 'correlation_idregexp''^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'''),
  ('booking_scheduled_mail_dispatches_correlation_id_ck', SHA2('regexp_like(correlation_id,''^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'')', 256), 'regexp_like(correlation_id,''^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$'')'),
  ('booking_scheduled_mail_dispatches_crm_recorded_ck', SHA2('((crm_recorded_atisnull)or(dispatch_state=''accepted''))', 256), '((crm_recorded_atisnull)or(dispatch_state=''accepted''))'),
  ('booking_scheduled_mail_dispatches_crm_recorded_ck', SHA2('crm_recorded_atisnullordispatch_state=''accepted''', 256), 'crm_recorded_atisnullordispatch_state=''accepted'''),
  ('booking_scheduled_mail_dispatches_deduplication_key_ck', SHA2('deduplication_keyregexp''^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$''', 256), 'deduplication_keyregexp''^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$'''),
  ('booking_scheduled_mail_dispatches_deduplication_key_ck', SHA2('regexp_like(deduplication_key,''^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$'')', 256), 'regexp_like(deduplication_key,''^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$'')'),
  ('booking_scheduled_mail_dispatches_failure_code_ck', SHA2('((failure_codeisnull)or(failure_codein(''retryable'',''permanent'',''uncertain'')))', 256), '((failure_codeisnull)or(failure_codein(''retryable'',''permanent'',''uncertain'')))'),
  ('booking_scheduled_mail_dispatches_failure_code_ck', SHA2('failure_codeisnullorfailure_codein(''retryable'',''permanent'',''uncertain'')', 256), 'failure_codeisnullorfailure_codein(''retryable'',''permanent'',''uncertain'')'),
  ('booking_scheduled_mail_dispatches_id_uuid_ck', SHA2('idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$''', 256), 'idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'''),
  ('booking_scheduled_mail_dispatches_id_uuid_ck', SHA2('regexp_like(id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')', 256), 'regexp_like(id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')'),
  ('booking_scheduled_mail_dispatches_locale_ck', SHA2('localeregexp''^[A-Za-z][A-Za-z0-9-]{0,34}$''', 256), 'localeregexp''^[A-Za-z][A-Za-z0-9-]{0,34}$'''),
  ('booking_scheduled_mail_dispatches_locale_ck', SHA2('regexp_like(locale,''^[A-Za-z][A-Za-z0-9-]{0,34}$'')', 256), 'regexp_like(locale,''^[A-Za-z][A-Za-z0-9-]{0,34}$'')'),
  ('booking_scheduled_mail_dispatches_message_id_ck', SHA2('message_idregexp''^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$''', 256), 'message_idregexp''^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$'''),
  ('booking_scheduled_mail_dispatches_message_id_ck', SHA2('regexp_like(message_id,''^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$'')', 256), 'regexp_like(message_id,''^<[A-Za-z0-9][A-Za-z0-9.!#$%&''*+/=?^_{}|~-]{0,63}@[A-Za-z0-9.-]{1,191}>$'')'),
  ('booking_scheduled_mail_dispatches_outbox_job_nonblank_ck', SHA2('(char_length(trim(outbox_job_id))>0)', 256), '(char_length(trim(outbox_job_id))>0)'),
  ('booking_scheduled_mail_dispatches_outbox_job_nonblank_ck', SHA2('char_length(trim(outbox_job_id))>0', 256), 'char_length(trim(outbox_job_id))>0'),
  ('booking_scheduled_mail_dispatches_party_nonblank_ck', SHA2('((party_idisnull)or(char_length(trim(party_id))>0))', 256), '((party_idisnull)or(char_length(trim(party_id))>0))'),
  ('booking_scheduled_mail_dispatches_party_nonblank_ck', SHA2('party_idisnullorchar_length(trim(party_id))>0', 256), 'party_idisnullorchar_length(trim(party_id))>0'),
  ('booking_scheduled_mail_dispatches_privacy_payload_ck', SHA2('(((privacy_statein(''active'',''restricted''))and(party_idisnotnull)and(recipientisnotnull)and(rendered_subjectisnotnull)and(rendered_textisnotnull)and(rendered_hashisnotnull)and(payload_redacted_atisnull))or((privacy_state=''anonymized'')and(party_idisnull)and(recipientisnull)and(rendered_subjectisnull)and(rendered_textisnull)and(rendered_hashisnull)and(provider_message_referenceisnull)and(payload_redacted_atisnotnull)))', 256), '(((privacy_statein(''active'',''restricted''))and(party_idisnotnull)and(recipientisnotnull)and(rendered_subjectisnotnull)and(rendered_textisnotnull)and(rendered_hashisnotnull)and(payload_redacted_atisnull))or((privacy_state=''anonymized'')and(party_idisnull)and(recipientisnull)and(rendered_subjectisnull)and(rendered_textisnull)and(rendered_hashisnull)and(provider_message_referenceisnull)and(payload_redacted_atisnotnull)))'),
  ('booking_scheduled_mail_dispatches_privacy_payload_ck', SHA2('privacy_statein(''active'',''restricted'')andparty_idisnotnullandrecipientisnotnullandrendered_subjectisnotnullandrendered_textisnotnullandrendered_hashisnotnullandpayload_redacted_atisnullorprivacy_state=''anonymized''andparty_idisnullandrecipientisnullandrendered_subjectisnullandrendered_textisnullandrendered_hashisnullandprovider_message_referenceisnullandpayload_redacted_atisnotnull', 256), 'privacy_statein(''active'',''restricted'')andparty_idisnotnullandrecipientisnotnullandrendered_subjectisnotnullandrendered_textisnotnullandrendered_hashisnotnullandpayload_redacted_atisnullorprivacy_state=''anonymized''andparty_idisnullandrecipientisnullandrendered_subjectisnullandrendered_textisnullandrendered_hashisnullandprovider_message_referenceisnullandpayload_redacted_atisnotnull'),
  ('booking_scheduled_mail_dispatches_privacy_state_ck', SHA2('(privacy_statein(''active'',''restricted'',''anonymized''))', 256), '(privacy_statein(''active'',''restricted'',''anonymized''))'),
  ('booking_scheduled_mail_dispatches_privacy_state_ck', SHA2('privacy_statein(''active'',''restricted'',''anonymized'')', 256), 'privacy_statein(''active'',''restricted'',''anonymized'')'),
  ('booking_scheduled_mail_dispatches_privacy_version_ck', SHA2('(privacy_version>=1)', 256), '(privacy_version>=1)'),
  ('booking_scheduled_mail_dispatches_privacy_version_ck', SHA2('privacy_version>=1', 256), 'privacy_version>=1'),
  ('booking_scheduled_mail_dispatches_provider_reference_ck', SHA2('((provider_message_referenceisnull)or((char_length(trim(provider_message_reference))between1and255)and(dispatch_state=''accepted'')))', 256), '((provider_message_referenceisnull)or((char_length(trim(provider_message_reference))between1and255)and(dispatch_state=''accepted'')))'),
  ('booking_scheduled_mail_dispatches_provider_reference_ck', SHA2('provider_message_referenceisnullorchar_length(trim(provider_message_reference))between1and255anddispatch_state=''accepted''', 256), 'provider_message_referenceisnullorchar_length(trim(provider_message_reference))between1and255anddispatch_state=''accepted'''),
  ('booking_scheduled_mail_dispatches_recipient_email_ck', SHA2('((recipientisnull)or(regexp_like(recipient,''^[^@]+@[^@]+[.][^@]+$'')and(char_length(trim(recipient))between3and320)))', 256), '((recipientisnull)or(regexp_like(recipient,''^[^@]+@[^@]+[.][^@]+$'')and(char_length(trim(recipient))between3and320)))'),
  ('booking_scheduled_mail_dispatches_recipient_email_ck', SHA2('recipientisnullorrecipientregexp''^[^@]+@[^@]+[.][^@]+$''andchar_length(trim(recipient))between3and320', 256), 'recipientisnullorrecipientregexp''^[^@]+@[^@]+[.][^@]+$''andchar_length(trim(recipient))between3and320'),
  ('booking_scheduled_mail_dispatches_recipient_kind_ck', SHA2('(recipient_kindin(''guest'',''internal''))', 256), '(recipient_kindin(''guest'',''internal''))'),
  ('booking_scheduled_mail_dispatches_recipient_kind_ck', SHA2('recipient_kindin(''guest'',''internal'')', 256), 'recipient_kindin(''guest'',''internal'')'),
  ('booking_scheduled_mail_dispatches_rendered_hash_ck', SHA2('((rendered_hashisnull)orregexp_like(rendered_hash,''^[0-9a-f]{64}$''))', 256), '((rendered_hashisnull)orregexp_like(rendered_hash,''^[0-9a-f]{64}$''))'),
  ('booking_scheduled_mail_dispatches_rendered_hash_ck', SHA2('rendered_hashisnullorrendered_hashregexp''^[0-9a-f]{64}$''', 256), 'rendered_hashisnullorrendered_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_scheduled_mail_dispatches_rendered_subject_size_ck', SHA2('((rendered_subjectisnull)or(length(cast(rendered_subjectascharcharsetutf8mb4))between1and255))', 256), '((rendered_subjectisnull)or(length(cast(rendered_subjectascharcharsetutf8mb4))between1and255))'),
  ('booking_scheduled_mail_dispatches_rendered_subject_size_ck', SHA2('rendered_subjectisnulloroctet_length(cast(rendered_subjectascharcharsetutf8mb4))between1and255', 256), 'rendered_subjectisnulloroctet_length(cast(rendered_subjectascharcharsetutf8mb4))between1and255'),
  ('booking_scheduled_mail_dispatches_rendered_text_size_ck', SHA2('((rendered_textisnull)or(length(cast(rendered_textascharcharsetutf8mb4))between1and65535))', 256), '((rendered_textisnull)or(length(cast(rendered_textascharcharsetutf8mb4))between1and65535))'),
  ('booking_scheduled_mail_dispatches_rendered_text_size_ck', SHA2('rendered_textisnulloroctet_length(cast(rendered_textascharcharsetutf8mb4))between1and65535', 256), 'rendered_textisnulloroctet_length(cast(rendered_textascharcharsetutf8mb4))between1and65535'),
  ('booking_scheduled_mail_dispatches_send_attempt_ck', SHA2('(((send_started_atisnull)and(send_attempt_idisnull))or((send_started_atisnotnull)and(send_attempt_idisnotnull)andregexp_like(send_attempt_id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')))', 256), '(((send_started_atisnull)and(send_attempt_idisnull))or((send_started_atisnotnull)and(send_attempt_idisnotnull)andregexp_like(send_attempt_id,''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'')))'),
  ('booking_scheduled_mail_dispatches_send_attempt_ck', SHA2('send_started_atisnullandsend_attempt_idisnullorsend_started_atisnotnullandsend_attempt_idisnotnullandsend_attempt_idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$''', 256), 'send_started_atisnullandsend_attempt_idisnullorsend_started_atisnotnullandsend_attempt_idisnotnullandsend_attempt_idregexp''^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'''),
  ('booking_scheduled_mail_dispatches_send_lifecycle_ck', SHA2('(((dispatch_state=''queued'')and(send_started_atisnull)and(send_attempt_idisnull)and((failure_codeisnull)or(failure_code=''retryable'')))or((dispatch_state=''suppressed'')and(failure_codeisnull))or((dispatch_state=''sending'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnull))or((dispatch_state=''accepted'')and(failure_codeisnull)and(((send_started_atisnull)and(send_attempt_idisnull))or((send_started_atisnotnull)and(send_attempt_idisnotnull))))or((dispatch_state=''failed'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnotnull)and(failure_code=''permanent''))or((dispatch_state=''uncertain'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnotnull)and(failure_code=''uncertain'')))', 256), '(((dispatch_state=''queued'')and(send_started_atisnull)and(send_attempt_idisnull)and((failure_codeisnull)or(failure_code=''retryable'')))or((dispatch_state=''suppressed'')and(failure_codeisnull))or((dispatch_state=''sending'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnull))or((dispatch_state=''accepted'')and(failure_codeisnull)and(((send_started_atisnull)and(send_attempt_idisnull))or((send_started_atisnotnull)and(send_attempt_idisnotnull))))or((dispatch_state=''failed'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnotnull)and(failure_code=''permanent''))or((dispatch_state=''uncertain'')and(send_started_atisnotnull)and(send_attempt_idisnotnull)and(failure_codeisnotnull)and(failure_code=''uncertain'')))'),
  ('booking_scheduled_mail_dispatches_send_lifecycle_ck', SHA2('dispatch_state=''queued''andsend_started_atisnullandsend_attempt_idisnulland(failure_codeisnullorfailure_code=''retryable'')ordispatch_state=''suppressed''andfailure_codeisnullordispatch_state=''sending''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnullordispatch_state=''accepted''andfailure_codeisnulland(send_started_atisnullandsend_attempt_idisnullorsend_started_atisnotnullandsend_attempt_idisnotnull)ordispatch_state=''failed''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnotnullandfailure_code=''permanent''ordispatch_state=''uncertain''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnotnullandfailure_code=''uncertain''', 256), 'dispatch_state=''queued''andsend_started_atisnullandsend_attempt_idisnulland(failure_codeisnullorfailure_code=''retryable'')ordispatch_state=''suppressed''andfailure_codeisnullordispatch_state=''sending''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnullordispatch_state=''accepted''andfailure_codeisnulland(send_started_atisnullandsend_attempt_idisnullorsend_started_atisnotnullandsend_attempt_idisnotnull)ordispatch_state=''failed''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnotnullandfailure_code=''permanent''ordispatch_state=''uncertain''andsend_started_atisnotnullandsend_attempt_idisnotnullandfailure_codeisnotnullandfailure_code=''uncertain'''),
  ('booking_scheduled_mail_dispatches_state_ck', SHA2('(dispatch_statein(''queued'',''sending'',''accepted'',''suppressed'',''failed'',''uncertain''))', 256), '(dispatch_statein(''queued'',''sending'',''accepted'',''suppressed'',''failed'',''uncertain''))'),
  ('booking_scheduled_mail_dispatches_state_ck', SHA2('dispatch_statein(''queued'',''sending'',''accepted'',''suppressed'',''failed'',''uncertain'')', 256), 'dispatch_statein(''queued'',''sending'',''accepted'',''suppressed'',''failed'',''uncertain'')'),
  ('booking_scheduled_mail_dispatches_template_hash_ck', SHA2('regexp_like(template_hash,''^[0-9a-f]{64}$'')', 256), 'regexp_like(template_hash,''^[0-9a-f]{64}$'')'),
  ('booking_scheduled_mail_dispatches_template_hash_ck', SHA2('template_hashregexp''^[0-9a-f]{64}$''', 256), 'template_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_scheduled_mail_dispatches_template_id_ck', SHA2('regexp_like(template_id,''^[a-z][a-z0-9._-]{0,127}$'')', 256), 'regexp_like(template_id,''^[a-z][a-z0-9._-]{0,127}$'')'),
  ('booking_scheduled_mail_dispatches_template_id_ck', SHA2('template_idregexp''^[a-z][a-z0-9._-]{0,127}$''', 256), 'template_idregexp''^[a-z][a-z0-9._-]{0,127}$'''),
  ('booking_scheduled_mail_dispatches_template_version_ck', SHA2('(template_version>=1)', 256), '(template_version>=1)'),
  ('booking_scheduled_mail_dispatches_template_version_ck', SHA2('template_version>=1', 256), 'template_version>=1'),
  ('booking_scheduled_mail_dispatches_topic_ck', SHA2('(topicin(''payment-reminder'',''payment-overdue-internal-notification'',''arrival-instructions''))', 256), '(topicin(''payment-reminder'',''payment-overdue-internal-notification'',''arrival-instructions''))'),
  ('booking_scheduled_mail_dispatches_topic_ck', SHA2('topicin(''payment-reminder'',''payment-overdue-internal-notification'',''arrival-instructions'')', 256), 'topicin(''payment-reminder'',''payment-overdue-internal-notification'',''arrival-instructions'')'),
  ('booking_scheduled_mail_dispatches_topic_recipient_kind_ck', SHA2('(((topicin(''payment-reminder'',''arrival-instructions''))and(recipient_kind=''guest''))or((topic=''payment-overdue-internal-notification'')and(recipient_kind=''internal'')))', 256), '(((topicin(''payment-reminder'',''arrival-instructions''))and(recipient_kind=''guest''))or((topic=''payment-overdue-internal-notification'')and(recipient_kind=''internal'')))'),
  ('booking_scheduled_mail_dispatches_topic_recipient_kind_ck', SHA2('topicin(''payment-reminder'',''arrival-instructions'')andrecipient_kind=''guest''ortopic=''payment-overdue-internal-notification''andrecipient_kind=''internal''', 256), 'topicin(''payment-reminder'',''arrival-instructions'')andrecipient_kind=''guest''ortopic=''payment-overdue-internal-notification''andrecipient_kind=''internal'''),
  ('booking_scheduled_mail_dispatches_basis_linkage_ck', SHA2('(((basis=''payment'')and(reservation_idisnull)and(payment_schedule_idisnotnull)and(payment_schedule_item_idisnotnull)and(payment_hold_idisnotnull)and(topicin(''payment-reminder'',''payment-overdue-internal-notification'')))or((basis=''arrival'')and(reservation_idisnotnull)and(payment_schedule_idisnull)and(payment_schedule_item_idisnull)and(payment_hold_idisnull)and(topic=''arrival-instructions'')))', 256), '(((basis=''payment'')and(reservation_idisnull)and(payment_schedule_idisnotnull)and(payment_schedule_item_idisnotnull)and(payment_hold_idisnotnull)and(topicin(''payment-reminder'',''payment-overdue-internal-notification'')))or((basis=''arrival'')and(reservation_idisnotnull)and(payment_schedule_idisnull)and(payment_schedule_item_idisnull)and(payment_hold_idisnull)and(topic=''arrival-instructions'')))'),
  ('booking_scheduled_mail_dispatches_basis_linkage_ck', SHA2('basis=''payment''andreservation_idisnullandpayment_schedule_idisnotnullandpayment_schedule_item_idisnotnullandpayment_hold_idisnotnullandtopicin(''payment-reminder'',''payment-overdue-internal-notification'')orbasis=''arrival''andreservation_idisnotnullandpayment_schedule_idisnullandpayment_schedule_item_idisnullandpayment_hold_idisnullandtopic=''arrival-instructions''', 256), 'basis=''payment''andreservation_idisnullandpayment_schedule_idisnotnullandpayment_schedule_item_idisnotnullandpayment_hold_idisnotnullandtopicin(''payment-reminder'',''payment-overdue-internal-notification'')orbasis=''arrival''andreservation_idisnotnullandpayment_schedule_idisnullandpayment_schedule_item_idisnullandpayment_hold_idisnullandtopic=''arrival-instructions'''),
  ('booking_scheduled_mail_dispatches_basis_ck', SHA2('(basisin(''payment'',''arrival''))', 256), '(basisin(''payment'',''arrival''))'),
  ('booking_scheduled_mail_dispatches_basis_ck', SHA2('basisin(''payment'',''arrival'')', 256), 'basisin(''payment'',''arrival'')'),
  ('booking_scheduled_mail_dispatches_reservation_nonblank_ck', SHA2('((reservation_idisnull)or(char_length(trim(reservation_id))>0))', 256), '((reservation_idisnull)or(char_length(trim(reservation_id))>0))'),
  ('booking_scheduled_mail_dispatches_reservation_nonblank_ck', SHA2('reservation_idisnullorchar_length(trim(reservation_id))>0', 256), 'reservation_idisnullorchar_length(trim(reservation_id))>0'),
  ('booking_scheduled_mail_dispatches_source_hash_ck', SHA2('regexp_like(source_hash,''^[0-9a-f]{64}$'')', 256), 'regexp_like(source_hash,''^[0-9a-f]{64}$'')'),
  ('booking_scheduled_mail_dispatches_policy_hash_ck', SHA2('regexp_like(policy_hash,''^[0-9a-f]{64}$'')', 256), 'regexp_like(policy_hash,''^[0-9a-f]{64}$'')'),
  ('booking_scheduled_mail_dispatches_source_hash_ck', SHA2('source_hashregexp''^[0-9a-f]{64}$''', 256), 'source_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_scheduled_mail_dispatches_policy_hash_ck', SHA2('policy_hashregexp''^[0-9a-f]{64}$''', 256), 'policy_hashregexp''^[0-9a-f]{64}$'''),
  ('booking_scheduled_mail_dispatches_policy_version_ck', SHA2('(policy_version>=1)', 256), '(policy_version>=1)'),
  ('booking_scheduled_mail_dispatches_policy_version_ck', SHA2('policy_version>=1', 256), 'policy_version>=1'),
  ('booking_scheduled_mail_dispatches_timestamp_domain_ck', SHA2('((created_at>=''1000-01-0100:00:00.000000'')and(created_at<=''9999-12-3123:59:59.999999'')and(retention_expires_at>=''1000-01-0100:00:00.000000'')and(retention_expires_at<=''9999-12-3123:59:59.999999'')and(available_at>=''1000-01-0100:00:00.000000'')and(available_at<=''9999-12-3123:59:59.999999'')and(eligible_until>=''1000-01-0100:00:00.000000'')and(eligible_until<=''9999-12-3123:59:59.999999'')and((send_started_atisnull)or((send_started_at>=''1000-01-0100:00:00.000000'')and(send_started_at<=''9999-12-3123:59:59.999999'')))and((accepted_atisnull)or((accepted_at>=''1000-01-0100:00:00.000000'')and(accepted_at<=''9999-12-3123:59:59.999999'')))and((crm_recorded_atisnull)or((crm_recorded_at>=''1000-01-0100:00:00.000000'')and(crm_recorded_at<=''9999-12-3123:59:59.999999'')))and((payload_redacted_atisnull)or((payload_redacted_at>=''1000-01-0100:00:00.000000'')and(payload_redacted_at<=''9999-12-3123:59:59.999999''))))', 256), '((created_at>=''1000-01-0100:00:00.000000'')and(created_at<=''9999-12-3123:59:59.999999'')and(retention_expires_at>=''1000-01-0100:00:00.000000'')and(retention_expires_at<=''9999-12-3123:59:59.999999'')and(available_at>=''1000-01-0100:00:00.000000'')and(available_at<=''9999-12-3123:59:59.999999'')and(eligible_until>=''1000-01-0100:00:00.000000'')and(eligible_until<=''9999-12-3123:59:59.999999'')and((send_started_atisnull)or((send_started_at>=''1000-01-0100:00:00.000000'')and(send_started_at<=''9999-12-3123:59:59.999999'')))and((accepted_atisnull)or((accepted_at>=''1000-01-0100:00:00.000000'')and(accepted_at<=''9999-12-3123:59:59.999999'')))and((crm_recorded_atisnull)or((crm_recorded_at>=''1000-01-0100:00:00.000000'')and(crm_recorded_at<=''9999-12-3123:59:59.999999'')))and((payload_redacted_atisnull)or((payload_redacted_at>=''1000-01-0100:00:00.000000'')and(payload_redacted_at<=''9999-12-3123:59:59.999999''))))'),
  ('booking_scheduled_mail_dispatches_timestamp_domain_ck', SHA2('created_at>=''1000-01-0100:00:00.000000''andcreated_at<=''9999-12-3123:59:59.999999''andretention_expires_at>=''1000-01-0100:00:00.000000''andretention_expires_at<=''9999-12-3123:59:59.999999''andavailable_at>=''1000-01-0100:00:00.000000''andavailable_at<=''9999-12-3123:59:59.999999''andeligible_until>=''1000-01-0100:00:00.000000''andeligible_until<=''9999-12-3123:59:59.999999''and(send_started_atisnullorsend_started_at>=''1000-01-0100:00:00.000000''andsend_started_at<=''9999-12-3123:59:59.999999'')and(accepted_atisnulloraccepted_at>=''1000-01-0100:00:00.000000''andaccepted_at<=''9999-12-3123:59:59.999999'')and(crm_recorded_atisnullorcrm_recorded_at>=''1000-01-0100:00:00.000000''andcrm_recorded_at<=''9999-12-3123:59:59.999999'')and(payload_redacted_atisnullorpayload_redacted_at>=''1000-01-0100:00:00.000000''andpayload_redacted_at<=''9999-12-3123:59:59.999999'')', 256), 'created_at>=''1000-01-0100:00:00.000000''andcreated_at<=''9999-12-3123:59:59.999999''andretention_expires_at>=''1000-01-0100:00:00.000000''andretention_expires_at<=''9999-12-3123:59:59.999999''andavailable_at>=''1000-01-0100:00:00.000000''andavailable_at<=''9999-12-3123:59:59.999999''andeligible_until>=''1000-01-0100:00:00.000000''andeligible_until<=''9999-12-3123:59:59.999999''and(send_started_atisnullorsend_started_at>=''1000-01-0100:00:00.000000''andsend_started_at<=''9999-12-3123:59:59.999999'')and(accepted_atisnulloraccepted_at>=''1000-01-0100:00:00.000000''andaccepted_at<=''9999-12-3123:59:59.999999'')and(crm_recorded_atisnullorcrm_recorded_at>=''1000-01-0100:00:00.000000''andcrm_recorded_at<=''9999-12-3123:59:59.999999'')and(payload_redacted_atisnullorpayload_redacted_at>=''1000-01-0100:00:00.000000''andpayload_redacted_at<=''9999-12-3123:59:59.999999'')'),
  ('booking_scheduled_mail_dispatches_timestamp_order_ck', SHA2('((created_at<=available_at)and(available_at<eligible_until)and(eligible_until<=retention_expires_at)and((send_started_atisnull)or((send_started_at>=created_at)and(send_started_at<retention_expires_at)))and((accepted_atisnull)or((accepted_at>=created_at)and((send_started_atisnull)or(accepted_at>=send_started_at))))and((crm_recorded_atisnull)or((accepted_atisnotnull)and(crm_recorded_at>=accepted_at)))and((payload_redacted_atisnull)or(payload_redacted_at>=created_at)))', 256), '((created_at<=available_at)and(available_at<eligible_until)and(eligible_until<=retention_expires_at)and((send_started_atisnull)or((send_started_at>=created_at)and(send_started_at<retention_expires_at)))and((accepted_atisnull)or((accepted_at>=created_at)and((send_started_atisnull)or(accepted_at>=send_started_at))))and((crm_recorded_atisnull)or((accepted_atisnotnull)and(crm_recorded_at>=accepted_at)))and((payload_redacted_atisnull)or(payload_redacted_at>=created_at)))'),
  ('booking_scheduled_mail_dispatches_timestamp_order_ck', SHA2('created_at<=available_atandavailable_at<eligible_untilandeligible_until<=retention_expires_atand(send_started_atisnullorsend_started_at>=created_atandsend_started_at<retention_expires_at)and(accepted_atisnulloraccepted_at>=created_atand(send_started_atisnulloraccepted_at>=send_started_at))and(crm_recorded_atisnulloraccepted_atisnotnullandcrm_recorded_at>=accepted_at)and(payload_redacted_atisnullorpayload_redacted_at>=created_at)', 256), 'created_at<=available_atandavailable_at<eligible_untilandeligible_until<=retention_expires_atand(send_started_atisnullorsend_started_at>=created_atandsend_started_at<retention_expires_at)and(accepted_atisnulloraccepted_at>=created_atand(send_started_atisnulloraccepted_at>=send_started_at))and(crm_recorded_atisnulloraccepted_atisnotnullandcrm_recorded_at>=accepted_at)and(payload_redacted_atisnullorpayload_redacted_at>=created_at)');
SET @booking_0021_scheduled_matched_checks = (
  SELECT COUNT(*) FROM carlinacms_0021_scheduled_checks AS actual
  JOIN carlinacms_0021_scheduled_expected_checks AS expected
    ON expected.constraint_name = actual.constraint_name
   AND expected.variant_hash = CONVERT(SHA2(actual.normalized_clause, 256) USING ascii) COLLATE ascii_bin
   AND expected.normalized_clause = actual.normalized_clause
);
SET @booking_0021_scheduled_schema_ok = (
  SELECT IF(
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND UPPER(engine) = 'INNODB') = 1
    AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches') = 40
    AND CONVERT(@booking_0021_scheduled_column_signature USING ascii) COLLATE ascii_bin = _ascii'id=1:char(36):NO:<NULL>:ascii:ascii_bin|party_id=2:varchar(120):YES:<NULL>:utf8mb4:utf8mb4_bin|topic=3:varchar(48):NO:<NULL>:ascii:ascii_bin|recipient_kind=4:varchar(16):NO:<NULL>:ascii:ascii_bin|recipient=5:varchar(320):YES:<NULL>:ascii:ascii_bin|locale=6:varchar(35):NO:<NULL>:ascii:ascii_bin|template_id=7:varchar(128):NO:<NULL>:ascii:ascii_bin|template_version=8:int unsigned:NO:<NULL>:<DEFAULT>|template_hash=9:char(64):NO:<NULL>:ascii:ascii_bin|rendered_subject=10:varchar(255):YES:<NULL>:utf8mb4:utf8mb4_bin|rendered_text=11:text:YES:<NULL>:utf8mb4:utf8mb4_bin|rendered_hash=12:char(64):YES:<NULL>:ascii:ascii_bin|message_id=13:varchar(255):NO:<NULL>:ascii:ascii_bin|deduplication_key=14:varchar(191):NO:<NULL>:ascii:ascii_bin|correlation_id=15:varchar(120):NO:<NULL>:ascii:ascii_bin|outbox_job_id=16:varchar(36):NO:<NULL>:<DEFAULT>|dispatch_state=17:varchar(16):NO:queued:ascii:ascii_bin|send_started_at=18:datetime(6):YES:<NULL>:<DEFAULT>|send_attempt_id=19:char(36):YES:<NULL>:ascii:ascii_bin|failure_code=20:varchar(32):YES:<NULL>:ascii:ascii_bin|accepted_at=21:datetime(6):YES:<NULL>:<DEFAULT>|provider_message_reference=22:varchar(255):YES:<NULL>:utf8mb4:utf8mb4_bin|crm_recorded_at=23:datetime(6):YES:<NULL>:<DEFAULT>|privacy_state=24:varchar(16):NO:active:ascii:ascii_bin|privacy_version=25:int unsigned:NO:1:<DEFAULT>|retention_expires_at=26:datetime(6):NO:<NULL>:<DEFAULT>|payload_redacted_at=27:datetime(6):YES:<NULL>:<DEFAULT>|created_at=28:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>|basis=29:varchar(16):NO:<NULL>:ascii:ascii_bin|resource_id=30:varchar(120):NO:<NULL>:<DEFAULT>|intake_id=31:varchar(120):NO:<NULL>:<DEFAULT>|reservation_id=32:varchar(120):YES:<NULL>:<DEFAULT>|payment_schedule_id=33:varchar(120):YES:<NULL>:<DEFAULT>|payment_schedule_item_id=34:varchar(120):YES:<NULL>:<DEFAULT>|payment_hold_id=35:varchar(120):YES:<NULL>:<DEFAULT>|source_hash=36:char(64):NO:<NULL>:ascii:ascii_bin|policy_version=37:int unsigned:NO:<NULL>:<DEFAULT>|policy_hash=38:char(64):NO:<NULL>:ascii:ascii_bin|available_at=39:datetime(6):NO:<NULL>:<DEFAULT>|eligible_until=40:datetime(6):NO:<NULL>:<DEFAULT>' COLLATE ascii_bin
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'PRIMARY') = '0:id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_item_topic_uq') = '0:payment_schedule_item_id,0:topic'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_reservation_topic_uq') = '0:reservation_id,0:topic'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_deduplication_unique') = '0:deduplication_key'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_outbox_job_unique') = '0:outbox_job_id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_message_id_unique') = '0:message_id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_resource_fk_idx') = '1:resource_id,1:id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_intake_privacy_idx') = '1:intake_id,1:privacy_state,1:created_at,1:id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_payment_schedule_fk_idx') = '1:payment_schedule_id,1:id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_payment_hold_fk_idx') = '1:payment_hold_id,1:id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_due_state_idx') = '1:dispatch_state,1:available_at,1:eligible_until,1:id'
    AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND index_name = 'booking_scheduled_mail_dispatches_retention_idx') = '1:retention_expires_at,1:payload_redacted_at,1:id'
    AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches') = 25
    AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND constraint_name = 'booking_scheduled_mail_dispatches_resource_fk' AND column_name = 'resource_id' AND referenced_table_name = 'booking_resources' AND referenced_column_name = 'id') = 1
    AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND constraint_name = 'booking_scheduled_mail_dispatches_intake_fk' AND column_name = 'intake_id' AND referenced_table_name = 'booking_reservation_intakes' AND referenced_column_name = 'id') = 1
    AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND constraint_name = 'booking_scheduled_mail_dispatches_reservation_fk' AND column_name = 'reservation_id' AND referenced_table_name = 'booking_reservations' AND referenced_column_name = 'id') = 1
    AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND constraint_name = 'booking_scheduled_mail_dispatches_payment_schedule_fk' AND column_name = 'payment_schedule_id' AND referenced_table_name = 'booking_payment_schedules' AND referenced_column_name = 'id') = 1
    AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND constraint_name = 'booking_scheduled_mail_dispatches_payment_item_fk' AND column_name = 'payment_schedule_item_id' AND referenced_table_name = 'booking_payment_schedule_items' AND referenced_column_name = 'id') = 1
    AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND constraint_name = 'booking_scheduled_mail_dispatches_payment_hold_fk' AND column_name = 'payment_hold_id' AND referenced_table_name = 'booking_payment_holds' AND referenced_column_name = 'id') = 1
    AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND constraint_name = 'booking_scheduled_mail_dispatches_outbox_job_fk' AND column_name = 'outbox_job_id' AND referenced_table_name = 'durable_outbox_jobs' AND referenced_column_name = 'id') = 1
    AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND delete_rule = 'RESTRICT' AND update_rule = 'RESTRICT') = 7
    AND @booking_0021_scheduled_matched_checks = 35
    AND (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_scheduled_mail_dispatches' AND constraint_type = 'CHECK') = 35
    AND (SELECT COUNT(*) FROM booking_scheduled_mail_dispatches WHERE CASE WHEN
      ((basis = 'payment' AND reservation_id IS NULL AND payment_schedule_id IS NOT NULL AND payment_schedule_item_id IS NOT NULL AND payment_hold_id IS NOT NULL AND topic IN ('payment-reminder', 'payment-overdue-internal-notification')) OR (basis = 'arrival' AND reservation_id IS NOT NULL AND payment_schedule_id IS NULL AND payment_schedule_item_id IS NULL AND payment_hold_id IS NULL AND topic = 'arrival-instructions'))
      AND ((topic IN ('payment-reminder', 'arrival-instructions') AND recipient_kind = 'guest') OR (topic = 'payment-overdue-internal-notification' AND recipient_kind = 'internal'))
      AND ((dispatch_state = 'queued' AND accepted_at IS NULL AND send_started_at IS NULL AND send_attempt_id IS NULL AND (failure_code IS NULL OR failure_code = 'retryable')) OR (dispatch_state = 'suppressed' AND failure_code IS NULL) OR (dispatch_state = 'sending' AND send_started_at IS NOT NULL AND send_attempt_id IS NOT NULL AND failure_code IS NULL) OR (dispatch_state = 'accepted' AND accepted_at IS NOT NULL AND failure_code IS NULL) OR (dispatch_state = 'failed' AND accepted_at IS NULL AND send_started_at IS NOT NULL AND send_attempt_id IS NOT NULL AND failure_code = 'permanent') OR (dispatch_state = 'uncertain' AND accepted_at IS NULL AND send_started_at IS NOT NULL AND send_attempt_id IS NOT NULL AND failure_code = 'uncertain'))
      AND ((privacy_state IN ('active', 'restricted') AND party_id IS NOT NULL AND recipient IS NOT NULL AND rendered_subject IS NOT NULL AND rendered_text IS NOT NULL AND rendered_hash IS NOT NULL AND payload_redacted_at IS NULL) OR (privacy_state = 'anonymized' AND party_id IS NULL AND recipient IS NULL AND rendered_subject IS NULL AND rendered_text IS NULL AND rendered_hash IS NULL AND provider_message_reference IS NULL AND payload_redacted_at IS NOT NULL))
      AND created_at <= available_at AND available_at < eligible_until AND eligible_until <= retention_expires_at
      AND template_version >= 1 AND privacy_version >= 1 AND policy_version >= 1
      AND source_hash REGEXP '^[0-9a-f]{64}$' AND policy_hash REGEXP '^[0-9a-f]{64}$'
      THEN 0 ELSE 1 END = 1) = 0,
    1, 0
  )
);


/* Prove the retained policy columns, indexes, FKs, and exact named CHECK. */
SET @booking_0021_policy_columns = (
  SELECT GROUP_CONCAT(CONCAT(
    actual.column_name, '=', actual.ordinal_position, ':',
    CASE
      WHEN actual.column_name = 'snapshot' AND LOWER(actual.data_type) IN ('json', 'longtext')
        THEN 'json'
      ELSE LOWER(REPLACE(actual.column_type, 'int(10)', 'int'))
    END, ':', actual.is_nullable, ':',
    CASE
      WHEN actual.column_default IS NULL
        OR UPPER(TRIM(CAST(actual.column_default AS CHAR))) = 'NULL' THEN '<NULL>'
      ELSE LOWER(REPLACE(REPLACE(CAST(actual.column_default AS CHAR), CHAR(39), ''), ' ', ''))
    END, ':',
    CASE
      WHEN actual.column_name = 'snapshot' THEN '<JSON>'
      WHEN actual.character_set_name IS NULL THEN '<NULL>'
      WHEN LOWER(actual.character_set_name) = 'ascii'
        AND LOWER(actual.collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin'
      WHEN LOWER(actual.character_set_name) = LOWER(schema_info.default_character_set_name)
        AND LOWER(actual.collation_name) = LOWER(schema_info.default_collation_name) THEN '<DEFAULT>'
      ELSE CONCAT(LOWER(actual.character_set_name), ':', LOWER(actual.collation_name))
    END
  ) ORDER BY actual.ordinal_position SEPARATOR '|')
  FROM information_schema.columns AS actual
  JOIN information_schema.schemata AS schema_info
    ON schema_info.schema_name = DATABASE()
  WHERE actual.table_schema = DATABASE()
    AND actual.table_name = 'booking_reservation_policies'
);
SET @booking_0021_policy_columns_ok = (
  (SELECT COUNT(*) FROM information_schema.tables
    WHERE table_schema = DATABASE()
      AND table_name = 'booking_reservation_policies'
      AND UPPER(engine) = 'INNODB') = 1
  AND (SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'booking_reservation_policies') = 14
  AND @booking_0021_policy_columns =
    'id=1:varchar(36):NO:<NULL>:<DEFAULT>|resource_id=2:varchar(36):NO:<NULL>:<DEFAULT>|label=3:varchar(255):NO:<NULL>:<DEFAULT>|state=4:varchar(16):NO:draft:ascii:ascii_bin|active_resource_id=5:varchar(36):YES:<NULL>:<DEFAULT>|policy_version=6:int unsigned:NO:1:<NULL>|snapshot_version=7:varchar(64):NO:<NULL>:ascii:ascii_bin|snapshot_hash=8:varchar(64):NO:<NULL>:ascii:ascii_bin|snapshot=9:json:NO:<NULL>:<JSON>|lock_version=10:int unsigned:NO:1:<NULL>|created_at=11:datetime(6):NO:current_timestamp(6):<NULL>|updated_at=12:datetime(6):NO:current_timestamp(6):<NULL>|published_at=13:datetime(6):YES:<NULL>:<NULL>|retired_at=14:datetime(6):YES:<NULL>:<NULL>'
);
SET @booking_0021_policy_indexes = (
  SELECT GROUP_CONCAT(CONCAT(
    actual.index_name, '=', actual.non_unique, ':', actual.seq_in_index, ':', actual.column_name
  ) ORDER BY CONVERT(actual.index_name USING ascii) COLLATE ascii_bin, actual.seq_in_index SEPARATOR '|')
  FROM information_schema.statistics AS actual
  WHERE actual.table_schema = DATABASE()
    AND actual.table_name = 'booking_reservation_policies'
    AND actual.sub_part IS NULL
    AND UPPER(actual.index_type) = 'BTREE'
);
SET @booking_0021_policy_indexes_ok = (
  (SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'booking_reservation_policies') = 12
  AND @booking_0021_policy_indexes =
    'PRIMARY=0:1:id|booking_reservation_policies_active_resource_unique=0:1:active_resource_id|booking_reservation_policies_resource_evidence_unique=0:1:resource_id|booking_reservation_policies_resource_evidence_unique=0:2:id|booking_reservation_policies_resource_evidence_unique=0:3:policy_version|booking_reservation_policies_resource_evidence_unique=0:4:snapshot_hash|booking_reservation_policies_resource_id_unique=0:1:resource_id|booking_reservation_policies_resource_id_unique=0:2:id|booking_reservation_policies_resource_state_updated_idx=1:1:resource_id|booking_reservation_policies_resource_state_updated_idx=1:2:state|booking_reservation_policies_resource_state_updated_idx=1:3:updated_at|booking_reservation_policies_resource_state_updated_idx=1:4:id'
);
SET @booking_0021_policy_foreign_keys = (
  SELECT GROUP_CONCAT(CONCAT(
    actual.constraint_name, '=', actual.ordinal_position, ':', actual.column_name,
    '->', actual.referenced_table_schema, '.', actual.referenced_table_name, '.',
    actual.referenced_column_name, ':', referential.delete_rule, ':', referential.update_rule
  ) ORDER BY CONVERT(actual.constraint_name USING ascii) COLLATE ascii_bin, actual.ordinal_position SEPARATOR '|')
  FROM information_schema.key_column_usage AS actual
  JOIN information_schema.referential_constraints AS referential
    ON referential.constraint_schema = actual.constraint_schema
   AND referential.constraint_name = actual.constraint_name
   AND referential.table_name = actual.table_name
  WHERE actual.constraint_schema = DATABASE()
    AND actual.table_name = 'booking_reservation_policies'
    AND actual.referenced_table_name IS NOT NULL
);
SET @booking_0021_policy_foreign_keys_ok = (
  (SELECT COUNT(*) FROM information_schema.key_column_usage
    WHERE constraint_schema = DATABASE()
      AND table_name = 'booking_reservation_policies'
      AND referenced_table_name IS NOT NULL) = 2
  AND @booking_0021_policy_foreign_keys = CONCAT(
    'booking_reservation_policies_active_resource_fk=1:active_resource_id->',
    DATABASE(), '.booking_resources.id:RESTRICT:RESTRICT|',
    'booking_reservation_policies_resource_fk=1:resource_id->',
    DATABASE(), '.booking_resources.id:RESTRICT:RESTRICT'
  )
);
SET @booking_0021_policy_check_names = (
  SELECT GROUP_CONCAT(CONVERT(constraint_name USING ascii) COLLATE ascii_bin
    ORDER BY CONVERT(constraint_name USING ascii) COLLATE ascii_bin SEPARATOR '|')
  FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'booking_reservation_policies'
    AND constraint_type = 'CHECK'
);
SET @booking_0021_policy_check_clause_ok = (
  SELECT COUNT(*) = 1
  FROM information_schema.check_constraints AS actual
  JOIN information_schema.table_constraints AS table_constraint
    ON table_constraint.constraint_schema = actual.constraint_schema
   AND table_constraint.constraint_name = actual.constraint_name
   AND table_constraint.constraint_type = 'CHECK'
  WHERE actual.constraint_schema = DATABASE()
    AND table_constraint.table_name = 'booking_reservation_policies'
    AND CONVERT(actual.constraint_name USING ascii) COLLATE ascii_bin =
      _ascii'booking_reservation_policies_snapshot_version_ck' COLLATE ascii_bin
    AND LOWER(REPLACE(REPLACE(
      REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
        CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin,
        CHAR(96 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        CHAR(92 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        _ascii'_utf8mb4' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        _ascii'_latin1' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        _ascii'_ascii' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        _ascii' ' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        CHAR(10 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        CHAR(13 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        CHAR(9 USING ascii) COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        _ascii'(' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin),
        _ascii')' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)) COLLATE ascii_bin = _ascii'snapshot_versionin''booking-reservation-policy-v1'',''booking-reservation-policy-v2'',''booking-reservation-policy-v3''' COLLATE ascii_bin
    AND LOCATE(_ascii'''booking-reservation-policy-v1''' COLLATE ascii_bin, REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CONCAT(CHAR(92 USING ascii), CHAR(39 USING ascii)) COLLATE ascii_bin, CHAR(39 USING ascii) COLLATE ascii_bin)) > 0
    AND (CHAR_LENGTH(REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CONCAT(CHAR(92 USING ascii), CHAR(39 USING ascii)) COLLATE ascii_bin, CHAR(39 USING ascii) COLLATE ascii_bin)) - CHAR_LENGTH(REPLACE(REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CONCAT(CHAR(92 USING ascii), CHAR(39 USING ascii)) COLLATE ascii_bin, CHAR(39 USING ascii) COLLATE ascii_bin), _ascii'''booking-reservation-policy-v1''' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)) = CHAR_LENGTH(_ascii'''booking-reservation-policy-v1''' COLLATE ascii_bin))
    AND LOCATE(_ascii'''booking-reservation-policy-v2''' COLLATE ascii_bin, REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CONCAT(CHAR(92 USING ascii), CHAR(39 USING ascii)) COLLATE ascii_bin, CHAR(39 USING ascii) COLLATE ascii_bin)) > 0
    AND (CHAR_LENGTH(REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CONCAT(CHAR(92 USING ascii), CHAR(39 USING ascii)) COLLATE ascii_bin, CHAR(39 USING ascii) COLLATE ascii_bin)) - CHAR_LENGTH(REPLACE(REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CONCAT(CHAR(92 USING ascii), CHAR(39 USING ascii)) COLLATE ascii_bin, CHAR(39 USING ascii) COLLATE ascii_bin), _ascii'''booking-reservation-policy-v2''' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)) = CHAR_LENGTH(_ascii'''booking-reservation-policy-v2''' COLLATE ascii_bin))
    AND LOCATE(_ascii'''booking-reservation-policy-v3''' COLLATE ascii_bin, REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CONCAT(CHAR(92 USING ascii), CHAR(39 USING ascii)) COLLATE ascii_bin, CHAR(39 USING ascii) COLLATE ascii_bin)) > 0
    AND (CHAR_LENGTH(REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CONCAT(CHAR(92 USING ascii), CHAR(39 USING ascii)) COLLATE ascii_bin, CHAR(39 USING ascii) COLLATE ascii_bin)) - CHAR_LENGTH(REPLACE(REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CONCAT(CHAR(92 USING ascii), CHAR(39 USING ascii)) COLLATE ascii_bin, CHAR(39 USING ascii) COLLATE ascii_bin), _ascii'''booking-reservation-policy-v3''' COLLATE ascii_bin, _ascii'' COLLATE ascii_bin)) = CHAR_LENGTH(_ascii'''booking-reservation-policy-v3''' COLLATE ascii_bin))
);
SET @booking_0021_is_mariadb = LOWER(CONCAT(@@version, ' ', @@version_comment)) LIKE '%mariadb%';
SET @booking_0021_policy_mariadb_json_check_sql = IF(
  @booking_0021_is_mariadb,
  'SELECT (COUNT(*) = 1) INTO @booking_0021_policy_mariadb_json_check_ok FROM information_schema.check_constraints AS actual WHERE actual.constraint_schema = DATABASE() AND CONVERT(actual.table_name USING ascii) COLLATE ascii_bin = _ascii''booking_reservation_policies'' COLLATE ascii_bin AND CONVERT(actual.constraint_name USING ascii) COLLATE ascii_bin = _ascii''snapshot'' COLLATE ascii_bin AND LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(CONVERT(actual.check_clause USING ascii) COLLATE ascii_bin, CHAR(96 USING ascii) COLLATE ascii_bin, _ascii'''' COLLATE ascii_bin), _ascii'' '' COLLATE ascii_bin, _ascii'''' COLLATE ascii_bin), CHAR(10 USING ascii) COLLATE ascii_bin, _ascii'''' COLLATE ascii_bin), CHAR(13 USING ascii) COLLATE ascii_bin, _ascii'''' COLLATE ascii_bin), CHAR(9 USING ascii) COLLATE ascii_bin, _ascii'''' COLLATE ascii_bin)) COLLATE ascii_bin = _ascii''json_valid(snapshot)'' COLLATE ascii_bin',
  'SELECT (COUNT(*) = 0) INTO @booking_0021_policy_mariadb_json_check_ok FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = ''booking_reservation_policies'' AND constraint_type = ''CHECK'' AND CONVERT(constraint_name USING ascii) COLLATE ascii_bin = _ascii''snapshot'' COLLATE ascii_bin'
);
PREPARE booking_0021_policy_json_check_stmt FROM @booking_0021_policy_mariadb_json_check_sql;
EXECUTE booking_0021_policy_json_check_stmt;
DEALLOCATE PREPARE booking_0021_policy_json_check_stmt;
SET @booking_0021_policy_checks_ok = (
  (SELECT COUNT(*) FROM information_schema.table_constraints
    WHERE constraint_schema = DATABASE()
      AND table_name = 'booking_reservation_policies'
      AND constraint_type = 'CHECK') = IF(@booking_0021_is_mariadb, 12, 11)
  AND @booking_0021_policy_check_names = CONCAT(
    'booking_reservation_policies_label_nonblank_ck|booking_reservation_policies_lifecycle_ck|booking_reservation_policies_lock_ck|booking_reservation_policies_policy_version_ck|booking_reservation_policies_snapshot_hash_ck|booking_reservation_policies_snapshot_json_ck|booking_reservation_policies_snapshot_size_ck|booking_reservation_policies_snapshot_version_ck|booking_reservation_policies_state_ck|booking_reservation_policies_timestamp_domain_ck|booking_reservation_policies_timestamp_order_ck',
    IF(@booking_0021_is_mariadb, '|snapshot', '')
  )
  AND @booking_0021_policy_check_clause_ok = 1
  AND @booking_0021_policy_mariadb_json_check_ok = 1
);
SET @booking_0021_policy_schema_ok = IF(
  @booking_0021_policy_columns_ok = 1
  AND @booking_0021_policy_indexes_ok = 1
  AND @booking_0021_policy_foreign_keys_ok = 1
  AND @booking_0021_policy_checks_ok = 1,
  1, 0
);

DROP TEMPORARY TABLE IF EXISTS carlinacms_0021_postflight_guard;
CREATE TEMPORARY TABLE carlinacms_0021_postflight_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0021_postflight_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0021_postflight_guard (violation)
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND UPPER(engine) = 'INNODB') = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches') = 29
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND (
    (column_name = 'dispatch_state' AND ordinal_position = 18 AND column_type = 'varchar(16)' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND is_nullable = 'NO' AND LOWER(REPLACE(COALESCE(column_default, ''), CHAR(39), '')) = 'queued') OR
    (column_name = 'send_started_at' AND ordinal_position = 19 AND column_type = 'datetime(6)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL')) OR
    (column_name = 'send_attempt_id' AND ordinal_position = 20 AND column_type = 'char(36)' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL')) OR
    (column_name = 'failure_code' AND ordinal_position = 21 AND column_type = 'varchar(32)' AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL')) OR
    (column_name = 'accepted_at' AND ordinal_position = 22 AND column_type = 'datetime(6)' AND is_nullable = 'YES') OR
    (column_name = 'crm_recorded_at' AND ordinal_position = 24 AND column_type = 'datetime(6)' AND is_nullable = 'YES')
  )) = 6
  AND @booking_0018_column_signature = 'id=1:char(36):NO:<NULL>:ascii:ascii_bin|reservation_id=2:varchar(36):NO:<NULL>:<DEFAULT>|party_id=3:varchar(120):YES:<NULL>:utf8mb4:utf8mb4_bin|topic=4:varchar(48):NO:<NULL>:ascii:ascii_bin|recipient_kind=5:varchar(16):NO:<NULL>:ascii:ascii_bin|recipient=6:varchar(320):YES:<NULL>:ascii:ascii_bin|locale=7:varchar(35):NO:<NULL>:ascii:ascii_bin|template_id=8:varchar(128):NO:<NULL>:ascii:ascii_bin|template_version=9:int unsigned:NO:<NULL>:<DEFAULT>|template_hash=10:char(64):NO:<NULL>:ascii:ascii_bin|rendered_subject=11:varchar(255):YES:<NULL>:utf8mb4:utf8mb4_bin|rendered_text=12:text:YES:<NULL>:utf8mb4:utf8mb4_bin|rendered_hash=13:char(64):YES:<NULL>:ascii:ascii_bin|message_id=14:varchar(255):NO:<NULL>:ascii:ascii_bin|deduplication_key=15:varchar(191):NO:<NULL>:ascii:ascii_bin|correlation_id=16:varchar(120):NO:<NULL>:ascii:ascii_bin|outbox_job_id=17:varchar(36):NO:<NULL>:<DEFAULT>|dispatch_state=18:varchar(16):NO:queued:ascii:ascii_bin|send_started_at=19:datetime(6):YES:<NULL>:<DEFAULT>|send_attempt_id=20:char(36):YES:<NULL>:ascii:ascii_bin|failure_code=21:varchar(32):YES:<NULL>:ascii:ascii_bin|accepted_at=22:datetime(6):YES:<NULL>:<DEFAULT>|provider_message_reference=23:varchar(255):YES:<NULL>:utf8mb4:utf8mb4_bin|crm_recorded_at=24:datetime(6):YES:<NULL>:<DEFAULT>|privacy_state=25:varchar(16):NO:active:ascii:ascii_bin|privacy_version=26:int unsigned:NO:1:<DEFAULT>|retention_expires_at=27:datetime(6):NO:<NULL>:<DEFAULT>|payload_redacted_at=28:datetime(6):YES:<NULL>:<DEFAULT>|created_at=29:datetime(6):NO:CURRENT_TIMESTAMP(6):<DEFAULT>'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND index_name = 'PRIMARY') = '0:id'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND index_name = 'booking_communication_dispatches_reservation_topic_kind_unique') = '0:reservation_id,0:topic,0:recipient_kind'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND index_name = 'booking_communication_dispatches_deduplication_unique') = '0:deduplication_key'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND index_name = 'booking_communication_dispatches_outbox_job_unique') = '0:outbox_job_id'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND index_name = 'booking_communication_dispatches_message_id_unique') = '0:message_id'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND index_name = 'booking_communication_dispatches_worker_idx') = '1:dispatch_state,1:created_at,1:id'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND index_name = 'booking_communication_dispatches_privacy_idx') = '1:privacy_state,1:created_at,1:id'
  AND (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name) ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND index_name = 'booking_communication_dispatches_retention_idx') = '1:retention_expires_at,1:payload_redacted_at,1:id'
  AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND constraint_name = 'booking_communication_dispatches_reservation_fk' AND column_name = 'reservation_id' AND referenced_table_name = 'booking_reservations' AND referenced_column_name = 'id') = 1
  AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND constraint_name = 'booking_communication_dispatches_outbox_job_fk' AND column_name = 'outbox_job_id' AND referenced_table_name = 'durable_outbox_jobs' AND referenced_column_name = 'id') = 1
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_communication_dispatches') = 16
  AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND delete_rule = 'RESTRICT' AND update_rule = 'RESTRICT') = 2
  AND @booking_0018_matched_checks = 30
  AND (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND constraint_type = 'CHECK') = 30
  AND (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_communication_dispatches' AND constraint_type = 'CHECK' AND constraint_name IN (
    'booking_communication_dispatches_topic_ck', 'booking_communication_dispatches_topic_recipient_kind_ck',
    'booking_communication_dispatches_state_ck', 'booking_communication_dispatches_acceptance_ck',
    'booking_communication_dispatches_send_attempt_ck', 'booking_communication_dispatches_failure_code_ck',
    'booking_communication_dispatches_send_lifecycle_ck', 'booking_communication_dispatches_timestamp_domain_ck',
    'booking_communication_dispatches_timestamp_order_ck'
  )) = 9
  AND (SELECT COUNT(*) FROM booking_communication_dispatches WHERE CASE WHEN (
    (topic IN ('reservation-confirmation', 'payment-reminder', 'reservation-cancellation') AND recipient_kind = 'guest') OR
    (topic IN ('reservation-internal-notification', 'payment-overdue-internal-notification', 'reservation-cancellation-internal-notification') AND recipient_kind = 'internal')
  ) AND (
    (dispatch_state = 'queued' AND accepted_at IS NULL AND send_started_at IS NULL AND send_attempt_id IS NULL AND (failure_code IS NULL OR failure_code = 'retryable')) OR
    (dispatch_state = 'suppressed' AND accepted_at IS NULL AND failure_code IS NULL) OR
    (dispatch_state = 'sending' AND accepted_at IS NULL AND send_started_at IS NOT NULL AND send_attempt_id IS NOT NULL AND failure_code IS NULL) OR
    (dispatch_state = 'accepted' AND accepted_at IS NOT NULL AND failure_code IS NULL) OR
    (dispatch_state = 'failed' AND accepted_at IS NULL AND send_started_at IS NOT NULL AND send_attempt_id IS NOT NULL AND failure_code IS NOT NULL AND failure_code = 'permanent') OR
    (dispatch_state = 'uncertain' AND accepted_at IS NULL AND send_started_at IS NOT NULL AND send_attempt_id IS NOT NULL AND failure_code IS NOT NULL AND failure_code = 'uncertain')
  ) THEN 0 ELSE 1 END = 1) = 0
  AND @booking_0021_scheduled_schema_ok = 1
  AND @booking_0021_policy_schema_ok = 1,
  0, 1
);
SELECT IF(violation = 0, 1, 0) AS v21_aggregate_ready, 'booking-0021-postflight' AS message FROM carlinacms_0021_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0021_postflight_guard;
DROP TEMPORARY TABLE carlinacms_0018_expected_checks;
DROP TEMPORARY TABLE carlinacms_0018_checks;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0021_scheduled_expected_checks;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0021_scheduled_checks;

/* Exact scoped pricing-rule oracle: original columns, indexes, FK, all 11 CHECKs and enforcement.
 * CHECK fingerprints use the same MariaDB/MySQL renderings as immutable 0002;
 * only the kind and kind-shape clauses differ for the new rule alternatives. */
SET SESSION group_concat_max_len = 1048576;
SET @booking_0022_enforcement_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema' AND UPPER(table_name) = 'TABLE_CONSTRAINTS' AND UPPER(column_name) = 'ENFORCED'
);
SET @booking_0022_enforcement_probe = CASE
  WHEN @booking_0022_enforcement_capable = 1 THEN
    'SELECT COUNT(*) INTO @booking_0022_enforced_checks FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''booking_pricing_rules'' AND constraint_type = ''CHECK'' AND constraint_name <> ''booking_pricing_rules_date_match_ck'' AND UPPER(enforced) = ''YES'''
  WHEN LOWER(CONCAT(@@version, ' ', @@version_comment)) LIKE '%mariadb%' THEN
    'SELECT IF(@@check_constraint_checks = 1, COUNT(*), 0) INTO @booking_0022_enforced_checks FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''booking_pricing_rules'' AND constraint_type = ''CHECK'' AND constraint_name <> ''booking_pricing_rules_date_match_ck'''
  ELSE 'SELECT 0 INTO @booking_0022_enforced_checks'
END;
PREPARE booking_0022_enforcement_stmt FROM @booking_0022_enforcement_probe;
EXECUTE booking_0022_enforcement_stmt;
DEALLOCATE PREPARE booking_0022_enforcement_stmt;
DROP TEMPORARY TABLE IF EXISTS carlinacms_0022_pricing_guard;
CREATE TEMPORARY TABLE carlinacms_0022_pricing_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0022_pricing_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0022_pricing_guard (violation)
WITH expected_contract AS (
  SELECT 'booking_pricing_rules' AS table_name, 20 AS column_count,
    '13aec4705a0a80ab86be0e3fde9d841e79ba121860db51067ecc78daf9ee8941' AS mariadb_column_fingerprint,
    '9c65112b874f135496d5ddc1d702be5de85a9287922d4a14b1532244cb8bddd9' AS mysql_column_fingerprint,
    2 AS index_count, 5 AS index_part_count,
    'a5e6981debd30fc2af1b465046b1c5b21f837f55aa33268b69da513d439d91f2' AS index_fingerprint,
    1 AS foreign_key_count,
    '5fc5813388188d044a93de5652b2e3c7c3d12e60d2a24eda158fe2c3e860f56d' AS foreign_key_fingerprint,
    11 AS check_count,
    '52caa69cb7a13846e059be76620ac444b0e674187d8a4f7c2a1643c6316e48f5' AS mariadb_check_fingerprint,
    'ba9f80ae7b5892ce8566cae8424d12fed1491aef5e0680e318e44571a14b29db' AS mysql_check_fingerprint
), actual_columns AS (
  SELECT table_name, COUNT(*) AS column_count,
    SHA2(GROUP_CONCAT(CONCAT(
      column_name, '=', ordinal_position, ':',
      CASE
        WHEN LOWER(data_type) = 'int' THEN
          CASE
            WHEN LOCATE('unsigned', LOWER(column_type)) > 0 THEN 'int unsigned'
            WHEN LOCATE('zerofill', LOWER(column_type)) > 0 THEN 'int zerofill'
            ELSE 'int'
          END
        ELSE LOWER(column_type)
      END, ':', is_nullable, ':',
      CASE
        WHEN column_default IS NULL OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL' THEN '<NULL>'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP' THEN 'CURRENT_TIMESTAMP'
        ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR))
      END, ':',
      CASE
        WHEN LOWER(character_set_name) = 'utf8mb4'
          AND LOWER(collation_name) = 'utf8mb4_bin'
          AND (table_name, column_name) IN (('booking_resources', 'code'), ('booking_resources', 'create_request_id'), ('booking_availability_blocks', 'source_code'), ('booking_availability_blocks', 'source_key'), ('booking_availability_blocks', 'create_request_id'), ('booking_availability_blocks', 'release_request_id'), ('booking_command_receipts', 'request_id'))
          THEN 'utf8mb4:utf8mb4_bin'
        WHEN collation_name IS NULL THEN '<DEFAULT>'
        WHEN LOWER(character_set_name) = 'utf8mb4'
          AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()))
          THEN '<DEFAULT>'
        WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin'
          THEN 'ascii:ascii_bin'
        ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, '')))
      END
    ) ORDER BY ordinal_position SEPARATOR '|'), 256) AS column_fingerprint
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name IN (SELECT table_name FROM expected_contract)
    AND NOT (table_name = 'booking_pricing_rules' AND column_name = 'date_match')
  GROUP BY table_name
), actual_indexes AS (
  SELECT table_name,
    COUNT(DISTINCT index_name) AS index_count,
    COUNT(*) AS index_part_count,
    SHA2(GROUP_CONCAT(CONCAT(
      index_name, '=', non_unique, ':', seq_in_index, ':',
      COALESCE(column_name, 'NULL'), ':', COALESCE(index_type, 'NULL'), ':',
      COALESCE(CAST(sub_part AS CHAR), 'NULL'), ':', COALESCE(collation, 'NULL')
    ) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256) AS index_fingerprint
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name IN (SELECT table_name FROM expected_contract)
  GROUP BY table_name
), actual_foreign_keys AS (
  SELECT rc.table_name,
    COUNT(DISTINCT rc.constraint_name) AS foreign_key_count,
    SHA2(GROUP_CONCAT(CONCAT(
      rc.constraint_name, ':', kcu.column_name, '>',
      kcu.referenced_table_name, '.', kcu.referenced_column_name, ':',
      rc.delete_rule, ':', rc.update_rule
    ) ORDER BY BINARY rc.constraint_name, kcu.ordinal_position SEPARATOR '|'), 256)
      AS foreign_key_fingerprint
  FROM information_schema.referential_constraints AS rc
  JOIN information_schema.key_column_usage AS kcu
    ON kcu.constraint_schema = rc.constraint_schema
   AND kcu.constraint_name = rc.constraint_name
   AND kcu.table_name = rc.table_name
  WHERE rc.constraint_schema = DATABASE()
    AND rc.table_name IN (SELECT table_name FROM expected_contract)
  GROUP BY rc.table_name
), normalized_check_rows AS (
  SELECT tc.table_name, cc.constraint_name,
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      LOWER(cc.check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''),
      '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')
      AS normalized_clause
  FROM information_schema.check_constraints AS cc
  JOIN information_schema.table_constraints AS tc
    ON tc.constraint_schema = cc.constraint_schema
   AND tc.constraint_name = cc.constraint_name
   AND tc.constraint_type = 'CHECK'
  WHERE cc.constraint_schema = DATABASE()
    AND tc.table_name IN (SELECT table_name FROM expected_contract)
    AND cc.constraint_name <> 'booking_pricing_rules_date_match_ck'
), actual_checks AS (
  SELECT table_name, COUNT(*) AS check_count,
    SHA2(GROUP_CONCAT(CONCAT(
      constraint_name, '=', SHA2(normalized_clause, 256)
    ) ORDER BY BINARY constraint_name SEPARATOR '|'), 256) AS check_fingerprint
  FROM normalized_check_rows
  GROUP BY table_name
), matched_contract AS (
  SELECT COUNT(*) AS matched_table_contract_count
  FROM expected_contract AS expected
  JOIN actual_columns AS columns ON columns.table_name = expected.table_name
  JOIN actual_indexes AS indexes ON indexes.table_name = expected.table_name
  LEFT JOIN actual_foreign_keys AS foreign_keys ON foreign_keys.table_name = expected.table_name
  JOIN actual_checks AS checks ON checks.table_name = expected.table_name
  WHERE columns.column_count = expected.column_count
    AND columns.column_fingerprint IN (
      expected.mariadb_column_fingerprint,
      expected.mysql_column_fingerprint
    )
    AND indexes.index_count = expected.index_count
    AND indexes.index_part_count = expected.index_part_count
    AND indexes.index_fingerprint = expected.index_fingerprint
    AND COALESCE(foreign_keys.foreign_key_count, 0) = expected.foreign_key_count
    AND foreign_keys.foreign_key_fingerprint <=> expected.foreign_key_fingerprint
    AND checks.check_count = expected.check_count
    AND checks.check_fingerprint IN (
      expected.mariadb_check_fingerprint,
      expected.mysql_check_fingerprint
    )
)
SELECT IF(
  matched_table_contract_count = 1 AND @booking_0022_enforced_checks = 11
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_pricing_rules' AND UPPER(engine) = 'INNODB') = 1,
  0, 1
) FROM matched_contract;
SELECT IF(violation = 0, 1, 0) AS v22_aggregate_ready, 'booking-0022-postflight' AS message FROM carlinacms_0022_pricing_guard;
DROP TEMPORARY TABLE carlinacms_0022_pricing_guard;

/* Exact v23 extension, including enforcement of the new named CHECK. */
SET @booking_0023_enforced = 0;
SET @booking_0023_probe = IF(@booking_0022_enforcement_capable = 1,
  'SELECT COUNT(*) INTO @booking_0023_enforced FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''booking_pricing_rules'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES''',
  'SELECT IF(@@check_constraint_checks = 1, COUNT(*), 0) INTO @booking_0023_enforced FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''booking_pricing_rules'' AND constraint_type = ''CHECK''');
PREPARE booking_0023_probe_stmt FROM @booking_0023_probe;
EXECUTE booking_0023_probe_stmt;
DEALLOCATE PREPARE booking_0023_probe_stmt;
DROP TEMPORARY TABLE IF EXISTS booking_0023_guard;
CREATE TEMPORARY TABLE booking_0023_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0023_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0023_guard (violation)
SELECT IF(@booking_0023_enforced = 12
 AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_pricing_rules') = 21
 AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_pricing_rules' AND column_name = 'date_match' AND ordinal_position = 21 AND LOWER(column_type) = 'varchar(16)' AND is_nullable = 'YES' AND (column_default IS NULL OR UPPER(column_default) = 'NULL') AND character_set_name = 'ascii' AND collation_name = 'ascii_bin' AND extra = '') = 1
 AND (SELECT COUNT(*) FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name WHERE cc.constraint_schema = DATABASE() AND tc.table_name = 'booking_pricing_rules' AND cc.constraint_name = 'booking_pricing_rules_date_match_ck'
 AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(cc.check_clause), CHAR(96), ''), '_ascii', ''), '_utf8mb4', ''), '_latin1', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), ''), CHAR(92), '') IN (
 'date_matchisnullor(kind=''minimum-stay''anddate_matchin(''arrival'',''any-night''))',
 'date_matchisnullorkind=''minimum-stay''anddate_matchin(''arrival'',''any-night'')',
 '((date_matchisnull)or((kind=''minimum-stay'')and(date_matchin(''arrival'',''any-night''))))'
 )) = 1, 0, 1);
SELECT IF(violation = 0, 1, 0) AS v23_aggregate_ready, 'booking-0023-postflight' AS message FROM booking_0023_guard;
DROP TEMPORARY TABLE booking_0023_guard;

/* Exact v24 extension: the payment-schedule adjustment column and the reservation-adjustment ledger. */
SET @booking_0024_schedule_item_enforced = 0;
SET @booking_0024_adjustment_enforced = 0;
SET @booking_0024_probe = IF(@booking_0022_enforcement_capable = 1,
  'SELECT COUNT(*) INTO @booking_0024_schedule_item_enforced FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''booking_payment_schedule_items'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES''',
  'SELECT IF(@@check_constraint_checks = 1, COUNT(*), 0) INTO @booking_0024_schedule_item_enforced FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''booking_payment_schedule_items'' AND constraint_type = ''CHECK''');
PREPARE booking_0024_schedule_item_probe_stmt FROM @booking_0024_probe;
EXECUTE booking_0024_schedule_item_probe_stmt;
DEALLOCATE PREPARE booking_0024_schedule_item_probe_stmt;
SET @booking_0024_probe = IF(@booking_0022_enforcement_capable = 1,
  'SELECT COUNT(*) INTO @booking_0024_adjustment_enforced FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''booking_reservation_adjustments'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES''',
  'SELECT IF(@@check_constraint_checks = 1, COUNT(*), 0) INTO @booking_0024_adjustment_enforced FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND table_name = ''booking_reservation_adjustments'' AND constraint_type = ''CHECK''');
PREPARE booking_0024_adjustment_probe_stmt FROM @booking_0024_probe;
EXECUTE booking_0024_adjustment_probe_stmt;
DEALLOCATE PREPARE booking_0024_adjustment_probe_stmt;
DROP TEMPORARY TABLE IF EXISTS booking_0024_guard;
CREATE TEMPORARY TABLE booking_0024_guard (
  violation TINYINT NOT NULL,
  CONSTRAINT booking_0024_guard_ck CHECK (violation = 0)
) ENGINE=InnoDB;
INSERT INTO booking_0024_guard (violation)
SELECT IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_payment_schedule_items') = 25
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_payment_schedule_items' AND column_name = 'adjusted_minor' AND ordinal_position = 25 AND LOWER(data_type) = 'bigint' AND LOCATE('unsigned', LOWER(column_type)) = 0 AND is_nullable = 'NO' AND column_default IS NOT NULL AND TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) = '0' AND character_set_name IS NULL AND collation_name IS NULL AND extra = '') = 1
  AND (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_payment_schedule_items' AND constraint_type = 'CHECK') = 12
  AND (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_payment_schedule_items' AND constraint_type = 'CHECK' AND constraint_name = 'booking_payment_schedule_items_adjusted_ck') = 1
  AND @booking_0024_schedule_item_enforced = 12
  AND (SELECT COUNT(*) FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.constraint_type = 'CHECK' WHERE cc.constraint_schema = DATABASE() AND tc.table_name = 'booking_payment_schedule_items' AND cc.constraint_name = 'booking_payment_schedule_items_adjusted_ck'
  AND LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '')) IN (
    'adjusted_minorbetween-9007199254740991and9007199254740991',
    '(adjusted_minorbetween-(9007199254740991)and9007199254740991)',
    '(adjusted_minorbetween-9007199254740991and9007199254740991)'
  )) = 1
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_adjustments' AND UPPER(engine) = 'INNODB') = 1
  AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_adjustments') = 28
  AND (SELECT GROUP_CONCAT(CONCAT(
    c.column_name, '=', c.ordinal_position, ':',
    CASE
      WHEN LOWER(c.data_type) = 'int' AND LOCATE('unsigned', LOWER(c.column_type)) > 0 THEN 'int unsigned'
      WHEN LOWER(c.data_type) = 'bigint' AND LOCATE('unsigned', LOWER(c.column_type)) > 0 THEN 'bigint unsigned'
      WHEN LOWER(c.data_type) = 'bigint' THEN 'bigint'
      ELSE LOWER(c.column_type)
    END, ':', c.is_nullable, ':',
    CASE
      WHEN c.column_default IS NULL OR UPPER(TRIM(CAST(c.column_default AS CHAR))) = 'NULL' THEN '<NULL>'
      WHEN UPPER(TRIM(CAST(c.column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)' THEN 'CURRENT_TIMESTAMP(6)'
      WHEN UPPER(TRIM(CAST(c.column_default AS CHAR))) = 'CURRENT_TIMESTAMP' THEN 'CURRENT_TIMESTAMP'
      ELSE TRIM(BOTH CHAR(39) FROM CAST(c.column_default AS CHAR))
    END, ':',
    CASE
      WHEN c.collation_name IS NULL THEN '<DEFAULT>'
      WHEN LOWER(c.character_set_name) = 'utf8mb4'
        AND LOWER(c.collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE()))
        THEN '<DEFAULT>'
      WHEN LOWER(c.character_set_name) = 'ascii' AND LOWER(c.collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin'
      ELSE CONCAT(LOWER(COALESCE(c.character_set_name, '')), ':', LOWER(COALESCE(c.collation_name, '')))
    END
  ) ORDER BY c.ordinal_position SEPARATOR '|')
  FROM information_schema.columns AS c
  WHERE c.table_schema = DATABASE()
    AND c.table_name = 'booking_reservation_adjustments') = 'id=1:varchar(36):NO:<NULL>:<DEFAULT>|reservation_id=2:varchar(36):YES:<NULL>:<DEFAULT>|intake_id=3:varchar(36):YES:<NULL>:<DEFAULT>|sequence=4:int unsigned:NO:<NULL>:<DEFAULT>|kind=5:varchar(16):NO:<NULL>:ascii:ascii_bin|basis_points=6:int unsigned:YES:<NULL>:<DEFAULT>|delta_minor=7:bigint:NO:<NULL>:<DEFAULT>|total_minor=8:bigint unsigned:NO:<NULL>:<DEFAULT>|currency=9:varchar(3):NO:<NULL>:ascii:ascii_bin|adults=10:int unsigned:NO:<NULL>:<DEFAULT>|children=11:int unsigned:NO:<NULL>:<DEFAULT>|pets=12:int unsigned:NO:<NULL>:<DEFAULT>|reason=13:varchar(500):YES:<NULL>:<DEFAULT>|state=14:varchar(16):NO:<NULL>:ascii:ascii_bin|rejection_code=15:varchar(32):YES:<NULL>:ascii:ascii_bin|schedule_item_id=16:varchar(36):YES:<NULL>:<DEFAULT>|item_delta_minor=17:bigint:NO:<NULL>:<DEFAULT>|item_released=18:tinyint(1):NO:<NULL>:<DEFAULT>|refund_minor=19:bigint unsigned:NO:<NULL>:<DEFAULT>|refund_state=20:varchar(16):NO:<NULL>:ascii:ascii_bin|refunded_minor=21:bigint unsigned:NO:0:<DEFAULT>|request_id=22:varchar(128):NO:<NULL>:ascii:ascii_bin|request_hash=23:char(64):NO:<NULL>:ascii:ascii_bin|actor_reference=24:varchar(120):NO:<NULL>:ascii:ascii_bin|correlation_id=25:varchar(120):NO:<NULL>:ascii:ascii_bin|created_at=26:datetime(6):NO:<NULL>:<DEFAULT>|applied_at=27:datetime(6):YES:<NULL>:<DEFAULT>|updated_at=28:datetime(6):NO:<NULL>:<DEFAULT>'
  AND (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_adjustments') = 5
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_adjustments') = 7
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_adjustments' AND (index_name, non_unique, seq_in_index, column_name) IN (
    ('PRIMARY', 0, 1, 'id'),
    ('booking_reservation_adjustments_sequence_unique', 0, 1, 'reservation_id'),
    ('booking_reservation_adjustments_sequence_unique', 0, 2, 'sequence'),
    ('booking_reservation_adjustments_intake_sequence_unique', 0, 1, 'intake_id'),
    ('booking_reservation_adjustments_intake_sequence_unique', 0, 2, 'sequence'),
    ('booking_reservation_adjustments_request_unique', 0, 1, 'request_id'),
    ('booking_reservation_adjustments_item_fk', 1, 1, 'schedule_item_id')
  )) = 7
  AND (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'booking_reservation_adjustments' AND (sub_part IS NOT NULL OR LOWER(index_type) <> 'btree')) = 0
  AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_reservation_adjustments') = 3
  AND (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_reservation_adjustments' AND delete_rule = 'RESTRICT' AND update_rule = 'RESTRICT') = 3
  AND (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND table_name = 'booking_reservation_adjustments' AND referenced_table_name IS NOT NULL) = 3
  AND (SELECT GROUP_CONCAT(CONCAT(
    rc.constraint_name, ':', kcu.ordinal_position, ':', kcu.column_name, '>',
    kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule
  ) ORDER BY BINARY rc.constraint_name, kcu.ordinal_position SEPARATOR '|')
  FROM information_schema.referential_constraints AS rc
  JOIN information_schema.key_column_usage AS kcu
    ON kcu.constraint_schema = rc.constraint_schema
   AND kcu.constraint_name = rc.constraint_name
   AND kcu.table_name = rc.table_name
   AND kcu.referenced_table_schema = DATABASE()
  WHERE rc.constraint_schema = DATABASE()
    AND rc.table_name = 'booking_reservation_adjustments'
    AND kcu.referenced_table_name IS NOT NULL) = 'booking_reservation_adjustments_intake_fk:1:intake_id>booking_reservation_intakes.id:RESTRICT:RESTRICT|booking_reservation_adjustments_item_fk:1:schedule_item_id>booking_payment_schedule_items.id:RESTRICT:RESTRICT|booking_reservation_adjustments_reservation_fk:1:reservation_id>booking_reservations.id:RESTRICT:RESTRICT'
  AND (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'booking_reservation_adjustments' AND constraint_type = 'CHECK') = 7
  AND @booking_0024_adjustment_enforced = 7
  AND (SELECT COUNT(*) FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.constraint_type = 'CHECK' WHERE cc.constraint_schema = DATABASE() AND tc.table_name = 'booking_reservation_adjustments' AND (cc.constraint_name, LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), ''))) IN (
    ('booking_reservation_adjustments_booking_ck', 'reservation_idisnotnullorintake_idisnotnull'),
    ('booking_reservation_adjustments_booking_ck', '((reservation_idisnotnull)or(intake_idisnotnull))'),
    ('booking_reservation_adjustments_kind_ck', 'kindin(''discount'',''charge'',''guests'')'),
    ('booking_reservation_adjustments_kind_ck', '(kindin(''discount'',''charge'',''guests''))'),
    ('booking_reservation_adjustments_state_ck', 'state=''pending''andapplied_atisnullandrejection_codeisnullorstate=''applied''andapplied_atisnotnullandrejection_codeisnullorstate=''rejected''andapplied_atisnullandrejection_codeisnotnull'),
    ('booking_reservation_adjustments_state_ck', '(((state=''pending'')and(applied_atisnull)and(rejection_codeisnull))or((state=''applied'')and(applied_atisnotnull)and(rejection_codeisnull))or((state=''rejected'')and(applied_atisnull)and(rejection_codeisnotnull)))'),
    ('booking_reservation_adjustments_refund_ck', 'refund_state=''none''andrefund_minor=0andrefunded_minor=0orrefund_state=''pending''andrefund_minor>0andrefunded_minor<=refund_minororrefund_state=''paid''andrefund_minor>0andrefunded_minor=refund_minororrefund_state=''failed''andrefund_minor>0andrefunded_minor<refund_minor'),
    ('booking_reservation_adjustments_refund_ck', '(((refund_state=''none'')and(refund_minor=0)and(refunded_minor=0))or((refund_state=''pending'')and(refund_minor>0)and(refunded_minor<=refund_minor))or((refund_state=''paid'')and(refund_minor>0)and(refunded_minor=refund_minor))or((refund_state=''failed'')and(refund_minor>0)and(refunded_minor<refund_minor)))'),
    ('booking_reservation_adjustments_amounts_ck', 'delta_minorbetween-9007199254740991and9007199254740991andtotal_minor<=9007199254740991anditem_delta_minorbetween-9007199254740991and9007199254740991andrefund_minor<=9007199254740991'),
    ('booking_reservation_adjustments_amounts_ck', '((delta_minorbetween-(9007199254740991)and9007199254740991)and(total_minor<=9007199254740991)and(item_delta_minorbetween-(9007199254740991)and9007199254740991)and(refund_minor<=9007199254740991))'),
    ('booking_reservation_adjustments_amounts_ck', '((delta_minorbetween-9007199254740991and9007199254740991)and(total_minor<=9007199254740991)and(item_delta_minorbetween-9007199254740991and9007199254740991)and(refund_minor<=9007199254740991))'),
    ('booking_reservation_adjustments_hash_ck', 'request_hashregexp''^[0-9a-f]{64}$'''),
    ('booking_reservation_adjustments_hash_ck', 'regexp_like(request_hash,''^[0-9a-f]{64}$'')'),
    ('booking_reservation_adjustments_sequence_ck', 'sequence>=1'),
    ('booking_reservation_adjustments_sequence_ck', '(sequence>=1)')
  )) = 7,
  0, 1);
SELECT IF(violation = 0, 1, 0) AS ok, 'booking-0024-postflight' AS message FROM booking_0024_guard;
DROP TEMPORARY TABLE booking_0024_guard;
