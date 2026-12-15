/* Exact cumulative v7 preflight for Consent 0008. */
/* Keep this oracle independent of any preceding package's session settings. */
SET SESSION group_concat_max_len = 1048576;

SET @consent_0008_check_enforcement_metadata_capable = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = 'information_schema'
    AND UPPER(table_name) = 'TABLE_CONSTRAINTS' AND UPPER(column_name) = 'ENFORCED'
);
SET @consent_0008_check_enforcement_metadata_mariadb = IF(LOWER(@@version_comment) LIKE '%mariadb%', 1, 0);
SET @consent_0008_check_count = (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = 'consent_' AND constraint_type = 'CHECK'
);
SET @consent_0008_enforced_check_count = 0;
SET @consent_0008_enforcement_probe = CASE
  WHEN @consent_0008_check_enforcement_metadata_capable = 1 THEN
    'SELECT COUNT(*) INTO @consent_0008_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = ''consent_'' AND constraint_type = ''CHECK'' AND UPPER(enforced) = ''YES'''
  WHEN @consent_0008_check_enforcement_metadata_mariadb = 1 THEN
    'SELECT COUNT(*) INTO @consent_0008_enforced_check_count FROM information_schema.TABLE_CONSTRAINTS WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = ''consent_'' AND constraint_type = ''CHECK'''
  ELSE 'SELECT 0 INTO @consent_0008_enforced_check_count'
END;
PREPARE consent_0008_enforcement_probe_stmt FROM @consent_0008_enforcement_probe;
EXECUTE consent_0008_enforcement_probe_stmt;
DEALLOCATE PREPARE consent_0008_enforcement_probe_stmt;
SET @consent_0008_unenforced_check_count = @consent_0008_check_count - @consent_0008_enforced_check_count;

/*
 * Fingerprints keep each GROUP_CONCAT below the portable 1024-byte default.
 * The purpose-event column fingerprint differs by engine metadata only.
 */
WITH expected_contract AS (
  SELECT 'consent_document_localizations' AS table_name, 9 AS column_count, '0a2150130a1de329b8a3ddfc11997ec879df84be3e6c79577c803bffd86942cf' AS column_fingerprint, '0a2150130a1de329b8a3ddfc11997ec879df84be3e6c79577c803bffd86942cf' AS alternate_column_fingerprint, 4 AS index_count, 5 AS index_part_count, '0e2616248d45b31cf37e97659f8bfeed75acf6bc8faba8ca040d6080f638b1c5' AS index_fingerprint, 2 AS foreign_key_count, '03eeeb8144c99e5c8698d3b7b29e0650bf6791ecc14d4b4596eafb8d89bfa968' AS foreign_key_fingerprint, 3 AS check_count, '876468851283889266c003dc3fb002aa80c6da86a94e7c3ed27a24ab41eb1341' AS mariadb_check_fingerprint, '22cb5d38c2cc5318f2ed97555ef85e10c50141c37908d09e19db329c91196404' AS mysql_check_fingerprint UNION ALL
  SELECT 'consent_document_receipts', 13, '975d787b8b5f93ca7c81c962a4cb519f7ac2653962032403e214d7365819cd68', '975d787b8b5f93ca7c81c962a4cb519f7ac2653962032403e214d7365819cd68', 4, 6, '63d1fc2abacbcdfcfbf81e4d963253d5c2927318e044ef38f62e8444028211a2', 2, '0ee9e093e4b8547d9b706682e4ed786d03637352483f9b558c80976be2972a20', 6, '476cd6ec3b3427f5cde59b4ff41471a644abfa2703e06d88974afa185f8d1d29', '6ef42f29107ebf5bc7ca5e9be5c0624d64f9e51daa3fa18cab1034ce5c6493b2' UNION ALL
  SELECT 'consent_document_versions', 10, 'a107cc45f5fda94429a6bb02d954592a5bbdf06e1175c660cf1b820bd4036847', 'a107cc45f5fda94429a6bb02d954592a5bbdf06e1175c660cf1b820bd4036847', 4, 8, 'f7568721a564c60a93d98287f19990d2ba40a6961580ced0394453ef1d744b4d', 1, '766702627c4d2bcd92e58cfc3e156428e7f063557b2cf09594a86ecd1e8d12c0', 4, '43966ec1d35619d11451343a62c301043564e93da9a66c19950f6ee78b209ac2', '16ff6bc98504b7896ea4107b257abc8a14b92c0ffe6af48178d71700299739b1' UNION ALL
  SELECT 'consent_documents', 7, '9ae7bdf0f74a37202bcb50d9dd29043493dd9cb62318a14b3d5018f1f4e75620', '9ae7bdf0f74a37202bcb50d9dd29043493dd9cb62318a14b3d5018f1f4e75620', 3, 4, '095d6fc1ba15cd5d6182dcdbf97539b0c5173b6af8c818139db52577d08c57ab', 0, NULL, 3, 'f8d574bfca7957f72121fe5c024c7582e37a7364c653b722dca99e80064b9108', '24185009731d2563d68cee5de8513d940b3a97e0ddf759cf1116be85a78b24a0' UNION ALL
  SELECT 'consent_legal_hold_states', 9, '6f7e373fcf1dedf4d1ed8c93611f2627125eb7d6e4464ea899e14925d7192d3b', '6f7e373fcf1dedf4d1ed8c93611f2627125eb7d6e4464ea899e14925d7192d3b', 4, 5, '96927be89ac2bc76b8bd4005eae5064bbb19d52d3c95a414947a336c4fdca4e1', 2, '47c3c4c2234f76ad642c3e5269e0374a56602c157de04a5c84ae63bcaa196c4b', 7, '61c8ac3c30dae8d5154ab9b732807d5209f4a452f9625f7a7d0f7c1780927014', '5144fad73bc0edba88781923a1a108480b9b6a6370795a634b56157bf757e95a' UNION ALL
  SELECT 'consent_preference_actions', 12, 'a359194b0b0c99e95fc3e88e817512f50c11a8f9c1461afd1d6317a7c6a48c00', 'a359194b0b0c99e95fc3e88e817512f50c11a8f9c1461afd1d6317a7c6a48c00', 5, 8, '6d64f12a65c1e125c6e2c8a34c92d9ede88bfe4a4fbfbd8d2490c8d58419161a', 1, '46fb61d1a2d7c1661d146569977b4d2f93e17abb5a96d7fc4c9c98e1556199d1', 7, '5e68849221fac7b499ef05c52d54c2e4d9253ef1135522aec26e1df779e60df5', '26d0bf3dcfdbfe6d173f9d497fc67f4adcd838152e7c5394632a677ad8ebcb5d' UNION ALL
  SELECT 'consent_privacy_action_blockers', 3, '717cdaf1bab0f22f23b8147de70f09c54331561613b999ae206d3633afdc4a80', '717cdaf1bab0f22f23b8147de70f09c54331561613b999ae206d3633afdc4a80', 2, 4, '80786c99d07fcab282487a7574a81121a08ef05c9dd9f8f12c9eac5a3920ecba', 1, '36f59878ce5f33ae4f1bfb8bc555c1317b3cc320d6ccfd1faeaed1178d82861f', 1, 'ee85d67dcf4e80506379d4e17c9c54c79b2e59b5a9429c06a62319c4b654f4a0', 'd82beefc8543cd7e28e37574994a1978a39c8740fda83d9596cba47ccbd2b472' UNION ALL
  SELECT 'consent_privacy_actions', 12, 'cee9db36d2a6e7902de837a4050278f0ab8855b44bc7a7396a43eb5dae760eee', 'cee9db36d2a6e7902de837a4050278f0ab8855b44bc7a7396a43eb5dae760eee', 3, 6, '3250520c039ced2f2e97509f89c097aedc4edbb4cdd872ba05fd339cc6d49ef2', 0, NULL, 10, '9175eadd016c409a2029d6d4b69231d0cdac130d50f49409f5d753caac321d48', '4c765ae6c73d1edb29a1d9aea962bee32f9d9a6a3bb57b91916b6a09001df3e7' UNION ALL
  SELECT 'consent_purpose_events', 14, 'f5d4b31c2ebc44e3318eba7d401c4dac39cd1ed36d88333fc9ecbb5b2983df72', '8576487be41dcae4192f1f24d68e4d17c5e1455e3abe5a387f5d92d8db77bb0c', 6, 10, '9f583d5b2dc3c9960e1ae8ae14c284f05f3b7e13647d27af9c5c59eadd9417c8', 3, '6b0ed725049c8b2e75e06c431ce8bfc6506eeaabb6c9f742f948c4a488883dc8', 6, '2feb4148a1db7b0c45e0058881f88c30f4b59b1e295d7d49ce6c5e5eb19be85e', '8d649b8f4b3be56f54fa0ab8fe17791bad297fcd286d30b992b021b379477e2a' UNION ALL
  SELECT 'consent_purposes', 11, '13da2b5f76483592378dcb53bc874da03f96367b8666935dc45a8bfb2cd6030b', '13da2b5f76483592378dcb53bc874da03f96367b8666935dc45a8bfb2cd6030b', 4, 7, '2f8fe8bd42d4344dc21537420069b0d8f5e6f55ec86f2cdc3ffae121e0a16056', 0, NULL, 5, 'd1406738a2764f44e4853b85875183797527c975574324592c5aaa8b68cd7ea1', '2193dbc64801e7c1bfe7030f20504ab38a4d159a15f15cd562f1b6869432599a' UNION ALL
  SELECT 'consent_subjects', 8, '71826a53a603ee166d609448d7c343a00585f2314aeb8c882fb6da48e86c1e91', '71826a53a603ee166d609448d7c343a00585f2314aeb8c882fb6da48e86c1e91', 4, 4, '7f8dac317b15f6be4241d9e705bb7290964a97bb02a48841de0d40b0d6be2eec', 0, NULL, 4, 'ae816cce816b891b0c15a68bf0745cf094f7d882dee2c071e5cf55a54572cb20', 'e97088edb0a837c7823b80b2d35cbc66e6402a33c4a0828974d32e98e5bf73f7'
), actual_columns AS (
  SELECT table_name, COUNT(*) AS column_count,
    SHA2(GROUP_CONCAT(CONCAT(column_name, '=', ordinal_position, ':', CASE WHEN LOWER(data_type) = 'int' THEN 'int' ELSE LOWER(column_type) END, ':', is_nullable, ':', CASE WHEN column_default IS NULL OR UPPER(CAST(column_default AS CHAR)) = 'NULL' THEN '<NULL>' WHEN REPLACE(LOWER(CAST(column_default AS CHAR)), '()', '') = 'current_timestamp' THEN 'CURRENT_TIMESTAMP' WHEN REPLACE(REPLACE(LOWER(CAST(column_default AS CHAR)), '()', ''), '(6)', '') = 'current_timestamp' THEN 'CURRENT_TIMESTAMP(6)' ELSE TRIM(BOTH CHAR(39) FROM CAST(column_default AS CHAR)) END, ':', CASE WHEN LOWER(character_set_name) = 'ascii' AND LOWER(collation_name) = 'ascii_bin' THEN 'ascii:ascii_bin' WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = 'utf8mb4_bin' AND (table_name, column_name) IN (('consent_document_versions','published_by'),('consent_subjects','party_id'),('consent_document_receipts','request_id'),('consent_document_receipts','correlation_id'),('consent_purpose_events','request_id'),('consent_privacy_actions','request_id'),('consent_privacy_actions','actor_id'),('consent_privacy_actions','audit_correlation_id'),('consent_legal_hold_states','party_id')) THEN 'utf8mb4:utf8mb4_bin' WHEN collation_name IS NULL THEN '<DEFAULT>' WHEN LOWER(character_set_name) = 'utf8mb4' AND LOWER(collation_name) = LOWER((SELECT default_collation_name FROM information_schema.schemata WHERE schema_name = DATABASE())) THEN '<DEFAULT>' ELSE CONCAT(LOWER(COALESCE(character_set_name, '')), ':', LOWER(COALESCE(collation_name, ''))) END) ORDER BY ordinal_position SEPARATOR '|'), 256) AS column_fingerprint
  FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name IN (SELECT table_name FROM expected_contract) GROUP BY table_name
), actual_indexes AS (
  SELECT table_name, COUNT(DISTINCT index_name) AS index_count, COUNT(*) AS index_part_count,
    SHA2(GROUP_CONCAT(CONCAT(index_name, '=', non_unique, ':', seq_in_index, ':', COALESCE(column_name, 'NULL'), ':', COALESCE(index_type, 'NULL'), ':', COALESCE(CAST(sub_part AS CHAR), 'NULL'), ':', COALESCE(collation, 'NULL')) ORDER BY BINARY index_name, seq_in_index SEPARATOR '|'), 256) AS index_fingerprint
  FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name IN (SELECT table_name FROM expected_contract) GROUP BY table_name
), actual_foreign_keys AS (
  SELECT rc.table_name, COUNT(*) AS foreign_key_count,
    SHA2(GROUP_CONCAT(CONCAT(rc.constraint_name, ':', kcu.column_name, '>', kcu.referenced_table_name, '.', kcu.referenced_column_name, ':', rc.delete_rule, ':', rc.update_rule) ORDER BY BINARY rc.constraint_name, kcu.ordinal_position SEPARATOR '|'), 256) AS foreign_key_fingerprint
  FROM information_schema.referential_constraints rc JOIN information_schema.key_column_usage kcu ON kcu.constraint_schema = rc.constraint_schema AND kcu.constraint_name = rc.constraint_name AND kcu.table_name = rc.table_name
  WHERE rc.constraint_schema = DATABASE() AND rc.table_name IN (SELECT table_name FROM expected_contract) GROUP BY rc.table_name
), normalized_check_rows AS (
  SELECT tc.table_name, cc.constraint_name,
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(cc.check_clause), CHAR(96), ''), CHAR(92), ''), '_utf8mb4', ''), '_latin1', ''), '_ascii', ''), ' ', ''), CHAR(10), ''), CHAR(13), ''), CHAR(9), '') AS normalized_clause
  FROM information_schema.check_constraints cc JOIN information_schema.table_constraints tc ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name AND tc.constraint_type = 'CHECK'
  WHERE cc.constraint_schema = DATABASE() AND tc.table_name IN (SELECT table_name FROM expected_contract)
), actual_checks AS (
  SELECT table_name, COUNT(*) AS check_count, SHA2(GROUP_CONCAT(CONCAT(constraint_name, '=', SHA2(normalized_clause, 256)) ORDER BY BINARY constraint_name SEPARATOR '|'), 256) AS check_fingerprint
  FROM normalized_check_rows GROUP BY table_name
), matched_contract AS (
  SELECT COUNT(*) AS matched_table_contract_count FROM expected_contract expected
  JOIN actual_columns columns ON columns.table_name = expected.table_name
  JOIN actual_indexes indexes ON indexes.table_name = expected.table_name
  LEFT JOIN actual_foreign_keys foreign_keys ON foreign_keys.table_name = expected.table_name
  JOIN actual_checks checks ON checks.table_name = expected.table_name
  WHERE columns.column_count = expected.column_count AND columns.column_fingerprint IN (expected.column_fingerprint, expected.alternate_column_fingerprint)
    AND indexes.index_count = expected.index_count AND indexes.index_part_count = expected.index_part_count AND indexes.index_fingerprint = expected.index_fingerprint
    AND COALESCE(foreign_keys.foreign_key_count, 0) = expected.foreign_key_count AND foreign_keys.foreign_key_fingerprint <=> expected.foreign_key_fingerprint
    AND checks.check_count = expected.check_count AND checks.check_fingerprint IN (expected.mariadb_check_fingerprint, expected.mysql_check_fingerprint)
), measured_namespace AS (
  SELECT COUNT(*) AS owned_table_count, COALESCE(SUM(UPPER(engine) = 'INNODB'), 0) AS owned_table_engine_count
  FROM information_schema.tables WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'consent_'
), measured_totals AS (
  SELECT
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'consent_') AS owned_column_count,
    (SELECT COUNT(DISTINCT CONCAT(table_name, CHAR(0), index_name)) FROM information_schema.statistics WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'consent_') AS owned_index_count,
    (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND LEFT(table_name, 8) = 'consent_') AS owned_index_part_count,
    (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = 'consent_' AND referenced_table_name IS NOT NULL) AS foreign_key_count,
    (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = 'consent_' AND referenced_table_name IS NOT NULL AND (referenced_table_schema IS NULL OR referenced_table_schema <> DATABASE())) AS cross_schema_foreign_key_count,
    (SELECT COUNT(*) FROM information_schema.key_column_usage WHERE constraint_schema = DATABASE() AND LEFT(table_name, 8) = 'consent_' AND referenced_table_name LIKE 'crm\_%') AS crm_foreign_key_count
), evaluated AS (
  SELECT CASE WHEN namespace.owned_table_count = 11 AND namespace.owned_table_engine_count = 11 AND totals.owned_column_count = 108
    AND totals.owned_index_count = 43 AND totals.owned_index_part_count = 67 AND totals.foreign_key_count = 12
    AND totals.cross_schema_foreign_key_count = 0 AND totals.crm_foreign_key_count = 0 AND @consent_0008_check_count = 56
    AND (@consent_0008_check_enforcement_metadata_capable = 1 OR @consent_0008_check_enforcement_metadata_mariadb = 1)
    AND @consent_0008_unenforced_check_count = 0 AND matched.matched_table_contract_count = 11 THEN 1 ELSE 0 END AS contract_ok,
    namespace.*, totals.*, matched.matched_table_contract_count
  FROM measured_namespace namespace CROSS JOIN measured_totals totals CROSS JOIN matched_contract matched
)
SELECT contract_ok AS ok,
  CASE WHEN contract_ok = 1 THEN 'ready' ELSE 'Consent 0008 requires the exact eleven-table v7 evidence contract before widening publication timestamps.' END AS message,
  owned_table_count, owned_table_engine_count, owned_column_count, owned_index_count, owned_index_part_count,
  foreign_key_count, cross_schema_foreign_key_count, crm_foreign_key_count, @consent_0008_check_count AS check_count,
  @consent_0008_check_enforcement_metadata_capable AS check_enforced_metadata_capable,
  @consent_0008_check_enforcement_metadata_mariadb AS check_enforced_metadata_mariadb,
  @consent_0008_enforced_check_count AS enforced_check_count, @consent_0008_unenforced_check_count AS unenforced_check_count,
  matched_table_contract_count
FROM evaluated;
