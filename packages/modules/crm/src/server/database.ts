import type { MySql2Database } from 'drizzle-orm/mysql2';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import {
  crmAddresses,
  crmContactPoints,
  crmInteractions,
  crmPartyMergeRedirects,
  crmPartyMergeReviews,
  crmPartyLegalHoldState,
  crmParties,
  crmPartyAddresses,
  crmPartyNames,
  crmPartyPrivacyActionBlockers,
  crmPartyPrivacyActionFields,
  crmPartyPrivacyActions,
  crmPartyPrivacyOperationReviews,
  crmPartySources,
  crmPartyRelationships,
  crmTags,
  crmPartyTags
} from './db-schema';

export type CrmSchema = typeof coreSchema & {
  readonly crmAddresses: typeof crmAddresses;
  readonly crmContactPoints: typeof crmContactPoints;
  readonly crmInteractions: typeof crmInteractions;
  readonly crmPartyMergeRedirects: typeof crmPartyMergeRedirects;
  readonly crmPartyMergeReviews: typeof crmPartyMergeReviews;
  readonly crmPartyLegalHoldState: typeof crmPartyLegalHoldState;
  readonly crmParties: typeof crmParties;
  readonly crmPartyAddresses: typeof crmPartyAddresses;
  readonly crmPartyNames: typeof crmPartyNames;
  readonly crmPartyPrivacyActionBlockers: typeof crmPartyPrivacyActionBlockers;
  readonly crmPartyPrivacyActionFields: typeof crmPartyPrivacyActionFields;
  readonly crmPartyPrivacyActions: typeof crmPartyPrivacyActions;
  readonly crmPartyPrivacyOperationReviews: typeof crmPartyPrivacyOperationReviews;
  readonly crmPartySources: typeof crmPartySources;
  readonly crmPartyRelationships: typeof crmPartyRelationships;
  readonly crmTags: typeof crmTags;
  readonly crmPartyTags: typeof crmPartyTags;
};

/** Installation-composed Drizzle database type for server-only CRM runtime wiring. */
export type CrmDatabase = MySql2Database<CrmSchema>;
