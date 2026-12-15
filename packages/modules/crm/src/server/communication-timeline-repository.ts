import { asc, eq, inArray } from 'drizzle-orm';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import {
  crmInteractions,
  crmPartyMergeRedirects,
  crmParties
} from './db-schema';
import type { CrmDatabase } from './database';
import { isRetryableCrmTransactionError } from './repository';
import type {
  CrmOutboundCommunicationTimelineContext,
  CrmOutboundCommunicationTimelineRepository,
  CrmOutboundCommunicationTimelineRepositoryResult,
  CrmOutboundCommunicationTimelineRequest
} from './communication-timeline-contracts';

type CrmTransaction = Parameters<Parameters<CrmDatabase['transaction']>[0]>[0];

const MAX_REDIRECT_DEPTH = privateDomainBounds.identityRedirectDepth;
const MAX_INTERACTION_ID = 36;
const MAX_AUDIT_CORRELATION_ID = 128;
const REQUEST_ID_PREFIX = 'crm.outbound-communication:';

type PartyRow = {
  readonly id: string;
  readonly state: string;
};

type RedirectRow = {
  readonly loserPartyId: string;
  readonly survivorPartyId: string;
};

type DiscoveredFamily = {
  readonly partyIds: readonly string[];
  readonly redirects: readonly RedirectRow[];
  readonly canonicalPartyId: string;
};

class CommunicationTimelineRetry extends Error {
  constructor() {
    super('CRM communication timeline topology changed during resolution.');
    this.name = 'CommunicationTimelineRetry';
  }
}

function stableCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function boundedOpaque(value: string, maximum: number, field: string): string {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > maximum ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    throw new Error(`${field} is invalid.`);
  }
  return value;
}

function boundedMultilineText(
  value: string,
  maximum: number,
  field: string
): string {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > maximum ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    /[\u0000-\u0009\u000b-\u001f\u007f]/u.test(value)
  ) {
    throw new Error(`${field} is invalid.`);
  }
  return value;
}

function requestIdFor(dispatchId: string): string {
  return boundedOpaque(
    `${REQUEST_ID_PREFIX}${dispatchId}`,
    128,
    'CRM communication request id'
  );
}

function nextInteractionId(
  idFactory: CrmOutboundCommunicationTimelineContext['idFactory']
): string {
  return boundedOpaque(
    idFactory.next(),
    MAX_INTERACTION_ID,
    'CRM interaction id'
  );
}

function nextAuditId(
  idFactory: CrmOutboundCommunicationTimelineContext['idFactory']
): string {
  return boundedOpaque(idFactory.next(), MAX_INTERACTION_ID, 'CRM audit id');
}

function auditCorrelationId(
  factory: CrmOutboundCommunicationTimelineContext['auditCorrelationIdFactory']
): string {
  return boundedOpaque(
    factory.next(),
    MAX_AUDIT_CORRELATION_ID,
    'CRM audit correlation id'
  );
}

function titleFor(request: CrmOutboundCommunicationTimelineRequest): string {
  return boundedOpaque(
    `Outbound communication accepted: ${request.owner}/${request.topic}`,
    255,
    'CRM communication title'
  );
}

function bodyFor(request: CrmOutboundCommunicationTimelineRequest): string {
  return boundedMultilineText(
    [
      `owner=${request.owner}`,
      `topic=${request.topic}`,
      `locale=${request.locale}`,
      `dispatchId=${request.dispatchId}`,
      // crm_interactions.occurred_at is the established second-precision
      // projection. Keep the exact accepted instant in code-owned metadata so
      // idempotent replay still detects any sub-second drift.
      `acceptedAt=${request.acceptedAt.toISOString()}`
    ].join('\n'),
    65_535,
    'CRM communication body'
  );
}

function samePersistedSecond(left: Date, right: Date): boolean {
  return (
    left instanceof Date &&
    right instanceof Date &&
    Number.isFinite(left.getTime()) &&
    Number.isFinite(right.getTime()) &&
    Math.trunc(left.getTime() / 1_000) === Math.trunc(right.getTime() / 1_000)
  );
}

function persistedSecond(value: Date): Date {
  return new Date(Math.trunc(value.getTime() / 1_000) * 1_000);
}

function isExactReplay(
  row: typeof crmInteractions.$inferSelect,
  request: CrmOutboundCommunicationTimelineRequest,
  canonicalPartyId: string,
  requestId: string,
  title: string,
  body: string,
  systemActorId: string
): boolean {
  return (
    row.partyId === canonicalPartyId &&
    row.kind === 'email' &&
    samePersistedSecond(row.occurredAt, request.acceptedAt) &&
    row.title === title &&
    row.body === body &&
    row.locale === request.locale &&
    row.sensitivity === 'personal' &&
    row.actorId === systemActorId &&
    row.requestId === requestId
  );
}

/**
 * Discover the forward merge chain without hydrating any party PII. The
 * complete chain is locked in one ascending-id statement below, matching the
 * CRM merge lock order and keeping concurrent merges from producing a stale
 * interaction party binding.
 */
async function discoverFamily(
  tx: CrmTransaction,
  requestedPartyId: string
): Promise<DiscoveredFamily | null> {
  const partyIds: string[] = [];
  const redirects: RedirectRow[] = [];
  const visited = new Set<string>();
  let currentId = requestedPartyId;

  for (let depth = 0; depth <= MAX_REDIRECT_DEPTH; depth += 1) {
    if (visited.has(currentId)) return null;
    visited.add(currentId);
    const partyRows = await tx
      .select({
        id: crmParties.id,
        state: crmParties.state
      })
      .from(crmParties)
      .where(eq(crmParties.id, currentId))
      .limit(1);
    const party = partyRows[0] as PartyRow | undefined;
    if (!party) return null;
    partyIds.push(party.id);
    if (party.state === 'active') {
      const outgoing = await tx
        .select({
          loserPartyId: crmPartyMergeRedirects.loserPartyId,
          survivorPartyId: crmPartyMergeRedirects.survivorPartyId
        })
        .from(crmPartyMergeRedirects)
        .where(eq(crmPartyMergeRedirects.loserPartyId, party.id))
        .limit(2);
      // A canonical active party must not have a redirect of its own.
      if (outgoing.length > 0) return null;
      return { partyIds, redirects, canonicalPartyId: party.id };
    }
    if (party.state !== 'merged' || depth === MAX_REDIRECT_DEPTH) return null;
    const redirectRows = await tx
      .select({
        loserPartyId: crmPartyMergeRedirects.loserPartyId,
        survivorPartyId: crmPartyMergeRedirects.survivorPartyId
      })
      .from(crmPartyMergeRedirects)
      .where(eq(crmPartyMergeRedirects.loserPartyId, party.id))
      .limit(2);
    if (redirectRows.length !== 1) return null;
    const redirect = redirectRows[0] as RedirectRow;
    if (
      redirect.loserPartyId !== party.id ||
      visited.has(redirect.survivorPartyId)
    )
      return null;
    redirects.push(redirect);
    currentId = redirect.survivorPartyId;
  }
  return null;
}

async function resolveFamilyUnderLock(
  tx: CrmTransaction,
  requestedPartyId: string
): Promise<string | null> {
  const discovered = await discoverFamily(tx, requestedPartyId);
  if (!discovered) return null;
  const familyIds = [...new Set(discovered.partyIds)].sort(stableCompare);
  const lockedParties = (await tx
    .select({
      id: crmParties.id,
      state: crmParties.state
    })
    .from(crmParties)
    .where(inArray(crmParties.id, familyIds))
    .orderBy(asc(crmParties.id))
    .for('update')) as PartyRow[];
  if (lockedParties.length !== familyIds.length)
    throw new CommunicationTimelineRetry();

  const loserIds = discovered.redirects
    .map((redirect) => redirect.loserPartyId)
    .sort(stableCompare);
  const lockedRedirects =
    loserIds.length === 0
      ? []
      : ((await tx
          .select({
            loserPartyId: crmPartyMergeRedirects.loserPartyId,
            survivorPartyId: crmPartyMergeRedirects.survivorPartyId
          })
          .from(crmPartyMergeRedirects)
          .where(inArray(crmPartyMergeRedirects.loserPartyId, loserIds))
          .orderBy(asc(crmPartyMergeRedirects.loserPartyId))
          .for('update')) as RedirectRow[]);

  const lockedById = new Map(lockedParties.map((party) => [party.id, party]));
  if (
    discovered.partyIds.some((partyId, index) => {
      const party = lockedById.get(partyId);
      return (
        !party ||
        (index < discovered.partyIds.length - 1
          ? party.state !== 'merged'
          : party.state !== 'active')
      );
    })
  )
    throw new CommunicationTimelineRetry();

  const expectedRedirects = new Map(
    discovered.redirects.map((redirect) => [
      redirect.loserPartyId,
      redirect.survivorPartyId
    ])
  );
  if (
    lockedRedirects.length !== expectedRedirects.size ||
    lockedRedirects.some(
      (redirect) =>
        expectedRedirects.get(redirect.loserPartyId) !==
        redirect.survivorPartyId
    )
  ) {
    throw new CommunicationTimelineRetry();
  }
  return discovered.canonicalPartyId;
}

async function recordAcceptedOnce(
  database: CrmDatabase,
  request: CrmOutboundCommunicationTimelineRequest,
  context: CrmOutboundCommunicationTimelineContext
): Promise<CrmOutboundCommunicationTimelineRepositoryResult> {
  return database.transaction(
    async (tx): Promise<CrmOutboundCommunicationTimelineRepositoryResult> => {
      const canonicalPartyId = await resolveFamilyUnderLock(
        tx,
        request.partyId
      );
      if (!canonicalPartyId) return { outcome: 'not-found' };

      const requestId = requestIdFor(request.dispatchId);
      const title = titleFor(request);
      const body = bodyFor(request);
      const existingRows = await tx
        .select()
        .from(crmInteractions)
        .where(eq(crmInteractions.requestId, requestId))
        .limit(1)
        .for('update');
      const existing = existingRows[0];
      if (existing) {
        return isExactReplay(
          existing,
          request,
          canonicalPartyId,
          requestId,
          title,
          body,
          context.systemActorId
        )
          ? { outcome: 'replayed' }
          : { outcome: 'conflict' };
      }

      const interactionId = nextInteractionId(context.idFactory);
      const storedAuditCorrelationId = auditCorrelationId(
        context.auditCorrelationIdFactory
      );
      await tx.insert(crmInteractions).values({
        id: interactionId,
        partyId: canonicalPartyId,
        originPartyId: null,
        kind: 'email',
        // Avoid relying on the engines' different DATETIME(0) coercion:
        // MariaDB truncates fractional seconds while MySQL rounds them.
        occurredAt: persistedSecond(request.acceptedAt),
        title,
        body,
        locale: request.locale,
        sensitivity: 'personal',
        actorId: context.systemActorId,
        correlationId: storedAuditCorrelationId,
        requestId,
        lockVersion: 1,
        createdAt: context.now,
        updatedAt: context.now
      });
      await tx.insert(auditEvents).values({
        id: nextAuditId(context.idFactory),
        actorId: context.systemActorId,
        action: 'crm.communication.accepted',
        entityType: 'crm_interaction',
        entityId: interactionId,
        payload: {
          surface: 'system',
          owner: request.owner,
          topic: request.topic,
          locale: request.locale,
          dispatchId: request.dispatchId,
          auditCorrelationId: storedAuditCorrelationId
        },
        ipAddress: null,
        createdAt: context.now
      });
      return { outcome: 'recorded' };
    }
  );
}

export function createCrmOutboundCommunicationTimelineRepository(
  database: CrmDatabase
): CrmOutboundCommunicationTimelineRepository {
  return {
    async recordAccepted(request, context) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          return await recordAcceptedOnce(database, request, context);
        } catch (error) {
          if (error instanceof CommunicationTimelineRetry && attempt < 2)
            continue;
          if (isRetryableCrmTransactionError(error) && attempt < 2) continue;
          throw error;
        }
      }
      throw new Error(
        'CRM communication timeline transaction retry exhausted.'
      );
    }
  };
}
