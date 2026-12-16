import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  crmContactPoints,
  crmInteractions,
  crmParties,
  crmPartyAddresses,
  crmPartyMergeRedirects,
  crmPartyMergeReviews,
  crmPartyLegalHoldState,
  crmPartyNames,
  crmPartyRelationships,
  crmPartySources,
  crmPartyTags
} from './db-schema';
import type { CrmDatabase } from './database';
import {
  CRM_MERGE_MAX_ACTIVE_RELATIONSHIPS,
  CRM_MERGE_MAX_RELATIONSHIP_PARTICIPANTS,
  canonicalCrmMergePlan,
  defaultCrmMergeHashProvider,
  type CrmMergePlan,
  type CrmMergeRepository,
  type CrmMergeRepositoryApplyResult,
  type CrmMergeReviewIssueRequest,
  type CrmMergeApplyRepositoryRequest,
  type CrmMergePreviewRepositoryRequest
} from './merge-contracts';
import type { CrmLookupProtector } from './contracts';
import { normalizeContact, protectLookup } from './normalizers';
import { isRetryableCrmTransactionError } from './repository';

type CrmTransaction = Parameters<Parameters<CrmDatabase['transaction']>[0]>[0];
const MAX_ATTEMPTS = 3;
const NAME_MAX = 8;
const CONTACT_MAX = 16;
const ADDRESS_MAX = 8;
const SOURCE_MAX = 16;
const TAG_MAX = 32;
const OUTGOING_RELATIONSHIP_MAX = 64;
const MERGE_IDENTITY_FAMILY_MAX = privateDomainBounds.identityFamilyMembers;
const MERGE_IDENTITY_DEPTH_MAX = privateDomainBounds.identityRedirectDepth;

class MergeRetry extends Error {}

type CrmMergeFamilyParty = Pick<
  typeof crmParties.$inferSelect,
  'id' | 'state' | 'lockVersion'
>;
type CrmMergeFamilyRedirect = Pick<
  typeof crmPartyMergeRedirects.$inferSelect,
  'loserPartyId' | 'survivorPartyId'
>;

type CrmMergeFamilyResult =
  | {
      readonly outcome: 'ok';
      readonly partyIds: readonly string[];
      readonly signature: string;
    }
  | { readonly outcome: 'invalid' | 'limit-exceeded' | 'topology-changed' };

interface CrmMergeFamilyLoadOptions {
  /** Party rows already locked in one global ascending-id statement. */
  readonly knownParties?: ReadonlyMap<string, CrmMergeFamilyParty>;
  /** Lock redirect evidence after the complete party lock is held. */
  readonly lockRedirects?: boolean;
}

function stable(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function id(factory: { next(): string }): string {
  const value = factory.next();
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 36 ||
    value.trim() !== value ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    throw new Error('CRM merge id is invalid.');
  return value;
}

function state(
  value: string
): 'active' | 'restricted' | 'anonymized' | 'merged' {
  if (
    value === 'active' ||
    value === 'restricted' ||
    value === 'anonymized' ||
    value === 'merged'
  )
    return value;
  throw new Error('CRM party state is invalid.');
}

function kind(value: string): 'person' | 'organization' {
  if (value === 'person' || value === 'organization') return value;
  throw new Error('CRM party kind is invalid.');
}

function fingerprint(rows: readonly string[]): string {
  return [...rows].sort(stable).join('\u0001');
}

/** Hash the PII-bearing/internal signatures before they become a staff DTO. */
export function digestCrmMergePlanFingerprint(rows: readonly string[]): string {
  return createHash('sha256').update(fingerprint(rows)).digest('hex');
}

/** Deterministic survivor-preserving exact-contact union; intentionally pure for review. */
export function selectCrmMergeContactIds(
  contacts: readonly (Pick<
    typeof crmContactPoints.$inferSelect,
    'id' | 'partyId' | 'kind' | 'value' | 'verifiedAt'
  > & { readonly canonicalValue: string })[],
  survivorPartyId: string
): readonly string[] {
  const selected = new Map<string, string>();
  for (const row of [...contacts].sort((left, right) => {
    const survivorFirst =
      Number(left.partyId !== survivorPartyId) -
      Number(right.partyId !== survivorPartyId);
    if (survivorFirst) return survivorFirst;
    const verifiedFirst =
      Number(Boolean(right.verifiedAt)) - Number(Boolean(left.verifiedAt));
    return verifiedFirst || stable(left.id, right.id);
  })) {
    const key = `${row.kind}\u0000${row.canonicalValue}`;
    if (!selected.has(key)) selected.set(key, row.id);
  }
  return [...selected.values()];
}

async function canonicalMergeContacts(
  contacts: readonly (typeof crmContactPoints.$inferSelect)[],
  defaultPhoneCountry: import('libphonenumber-js').CountryCode | undefined
) {
  return Promise.all(
    contacts.map(async (row, index) => ({
      row,
      canonicalValue: normalizeContact(
        {
          kind: row.kind === 'phone' ? 'phone' : 'email',
          value: row.value
        },
        defaultPhoneCountry,
        index
      ).canonicalValue
    }))
  );
}

function relationshipKey(
  row: Pick<
    typeof crmPartyRelationships.$inferSelect,
    'sourcePartyId' | 'targetPartyId' | 'relationType'
  >
): string {
  return `${row.sourcePartyId}\u0000${row.targetPartyId}\u0000${row.relationType}`;
}

type ActiveRelationship = typeof crmPartyRelationships.$inferSelect;

function activeMergeRelationshipRowsCondition(
  survivorPartyId: string,
  loserPartyId: string
) {
  return and(
    eq(crmPartyRelationships.active, true),
    or(
      inArray(crmPartyRelationships.sourcePartyId, [
        survivorPartyId,
        loserPartyId
      ]),
      inArray(crmPartyRelationships.targetPartyId, [
        survivorPartyId,
        loserPartyId
      ])
    )
  );
}

function inactiveCollisionConditions(
  rows: readonly ActiveRelationship[],
  survivorPartyId: string,
  loserPartyId: string
) {
  const conditions = rows.flatMap((row) => {
    if (
      row.sourcePartyId !== loserPartyId &&
      row.targetPartyId !== loserPartyId
    )
      return [];
    const sourcePartyId =
      row.sourcePartyId === loserPartyId ? survivorPartyId : row.sourcePartyId;
    const targetPartyId =
      row.targetPartyId === loserPartyId ? survivorPartyId : row.targetPartyId;
    if (sourcePartyId === targetPartyId) return [];
    return [
      and(
        eq(crmPartyRelationships.sourcePartyId, sourcePartyId),
        eq(crmPartyRelationships.targetPartyId, targetPartyId),
        eq(crmPartyRelationships.relationType, row.relationType)
      )
    ];
  });
  return conditions.length ? or(...conditions) : undefined;
}

async function mergeRelationshipEnvelope(
  tx: CrmTransaction,
  survivorPartyId: string,
  loserPartyId: string,
  lock: boolean
): Promise<readonly ActiveRelationship[]> {
  const active = await locked(
    tx
      .select()
      .from(crmPartyRelationships)
      .where(
        activeMergeRelationshipRowsCondition(survivorPartyId, loserPartyId)
      )
      .orderBy(asc(crmPartyRelationships.id))
      // Fetch one extra row only: a high-degree graph must fail before it can
      // expand the collision OR-clause or participant-lock set.
      .limit(CRM_MERGE_MAX_ACTIVE_RELATIONSHIPS + 1),
    lock
  );
  const collisions = inactiveCollisionConditions(
    active,
    survivorPartyId,
    loserPartyId
  );
  if (!collisions) return active;
  const inactive = await locked(
    tx
      .select()
      .from(crmPartyRelationships)
      .where(and(eq(crmPartyRelationships.active, false), collisions))
      .orderBy(asc(crmPartyRelationships.id)),
    lock
  );
  return [...active, ...inactive].sort((left, right) =>
    stable(left.id, right.id)
  );
}

export function crmMergeRelationshipParticipantIds(
  rows: readonly ActiveRelationship[],
  survivorPartyId: string,
  loserPartyId: string
): readonly string[] {
  return [
    ...new Set([
      survivorPartyId,
      loserPartyId,
      ...rows.flatMap((row) => [row.sourcePartyId, row.targetPartyId])
    ])
  ].sort(stable);
}

function relationshipSignature(rows: readonly ActiveRelationship[]): string {
  return fingerprint(
    rows.map(
      (row) =>
        `${row.id}\u0000${row.sourcePartyId}\u0000${row.targetPartyId}\u0000${row.relationType}\u0000${Number(row.active)}\u0000${row.lockVersion}`
    )
  );
}

export interface CrmMergeRelationshipDecision {
  readonly id: string;
  readonly active: boolean;
  readonly sourcePartyId: string;
  readonly targetPartyId: string;
  readonly changed: boolean;
}

/**
 * Preserve existing survivor rows, then rewire only loser-touching rows. This
 * makes a merge collision deterministic without altering unrelated survivor
 * incoming history.
 */
export function decideCrmMergeRelationships(
  rows: readonly ActiveRelationship[],
  survivorPartyId: string,
  loserPartyId: string,
  partyStates: ReadonlyMap<string, ReturnType<typeof state>>
): readonly CrmMergeRelationshipDecision[] {
  const keys = new Set<string>();
  const decisions = new Map<string, CrmMergeRelationshipDecision>(
    rows.map(
      (row) =>
        [
          row.id,
          {
            id: row.id,
            active: row.active,
            sourcePartyId: row.sourcePartyId,
            targetPartyId: row.targetPartyId,
            changed: false
          }
        ] satisfies [string, CrmMergeRelationshipDecision]
    )
  );
  const inactiveBySignature = new Map<string, ActiveRelationship>();
  for (const row of rows) {
    const touchesLoser =
      row.sourcePartyId === loserPartyId || row.targetPartyId === loserPartyId;
    if (!row.active && !touchesLoser)
      inactiveBySignature.set(relationshipKey(row), row);
    if (row.active && !touchesLoser) {
      keys.add(relationshipKey(row));
    }
  }
  for (const row of rows
    .filter(
      (candidate) =>
        candidate.active &&
        (candidate.sourcePartyId === loserPartyId ||
          candidate.targetPartyId === loserPartyId)
    )
    .sort((left, right) => stable(left.id, right.id))) {
    const sourcePartyId =
      row.sourcePartyId === loserPartyId ? survivorPartyId : row.sourcePartyId;
    const targetPartyId =
      row.targetPartyId === loserPartyId ? survivorPartyId : row.targetPartyId;
    const key = relationshipKey({
      sourcePartyId,
      targetPartyId,
      relationType: row.relationType
    });
    const safe =
      sourcePartyId !== targetPartyId &&
      partyStates.get(sourcePartyId) === 'active' &&
      partyStates.get(targetPartyId) === 'active';
    const inactiveCollision = inactiveBySignature.get(key);
    if (!safe || keys.has(key)) {
      decisions.set(row.id, {
        id: row.id,
        active: false,
        sourcePartyId,
        targetPartyId,
        changed: true
      });
    } else if (inactiveCollision) {
      // The unique signature is already held by a survivor-side inactive row.
      // Reactivate it and preserve the loser row as inactive history.
      decisions.set(inactiveCollision.id, {
        id: inactiveCollision.id,
        active: true,
        sourcePartyId,
        targetPartyId,
        changed: true
      });
      decisions.set(row.id, {
        id: row.id,
        active: false,
        sourcePartyId,
        targetPartyId,
        changed: true
      });
      keys.add(key);
    } else {
      decisions.set(row.id, {
        id: row.id,
        active: true,
        sourcePartyId,
        targetPartyId,
        changed: true
      });
      keys.add(key);
    }
  }
  return rows.map((row) => decisions.get(row.id)!).filter(Boolean);
}

function planBounds(plan: CrmMergePlan): boolean {
  return (
    plan.counts.names <= NAME_MAX &&
    plan.counts.contacts <= CONTACT_MAX &&
    plan.counts.addresses <= ADDRESS_MAX &&
    plan.counts.sources <= SOURCE_MAX &&
    plan.counts.tags <= TAG_MAX &&
    plan.counts.activeOutgoingRelationships <= OUTGOING_RELATIONSHIP_MAX &&
    plan.counts.activeRelationships <= CRM_MERGE_MAX_ACTIVE_RELATIONSHIPS &&
    plan.counts.relationshipParticipants <=
      CRM_MERGE_MAX_RELATIONSHIP_PARTICIPANTS
  );
}

async function partyRows(
  tx: CrmTransaction,
  ids: readonly string[],
  lock: boolean
) {
  if (!ids.length) return [];
  const query = tx
    .select()
    .from(crmParties)
    .where(inArray(crmParties.id, [...ids].sort(stable)))
    .orderBy(asc(crmParties.id));
  return lock ? query.for('update') : query;
}

function locked<T>(
  query: Promise<T> & { for: (strength: 'update') => Promise<T> },
  lock: boolean
): Promise<T> {
  return lock ? query.for('update') : query;
}

async function mergeFamilyPartyRows(
  tx: CrmTransaction,
  ids: readonly string[]
): Promise<CrmMergeFamilyParty[]> {
  if (!ids.length) return [];
  return tx
    .select({
      id: crmParties.id,
      state: crmParties.state,
      lockVersion: crmParties.lockVersion
    })
    .from(crmParties)
    .where(inArray(crmParties.id, [...new Set(ids)].sort(stable)))
    .orderBy(asc(crmParties.id));
}

async function mergeFamilyIncomingRedirects(
  tx: CrmTransaction,
  survivorPartyIds: readonly string[],
  lock: boolean
): Promise<CrmMergeFamilyRedirect[]> {
  if (!survivorPartyIds.length) return [];
  const query = tx
    .select({
      loserPartyId: crmPartyMergeRedirects.loserPartyId,
      survivorPartyId: crmPartyMergeRedirects.survivorPartyId
    })
    .from(crmPartyMergeRedirects)
    .where(
      inArray(
        crmPartyMergeRedirects.survivorPartyId,
        [...new Set(survivorPartyIds)].sort(stable)
      )
    )
    .orderBy(
      asc(crmPartyMergeRedirects.survivorPartyId),
      asc(crmPartyMergeRedirects.loserPartyId)
    )
    .limit(MERGE_IDENTITY_FAMILY_MAX + 1);
  return lock ? query.for('update') : query;
}

async function mergeFamilyOutgoingRedirects(
  tx: CrmTransaction,
  loserPartyId: string,
  lock: boolean
): Promise<CrmMergeFamilyRedirect[]> {
  const query = tx
    .select({
      loserPartyId: crmPartyMergeRedirects.loserPartyId,
      survivorPartyId: crmPartyMergeRedirects.survivorPartyId
    })
    .from(crmPartyMergeRedirects)
    .where(eq(crmPartyMergeRedirects.loserPartyId, loserPartyId))
    .limit(1);
  return lock ? query.for('update') : query;
}

/**
 * Load only bounded identity topology for one active merge principal. The
 * reverse walk includes old merged predecessors, where a legacy legal hold
 * may still be attached. When `knownParties` is supplied, no newly discovered
 * party is locked: a topology change is retried by the caller so every retry
 * acquires its complete party set in one ascending-id lock statement.
 */
async function loadMergeFamily(
  tx: CrmTransaction,
  rootPartyId: string,
  options: CrmMergeFamilyLoadOptions = {}
): Promise<CrmMergeFamilyResult> {
  const knownParties = options.knownParties;
  const lockRedirects = options.lockRedirects ?? false;
  const rootRows = knownParties
    ? [knownParties.get(rootPartyId)].filter(
        (row): row is CrmMergeFamilyParty => Boolean(row)
      )
    : await mergeFamilyPartyRows(tx, [rootPartyId]);
  const root = rootRows[0];
  if (!root || root.state !== 'active')
    return { outcome: knownParties ? 'topology-changed' : 'invalid' };

  // An active party is a terminal canonical node. An outgoing redirect here
  // is malformed topology, not a reason to ignore the predecessor family.
  if (
    (await mergeFamilyOutgoingRedirects(tx, rootPartyId, lockRedirects))
      .length > 0
  ) {
    return { outcome: knownParties ? 'topology-changed' : 'invalid' };
  }

  const partyIds = new Set<string>([rootPartyId]);
  const redirects = new Map<string, CrmMergeFamilyRedirect>();
  let frontier = [rootPartyId];
  for (let depth = 0; depth <= MERGE_IDENTITY_DEPTH_MAX; depth += 1) {
    const incoming = await mergeFamilyIncomingRedirects(
      tx,
      frontier,
      lockRedirects
    );
    if (depth === MERGE_IDENTITY_DEPTH_MAX) {
      return incoming.length > 0
        ? { outcome: 'limit-exceeded' }
        : {
            outcome: 'ok',
            partyIds: [...partyIds].sort(stable),
            signature: JSON.stringify({
              rootPartyId,
              partyIds: [...partyIds].sort(stable),
              redirects: [...redirects.values()].sort((left, right) =>
                stable(left.loserPartyId, right.loserPartyId)
              )
            })
          };
    }
    if (incoming.length === 0) break;
    if (partyIds.size + incoming.length > MERGE_IDENTITY_FAMILY_MAX) {
      return { outcome: 'limit-exceeded' };
    }
    if (incoming.some((redirect) => partyIds.has(redirect.loserPartyId))) {
      return { outcome: knownParties ? 'topology-changed' : 'invalid' };
    }

    const predecessorRows = knownParties
      ? incoming.map((redirect) => knownParties.get(redirect.loserPartyId))
      : await mergeFamilyPartyRows(
          tx,
          incoming.map((redirect) => redirect.loserPartyId)
        );
    if (
      predecessorRows.length !== incoming.length ||
      predecessorRows.some((row) => !row)
    ) {
      return { outcome: knownParties ? 'topology-changed' : 'invalid' };
    }
    if (predecessorRows.some((row) => row!.state !== 'merged')) {
      return { outcome: knownParties ? 'topology-changed' : 'invalid' };
    }
    for (const redirect of incoming) {
      redirects.set(redirect.loserPartyId, redirect);
      partyIds.add(redirect.loserPartyId);
    }
    frontier = incoming.map((redirect) => redirect.loserPartyId).sort(stable);
  }

  return {
    outcome: 'ok',
    partyIds: [...partyIds].sort(stable),
    signature: JSON.stringify({
      rootPartyId,
      partyIds: [...partyIds].sort(stable),
      redirects: [...redirects.values()].sort((left, right) =>
        stable(left.loserPartyId, right.loserPartyId)
      )
    })
  };
}

async function loadMergeFamilies(
  tx: CrmTransaction,
  rootPartyIds: readonly string[],
  options: CrmMergeFamilyLoadOptions = {}
): Promise<CrmMergeFamilyResult> {
  const roots = [...new Set(rootPartyIds)].sort(stable);
  const familyIds = new Set<string>();
  const signatures: string[] = [];
  for (const rootPartyId of roots) {
    const family = await loadMergeFamily(tx, rootPartyId, options);
    if (family.outcome !== 'ok') return family;
    for (const partyId of family.partyIds) familyIds.add(partyId);
    signatures.push(family.signature);
  }
  return {
    outcome: 'ok',
    partyIds: [...familyIds].sort(stable),
    signature: JSON.stringify(signatures.sort(stable))
  };
}

async function mergeLegalHoldRows(
  tx: CrmTransaction,
  partyIds: readonly string[],
  lock: boolean
) {
  if (!partyIds.length) return [];
  const query = tx
    .select({
      partyId: crmPartyLegalHoldState.partyId,
      active: crmPartyLegalHoldState.active
    })
    .from(crmPartyLegalHoldState)
    .where(
      inArray(
        crmPartyLegalHoldState.partyId,
        [...new Set(partyIds)].sort(stable)
      )
    )
    .orderBy(asc(crmPartyLegalHoldState.partyId));
  return lock ? query.for('update') : query;
}

export function crmMergeHasActiveLegalHold(
  rows: readonly { readonly active: boolean }[]
): boolean {
  return rows.some((row) => row.active);
}

async function collectPlan(
  tx: CrmTransaction,
  request: CrmMergePreviewRepositoryRequest,
  lock: boolean,
  defaultPhoneCountry: import('libphonenumber-js').CountryCode | undefined
): Promise<
  | CrmMergePlan
  | null
  | { readonly outcome: 'invalid' }
  | { readonly outcome: 'limit-exceeded' }
> {
  const principal = await partyRows(
    tx,
    [request.survivorPartyId, request.loserPartyId],
    lock
  );
  if (principal.length !== 2) return null;
  const survivor = principal.find((row) => row.id === request.survivorPartyId);
  const loser = principal.find((row) => row.id === request.loserPartyId);
  if (
    !survivor ||
    !loser ||
    state(survivor.state) !== 'active' ||
    state(loser.state) !== 'active' ||
    kind(survivor.kind) !== kind(loser.kind)
  ) {
    return { outcome: 'invalid' };
  }
  const [names, contacts, addressLinks, sources, tags, interactions, touching] =
    await Promise.all([
      locked(
        tx
          .select()
          .from(crmPartyNames)
          .where(inArray(crmPartyNames.partyId, [survivor.id, loser.id]))
          .orderBy(asc(crmPartyNames.id)),
        lock
      ),
      locked(
        tx
          .select()
          .from(crmContactPoints)
          .where(inArray(crmContactPoints.partyId, [survivor.id, loser.id]))
          .orderBy(asc(crmContactPoints.id)),
        lock
      ),
      locked(
        tx
          .select()
          .from(crmPartyAddresses)
          .where(inArray(crmPartyAddresses.partyId, [survivor.id, loser.id]))
          .orderBy(asc(crmPartyAddresses.id)),
        lock
      ),
      locked(
        tx
          .select()
          .from(crmPartySources)
          .where(inArray(crmPartySources.partyId, [survivor.id, loser.id]))
          .orderBy(asc(crmPartySources.id)),
        lock
      ),
      locked(
        tx
          .select()
          .from(crmPartyTags)
          .where(inArray(crmPartyTags.partyId, [survivor.id, loser.id]))
          .orderBy(asc(crmPartyTags.tagId)),
        lock
      ),
      locked(
        tx
          .select({
            id: crmInteractions.id,
            originPartyId: crmInteractions.originPartyId
          })
          .from(crmInteractions)
          .where(eq(crmInteractions.partyId, loser.id))
          .orderBy(asc(crmInteractions.id)),
        lock
      ),
      mergeRelationshipEnvelope(tx, survivor.id, loser.id, lock)
    ]);
  const activeRelationships = touching.filter((row) => row.active);
  if (activeRelationships.length > CRM_MERGE_MAX_ACTIVE_RELATIONSHIPS)
    return { outcome: 'limit-exceeded' };
  const participantIds = crmMergeRelationshipParticipantIds(
    touching,
    survivor.id,
    loser.id
  );
  if (participantIds.length > CRM_MERGE_MAX_RELATIONSHIP_PARTICIPANTS)
    return { outcome: 'limit-exceeded' };
  const participants = await partyRows(tx, participantIds, false);
  if (participants.length !== participantIds.length)
    return { outcome: 'invalid' };
  const participantStates = new Map(
    participants.map((party) => [party.id, state(party.state)])
  );
  const relationshipDecisions = decideCrmMergeRelationships(
    touching,
    survivor.id,
    loser.id,
    participantStates
  );
  const normalizedContacts = await canonicalMergeContacts(
    contacts,
    defaultPhoneCountry
  );
  const selectedContactIds = new Set(
    selectCrmMergeContactIds(
      normalizedContacts.map(({ row, canonicalValue }) => ({
        ...row,
        canonicalValue
      })),
      survivor.id
    )
  );
  const addresses = new Set(
    addressLinks.map((row) => `${row.addressId}\u0000${row.role}`)
  );
  const tagIds = new Set(tags.map((row) => row.tagId));
  const activeOutgoing = relationshipDecisions.filter(
    (row) => row.active && row.sourcePartyId === survivor.id
  ).length;
  const result: CrmMergePlan = {
    survivorPartyId: survivor.id,
    loserPartyId: loser.id,
    survivorVersion: survivor.lockVersion,
    loserVersion: loser.lockVersion,
    kind: kind(survivor.kind),
    counts: {
      names: names.length,
      contacts: selectedContactIds.size,
      addresses: addresses.size,
      sources: sources.length,
      tags: tagIds.size,
      activeOutgoingRelationships: activeOutgoing,
      activeRelationships: activeRelationships.length,
      relationshipParticipants: participantIds.length,
      interactions: interactions.length
    },
    fingerprint: digestCrmMergePlanFingerprint([
      ...names.map((row) => `n:${row.id}:${row.partyId}:${row.lockVersion}`),
      ...normalizedContacts.map(
        ({ row, canonicalValue }) =>
          `c:${row.id}:${row.partyId}:${row.lockVersion}:${canonicalValue}`
      ),
      ...addressLinks.map(
        (row) =>
          `a:${row.id}:${row.partyId}:${row.addressId}:${row.role}:${row.lockVersion}`
      ),
      ...sources.map((row) => `s:${row.id}:${row.partyId}:${row.lockVersion}`),
      ...tags.map((row) => `t:${row.partyId}:${row.tagId}`),
      ...interactions.map((row) => `i:${row.id}:${row.originPartyId ?? ''}`),
      ...touching.map(
        (row) =>
          `r:${row.id}:${row.sourcePartyId}:${row.targetPartyId}:${row.relationType}:${Number(row.active)}:${row.lockVersion}`
      )
    ])
  };
  return planBounds(result) ? result : { outcome: 'limit-exceeded' };
}

async function auditMerge(
  tx: CrmTransaction,
  request: CrmMergeApplyRepositoryRequest,
  version: number
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: id(request.idFactory),
    actorId: request.actorId,
    action: 'crm.party.merge',
    entityType: 'crm_party',
    entityId: request.survivorPartyId,
    payload: {
      survivorPartyId: request.survivorPartyId,
      loserPartyId: request.loserPartyId,
      version,
      surface: request.surface ?? 'admin',
      ...(request.credentialId ? { credentialId: request.credentialId } : {}),
      ...(request.operatorAttested ? { operatorAttested: true } : {}),
      correlationId: request.auditCorrelationId
    },
    ipAddress: request.ipAddress,
    createdAt: request.now
  });
}

export function isCrmMergeRequestReplay(
  row: Pick<
    typeof crmPartyMergeRedirects.$inferSelect,
    'survivorPartyId' | 'loserPartyId' | 'planHash' | 'actorId'
  >,
  request: Pick<
    CrmMergeApplyRepositoryRequest,
    'survivorPartyId' | 'loserPartyId' | 'planHash' | 'actorId'
  >
): boolean {
  return (
    row.survivorPartyId === request.survivorPartyId &&
    row.loserPartyId === request.loserPartyId &&
    row.planHash === request.planHash &&
    row.actorId === request.actorId
  );
}

async function applyOnce(
  database: CrmDatabase,
  lookupProtector: CrmLookupProtector,
  defaultPhoneCountry: import('libphonenumber-js').CountryCode | undefined,
  hash: typeof defaultCrmMergeHashProvider,
  request: CrmMergeApplyRepositoryRequest
): Promise<CrmMergeRepositoryApplyResult> {
  return database.transaction(
    async (tx): Promise<CrmMergeRepositoryApplyResult> => {
      // Globally unique idempotency is checked under a lock before the review;
      // an exact replay must be possible after the one-shot review was consumed.
      const existingRedirects = await tx
        .select()
        .from(crmPartyMergeRedirects)
        .where(
          or(
            eq(crmPartyMergeRedirects.requestId, request.requestId),
            eq(crmPartyMergeRedirects.loserPartyId, request.loserPartyId)
          )
        )
        .limit(2)
        .for('update');
      const existingRedirect = existingRedirects.find(
        (row) => row.requestId === request.requestId
      );
      if (existingRedirect) {
        return isCrmMergeRequestReplay(existingRedirect, request)
          ? {
              outcome: 'unchanged',
              survivorPartyId: existingRedirect.survivorPartyId,
              version: existingRedirect.survivorCommitmentVersion
            }
          : { outcome: 'conflict' };
      }
      if (existingRedirects.length) return { outcome: 'conflict' };

      const reviews = await tx
        .select()
        .from(crmPartyMergeReviews)
        .where(eq(crmPartyMergeReviews.tokenHash, request.reviewTokenHash))
        .limit(1)
        .for('update');
      const review = reviews[0];
      if (
        !review ||
        review.consumedAt ||
        review.expiresAt.getTime() <= request.now.getTime() ||
        review.actorId !== request.actorId ||
        review.survivorPartyId !== request.survivorPartyId ||
        review.loserPartyId !== request.loserPartyId ||
        review.survivorCommitmentVersion !== request.survivorExpectedVersion ||
        review.loserCommitmentVersion !== request.loserExpectedVersion ||
        review.planHash !== request.planHash
      )
        return { outcome: 'conflict' };

      const discoveredFamilies = await loadMergeFamilies(tx, [
        request.survivorPartyId,
        request.loserPartyId
      ]);
      if (discoveredFamilies.outcome === 'limit-exceeded')
        return { outcome: 'limit-exceeded' };
      if (discoveredFamilies.outcome !== 'ok') return { outcome: 'conflict' };

      // Discover, but do not lock, the bounded relationship envelope first.
      // After the source-before-party locks below, it is re-read under lock and
      // any changed participant/signature retries the entire transaction.
      const discoveredRelationships = await mergeRelationshipEnvelope(
        tx,
        request.survivorPartyId,
        request.loserPartyId,
        false
      );
      if (
        discoveredRelationships.filter((row) => row.active).length >
        CRM_MERGE_MAX_ACTIVE_RELATIONSHIPS
      ) {
        return { outcome: 'limit-exceeded' };
      }
      const discoveredParticipantIds = crmMergeRelationshipParticipantIds(
        discoveredRelationships,
        request.survivorPartyId,
        request.loserPartyId
      );
      if (
        discoveredParticipantIds.length >
        CRM_MERGE_MAX_RELATIONSHIP_PARTICIPANTS
      )
        return { outcome: 'limit-exceeded' };

      // Source upserts lock `(source, sourceKey)` before their party. Merge uses
      // the same source-before-party shape; association operations have no
      // source locks and lock all their parties in ascending id order.
      await tx
        .select({ id: crmPartySources.id })
        .from(crmPartySources)
        .where(
          inArray(crmPartySources.partyId, [
            request.survivorPartyId,
            request.loserPartyId
          ])
        )
        .orderBy(
          asc(crmPartySources.source),
          asc(crmPartySources.sourceKey),
          asc(crmPartySources.id)
        )
        .for('update');
      const lockedParticipants = await partyRows(
        tx,
        [
          ...new Set([
            ...discoveredFamilies.partyIds,
            ...discoveredParticipantIds
          ])
        ],
        true
      );
      if (
        lockedParticipants.length !==
        new Set([...discoveredFamilies.partyIds, ...discoveredParticipantIds])
          .size
      ) {
        throw new MergeRetry();
      }
      const lockedPartyMap = new Map<string, CrmMergeFamilyParty>(
        lockedParticipants.map((party): [string, CrmMergeFamilyParty] => [
          party.id,
          {
            id: party.id,
            state: party.state,
            lockVersion: party.lockVersion
          }
        ])
      );
      const lockedFamilies = await loadMergeFamilies(
        tx,
        [request.survivorPartyId, request.loserPartyId],
        { knownParties: lockedPartyMap, lockRedirects: true }
      );
      if (lockedFamilies.outcome === 'limit-exceeded')
        return { outcome: 'limit-exceeded' };
      if (
        lockedFamilies.outcome !== 'ok' ||
        lockedFamilies.signature !== discoveredFamilies.signature ||
        lockedFamilies.partyIds.some(
          (partyId, index) => partyId !== discoveredFamilies.partyIds[index]
        ) ||
        lockedFamilies.partyIds.length !== discoveredFamilies.partyIds.length
      ) {
        throw new MergeRetry();
      }
      const legalHolds = await mergeLegalHoldRows(
        tx,
        lockedFamilies.partyIds,
        true
      );
      if (crmMergeHasActiveLegalHold(legalHolds))
        return { outcome: 'conflict' };
      const touching = await mergeRelationshipEnvelope(
        tx,
        request.survivorPartyId,
        request.loserPartyId,
        true
      );
      const lockedParticipantIds = crmMergeRelationshipParticipantIds(
        touching,
        request.survivorPartyId,
        request.loserPartyId
      );
      if (
        relationshipSignature(touching) !==
          relationshipSignature(discoveredRelationships) ||
        lockedParticipantIds.length !== discoveredParticipantIds.length ||
        lockedParticipantIds.some(
          (partyId, index) => partyId !== discoveredParticipantIds[index]
        )
      ) {
        throw new MergeRetry();
      }
      const plan = await collectPlan(
        tx,
        {
          survivorPartyId: request.survivorPartyId,
          loserPartyId: request.loserPartyId
        },
        true,
        defaultPhoneCountry
      );
      if (plan === null) return { outcome: 'invalid' };
      if ('outcome' in plan) return plan;
      if (
        plan.survivorVersion !== request.survivorExpectedVersion ||
        plan.loserVersion !== request.loserExpectedVersion
      ) {
        return { outcome: 'conflict' };
      }
      // The review's hash is a commitment to the locked plan, not merely two
      // party versions. It catches a timeline or relationship change that did
      // not itself bump the party metadata version.
      if (hash.hash(canonicalCrmMergePlan(plan)) !== request.planHash)
        return { outcome: 'conflict' };

      const participantStates = new Map(
        lockedParticipants.map((party) => [party.id, state(party.state)])
      );

      const [names, contacts, addressLinks, sourceRows, tagRows] =
        await Promise.all([
          tx
            .select()
            .from(crmPartyNames)
            .where(
              inArray(crmPartyNames.partyId, [
                request.survivorPartyId,
                request.loserPartyId
              ])
            )
            .orderBy(asc(crmPartyNames.id))
            .for('update'),
          tx
            .select()
            .from(crmContactPoints)
            .where(
              inArray(crmContactPoints.partyId, [
                request.survivorPartyId,
                request.loserPartyId
              ])
            )
            .orderBy(asc(crmContactPoints.id))
            .for('update'),
          tx
            .select()
            .from(crmPartyAddresses)
            .where(
              inArray(crmPartyAddresses.partyId, [
                request.survivorPartyId,
                request.loserPartyId
              ])
            )
            .orderBy(asc(crmPartyAddresses.id))
            .for('update'),
          tx
            .select()
            .from(crmPartySources)
            .where(
              inArray(crmPartySources.partyId, [
                request.survivorPartyId,
                request.loserPartyId
              ])
            )
            .orderBy(asc(crmPartySources.id))
            .for('update'),
          tx
            .select()
            .from(crmPartyTags)
            .where(
              inArray(crmPartyTags.partyId, [
                request.survivorPartyId,
                request.loserPartyId
              ])
            )
            .orderBy(asc(crmPartyTags.tagId))
            .for('update')
        ]);

      const survivorNames = names.filter(
        (row) => row.partyId === request.survivorPartyId
      );
      const loserNames = names.filter(
        (row) => row.partyId === request.loserPartyId
      );
      for (const [offset, row] of loserNames.entries()) {
        await tx
          .update(crmPartyNames)
          .set({
            partyId: request.survivorPartyId,
            preferred: false,
            sortOrder: survivorNames.length + offset,
            lockVersion: row.lockVersion + 1,
            updatedAt: request.now
          })
          .where(eq(crmPartyNames.id, row.id));
      }

      const normalizedContacts = await canonicalMergeContacts(
        contacts,
        defaultPhoneCountry
      );
      const selectedContactIds = new Set(
        selectCrmMergeContactIds(
          normalizedContacts.map(({ row, canonicalValue }) => ({
            ...row,
            canonicalValue
          })),
          request.survivorPartyId
        )
      );
      const canonicalContacts = normalizedContacts.filter(({ row }) =>
        selectedContactIds.has(row.id)
      );
      for (const row of contacts)
        if (
          !selectedContactIds.has(row.id) &&
          row.partyId === request.loserPartyId
        ) {
          await tx
            .delete(crmContactPoints)
            .where(eq(crmContactPoints.id, row.id));
        }
      const survivorPreferred = new Set(
        contacts
          .filter(
            (row) => row.partyId === request.survivorPartyId && row.preferred
          )
          .map((row) => row.kind)
      );
      for (const { row, canonicalValue } of canonicalContacts)
        if (row.partyId === request.loserPartyId) {
          const lookup = await protectLookup(
            lookupProtector,
            row.kind === 'phone' ? 'contact-phone' : 'contact-email',
            canonicalValue
          );
          await tx
            .update(crmContactPoints)
            .set({
              partyId: request.survivorPartyId,
              lookupKey: lookup.currentKey,
              preferred: !survivorPreferred.has(row.kind) && row.preferred,
              lockVersion: row.lockVersion + 1,
              updatedAt: request.now
            })
            .where(eq(crmContactPoints.id, row.id));
          if (row.preferred) survivorPreferred.add(row.kind);
        }

      const survivorAddressKeys = new Set(
        addressLinks
          .filter((row) => row.partyId === request.survivorPartyId)
          .map((row) => `${row.addressId}\u0000${row.role}`)
      );
      for (const row of addressLinks.filter(
        (row) => row.partyId === request.loserPartyId
      )) {
        const key = `${row.addressId}\u0000${row.role}`;
        if (survivorAddressKeys.has(key))
          await tx
            .delete(crmPartyAddresses)
            .where(eq(crmPartyAddresses.id, row.id));
        else {
          survivorAddressKeys.add(key);
          await tx
            .update(crmPartyAddresses)
            .set({
              partyId: request.survivorPartyId,
              lockVersion: row.lockVersion + 1,
              updatedAt: request.now
            })
            .where(eq(crmPartyAddresses.id, row.id));
        }
      }
      if (sourceRows.some((row) => row.partyId === request.loserPartyId)) {
        await tx
          .update(crmPartySources)
          .set({ partyId: request.survivorPartyId, updatedAt: request.now })
          .where(eq(crmPartySources.partyId, request.loserPartyId));
      }
      const survivorTags = new Set(
        tagRows
          .filter((row) => row.partyId === request.survivorPartyId)
          .map((row) => row.tagId)
      );
      for (const row of tagRows.filter(
        (row) => row.partyId === request.loserPartyId
      )) {
        if (survivorTags.has(row.tagId))
          await tx
            .delete(crmPartyTags)
            .where(
              and(
                eq(crmPartyTags.partyId, row.partyId),
                eq(crmPartyTags.tagId, row.tagId)
              )
            );
        else {
          survivorTags.add(row.tagId);
          await tx
            .update(crmPartyTags)
            .set({ partyId: request.survivorPartyId })
            .where(
              and(
                eq(crmPartyTags.partyId, row.partyId),
                eq(crmPartyTags.tagId, row.tagId)
              )
            );
        }
      }
      await tx
        .update(crmInteractions)
        .set({
          partyId: request.survivorPartyId,
          originPartyId: sql`COALESCE(${crmInteractions.originPartyId}, ${request.loserPartyId})`,
          updatedAt: request.now
        })
        .where(eq(crmInteractions.partyId, request.loserPartyId));

      const changedOutgoingSources = new Set<string>();
      const relationshipById = new Map(touching.map((row) => [row.id, row]));
      for (const decision of decideCrmMergeRelationships(
        touching,
        request.survivorPartyId,
        request.loserPartyId,
        participantStates
      )) {
        const row = relationshipById.get(decision.id);
        if (!row || !decision.changed) continue;
        if (!decision.active) {
          await tx
            .update(crmPartyRelationships)
            .set({
              active: false,
              lockVersion: row.lockVersion + 1,
              updatedAt: request.now
            })
            .where(eq(crmPartyRelationships.id, row.id));
          if (participantStates.get(row.sourcePartyId) === 'active')
            changedOutgoingSources.add(row.sourcePartyId);
          continue;
        }
        if (
          !row.active ||
          decision.sourcePartyId !== row.sourcePartyId ||
          decision.targetPartyId !== row.targetPartyId
        ) {
          await tx
            .update(crmPartyRelationships)
            .set({
              active: true,
              sourcePartyId: decision.sourcePartyId,
              targetPartyId: decision.targetPartyId,
              lockVersion: row.lockVersion + 1,
              updatedAt: request.now
            })
            .where(eq(crmPartyRelationships.id, row.id));
          if (participantStates.get(row.sourcePartyId) === 'active')
            changedOutgoingSources.add(row.sourcePartyId);
          if (participantStates.get(decision.sourcePartyId) === 'active')
            changedOutgoingSources.add(decision.sourcePartyId);
        }
      }
      for (const sourcePartyId of changedOutgoingSources)
        if (
          sourcePartyId !== request.survivorPartyId &&
          sourcePartyId !== request.loserPartyId
        ) {
          await tx
            .update(crmParties)
            .set({
              lockVersion: sql`${crmParties.lockVersion} + 1`,
              updatedAt: request.now
            })
            .where(
              and(
                eq(crmParties.id, sourcePartyId),
                eq(crmParties.state, 'active')
              )
            );
        }
      const survivorVersion = plan.survivorVersion + 1;
      const survivorUpdate = await tx
        .update(crmParties)
        .set({ lockVersion: survivorVersion, updatedAt: request.now })
        .where(
          and(
            eq(crmParties.id, request.survivorPartyId),
            eq(crmParties.lockVersion, plan.survivorVersion),
            eq(crmParties.state, 'active')
          )
        );
      const loserUpdate = await tx
        .update(crmParties)
        .set({
          state: 'merged',
          preferredLocale: null,
          lockVersion: plan.loserVersion + 1,
          updatedAt: request.now
        })
        .where(
          and(
            eq(crmParties.id, request.loserPartyId),
            eq(crmParties.lockVersion, plan.loserVersion),
            eq(crmParties.state, 'active')
          )
        );
      if (
        affectedRowCount(survivorUpdate) !== 1 ||
        affectedRowCount(loserUpdate) !== 1
      )
        throw new MergeRetry();
      await tx.insert(crmPartyMergeRedirects).values({
        id: id(request.idFactory),
        loserPartyId: request.loserPartyId,
        survivorPartyId: request.survivorPartyId,
        requestId: request.requestId,
        planHash: request.planHash,
        actorId: request.actorId,
        auditCorrelationId: request.auditCorrelationId,
        survivorCommitmentVersion: survivorVersion,
        loserCommitmentVersion: plan.loserVersion + 1,
        mergedAt: request.now
      });
      const consumed = await tx
        .update(crmPartyMergeReviews)
        .set({ consumedAt: request.now })
        .where(
          and(
            eq(crmPartyMergeReviews.id, review.id),
            isNull(crmPartyMergeReviews.consumedAt)
          )
        );
      if (affectedRowCount(consumed) !== 1) throw new MergeRetry();
      await auditMerge(tx, request, survivorVersion);
      return {
        outcome: 'merged',
        survivorPartyId: request.survivorPartyId,
        version: survivorVersion
      };
    }
  );
}

export function createCrmMergeRepository(
  options: import('./merge-contracts').CrmMergeRepositoryOptions
): CrmMergeRepository {
  const { database, lookupProtector, defaultPhoneCountry } = options;
  const hash = options.hashProvider ?? defaultCrmMergeHashProvider;
  return {
    async previewPlan(request) {
      return database.transaction(async (tx) => {
        const families = await loadMergeFamilies(tx, [
          request.survivorPartyId,
          request.loserPartyId
        ]);
        if (families.outcome === 'limit-exceeded')
          return { outcome: 'limit-exceeded' as const };
        if (families.outcome !== 'ok') return { outcome: 'invalid' as const };
        const legalHolds = await mergeLegalHoldRows(
          tx,
          families.partyIds,
          false
        );
        if (crmMergeHasActiveLegalHold(legalHolds))
          return { outcome: 'invalid' as const };
        return collectPlan(tx, request, false, defaultPhoneCountry);
      });
    },
    async issueReview(request: CrmMergeReviewIssueRequest) {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        try {
          return await database.transaction(async (tx) => {
            const prior = await tx
              .select({ id: crmPartyMergeReviews.id })
              .from(crmPartyMergeReviews)
              .where(eq(crmPartyMergeReviews.requestId, request.requestId))
              .limit(1)
              .for('update');
            if (prior[0]) return { outcome: 'duplicate' as const };
            await tx.insert(crmPartyMergeReviews).values({
              id: id(request.idFactory),
              tokenHash: request.tokenHash,
              requestId: request.requestId,
              survivorPartyId: request.plan.survivorPartyId,
              loserPartyId: request.plan.loserPartyId,
              survivorCommitmentVersion: request.plan.survivorVersion,
              loserCommitmentVersion: request.plan.loserVersion,
              planHash: request.planHash,
              actorId: request.actorId,
              expiresAt: request.expiresAt,
              consumedAt: null,
              createdAt: request.now
            });
            await tx.insert(auditEvents).values({
              id: id(request.idFactory),
              actorId: request.actorId,
              action: 'crm.party.merge.prepare',
              entityType: 'crm_party',
              entityId: request.plan.survivorPartyId,
              // No raw review token, contact/source material, or plan fingerprint
              // crosses the audit boundary. Counts are bounded structural evidence.
              payload: {
                survivorPartyId: request.plan.survivorPartyId,
                loserPartyId: request.plan.loserPartyId,
                counts: request.plan.counts,
                surface: request.surface ?? 'admin',
                ...(request.credentialId
                  ? { credentialId: request.credentialId }
                  : {}),
                ...(request.operatorAttested ? { operatorAttested: true } : {}),
                correlationId: request.auditCorrelationId
              },
              ipAddress: request.ipAddress,
              createdAt: request.now
            });
            return { outcome: 'issued' as const };
          });
        } catch (error) {
          if (
            attempt + 1 < MAX_ATTEMPTS &&
            isRetryableCrmTransactionError(error)
          )
            continue;
          throw error;
        }
      }
      throw new Error('CRM merge review issue retry exhausted.');
    },
    async apply(request) {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        try {
          return await applyOnce(
            database,
            lookupProtector,
            defaultPhoneCountry,
            hash,
            request
          );
        } catch (error) {
          if (error instanceof MergeRetry) {
            if (attempt + 1 < MAX_ATTEMPTS) continue;
            return { outcome: 'conflict' };
          }
          if (
            attempt + 1 < MAX_ATTEMPTS &&
            isRetryableCrmTransactionError(error)
          )
            continue;
          return { outcome: 'unavailable' };
        }
      }
      return { outcome: 'unavailable' };
    }
  };
}
