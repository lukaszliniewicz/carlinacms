SELECT
  CASE WHEN
    (SELECT COUNT(*) FROM information_schema.tables AS tables
      WHERE tables.table_schema = DATABASE()
        AND tables.table_name = 'site_locales'
        AND UPPER(tables.engine) = 'INNODB') = 1
    AND
    (SELECT COUNT(*) FROM information_schema.columns AS columns_
      WHERE columns_.table_schema = DATABASE()
        AND columns_.table_name = 'site_locales'
        AND columns_.column_name = 'code'
        AND LOWER(columns_.column_type) = 'varchar(35)'
        AND columns_.is_nullable = 'NO'
        AND columns_.character_set_name = @@character_set_database
        AND columns_.collation_name = @@collation_database) = 1
    AND
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name)
      ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE()
        AND table_name = 'site_locales'
        AND index_name = 'PRIMARY') = '0:code'
    AND
    (SELECT COUNT(*) FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name IN (
          'crm_parties', 'crm_party_names', 'crm_contact_points',
          'crm_addresses', 'crm_party_addresses', 'crm_party_relationships',
          'crm_tags', 'crm_party_tags', 'crm_interactions',
          'crm_party_sources'
        )) = 0
  THEN 1 ELSE 0 END AS ok,
  CASE WHEN
    (SELECT COUNT(*) FROM information_schema.tables AS tables
      WHERE tables.table_schema = DATABASE()
        AND tables.table_name = 'site_locales'
        AND UPPER(tables.engine) = 'INNODB') = 1
    AND
    (SELECT COUNT(*) FROM information_schema.columns AS columns_
      WHERE columns_.table_schema = DATABASE()
        AND columns_.table_name = 'site_locales'
        AND columns_.column_name = 'code'
        AND LOWER(columns_.column_type) = 'varchar(35)'
        AND columns_.is_nullable = 'NO'
        AND columns_.character_set_name = @@character_set_database
        AND columns_.collation_name = @@collation_database) = 1
    AND
    (SELECT GROUP_CONCAT(CONCAT(non_unique, ':', column_name)
      ORDER BY seq_in_index SEPARATOR ',')
      FROM information_schema.statistics
      WHERE table_schema = DATABASE()
        AND table_name = 'site_locales'
        AND index_name = 'PRIMARY') = '0:code'
    AND
    (SELECT COUNT(*) FROM information_schema.tables
      WHERE table_schema = DATABASE()
        AND table_name IN (
          'crm_parties', 'crm_party_names', 'crm_contact_points',
          'crm_addresses', 'crm_party_addresses', 'crm_party_relationships',
          'crm_tags', 'crm_party_tags', 'crm_interactions',
          'crm_party_sources'
        )) = 0
  THEN 'ready'
  ELSE 'site_locales must be an InnoDB VARCHAR(35) primary-key locale table using the database character set and collation; CRM directory tables must be absent.'
  END AS message;
