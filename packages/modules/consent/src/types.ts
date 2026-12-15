/** Browser-safe vocabulary for the neutral consent-document foundation. */
export type ConsentDocumentKind =
  'terms' | 'privacy-notice' | 'purpose-notice' | 'other';

export type ConsentDocumentVersionState = 'draft' | 'published' | 'retired';

export type ConsentReceiptKind = 'presented' | 'acknowledged';

export type ConsentPurposeAction = 'granted' | 'withdrawn';

export type ConsentChannelCode =
  'web' | 'admin' | 'api' | 'email' | 'sms' | 'system' | 'import';

export type ConsentPrivacyOperation =
  | 'export'
  | 'restrict'
  | 'anonymize'
  | 'place-legal-hold'
  | 'release-legal-hold';

export type ConsentPrivacyOutcome =
  'completed' | 'pending' | 'blocked' | 'unavailable' | 'not-found';

export type ConsentSubjectState = 'active' | 'restricted' | 'anonymized';

/** A catalogue code whose legal meaning is supplied by the installation. */
export type ConsentCatalogueCode = string & {
  readonly __consentCatalogueCode: unique symbol;
};

/** Central message-catalogue keys, never hardcoded legal prose. */
export type ConsentMessageKey = string & {
  readonly __consentMessageKey: unique symbol;
};
