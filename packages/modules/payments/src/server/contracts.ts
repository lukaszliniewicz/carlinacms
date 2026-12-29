import type {
  PaymentsAttemptState,
  PaymentsDisputeState,
  PaymentsMoney,
  PaymentsObligationState,
  PaymentsProviderEventState,
  PaymentsRefundState
} from '../types';

export const PAYMENTS_MAX_MINOR = 9_007_199_254_740_991;
export const PAYMENTS_MAX_PROVIDER_REFERENCE = 191;
export const PAYMENTS_MAX_OWNER_REFERENCE = 120;
export const PAYMENTS_MAX_IDEMPOTENCY_KEY = 128;
export const PAYMENTS_MAX_CORRELATION_ID = 128;

export const PAYMENTS_PROVIDER_EVENT_REJECTION_CODES = Object.freeze([
  'unknown-attempt',
  'provider-mismatch',
  'amount-mismatch',
  'currency-mismatch',
  'expired-domain-condition',
  'unsupported-event-kind'
] as const);
export type PaymentsProviderEventRejectionCode =
  (typeof PAYMENTS_PROVIDER_EVENT_REJECTION_CODES)[number];

export interface PaymentsClock {
  now(): Date;
}
export interface PaymentsIdFactory {
  next(): string;
}
export interface PaymentsSystemActor {
  readonly surface: 'system';
  readonly systemActorId: string;
}
export interface PaymentsStaffActor {
  readonly surface: 'admin' | 'mcp';
  readonly actorId: string;
  /** API credential that acted; set only for an MCP actor. */
  readonly credentialId?: string;
  /** Set when the MCP call passed the operator attestation check. */
  readonly operatorAttested?: true;
}
export type PaymentsActor = PaymentsSystemActor | PaymentsStaffActor;

/** Opaque reference owned by the composing installation; never a name, email, or address. */
export interface PaymentsCreateObligationInput extends PaymentsMoney {
  readonly ownerReference: unknown;
  readonly kind: unknown;
  /**
   * Optional owner-domain evidence commitment. Its absence deliberately keeps
   * the original create-obligation command, audit action, and request-hash
   * serialization unchanged for existing callers.
   */
  readonly ownerRequestHash?: unknown;
  /** Required for capability-backed provisioning; legacy creates omit it. */
  readonly provisioningDeadlineAt?: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
  readonly dueAt?: unknown;
  readonly expiresAt?: unknown;
}
export interface PaymentsCancelObligationInput {
  readonly obligationId: unknown;
  readonly ownerReference: unknown;
  readonly lockVersion: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
export interface PaymentsBeginCollectionInput extends PaymentsMoney {
  readonly obligationId: unknown;
  readonly providerKey: unknown;
  readonly idempotencyKey: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
export interface PaymentsAttachProviderAttemptReferenceInput {
  readonly attemptId: unknown;
  readonly providerKey: unknown;
  readonly providerAttemptReference: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
/** Ingress must hash and size-limit provider data before invoking this module. */
export interface PaymentsRecordProviderEventInput {
  readonly providerKey: unknown;
  readonly providerAttemptReference: unknown;
  readonly providerEventReference: unknown;
  readonly eventKind: unknown;
  readonly payloadHash: unknown;
  readonly occurredAt: unknown;
  readonly outcome: unknown;
  readonly amountMinor: unknown;
  readonly currency: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
export interface PaymentsReconcileCollectionInput extends PaymentsMoney {
  readonly attemptId: unknown;
  readonly providerEventId: unknown;
  readonly outcome: unknown;
  readonly providerSettlementReference?: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
export interface PaymentsRequestRefundInput extends PaymentsMoney {
  readonly settlementId: unknown;
  readonly providerRefundReference?: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
/** Trusted server adapter evidence for one successful provider refund. */
export interface PaymentsCompleteRefundInput {
  readonly refundId: unknown;
  readonly settlementId: unknown;
  readonly providerKey: unknown;
  readonly providerRefundReference: unknown;
  readonly amountMinor: unknown;
  readonly currency: unknown;
  readonly evidenceHash: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
/** Trusted server adapter evidence for one observed terminal refund failure. */
export interface PaymentsFailRefundInput {
  readonly refundId: unknown;
  readonly settlementId: unknown;
  readonly providerKey: unknown;
  readonly providerRefundReference: unknown;
  readonly amountMinor: unknown;
  readonly currency: unknown;
  readonly outcome: unknown;
  readonly evidenceHash: unknown;
  readonly completionRequestId: unknown;
  readonly completionEvidenceHash: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
/** Trusted server adapter evidence for a nonterminal observation after success. */
export interface PaymentsSuspendRefundInput {
  readonly refundId: unknown;
  readonly settlementId: unknown;
  readonly providerKey: unknown;
  readonly providerRefundReference: unknown;
  readonly amountMinor: unknown;
  readonly currency: unknown;
  readonly observedState: unknown;
  readonly evidenceHash: unknown;
  readonly completionRequestId: unknown;
  readonly completionEvidenceHash: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
export interface PaymentsReopenRefundInput {
  readonly refundId: string;
  readonly settlementId: string;
  readonly providerKey: string;
  readonly providerRefundReference: string;
  readonly amountMinor: number;
  readonly currency: string;
  /** Hash of what the provider answered. */
  readonly evidenceHash: string;
  /** The correlation the refund was sent with. */
  readonly correlationId: string;
  readonly systemActorId: string;
}
/** Trusted server adapter command to claim one refund for provider dispatch. */
export interface PaymentsClaimRefundDispatchInput {
  readonly refundId: unknown;
  readonly settlementId: unknown;
  readonly providerKey: unknown;
  readonly executionScope: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
export interface PaymentsRecordDisputeInput extends PaymentsMoney {
  readonly settlementId: unknown;
  readonly providerKey: unknown;
  readonly providerDisputeReference: unknown;
  readonly state: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}
export interface PaymentsRejectProviderEventInput {
  readonly providerEventId: unknown;
  readonly rejectionCode: unknown;
  readonly requestId: unknown;
  readonly correlationId: unknown;
}

export interface PaymentsTransitionAudit {
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly previousState?: string;
  readonly nextState: string;
  readonly requestId: string;
  readonly requestHash: string;
  readonly correlationId: string;
  readonly actor: PaymentsActor;
  readonly at: Date;
}
export interface PaymentsObligationRecord extends PaymentsMoney {
  readonly id: string;
  readonly ownerReference: string;
  readonly kind: 'deposit' | 'balance' | 'custom';
  readonly settledMinor: number;
  readonly refundedMinor: number;
  readonly state: PaymentsObligationState;
  readonly dueAt?: Date;
  readonly expiresAt?: Date;
  readonly lockVersion: number;
}
export interface PaymentsCollectionAttemptRecord extends PaymentsMoney {
  readonly id: string;
  readonly obligationId: string;
  readonly providerKey: string;
  readonly idempotencyKey: string;
  readonly providerAttemptReference?: string;
  readonly state: PaymentsAttemptState;
  readonly lockVersion: number;
}
/**
 * Provider-ingress evidence is read from the immutable collection-begin audit,
 * rather than copied into the mutable attempt row or provider adapter state.
 */
export interface PaymentsCollectionAttemptProviderEvidence {
  readonly attempt: PaymentsCollectionAttemptRecord;
  readonly correlationId: string;
}
export interface PaymentsProviderEventRecord {
  readonly id: string;
  readonly providerKey: string;
  readonly providerEventReference: string;
  readonly eventKind: string;
  readonly payloadHash: string;
  readonly state: PaymentsProviderEventState;
  readonly occurredAt: Date;
  /** SHA-256 commitment of the normalized provider-attempt reconciliation evidence; absent only on legacy rows. */
  readonly reconciliationFingerprint?: string;
  readonly reconciledAt?: Date;
  readonly rejectionCode?: PaymentsProviderEventRejectionCode;
  readonly lockVersion: number;
}
export interface PaymentsSettlementRecord extends PaymentsMoney {
  readonly id: string;
  readonly obligationId: string;
  readonly attemptId: string;
  readonly providerEventId: string;
  readonly providerKey: string;
  readonly state: 'settled' | 'reversed';
  readonly providerSettlementReference: string;
  /** Immutable timestamp at which Payments accepted the settlement. */
  readonly settledAt: Date;
}
export interface PaymentsRefundRecord extends PaymentsMoney {
  readonly id: string;
  readonly settlementId: string;
  readonly providerKey: string;
  readonly state: PaymentsRefundState;
  readonly providerRefundReference?: string;
}
export interface PaymentsDisputeRecord extends PaymentsMoney {
  readonly id: string;
  readonly settlementId: string;
  readonly providerKey: string;
  readonly state: PaymentsDisputeState;
  readonly providerDisputeReference: string;
}

export interface PaymentsRepository {
  /** Atomically records the obligation and its audit on apply; exact request replay emits no audit. */
  createObligation(
    input: Omit<
      PaymentsObligationRecord,
      'id' | 'settledMinor' | 'refundedMinor' | 'state' | 'lockVersion'
    > & { id: string; provisioningDeadlineAt?: Date },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsObligationResult>;
  /**
   * Cancels one collectible obligation only after every collection attempt is terminal.
   * Exact replay returns its current cancelled row, including any later refund totals.
   */
  cancelObligation?(
    input: {
      obligationId: string;
      ownerReference: string;
      lockVersion: number;
    },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsCancelObligationResult>;
  /** Reads only a persisted provisioning receipt; lifecycle state is not proof validity. */
  recoverProvisionedObligation?(
    input: Omit<
      PaymentsObligationRecord,
      'id' | 'settledMinor' | 'refundedMinor' | 'state' | 'lockVersion'
    >,
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsObligationRecoveryResult>;
  findObligation(id: string): Promise<PaymentsObligationRecord | null>;
  /** Atomically records the attempt and its audit on apply; exact idempotency replay emits no audit. */
  beginCollection(
    input: Omit<
      PaymentsCollectionAttemptRecord,
      'id' | 'state' | 'lockVersion'
    > & { id: string },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsCollectionAttemptResult>;
  /** Recheck the root fence and exact active attempt before any provider dispatch. */
  authorizeCollectionDispatch(input: {
    readonly attemptId: string;
    readonly obligationId: string;
    readonly providerKey: string;
    readonly idempotencyKey: string;
  }): Promise<boolean>;
  /**
   * Atomically attaches the first provider attempt reference while moving a
   * locked created attempt to processing; exact command replay emits no audit.
   */
  attachProviderAttemptReference(
    input: {
      attemptId: string;
      providerKey: string;
      providerAttemptReference: string;
      now: Date;
    },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsAttachProviderAttemptReferenceResult>;
  /** Finds an attempt by its namespaced provider reference, without provider data. */
  findCollectionAttemptByProviderReference(
    providerKey: string,
    providerAttemptReference: string
  ): Promise<PaymentsCollectionAttemptRecord | null>;
  /**
   * Resolve an exact provider attempt together with its one immutable
   * collection-begin correlation. Missing, ambiguous, malformed, or
   * inconsistent audit evidence fails closed as `null`.
   */
  findCollectionAttemptProviderEvidence(
    providerKey: string,
    providerAttemptReference: string
  ): Promise<PaymentsCollectionAttemptProviderEvidence | null>;
  /** Finds an attempt by its exact provider/idempotency namespace, without mutation. */
  findCollectionAttemptByIdempotency(
    providerKey: string,
    idempotencyKey: string
  ): Promise<PaymentsCollectionAttemptRecord | null>;
  /** Returns an exact replay only when provider reference, kind, hash, time, and the reconciliation commitment agree. */
  recordProviderEvent(
    input: Omit<
      PaymentsProviderEventRecord,
      'id' | 'state' | 'lockVersion' | 'reconciliationFingerprint'
    > & { id: string; reconciliationFingerprint: string },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsProviderEventResult>;
  /**
   * Atomically moves only a locked received provider event to rejected with
   * bounded domain evidence and one command audit; exact command replay emits
   * no audit.
   */
  rejectProviderEvent(
    input: {
      providerEventId: string;
      rejectionCode: PaymentsProviderEventRejectionCode;
      now: Date;
    },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsRejectProviderEventResult>;
  /** Must atomically lock the attempt, obligation, and received provider event,
   * require same provider/currency/amount, reject overpayment, recompute the
   * reconciliation tuple from the locked attempt reference plus normalized
   * outcome/amount/currency, and exact-match the event commitment. A missing
   * legacy commitment is conflict/reject-only. Apply transitions the event to
   * reconciled with terminal evidence in the same transaction. */
  reconcileCollection(
    input: {
      attemptId: string;
      providerEventId: string;
      outcome: 'settled' | 'failed';
      amountMinor: number;
      currency: string;
      settlementId?: string;
      providerSettlementReference?: string;
      now: Date;
    },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsReconciliationResult>;
  /**
   * Must atomically lock settlement/refunds, derive and persist providerKey
   * from the locked settlement, require the same currency, namespace any
   * providerRefundReference by that provider, and cap cumulative refunds at
   * the settlement amount.
   */
  requestRefund(
    input: Omit<PaymentsRefundRecord, 'id' | 'providerKey' | 'state'> & {
      id: string;
    },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsRefundResult>;
  /** Atomically claims a requested refund once and records its dispatch audit. */
  claimRefundDispatch?(
    input: {
      refundId: string;
      settlementId: string;
      providerKey: string;
      executionScope: string;
    },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsRefundDispatchResult>;
  /** Atomically commits a trusted successful refund and its immutable audit receipt. */
  completeRefund?(
    input: Omit<PaymentsCompleteRefundInput, 'requestId' | 'correlationId'> & {
      refundId: string;
      settlementId: string;
      providerKey: string;
      providerRefundReference: string;
      amountMinor: number;
      currency: string;
      evidenceHash: string;
    },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsRefundCompletionResult>;
  /** Atomically records a trusted terminal failure and reverses proven credit once. */
  failRefund?(
    input: Omit<PaymentsFailRefundInput, 'requestId' | 'correlationId'> & {
      refundId: string;
      settlementId: string;
      providerKey: string;
      providerRefundReference: string;
      amountMinor: number;
      currency: string;
      outcome: 'failed' | 'cancelled';
      evidenceHash: string;
      completionRequestId: string;
      completionEvidenceHash: string;
    },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsRefundFailureResult>;
  /** Atomically suspends proven success and reverses its credit once. */
  suspendRefund?(
    input: Omit<PaymentsSuspendRefundInput, 'requestId' | 'correlationId'>,
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsRefundSuspensionResult>;
  /**
   * Atomically puts a refund back under way that a person had attested absent
   * and that its provider turned out to have. It sends nothing.
   */
  reopenRefund?(
    input: PaymentsReopenRefundInput
  ): Promise<PaymentsRefundReopeningResult>;
  /**
   * Must atomically verify settlement provider/currency/amount before recording
   * and auditing. Exact replay is keyed by requestId/requestHash; a later
   * provider-state transition is a new idempotent transition with a new
   * requestId, not changed evidence solely because its stable provider
   * dispute reference is reused. The service computes requestHash itself from
   * every validated replay-relevant field.
   */
  recordDispute(
    input: Omit<PaymentsDisputeRecord, 'id'> & { id: string },
    audit: PaymentsTransitionAudit
  ): Promise<PaymentsDisputeResult>;
}
export type PaymentsObligationResult =
  | { readonly kind: 'applied'; readonly obligation: PaymentsObligationRecord }
  | { readonly kind: 'replay'; readonly obligation: PaymentsObligationRecord }
  | { readonly kind: 'expired' }
  | { readonly kind: 'changed-evidence' };
export type PaymentsCancelObligationResult =
  | {
      readonly kind: 'applied' | 'replay';
      readonly obligation: PaymentsObligationRecord;
    }
  | {
      /**
       * The obligation's lock version moved after the caller read it, while
       * its owner and state still allowed the cancellation. A `conflict` is
       * a refusal that reading again does not clear.
       */
      readonly kind: 'changed';
    }
  | { readonly kind: 'not-found' | 'conflict' | 'changed-evidence' };
export type PaymentsObligationRecoveryResult =
  | { readonly kind: 'replay'; readonly obligation: PaymentsObligationRecord }
  | { readonly kind: 'not-provisioned' | 'changed-evidence' | 'unavailable' };
export type PaymentsCollectionAttemptResult =
  | {
      readonly kind: 'applied';
      readonly attempt: PaymentsCollectionAttemptRecord;
    }
  | {
      readonly kind: 'replay';
      readonly attempt: PaymentsCollectionAttemptRecord;
    }
  | {
      readonly kind:
        | 'not-found'
        | 'conflict'
        | 'currency-mismatch'
        | 'overpayment'
        | 'changed-evidence';
    };
export type PaymentsAttachProviderAttemptReferenceResult =
  | {
      readonly kind: 'applied';
      readonly attempt: PaymentsCollectionAttemptRecord;
    }
  | {
      readonly kind: 'replay';
      readonly attempt: PaymentsCollectionAttemptRecord;
    }
  | {
      readonly kind:
        'not-found' | 'conflict' | 'provider-mismatch' | 'changed-evidence';
    };
export type PaymentsReconciliationResult =
  | {
      readonly kind: 'applied' | 'replay';
      readonly outcome: 'settled';
      readonly attempt: PaymentsCollectionAttemptRecord;
      readonly event: PaymentsProviderEventRecord;
      readonly settlement: PaymentsSettlementRecord;
    }
  | {
      readonly kind: 'applied' | 'replay';
      readonly outcome: 'failed';
      readonly attempt: PaymentsCollectionAttemptRecord;
      readonly event: PaymentsProviderEventRecord;
    }
  | {
      readonly kind:
        | 'not-found'
        | 'conflict'
        | 'provider-mismatch'
        | 'currency-mismatch'
        | 'amount-mismatch'
        | 'overpayment'
        | 'changed-evidence';
    };
export type PaymentsProviderEventResult =
  | { readonly kind: 'applied'; readonly event: PaymentsProviderEventRecord }
  | { readonly kind: 'replay'; readonly event: PaymentsProviderEventRecord }
  | { readonly kind: 'changed-evidence' };
export type PaymentsRejectProviderEventResult =
  | { readonly kind: 'applied'; readonly event: PaymentsProviderEventRecord }
  | { readonly kind: 'replay'; readonly event: PaymentsProviderEventRecord }
  | {
      readonly kind: 'not-found' | 'conflict' | 'changed-evidence';
    };
export type PaymentsRefundResult =
  | { readonly kind: 'applied'; readonly refund: PaymentsRefundRecord }
  | { readonly kind: 'replay'; readonly refund: PaymentsRefundRecord }
  | {
      readonly kind:
        | 'not-found'
        | 'conflict'
        | 'currency-mismatch'
        | 'refund-cap-exceeded'
        | 'changed-evidence';
    };
export type PaymentsRefundCompletionResult =
  | {
      readonly kind: 'applied' | 'replay';
      readonly refund: PaymentsRefundRecord;
      readonly completedAt: Date;
    }
  | { readonly kind: 'not-found' | 'conflict' | 'changed-evidence' };
export type PaymentsRefundFailureResult =
  | {
      readonly kind: 'applied' | 'replay';
      readonly refund: PaymentsRefundRecord;
      readonly resolvedAt: Date;
      readonly reversedMinor: number;
    }
  | { readonly kind: 'not-found' | 'conflict' | 'changed-evidence' };
export type PaymentsRefundSuspensionResult =
  | {
      readonly kind: 'applied' | 'replay';
      readonly refund: PaymentsRefundRecord;
      readonly resolvedAt: Date;
      readonly reversedMinor: number;
    }
  | {
      readonly kind: 'unchanged';
      readonly refund: PaymentsRefundRecord;
      readonly reversedMinor: 0;
    }
  | { readonly kind: 'not-found' | 'conflict' | 'changed-evidence' };
export type PaymentsRefundReopeningResult = {
  readonly kind: 'applied' | 'replay' | 'not-found' | 'conflict';
};
export type PaymentsRefundDispatchResult =
  | {
      readonly kind: 'claimed' | 'replay';
      readonly refund: PaymentsRefundRecord;
      readonly settlement: PaymentsSettlementRecord;
      readonly attempt: PaymentsCollectionAttemptRecord;
      readonly claimedAt: Date;
      /** The refund failed because a person attested that it does not exist. */
      readonly absenceAttested?: true;
    }
  | { readonly kind: 'not-found' | 'conflict' | 'changed-evidence' };
export type PaymentsDisputeResult =
  | { readonly kind: 'applied'; readonly dispute: PaymentsDisputeRecord }
  | { readonly kind: 'replay'; readonly dispute: PaymentsDisputeRecord }
  | {
      readonly kind:
        | 'not-found'
        | 'provider-mismatch'
        | 'currency-mismatch'
        | 'amount-mismatch'
        | 'changed-evidence';
    };
export type PaymentsResult<T> =
  | {
      readonly ok: true;
      readonly status: 200 | 201;
      readonly data: T;
      readonly replayed: boolean;
    }
  | {
      readonly ok: false;
      readonly status: 400 | 403 | 404 | 409 | 410 | 503;
      readonly code:
        | 'invalid-input'
        | 'forbidden'
        | 'not-found'
        | 'conflict'
        | 'payments.changed_elsewhere'
        | 'expired'
        | 'unavailable';
      readonly message: string;
    };
export interface PaymentsServiceOptions {
  readonly repository: PaymentsRepository;
  readonly clock?: PaymentsClock;
  readonly idFactory?: PaymentsIdFactory;
}
