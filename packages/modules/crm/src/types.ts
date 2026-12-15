/**
 * Browser-safe vocabulary for the private CRM directory. These types model
 * only bounded presentation metadata; records, lookup keys, and services stay
 * server-only until an explicitly authorized private projection is added.
 */
export type CrmPartyKind = 'person' | 'organization';

export type CrmPartyState = 'active' | 'restricted' | 'anonymized' | 'merged';

export type CrmNamePurpose = 'display' | 'legal' | 'alias';

export type CrmContactPointKind = 'email' | 'phone';

export type CrmAddressRole = 'home' | 'billing' | 'business' | 'other';

export type CrmInteractionKind =
  'note' | 'email' | 'phone' | 'meeting' | 'system';

export type CrmInteractionSensitivity = 'personal' | 'restricted';

/**
 * A deliberately small private/personal staff projection. It contains no
 * contact or address data, but is never safe for anonymous pages, logs, SEO,
 * or analytics payloads.
 */
export interface CrmPartySummary {
  id: string;
  kind: CrmPartyKind;
  state: CrmPartyState;
  displayName: string;
  preferredLocale?: string;
}
