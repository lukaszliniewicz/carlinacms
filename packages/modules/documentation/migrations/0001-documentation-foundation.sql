CREATE TABLE documentation_configuration (
  id VARCHAR(32) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  slug VARCHAR(180) NOT NULL DEFAULT 'docs',
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT documentation_configuration_pk PRIMARY KEY (id)
);

INSERT INTO documentation_configuration (
  id,
  enabled,
  slug,
  lock_version
) VALUES ('documentation', TRUE, 'docs', 1);

CREATE TABLE documentation_entries (
  page_group_id VARCHAR(36) NOT NULL,
  parent_page_group_id VARCHAR(36) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  navigation_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  audiences JSON NULL,
  minimum_version VARCHAR(64) NULL,
  related_tools JSON NULL,
  lock_version INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT documentation_entries_pk PRIMARY KEY (page_group_id),
  CONSTRAINT documentation_entries_page_group_fk
    FOREIGN KEY (page_group_id) REFERENCES page_groups(id) ON DELETE CASCADE,
  CONSTRAINT documentation_entries_parent_fk
    FOREIGN KEY (parent_page_group_id)
      REFERENCES documentation_entries(page_group_id) ON DELETE SET NULL,
  INDEX documentation_entries_parent_order_idx (
    parent_page_group_id,
    sort_order,
    page_group_id
  ),
  INDEX documentation_entries_navigation_idx (
    navigation_hidden,
    sort_order
  )
);
