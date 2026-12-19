import { randomUUID } from 'node:crypto';
import {
  privateDomainBounds,
  type PartyCandidate,
  type PartyCanonicalResolution,
  type FindPartyCandidatesRequest,
  type PartyDirectoryResult,
  type PartyDirectoryContract,
  type PartySnapshot,
  type ReadPartySnapshotRequest,
  type ResolvePartyRequest,
  type UpsertPartyBySourceKeyRequest,
  type UpsertPartyBySourceKeyResult
} from '@carlinacms/domain-contracts';
import type {
  CrmIdFactory,
  CrmPartyDirectoryServiceOptions,
  CrmPartyDirectoryRepository
} from './contracts';
import {
  CrmInputError,
  normalizeContact,
  normalizePartySnapshot,
  protectLookup,
  requireCorrelationId,
  requireOpaqueToken,
  safeCorrelationId,
  validateCandidateRequest,
  validateDistinctContactIdentities
} from './normalizers';

const fallbackClock = { now: () => new Date() };
const fallbackIdFactory: CrmIdFactory = { next: randomUUID };
const fallbackAuditCorrelationIdFactory = { next: randomUUID };
const CRM_PARTY_ID_MAX = 36;

function error<T>(
  code:
    | 'invalid-input'
    | 'not-found'
    | 'conflict'
    | 'limit-exceeded'
    | 'unavailable',
  correlationId: string,
  retryable = code === 'unavailable'
): PartyDirectoryResult<T> {
  return { ok: false, error: { code, retryable, correlationId } };
}

function correlationOf(value: unknown): string {
  return safeCorrelationId(value);
}

function validatedClockDate(
  clock: CrmPartyDirectoryServiceOptions['clock']
): Date {
  const now = clock?.now();
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new Error('Invalid CRM clock output.');
  }
  return now;
}

function validatedCorrelation(value: unknown): string {
  return requireCorrelationId(value);
}

/** Provider-owned audit correlation; never reflect or persist the caller token. */
function nextAuditCorrelationId(
  factory: CrmPartyDirectoryServiceOptions['auditCorrelationIdFactory']
): string {
  try {
    return requireCorrelationId(
      (factory ?? fallbackAuditCorrelationIdFactory).next()
    );
  } catch {
    throw new Error('Invalid CRM audit correlation factory output.');
  }
}

function maxBound(
  value: unknown,
  field: string,
  bound: number
): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > bound) {
    throw new CrmInputError(`${field} is outside the published bound.`);
  }
  return Number(value);
}

function mapFailure<T>(
  failure: unknown,
  correlationId: string
): PartyDirectoryResult<T> {
  if (failure instanceof CrmInputError)
    return error('invalid-input', correlationId);
  return error('unavailable', correlationId);
}

export function createCrmPartyDirectoryService(
  options: CrmPartyDirectoryServiceOptions
): PartyDirectoryContract {
  const clock = options.clock ?? fallbackClock;
  const idFactory = options.idFactory ?? fallbackIdFactory;
  const repository: CrmPartyDirectoryRepository = options.repository;

  const resolveCanonicalParty = async (
    request: ResolvePartyRequest
  ): Promise<PartyDirectoryResult<PartyCanonicalResolution>> => {
    const correlationId = correlationOf(request?.correlationId);
    try {
      const partyId = requireOpaqueToken(
        request?.partyId,
        'partyId',
        CRM_PARTY_ID_MAX
      );
      const correlation = validatedCorrelation(request?.correlationId);
      return await repository.resolveCanonicalParty({
        partyId,
        correlationId: correlation
      });
    } catch (failure) {
      return mapFailure(failure, correlationId);
    }
  };

  const readPartySnapshot = async (
    request: ReadPartySnapshotRequest
  ): Promise<PartyDirectoryResult<PartySnapshot | null>> => {
    const correlationId = correlationOf(request?.correlationId);
    try {
      const partyId = requireOpaqueToken(
        request?.partyId,
        'partyId',
        CRM_PARTY_ID_MAX
      );
      const correlation = validatedCorrelation(request?.correlationId);
      return await repository.readPartySnapshot({
        partyId,
        correlationId: correlation,
        maxNames: maxBound(
          request?.maxNames,
          'maxNames',
          privateDomainBounds.partyNames
        ),
        maxContactPoints: maxBound(
          request?.maxContactPoints,
          'maxContactPoints',
          privateDomainBounds.contactPoints
        ),
        maxAddresses: maxBound(
          request?.maxAddresses,
          'maxAddresses',
          privateDomainBounds.addresses
        ),
        maxProvenanceEntries: maxBound(
          request?.maxProvenanceEntries,
          'maxProvenanceEntries',
          privateDomainBounds.provenanceEntries
        )
      });
    } catch (failure) {
      return mapFailure(failure, correlationId);
    }
  };

  const findCandidates = async (
    request: FindPartyCandidatesRequest
  ): Promise<PartyDirectoryResult<readonly PartyCandidate[]>> => {
    const correlationId = correlationOf(request?.correlationId);
    try {
      validateCandidateRequest(request);
      const correlation = validatedCorrelation(request.correlationId);
      const normalizedContacts = await Promise.all(
        (request.contactPoints ?? []).map(async (item, index) => {
          const normalized = normalizeContact(
            item,
            options.defaultPhoneCountry,
            index
          );
          const lookup = await protectLookup(
            options.lookupProtector,
            normalized.kind === 'email' ? 'contact-email' : 'contact-phone',
            normalized.canonicalValue
          );
          return { ...normalized, lookup };
        })
      );
      validateDistinctContactIdentities(normalizedContacts);
      const contacts = normalizedContacts.map(({ kind, lookup }) => ({
        kind,
        activeKeys: lookup.activeKeys
      }));
      return await repository.findCandidates({
        kind: request.kind,
        source: request.provenance,
        contacts,
        correlationId: correlation,
        limit: request.limit
      });
    } catch (failure) {
      return mapFailure(failure, correlationId);
    }
  };

  const upsertBySourceKey = async (
    request: UpsertPartyBySourceKeyRequest
  ): Promise<PartyDirectoryResult<UpsertPartyBySourceKeyResult>> => {
    const correlationId = correlationOf(request?.correlationId);
    try {
      // Validate caller diagnostics before invoking injected protectors or factories.
      validatedCorrelation(request?.correlationId);
      const normalized = await normalizePartySnapshot(
        request,
        options.lookupProtector,
        options.defaultPhoneCountry,
        nextAuditCorrelationId(options.auditCorrelationIdFactory)
      );
      const result = await repository.upsertBySourceKey(normalized, {
        now: validatedClockDate(clock),
        idFactory,
        systemAuditMetadata: options.systemAuditMetadata
      });
      if (result.ok) return result;
      // The contract's vocabulary stops at `conflict`; the repository's finer
      // `reason` is for CRM's own administration.
      return {
        ok: false,
        error: {
          code: result.error.code,
          retryable: result.error.retryable,
          correlationId: result.error.correlationId
        }
      };
    } catch (failure) {
      return mapFailure(failure, correlationId);
    }
  };

  return {
    resolveCanonicalParty,
    readPartySnapshot,
    findCandidates,
    upsertBySourceKey
  };
}
