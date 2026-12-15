CREATE TABLE news_authors (
  id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NULL,
  person_reference VARCHAR(191) NULL,
  portrait_media_id VARCHAR(36) NULL,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT news_authors_pk PRIMARY KEY (id),
  CONSTRAINT news_authors_user_fk
    FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE SET NULL,
  CONSTRAINT news_authors_portrait_fk
    FOREIGN KEY (portrait_media_id) REFERENCES media_assets(id) ON DELETE SET NULL,
  CONSTRAINT news_authors_user_unique UNIQUE (user_id),
  INDEX news_authors_person_idx (person_reference),
  INDEX news_authors_portrait_idx (portrait_media_id)
);

CREATE TABLE news_author_localizations (
  id VARCHAR(36) NOT NULL,
  author_id VARCHAR(36) NOT NULL,
  locale VARCHAR(35) NOT NULL,
  display_name VARCHAR(180) NOT NULL,
  biography_html LONGTEXT NULL,
  portrait_alt VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT news_author_localizations_pk PRIMARY KEY (id),
  CONSTRAINT news_author_localizations_author_fk
    FOREIGN KEY (author_id) REFERENCES news_authors(id) ON DELETE CASCADE,
  CONSTRAINT news_author_localizations_locale_fk
    FOREIGN KEY (locale) REFERENCES site_locales(code) ON DELETE CASCADE,
  CONSTRAINT news_author_localizations_author_locale_unique
    UNIQUE (author_id, locale),
  INDEX news_author_localizations_locale_idx (locale)
);

ALTER TABLE content_entries
  ADD COLUMN attribution_mode VARCHAR(16) NOT NULL DEFAULT 'none',
  ADD COLUMN author_profile_id VARCHAR(36) NULL;

UPDATE content_entries
SET attribution_mode = CASE
  WHEN author_name IS NULL OR TRIM(author_name) = '' THEN 'none'
  ELSE 'byline'
END;

ALTER TABLE content_entries
  ADD CONSTRAINT content_entries_author_profile_fk
    FOREIGN KEY (author_profile_id) REFERENCES news_authors(id) ON DELETE SET NULL,
  ADD INDEX content_entries_author_profile_idx (author_profile_id);
