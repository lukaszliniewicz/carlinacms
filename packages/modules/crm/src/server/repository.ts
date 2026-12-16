import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  privateDomainBounds,
  type PartyCandidate,
  type PartyCanonicalResolution,
  type PartyDirectoryResult,
  type PartySnapshot,
  type ReadPartySnapshotRequest,
  type ResolvePartyRequest,
  type UpsertPartyBySourceKeyResult
} from '@carlinacms/core/private-domain-capabilities';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  crmAddresses,
  crmContactPoints,
  crmParties,
  crmPartyAddresses,
  crmPartyMergeRedirects,
  crmPartyNames,
  crmPartySources
} from './db-schema';
import type {
  CrmAuditEvent,
  CrmExactCandidateLookup,
  CrmNormalizedPartySnapshot,
  CrmPartyDirectoryRepository,
  CrmRepositoryOptions,
  CrmWriteContext
} from './contracts';
import type { CrmDatabase } from './database';
import { compareContactOrder, compareStableText } from './normalizers';
type CrmTransaction = Parameters<Parameters<CrmDatabase['transaction']>[0]>[0];

class CrmTransactionConflict extends Error {
  constructor() {
    super('CRM transaction guard failed.');
    this.name = 'CrmTransactionConflict';
  }
}

const partyBounds = privateDomainBounds;

function ok<T>(value: T): PartyDirectoryResult<T> {
  return { ok: true, value };
}

function failure<T>(
  code: 'not-found' | 'conflict' | 'limit-exceeded' | 'unavailable',
  correlationId: string
): PartyDirectoryResult<T> {
  return {
    ok: false,
    error: { code, retryable: code === 'unavailable', correlationId }
  };
}

function someMariaDbErrorLayer(
  error: unknown,
  predicate: (candidate: {
    code?: unknown;
    errno?: unknown;
    sqlState?: unknown;
    sqlstate?: unknown;
  }) => boolean
): boolean {
  let current = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === 'object';
    depth += 1
  ) {
    const candidate = current as {
      code?: unknown;
      errno?: unknown;
      sqlState?: unknown;
      sqlstate?: unknown;
      cause?: unknown;
    };
    if (predicate(candidate)) return true;
    if (!candidate.cause || candidate.cause === current) return false;
    current = candidate.cause;
  }
  return false;
}

/**
 * Only retry transaction failures that MariaDB identifies as transient. The
 * retry always re-runs the complete transaction; generic constraint errors
 * and broad SQLSTATE 23000 failures remain unavailable/fail closed.
 */
export function isRetryableCrmTransactionError(error: unknown): boolean {
  return someMariaDbErrorLayer(
    error,
    (candidate) =>
      candidate.code === 'ER_DUP_ENTRY' ||
      candidate.errno === 1062 ||
      candidate.code === 'ER_LOCK_DEADLOCK' ||
      candidate.code === 'ER_LOCK_WAIT_TIMEOUT' ||
      candidate.code === 'ER_CHECKREAD' ||
      candidate.errno === 1213 ||
      candidate.errno === 1205 ||
      candidate.errno === 1020 ||
      candidate.sqlState === '40001' ||
      candidate.sqlstate === '40001'
  );
}

const MAX_TRANSACTION_ATTEMPTS = 3;

function mapState(value: string): PartySnapshot['state'] | undefined {
  if (value === 'active') return 'active';
  if (value === 'restricted' || value === 'anonymized') return value;
  return undefined;
}

function boundedId(idFactory: CrmWriteContext['idFactory']): string {
  const id = idFactory.next();
  if (
    typeof id !== 'string' ||
    id.length < 1 ||
    id.length > 36 ||
    id.trim() !== id ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(id)
  ) {
    throw new Error('CRM id factory returned an invalid id.');
  }
  return id;
}

function metadataValue(
  value: string | null | undefined,
  max: number
): string | null | undefined {
  if (value === undefined || value === null) return value;
  if (
    typeof value !== 'string' ||
    value.trim() !== value ||
    value.length > max ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    throw new Error('CRM audit metadata is invalid.');
  if (value.length === 0) throw new Error('CRM audit metadata is invalid.');
  return value;
}

export function buildCrmAuditEvent(
  action: CrmAuditEvent['action'],
  entityId: string,
  version: number,
  snapshot: CrmNormalizedPartySnapshot,
  context: CrmWriteContext
): CrmAuditEvent {
  if (context.systemAuditMetadata && context.staffAuditMetadata) {
    throw new Error('CRM audit context must select one actor surface.');
  }
  const metadata = context.systemAuditMetadata;
  const staffMetadata = context.staffAuditMetadata;
  if (
    staffMetadata &&
    staffMetadata.surface !== 'mcp' &&
    (staffMetadata.credentialId !== undefined ||
      staffMetadata.operatorAttested !== undefined)
  ) {
    throw new Error('CRM audit context must select one actor surface.');
  }
  if (
    entityId.length < 1 ||
    entityId.length > 36 ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(entityId)
  ) {
    throw new Error('CRM audit entity id is invalid.');
  }
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new Error('CRM audit version is invalid.');
  }
  if (
    snapshot.auditCorrelationId.length < 1 ||
    snapshot.auditCorrelationId.length > partyBounds.correlationIdCharacters ||
    snapshot.auditCorrelationId.trim() !== snapshot.auditCorrelationId ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(snapshot.auditCorrelationId) ||
    snapshot.names.length > partyBounds.partyNames ||
    snapshot.contactPoints.length > partyBounds.contactPoints ||
    snapshot.addresses.length > partyBounds.addresses
  ) {
    throw new Error('CRM audit evidence is outside its bound.');
  }
  return {
    action,
    entityType: 'crm_party',
    entityId,
    version,
    counts: {
      names: snapshot.names.length,
      contactPoints: snapshot.contactPoints.length,
      addresses: snapshot.addresses.length,
      provenance: 1
    },
    correlationId: snapshot.auditCorrelationId,
    actorId: staffMetadata
      ? metadataValue(staffMetadata.actorId, 36)
      : metadataValue(metadata?.systemActorId, 36),
    surface: staffMetadata ? (staffMetadata.surface ?? 'admin') : 'system',
    ...(staffMetadata?.credentialId
      ? {
          credentialId:
            metadataValue(staffMetadata.credentialId, 36) ?? undefined
        }
      : {}),
    ...(staffMetadata?.operatorAttested
      ? { operatorAttested: true as const }
      : {}),
    ipAddress: staffMetadata ? metadataValue(staffMetadata.ipAddress, 64) : null
  };
}

export interface CrmRekeyPlan {
  readonly valid: boolean;
  readonly contacts: readonly {
    readonly id: string;
    readonly expectedLookupKey: string;
    readonly expectedLockVersion: number;
    readonly lookupKey: string;
  }[];
  readonly addresses: readonly {
    readonly addressId: string;
    readonly expectedLookupKey: string | null;
    readonly expectedLockVersion: number;
    readonly lookupKey: string;
  }[];
}

export type CrmRekeyDecision = 'skip' | 'update' | 'conflict';

interface CrmRekeyBaseline {
  readonly contacts: readonly {
    readonly id: string;
    readonly kind: 'email' | 'phone';
    readonly value: string;
    readonly lookupKey: string;
    readonly lockVersion: number;
  }[];
  readonly addresses: readonly {
    readonly addressId: string;
    readonly lookupKey: string | null;
    readonly lockVersion: number;
  }[];
}

interface CrmRetryState {
  rekeyBaseline?: CrmRekeyBaseline;
}

/**
 * Resolve a rekey against the row observed before locking. An opaque lookup
 * key has no ordering semantics, so an unexpected third key must fail closed.
 */
export function resolveLockedRekey(
  expectedLookupKey: string | null,
  desiredLookupKey: string,
  lockedLookupKey: string | null
): CrmRekeyDecision {
  if (lockedLookupKey === desiredLookupKey) return 'skip';
  if (lockedLookupKey === expectedLookupKey) return 'update';
  return 'conflict';
}

/** Pure lookup-key convergence plan; content/version identity is unchanged. */
export function buildCrmRekeyPlan(
  storedContacts: readonly {
    readonly id: string;
    readonly kind: 'email' | 'phone';
    readonly value: string;
    readonly lookupKey: string;
    readonly lockVersion: number;
  }[],
  incomingContacts: readonly CrmNormalizedPartySnapshot['contactPoints'][number][],
  storedAddresses: readonly {
    readonly addressId: string;
    readonly lookupKey: string | null;
    readonly lockVersion: number;
  }[],
  incomingAddresses: readonly CrmNormalizedPartySnapshot['addresses'][number][]
): CrmRekeyPlan {
  if (
    storedContacts.length !== incomingContacts.length ||
    storedAddresses.length !== incomingAddresses.length
  ) {
    return { valid: false, contacts: [], addresses: [] };
  }
  const contacts: {
    id: string;
    expectedLookupKey: string;
    expectedLockVersion: number;
    lookupKey: string;
  }[] = [];
  for (let index = 0; index < incomingContacts.length; index += 1) {
    const stored = storedContacts[index]!;
    const incoming = incomingContacts[index]!;
    if (stored.kind !== incoming.kind || stored.value !== incoming.value) {
      return { valid: false, contacts: [], addresses: [] };
    }
    if (stored.lookupKey !== incoming.lookup.currentKey) {
      contacts.push({
        id: stored.id,
        expectedLookupKey: stored.lookupKey,
        expectedLockVersion: stored.lockVersion,
        lookupKey: incoming.lookup.currentKey
      });
    }
  }
  const addresses: {
    addressId: string;
    expectedLookupKey: string | null;
    expectedLockVersion: number;
    lookupKey: string;
  }[] = [];
  for (let index = 0; index < incomingAddresses.length; index += 1) {
    const stored = storedAddresses[index]!;
    const incoming = incomingAddresses[index]!;
    if (stored.lookupKey !== incoming.lookup?.currentKey) {
      if (!incoming.lookup)
        return { valid: false, contacts: [], addresses: [] };
      addresses.push({
        addressId: stored.addressId,
        expectedLookupKey: stored.lookupKey,
        expectedLockVersion: stored.lockVersion,
        lookupKey: incoming.lookup.currentKey
      });
    }
  }
  addresses.sort((left, right) =>
    compareStableText(left.addressId, right.addressId)
  );
  contacts.sort((left, right) => compareStableText(left.id, right.id));
  return { valid: true, contacts, addresses };
}

function addressValue(
  link: typeof crmPartyAddresses.$inferSelect,
  address: typeof crmAddresses.$inferSelect
): PartySnapshot['addresses'][number] {
  return {
    label: link.label ?? undefined,
    street: address.line1,
    locality: address.locality ?? undefined,
    region: address.region ?? undefined,
    postalCode: address.postalCode ?? undefined,
    countryCode: address.countryCode
  };
}

interface LoadedParty {
  readonly party: typeof crmParties.$inferSelect;
  readonly names: readonly (typeof crmPartyNames.$inferSelect)[];
  readonly contacts: readonly (typeof crmContactPoints.$inferSelect)[];
  readonly addresses: readonly {
    readonly link: typeof crmPartyAddresses.$inferSelect;
    readonly address: typeof crmAddresses.$inferSelect;
  }[];
  readonly provenance: readonly (typeof crmPartySources.$inferSelect)[];
}

async function loadParty(
  database: CrmDatabase | CrmTransaction,
  partyId: string,
  lock = false
): Promise<LoadedParty | undefined> {
  const partyQuery = database
    .select()
    .from(crmParties)
    .where(eq(crmParties.id, partyId))
    .limit(1);
  const partyRows = lock ? await partyQuery.for('update') : await partyQuery;
  const party = partyRows[0];
  if (!party) return undefined;
  if (party.state !== 'active') {
    return { party, names: [], contacts: [], addresses: [], provenance: [] };
  }
  const names = await database
    .select()
    .from(crmPartyNames)
    .where(eq(crmPartyNames.partyId, partyId))
    .orderBy(
      desc(crmPartyNames.preferred),
      asc(crmPartyNames.sortOrder),
      asc(crmPartyNames.id)
    );
  const contacts = await database
    .select()
    .from(crmContactPoints)
    .where(eq(crmContactPoints.partyId, partyId));
  contacts.sort((left, right) =>
    compareContactOrder(
      {
        kind: left.kind === 'phone' ? 'phone' : 'email',
        value: left.value,
        preferred: left.preferred,
        verified: Boolean(left.verifiedAt),
        id: left.id
      },
      {
        kind: right.kind === 'phone' ? 'phone' : 'email',
        value: right.value,
        preferred: right.preferred,
        verified: Boolean(right.verifiedAt),
        id: right.id
      }
    )
  );
  const addresses = await database
    .select({ link: crmPartyAddresses, address: crmAddresses })
    .from(crmPartyAddresses)
    .innerJoin(crmAddresses, eq(crmAddresses.id, crmPartyAddresses.addressId))
    .where(eq(crmPartyAddresses.partyId, partyId))
    .orderBy(
      desc(crmPartyAddresses.preferred),
      asc(crmPartyAddresses.sortOrder),
      asc(crmPartyAddresses.id)
    );
  const provenance = await database
    .select()
    .from(crmPartySources)
    .where(eq(crmPartySources.partyId, partyId))
    .orderBy(
      asc(crmPartySources.source),
      asc(crmPartySources.sourceKey),
      asc(crmPartySources.id)
    );
  return { party, names, contacts, addresses, provenance };
}

function toSnapshot(
  loaded: LoadedParty,
  correlationId: string,
  limits?: ReadPartySnapshotRequest
): PartyDirectoryResult<PartySnapshot> {
  const maxNames = limits?.maxNames ?? partyBounds.partyNames;
  const maxContactPoints =
    limits?.maxContactPoints ?? partyBounds.contactPoints;
  const maxAddresses = limits?.maxAddresses ?? partyBounds.addresses;
  const maxProvenanceEntries =
    limits?.maxProvenanceEntries ?? partyBounds.provenanceEntries;
  if (
    loaded.names.length > maxNames ||
    loaded.contacts.length > maxContactPoints ||
    loaded.addresses.length > maxAddresses ||
    loaded.provenance.length > maxProvenanceEntries
  )
    return failure('limit-exceeded', correlationId);
  const state = mapState(loaded.party.state);
  if (state !== 'active') return failure('conflict', correlationId);
  return ok({
    partyId: loaded.party.id,
    kind: loaded.party.kind === 'organization' ? 'organization' : 'person',
    state,
    version: loaded.party.lockVersion,
    names: loaded.names.map((name) => ({
      given: name.givenName ?? undefined,
      family: name.familyName ?? undefined,
      organization: name.organizationName ?? undefined,
      display: name.displayName ?? undefined
    })),
    contactPoints: loaded.contacts.map((contact) => ({
      kind: contact.kind === 'phone' ? 'phone' : 'email',
      value: contact.value,
      verified: Boolean(contact.verifiedAt)
    })),
    addresses: loaded.addresses.map(({ link, address }) =>
      addressValue(link, address)
    ),
    provenance: loaded.provenance.map((source) => ({
      source: source.source,
      sourceKey: source.sourceKey
    })),
    correlationId
  });
}

function snapshotComparable(loaded: LoadedParty): string {
  return JSON.stringify({
    kind: loaded.party.kind,
    names: loaded.names.map((name) => ({
      given: name.givenName ?? undefined,
      family: name.familyName ?? undefined,
      organization: name.organizationName ?? undefined,
      display: name.displayName ?? undefined
    })),
    contacts: loaded.contacts.map((contact) => ({
      kind: contact.kind,
      value: contact.value,
      verified: Boolean(contact.verifiedAt)
    })),
    addresses: loaded.addresses.map(({ link, address }) => ({
      label: link.label ?? undefined,
      street: address.line1,
      locality: address.locality ?? undefined,
      region: address.region ?? undefined,
      postalCode: address.postalCode ?? undefined,
      countryCode: address.countryCode
    }))
  });
}

function incomingComparable(snapshot: CrmNormalizedPartySnapshot): string {
  return JSON.stringify({
    kind: snapshot.kind,
    names: snapshot.names.map((name) => ({
      given: name.given,
      family: name.family,
      organization: name.organization,
      display: name.display
    })),
    contacts: snapshot.contactPoints.map((contact) => ({
      kind: contact.kind,
      value: contact.value,
      verified: contact.verified
    })),
    addresses: snapshot.addresses.map((address) => ({
      label: address.label,
      street: address.line1,
      locality: address.locality,
      region: address.region,
      postalCode: address.postalCode,
      countryCode: address.countryCode
    }))
  });
}

async function writeAudit(
  tx: CrmTransaction,
  event: CrmAuditEvent,
  context: CrmWriteContext
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: boundedId(context.idFactory),
    actorId: event.actorId ?? null,
    action: event.action,
    entityType: event.entityType,
    entityId: event.entityId,
    payload: {
      version: event.version,
      counts: event.counts,
      correlationId: event.correlationId,
      surface: event.surface,
      ...(event.credentialId ? { credentialId: event.credentialId } : {}),
      ...(event.operatorAttested ? { operatorAttested: true } : {})
    },
    ipAddress: event.ipAddress ?? null,
    createdAt: context.now
  });
}

async function insertSnapshot(
  tx: CrmTransaction,
  partyId: string,
  snapshot: CrmNormalizedPartySnapshot,
  context: CrmWriteContext
): Promise<void> {
  if (snapshot.names.length)
    await tx.insert(crmPartyNames).values(
      snapshot.names.map((name) => ({
        id: boundedId(context.idFactory),
        partyId,
        purpose: name.purpose,
        givenName: name.given ?? null,
        familyName: name.family ?? null,
        organizationName: name.organization ?? null,
        displayName: name.display ?? null,
        preferred: name.preferred,
        sortOrder: name.sortOrder,
        createdAt: context.now,
        updatedAt: context.now
      }))
    );
  if (snapshot.contactPoints.length)
    await tx.insert(crmContactPoints).values(
      snapshot.contactPoints.map((contact) => ({
        id: boundedId(context.idFactory),
        partyId,
        kind: contact.kind,
        value: contact.value,
        label: contact.label ?? null,
        lookupKey: contact.lookup.currentKey,
        preferred: contact.preferred,
        verifiedAt: contact.verified ? context.now : null,
        createdAt: context.now,
        updatedAt: context.now
      }))
    );
  for (const address of snapshot.addresses) {
    const addressId = boundedId(context.idFactory);
    await tx.insert(crmAddresses).values({
      id: addressId,
      line1: address.line1,
      line2: address.line2 ?? null,
      locality: address.locality ?? null,
      region: address.region ?? null,
      postalCode: address.postalCode ?? null,
      countryCode: address.countryCode,
      lookupKey: address.lookup?.currentKey ?? null,
      createdAt: context.now,
      updatedAt: context.now
    });
    await tx.insert(crmPartyAddresses).values({
      id: boundedId(context.idFactory),
      partyId,
      addressId,
      role: address.role,
      label: address.label ?? null,
      preferred: address.preferred,
      sortOrder: address.sortOrder,
      createdAt: context.now,
      updatedAt: context.now
    });
  }
}

export function createCrmPartyDirectoryRepository(
  options: CrmRepositoryOptions
): CrmPartyDirectoryRepository {
  const database = options.database;

  async function resolveCanonicalParty(
    request: ResolvePartyRequest
  ): Promise<PartyDirectoryResult<PartyCanonicalResolution>> {
    try {
      // Resolution needs identity/state only. Do not hydrate names, contact
      // points, addresses, or provenance for a caller that cannot receive
      // those private fields.
      let partyId = request.partyId;
      let redirected = false;
      const visited = new Set<string>();
      let party:
        | {
            readonly id: string;
            readonly state: string;
            readonly lockVersion: number;
          }
        | undefined;
      // Redirects are immutable and must resolve explicitly. A bounded walk
      // makes corrupt/cyclic history fail closed rather than turning private
      // identity resolution into unbounded database work.
      for (let depth = 0; depth < 16; depth += 1) {
        if (visited.has(partyId)) break;
        visited.add(partyId);
        const rows = await database
          .select({
            id: crmParties.id,
            state: crmParties.state,
            lockVersion: crmParties.lockVersion
          })
          .from(crmParties)
          .where(eq(crmParties.id, partyId))
          .limit(1);
        party = rows[0];
        if (!party || party.state === 'active') break;
        if (party.state !== 'merged') break;
        const redirects = await database
          .select({ survivorPartyId: crmPartyMergeRedirects.survivorPartyId })
          .from(crmPartyMergeRedirects)
          .where(eq(crmPartyMergeRedirects.loserPartyId, party.id))
          .limit(1);
        const redirect = redirects[0];
        if (!redirect || visited.has(redirect.survivorPartyId)) {
          party = undefined;
          break;
        }
        partyId = redirect.survivorPartyId;
        redirected = true;
      }
      return ok({
        status:
          party?.state === 'active'
            ? redirected
              ? 'redirected'
              : 'canonical'
            : 'not-found',
        requestedPartyId: request.partyId,
        canonicalPartyId: party?.state === 'active' ? party.id : undefined,
        version: party?.state === 'active' ? party.lockVersion : undefined,
        correlationId: request.correlationId
      });
    } catch {
      return failure('unavailable', request.correlationId);
    }
  }

  async function readPartySnapshot(
    request: ReadPartySnapshotRequest
  ): Promise<PartyDirectoryResult<PartySnapshot | null>> {
    try {
      const loaded = await loadParty(database, request.partyId);
      if (!loaded) return ok(null);
      if (loaded.party.state !== 'active')
        return failure('conflict', request.correlationId);
      return toSnapshot(loaded, request.correlationId, request);
    } catch {
      return failure('unavailable', request.correlationId);
    }
  }

  async function findCandidates(
    request: CrmExactCandidateLookup
  ): Promise<PartyDirectoryResult<readonly PartyCandidate[]>> {
    try {
      const evidence = new Map<
        string,
        Set<'exact-source-key' | 'exact-email' | 'exact-phone'>
      >();
      const ensure = (partyId: string) => {
        const reasons =
          evidence.get(partyId) ??
          new Set<'exact-source-key' | 'exact-email' | 'exact-phone'>();
        evidence.set(partyId, reasons);
        return reasons;
      };
      if (request.source) {
        const sources = await database
          .select()
          .from(crmPartySources)
          .where(
            and(
              eq(crmPartySources.source, request.source.source),
              eq(crmPartySources.sourceKey, request.source.sourceKey)
            )
          )
          .limit(1);
        if (sources[0]) ensure(sources[0].partyId).add('exact-source-key');
      }
      for (const contact of request.contacts) {
        if (contact.activeKeys.length === 0) continue;
        const rows = await database
          .select()
          .from(crmContactPoints)
          .where(
            and(
              eq(crmContactPoints.kind, contact.kind),
              inArray(crmContactPoints.lookupKey, contact.activeKeys)
            )
          );
        for (const row of rows)
          ensure(row.partyId).add(
            contact.kind === 'email' ? 'exact-email' : 'exact-phone'
          );
      }
      const partyIds = [...evidence.keys()];
      if (!partyIds.length) return ok([]);
      const rows = await database
        .select()
        .from(crmParties)
        .where(
          and(
            inArray(crmParties.id, partyIds),
            eq(crmParties.state, 'active'),
            request.kind ? eq(crmParties.kind, request.kind) : undefined
          )
        );
      const byId = new Map(rows.map((row) => [row.id, row]));
      const rank = (reasons: Set<string>) =>
        reasons.has('exact-source-key')
          ? 1
          : reasons.has('exact-email')
            ? 2
            : 3;
      const candidates = [...evidence.entries()]
        .filter(([partyId]) => byId.has(partyId))
        .map<PartyCandidate | undefined>(([partyId, reasons]) => {
          const party = byId.get(partyId)!;
          const state = mapState(party.state);
          if (!state) return undefined;
          return {
            partyId,
            kind: party.kind === 'organization' ? 'organization' : 'person',
            state,
            rank: rank(reasons),
            reasonCodes: [...reasons].sort(),
            version: party.lockVersion
          } satisfies PartyCandidate;
        })
        .filter(
          (candidate): candidate is PartyCandidate => candidate !== undefined
        )
        .sort(
          (left, right) =>
            left.rank - right.rank ||
            compareStableText(left.partyId, right.partyId)
        );
      return ok(candidates.slice(0, request.limit));
    } catch {
      return failure('unavailable', request.correlationId);
    }
  }

  async function upsertOnce(
    snapshot: CrmNormalizedPartySnapshot,
    context: CrmWriteContext,
    retryState: CrmRetryState
  ): Promise<PartyDirectoryResult<UpsertPartyBySourceKeyResult>> {
    return database.transaction(
      async (
        tx
      ): Promise<PartyDirectoryResult<UpsertPartyBySourceKeyResult>> => {
        const sourceRows = await tx
          .select()
          .from(crmPartySources)
          .where(
            and(
              eq(crmPartySources.source, snapshot.source),
              eq(crmPartySources.sourceKey, snapshot.sourceKey)
            )
          )
          .limit(1)
          .for('update');
        const existingSource = sourceRows[0];
        if (!existingSource) {
          const partyId = boundedId(context.idFactory);
          await tx.insert(crmParties).values({
            id: partyId,
            kind: snapshot.kind,
            state: 'active',
            lockVersion: 1,
            createdAt: context.now,
            updatedAt: context.now
          });
          await insertSnapshot(tx, partyId, snapshot, context);
          await tx.insert(crmPartySources).values({
            id: boundedId(context.idFactory),
            partyId,
            source: snapshot.source,
            sourceKey: snapshot.sourceKey,
            correlationId: snapshot.auditCorrelationId,
            firstSeenAt: context.now,
            lastSeenAt: context.now,
            createdAt: context.now,
            updatedAt: context.now
          });
          await writeAudit(
            tx,
            buildCrmAuditEvent(
              'crm.party.create',
              partyId,
              1,
              snapshot,
              context
            ),
            context
          );
          return ok({
            outcome: 'created',
            partyId,
            version: 1,
            source: snapshot.source,
            sourceKey: snapshot.sourceKey,
            correlationId: snapshot.correlationId
          });
        }

        const loaded = await loadParty(tx, existingSource.partyId, true);
        if (!loaded) return failure('conflict', snapshot.correlationId);
        if (
          loaded.party.kind !== snapshot.kind ||
          loaded.party.state !== 'active'
        ) {
          return failure('conflict', snapshot.correlationId);
        }
        if (snapshotComparable(loaded) === incomingComparable(snapshot)) {
          retryState.rekeyBaseline ??= {
            contacts: loaded.contacts.map((contact) => ({
              id: contact.id,
              kind: contact.kind === 'phone' ? 'phone' : 'email',
              value: contact.value,
              lookupKey: contact.lookupKey,
              lockVersion: contact.lockVersion
            })),
            addresses: loaded.addresses.map(({ link, address }) => ({
              addressId: link.addressId,
              lookupKey: address.lookupKey,
              lockVersion: address.lockVersion
            }))
          };
          const rekeyPlan = buildCrmRekeyPlan(
            retryState.rekeyBaseline.contacts,
            snapshot.contactPoints,
            retryState.rekeyBaseline.addresses,
            snapshot.addresses
          );
          if (!rekeyPlan.valid) throw new CrmTransactionConflict();

          // Shared address rows are locked and retained in one stable order
          // before any lookup material changes, limiting deadlock cycles across
          // concurrent parties and allowing fresh-key re-evaluation.
          const lockedAddresses: {
            readonly plan: (typeof rekeyPlan.addresses)[number];
            readonly row: typeof crmAddresses.$inferSelect;
            readonly decision: CrmRekeyDecision;
          }[] = [];
          for (const plan of rekeyPlan.addresses) {
            const rows = await tx
              .select()
              .from(crmAddresses)
              .where(eq(crmAddresses.id, plan.addressId))
              .limit(1)
              .for('update');
            const row = rows[0];
            if (!row) throw new CrmTransactionConflict();
            const decision = resolveLockedRekey(
              plan.expectedLookupKey,
              plan.lookupKey,
              row.lookupKey
            );
            if (decision === 'conflict') throw new CrmTransactionConflict();
            lockedAddresses.push({ plan, row, decision });
          }
          let rekeyed = false;
          for (const plan of rekeyPlan.contacts) {
            const stored = loaded.contacts.find(
              (contact) => contact.id === plan.id
            );
            if (!stored) throw new CrmTransactionConflict();
            const decision = resolveLockedRekey(
              plan.expectedLookupKey,
              plan.lookupKey,
              stored.lookupKey
            );
            if (decision === 'conflict') throw new CrmTransactionConflict();
            if (decision === 'skip') continue;
            const updated = await tx
              .update(crmContactPoints)
              .set({
                lookupKey: plan.lookupKey,
                lockVersion: plan.expectedLockVersion + 1,
                updatedAt: context.now
              })
              .where(
                and(
                  eq(crmContactPoints.id, plan.id),
                  eq(crmContactPoints.lockVersion, plan.expectedLockVersion)
                )
              );
            if (affectedRowCount(updated) !== 1)
              throw new CrmTransactionConflict();
            rekeyed = true;
          }
          for (const { plan, row, decision } of lockedAddresses) {
            if (decision === 'skip') continue;
            const updated = await tx
              .update(crmAddresses)
              .set({
                lookupKey: plan.lookupKey,
                lockVersion: row.lockVersion + 1,
                updatedAt: context.now
              })
              .where(
                and(
                  eq(crmAddresses.id, plan.addressId),
                  eq(crmAddresses.lockVersion, row.lockVersion)
                )
              );
            if (affectedRowCount(updated) !== 1)
              throw new CrmTransactionConflict();
            rekeyed = true;
          }
          await tx
            .update(crmPartySources)
            .set({
              correlationId: snapshot.auditCorrelationId,
              lastSeenAt: context.now,
              updatedAt: context.now
            })
            .where(eq(crmPartySources.id, existingSource.id));
          const auditAction = rekeyed
            ? 'crm.party.rekey'
            : 'crm.party.unchanged';
          await writeAudit(
            tx,
            buildCrmAuditEvent(
              auditAction,
              loaded.party.id,
              loaded.party.lockVersion,
              snapshot,
              context
            ),
            context
          );
          return ok({
            outcome: 'unchanged',
            partyId: loaded.party.id,
            version: loaded.party.lockVersion,
            source: snapshot.source,
            sourceKey: snapshot.sourceKey,
            correlationId: snapshot.correlationId
          });
        }
        if (
          snapshot.expectedVersion === undefined ||
          snapshot.expectedVersion !== loaded.party.lockVersion
        ) {
          return failure('conflict', snapshot.correlationId);
        }
        if (
          loaded.provenance.length !== 1 ||
          loaded.provenance[0]?.id !== existingSource.id
        ) {
          return failure('conflict', snapshot.correlationId);
        }

        const updated = await tx
          .update(crmParties)
          .set({
            lockVersion: loaded.party.lockVersion + 1,
            updatedAt: context.now
          })
          .where(
            and(
              eq(crmParties.id, loaded.party.id),
              eq(crmParties.lockVersion, loaded.party.lockVersion)
            )
          );
        if (affectedRowCount(updated) !== 1)
          return failure('conflict', snapshot.correlationId);

        const oldAddressIds = [
          ...new Set(loaded.addresses.map(({ link }) => link.addressId))
        ].sort(compareStableText);
        for (const addressId of oldAddressIds) {
          await tx
            .select({ id: crmAddresses.id })
            .from(crmAddresses)
            .where(eq(crmAddresses.id, addressId))
            .limit(1)
            .for('update');
        }
        await tx
          .delete(crmPartyNames)
          .where(eq(crmPartyNames.partyId, loaded.party.id));
        await tx
          .delete(crmContactPoints)
          .where(eq(crmContactPoints.partyId, loaded.party.id));
        await tx
          .delete(crmPartyAddresses)
          .where(eq(crmPartyAddresses.partyId, loaded.party.id));
        for (const addressId of oldAddressIds) {
          const links = await tx
            .select({ id: crmPartyAddresses.id })
            .from(crmPartyAddresses)
            .where(eq(crmPartyAddresses.addressId, addressId))
            .limit(1)
            .for('update');
          if (!links.length)
            await tx.delete(crmAddresses).where(eq(crmAddresses.id, addressId));
        }
        await insertSnapshot(tx, loaded.party.id, snapshot, context);
        await tx
          .update(crmPartySources)
          .set({
            correlationId: snapshot.auditCorrelationId,
            lastSeenAt: context.now,
            updatedAt: context.now
          })
          .where(eq(crmPartySources.id, existingSource.id));
        await writeAudit(
          tx,
          buildCrmAuditEvent(
            'crm.party.update',
            loaded.party.id,
            loaded.party.lockVersion + 1,
            snapshot,
            context
          ),
          context
        );
        return ok({
          outcome: 'updated',
          partyId: loaded.party.id,
          version: loaded.party.lockVersion + 1,
          source: snapshot.source,
          sourceKey: snapshot.sourceKey,
          correlationId: snapshot.correlationId
        });
      }
    );
  }

  async function upsertBySourceKey(
    snapshot: CrmNormalizedPartySnapshot,
    context: CrmWriteContext
  ): Promise<PartyDirectoryResult<UpsertPartyBySourceKeyResult>> {
    const retryState: CrmRetryState = {};
    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await upsertOnce(snapshot, context, retryState);
      } catch (caught) {
        if (
          attempt + 1 < MAX_TRANSACTION_ATTEMPTS &&
          isRetryableCrmTransactionError(caught)
        )
          continue;
        if (caught instanceof CrmTransactionConflict) {
          return failure('conflict', snapshot.correlationId);
        }
        return failure('unavailable', snapshot.correlationId);
      }
    }
    return failure('unavailable', snapshot.correlationId);
  }

  return {
    resolveCanonicalParty,
    readPartySnapshot,
    findCandidates,
    upsertBySourceKey
  };
}
