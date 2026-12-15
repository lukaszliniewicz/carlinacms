/*
 * Preserve millisecond publication boundaries without rewriting historical
 * timestamps or changing any document-version default, index, or check.
 */
ALTER TABLE consent_document_versions
  MODIFY effective_at DATETIME(3) NULL,
  MODIFY published_at DATETIME(3) NULL;
