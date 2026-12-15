/*
 * Exact Payments 0003 schema oracle. This is deliberately per-table rather
 * than aggregate-only: a count-preserving rename, type/default/collation
 * drift, index-keypart change, foreign-key rule change, or CHECK replacement
 * must fail closed on both supported MySQL 8.4 and MariaDB 11.8 engines.
 */
SET SESSION group_concat_max_len = 1048576;

SET @payments_0003_check_enforcement_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'TABLE_CONSTRAINTS'
    AND UPPER(column_name) = 'ENFORCED'
);
SET @payments_0003_check_enforcement_metadata_mariadb =
  IF(LOWER(@@version_comment) LIKE '%mariadb%', 1, 0);
SET @payments_0003_check_count = (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND LEFT(table_name, 9) = 'payments_'
    AND constraint_type = 'CHECK'
);
SET @payments_0003_enforced_check_count = 0;
SET @payments_0003_enforcement_probe = CASE
  WHEN @payments_0003_check_enforcement_metadata_capable = 1 THEN
    'SELECT COUNT(*) INTO @payments_0003_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 9) = ''payments_'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES'''
  WHEN @payments_0003_check_enforcement_metadata_mariadb = 1 THEN
    'SELECT COUNT(*) INTO @payments_0003_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 9) = ''payments_'' AND constraint_type = ''CHECK'''
  ELSE
    'SELECT 0 INTO @payments_0003_enforced_check_count'
END;
PREPARE payments_0003_enforcement_stmt
  FROM @payments_0003_enforcement_probe;
EXECUTE payments_0003_enforcement_stmt;
DEALLOCATE PREPARE payments_0003_enforcement_stmt;
SET @payments_0003_unenforced_check_count =
  @payments_0003_check_count - @payments_0003_enforced_check_count;

/*
 * MariaDB exposes CHECK_CONSTRAINTS.TABLE_NAME; MySQL does not. The
 * dynamic insert keeps the same named rows on both engines. The catalog
 * renderings are not a SQL parser: only the exact, observed engine variants
 * staged below may be canonicalized. In particular, never strip arbitrary
 * parentheses or rewrite operators, values, patterns, or grouping.
 */
SET @payments_0003_check_table_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'CHECK_CONSTRAINTS'
    AND UPPER(column_name) = 'TABLE_NAME'
);
DROP TEMPORARY TABLE IF EXISTS carlinacms_0003_payments_check_rows;
CREATE TEMPORARY TABLE carlinacms_0003_payments_check_rows (
  table_name VARCHAR(64) NOT NULL,
  constraint_name VARCHAR(64) NOT NULL,
  normalized_clause LONGTEXT NOT NULL
) ENGINE=InnoDB;
SET @payments_0003_check_rows_query = CASE
  WHEN @payments_0003_check_table_metadata_capable = 1 THEN
    'INSERT INTO carlinacms_0003_payments_check_rows (table_name, constraint_name, normalized_clause) SELECT tc.table_name, cc.constraint_name, LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''''), CHAR(92), ''''), ''_utf8mb4'', ''''), ''_latin1'', ''''), ''_ascii'', ''''), '' '', ''''), CHAR(10), ''''), CHAR(13), ''''), CHAR(9), '''')) FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.table_name = cc.table_name AND tc.constraint_type = ''CHECK'' WHERE cc.constraint_schema = DATABASE() AND LEFT(tc.table_name, 9) = ''payments_'''
  ELSE
    'INSERT INTO carlinacms_0003_payments_check_rows (table_name, constraint_name, normalized_clause) SELECT tc.table_name, cc.constraint_name, LOWER(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(cc.check_clause, CHAR(96), ''''), CHAR(92), ''''), ''_utf8mb4'', ''''), ''_latin1'', ''''), ''_ascii'', ''''), '' '', ''''), CHAR(10), ''''), CHAR(13), ''''), CHAR(9), '''')) FROM information_schema.check_constraints AS cc JOIN information_schema.table_constraints AS tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.constraint_type = ''CHECK'' WHERE cc.constraint_schema = DATABASE() AND LEFT(tc.table_name, 9) = ''payments_'''
END;
PREPARE payments_0003_check_rows_stmt
  FROM @payments_0003_check_rows_query;
EXECUTE payments_0003_check_rows_stmt;
DEALLOCATE PREPARE payments_0003_check_rows_stmt;

/*
 * Canonical CHECK expressions and the exact MySQL 8.4/MariaDB 11.8 catalog
 * spellings are data, not a permissive normalizer. Keeping the variants in a
 * keyed table makes a same-name near miss fail closed. The MySQL rows are the
 * 40 observed post-catalog-normalization renderings; the four MariaDB rows
 * are the known lifecycle spellings without redundant per-OR-term wrappers.
 */
DROP TEMPORARY TABLE IF EXISTS carlinacms_0003_payments_check_variants;
CREATE TEMPORARY TABLE carlinacms_0003_payments_check_variants (
  table_name VARCHAR(64) NOT NULL,
  constraint_name VARCHAR(64) NOT NULL,
  variant_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  canonical_clause LONGTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  UNIQUE KEY carlinacms_0003_payments_check_variant_uq
    (table_name, constraint_name, variant_clause(255))
) ENGINE=InnoDB;
INSERT INTO carlinacms_0003_payments_check_variants
  (table_name, constraint_name, variant_clause, canonical_clause) VALUES
('payments_obligations', 'payments_obligations_owner_nonblank_ck', 'char_length(trim(owner_reference))>0', 'char_length(trim(owner_reference))>0'),
('payments_obligations', 'payments_obligations_kind_ck', 'kindin(''deposit'',''balance'',''custom'')', 'kindin(''deposit'',''balance'',''custom'')'),
('payments_obligations', 'payments_obligations_currency_ck', 'currencyregexp''^[a-z]{3}$''', 'currencyregexp''^[a-z]{3}$'''),
('payments_obligations', 'payments_obligations_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991andsettled_minor<=amount_minorandrefunded_minor<=settled_minor', 'amount_minor>0andamount_minor<=9007199254740991andsettled_minor<=amount_minorandrefunded_minor<=settled_minor'),
('payments_obligations', 'payments_obligations_state_ck', 'statein(''open'',''partially-settled'',''settled'',''cancelled'',''expired'')', 'statein(''open'',''partially-settled'',''settled'',''cancelled'',''expired'')'),
('payments_obligations', 'payments_obligations_state_amount_ck', '(state=''open''andsettled_minor=0)or(state=''partially-settled''andsettled_minor>0andsettled_minor<amount_minor)or(state=''settled''andsettled_minor=amount_minor)or(statein(''cancelled'',''expired'')andsettled_minor<amount_minor)', '(state=''open''andsettled_minor=0)or(state=''partially-settled''andsettled_minor>0andsettled_minor<amount_minor)or(state=''settled''andsettled_minor=amount_minor)or(statein(''cancelled'',''expired'')andsettled_minor<amount_minor)'),
('payments_obligations', 'payments_obligations_timestamp_ck', 'created_at<=updated_atand(due_atisnullorexpires_atisnullordue_at<=expires_at)', 'created_at<=updated_atand(due_atisnullorexpires_atisnullordue_at<=expires_at)'),
('payments_obligations', 'payments_obligations_lock_ck', 'lock_version>=1', 'lock_version>=1'),
('payments_collection_attempts', 'payments_attempts_provider_nonblank_ck', 'char_length(trim(provider_key))>0andchar_length(trim(idempotency_key))>0', 'char_length(trim(provider_key))>0andchar_length(trim(idempotency_key))>0'),
('payments_collection_attempts', 'payments_attempts_currency_ck', 'currencyregexp''^[a-z]{3}$''', 'currencyregexp''^[a-z]{3}$'''),
('payments_collection_attempts', 'payments_attempts_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_collection_attempts', 'payments_attempts_state_ck', 'statein(''created'',''processing'',''authorized'',''settled'',''failed'',''cancelled'')', 'statein(''created'',''processing'',''authorized'',''settled'',''failed'',''cancelled'')'),
('payments_collection_attempts', 'payments_attempts_lock_ck', 'lock_version>=1', 'lock_version>=1'),
('payments_collection_attempts', 'payments_attempts_timestamp_ck', 'created_at<=updated_at', 'created_at<=updated_at'),
('payments_provider_events', 'payments_provider_events_nonblank_ck', 'char_length(trim(provider_key))>0andchar_length(trim(provider_event_reference))>0andchar_length(trim(event_kind))>0', 'char_length(trim(provider_key))>0andchar_length(trim(provider_event_reference))>0andchar_length(trim(event_kind))>0'),
('payments_provider_events', 'payments_provider_events_hash_ck', 'payload_hashregexp''^[0-9a-f]{64}$''', 'payload_hashregexp''^[0-9a-f]{64}$'''),
('payments_provider_events', 'payments_provider_events_reconciliation_fingerprint_ck', 'reconciliation_fingerprintisnullorreconciliation_fingerprintregexp''^[0-9a-f]{64}$''', 'reconciliation_fingerprintisnullorreconciliation_fingerprintregexp''^[0-9a-f]{64}$'''),
('payments_provider_events', 'payments_provider_events_state_ck', 'statein(''received'',''reconciled'',''rejected'')', 'statein(''received'',''reconciled'',''rejected'')'),
('payments_provider_events', 'payments_provider_events_lifecycle_ck', '(state=''received''andreconciled_atisnullandrejection_codeisnull)or(state=''reconciled''andreconciled_atisnotnullandrejection_codeisnull)or(state=''rejected''andreconciled_atisnotnullandrejection_codeisnotnull)', '(state=''received''andreconciled_atisnullandrejection_codeisnull)or(state=''reconciled''andreconciled_atisnotnullandrejection_codeisnull)or(state=''rejected''andreconciled_atisnotnullandrejection_codeisnotnull)'),
('payments_provider_events', 'payments_provider_events_lock_ck', 'lock_version>=1', 'lock_version>=1'),
('payments_provider_events', 'payments_provider_events_timestamp_ck', 'received_at<=updated_at', 'received_at<=updated_at'),
('payments_settlements', 'payments_settlements_currency_ck', 'currencyregexp''^[a-z]{3}$''', 'currencyregexp''^[a-z]{3}$'''),
('payments_settlements', 'payments_settlements_provider_nonblank_ck', 'char_length(trim(provider_key))>0andchar_length(trim(provider_settlement_reference))>0', 'char_length(trim(provider_key))>0andchar_length(trim(provider_settlement_reference))>0'),
('payments_settlements', 'payments_settlements_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_settlements', 'payments_settlements_state_ck', 'statein(''settled'',''reversed'')', 'statein(''settled'',''reversed'')'),
('payments_settlements', 'payments_settlements_lifecycle_ck', '(state=''settled''andreversed_atisnull)or(state=''reversed''andreversed_atisnotnullandreversed_at>=settled_at)', '(state=''settled''andreversed_atisnull)or(state=''reversed''andreversed_atisnotnullandreversed_at>=settled_at)'),
('payments_refunds', 'payments_refunds_provider_nonblank_ck', 'char_length(trim(provider_key))>0and(provider_refund_referenceisnullorchar_length(trim(provider_refund_reference))>0)', 'char_length(trim(provider_key))>0and(provider_refund_referenceisnullorchar_length(trim(provider_refund_reference))>0)'),
('payments_refunds', 'payments_refunds_currency_ck', 'currencyregexp''^[a-z]{3}$''', 'currencyregexp''^[a-z]{3}$'''),
('payments_refunds', 'payments_refunds_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_refunds', 'payments_refunds_state_ck', 'statein(''requested'',''processing'',''succeeded'',''failed'',''cancelled'')', 'statein(''requested'',''processing'',''succeeded'',''failed'',''cancelled'')'),
('payments_refunds', 'payments_refunds_timestamp_ck', 'requested_at<=updated_at', 'requested_at<=updated_at'),
('payments_disputes', 'payments_disputes_provider_nonblank_ck', 'char_length(trim(provider_key))>0andchar_length(trim(provider_dispute_reference))>0', 'char_length(trim(provider_key))>0andchar_length(trim(provider_dispute_reference))>0'),
('payments_disputes', 'payments_disputes_currency_ck', 'currencyregexp''^[a-z]{3}$''', 'currencyregexp''^[a-z]{3}$'''),
('payments_disputes', 'payments_disputes_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_disputes', 'payments_disputes_state_ck', 'statein(''open'',''won'',''lost'',''withdrawn'')', 'statein(''open'',''won'',''lost'',''withdrawn'')'),
('payments_disputes', 'payments_disputes_lifecycle_ck', '(state=''open''andresolved_atisnull)or(statein(''won'',''lost'',''withdrawn'')andresolved_atisnotnullandresolved_at>=opened_at)', '(state=''open''andresolved_atisnull)or(statein(''won'',''lost'',''withdrawn'')andresolved_atisnotnullandresolved_at>=opened_at)'),
('payments_disputes', 'payments_disputes_lock_ck', 'lock_version>=1', 'lock_version>=1'),
('payments_transition_audits', 'payments_audits_hash_ck', 'request_hashregexp''^[0-9a-f]{64}$''', 'request_hashregexp''^[0-9a-f]{64}$'''),
('payments_transition_audits', 'payments_audits_nonblank_ck', 'char_length(trim(action))>0andchar_length(trim(entity_type))>0andchar_length(trim(entity_id))>0andchar_length(trim(correlation_id))>0', 'char_length(trim(action))>0andchar_length(trim(entity_type))>0andchar_length(trim(entity_id))>0andchar_length(trim(correlation_id))>0'),
('payments_transition_audits', 'payments_audits_actor_kind_ck', 'actor_kindin(''system'',''admin'')', 'actor_kindin(''system'',''admin'')');

/* Exact MySQL 8.4.11 normalized catalog renderings. */
INSERT INTO carlinacms_0003_payments_check_variants
  (table_name, constraint_name, variant_clause, canonical_clause) VALUES
('payments_transition_audits', 'payments_audits_hash_ck', 'regexp_like(request_hash,''^[0-9a-f]{64}$'')', 'request_hashregexp''^[0-9a-f]{64}$'''),
('payments_transition_audits', 'payments_audits_nonblank_ck', 'char_length(trim(action))>0)and(char_length(trim(entity_type))>0)and(char_length(trim(entity_id))>0)and(char_length(trim(correlation_id))>0', 'char_length(trim(action))>0andchar_length(trim(entity_type))>0andchar_length(trim(entity_id))>0andchar_length(trim(correlation_id))>0'),
('payments_collection_attempts', 'payments_attempts_amount_ck', 'amount_minor>0)and(amount_minor<=9007199254740991', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_collection_attempts', 'payments_attempts_currency_ck', 'regexp_like(currency,''^[a-z]{3}$'')', 'currencyregexp''^[a-z]{3}$'''),
('payments_collection_attempts', 'payments_attempts_provider_nonblank_ck', 'char_length(trim(provider_key))>0)and(char_length(trim(idempotency_key))>0', 'char_length(trim(provider_key))>0andchar_length(trim(idempotency_key))>0'),
('payments_disputes', 'payments_disputes_amount_ck', 'amount_minor>0)and(amount_minor<=9007199254740991', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_disputes', 'payments_disputes_currency_ck', 'regexp_like(currency,''^[a-z]{3}$'')', 'currencyregexp''^[a-z]{3}$'''),
('payments_disputes', 'payments_disputes_lifecycle_ck', '(state=''open'')and(resolved_atisnull))or((statein(''won'',''lost'',''withdrawn''))and(resolved_atisnotnull)and(resolved_at>=opened_at)', '(state=''open''andresolved_atisnull)or(statein(''won'',''lost'',''withdrawn'')andresolved_atisnotnullandresolved_at>=opened_at)'),
('payments_disputes', 'payments_disputes_provider_nonblank_ck', 'char_length(trim(provider_key))>0)and(char_length(trim(provider_dispute_reference))>0', 'char_length(trim(provider_key))>0andchar_length(trim(provider_dispute_reference))>0'),
('payments_obligations', 'payments_obligations_amount_ck', 'amount_minor>0)and(amount_minor<=9007199254740991)and(settled_minor<=amount_minor)and(refunded_minor<=settled_minor', 'amount_minor>0andamount_minor<=9007199254740991andsettled_minor<=amount_minorandrefunded_minor<=settled_minor'),
('payments_obligations', 'payments_obligations_currency_ck', 'regexp_like(currency,''^[a-z]{3}$'')', 'currencyregexp''^[a-z]{3}$'''),
('payments_obligations', 'payments_obligations_state_amount_ck', '(state=''open'')and(settled_minor=0))or((state=''partially-settled'')and(settled_minor>0)and(settled_minor<amount_minor))or((state=''settled'')and(settled_minor=amount_minor))or((statein(''cancelled'',''expired''))andsettled_minor<amount_minor)', '(state=''open''andsettled_minor=0)or(state=''partially-settled''andsettled_minor>0andsettled_minor<amount_minor)or(state=''settled''andsettled_minor=amount_minor)or(statein(''cancelled'',''expired'')andsettled_minor<amount_minor)'),
('payments_obligations', 'payments_obligations_timestamp_ck', '(created_at<=updated_at)and((due_atisnull)or(expires_atisnull)or(due_at<=expires_at))', 'created_at<=updated_atand(due_atisnullorexpires_atisnullordue_at<=expires_at)'),
('payments_provider_events', 'payments_provider_events_hash_ck', 'regexp_like(payload_hash,''^[0-9a-f]{64}$'')', 'payload_hashregexp''^[0-9a-f]{64}$'''),
('payments_provider_events', 'payments_provider_events_reconciliation_fingerprint_ck', 'regexp_like(reconciliation_fingerprint,''^[0-9a-f]{64}$'')', 'reconciliation_fingerprintregexp''^[0-9a-f]{64}$'''),
('payments_provider_events', 'payments_provider_events_lifecycle_ck', '(state=''received'')and(reconciled_atisnull)and(rejection_codeisnull))or((state=''reconciled'')and(reconciled_atisnotnull)and(rejection_codeisnull))or((state=''rejected'')and(reconciled_atisnotnull)and(rejection_codeisnotnull)', '(state=''received''andreconciled_atisnullandrejection_codeisnull)or(state=''reconciled''andreconciled_atisnotnullandrejection_codeisnull)or(state=''rejected''andreconciled_atisnotnullandrejection_codeisnotnull)'),
('payments_provider_events', 'payments_provider_events_nonblank_ck', 'char_length(trim(provider_key))>0)and(char_length(trim(provider_event_reference))>0)and(char_length(trim(event_kind))>0', 'char_length(trim(provider_key))>0andchar_length(trim(provider_event_reference))>0andchar_length(trim(event_kind))>0'),
('payments_refunds', 'payments_refunds_amount_ck', 'amount_minor>0)and(amount_minor<=9007199254740991', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_refunds', 'payments_refunds_currency_ck', 'regexp_like(currency,''^[a-z]{3}$'')', 'currencyregexp''^[a-z]{3}$'''),
('payments_refunds', 'payments_refunds_provider_nonblank_ck', '(char_length(trim(provider_key))>0)and((provider_refund_referenceisnull)or(char_length(trim(provider_refund_reference))>0))', 'char_length(trim(provider_key))>0and(provider_refund_referenceisnullorchar_length(trim(provider_refund_reference))>0)'),
('payments_settlements', 'payments_settlements_amount_ck', 'amount_minor>0)and(amount_minor<=9007199254740991', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_settlements', 'payments_settlements_currency_ck', 'regexp_like(currency,''^[a-z]{3}$'')', 'currencyregexp''^[a-z]{3}$'''),
('payments_settlements', 'payments_settlements_lifecycle_ck', '(state=''settled'')and(reversed_atisnull))or((state=''reversed'')and(reversed_atisnotnull)and(reversed_at>=settled_at)', '(state=''settled''andreversed_atisnull)or(state=''reversed''andreversed_atisnotnullandreversed_at>=settled_at)'),
('payments_settlements', 'payments_settlements_provider_nonblank_ck', 'char_length(trim(provider_key))>0)and(char_length(trim(provider_settlement_reference))>0', 'char_length(trim(provider_key))>0andchar_length(trim(provider_settlement_reference))>0');

/* Exact MySQL 8.4.11 outer-wrapper renderings. */
INSERT INTO carlinacms_0003_payments_check_variants
  (table_name, constraint_name, variant_clause, canonical_clause) VALUES
('payments_collection_attempts', 'payments_attempts_amount_ck', '((amount_minor>0)and(amount_minor<=9007199254740991))', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_collection_attempts', 'payments_attempts_lock_ck', '(lock_version>=1)', 'lock_version>=1'),
('payments_collection_attempts', 'payments_attempts_provider_nonblank_ck', '((char_length(trim(provider_key))>0)and(char_length(trim(idempotency_key))>0))', 'char_length(trim(provider_key))>0andchar_length(trim(idempotency_key))>0'),
('payments_collection_attempts', 'payments_attempts_state_ck', '(statein(''created'',''processing'',''authorized'',''settled'',''failed'',''cancelled''))', 'statein(''created'',''processing'',''authorized'',''settled'',''failed'',''cancelled'')'),
('payments_collection_attempts', 'payments_attempts_timestamp_ck', '(created_at<=updated_at)', 'created_at<=updated_at'),
('payments_disputes', 'payments_disputes_amount_ck', '((amount_minor>0)and(amount_minor<=9007199254740991))', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_disputes', 'payments_disputes_lifecycle_ck', '(((state=''open'')and(resolved_atisnull))or((statein(''won'',''lost'',''withdrawn''))and(resolved_atisnotnull)and(resolved_at>=opened_at)))', '(state=''open''andresolved_atisnull)or(statein(''won'',''lost'',''withdrawn'')andresolved_atisnotnullandresolved_at>=opened_at)'),
('payments_disputes', 'payments_disputes_lock_ck', '(lock_version>=1)', 'lock_version>=1'),
('payments_disputes', 'payments_disputes_provider_nonblank_ck', '((char_length(trim(provider_key))>0)and(char_length(trim(provider_dispute_reference))>0))', 'char_length(trim(provider_key))>0andchar_length(trim(provider_dispute_reference))>0'),
('payments_disputes', 'payments_disputes_state_ck', '(statein(''open'',''won'',''lost'',''withdrawn''))', 'statein(''open'',''won'',''lost'',''withdrawn'')'),
('payments_obligations', 'payments_obligations_amount_ck', '((amount_minor>0)and(amount_minor<=9007199254740991)and(settled_minor<=amount_minor)and(refunded_minor<=settled_minor))', 'amount_minor>0andamount_minor<=9007199254740991andsettled_minor<=amount_minorandrefunded_minor<=settled_minor'),
('payments_obligations', 'payments_obligations_kind_ck', '(kindin(''deposit'',''balance'',''custom''))', 'kindin(''deposit'',''balance'',''custom'')'),
('payments_obligations', 'payments_obligations_lock_ck', '(lock_version>=1)', 'lock_version>=1'),
('payments_obligations', 'payments_obligations_owner_nonblank_ck', '(char_length(trim(owner_reference))>0)', 'char_length(trim(owner_reference))>0'),
('payments_obligations', 'payments_obligations_state_amount_ck', '(((state=''open'')and(settled_minor=0))or((state=''partially-settled'')and(settled_minor>0)and(settled_minor<amount_minor))or((state=''settled'')and(settled_minor=amount_minor))or((statein(''cancelled'',''expired''))and(settled_minor<amount_minor)))', '(state=''open''andsettled_minor=0)or(state=''partially-settled''andsettled_minor>0andsettled_minor<amount_minor)or(state=''settled''andsettled_minor=amount_minor)or(statein(''cancelled'',''expired'')andsettled_minor<amount_minor)'),
('payments_obligations', 'payments_obligations_state_ck', '(statein(''open'',''partially-settled'',''settled'',''cancelled'',''expired''))', 'statein(''open'',''partially-settled'',''settled'',''cancelled'',''expired'')'),
('payments_obligations', 'payments_obligations_timestamp_ck', '((created_at<=updated_at)and((due_atisnull)or(expires_atisnull)or(due_at<=expires_at)))', 'created_at<=updated_atand(due_atisnullorexpires_atisnullordue_at<=expires_at)'),
('payments_provider_events', 'payments_provider_events_lifecycle_ck', '(((state=''received'')and(reconciled_atisnull)and(rejection_codeisnull))or((state=''reconciled'')and(reconciled_atisnotnull)and(rejection_codeisnull))or((state=''rejected'')and(reconciled_atisnotnull)and(rejection_codeisnotnull)))', '(state=''received''andreconciled_atisnullandrejection_codeisnull)or(state=''reconciled''andreconciled_atisnotnullandrejection_codeisnull)or(state=''rejected''andreconciled_atisnotnullandrejection_codeisnotnull)'),
('payments_provider_events', 'payments_provider_events_lock_ck', '(lock_version>=1)', 'lock_version>=1'),
('payments_provider_events', 'payments_provider_events_nonblank_ck', '((char_length(trim(provider_key))>0)and(char_length(trim(provider_event_reference))>0)and(char_length(trim(event_kind))>0))', 'char_length(trim(provider_key))>0andchar_length(trim(provider_event_reference))>0andchar_length(trim(event_kind))>0'),
('payments_provider_events', 'payments_provider_events_state_ck', '(statein(''received'',''reconciled'',''rejected''))', 'statein(''received'',''reconciled'',''rejected'')'),
('payments_provider_events', 'payments_provider_events_timestamp_ck', '(received_at<=updated_at)', 'received_at<=updated_at'),
('payments_provider_events', 'payments_provider_events_reconciliation_fingerprint_ck', '((reconciliation_fingerprintisnull)or(reconciliation_fingerprintregexp''^[0-9a-f]{64}$''))', 'reconciliation_fingerprintisnullorreconciliation_fingerprintregexp''^[0-9a-f]{64}$'''),
('payments_provider_events', 'payments_provider_events_reconciliation_fingerprint_ck', '((reconciliation_fingerprintisnull)or(regexp_like(reconciliation_fingerprint,''^[0-9a-f]{64}$'')))', 'reconciliation_fingerprintisnullorreconciliation_fingerprintregexp''^[0-9a-f]{64}$'''),
('payments_provider_events', 'payments_provider_events_reconciliation_fingerprint_ck', '((reconciliation_fingerprintisnull)orregexp_like(reconciliation_fingerprint,''^[0-9a-f]{64}$''))', 'reconciliation_fingerprintisnullorreconciliation_fingerprintregexp''^[0-9a-f]{64}$'''),
('payments_refunds', 'payments_refunds_amount_ck', '((amount_minor>0)and(amount_minor<=9007199254740991))', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_refunds', 'payments_refunds_provider_nonblank_ck', '((char_length(trim(provider_key))>0)and((provider_refund_referenceisnull)or(char_length(trim(provider_refund_reference))>0)))', 'char_length(trim(provider_key))>0and(provider_refund_referenceisnullorchar_length(trim(provider_refund_reference))>0)'),
('payments_refunds', 'payments_refunds_state_ck', '(statein(''requested'',''processing'',''succeeded'',''failed'',''cancelled''))', 'statein(''requested'',''processing'',''succeeded'',''failed'',''cancelled'')'),
('payments_refunds', 'payments_refunds_timestamp_ck', '(requested_at<=updated_at)', 'requested_at<=updated_at'),
('payments_settlements', 'payments_settlements_amount_ck', '((amount_minor>0)and(amount_minor<=9007199254740991))', 'amount_minor>0andamount_minor<=9007199254740991'),
('payments_settlements', 'payments_settlements_lifecycle_ck', '(((state=''settled'')and(reversed_atisnull))or((state=''reversed'')and(reversed_atisnotnull)and(reversed_at>=settled_at)))', '(state=''settled''andreversed_atisnull)or(state=''reversed''andreversed_atisnotnullandreversed_at>=settled_at)'),
('payments_settlements', 'payments_settlements_provider_nonblank_ck', '((char_length(trim(provider_key))>0)and(char_length(trim(provider_settlement_reference))>0))', 'char_length(trim(provider_key))>0andchar_length(trim(provider_settlement_reference))>0'),
('payments_settlements', 'payments_settlements_state_ck', '(statein(''settled'',''reversed''))', 'statein(''settled'',''reversed'')'),
('payments_transition_audits', 'payments_audits_actor_kind_ck', '(actor_kindin(''system'',''admin''))', 'actor_kindin(''system'',''admin'')'),
('payments_transition_audits', 'payments_audits_nonblank_ck', '((char_length(trim(action))>0)and(char_length(trim(entity_type))>0)and(char_length(trim(entity_id))>0)and(char_length(trim(correlation_id))>0))', 'char_length(trim(action))>0andchar_length(trim(entity_type))>0andchar_length(trim(entity_id))>0andchar_length(trim(correlation_id))>0');

/* Exact MariaDB lifecycle variants after its catalog wrapper rendering. */
INSERT INTO carlinacms_0003_payments_check_variants
  (table_name, constraint_name, variant_clause, canonical_clause) VALUES
('payments_obligations', 'payments_obligations_state_amount_ck', 'state=''open''andsettled_minor=0orstate=''partially-settled''andsettled_minor>0andsettled_minor<amount_minororstate=''settled''andsettled_minor=amount_minororstatein(''cancelled'',''expired'')andsettled_minor<amount_minor', '(state=''open''andsettled_minor=0)or(state=''partially-settled''andsettled_minor>0andsettled_minor<amount_minor)or(state=''settled''andsettled_minor=amount_minor)or(statein(''cancelled'',''expired'')andsettled_minor<amount_minor)'),
('payments_provider_events', 'payments_provider_events_lifecycle_ck', 'state=''received''andreconciled_atisnullandrejection_codeisnullorstate=''reconciled''andreconciled_atisnotnullandrejection_codeisnullorstate=''rejected''andreconciled_atisnotnullandrejection_codeisnotnull', '(state=''received''andreconciled_atisnullandrejection_codeisnull)or(state=''reconciled''andreconciled_atisnotnullandrejection_codeisnull)or(state=''rejected''andreconciled_atisnotnullandrejection_codeisnotnull)'),
('payments_settlements', 'payments_settlements_lifecycle_ck', 'state=''settled''andreversed_atisnullorstate=''reversed''andreversed_atisnotnullandreversed_at>=settled_at', '(state=''settled''andreversed_atisnull)or(state=''reversed''andreversed_atisnotnullandreversed_at>=settled_at)'),
('payments_disputes', 'payments_disputes_lifecycle_ck', 'state=''open''andresolved_atisnullorstatein(''won'',''lost'',''withdrawn'')andresolved_atisnotnullandresolved_at>=opened_at', '(state=''open''andresolved_atisnull)or(statein(''won'',''lost'',''withdrawn'')andresolved_atisnotnullandresolved_at>=opened_at)');

UPDATE carlinacms_0003_payments_check_rows AS actual
JOIN carlinacms_0003_payments_check_variants AS variant
  ON variant.table_name = actual.table_name
 AND variant.constraint_name = actual.constraint_name
 AND variant.variant_clause = actual.normalized_clause
SET actual.normalized_clause = variant.canonical_clause;

/* MySQL cannot reopen one temporary table through two CTE branches. Materialize
 * the raw CHECK summary and exact match count in separate statements first. */
DROP TEMPORARY TABLE IF EXISTS carlinacms_0003_payments_check_summary;
CREATE TEMPORARY TABLE carlinacms_0003_payments_check_summary (
  table_name VARCHAR(64) NOT NULL,
  check_count INT NOT NULL,
  check_fingerprint CHAR(64) NOT NULL,
  PRIMARY KEY (table_name)
) ENGINE=InnoDB;
INSERT INTO carlinacms_0003_payments_check_summary
  (table_name, check_count, check_fingerprint)
SELECT table_name, COUNT(*),
  SHA2(GROUP_CONCAT(CONCAT(
    constraint_name, '=', SHA2(normalized_clause, 256)
  ) ORDER BY BINARY constraint_name SEPARATOR '|'), 256)
FROM carlinacms_0003_payments_check_rows
GROUP BY table_name;

DROP TEMPORARY TABLE IF EXISTS carlinacms_0003_payments_check_matches;
CREATE TEMPORARY TABLE carlinacms_0003_payments_check_matches (
  matched_check_count INT NOT NULL
) ENGINE=InnoDB;
INSERT INTO carlinacms_0003_payments_check_matches (matched_check_count)
SELECT COUNT(*)
FROM (
  SELECT DISTINCT actual.table_name, actual.constraint_name
  FROM carlinacms_0003_payments_check_rows AS actual
  JOIN carlinacms_0003_payments_check_variants AS variant
    ON variant.table_name = actual.table_name
   AND variant.constraint_name = actual.constraint_name
   AND variant.variant_clause = actual.normalized_clause
) AS matched;

WITH expected_contract (
  table_name, column_count, column_fingerprint,
  index_count, index_part_count, index_fingerprint,
  foreign_key_count, foreign_key_part_count, foreign_key_fingerprint,
  check_count, check_fingerprint
) AS (
  SELECT 'payments_obligations', 13,
    CASE WHEN @payments_0003_check_enforcement_metadata_mariadb = 1
      THEN 'b7d10b7824a2077c0a4cdbca1f03ea827ab0f354b13311cf733781758aef1068'
      ELSE 'cc6eda12da2e7cd2d96ba319e639922881f044aecb81e5bbea131e6b34cbd513'
    END,
    2, 5,
    'd6c4d03d0ee7c0c015687f40f686006d6895a4da85adcaefc5b9b56da4c34d15',
    0, 0, NULL, 8,
    '31bd0889210b68946ea8b988fa4a59cdd871f45a40fc681cb0a959716e1ea39b'
  UNION ALL SELECT 'payments_collection_attempts', 11,
    CASE WHEN @payments_0003_check_enforcement_metadata_mariadb = 1
      THEN 'dd493b0a52c40f012bf18b8d6469bea8681bbc4a1aae6c5d50e1b7c37754c1a6'
      ELSE 'e208b2d42ba7af7d3409d37f5f7578fb525765545bd3cf61934128b8d63e55dd'
    END,
    4, 9,
    'a301fae4a3dc8b69f82594653399721bd3a617405b76cea4679fa3bda55733dd',
    1, 1,
    'df2ae006059821e44ddb70fb2b13e18a507e238801616baa057d1579c3d00cd9',
    6,
    '291f8b1639cc74d43f984f1256242c8a48a11603c0c23d781567e32ec91cf5d6'
  UNION ALL SELECT 'payments_provider_events', 13,
    '2514217265344b4fe7521b027bdb3aed37d5507cbbd8be669075192bd20aac66',
    3, 6,
    '9cd727143e5792dc309c761829b94e32dc8c894440e6d64038e3429368643cda',
    0, 0, NULL, 7,
    '79304904918c1410dd1e50ea03a2cf988d70b0b091bcdeb3a793fa49bcb2de9c'
  UNION ALL SELECT 'payments_settlements', 12,
    CASE WHEN @payments_0003_check_enforcement_metadata_mariadb = 1
      THEN '8720ce0bebe00ef1ad4265ea991f5736a7a3a854d215d428dbeaf59e19832c33'
      ELSE '1324b4c558842a0773626005ea0c7b1a9550df99241a6e342e058e3691e46911'
    END,
    5, 8,
    'ff5804588338b5e77d7d72c952de7c2d3ca58b29309c4f554110fec464b83737',
    3, 3,
    '697108d5e8a4d0b145d026d567f654f02a8094d332e208c8f2eeeb2cef78ee01',
    5,
    'a4ee1ee1fa734da11a6bb1f64776e8c401379f2971bef78ec8a213994350b778'
  UNION ALL SELECT 'payments_refunds', 10,
    CASE WHEN @payments_0003_check_enforcement_metadata_mariadb = 1
      THEN 'ac1466f15fbff9d0f53443165cdf6ef535c29b0159b26b3a9870167aa058e21b'
      ELSE '7d25278411dc8a8964402dc1dcd2acbc3b171f021d1c7dd7218ed3f2d74aae3a'
    END,
    4, 7,
    '0c01596a6ad3e50f37e85523537ef06e5f1483012506bb5d4cba29162297ee2c',
    1, 1,
    '818ebf57ed2b97c60297506102ef50eb168fb2de0bec5648197f491872da571b',
    5,
    '91c9db3a7e9b2170c734bb4350fa6c64dbba6ffe7a2faf5d2293ba92f2e6dc94'
  UNION ALL SELECT 'payments_disputes', 10,
    CASE WHEN @payments_0003_check_enforcement_metadata_mariadb = 1
      THEN 'f92a1284943bcfdc6b83fa51f69d97a302ea7b890d459a6243aebb8b9182a10c'
      ELSE 'f0972a949df8fbbdafc4998223a583139d3e1b8c5e8ba8c28f8079447dead86a'
    END,
    3, 4,
    '80344f36bcb6fe9b000a1e508de1bd85be2a5c03ff232dc33e858f016927c43b',
    1, 1,
    '70dd8d62de64fd70aceaaaf50206c4deb2277263cf7611175bc7625e3d123798',
    6,
    '86e4ef1b8e4d39b16b7f29de42fb46786c30acb2d0e16c8c9c1c6a9f28e05c16'
  UNION ALL SELECT 'payments_transition_audits', 12,
    'b179d8a220442a04e4141d3cde6cd4e13b9a759dc7ca1dcc4704a82289524dc7',
    3, 5,
    'f0d80543f7d4cf2dbe5776769c1321b7a2b33bd10ea56f1417ad7307671ec979',
    0, 0, NULL, 3,
    '67ee80bd217343dd1a10633848adfc38a6b0f57256f556c0cab06df4a333a29b'
), expected_checks (table_name, constraint_name, normalized_clause) AS (
  SELECT 'payments_obligations', 'payments_obligations_owner_nonblank_ck', 'char_length(trim(owner_reference))>0'
  UNION ALL SELECT 'payments_obligations', 'payments_obligations_kind_ck', 'kindin(''deposit'',''balance'',''custom'')'
  UNION ALL SELECT 'payments_obligations', 'payments_obligations_currency_ck', 'currencyregexp''^[a-z]{3}$'''
  UNION ALL SELECT 'payments_obligations', 'payments_obligations_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991andsettled_minor<=amount_minorandrefunded_minor<=settled_minor'
  UNION ALL SELECT 'payments_obligations', 'payments_obligations_state_ck', 'statein(''open'',''partially-settled'',''settled'',''cancelled'',''expired'')'
  UNION ALL SELECT 'payments_obligations', 'payments_obligations_state_amount_ck', '(state=''open''andsettled_minor=0)or(state=''partially-settled''andsettled_minor>0andsettled_minor<amount_minor)or(state=''settled''andsettled_minor=amount_minor)or(statein(''cancelled'',''expired'')andsettled_minor<amount_minor)'
  UNION ALL SELECT 'payments_obligations', 'payments_obligations_timestamp_ck', 'created_at<=updated_atand(due_atisnullorexpires_atisnullordue_at<=expires_at)'
  UNION ALL SELECT 'payments_obligations', 'payments_obligations_lock_ck', 'lock_version>=1'
  UNION ALL SELECT 'payments_collection_attempts', 'payments_attempts_provider_nonblank_ck', 'char_length(trim(provider_key))>0andchar_length(trim(idempotency_key))>0'
  UNION ALL SELECT 'payments_collection_attempts', 'payments_attempts_currency_ck', 'currencyregexp''^[a-z]{3}$'''
  UNION ALL SELECT 'payments_collection_attempts', 'payments_attempts_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991'
  UNION ALL SELECT 'payments_collection_attempts', 'payments_attempts_state_ck', 'statein(''created'',''processing'',''authorized'',''settled'',''failed'',''cancelled'')'
  UNION ALL SELECT 'payments_collection_attempts', 'payments_attempts_lock_ck', 'lock_version>=1'
  UNION ALL SELECT 'payments_collection_attempts', 'payments_attempts_timestamp_ck', 'created_at<=updated_at'
  UNION ALL SELECT 'payments_provider_events', 'payments_provider_events_nonblank_ck', 'char_length(trim(provider_key))>0andchar_length(trim(provider_event_reference))>0andchar_length(trim(event_kind))>0'
  UNION ALL SELECT 'payments_provider_events', 'payments_provider_events_hash_ck', 'payload_hashregexp''^[0-9a-f]{64}$'''
  UNION ALL SELECT 'payments_provider_events', 'payments_provider_events_reconciliation_fingerprint_ck', 'reconciliation_fingerprintisnullorreconciliation_fingerprintregexp''^[0-9a-f]{64}$'''
  UNION ALL SELECT 'payments_provider_events', 'payments_provider_events_state_ck', 'statein(''received'',''reconciled'',''rejected'')'
  UNION ALL SELECT 'payments_provider_events', 'payments_provider_events_lifecycle_ck', '(state=''received''andreconciled_atisnullandrejection_codeisnull)or(state=''reconciled''andreconciled_atisnotnullandrejection_codeisnull)or(state=''rejected''andreconciled_atisnotnullandrejection_codeisnotnull)'
  UNION ALL SELECT 'payments_provider_events', 'payments_provider_events_lock_ck', 'lock_version>=1'
  UNION ALL SELECT 'payments_provider_events', 'payments_provider_events_timestamp_ck', 'received_at<=updated_at'
  UNION ALL SELECT 'payments_settlements', 'payments_settlements_currency_ck', 'currencyregexp''^[a-z]{3}$'''
  UNION ALL SELECT 'payments_settlements', 'payments_settlements_provider_nonblank_ck', 'char_length(trim(provider_key))>0andchar_length(trim(provider_settlement_reference))>0'
  UNION ALL SELECT 'payments_settlements', 'payments_settlements_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991'
  UNION ALL SELECT 'payments_settlements', 'payments_settlements_state_ck', 'statein(''settled'',''reversed'')'
  UNION ALL SELECT 'payments_settlements', 'payments_settlements_lifecycle_ck', '(state=''settled''andreversed_atisnull)or(state=''reversed''andreversed_atisnotnullandreversed_at>=settled_at)'
  UNION ALL SELECT 'payments_refunds', 'payments_refunds_provider_nonblank_ck', 'char_length(trim(provider_key))>0and(provider_refund_referenceisnullorchar_length(trim(provider_refund_reference))>0)'
  UNION ALL SELECT 'payments_refunds', 'payments_refunds_currency_ck', 'currencyregexp''^[a-z]{3}$'''
  UNION ALL SELECT 'payments_refunds', 'payments_refunds_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991'
  UNION ALL SELECT 'payments_refunds', 'payments_refunds_state_ck', 'statein(''requested'',''processing'',''succeeded'',''failed'',''cancelled'')'
  UNION ALL SELECT 'payments_refunds', 'payments_refunds_timestamp_ck', 'requested_at<=updated_at'
  UNION ALL SELECT 'payments_disputes', 'payments_disputes_provider_nonblank_ck', 'char_length(trim(provider_key))>0andchar_length(trim(provider_dispute_reference))>0'
  UNION ALL SELECT 'payments_disputes', 'payments_disputes_currency_ck', 'currencyregexp''^[a-z]{3}$'''
  UNION ALL SELECT 'payments_disputes', 'payments_disputes_amount_ck', 'amount_minor>0andamount_minor<=9007199254740991'
  UNION ALL SELECT 'payments_disputes', 'payments_disputes_state_ck', 'statein(''open'',''won'',''lost'',''withdrawn'')'
  UNION ALL SELECT 'payments_disputes', 'payments_disputes_lifecycle_ck', '(state=''open''andresolved_atisnull)or(statein(''won'',''lost'',''withdrawn'')andresolved_atisnotnullandresolved_at>=opened_at)'
  UNION ALL SELECT 'payments_disputes', 'payments_disputes_lock_ck', 'lock_version>=1'
  UNION ALL SELECT 'payments_transition_audits', 'payments_audits_hash_ck', 'request_hashregexp''^[0-9a-f]{64}$'''
  UNION ALL SELECT 'payments_transition_audits', 'payments_audits_nonblank_ck', 'char_length(trim(action))>0andchar_length(trim(entity_type))>0andchar_length(trim(entity_id))>0andchar_length(trim(correlation_id))>0'
  UNION ALL SELECT 'payments_transition_audits', 'payments_audits_actor_kind_ck', 'actor_kindin(''system'',''admin'')'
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
        WHEN column_default IS NULL
          OR UPPER(TRIM(CAST(column_default AS CHAR))) = 'NULL'
          THEN '<NULL>'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP(6)'
          THEN 'CURRENT_TIMESTAMP(6)'
        WHEN UPPER(TRIM(CAST(column_default AS CHAR))) = 'CURRENT_TIMESTAMP'
          THEN 'CURRENT_TIMESTAMP'
        ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR))
      END, ':',
      CASE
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
  GROUP BY table_name
), actual_indexes AS (
  SELECT table_name, COUNT(DISTINCT index_name) AS index_count,
    COUNT(*) AS index_part_count,
    SHA2(GROUP_CONCAT(CONCAT(
      index_name, '=', non_unique, ':', seq_in_index, ':',
      COALESCE(column_name, 'NULL'), ':', LOWER(COALESCE(index_type, 'NULL')), ':',
      COALESCE(CAST(sub_part AS CHAR), 'NULL'), ':',
      COALESCE(collation, 'NULL')
    ) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256)
      AS index_fingerprint
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name IN (SELECT table_name FROM expected_contract)
  GROUP BY table_name
), actual_foreign_keys AS (
  SELECT rc.table_name, COUNT(DISTINCT rc.constraint_name) AS foreign_key_count,
    COUNT(*) AS foreign_key_part_count,
    SUM(CASE
      WHEN kcu.referenced_table_schema IS NULL
        OR kcu.referenced_table_schema <> DATABASE() THEN 1 ELSE 0 END
    ) AS cross_schema_part_count,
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
), expected_check_contract AS (
  SELECT COUNT(*) AS expected_check_count
  FROM expected_checks
), namespace_contract AS (
  SELECT COUNT(*) AS table_count,
    COALESCE(SUM(UPPER(engine) = 'INNODB'), 0) AS innodb_count,
    GROUP_CONCAT(table_name ORDER BY BINARY table_name SEPARATOR ',')
      AS table_names
  FROM information_schema.tables
  WHERE table_schema = DATABASE()
    AND LEFT(table_name, 9) = 'payments_'
), evaluated AS (
  SELECT CASE
    WHEN namespace.table_count = 7
     AND namespace.innodb_count = 7
     AND namespace.table_names = 'payments_collection_attempts,payments_disputes,payments_obligations,payments_provider_events,payments_refunds,payments_settlements,payments_transition_audits'
     AND COUNT(expected.table_name) = 7
     AND COUNT(columns.table_name) = 7
     AND COUNT(indexes.table_name) = 7
     AND COUNT(checks.table_name) = 7
     AND COUNT(foreign_keys.table_name) = 4
     AND COALESCE(SUM(COALESCE(foreign_keys.cross_schema_part_count, 0)), 0) = 0
     AND expected_check_contract.expected_check_count = 40
     AND MAX(matches.matched_check_count) = 40
     AND @payments_0003_check_count = 40
     AND (@payments_0003_check_enforcement_metadata_capable = 1
       OR @payments_0003_check_enforcement_metadata_mariadb = 1)
     AND @payments_0003_unenforced_check_count = 0
     AND SUM(CASE
       WHEN columns.table_name IS NULL
         OR columns.column_count <> expected.column_count
         OR NOT (columns.column_fingerprint <=> expected.column_fingerprint)
         OR indexes.table_name IS NULL
         OR indexes.index_count <> expected.index_count
         OR indexes.index_part_count <> expected.index_part_count
         OR NOT (indexes.index_fingerprint <=> expected.index_fingerprint)
         OR COALESCE(foreign_keys.foreign_key_count, 0) <> expected.foreign_key_count
         OR COALESCE(foreign_keys.foreign_key_part_count, 0) <> expected.foreign_key_part_count
         OR NOT (foreign_keys.foreign_key_fingerprint <=> expected.foreign_key_fingerprint)
         OR checks.table_name IS NULL
         OR checks.check_count <> expected.check_count
         OR NOT (checks.check_fingerprint <=> expected.check_fingerprint)
       THEN 1 ELSE 0 END) = 0
    THEN 1 ELSE 0 END AS contract_ok,
    namespace.table_count, namespace.innodb_count, namespace.table_names,
    MAX(@payments_0003_check_count) AS check_count,
    MAX(@payments_0003_enforced_check_count) AS enforced_check_count,
    MAX(@payments_0003_unenforced_check_count) AS unenforced_check_count,
    MAX(matches.matched_check_count) AS matched_check_count
  FROM namespace_contract AS namespace
  CROSS JOIN expected_contract AS expected
  CROSS JOIN expected_check_contract
  CROSS JOIN carlinacms_0003_payments_check_matches AS matches
  LEFT JOIN actual_columns AS columns
    ON columns.table_name = expected.table_name
  LEFT JOIN actual_indexes AS indexes
    ON indexes.table_name = expected.table_name
  LEFT JOIN actual_foreign_keys AS foreign_keys
    ON foreign_keys.table_name = expected.table_name
  LEFT JOIN carlinacms_0003_payments_check_summary AS checks
    ON checks.table_name = expected.table_name
  GROUP BY namespace.table_count, namespace.innodb_count, namespace.table_names,
    expected_check_contract.expected_check_count
)
SELECT contract_ok AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready'
    ELSE 'Payments 0003 requires the exact provider-neutral payment ledger schema.'
  END AS message,
  table_count AS owned_table_count, innodb_count AS owned_table_engine_count,
  table_names, check_count, enforced_check_count, unenforced_check_count,
  matched_check_count
FROM evaluated;

DROP TEMPORARY TABLE carlinacms_0003_payments_check_rows;
DROP TEMPORARY TABLE carlinacms_0003_payments_check_variants;
DROP TEMPORARY TABLE carlinacms_0003_payments_check_summary;
DROP TEMPORARY TABLE carlinacms_0003_payments_check_matches;
