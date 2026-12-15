import type { MySql2Database } from 'drizzle-orm/mysql2';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import {
  consentDocumentLocalizations,
  consentDocumentReceipts,
  consentDocuments,
  consentDocumentVersions,
  consentLegalHoldStates,
  consentPrivacyActionBlockers,
  consentPrivacyActions,
  consentPreferenceActions,
  consentPurposeEvents,
  consentPurposes,
  consentSubjects
} from './db-schema';

export type ConsentSchema = typeof coreSchema & {
  readonly consentDocumentLocalizations: typeof consentDocumentLocalizations;
  readonly consentDocumentReceipts: typeof consentDocumentReceipts;
  readonly consentDocuments: typeof consentDocuments;
  readonly consentDocumentVersions: typeof consentDocumentVersions;
  readonly consentLegalHoldStates: typeof consentLegalHoldStates;
  readonly consentPrivacyActionBlockers: typeof consentPrivacyActionBlockers;
  readonly consentPrivacyActions: typeof consentPrivacyActions;
  readonly consentPreferenceActions: typeof consentPreferenceActions;
  readonly consentPurposeEvents: typeof consentPurposeEvents;
  readonly consentPurposes: typeof consentPurposes;
  readonly consentSubjects: typeof consentSubjects;
};

/** Installation-composed Drizzle database type for server-only consent wiring. */
export type ConsentDatabase = MySql2Database<ConsentSchema>;
