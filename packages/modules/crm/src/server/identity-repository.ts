import { asc, inArray } from 'drizzle-orm';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import {
  type DataSubjectIdentityCanonicalState,
  type DataSubjectIdentityErrorCode,
  type DataSubjectIdentityRequest,
  type DataSubjectIdentityResolution,
  type DataSubjectIdentityResolutionResult
} from '@carlinacms/core/data-subject-retention';
import { isRetryableCrmTransactionError } from './repository';
import {
  CrmInputError,
  requireCorrelationId,
  requireOpaqueToken,
  safeCorrelationId
} from './normalizers';
import { crmParties, crmPartyMergeRedirects } from './db-schema';
import type { CrmDatabase } from './database';
import type {
  CrmIdentityFamilyRepository,
  CrmIdentityFamilyRepositoryOptions
} from './identity-contracts';
import { computeCrmIdentityFamilyCommitment } from './identity-contracts';

const CRM_PARTY_ID_MAX = 36;
const MAX_TRANSACTION_ATTEMPTS = 3;

type CrmTransaction = Parameters<Parameters<CrmDatabase['transaction']>[0]>[0];

export interface CrmIdentityPartyProjection {
  readonly id: string;
  readonly state: string;
  readonly lockVersion: number;
}

export interface CrmIdentityRedirectProjection {
  readonly loserPartyId: string;
  readonly survivorPartyId: string;
}

export interface CrmIdentityGraphInput {
  readonly requestedSubjectId: string;
  readonly correlationId: string;
  readonly parties: readonly CrmIdentityPartyProjection[];
  readonly redirects: readonly CrmIdentityRedirectProjection[];
  readonly maxFamilyMembers: number;
  readonly maxRedirectDepth: number;
}

export type CrmIdentityGraphResult =
  | { readonly ok: true; readonly value: DataSubjectIdentityResolution }
  | {
      readonly ok: false;
      readonly code: Exclude<
        DataSubjectIdentityErrorCode,
        'invalid-input' | 'unavailable'
      >;
    };

function compareStable(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function identityError(
  code: Exclude<DataSubjectIdentityErrorCode, 'invalid-input' | 'unavailable'>,
  correlationId: string
): DataSubjectIdentityResolutionResult {
  return {
    ok: false,
    error: {
      code,
      retryable: code === 'topology-conflict',
      correlationId
    }
  };
}

function graphFailure(
  code: Exclude<DataSubjectIdentityErrorCode, 'invalid-input' | 'unavailable'>
): CrmIdentityGraphResult {
  return { ok: false, code };
}

function canonicalState(
  value: string
): DataSubjectIdentityCanonicalState | undefined {
  if (value === 'active' || value === 'restricted' || value === 'anonymized')
    return value;
  return undefined;
}

/**
 * Resolve a bounded, PII-free graph snapshot. This pure function is shared by
 * the SQL repository tests so topology rules do not depend on a particular
 * driver or database isolation level.
 */
export function resolveCrmIdentityFamilyGraph(
  input: CrmIdentityGraphInput
): CrmIdentityGraphResult {
  const parties = new Map(input.parties.map((party) => [party.id, party]));
  const redirects = new Map<string, CrmIdentityRedirectProjection>();
  for (const redirect of input.redirects) {
    if (redirect.loserPartyId === redirect.survivorPartyId)
      return graphFailure('cycle-detected');
    if (redirects.has(redirect.loserPartyId))
      return graphFailure('topology-conflict');
    redirects.set(redirect.loserPartyId, redirect);
  }

  const requested = parties.get(input.requestedSubjectId);
  if (!requested) return graphFailure('not-found');

  const memberIds = new Set<string>();
  const forwardVisited = new Set<string>();
  let current = requested;
  let redirectDepth = 0;

  while (true) {
    if (forwardVisited.has(current.id)) return graphFailure('cycle-detected');
    forwardVisited.add(current.id);
    memberIds.add(current.id);
    if (memberIds.size > input.maxFamilyMembers)
      return graphFailure('limit-exceeded');

    if (current.state !== 'merged') break;
    if (redirectDepth >= input.maxRedirectDepth)
      return graphFailure('limit-exceeded');
    const redirect = redirects.get(current.id);
    if (!redirect) return graphFailure('missing-redirect');
    const survivor = parties.get(redirect.survivorPartyId);
    if (!survivor) return graphFailure('missing-redirect');
    redirectDepth += 1;
    current = survivor;
  }

  // Active, restricted, and anonymized parties are terminal by contract. An
  // outgoing redirect on one is an internally inconsistent topology, even if
  // it points at an otherwise valid party.
  if (canonicalState(current.state) && redirects.has(current.id)) {
    return graphFailure('topology-conflict');
  }

  const canonical = canonicalState(current.state);
  if (
    !canonical ||
    !Number.isSafeInteger(current.lockVersion) ||
    current.lockVersion < 1
  ) {
    return graphFailure('topology-conflict');
  }

  // Walk all reverse branches from the canonical party. A branch is valid
  // only when every predecessor is a merged party with its own immutable
  // redirect back into the already discovered branch.
  const queue: { readonly id: string; readonly depth: number }[] = [
    { id: current.id, depth: 0 }
  ];
  const reverseSeen = new Set<string>([current.id]);
  while (queue.length > 0) {
    const node = queue.shift()!;
    const incoming = [...redirects.values()]
      .filter((redirect) => redirect.survivorPartyId === node.id)
      .sort((left, right) =>
        compareStable(left.loserPartyId, right.loserPartyId)
      );
    for (const redirect of incoming) {
      if (memberIds.has(redirect.loserPartyId)) {
        // The requested predecessor's forward path is expected to be seen
        // again during reverse discovery. Queue it so that it can reveal
        // additional reverse branches; any other repeat is a cycle.
        if (!forwardVisited.has(redirect.loserPartyId))
          return graphFailure('cycle-detected');
        if (!reverseSeen.has(redirect.loserPartyId)) {
          reverseSeen.add(redirect.loserPartyId);
          queue.push({ id: redirect.loserPartyId, depth: node.depth + 1 });
        }
        continue;
      }
      const nextDepth = node.depth + 1;
      if (nextDepth > input.maxRedirectDepth)
        return graphFailure('limit-exceeded');
      const predecessor = parties.get(redirect.loserPartyId);
      if (!predecessor) return graphFailure('missing-redirect');
      if (predecessor.state !== 'merged')
        return graphFailure('topology-conflict');
      memberIds.add(predecessor.id);
      if (memberIds.size > input.maxFamilyMembers)
        return graphFailure('limit-exceeded');
      reverseSeen.add(predecessor.id);
      queue.push({ id: predecessor.id, depth: nextDepth });
    }
  }

  const base = {
    requestedSubjectId: input.requestedSubjectId,
    canonicalSubjectId: current.id,
    memberSubjectIds: Object.freeze([...memberIds].sort(compareStable)),
    canonicalState: canonical,
    canonicalVersion: current.lockVersion,
    correlationId: input.correlationId
  };
  return {
    ok: true,
    value: Object.freeze({
      ...base,
      familyCommitment: computeCrmIdentityFamilyCommitment(base)
    })
  };
}

function mapGraphResult(
  result: CrmIdentityGraphResult,
  correlationId: string
): DataSubjectIdentityResolutionResult {
  return result.ok ? result : identityError(result.code, correlationId);
}

function normalizeLimit(
  value: unknown,
  field: 'maxFamilyMembers' | 'maxRedirectDepth',
  maximum: number
): number {
  if (value === undefined) return maximum;
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < 1 ||
    Number(value) > maximum
  ) {
    throw new CrmInputError(`${field} is outside the published bound.`);
  }
  return Number(value);
}

function normalizeRequest(request: DataSubjectIdentityRequest): {
  readonly requestedSubjectId: string;
  readonly correlationId: string;
  readonly maxFamilyMembers: number;
  readonly maxRedirectDepth: number;
} {
  if (!request || typeof request !== 'object')
    throw new CrmInputError('Identity request is invalid.');
  return {
    requestedSubjectId: requireOpaqueToken(
      request.subjectId,
      'subjectId',
      CRM_PARTY_ID_MAX
    ),
    correlationId: requireCorrelationId(request.correlationId),
    maxFamilyMembers: normalizeLimit(
      request.maxFamilyMembers,
      'maxFamilyMembers',
      privateDomainBounds.identityFamilyMembers
    ),
    maxRedirectDepth: normalizeLimit(
      request.maxRedirectDepth,
      'maxRedirectDepth',
      privateDomainBounds.identityRedirectDepth
    )
  };
}

function projectionSignature(graph: CrmIdentityGraphInput): string {
  return JSON.stringify({
    parties: [...graph.parties].sort((left, right) =>
      compareStable(left.id, right.id)
    ),
    redirects: [...graph.redirects].sort((left, right) =>
      compareStable(left.loserPartyId, right.loserPartyId)
    )
  });
}

async function selectParties(
  tx: CrmTransaction,
  ids: readonly string[],
  lock: boolean
): Promise<CrmIdentityPartyProjection[]> {
  if (ids.length === 0) return [];
  const query = tx
    .select({
      id: crmParties.id,
      state: crmParties.state,
      lockVersion: crmParties.lockVersion
    })
    .from(crmParties)
    .where(inArray(crmParties.id, [...new Set(ids)].sort(compareStable)))
    .orderBy(asc(crmParties.id));
  return (
    lock ? await query.for('update') : await query
  ) as CrmIdentityPartyProjection[];
}

async function selectRedirectsByLosers(
  tx: CrmTransaction,
  ids: readonly string[],
  lock: boolean
): Promise<CrmIdentityRedirectProjection[]> {
  if (ids.length === 0) return [];
  const query = tx
    .select({
      loserPartyId: crmPartyMergeRedirects.loserPartyId,
      survivorPartyId: crmPartyMergeRedirects.survivorPartyId
    })
    .from(crmPartyMergeRedirects)
    .where(
      inArray(
        crmPartyMergeRedirects.loserPartyId,
        [...new Set(ids)].sort(compareStable)
      )
    )
    .orderBy(asc(crmPartyMergeRedirects.loserPartyId));
  const rows = await (lock ? query.for('update') : query);
  return rows as CrmIdentityRedirectProjection[];
}

async function selectIncomingRedirects(
  tx: CrmTransaction,
  ids: readonly string[],
  maximum: number,
  lock: boolean
): Promise<CrmIdentityRedirectProjection[]> {
  if (ids.length === 0) return [];
  const query = tx
    .select({
      loserPartyId: crmPartyMergeRedirects.loserPartyId,
      survivorPartyId: crmPartyMergeRedirects.survivorPartyId
    })
    .from(crmPartyMergeRedirects)
    .where(
      inArray(
        crmPartyMergeRedirects.survivorPartyId,
        [...new Set(ids)].sort(compareStable)
      )
    )
    .orderBy(
      asc(crmPartyMergeRedirects.survivorPartyId),
      asc(crmPartyMergeRedirects.loserPartyId)
    )
    .limit(maximum);
  const rows = await (lock ? query.for('update') : query);
  return rows as CrmIdentityRedirectProjection[];
}

/**
 * Read only the topology projection needed by the identity port. In
 * particular, this function never selects names, contact points, addresses,
 * sources, relationship types, lookup keys, or audit labels.
 */
async function loadGraph(
  tx: CrmTransaction,
  request: {
    readonly requestedSubjectId: string;
    readonly correlationId: string;
    readonly maxFamilyMembers: number;
    readonly maxRedirectDepth: number;
  },
  lock: boolean
): Promise<CrmIdentityGraphInput> {
  const parties = new Map<string, CrmIdentityPartyProjection>();
  const redirects = new Map<string, CrmIdentityRedirectProjection>();
  const addParties = (rows: readonly CrmIdentityPartyProjection[]) => {
    for (const row of rows) parties.set(row.id, row);
  };
  const addRedirects = (rows: readonly CrmIdentityRedirectProjection[]) => {
    for (const row of rows) redirects.set(row.loserPartyId, row);
  };

  let currentId = request.requestedSubjectId;
  const forwardSeen = new Set<string>();
  // Read one extra edge so the pure validator can distinguish an excessive
  // chain from a merged row whose redirect is genuinely missing.
  for (let depth = 0; depth <= request.maxRedirectDepth + 1; depth += 1) {
    if (forwardSeen.has(currentId)) break;
    forwardSeen.add(currentId);
    addParties(await selectParties(tx, [currentId], lock));
    const current = parties.get(currentId);
    if (!current) break;
    addRedirects(await selectRedirectsByLosers(tx, [currentId], lock));
    if (current.state !== 'merged') break;
    const redirect = redirects.get(currentId);
    if (!redirect) break;
    currentId = redirect.survivorPartyId;
  }

  const canonicalId = currentId;
  let frontier: { readonly id: string; readonly depth: number }[] = [
    { id: canonicalId, depth: 0 }
  ];
  const reverseSeen = new Set<string>();
  while (frontier.length > 0) {
    const remaining = request.maxFamilyMembers - parties.size;
    if (remaining < 0) break;
    const expandable = frontier.filter(
      (node) => node.depth < request.maxRedirectDepth
    );
    const depthLimited = frontier.filter(
      (node) => node.depth >= request.maxRedirectDepth
    );

    // Probe exactly one incoming edge at the depth boundary. This keeps the
    // SQL walk bounded by the published redirect-depth contract while giving
    // the pure validator a concrete edge with which to return limit-exceeded.
    if (depthLimited.length > 0) {
      const probe = await selectIncomingRedirects(
        tx,
        depthLimited.map((node) => node.id),
        1,
        lock
      );
      if (probe.length > 0) {
        addRedirects(probe);
        addParties(
          await selectParties(
            tx,
            probe.map((redirect) => redirect.loserPartyId),
            lock
          )
        );
      }
    }
    if (expandable.length === 0) break;
    const incoming = await selectIncomingRedirects(
      tx,
      expandable.map((node) => node.id),
      remaining + 1,
      lock
    );
    if (incoming.length > remaining) {
      // Keep the bounded projection finite. The pure graph validator turns
      // this sentinel into the public limit-exceeded result.
      addRedirects(incoming);
      addParties(
        await selectParties(
          tx,
          incoming
            .slice(0, remaining + 1)
            .map((redirect) => redirect.loserPartyId),
          lock
        )
      );
      break;
    }
    addRedirects(incoming);
    const nextFrontier: { readonly id: string; readonly depth: number }[] = [];
    for (const redirect of incoming) {
      if (reverseSeen.has(redirect.loserPartyId)) continue;
      reverseSeen.add(redirect.loserPartyId);
      const target = expandable.find(
        (node) => node.id === redirect.survivorPartyId
      );
      if (target)
        nextFrontier.push({
          id: redirect.loserPartyId,
          depth: target.depth + 1
        });
    }
    addParties(
      await selectParties(
        tx,
        nextFrontier.map((node) => node.id),
        lock
      )
    );
    frontier = nextFrontier;
  }

  return {
    requestedSubjectId: request.requestedSubjectId,
    correlationId: request.correlationId,
    parties: [...parties.values()],
    redirects: [...redirects.values()],
    maxFamilyMembers: request.maxFamilyMembers,
    maxRedirectDepth: request.maxRedirectDepth
  };
}

class CrmIdentityTopologyRetry extends Error {
  constructor() {
    super('CRM identity topology changed while it was being resolved.');
    this.name = 'CrmIdentityTopologyRetry';
  }
}

function isMariaDbCheckRead(error: unknown): boolean {
  let current = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === 'object';
    depth += 1
  ) {
    const candidate = current as {
      readonly code?: unknown;
      readonly errno?: unknown;
      readonly cause?: unknown;
    };
    if (candidate.code === 'ER_CHECKREAD' || candidate.errno === 1020)
      return true;
    if (!candidate.cause || candidate.cause === current) return false;
    current = candidate.cause;
  }
  return false;
}

async function resolveOnce(
  database: CrmDatabase,
  request: {
    readonly requestedSubjectId: string;
    readonly correlationId: string;
    readonly maxFamilyMembers: number;
    readonly maxRedirectDepth: number;
  }
): Promise<DataSubjectIdentityResolutionResult> {
  return database.transaction(
    async (tx): Promise<DataSubjectIdentityResolutionResult> => {
      const initial = await loadGraph(tx, request, false);
      const initialResult = resolveCrmIdentityFamilyGraph(initial);
      if (!initialResult.ok)
        return mapGraphResult(initialResult, request.correlationId);
      // Merge transactions lock source rows first, then all affected party rows
      // in ascending order, and insert a new redirect only near commit. The
      // resolver has no source keys, so it acquires every initially discovered
      // party row first in that same party order. It then locks known redirect
      // evidence. Holding every member party prevents a concurrent merge from
      // adding an edge into the family while the locked reread runs; the
      // redirect range locks and topology signature still detect any committed
      // change visible to that reread without returning a partial family.
      await selectParties(
        tx,
        initial.parties.map((party) => party.id),
        true
      );
      const redirectLosers = initial.redirects.map(
        (redirect) => redirect.loserPartyId
      );
      await selectRedirectsByLosers(tx, redirectLosers, true);

      // The locking reread is the commitment check. It catches a merge that
      // committed between the first snapshot and the lock acquisition and
      // makes a partial family impossible to return successfully.
      const locked = await loadGraph(tx, request, true);
      const lockedResult = resolveCrmIdentityFamilyGraph(locked);
      if (!lockedResult.ok)
        return mapGraphResult(lockedResult, request.correlationId);
      if (projectionSignature(initial) !== projectionSignature(locked)) {
        throw new CrmIdentityTopologyRetry();
      }
      return lockedResult;
    }
  );
}

function unavailable(
  correlationId: string
): DataSubjectIdentityResolutionResult {
  return {
    ok: false,
    error: {
      code: 'unavailable',
      retryable: true,
      correlationId
    }
  };
}

/** Installation-owned CRM identity-family repository; never default-registered. */
export function createCrmIdentityFamilyRepository(
  options: CrmIdentityFamilyRepositoryOptions
): CrmIdentityFamilyRepository {
  return {
    async resolveIdentityFamily(request) {
      const safeCorrelation = safeCorrelationId(request?.correlationId);
      let normalized;
      try {
        normalized = normalizeRequest(request);
      } catch {
        return {
          ok: false,
          error: {
            code: 'invalid-input',
            retryable: false,
            correlationId: safeCorrelation
          }
        };
      }

      for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
        try {
          return await resolveOnce(options.database, normalized);
        } catch (error) {
          // MariaDB raises ER_CHECKREAD when a locking reread encounters a
          // row changed after the transaction's initial consistent snapshot.
          // That is precisely a committed-between-read/lock topology change,
          // so expose it as the retryable public conflict rather than replaying
          // the transaction against a now-different family.
          if (isMariaDbCheckRead(error)) {
            return identityError('topology-conflict', normalized.correlationId);
          }
          if (error instanceof CrmIdentityTopologyRetry) {
            return identityError('topology-conflict', normalized.correlationId);
          }
          if (
            isRetryableCrmTransactionError(error) &&
            attempt + 1 < MAX_TRANSACTION_ATTEMPTS
          ) {
            continue;
          }
          return unavailable(normalized.correlationId);
        }
      }
      return unavailable(normalized.correlationId);
    }
  };
}
