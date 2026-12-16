CREATE TABLE collection_records (
  id varchar(36) NOT NULL,
  collection_id varchar(48) NOT NULL,
  locale varchar(35) NOT NULL,
  translation_group_id varchar(36) NOT NULL,
  source_id varchar(36) NULL,
  status varchar(16) NOT NULL DEFAULT 'draft',
  slug varchar(180) NULL,
  title varchar(255) NOT NULL,
  sort_key int NOT NULL DEFAULT 0,
  tags json NOT NULL,
  payload json NOT NULL,
  needs_review boolean NOT NULL DEFAULT false,
  translation_status varchar(24) NOT NULL DEFAULT 'current',
  source_content_hash varchar(64) NULL,
  source_snapshot json NULL,
  lock_version int NOT NULL DEFAULT 1,
  created_by varchar(36) NULL,
  created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY collection_records_slug_unique (collection_id, locale, slug),
  UNIQUE KEY collection_records_group_locale_unique (translation_group_id, locale),
  KEY collection_records_order_idx (collection_id, locale, sort_key),
  KEY collection_records_source_idx (source_id),
  CONSTRAINT collection_records_locale_site_locales_code_fk
    FOREIGN KEY (locale) REFERENCES site_locales (code)
) ENGINE=InnoDB;

CREATE TABLE collection_publications (
  id varchar(36) NOT NULL,
  record_id varchar(36) NOT NULL,
  collection_id varchar(48) NOT NULL,
  locale varchar(35) NOT NULL,
  slug varchar(180) NULL,
  title varchar(255) NOT NULL,
  tags json NOT NULL,
  snapshot json NOT NULL,
  published_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  first_published_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_by varchar(36) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY collection_publications_record_unique (record_id),
  UNIQUE KEY collection_publications_slug_unique (collection_id, locale, slug),
  KEY collection_publications_date_idx (collection_id, locale, first_published_at),
  CONSTRAINT collection_publications_record_id_collection_records_id_fk
    FOREIGN KEY (record_id) REFERENCES collection_records (id) ON DELETE CASCADE,
  CONSTRAINT collection_publications_locale_site_locales_code_fk
    FOREIGN KEY (locale) REFERENCES site_locales (code)
) ENGINE=InnoDB;
