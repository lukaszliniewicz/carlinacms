import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import { isDuplicateKeyError } from '@carlinacms/sveltekit/server/db/errors';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import {
  resolveCrmLocalizedLabel,
  type CrmAdminAssociationLink,
  type CrmAdminAssociationProjection,
  type CrmAssociationCatalog,
  type CrmAssociationConfigurationDriftResult,
  type CrmAssociationInvalidResult,
  type CrmAssociationMutationResult,
  type CrmAssociationRepository,
  type CrmAssociationRelationshipInput,
  type CrmRelationshipTypeDefinition,
  type CrmAssociationTagReplaceRequest,
  type CrmAssociationRelationshipsReplaceRequest,
  type CrmPartyKind,
  type CrmTagDefinition
} from './association-contracts';
import {
  crmParties,
  crmPartyNames,
  crmPartyRelationships,
  crmPartyTags,
  crmTags
} from './db-schema';
import type { CrmDatabase } from './database';
import { isRetryableCrmTransactionError } from './repository';

type CrmTransaction = Parameters<Parameters<CrmDatabase['transaction']>[0]>[0];
const MAX_TRANSACTION_ATTEMPTS = 3;
const MAX_PROJECTED_DRIFT_TAG_KEYS = 32;
const MAX_PROJECTED_DRIFT_RELATIONSHIP_TYPES = 64;

function boundedId(factory: { next(): string }): string {
  const id = factory.next();
  if (
    typeof id !== 'string' ||
    id.length < 1 ||
    id.length > 36 ||
    id.trim() !== id ||
    // eslint-disable-next-line no-control-regex -- Deliberate input/protocol byte grammar; reviewed in docs/static-debt-exceptions.md.
    /[\u0000-\u001f\u007f]/u.test(id)
  )
    throw new Error('CRM association id factory returned an invalid id.');
  return id;
}

function boundedAuditId(factory: { next(): string }): string {
  return boundedId(factory);
}

function affected(result: unknown): number {
  return affectedRowCount(result as never);
}

class AssociationRetry extends Error {}

function partyKind(value: string): CrmPartyKind {
  return value === 'organization' ? 'organization' : 'person';
}

function displayName(value: {
  readonly displayName?: string | null;
  readonly organizationName?: string | null;
  readonly givenName?: string | null;
  readonly familyName?: string | null;
}): string {
  const explicit = value.displayName?.trim() || value.organizationName?.trim();
  if (explicit) return explicit;
  const joined = [value.givenName, value.familyName]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(' ')
    .trim();
  return joined || 'Unnamed party';
}

function tagDefinitionMap(
  definitions: readonly CrmTagDefinition[]
): Map<string, CrmTagDefinition> {
  return new Map(definitions.map((definition) => [definition.key, definition]));
}

function relationshipDefinitionMap(
  definitions: readonly CrmRelationshipTypeDefinition[]
): Map<string, CrmRelationshipTypeDefinition> {
  return new Map(definitions.map((definition) => [definition.key, definition]));
}

function compareTagKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function relationshipKey(
  value: Pick<CrmAssociationRelationshipInput, 'targetPartyId' | 'relationType'>
): string {
  return `${value.targetPartyId}\u0000${value.relationType}`;
}

function relationshipSignature(
  rows: readonly {
    readonly id: string;
    readonly sourcePartyId: string;
    readonly targetPartyId: string;
    readonly relationType: string;
  }[]
): string {
  return rows
    .map(
      (row) =>
        `${row.id}\u0000${row.sourcePartyId}\u0000${row.targetPartyId}\u0000${row.relationType}`
    )
    .sort(compareTagKeys)
    .join('\u0001');
}

function activeRelationshipSignature(
  rows: readonly {
    readonly id: string;
    readonly sourcePartyId: string;
    readonly targetPartyId: string;
    readonly relationType: string;
    readonly active: boolean;
  }[]
): string {
  return relationshipSignature(rows.filter((row) => row.active));
}

async function actorAudit(
  tx: CrmTransaction,
  request: {
    readonly actorId: string;
    readonly ipAddress: string;
    readonly surface?: 'admin' | 'mcp';
    readonly credentialId?: string;
    readonly operatorAttested?: true;
    readonly now: Date;
    readonly idFactory: { next(): string };
    readonly auditCorrelationId: string;
  },
  action: 'crm.party.tags.replace' | 'crm.party.relationships.replace',
  partyId: string,
  version: number,
  counts: Readonly<{ readonly added: number; readonly removed: number }>
): Promise<void> {
  await tx.insert(auditEvents).values({
    id: boundedAuditId(request.idFactory),
    actorId: request.actorId,
    action,
    entityType: 'crm_party',
    entityId: partyId,
    payload: {
      version,
      counts,
      surface: request.surface ?? 'admin',
      ...(request.credentialId ? { credentialId: request.credentialId } : {}),
      ...(request.operatorAttested ? { operatorAttested: true } : {}),
      correlationId: request.auditCorrelationId
    },
    ipAddress: request.ipAddress,
    createdAt: request.now
  });
}

async function loadPartyMetadata(
  tx: CrmTransaction,
  partyId: string,
  lock: boolean
) {
  const query = tx
    .select({
      id: crmParties.id,
      kind: crmParties.kind,
      state: crmParties.state,
      lockVersion: crmParties.lockVersion
    })
    .from(crmParties)
    .where(eq(crmParties.id, partyId))
    .limit(1);
  return lock ? query.for('update') : query;
}

async function ensureTag(
  tx: CrmTransaction,
  definition: CrmTagDefinition,
  now: Date,
  idFactory: { next(): string }
) {
  const loaded = await tx
    .select()
    .from(crmTags)
    .where(eq(crmTags.normalizedKey, definition.key))
    .limit(1)
    .for('update');
  if (loaded[0]) return loaded[0];
  try {
    await tx.insert(crmTags).values({
      id: boundedId(idFactory),
      normalizedKey: definition.key,
      label: definition.fallbackLabel,
      color: definition.color ?? null,
      lockVersion: 1,
      createdAt: now,
      updatedAt: now
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }
  const after = await tx
    .select()
    .from(crmTags)
    .where(eq(crmTags.normalizedKey, definition.key))
    .limit(1)
    .for('update');
  if (!after[0])
    throw new Error('CRM tag reconciliation did not return a row.');
  return after[0];
}

async function readTags(
  tx: CrmTransaction,
  partyId: string,
  locale: string,
  catalog: CrmAssociationCatalog
) {
  const definitions = tagDefinitionMap(catalog.tags);
  const rows = await tx
    .select({
      key: crmTags.normalizedKey,
      color: crmTags.color
    })
    .from(crmPartyTags)
    .innerJoin(crmTags, eq(crmTags.id, crmPartyTags.tagId))
    .where(eq(crmPartyTags.partyId, partyId))
    .orderBy(asc(crmTags.normalizedKey))
    .for('update');
  return {
    tags: rows.flatMap((row) => {
      const definition = definitions.get(row.key);
      if (!definition) return [];
      return [
        {
          key: row.key,
          label: resolveCrmLocalizedLabel(
            definition.labels,
            definition.fallbackLabel,
            locale,
            catalog.fallbackLocale
          ),
          ...(definition.color ? { color: definition.color } : {})
        }
      ];
    }),
    tagOptions: catalog.tags.map((definition) => ({
      key: definition.key,
      label: resolveCrmLocalizedLabel(
        definition.labels,
        definition.fallbackLabel,
        locale,
        catalog.fallbackLocale
      ),
      ...(definition.color ? { color: definition.color } : {})
    })),
    unmanagedTagKeys: [
      ...new Set(
        rows.map((row) => row.key).filter((key) => !definitions.has(key))
      )
    ].sort(compareTagKeys)
  };
}

async function readRelationships(
  tx: CrmTransaction,
  partyId: string,
  locale: string,
  catalog: CrmAssociationCatalog
): Promise<
  Pick<
    CrmAdminAssociationProjection,
    'outgoing' | 'incoming' | 'relationshipTypeOptions'
  > & {
    readonly unmanagedOutgoingRelationshipTypes: readonly string[];
    readonly unmanagedIncomingRelationshipTypes: readonly string[];
  }
> {
  const party = (await loadPartyMetadata(tx, partyId, false))[0];
  if (!party || party.state !== 'active') throw new AssociationRetry();
  const initial = await tx
    .select()
    .from(crmPartyRelationships)
    .where(
      and(
        eq(crmPartyRelationships.active, true),
        or(
          eq(crmPartyRelationships.sourcePartyId, partyId),
          eq(crmPartyRelationships.targetPartyId, partyId)
        )
      )
    );
  const initialIds = new Set<string>([partyId]);
  for (const row of initial) {
    initialIds.add(row.sourcePartyId);
    initialIds.add(row.targetPartyId);
  }
  const orderedIds = [...initialIds].sort(compareTagKeys);
  const lockedParties = await tx
    .select({
      id: crmParties.id,
      kind: crmParties.kind,
      state: crmParties.state,
      lockVersion: crmParties.lockVersion
    })
    .from(crmParties)
    .where(inArray(crmParties.id, orderedIds))
    .orderBy(asc(crmParties.id))
    .for('update');
  if (lockedParties.length !== orderedIds.length) throw new AssociationRetry();
  const selected = lockedParties.find((row) => row.id === partyId);
  if (!selected || selected.state !== 'active') throw new AssociationRetry();
  const current = await tx
    .select()
    .from(crmPartyRelationships)
    .where(
      and(
        eq(crmPartyRelationships.active, true),
        or(
          eq(crmPartyRelationships.sourcePartyId, partyId),
          eq(crmPartyRelationships.targetPartyId, partyId)
        )
      )
    )
    .for('update');
  if (
    activeRelationshipSignature(initial) !==
    activeRelationshipSignature(current)
  ) {
    throw new AssociationRetry();
  }
  const relatedIds = [
    ...new Set(current.flatMap((row) => [row.sourcePartyId, row.targetPartyId]))
  ].filter((id) => id !== partyId);
  const related = lockedParties.filter(
    (row) => relatedIds.includes(row.id) && row.state === 'active'
  );
  const relatedMap = new Map(related.map((row) => [row.id, row]));
  const activeRelatedIds = related.map((row) => row.id);
  const names = activeRelatedIds.length
    ? await tx
        .select()
        .from(crmPartyNames)
        .where(inArray(crmPartyNames.partyId, activeRelatedIds))
        .orderBy(
          desc(crmPartyNames.preferred),
          asc(crmPartyNames.sortOrder),
          asc(crmPartyNames.id)
        )
    : [];
  const preferred = new Map<string, (typeof names)[number]>();
  for (const name of names)
    if (!preferred.has(name.partyId)) preferred.set(name.partyId, name);
  const definitions = relationshipDefinitionMap(catalog.relationshipTypes);
  const unmanagedOutgoingRelationshipTypes = [
    ...new Set(
      current
        .filter(
          (row) =>
            row.sourcePartyId === partyId &&
            relatedMap.has(row.targetPartyId) &&
            !definitions.has(row.relationType)
        )
        .map((row) => row.relationType)
    )
  ].sort(compareTagKeys);
  const unmanagedIncomingRelationshipTypes = [
    ...new Set(
      current
        .filter(
          (row) =>
            row.targetPartyId === partyId &&
            relatedMap.has(row.sourcePartyId) &&
            !definitions.has(row.relationType)
        )
        .map((row) => row.relationType)
    )
  ].sort(compareTagKeys);
  const link = (
    row: (typeof current)[number],
    direction: 'outgoing' | 'incoming',
    relatedPartyId: string
  ): CrmAdminAssociationLink | null => {
    const relatedParty = relatedMap.get(relatedPartyId);
    if (!relatedParty) return null;
    const definition = definitions.get(row.relationType);
    if (!definition) return null;
    const label =
      direction === 'outgoing'
        ? resolveCrmLocalizedLabel(
            definition.sourceLabels,
            definition.fallbackSourceLabel,
            locale,
            catalog.fallbackLocale
          )
        : resolveCrmLocalizedLabel(
            definition.targetLabels,
            definition.fallbackTargetLabel,
            locale,
            catalog.fallbackLocale
          );
    const name = preferred.get(relatedPartyId);
    return {
      direction,
      relationType: row.relationType,
      label,
      relatedPartyId,
      relatedDisplayName: displayName({
        displayName: name?.displayName,
        organizationName: name?.organizationName,
        givenName: name?.givenName,
        familyName: name?.familyName
      }),
      relatedKind: partyKind(relatedParty.kind)
    };
  };
  return {
    outgoing: current.flatMap((row) => {
      if (row.sourcePartyId !== partyId) return [];
      const resolved = link(row, 'outgoing', row.targetPartyId);
      return resolved ? [resolved] : [];
    }),
    incoming: current.flatMap((row) => {
      if (row.targetPartyId !== partyId) return [];
      const resolved = link(row, 'incoming', row.sourcePartyId);
      return resolved ? [resolved] : [];
    }),
    relationshipTypeOptions: catalog.relationshipTypes
      .filter(
        (definition) =>
          !definition.sourceKinds ||
          definition.sourceKinds.includes(partyKind(selected.kind))
      )
      .map((definition) => ({
        key: definition.key,
        sourceLabel: resolveCrmLocalizedLabel(
          definition.sourceLabels,
          definition.fallbackSourceLabel,
          locale,
          catalog.fallbackLocale
        ),
        targetLabel: resolveCrmLocalizedLabel(
          definition.targetLabels,
          definition.fallbackTargetLabel,
          locale,
          catalog.fallbackLocale
        )
      })),
    unmanagedOutgoingRelationshipTypes,
    unmanagedIncomingRelationshipTypes
  };
}

async function readOnce(
  database: CrmDatabase,
  partyId: string,
  locale: string,
  catalog: CrmAssociationCatalog
): Promise<CrmAdminAssociationProjection | null> {
  return database.transaction(
    async (tx): Promise<CrmAdminAssociationProjection | null> => {
      const partyRows = await loadPartyMetadata(tx, partyId, false);
      if (!partyRows[0] || partyRows[0].state !== 'active') return null;
      const relationships = await readRelationships(
        tx,
        partyId,
        locale,
        catalog
      );
      const tags = await readTags(tx, partyId, locale, catalog);
      const selected = (await loadPartyMetadata(tx, partyId, false))[0];
      if (!selected || selected.state !== 'active') return null;
      const { unmanagedTagKeys, ...tagProjection } = tags;
      const {
        unmanagedOutgoingRelationshipTypes,
        unmanagedIncomingRelationshipTypes,
        ...relationshipProjection
      } = relationships;
      const hasDrift =
        unmanagedTagKeys.length +
          unmanagedOutgoingRelationshipTypes.length +
          unmanagedIncomingRelationshipTypes.length >
        0;
      return {
        configured: true,
        version: selected.lockVersion,
        ...tagProjection,
        ...relationshipProjection,
        ...(hasDrift
          ? {
              configurationDrift: {
                tagKeys: unmanagedTagKeys.slice(
                  0,
                  MAX_PROJECTED_DRIFT_TAG_KEYS
                ),
                tagKeyCount: unmanagedTagKeys.length,
                outgoingRelationshipTypes:
                  unmanagedOutgoingRelationshipTypes.slice(
                    0,
                    MAX_PROJECTED_DRIFT_RELATIONSHIP_TYPES
                  ),
                outgoingRelationshipTypeCount:
                  unmanagedOutgoingRelationshipTypes.length,
                incomingRelationshipTypes:
                  unmanagedIncomingRelationshipTypes.slice(
                    0,
                    MAX_PROJECTED_DRIFT_RELATIONSHIP_TYPES
                  ),
                incomingRelationshipTypeCount:
                  unmanagedIncomingRelationshipTypes.length
              }
            }
          : {})
      };
    }
  );
}

async function replaceTagsOnce(
  database: CrmDatabase,
  request: CrmAssociationTagReplaceRequest
): Promise<
  | CrmAssociationMutationResult
  | CrmAssociationConfigurationDriftResult
  | null
  | { readonly outcome: 'conflict' }
> {
  return database.transaction(
    async (
      tx
    ): Promise<
      | CrmAssociationMutationResult
      | CrmAssociationConfigurationDriftResult
      | null
      | { readonly outcome: 'conflict' }
    > => {
      const party = (await loadPartyMetadata(tx, request.partyId, true))[0];
      if (!party || party.state !== 'active') return null;
      const currentRows = await tx
        .select({
          key: crmTags.normalizedKey
        })
        .from(crmPartyTags)
        .innerJoin(crmTags, eq(crmTags.id, crmPartyTags.tagId))
        .where(eq(crmPartyTags.partyId, request.partyId));
      const currentKeys = currentRows
        .map((row) => row.key)
        .sort(compareTagKeys);
      const desiredKeys = [...request.desiredTagKeys].sort(compareTagKeys);
      const definitions = tagDefinitionMap(request.tagDefinitions);
      if (currentKeys.some((key) => !definitions.has(key))) {
        return { outcome: 'configuration-drift' };
      }
      if (
        currentKeys.length === desiredKeys.length &&
        currentKeys.every((key, index) => key === desiredKeys[index])
      ) {
        return {
          outcome: 'unchanged',
          version: party.lockVersion,
          added: 0,
          removed: 0
        };
      }
      if (request.expectedVersion !== party.lockVersion)
        return { outcome: 'conflict' };
      const tags = new Map<string, { readonly id: string }>();
      for (const key of desiredKeys) {
        const definition = definitions.get(key);
        if (!definition) throw new Error('CRM tag definition is missing.');
        tags.set(
          key,
          await ensureTag(tx, definition, request.now, request.idFactory)
        );
      }
      const currentSet = new Set(currentKeys);
      const desiredSet = new Set(desiredKeys);
      const added = desiredKeys.filter((key) => !currentSet.has(key)).length;
      const removed = currentKeys.filter((key) => !desiredSet.has(key)).length;
      await tx
        .delete(crmPartyTags)
        .where(eq(crmPartyTags.partyId, request.partyId));
      if (desiredKeys.length) {
        await tx.insert(crmPartyTags).values(
          desiredKeys.map((key) => ({
            partyId: request.partyId,
            tagId: tags.get(key)!.id,
            createdAt: request.now,
            updatedAt: request.now
          }))
        );
      }
      const nextVersion = party.lockVersion + 1;
      const updated = await tx
        .update(crmParties)
        .set({ lockVersion: nextVersion, updatedAt: request.now })
        .where(
          and(
            eq(crmParties.id, request.partyId),
            eq(crmParties.lockVersion, party.lockVersion)
          )
        );
      if (affected(updated) !== 1) return { outcome: 'conflict' };
      await actorAudit(
        tx,
        request,
        'crm.party.tags.replace',
        request.partyId,
        nextVersion,
        { added, removed }
      );
      return { outcome: 'updated', version: nextVersion, added, removed };
    }
  );
}

async function replaceRelationshipsOnce(
  database: CrmDatabase,
  request: CrmAssociationRelationshipsReplaceRequest
): Promise<
  | CrmAssociationMutationResult
  | CrmAssociationInvalidResult
  | CrmAssociationConfigurationDriftResult
  | null
  | { readonly outcome: 'conflict' }
> {
  return database.transaction(
    async (
      tx
    ): Promise<
      | CrmAssociationMutationResult
      | CrmAssociationInvalidResult
      | CrmAssociationConfigurationDriftResult
      | null
      | { readonly outcome: 'conflict' }
    > => {
      const initialPartyRows = await loadPartyMetadata(
        tx,
        request.partyId,
        false
      );
      if (!initialPartyRows[0] || initialPartyRows[0].state !== 'active')
        return null;
      const initialRows = await tx
        .select()
        .from(crmPartyRelationships)
        .where(eq(crmPartyRelationships.sourcePartyId, request.partyId));
      const partyIds = new Set<string>([request.partyId]);
      for (const row of initialRows)
        if (row.active) partyIds.add(row.targetPartyId);
      for (const item of request.desiredRelationships)
        partyIds.add(item.targetPartyId);
      const orderedIds = [...partyIds].sort(compareTagKeys);
      const locked = await tx
        .select({
          id: crmParties.id,
          kind: crmParties.kind,
          state: crmParties.state,
          lockVersion: crmParties.lockVersion
        })
        .from(crmParties)
        .where(inArray(crmParties.id, orderedIds))
        .orderBy(asc(crmParties.id))
        .for('update');
      if (locked.length !== orderedIds.length) return null;
      const source = locked.find((row) => row.id === request.partyId);
      if (!source || source.state !== 'active') return null;
      const currentRows = await tx
        .select()
        .from(crmPartyRelationships)
        .where(eq(crmPartyRelationships.sourcePartyId, request.partyId))
        .for('update');
      if (
        activeRelationshipSignature(initialRows) !==
        activeRelationshipSignature(currentRows)
      ) {
        throw new AssociationRetry();
      }
      const activeRows = currentRows.filter((row) => row.active);
      const currentKeys = activeRows.map(relationshipKey).sort(compareTagKeys);
      const desiredKeys = request.desiredRelationships
        .map(relationshipKey)
        .sort(compareTagKeys);
      const definitions = relationshipDefinitionMap(request.relationshipTypes);
      if (activeRows.some((row) => !definitions.has(row.relationType))) {
        return { outcome: 'configuration-drift' };
      }
      if (
        currentKeys.length === desiredKeys.length &&
        currentKeys.every((key, index) => key === desiredKeys[index])
      ) {
        return {
          outcome: 'unchanged',
          version: source.lockVersion,
          added: 0,
          removed: 0
        };
      }
      if (request.expectedVersion !== source.lockVersion)
        return { outcome: 'conflict' };
      const targetMap = new Map(locked.map((row) => [row.id, row]));
      for (const item of request.desiredRelationships) {
        const target = targetMap.get(item.targetPartyId);
        if (!target || target.state !== 'active') return null;
        const definition = definitions.get(item.relationType);
        if (!definition) return { outcome: 'invalid' };
        if (
          definition.sourceKinds &&
          !definition.sourceKinds.includes(partyKind(source.kind))
        ) {
          return { outcome: 'invalid' };
        }
        if (
          definition.targetKinds &&
          !definition.targetKinds.includes(partyKind(target.kind))
        ) {
          return { outcome: 'invalid' };
        }
      }
      const currentSet = new Set(currentKeys);
      const desiredSet = new Set(desiredKeys);
      const added = desiredKeys.filter((key) => !currentSet.has(key)).length;
      const removed = currentKeys.filter((key) => !desiredSet.has(key)).length;
      for (const row of currentRows) {
        if (row.active && !desiredSet.has(relationshipKey(row))) {
          await tx
            .update(crmPartyRelationships)
            .set({
              active: false,
              lockVersion: row.lockVersion + 1,
              updatedAt: request.now
            })
            .where(eq(crmPartyRelationships.id, row.id));
        }
      }
      const existing = new Map(
        currentRows.map((row) => [relationshipKey(row), row])
      );
      for (const item of request.desiredRelationships) {
        const key = relationshipKey(item);
        const row = existing.get(key);
        if (!row) {
          await tx.insert(crmPartyRelationships).values({
            id: boundedId(request.idFactory),
            sourcePartyId: request.partyId,
            targetPartyId: item.targetPartyId,
            relationType: item.relationType,
            active: true,
            lockVersion: 1,
            createdAt: request.now,
            updatedAt: request.now
          });
        } else if (!row.active) {
          await tx
            .update(crmPartyRelationships)
            .set({
              active: true,
              lockVersion: row.lockVersion + 1,
              updatedAt: request.now
            })
            .where(eq(crmPartyRelationships.id, row.id));
        }
      }
      const nextVersion = source.lockVersion + 1;
      const updated = await tx
        .update(crmParties)
        .set({ lockVersion: nextVersion, updatedAt: request.now })
        .where(
          and(
            eq(crmParties.id, request.partyId),
            eq(crmParties.lockVersion, source.lockVersion)
          )
        );
      if (affected(updated) !== 1) return { outcome: 'conflict' };
      await actorAudit(
        tx,
        request,
        'crm.party.relationships.replace',
        request.partyId,
        nextVersion,
        { added, removed }
      );
      return { outcome: 'updated', version: nextVersion, added, removed };
    }
  );
}

export function createCrmAssociationRepository(options: {
  readonly database: CrmDatabase;
}): CrmAssociationRepository {
  const { database } = options;
  async function replaceTags(request: CrmAssociationTagReplaceRequest) {
    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await replaceTagsOnce(database, request);
      } catch (error) {
        if (
          (isRetryableCrmTransactionError(error) ||
            isDuplicateKeyError(error)) &&
          attempt + 1 < MAX_TRANSACTION_ATTEMPTS
        )
          continue;
        throw error;
      }
    }
    throw new Error('CRM tag replacement retry exhausted.');
  }
  async function replaceRelationships(
    request: CrmAssociationRelationshipsReplaceRequest
  ) {
    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await replaceRelationshipsOnce(database, request);
      } catch (error) {
        if (
          (error instanceof AssociationRetry ||
            isRetryableCrmTransactionError(error)) &&
          attempt + 1 < MAX_TRANSACTION_ATTEMPTS
        )
          continue;
        throw error;
      }
    }
    throw new Error('CRM relationship replacement retry exhausted.');
  }
  async function read(
    partyId: string,
    locale: string,
    catalog: CrmAssociationCatalog
  ) {
    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await readOnce(database, partyId, locale, catalog);
      } catch (error) {
        if (
          (error instanceof AssociationRetry ||
            isRetryableCrmTransactionError(error)) &&
          attempt + 1 < MAX_TRANSACTION_ATTEMPTS
        )
          continue;
        throw error;
      }
    }
    throw new Error('CRM association read retry exhausted.');
  }
  return { read, replaceTags, replaceRelationships };
}
