import {
  defineCapability,
  type CapabilityContract
} from '@carlinacms/core/capabilities';
import type { PrivateDomainCorrelationId, PrivateDomainId } from './shared';

export type PartyKind = 'person' | 'organization';
export type PartyState = 'active' | 'restricted' | 'anonymized' | 'merged';

export interface PartyNameSnapshot {
  /** Each value is at most privateDomainBounds.displayTextCharacters. */
  readonly given?: string;
  readonly family?: string;
  readonly organization?: string;
  readonly display?: string;
}

export type PartyContactPointKind = 'email' | 'phone';

export interface PartyContactPointSnapshot {
  readonly kind: PartyContactPointKind;
  /** An opaque normalized or display value within displayTextCharacters. */
  readonly value: string;
  readonly verified?: boolean;
}

export interface PartyAddressSnapshot {
  /** Address labels and components are bounded display text. */
  readonly label?: string;
  readonly street?: string;
  readonly locality?: string;
  readonly region?: string;
  readonly postalCode?: string;
  readonly countryCode?: string;
}

export interface PartyProvenance {
  /** Opaque source identity, at most sourceCharacters. */
  readonly source: string;
  /** Opaque source-side idempotency key, at most sourceKeyCharacters. */
  readonly sourceKey: string;
}

/** The bounded snapshot a private consumer may receive from the directory. */
export interface PartySnapshot {
  readonly partyId: PrivateDomainId;
  readonly kind: PartyKind;
  readonly state: PartyState;
  readonly version: number;
  /** At most privateDomainBounds.partyNames entries. */
  readonly names: readonly PartyNameSnapshot[];
  /** At most privateDomainBounds.contactPoints entries. */
  readonly contactPoints: readonly PartyContactPointSnapshot[];
  /** At most privateDomainBounds.addresses entries. */
  readonly addresses: readonly PartyAddressSnapshot[];
  /** At most privateDomainBounds.provenanceEntries opaque entries. */
  readonly provenance: readonly PartyProvenance[];
  readonly correlationId: PrivateDomainCorrelationId;
}

export type PartyCanonicalResolutionStatus =
  'canonical' | 'redirected' | 'not-found';

export interface PartyCanonicalResolution {
  readonly status: PartyCanonicalResolutionStatus;
  readonly requestedPartyId: PrivateDomainId;
  readonly canonicalPartyId?: PrivateDomainId;
  readonly version?: number;
  readonly correlationId: PrivateDomainCorrelationId;
}

export interface ResolvePartyRequest {
  readonly partyId: PrivateDomainId;
  readonly correlationId: PrivateDomainCorrelationId;
}

export interface ReadPartySnapshotRequest {
  readonly partyId: PrivateDomainId;
  readonly correlationId: PrivateDomainCorrelationId;
  /** Providers must reject values above the published collection bounds. */
  readonly maxNames?: number;
  readonly maxContactPoints?: number;
  readonly maxAddresses?: number;
  readonly maxProvenanceEntries?: number;
}

export type PartyMatchReasonCode =
  | 'exact-source-key'
  | 'exact-email'
  | 'exact-phone'
  | 'normalized-name-and-address'
  | 'normalized-name';

export interface PartyCandidate {
  readonly partyId: PrivateDomainId;
  readonly kind: PartyKind;
  readonly state: PartyState;
  /** Lower rank is stronger; ties are resolved by partyId ascending. */
  readonly rank: number;
  /** At most privateDomainBounds.matchReasonCodes stable reason codes. */
  readonly reasonCodes: readonly PartyMatchReasonCode[];
  readonly version: number;
}

export interface FindPartyCandidatesRequest {
  readonly kind?: PartyKind;
  /** At most privateDomainBounds.partyNames entries. */
  readonly names?: readonly PartyNameSnapshot[];
  /** At most privateDomainBounds.contactPoints entries. */
  readonly contactPoints?: readonly PartyContactPointSnapshot[];
  /** At most privateDomainBounds.addresses entries. */
  readonly addresses?: readonly PartyAddressSnapshot[];
  readonly provenance?: PartyProvenance;
  readonly correlationId: PrivateDomainCorrelationId;
  /** Must be between 1 and privateDomainBounds.candidateResults. */
  readonly limit: number;
}

export interface UpsertPartyBySourceKeyRequest {
  /** Opaque source identity, at most sourceCharacters. */
  readonly source: string;
  /** Opaque source-side idempotency key, at most sourceKeyCharacters. */
  readonly sourceKey: string;
  readonly kind: PartyKind;
  /** At most privateDomainBounds.partyNames entries. */
  readonly names: readonly PartyNameSnapshot[];
  /** At most privateDomainBounds.contactPoints entries. */
  readonly contactPoints: readonly PartyContactPointSnapshot[];
  /** At most privateDomainBounds.addresses entries. */
  readonly addresses: readonly PartyAddressSnapshot[];
  readonly correlationId: PrivateDomainCorrelationId;
  readonly expectedVersion?: number;
}

export type PartyUpsertOutcome = 'created' | 'updated' | 'unchanged';

export interface UpsertPartyBySourceKeyResult {
  readonly outcome: PartyUpsertOutcome;
  readonly partyId: PrivateDomainId;
  readonly version: number;
  readonly source: string;
  readonly sourceKey: string;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type PartyDirectoryErrorCode =
  'invalid-input' | 'not-found' | 'conflict' | 'limit-exceeded' | 'unavailable';

/** Stable failure data; implementations must not put provider messages here. */
export interface PartyDirectoryError {
  readonly code: PartyDirectoryErrorCode;
  readonly retryable: boolean;
  readonly correlationId: PrivateDomainCorrelationId;
}

export type PartyDirectoryResult<TValue> =
  | {
      readonly ok: true;
      readonly value: TValue;
    }
  | {
      readonly ok: false;
      readonly error: PartyDirectoryError;
    };

/**
 * The installation binds this contract to a CRM provider. Methods are
 * deliberately data-only and contain no ORM, SDK, credential, or provider
 * payload types. Implementations return candidates in deterministic rank,
 * partyId order and perform source-key upserts atomically.
 */
export interface PartyDirectoryContract {
  resolveCanonicalParty(
    request: ResolvePartyRequest
  ): Promise<PartyDirectoryResult<PartyCanonicalResolution>>;
  readPartySnapshot(
    request: ReadPartySnapshotRequest
  ): Promise<PartyDirectoryResult<PartySnapshot | null>>;
  findCandidates(
    request: FindPartyCandidatesRequest
  ): Promise<PartyDirectoryResult<readonly PartyCandidate[]>>;
  upsertBySourceKey(
    request: UpsertPartyBySourceKeyRequest
  ): Promise<PartyDirectoryResult<UpsertPartyBySourceKeyResult>>;
}

export const partyDirectoryCapability =
  defineCapability<PartyDirectoryContract>({
    id: 'crm.party-directory',
    version: 1,
    description:
      'Resolve, read, match, and idempotently upsert private CRM parties.'
  });

export type PartyDirectoryCapability =
  CapabilityContract<PartyDirectoryContract>;
