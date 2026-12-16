import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { CountryCode } from 'libphonenumber-js';
import type { CrmClock, CrmIdFactory, CrmLookupProtector } from './contracts';

export const CRM_MERGE_REVIEW_TTL_MS = 10 * 60 * 1000;
export const CRM_MERGE_MAX_ACTIVE_RELATIONSHIPS = 128;
export const CRM_MERGE_MAX_RELATIONSHIP_PARTICIPANTS = 129;

export interface CrmMergeTokenProvider {
  next(): string;
}

export interface CrmMergeHashProvider {
  hash(value: string): string;
}

export interface CrmMergeActor {
  readonly userId: string;
  readonly ipAddress: string;
  readonly surface: 'admin' | 'mcp';
  readonly credentialId?: string;
  readonly operatorAttested?: true;
}

export interface CrmMergePartyRef {
  readonly partyId: string;
  readonly expectedVersion: number;
}

/** A PII-free plan is the only merge evidence that may cross the service boundary. */
export interface CrmMergePlan {
  readonly survivorPartyId: string;
  readonly loserPartyId: string;
  readonly survivorVersion: number;
  readonly loserVersion: number;
  readonly kind: 'person' | 'organization';
  readonly counts: Readonly<{
    readonly names: number;
    readonly contacts: number;
    readonly addresses: number;
    readonly sources: number;
    readonly tags: number;
    readonly activeOutgoingRelationships: number;
    readonly activeRelationships: number;
    readonly relationshipParticipants: number;
    readonly interactions: number;
  }>;
  /** Lowercase SHA-256 digest of internal transfer evidence; never raw rows. */
  readonly fingerprint: string;
}

export interface CrmMergePreview {
  readonly survivor: CrmMergePartyRef;
  readonly loser: CrmMergePartyRef;
  readonly plan: CrmMergePlan;
  readonly planHash: string;
  /** Raw secret. It is returned exactly once, never stored or audited. */
  readonly reviewToken: string;
  readonly expiresAt: string;
}

export interface CrmMergePreviewRepositoryRequest {
  readonly survivorPartyId: string;
  readonly loserPartyId: string;
}

export interface CrmMergeReviewIssueRequest {
  readonly plan: CrmMergePlan;
  readonly planHash: string;
  readonly tokenHash: string;
  /** Globally unique prepare-command idempotency key; raw token remains unrecoverable. */
  readonly requestId: string;
  readonly actorId: string;
  readonly ipAddress: string;
  readonly surface?: 'admin' | 'mcp';
  readonly credentialId?: string;
  readonly operatorAttested?: true;
  /** Provider-generated audit correlation; never a raw review token. */
  readonly auditCorrelationId: string;
  readonly expiresAt: Date;
  readonly now: Date;
  readonly idFactory: CrmIdFactory;
}

export interface CrmMergeApplyRepositoryRequest {
  readonly survivorPartyId: string;
  readonly loserPartyId: string;
  readonly survivorExpectedVersion: number;
  readonly loserExpectedVersion: number;
  readonly planHash: string;
  readonly reviewTokenHash: string;
  readonly requestId: string;
  readonly actorId: string;
  readonly ipAddress: string;
  readonly surface?: 'admin' | 'mcp';
  readonly credentialId?: string;
  readonly operatorAttested?: true;
  readonly now: Date;
  readonly auditCorrelationId: string;
  readonly idFactory: CrmIdFactory;
}

export type CrmMergeRepositoryApplyResult =
  | {
      readonly outcome: 'merged';
      readonly survivorPartyId: string;
      readonly version: number;
    }
  | {
      readonly outcome: 'unchanged';
      readonly survivorPartyId: string;
      readonly version: number;
    }
  | { readonly outcome: 'conflict' }
  | { readonly outcome: 'invalid' }
  | { readonly outcome: 'limit-exceeded' }
  | { readonly outcome: 'unavailable' };

export interface CrmMergeRepository {
  previewPlan(
    request: CrmMergePreviewRepositoryRequest
  ): Promise<
    | CrmMergePlan
    | null
    | { readonly outcome: 'invalid' }
    | { readonly outcome: 'limit-exceeded' }
  >;
  issueReview(
    request: CrmMergeReviewIssueRequest
  ): Promise<{ readonly outcome: 'issued' | 'duplicate' }>;
  apply(
    request: CrmMergeApplyRepositoryRequest
  ): Promise<CrmMergeRepositoryApplyResult>;
}

export interface CrmMergeRepositoryOptions {
  readonly database: import('./database').CrmDatabase;
  /** The directory's installation-owned protector rotates moved contact keys. */
  readonly lookupProtector: CrmLookupProtector;
  /** Must equal the directory normalizer's configured country for national phones. */
  readonly defaultPhoneCountry?: CountryCode;
  /** Must be the same deterministic SHA-256-compatible provider used by the service. */
  readonly hashProvider?: CrmMergeHashProvider;
}

export interface CrmMergeServiceOptions {
  readonly repository: CrmMergeRepository;
  readonly clock?: CrmClock;
  readonly idFactory?: CrmIdFactory;
  readonly auditCorrelationIdFactory?: CrmIdFactory;
  readonly tokenProvider?: CrmMergeTokenProvider;
  readonly hashProvider?: CrmMergeHashProvider;
  readonly reviewTtlMs?: number;
}

export type CrmMergeResult<T> =
  | { readonly ok: true; readonly status: 200; readonly data: T }
  | {
      readonly ok: false;
      readonly status: 400 | 403 | 404 | 409 | 413 | 503;
      readonly message: string;
    };

export interface CrmMergeService {
  preview(
    input: {
      readonly survivorPartyId: unknown;
      readonly loserPartyId: unknown;
      readonly requestId: unknown;
    },
    actor: CrmMergeActor
  ): Promise<CrmMergeResult<CrmMergePreview>>;
  apply(
    input: {
      readonly survivorPartyId: unknown;
      readonly loserPartyId: unknown;
      readonly survivorExpectedVersion: unknown;
      readonly loserExpectedVersion: unknown;
      readonly planHash: unknown;
      readonly reviewToken: unknown;
      readonly requestId: unknown;
    },
    actor: CrmMergeActor
  ): Promise<
    CrmMergeResult<{
      readonly outcome: 'merged' | 'unchanged';
      readonly survivorPartyId: string;
      readonly version: number;
    }>
  >;
}

export function canonicalCrmMergePlan(plan: CrmMergePlan): string {
  if (!isCrmMergePlanFingerprint(plan.fingerprint)) {
    throw new Error('CRM merge plan fingerprint is invalid.');
  }
  return JSON.stringify({
    survivorPartyId: plan.survivorPartyId,
    loserPartyId: plan.loserPartyId,
    survivorVersion: plan.survivorVersion,
    loserVersion: plan.loserVersion,
    kind: plan.kind,
    counts: plan.counts,
    fingerprint: plan.fingerprint
  });
}

export function isCrmMergePlanFingerprint(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
}

export const defaultCrmMergeHashProvider: CrmMergeHashProvider = {
  hash(value) {
    return createHash('sha256').update(value).digest('hex');
  }
};

export const defaultCrmMergeTokenProvider: CrmMergeTokenProvider = {
  next() {
    return randomBytes(32).toString('base64url');
  }
};

export const defaultCrmMergeIdFactory: CrmIdFactory = { next: randomUUID };
