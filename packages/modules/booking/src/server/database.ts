import type { MySql2Database } from 'drizzle-orm/mysql2';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import {
  bookingAvailabilityBlocks,
  bookingCancellationRequests,
  bookingCommandReceipts,
  bookingQuotes,
  bookingPricingPlans,
  bookingPricingRules,
  bookingResources,
  bookingHolds,
  bookingPaymentHolds,
  bookingPaymentSchedules,
  bookingPaymentScheduleItems,
  bookingPaymentSettlementReceipts,
  bookingPaymentReconciliationCases,
  bookingReservations,
  bookingReservationPolicies,
  bookingReservationIntakes,
  bookingReservationGuestSnapshots,
  bookingReservationSpecialWishes,
  bookingReservationLegalReceiptSnapshots,
  bookingPrivacyActions,
  bookingPrivacyActionBlockers,
  bookingPartyLegalHoldStates,
  bookingReservationRetainedLegalEvidence,
  bookingPublicReservationCompletionProofs,
  bookingCommunicationDispatches
} from './db-schema';

export type BookingSchema = typeof coreSchema & {
  readonly bookingCancellationRequests: typeof bookingCancellationRequests;
  readonly bookingResources: typeof bookingResources;
  readonly bookingAvailabilityBlocks: typeof bookingAvailabilityBlocks;
  readonly bookingPricingPlans: typeof bookingPricingPlans;
  readonly bookingPricingRules: typeof bookingPricingRules;
  readonly bookingCommandReceipts: typeof bookingCommandReceipts;
  readonly bookingQuotes: typeof bookingQuotes;
  readonly bookingHolds: typeof bookingHolds;
  readonly bookingPaymentHolds: typeof bookingPaymentHolds;
  readonly bookingPaymentSchedules: typeof bookingPaymentSchedules;
  readonly bookingPaymentScheduleItems: typeof bookingPaymentScheduleItems;
  readonly bookingPaymentSettlementReceipts: typeof bookingPaymentSettlementReceipts;
  readonly bookingPaymentReconciliationCases: typeof bookingPaymentReconciliationCases;
  readonly bookingReservations: typeof bookingReservations;
  readonly bookingReservationPolicies: typeof bookingReservationPolicies;
  readonly bookingReservationIntakes: typeof bookingReservationIntakes;
  readonly bookingReservationGuestSnapshots: typeof bookingReservationGuestSnapshots;
  readonly bookingReservationSpecialWishes: typeof bookingReservationSpecialWishes;
  readonly bookingReservationLegalReceiptSnapshots: typeof bookingReservationLegalReceiptSnapshots;
  readonly bookingPrivacyActions: typeof bookingPrivacyActions;
  readonly bookingPrivacyActionBlockers: typeof bookingPrivacyActionBlockers;
  readonly bookingPartyLegalHoldStates: typeof bookingPartyLegalHoldStates;
  readonly bookingReservationRetainedLegalEvidence: typeof bookingReservationRetainedLegalEvidence;
  readonly bookingPublicReservationCompletionProofs: typeof bookingPublicReservationCompletionProofs;
  readonly bookingCommunicationDispatches: typeof bookingCommunicationDispatches;
};
export type BookingDatabase = MySql2Database<BookingSchema>;
