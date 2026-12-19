import type {
  BookingAvailabilityBlockSummary,
  BookingHoldDetail,
  BookingHoldSummary,
  BookingReservationDetail,
  BookingReservationSummary,
  BookingResourceSummary
} from '../types';
import type {
  BookingPricingBasis,
  BookingPricingFailure,
  BookingPricingResult,
  BookingPricingRuleKind
} from '../pricing';
import type { BookingQuoteSnapshotAny } from './quote-snapshot';
import type { BookingDatabase } from './database';
import type {
  BookingReservationBalanceDue,
  BookingReservationCancellation,
  BookingReservationDeposit,
  BookingReservationSecurityDeposit,
  BookingReservationPolicySnapshot
} from './reservation-policy';
import type {
  BookingGuestSnapshot,
  BookingLegalReceiptSnapshot
} from './reservation-intake';
import type { BookingCommunicationDispatchConfiguration } from './communication-dispatch';
import type {
  BookingPublicReservationResumeCarrier,
  BookingPublicReservationResumeReview,
  BookingPublicReservationResumeTokenMaterial
} from './public-reservation-resume';
import { BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND } from '../public/contracts';

export interface BookingAdminActor {
  readonly userId: string;
  readonly ipAddress: string;
  readonly surface: 'admin' | 'mcp';
}

/**
 * Installation-only actor for the trusted Booking intake participant. It is
 * deliberately not a browser/user actor: CRM and Consent retain ownership of
 * public identity and legal receipt creation.
 */
export interface BookingSystemActor {
  readonly surface: 'system';
  readonly systemActorId: string;
}

export type BookingActor = BookingAdminActor | BookingSystemActor;

export interface BookingClock {
  now(): Date;
}

export interface BookingIdFactory {
  next(): string;
}

export interface BookingServiceOptions {
  readonly database: BookingDatabase;
  readonly clock?: BookingClock;
  readonly idFactory?: BookingIdFactory;
  readonly repository?: BookingRepository;
  /**
   * Optional installation-owned atomic confirmation communications. A
   * custom repository owns its own persistence behavior and therefore cannot
   * be combined with this default-repository configuration.
   */
  readonly communication?: BookingCommunicationDispatchConfiguration;
}

/** Server-only operation identity for the atomic public preparation command. */
export const BOOKING_PUBLIC_RESERVATION_PREPARATION_OPERATION_ID =
  'booking.public-reservation.prepare' as const;

export type BookingPublicReservationPricingPaymentMode = 'deposit' | 'full';

/** Closed, non-PII public reservation preparation input. */
export interface BookingPublicReservationPreparationInput {
  readonly resourceId: unknown;
  readonly correlationId: unknown;
  readonly arrival: unknown;
  readonly departure: unknown;
  readonly adults: unknown;
  readonly children: unknown;
  readonly pets: unknown;
}

/** Server-composed variant; it accepts keyed hash material, never a raw token. */
export interface BookingPublicReservationResumePreparationInput extends BookingPublicReservationPreparationInput {
  readonly resumeToken: unknown;
  readonly resumeLocale: unknown;
}

/** Opaque active hold returned alongside a draft or prepared intake. */
export interface BookingPublicReservationPreparationHold {
  readonly id: string;
  readonly version: number;
  readonly expiresAt: string;
}

/**
 * Progress returned by the atomic public preparation command. A replay may
 * resume after downstream intake preparation or public completion without a
 * separate workflow ledger.
 */
export type BookingPublicReservationPreparation =
  | {
      readonly state: 'draft';
      readonly intake: BookingReservationIntakeDetail;
      readonly hold: BookingPublicReservationPreparationHold;
    }
  | {
      readonly state: 'prepared';
      readonly intake: BookingReservationIntakeDetail;
      readonly hold: BookingPublicReservationPreparationHold;
    }
  | {
      readonly state: 'confirmed';
      readonly confirmation: BookingPublicReservationConfirmation;
    };

export interface BookingPublicReservationPreparationServiceOptions extends BookingServiceOptions {
  readonly systemActor: BookingSystemActor;
  readonly pricingPaymentMode: BookingPublicReservationPricingPaymentMode;
  readonly publicHoldDurationSeconds: number;
}

export interface BookingProtectedIntakeEvidence {
  /** Protection produced with the active key and used for new receipts. */
  readonly currentKey: string;
  /** Active-key protection first, followed by bounded legacy-key candidates. */
  readonly activeKeys: readonly string[];
}

/**
 * Installation-owned keyed protection for deletion-eligible intake evidence.
 * Implementations must use a purpose-separated keyed MAC and must never fall
 * back to an unkeyed digest when key material is unavailable.
 */
export interface BookingIntakeEvidenceProtector {
  protect(input: {
    readonly purpose: 'reservation-intake-prepare';
    readonly canonicalEvidence: string;
  }): Promise<BookingProtectedIntakeEvidence>;
}

export interface BookingReservationIntakeServiceOptions extends BookingServiceOptions {
  readonly evidenceProtector: BookingIntakeEvidenceProtector;
}

export type BookingResult<T> =
  | {
      readonly ok: true;
      readonly status: 200 | 201;
      readonly data: T;
      /**
       * True when an earlier command with the same operation/request ID and
       * payload was recognized. `data` is the entity's current projection,
       * not a frozen copy of the original command response.
       */
      readonly replayed: boolean;
    }
  | {
      readonly ok: false;
      readonly status: 400 | 403 | 404 | 409 | 503;
      readonly code:
        | 'invalid-input'
        | 'forbidden'
        | 'not-found'
        | 'conflict'
        | 'booking.changed_elsewhere'
        | 'unavailable';
      readonly message: string;
    };

/** Public create input. Entity IDs are generated by the repository. */
export interface BookingResourceCreateInput {
  readonly code: unknown;
  readonly label: unknown;
  readonly timezone: unknown;
  readonly currency: unknown;
}

/** Public update input. The resource ID is carried by the operation path. */
export interface BookingResourceUpdateInput {
  readonly code: unknown;
  readonly label: unknown;
  readonly timezone: unknown;
  readonly currency: unknown;
}

/** Public block-create input. The block ID is generated by the repository. */
export interface BookingBlockCreateInput {
  readonly resourceId: unknown;
  readonly origin: unknown;
  readonly sourceCode: unknown;
  readonly sourceKey: unknown;
  readonly startDate: unknown;
  readonly endDate: unknown;
}

export type BookingPricingPlanState = 'draft' | 'active' | 'retired';

/** SQL lifecycle projection; deliberately separate from browser-safe evaluator types. */
export interface BookingPricingPlanSummary {
  readonly id: string;
  readonly resourceId: string;
  readonly label: string;
  readonly currency: string;
  readonly state: BookingPricingPlanState;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly publishedAt?: string;
  readonly retiredAt?: string;
}

export interface BookingPricingRuleRecord {
  readonly id: string;
  readonly version: number;
  readonly priority: number;
  readonly kind: BookingPricingRuleKind;
  readonly rateMinor?: number;
  readonly startDate?: string;
  readonly endDate?: string;
  readonly overrideDate?: string;
  readonly weekdays?: readonly number[];
  readonly basis?: BookingPricingBasis;
  readonly amountMinor?: number;
  readonly minGuests?: number;
  readonly maxGuests?: number;
  readonly includedGuests?: number;
  readonly minimumNights?: number;
  readonly dateMatch?: 'arrival' | 'any-night';
  readonly discountMode?: 'fixed-minor' | 'basis-points';
  readonly basisPoints?: number;
}

export interface BookingPricingPlanDetail extends BookingPricingPlanSummary {
  readonly rules: readonly BookingPricingRuleRecord[];
}

export type BookingQuoteStatus = 'offered' | 'expired';

export interface BookingQuoteSummary {
  readonly id: string;
  readonly resourceId: string;
  readonly resourceVersion: number;
  readonly resourceCode: string;
  readonly resourceLabel: string;
  readonly resourceTimezone: string;
  readonly resourceCurrency: string;
  readonly pricingPlanId: string;
  readonly pricingPlanVersion: number;
  readonly reservationPolicyId?: string;
  readonly reservationPolicyVersion?: number;
  readonly reservationPolicyHash?: string;
  readonly evaluatorVersion: string;
  readonly snapshotVersion: string;
  readonly snapshotHash: string;
  readonly arrival: string;
  readonly departure: string;
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
  readonly payment: 'deposit' | 'full';
  readonly accommodationTotalMinor: number;
  readonly mandatoryFeesTotalMinor: number;
  readonly discountTotalMinor: number;
  readonly grandTotalMinor: number;
  readonly issuedAt: string;
  readonly offerExpiresAt?: string;
  readonly status: BookingQuoteStatus;
}

export interface BookingQuoteDetail extends BookingQuoteSummary {
  readonly snapshot: BookingQuoteSnapshotAny;
}

export type BookingReservationPolicyState = 'draft' | 'active' | 'retired';

export interface BookingReservationPolicySummary {
  readonly id: string;
  readonly resourceId: string;
  readonly label: string;
  readonly state: BookingReservationPolicyState;
  /** Immutable content revision captured by quotes and the snapshot. */
  readonly version: number;
  /** Mutable lifecycle revision used only for optimistic locking. */
  readonly lockVersion: number;
  readonly snapshotVersion: string;
  readonly snapshotHash: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly publishedAt?: string;
  readonly retiredAt?: string;
}

export interface BookingReservationPolicyDetail extends BookingReservationPolicySummary {
  readonly snapshot: BookingReservationPolicySnapshot;
}

export interface BookingReservationPolicyCreateInput {
  readonly resourceId: unknown;
  readonly label: unknown;
  readonly deposit: unknown;
  readonly balanceDue: unknown;
  readonly cancellation: unknown;
  readonly securityDeposit?: unknown;
}

export interface BookingReservationPolicyReplaceInput {
  readonly policyId: unknown;
  readonly label: unknown;
  readonly deposit: unknown;
  readonly balanceDue: unknown;
  readonly cancellation: unknown;
  readonly securityDeposit?: unknown;
  readonly lockVersion: unknown;
}

export interface BookingReservationPolicyMutationInput {
  readonly policyId: unknown;
  readonly lockVersion: unknown;
}

export interface BookingNormalizedReservationPolicyInput {
  readonly label: string;
  readonly deposit: BookingReservationDeposit;
  readonly balanceDue: BookingReservationBalanceDue;
  readonly cancellation: BookingReservationCancellation;
  readonly securityDeposit?: BookingReservationSecurityDeposit;
}

export interface BookingQuoteIssueInput {
  readonly resourceId: unknown;
  readonly request: BookingPricingFactsInput;
  readonly offerExpiresAt?: unknown;
}

export interface BookingHoldCreateInput {
  readonly quoteId: unknown;
  readonly expiresAt: unknown;
}

export interface BookingHoldExtendInput {
  readonly holdId: unknown;
  readonly lockVersion: unknown;
  readonly expiresAt: unknown;
}

export interface BookingHoldMutationInput {
  readonly holdId: unknown;
  readonly lockVersion: unknown;
}

export interface BookingHoldListInput {
  readonly resourceId?: unknown;
  readonly limit?: unknown;
}

export interface BookingHoldReadInput {
  readonly holdId?: unknown;
}

export interface BookingReservationListInput {
  readonly resourceId?: unknown;
  readonly limit?: unknown;
  readonly before?: unknown;
}

/** Normalized, exclusive keyset cursor for the private reservation list. */
export interface BookingNormalizedReservationCursor {
  readonly createdAt: Date;
  readonly id: string;
}

export interface BookingReservationReadInput {
  readonly reservationId?: unknown;
}

/** Optimistic-lock input shared by the two private stay lifecycle commands. */
export interface BookingReservationMutationInput {
  readonly reservationId: unknown;
  readonly expectedVersion: unknown;
}

export interface BookingReservationIntakeBeginInput {
  readonly holdId: unknown;
  readonly lockVersion: unknown;
}

export interface BookingReservationIntakePrepareInput {
  readonly intakeId: unknown;
  readonly lockVersion: unknown;
  readonly partyId: unknown;
  readonly partyVersion: unknown;
  readonly guestSnapshot: unknown;
  readonly legalReceipts: unknown;
  readonly specialWishes?: unknown;
}

export interface BookingReservationIntakeConfirmInput {
  readonly intakeId: unknown;
  readonly lockVersion: unknown;
}

/** Opaque proof returned only after a public reservation is durably complete. */
export interface BookingPublicReservationHandoffProof {
  readonly id: string;
  readonly kind: typeof BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND;
}

/** Internal coordinator result; the public operation exposes only the proof. */
export interface BookingPublicReservationConfirmation {
  readonly reservation: BookingReservationDetail;
  readonly durableHandoffProof: BookingPublicReservationHandoffProof;
}

/** Server-derived intake identity and guard-owned correlation for public completion. */
export interface BookingPublicReservationConfirmInput {
  readonly intakeId: unknown;
  readonly lockVersion: unknown;
  readonly correlationId: unknown;
  /** Server-derived protocol identity; browser input never carries this. */
  readonly protocolId?: unknown;
}

export interface BookingPublicReservationHandoffVerificationInput {
  readonly proofId: unknown;
  readonly proofKind: unknown;
  readonly protocolId: unknown;
  readonly correlationId: unknown;
}

/** Server-only durable-offer verifier input for the public-protocol guard. */
export interface BookingPublicReservationResumeHandoffVerificationInput {
  readonly proofId: unknown;
  readonly proofKind: unknown;
  readonly protocolId: unknown;
  readonly correlationId: unknown;
}

export type BookingReservationIntakeState = 'draft' | 'prepared' | 'confirmed';
export type BookingReservationIntakePrivacyState =
  'active' | 'restricted' | 'anonymized';

/** Server-only, intentionally redacted intake projection. */
export interface BookingReservationIntakeDetail {
  readonly id: string;
  readonly resourceId: string;
  readonly holdId: string;
  readonly quoteId: string;
  readonly quoteSnapshotHash: string;
  readonly arrival: string;
  readonly departure: string;
  readonly state: BookingReservationIntakeState;
  /** Retention lifecycle is independent from the reservation lifecycle. */
  readonly privacyState: BookingReservationIntakePrivacyState;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly preparedAt?: string;
  readonly confirmedAt?: string;
  readonly anonymizedAt?: string;
  readonly partyId?: string;
  readonly partyVersion?: number;
  readonly snapshotVersion?: string;
  readonly snapshotHash?: string;
}

export interface BookingNormalizedReservationIntakePrepareInput {
  readonly intakeId: string;
  readonly lockVersion: number;
  readonly partyId: string;
  readonly partyVersion: number;
  readonly guestSnapshot: BookingGuestSnapshot;
  readonly legalReceipts: readonly BookingLegalReceiptSnapshot[];
  readonly specialWishes?: string;
  /** Keyed fingerprints only: no PII or raw child snapshots enter receipts. */
  readonly evidenceFingerprints: readonly string[];
}

export interface BookingNormalizedHoldCreateInput {
  readonly quoteId: string;
  readonly expiresAt: Date;
}

export interface BookingNormalizedHoldExtendInput {
  readonly holdId: string;
  readonly lockVersion: number;
  readonly expiresAt: Date;
}

export interface BookingNormalizedQuoteIssueInput {
  readonly resourceId: string;
  readonly facts: BookingNormalizedPricingFacts;
  readonly offerExpiresAt?: Date;
}

export interface BookingNormalizedPublicReservationPreparationInput {
  readonly resourceId: string;
  readonly correlationId: string;
  readonly facts: BookingNormalizedPricingFacts;
  readonly publicHoldDurationSeconds: number;
  /** Optional server-only bearer material; never supplied by the browser. */
  readonly resumeFlow?: BookingNormalizedPublicReservationResumeFlowCreate;
}

export interface BookingNormalizedPublicReservationResumeFlowCreate {
  readonly token: BookingPublicReservationResumeTokenMaterial;
  readonly locale: string;
}

export interface BookingPublicReservationResumeResolution {
  readonly review: BookingPublicReservationResumeReview;
  /** Server-only current draft identity for intake preparation; never serialize to the browser. */
  readonly preparation: Extract<
    BookingPublicReservationPreparation,
    { readonly state: 'draft' | 'prepared' }
  >;
  readonly carrier: BookingPublicReservationResumeCarrier;
}

/** Server-only recovery after confirmation committed but its response was lost. */
export interface BookingPublicReservationResumeCompletionRecovery {
  readonly durableHandoffProof: BookingPublicReservationHandoffProof;
}

/** Evaluation failures are returned like pricing preview and never stored. */
export type BookingQuoteIssueData = BookingQuoteDetail | BookingPricingFailure;

/** Public rule writes never accept caller-controlled IDs or versions. */
export type BookingPricingRuleInput = Readonly<Record<string, unknown>>;

export interface BookingPricingPlanCreateInput {
  readonly resourceId: unknown;
  readonly label: unknown;
  readonly currency: unknown;
}

export interface BookingPricingPlanListInput {
  readonly resourceId?: unknown;
  readonly limit?: unknown;
}

export interface BookingPricingPlanReadInput {
  readonly planId?: unknown;
}

export interface BookingPricingPlanReplaceRulesInput {
  readonly planId: unknown;
  readonly rules: unknown;
  readonly lockVersion: unknown;
}

export interface BookingPricingPlanPreviewInput {
  readonly planId: unknown;
  readonly request: BookingPricingFactsInput;
}

export interface BookingPricingPlanMutationInput {
  readonly planId: unknown;
  readonly lockVersion: unknown;
}

export interface BookingNormalizedPricingPlanCreateInput {
  readonly resourceId: string;
  readonly label: string;
  readonly currency: string;
}

export type BookingNormalizedPricingRule =
  | {
      readonly kind: 'nightly-base';
      readonly priority: number;
      readonly rateMinor: number;
      readonly weekdays?: readonly number[];
    }
  | {
      readonly kind: 'nightly-season';
      readonly priority: number;
      readonly startDate: string;
      readonly endDate: string;
      readonly rateMinor: number;
      readonly weekdays?: readonly number[];
    }
  | {
      readonly kind: 'nightly-date-override';
      readonly priority: number;
      readonly overrideDate: string;
      readonly rateMinor: number;
    }
  | {
      readonly kind: 'minimum-stay';
      readonly dateMatch?: 'arrival' | 'any-night';
      readonly priority: number;
      readonly startDate?: string;
      readonly endDate?: string;
      readonly weekdays?: readonly number[];
      readonly minimumNights: number;
    }
  | {
      readonly kind: 'cleaning-fee';
      readonly priority: number;
      readonly basis: BookingPricingBasis;
      readonly amountMinor: number;
      readonly minGuests?: number;
      readonly maxGuests?: number;
    }
  | {
      readonly kind: 'occupancy-surcharge';
      readonly priority: number;
      readonly basis: BookingPricingBasis;
      readonly includedGuests: number;
      readonly amountMinor: number;
    }
  | {
      readonly kind: 'pet-surcharge';
      readonly priority: number;
      readonly basis: BookingPricingBasis;
      readonly amountMinor: number;
    }
  | {
      readonly kind: 'length-of-stay-discount';
      readonly priority: number;
      readonly minimumNights: number;
      readonly basisPoints: number;
    }
  | {
      readonly kind: 'stay-discount-exclusion';
      readonly priority: number;
      readonly startDate: string;
      readonly endDate: string;
    }
  | {
      readonly kind: 'full-payment-discount';
      readonly priority: number;
      readonly discountMode: 'fixed-minor' | 'basis-points';
      readonly amountMinor?: number;
      readonly basisPoints?: number;
    };

export interface BookingPricingFactsInput {
  readonly arrival: unknown;
  readonly departure: unknown;
  readonly adults: unknown;
  readonly children: unknown;
  readonly pets: unknown;
  readonly payment: unknown;
}

export interface BookingNormalizedPricingFacts {
  readonly arrival: string;
  readonly departure: string;
  readonly adults: number;
  readonly children: number;
  readonly pets: number;
  readonly payment: 'deposit' | 'full';
}

export interface BookingRepository {
  listResources(limit: number): Promise<readonly BookingResourceSummary[]>;
  readResource(resourceId: string): Promise<BookingResourceSummary | null>;
  listBlocks(
    resourceId: string,
    limit: number
  ): Promise<readonly BookingAvailabilityBlockSummary[] | null>;
  createResource(
    input: BookingNormalizedResourceInput,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingResourceSummary>>;
  updateResource(
    resourceId: string,
    input: BookingNormalizedResourceInput,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingResourceSummary>>;
  archiveResource(
    resourceId: string,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingResourceSummary>>;
  createBlock(
    input: BookingNormalizedBlockInput,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingAvailabilityBlockSummary>>;
  releaseBlock(
    resourceId: string,
    blockId: string,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingAvailabilityBlockSummary>>;
  listPricingPlans(
    resourceId: string | undefined,
    limit: number
  ): Promise<BookingQuery<readonly BookingPricingPlanSummary[]>>;
  readPricingPlan(
    planId: string
  ): Promise<BookingQuery<BookingPricingPlanDetail>>;
  createPricingPlanDraft(
    input: BookingNormalizedPricingPlanCreateInput,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingPricingPlanSummary>>;
  replacePricingPlanRules(
    planId: string,
    rules: readonly BookingNormalizedPricingRule[],
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingPricingPlanDetail>>;
  previewPricingPlan(
    planId: string,
    facts: BookingNormalizedPricingFacts
  ): Promise<BookingQuery<BookingPricingResult>>;
  publishPricingPlan(
    planId: string,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingPricingPlanSummary>>;
  retirePricingPlan(
    planId: string,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingPricingPlanSummary>>;
  listReservationPolicies(
    resourceId: string | undefined,
    limit: number
  ): Promise<BookingQuery<readonly BookingReservationPolicySummary[]>>;
  readReservationPolicy(
    policyId: string
  ): Promise<BookingQuery<BookingReservationPolicyDetail>>;
  createReservationPolicyDraft(
    resourceId: string,
    input: BookingNormalizedReservationPolicyInput,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingReservationPolicySummary>>;
  replaceReservationPolicy(
    policyId: string,
    input: BookingNormalizedReservationPolicyInput,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingReservationPolicyDetail>>;
  publishReservationPolicy(
    policyId: string,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingReservationPolicySummary>>;
  retireReservationPolicy(
    policyId: string,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingReservationPolicySummary>>;
  listQuotes(
    limit: number
  ): Promise<BookingQuery<readonly BookingQuoteSummary[]>>;
  readQuote(quoteId: string): Promise<BookingQuery<BookingQuoteDetail>>;
  issueQuote(
    input: BookingNormalizedQuoteIssueInput,
    command: BookingCommandContext
  ): Promise<BookingQuoteIssueMutation>;
  preparePublicReservation(
    input: BookingNormalizedPublicReservationPreparationInput,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingPublicReservationPreparation>>;
  resolvePublicReservationResumeFlow(
    token: BookingPublicReservationResumeTokenMaterial,
    locale: string
  ): Promise<BookingQuery<BookingPublicReservationResumeResolution>>;
  /** Read-only revalidation for server-composed confirmation coordination. */
  resolvePublicReservationResumeCarrier(
    carrier: BookingPublicReservationResumeCarrier,
    locale: string
  ): Promise<BookingQuery<BookingPublicReservationResumeResolution>>;
  recoverPublicReservationResumeCompletion(
    token: BookingPublicReservationResumeTokenMaterial,
    locale: string,
    correlationId: string
  ): Promise<BookingQuery<BookingPublicReservationResumeCompletionRecovery>>;
  revokePublicReservationResumeFlow(
    carrier: BookingPublicReservationResumeCarrier,
    command: BookingCommandContext
  ): Promise<BookingMutation<{ readonly state: 'revoked' }>>;
  materializeExpiredPublicReservationResumeFlows(
    limit: number
  ): Promise<number>;
  pruneTerminalPublicReservationResumeFlows(
    retentionSeconds: number,
    limit: number
  ): Promise<number>;
  verifyPublicReservationResumeHandoff(input: {
    readonly proofId: string;
    readonly proofKind: string;
    readonly protocolId: string;
    readonly correlationId: string;
  }): Promise<boolean>;
  listHolds(
    resourceId: string | undefined,
    limit: number
  ): Promise<BookingQuery<readonly BookingHoldSummary[]>>;
  readHold(holdId: string): Promise<BookingQuery<BookingHoldDetail>>;
  createHold(
    input: BookingNormalizedHoldCreateInput,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingHoldDetail>>;
  extendHold(
    input: BookingNormalizedHoldExtendInput,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingHoldDetail>>;
  releaseHold(
    holdId: string,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingHoldDetail>>;
  listReservations(
    resourceId: string | undefined,
    limit: number,
    before?: BookingNormalizedReservationCursor
  ): Promise<BookingQuery<readonly BookingReservationSummary[]>>;
  readReservation(
    reservationId: string
  ): Promise<BookingQuery<BookingReservationDetail>>;
  readReservationIntake(
    intakeId: string
  ): Promise<BookingQuery<BookingReservationIntakeDetail>>;
  beginReservationIntake(
    holdId: string,
    expectedHoldVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingReservationIntakeDetail>>;
  prepareReservationIntake(
    input: BookingNormalizedReservationIntakePrepareInput,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingReservationIntakeDetail>>;
  confirmReservation(
    intakeId: string,
    expectedVersion: number,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingReservationDetail>>;
  transitionReservation(
    reservationId: string,
    expectedVersion: number,
    target: 'checked-in' | 'completed',
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingReservationDetail>>;
  confirmPublicReservation(
    intakeId: string,
    expectedVersion: number,
    correlationId: string,
    protocolId: string,
    command: BookingCommandContext
  ): Promise<BookingMutation<BookingPublicReservationConfirmation>>;
  verifyPublicReservationHandoff(input: {
    readonly proofId: string;
    readonly proofKind: string;
    readonly protocolId: string;
    readonly correlationId: string;
  }): Promise<boolean>;
}

export type BookingQuoteIssueMutation =
  | BookingMutation<BookingQuoteDetail>
  | { readonly kind: 'pricing-failure'; readonly value: BookingPricingFailure };

export interface BookingCommandContext {
  readonly operationId: string;
  readonly requestId: string;
  readonly requestHash: string;
  /** Current request hash first, then bounded legacy-key replay candidates. */
  readonly acceptedRequestHashes: readonly string[];
  readonly actor: BookingActor;
  readonly now: Date;
  readonly idFactory: BookingIdFactory;
}

export interface BookingNormalizedResourceInput {
  readonly code: string;
  readonly label: string;
  readonly timezone: string;
  readonly currency: string;
}

export interface BookingNormalizedBlockInput {
  readonly resourceId: string;
  /** External blocks are accepted only through the revisioned Calendar capability. */
  readonly origin: 'manual';
  readonly sourceCode: string;
  readonly sourceKey: string;
  readonly startDate: string;
  readonly endDate: string;
}

export type BookingQuery<T> =
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'not-found' | 'unavailable' };

export type BookingMutation<T> =
  | {
      readonly kind: 'ok';
      readonly value: T;
      readonly created: boolean;
      /** See {@link BookingResult}: replay data is the current projection. */
      readonly replayed: boolean;
    }
  | {
      readonly kind: 'not-found' | 'conflict' | 'unavailable';
    }
  | {
      /**
       * The record's version moved after the caller read it, while its state
       * still allowed the change. Reading again and resending can succeed,
       * unlike a `conflict`, which a refused state repeats.
       */
      readonly kind: 'changed';
    };

export interface BookingAdminService {
  listResources(
    input: { readonly limit?: unknown },
    actor: BookingAdminActor
  ): Promise<BookingResult<readonly BookingResourceSummary[]>>;
  readResource(
    input: { readonly resourceId?: unknown },
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingResourceSummary>>;
  listBlocks(
    input: { readonly resourceId?: unknown; readonly limit?: unknown },
    actor: BookingAdminActor
  ): Promise<BookingResult<readonly BookingAvailabilityBlockSummary[]>>;
  createResource(
    input: BookingResourceCreateInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingResourceSummary>>;
  updateResource(
    resourceId: unknown,
    input: BookingResourceUpdateInput,
    lockVersion: unknown,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingResourceSummary>>;
  archiveResource(
    resourceId: unknown,
    lockVersion: unknown,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingResourceSummary>>;
  createBlock(
    input: BookingBlockCreateInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingAvailabilityBlockSummary>>;
  releaseBlock(
    resourceId: unknown,
    blockId: unknown,
    lockVersion: unknown,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingAvailabilityBlockSummary>>;
  listPricingPlans(
    input: BookingPricingPlanListInput,
    actor: BookingAdminActor
  ): Promise<BookingResult<readonly BookingPricingPlanSummary[]>>;
  readPricingPlan(
    input: BookingPricingPlanReadInput,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingPricingPlanDetail>>;
  createPricingPlanDraft(
    input: BookingPricingPlanCreateInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingPricingPlanSummary>>;
  replacePricingPlanRules(
    input: BookingPricingPlanReplaceRulesInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingPricingPlanDetail>>;
  previewPricingPlan(
    input: BookingPricingPlanPreviewInput,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingPricingResult>>;
  publishPricingPlan(
    input: BookingPricingPlanMutationInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingPricingPlanSummary>>;
  retirePricingPlan(
    input: BookingPricingPlanMutationInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingPricingPlanSummary>>;
  listReservationPolicies(
    input: { readonly resourceId?: unknown; readonly limit?: unknown },
    actor: BookingAdminActor
  ): Promise<BookingResult<readonly BookingReservationPolicySummary[]>>;
  readReservationPolicy(
    input: { readonly policyId?: unknown },
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingReservationPolicyDetail>>;
  createReservationPolicyDraft(
    input: BookingReservationPolicyCreateInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingReservationPolicySummary>>;
  replaceReservationPolicy(
    input: BookingReservationPolicyReplaceInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingReservationPolicyDetail>>;
  publishReservationPolicy(
    input: BookingReservationPolicyMutationInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingReservationPolicySummary>>;
  retireReservationPolicy(
    input: BookingReservationPolicyMutationInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingReservationPolicySummary>>;
  listQuotes(
    input: { readonly limit?: unknown },
    actor: BookingAdminActor
  ): Promise<BookingResult<readonly BookingQuoteSummary[]>>;
  readQuote(
    input: { readonly quoteId?: unknown },
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingQuoteDetail>>;
  issueQuote(
    input: BookingQuoteIssueInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingQuoteIssueData>>;
  listHolds(
    input: BookingHoldListInput,
    actor: BookingAdminActor
  ): Promise<BookingResult<readonly BookingHoldSummary[]>>;
  readHold(
    input: BookingHoldReadInput,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingHoldDetail>>;
  createHold(
    input: BookingHoldCreateInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingHoldDetail>>;
  extendHold(
    input: BookingHoldExtendInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingHoldDetail>>;
  releaseHold(
    input: BookingHoldMutationInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingHoldDetail>>;
  listReservations(
    input: BookingReservationListInput,
    actor: BookingAdminActor
  ): Promise<BookingResult<readonly BookingReservationSummary[]>>;
  readReservation(
    input: BookingReservationReadInput,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingReservationDetail>>;
  confirmReservation(
    input: BookingReservationIntakeConfirmInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingReservationDetail>>;
  checkInReservation(
    input: BookingReservationMutationInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingReservationDetail>>;
  completeReservation(
    input: BookingReservationMutationInput,
    requestId: unknown,
    actor: BookingAdminActor
  ): Promise<BookingResult<BookingReservationDetail>>;
}

export interface BookingReservationIntakeService {
  readReservationIntake(
    input: { readonly intakeId?: unknown },
    actor: BookingSystemActor
  ): Promise<BookingResult<BookingReservationIntakeDetail>>;
  beginReservationIntake(
    input: BookingReservationIntakeBeginInput,
    requestId: unknown,
    actor: BookingSystemActor
  ): Promise<BookingResult<BookingReservationIntakeDetail>>;
  prepareReservationIntake(
    input: BookingReservationIntakePrepareInput,
    requestId: unknown,
    actor: BookingSystemActor
  ): Promise<BookingResult<BookingReservationIntakeDetail>>;
  confirmReservation(
    input: BookingReservationIntakeConfirmInput,
    requestId: unknown,
    actor: BookingSystemActor
  ): Promise<BookingResult<BookingReservationDetail>>;
  confirmPublicReservation(
    input: BookingPublicReservationConfirmInput,
    requestId: unknown,
    actor: BookingSystemActor
  ): Promise<BookingResult<BookingPublicReservationConfirmation>>;
  /** Invalid or unavailable verification is deliberately indistinguishable. */
  verifyPublicReservationHandoff(
    input: BookingPublicReservationHandoffVerificationInput,
    actor: BookingSystemActor
  ): Promise<boolean>;
}

export interface BookingPublicReservationPreparationService {
  preparePublicReservation(
    input: BookingPublicReservationPreparationInput
  ): Promise<BookingResult<BookingPublicReservationPreparation>>;
}

export interface BookingPublicReservationResumeService {
  preparePublicReservationResume(
    input: BookingPublicReservationResumePreparationInput
  ): Promise<BookingResult<BookingPublicReservationPreparation>>;
  resolvePublicReservationResume(
    token: BookingPublicReservationResumeTokenMaterial,
    locale: unknown
  ): Promise<BookingResult<BookingPublicReservationResumeResolution>>;
  /** Revalidates a nominal server carrier without accepting bearer material. */
  resolvePublicReservationResumeCarrier(
    carrier: BookingPublicReservationResumeCarrier,
    locale: unknown
  ): Promise<BookingResult<BookingPublicReservationResumeResolution>>;
  recoverPublicReservationResumeCompletion(
    token: BookingPublicReservationResumeTokenMaterial,
    locale: unknown,
    correlationId: unknown
  ): Promise<BookingResult<BookingPublicReservationResumeCompletionRecovery>>;
  /** Invalid, unavailable, and forged offer proofs are all false. */
  verifyPublicReservationResumeHandoff(
    input: BookingPublicReservationResumeHandoffVerificationInput,
    actor: BookingSystemActor
  ): Promise<boolean>;
  revokePublicReservationResume(
    carrier: BookingPublicReservationResumeCarrier,
    requestId: unknown
  ): Promise<BookingResult<{ readonly state: 'revoked' }>>;
  materializeExpiredPublicReservationResumes(limit?: unknown): Promise<number>;
  pruneTerminalPublicReservationResumes(
    retentionSeconds: unknown,
    limit?: unknown
  ): Promise<number>;
}
