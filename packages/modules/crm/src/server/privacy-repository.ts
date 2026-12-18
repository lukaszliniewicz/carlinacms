import { and, asc, eq, inArray, isNull, or, notInArray } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { privateDomainBounds } from '@carlinacms/core/private-domain-capabilities';
import {
  type DataSubjectActionEvidenceV2,
  type DataSubjectRectificationActionEvidenceV2,
  type DataSubjectExportRecord,
  type DataSubjectExportResultV2,
  type DataSubjectIdentityResolution,
  type DataSubjectInspectionV2,
  type RetentionBlockerCode,
  type RetentionCompletionOutcome
} from '@carlinacms/core/data-subject-retention';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';
import { siteLocales } from '@carlinacms/sveltekit/server/db/schema/core';
import { isRetryableCrmTransactionError } from './repository';
import {
  crmAddresses,
  crmContactPoints,
  crmInteractions,
  crmParties,
  crmPartyAddresses,
  crmPartyMergeRedirects,
  crmPartyNames,
  crmPartyPrivacyActionFields,
  crmPartyPrivacyActions,
  crmPartyPrivacyOperationReviews,
  crmPartySources,
  crmPartyLegalHoldState,
  crmPartyRelationships,
  crmPartyTags
} from './db-schema';
import type { CrmDatabase } from './database';
import type { CrmClock } from './contracts';
import {
  type CrmPrivacyExportRequest,
  type CrmPrivacyActionOperation,
  type CrmPrivacyActionRequest,
  type CrmPrivacyRepository,
  type CrmPrivacyRepositoryOptions,
  type CrmPrivacyReviewConsumeRequest,
  type CrmPrivacyReviewConsumeOutcome,
  type CrmPrivacyReviewIssueOutcome,
  type CrmPrivacyAuditContext,
  canonicalCrmPrivacyActionRequest,
  canonicalCrmPrivacyExportRequest,
  canonicalCrmPrivacyRectificationRequest,
  CRM_PRIVACY_RECTIFICATION_FIELD_CODES,
  type CrmPrivacyHashProvider,
  type CrmPrivacyRectificationFingerprintProtector,
  type CrmPrivacyRectificationRequest,
  type CrmPrivacyAnonymizationRequest,
  type CrmPrivacyAnonymizationReviewIssueRequest,
  canonicalCrmPrivacyAnonymizationRequest,
  CRM_PRIVACY_ANONYMIZATION_OPERATION
} from './privacy-contracts';
import { resolveCrmIdentityFamilyGraph } from './identity-repository';

type CrmTransaction = Parameters<Parameters<CrmDatabase['transaction']>[0]>[0];
type TopologyParty = {
  readonly id: string;
  readonly state: string;
  readonly lockVersion: number;
};
type TopologyRedirect = {
  readonly loserPartyId: string;
  readonly survivorPartyId: string;
};
type Topology = {
  readonly parties: readonly TopologyParty[];
  readonly redirects: readonly TopologyRedirect[];
};

const MAX_TRANSACTION_ATTEMPTS = 3;
const MAX_TEXT = privateDomainBounds.exportJsonStringCharacters;
const MAX_SOURCE_ROWS =
  privateDomainBounds.identityFamilyMembers *
  privateDomainBounds.provenanceEntries;
/** Relationship removal is deliberately bounded before external parties lock. */
const MAX_ANONYMIZATION_RELATIONSHIPS = privateDomainBounds.participants;

class CrmPrivacyTopologyConflict extends Error {}
class CrmPrivacyExportBoundExceeded extends Error {}

function isReviewToken(value: unknown): value is string {
  return (
    isOpaque(value, 256) &&
    value.length >= 43 &&
    /^[A-Za-z0-9_-]+$/u.test(value)
  );
}

type CrmPrivacyActionRow = {
  readonly id: string;
  readonly partyId: string;
  readonly operation: string;
  readonly requestId: string;
  readonly requestHash: string;
  readonly familyCommitment: string;
  readonly subjectVersion: number;
  readonly outcome: string;
  readonly actorId: string;
  readonly auditCorrelationId: string;
};

type CrmPrivacyRectificationActionFields = readonly string[];

const CRM_PREFERRED_LOCALE_FIELD = CRM_PRIVACY_RECTIFICATION_FIELD_CODES[0];

function rectificationEvidence(
  identity: DataSubjectIdentityResolution,
  requestId: string,
  outcome: RetentionCompletionOutcome,
  blockerCodes: readonly RetentionBlockerCode[],
  appliedFieldCodes: readonly string[] = []
): DataSubjectRectificationActionEvidenceV2 {
  return Object.freeze({
    participantId: 'crm',
    requestId,
    operation: 'rectify' as const,
    ...evidence(identity),
    completed: outcome === 'completed',
    outcome,
    blockerCodes: Object.freeze([...blockerCodes]),
    appliedFieldCodes: Object.freeze([...appliedFieldCodes])
  });
}

function rectificationConflict(
  identity: DataSubjectIdentityResolution,
  requestId: string,
  outcome: 'blocked' | 'not-found' | 'unavailable',
  blockerCodes: readonly RetentionBlockerCode[]
): DataSubjectRectificationActionEvidenceV2 {
  return rectificationEvidence(identity, requestId, outcome, blockerCodes);
}

function rectificationLocale(
  request: CrmPrivacyRectificationRequest
): string | null {
  if (request.fields.length !== 1) return null;
  const field = request.fields[0];
  if (
    !field ||
    field.fieldCode !== CRM_PREFERRED_LOCALE_FIELD ||
    !isOpaque(field.value, 35)
  )
    return null;
  return field.value;
}

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
}

function isOpaque(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- Intentional control-character validation; preserve the original byte grammar.
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

function compareStable(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function familyIds(identity: DataSubjectIdentityResolution): readonly string[] {
  return [...new Set(identity.memberSubjectIds)].sort(compareStable);
}

function identityEqual(
  left: DataSubjectIdentityResolution,
  right: DataSubjectIdentityResolution
): boolean {
  return (
    left.requestedSubjectId === right.requestedSubjectId &&
    left.canonicalSubjectId === right.canonicalSubjectId &&
    left.canonicalState === right.canonicalState &&
    left.canonicalVersion === right.canonicalVersion &&
    left.familyCommitment === right.familyCommitment &&
    left.memberSubjectIds.length === right.memberSubjectIds.length &&
    left.memberSubjectIds.every(
      (id, index) => id === right.memberSubjectIds[index]
    )
  );
}

function sourceSignature(
  rows: readonly {
    readonly id: string;
    readonly partyId: string;
    readonly correlationId: string | null;
    readonly lockVersion: number;
  }[]
): string {
  return JSON.stringify(
    rows.map((row) => [row.id, row.partyId, row.correlationId, row.lockVersion])
  );
}

type SourceRow = {
  readonly id: string;
  readonly partyId: string;
  readonly correlationId: string | null;
  readonly lockVersion: number;
};

type SourceRead = {
  readonly rows: readonly SourceRow[];
  readonly withinBound: boolean;
};

type AnonymizationRelationshipRow = {
  readonly id: string;
  readonly sourcePartyId: string;
  readonly targetPartyId: string;
  readonly active: boolean;
  readonly lockVersion: number;
};

type AnonymizationFamilyRevalidation = {
  readonly identity: DataSubjectIdentityResolution;
  readonly memberIds: readonly string[];
  readonly relationshipRows: readonly AnonymizationRelationshipRow[];
  readonly lockedParties: ReadonlyMap<string, TopologyParty>;
  readonly externalActiveSourceIds: readonly string[];
};

async function readTopology(
  tx: CrmTransaction,
  seedIds: readonly string[],
  lock: boolean
): Promise<Topology> {
  const knownIds = new Set(seedIds);
  const redirects = new Map<string, TopologyRedirect>();
  // Walk only the bounded identity envelope. The extra edge is a sentinel for
  // the pure resolver's limit-exceeded result, never an unbounded query.
  for (
    let pass = 0;
    pass <= privateDomainBounds.identityRedirectDepth + 1;
    pass += 1
  ) {
    const ids = [...knownIds].sort(compareStable);
    if (ids.length === 0) break;
    const query = tx
      .select({
        loserPartyId: crmPartyMergeRedirects.loserPartyId,
        survivorPartyId: crmPartyMergeRedirects.survivorPartyId
      })
      .from(crmPartyMergeRedirects)
      .where(
        or(
          inArray(crmPartyMergeRedirects.loserPartyId, ids),
          inArray(crmPartyMergeRedirects.survivorPartyId, ids)
        )
      )
      .orderBy(
        asc(crmPartyMergeRedirects.loserPartyId),
        asc(crmPartyMergeRedirects.survivorPartyId)
      )
      .limit(privateDomainBounds.identityFamilyMembers + 1);
    const rows = await (lock ? query.for('update') : query);
    let expanded = false;
    for (const row of rows) {
      redirects.set(row.loserPartyId, row);
      if (!knownIds.has(row.loserPartyId)) {
        knownIds.add(row.loserPartyId);
        expanded = true;
      }
      if (!knownIds.has(row.survivorPartyId)) {
        knownIds.add(row.survivorPartyId);
        expanded = true;
      }
    }
    if (!expanded) break;
  }
  const ids = [...knownIds].sort(compareStable);
  const query = tx
    .select({
      id: crmParties.id,
      state: crmParties.state,
      lockVersion: crmParties.lockVersion
    })
    .from(crmParties)
    .where(inArray(crmParties.id, ids))
    .orderBy(asc(crmParties.id));
  const parties = await (lock ? query.for('update') : query);
  return {
    parties: parties as TopologyParty[],
    redirects: [...redirects.values()].sort((left, right) =>
      compareStable(left.loserPartyId, right.loserPartyId)
    )
  };
}

async function readSources(
  tx: CrmTransaction,
  ids: readonly string[],
  lock: boolean
): Promise<SourceRead> {
  if (ids.length === 0) return { rows: [], withinBound: true };
  const query = tx
    .select({
      id: crmPartySources.id,
      partyId: crmPartySources.partyId,
      correlationId: crmPartySources.correlationId,
      lockVersion: crmPartySources.lockVersion
    })
    .from(crmPartySources)
    .where(
      inArray(crmPartySources.partyId, [...new Set(ids)].sort(compareStable))
    )
    .orderBy(
      asc(crmPartySources.partyId),
      asc(crmPartySources.source),
      asc(crmPartySources.sourceKey),
      asc(crmPartySources.id)
    )
    .limit(MAX_SOURCE_ROWS + 1);
  const rows = (lock ? await query.for('update') : await query) as SourceRow[];
  return { rows, withinBound: rows.length <= MAX_SOURCE_ROWS };
}

async function readAnonymizationRelationshipEnvelope(
  tx: CrmTransaction,
  memberIds: readonly string[],
  lock: boolean
): Promise<readonly AnonymizationRelationshipRow[] | null> {
  if (memberIds.length === 0) return [];
  const query = tx
    .select({
      id: crmPartyRelationships.id,
      sourcePartyId: crmPartyRelationships.sourcePartyId,
      targetPartyId: crmPartyRelationships.targetPartyId,
      active: crmPartyRelationships.active,
      lockVersion: crmPartyRelationships.lockVersion
    })
    .from(crmPartyRelationships)
    .where(
      or(
        inArray(
          crmPartyRelationships.sourcePartyId,
          [...memberIds].sort(compareStable)
        ),
        inArray(
          crmPartyRelationships.targetPartyId,
          [...memberIds].sort(compareStable)
        )
      )
    )
    .orderBy(asc(crmPartyRelationships.id))
    .limit(MAX_ANONYMIZATION_RELATIONSHIPS + 1);
  const rows = (
    lock ? await query.for('update') : await query
  ) as AnonymizationRelationshipRow[];
  return rows.length <= MAX_ANONYMIZATION_RELATIONSHIPS ? rows : null;
}

function anonymizationRelationshipSignature(
  rows: readonly AnonymizationRelationshipRow[]
): string {
  return JSON.stringify(
    rows.map((row) => [
      row.id,
      row.sourcePartyId,
      row.targetPartyId,
      Number(row.active),
      row.lockVersion
    ])
  );
}

function anonymizationRelationshipParticipantIds(
  rows: readonly AnonymizationRelationshipRow[]
): readonly string[] {
  return [
    ...new Set(rows.flatMap((row) => [row.sourcePartyId, row.targetPartyId]))
  ].sort(compareStable);
}

function anonymizationExternalActiveSourceIds(
  rows: readonly AnonymizationRelationshipRow[],
  memberIds: readonly string[]
): readonly string[] {
  const family = new Set(memberIds);
  return [
    ...new Set(
      rows
        .filter(
          (row) =>
            row.active &&
            !family.has(row.sourcePartyId) &&
            family.has(row.targetPartyId)
        )
        .map((row) => row.sourcePartyId)
    )
  ].sort(compareStable);
}

function identityFromTopology(
  topology: Topology,
  requestedSubjectId: string,
  correlationId: string
): DataSubjectIdentityResolution | null {
  const result = resolveCrmIdentityFamilyGraph({
    requestedSubjectId,
    correlationId,
    parties: topology.parties,
    redirects: topology.redirects,
    maxFamilyMembers: privateDomainBounds.identityFamilyMembers,
    maxRedirectDepth: privateDomainBounds.identityRedirectDepth
  });
  return result.ok ? result.value : null;
}

type Revalidated =
  | {
      readonly outcome: 'ok';
      readonly identity: DataSubjectIdentityResolution;
      readonly memberIds: readonly string[];
    }
  | { readonly outcome: 'not-found' }
  | { readonly outcome: 'conflict' };

async function revalidateTopologyFamily(
  tx: CrmTransaction,
  supplied: DataSubjectIdentityResolution
): Promise<Revalidated> {
  const seedIds = familyIds(supplied);
  const initialTopology = await readTopology(tx, seedIds, false);
  const initialIdentity = identityFromTopology(
    initialTopology,
    supplied.requestedSubjectId,
    supplied.correlationId
  );
  if (!initialIdentity) {
    if (
      !initialTopology.parties.some(
        (party) => party.id === supplied.requestedSubjectId
      )
    ) {
      return { outcome: 'not-found' };
    }
    return { outcome: 'conflict' };
  }
  const initialPartyQuery = tx
    .select({ id: crmParties.id })
    .from(crmParties)
    .where(inArray(crmParties.id, seedIds))
    .orderBy(asc(crmParties.id));
  await initialPartyQuery.for('update');
  const lockedTopology = await readTopology(tx, seedIds, true);
  const lockedIdentity = identityFromTopology(
    lockedTopology,
    supplied.requestedSubjectId,
    supplied.correlationId
  );
  if (!lockedIdentity) {
    if (
      !lockedTopology.parties.some(
        (party) => party.id === supplied.requestedSubjectId
      )
    ) {
      return { outcome: 'not-found' };
    }
    return { outcome: 'conflict' };
  }
  if (
    !identityEqual(supplied, lockedIdentity) ||
    !identityEqual(initialIdentity, lockedIdentity)
  ) {
    return { outcome: 'conflict' };
  }
  return {
    outcome: 'ok',
    identity: lockedIdentity,
    memberIds: familyIds(lockedIdentity)
  };
}

async function revalidateFamily(
  tx: CrmTransaction,
  supplied: DataSubjectIdentityResolution
): Promise<Revalidated> {
  const seedIds = familyIds(supplied);
  const initialTopology = await readTopology(tx, seedIds, false);
  const initialIdentity = identityFromTopology(
    initialTopology,
    supplied.requestedSubjectId,
    supplied.correlationId
  );
  if (!initialIdentity) {
    if (
      !initialTopology.parties.some(
        (party) => party.id === supplied.requestedSubjectId
      )
    ) {
      return { outcome: 'not-found' };
    }
    return { outcome: 'conflict' };
  }
  const initialSources = await readSources(tx, seedIds, false);
  if (!initialSources.withinBound) return { outcome: 'conflict' };
  // Source rows are intentionally locked before parties, matching source
  // upserts and merge operations. The family/party lock is then reread.
  const lockedSeedSources = await readSources(tx, seedIds, true);
  if (!lockedSeedSources.withinBound) return { outcome: 'conflict' };
  const initialPartyQuery = tx
    .select({ id: crmParties.id })
    .from(crmParties)
    .where(inArray(crmParties.id, seedIds))
    .orderBy(asc(crmParties.id));
  await initialPartyQuery.for('update');
  const lockedTopology = await readTopology(tx, seedIds, true);
  const lockedIdentity = identityFromTopology(
    lockedTopology,
    supplied.requestedSubjectId,
    supplied.correlationId
  );
  if (!lockedIdentity) {
    if (
      !lockedTopology.parties.some(
        (party) => party.id === supplied.requestedSubjectId
      )
    ) {
      return { outcome: 'not-found' };
    }
    return { outcome: 'conflict' };
  }
  const lockedSources = await readSources(tx, familyIds(lockedIdentity), true);
  if (!lockedSources.withinBound) return { outcome: 'conflict' };
  if (
    !identityEqual(initialIdentity, lockedIdentity) ||
    sourceSignature(initialSources.rows) !==
      sourceSignature(lockedSources.rows) ||
    !identityEqual(supplied, lockedIdentity)
  ) {
    return { outcome: 'conflict' };
  }
  return {
    outcome: 'ok',
    identity: lockedIdentity,
    memberIds: familyIds(lockedIdentity)
  };
}

/**
 * Revalidate an erasure family together with every bounded relationship it
 * will remove. Relationship participants are discovered before any party is
 * locked, then all family and external parties lock in one ascending-id
 * statement. A changed envelope fails closed instead of acquiring a new
 * external party after the family lock.
 */
async function revalidateAnonymizationFamily(
  tx: CrmTransaction,
  supplied: DataSubjectIdentityResolution
): Promise<
  | { readonly outcome: 'ok'; readonly value: AnonymizationFamilyRevalidation }
  | Exclude<Revalidated, { readonly outcome: 'ok' }>
> {
  const seedIds = familyIds(supplied);
  const initialTopology = await readTopology(tx, seedIds, false);
  const initialIdentity = identityFromTopology(
    initialTopology,
    supplied.requestedSubjectId,
    supplied.correlationId
  );
  if (!initialIdentity) {
    if (
      !initialTopology.parties.some(
        (party) => party.id === supplied.requestedSubjectId
      )
    ) {
      return { outcome: 'not-found' };
    }
    return { outcome: 'conflict' };
  }
  const initialMemberIds = familyIds(initialIdentity);
  const initialSources = await readSources(tx, initialMemberIds, false);
  const discoveredRelationships = await readAnonymizationRelationshipEnvelope(
    tx,
    initialMemberIds,
    false
  );
  if (!initialSources.withinBound || discoveredRelationships === null) {
    return { outcome: 'conflict' };
  }
  const discoveredParticipantIds = anonymizationRelationshipParticipantIds(
    discoveredRelationships
  );
  const lockedIds = [
    ...new Set([...initialMemberIds, ...discoveredParticipantIds])
  ].sort(compareStable);

  // Source rows precede every party lock, matching CRM source upserts and
  // merges. The later source reread proves no source changed while waiting.
  const lockedSeedSources = await readSources(tx, initialMemberIds, true);
  if (!lockedSeedSources.withinBound) return { outcome: 'conflict' };
  const lockedPartyRows = (await tx
    .select({
      id: crmParties.id,
      state: crmParties.state,
      lockVersion: crmParties.lockVersion
    })
    .from(crmParties)
    .where(inArray(crmParties.id, lockedIds))
    .orderBy(asc(crmParties.id))
    .for('update')) as TopologyParty[];
  if (lockedPartyRows.length !== lockedIds.length)
    return { outcome: 'conflict' };
  const lockedParties = new Map(
    lockedPartyRows.map((party) => [party.id, party])
  );
  const lockedTopology = await readTopology(tx, seedIds, true);
  const lockedIdentity = identityFromTopology(
    lockedTopology,
    supplied.requestedSubjectId,
    supplied.correlationId
  );
  if (!lockedIdentity) {
    if (
      !lockedTopology.parties.some(
        (party) => party.id === supplied.requestedSubjectId
      )
    ) {
      return { outcome: 'not-found' };
    }
    return { outcome: 'conflict' };
  }
  const lockedMemberIds = familyIds(lockedIdentity);
  const lockedSources = await readSources(tx, lockedMemberIds, true);
  const lockedRelationships = await readAnonymizationRelationshipEnvelope(
    tx,
    lockedMemberIds,
    true
  );
  if (
    !lockedSources.withinBound ||
    lockedRelationships === null ||
    !identityEqual(supplied, lockedIdentity) ||
    !identityEqual(initialIdentity, lockedIdentity) ||
    sourceSignature(initialSources.rows) !==
      sourceSignature(lockedSources.rows) ||
    anonymizationRelationshipSignature(discoveredRelationships) !==
      anonymizationRelationshipSignature(lockedRelationships)
  ) {
    return { outcome: 'conflict' };
  }
  const lockedParticipantIds =
    anonymizationRelationshipParticipantIds(lockedRelationships);
  if (
    lockedParticipantIds.length !== discoveredParticipantIds.length ||
    lockedParticipantIds.some(
      (partyId, index) => partyId !== discoveredParticipantIds[index]
    ) ||
    lockedMemberIds.some((partyId) => !lockedParties.has(partyId))
  ) {
    return { outcome: 'conflict' };
  }
  const externalActiveSourceIds = anonymizationExternalActiveSourceIds(
    lockedRelationships,
    lockedMemberIds
  );
  if (
    externalActiveSourceIds.some(
      (partyId) => lockedParties.get(partyId)?.state !== 'active'
    )
  ) {
    return { outcome: 'conflict' };
  }
  return {
    outcome: 'ok',
    value: {
      identity: lockedIdentity,
      memberIds: lockedMemberIds,
      relationshipRows: lockedRelationships,
      lockedParties,
      externalActiveSourceIds
    }
  };
}

function evidence(
  identity: DataSubjectIdentityResolution
): Pick<
  DataSubjectExportResultV2,
  | 'canonicalSubjectId'
  | 'canonicalVersion'
  | 'familyCommitment'
  | 'correlationId'
> {
  return {
    canonicalSubjectId: identity.canonicalSubjectId,
    canonicalVersion: identity.canonicalVersion,
    familyCommitment: identity.familyCommitment,
    correlationId: identity.correlationId
  };
}

function result(
  identity: DataSubjectIdentityResolution,
  requestId: string,
  outcome: RetentionCompletionOutcome,
  blockerCodes: readonly RetentionBlockerCode[],
  records: readonly DataSubjectExportRecord[] = [],
  truncated = false
): DataSubjectExportResultV2 {
  return Object.freeze({
    participantId: 'crm',
    requestId,
    ...evidence(identity),
    records: Object.freeze([...records]),
    truncated,
    completed: outcome === 'completed',
    outcome,
    blockerCodes: Object.freeze([...blockerCodes])
  });
}

function inspection(
  identity: DataSubjectIdentityResolution,
  values: {
    readonly available: boolean;
    readonly subjectExists: boolean;
    readonly subjectVersion?: number;
    readonly restricted: boolean;
    readonly legalHold: boolean;
    readonly blockerCodes: readonly RetentionBlockerCode[];
  }
): DataSubjectInspectionV2 {
  return Object.freeze({
    participantId: 'crm',
    ...evidence(identity),
    ...values,
    blockerCodes: Object.freeze([...values.blockerCodes])
  });
}

function text(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_TEXT) {
    throw new CrmPrivacyExportBoundExceeded();
  }
  return value;
}

function dateText(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new CrmPrivacyExportBoundExceeded();
  }
  return value.toISOString();
}

type JsonField = string | number | boolean | null;

function fields(entries: readonly [string, JsonField | undefined][]): {
  readonly [key: string]: JsonField;
} {
  const output: Record<string, JsonField> = Object.create(null) as Record<
    string,
    JsonField
  >;
  for (const [key, value] of entries) {
    if (value !== undefined) output[key] = value;
  }
  return Object.freeze(output);
}

function rowsOverLimit(rows: readonly unknown[], maxRecords: number): boolean {
  return rows.length > maxRecords;
}

async function exportRows(
  tx: CrmTransaction,
  identity: DataSubjectIdentityResolution,
  requestId: string,
  maxRecords: number,
  maxBytes: number,
  memberIds: readonly string[]
): Promise<DataSubjectExportResultV2> {
  const partyRows = await tx
    .select({
      id: crmParties.id,
      kind: crmParties.kind,
      state: crmParties.state,
      preferredLocale: crmParties.preferredLocale,
      lockVersion: crmParties.lockVersion
    })
    .from(crmParties)
    .where(inArray(crmParties.id, memberIds))
    .orderBy(asc(crmParties.id))
    .for('update');
  const nameRows = await tx
    .select({
      id: crmPartyNames.id,
      partyId: crmPartyNames.partyId,
      purpose: crmPartyNames.purpose,
      givenName: crmPartyNames.givenName,
      familyName: crmPartyNames.familyName,
      organizationName: crmPartyNames.organizationName,
      displayName: crmPartyNames.displayName,
      locale: crmPartyNames.locale,
      preferred: crmPartyNames.preferred,
      sortOrder: crmPartyNames.sortOrder
    })
    .from(crmPartyNames)
    .where(inArray(crmPartyNames.partyId, memberIds))
    .orderBy(asc(crmPartyNames.partyId), asc(crmPartyNames.id))
    .limit(maxRecords + 1)
    .for('update');
  const contactRows = await tx
    .select({
      id: crmContactPoints.id,
      partyId: crmContactPoints.partyId,
      kind: crmContactPoints.kind,
      value: crmContactPoints.value,
      label: crmContactPoints.label,
      preferred: crmContactPoints.preferred,
      verifiedAt: crmContactPoints.verifiedAt
    })
    .from(crmContactPoints)
    .where(inArray(crmContactPoints.partyId, memberIds))
    .orderBy(asc(crmContactPoints.partyId), asc(crmContactPoints.id))
    .limit(maxRecords + 1)
    .for('update');
  const addressRows = await tx
    .select({
      link: {
        id: crmPartyAddresses.id,
        partyId: crmPartyAddresses.partyId,
        role: crmPartyAddresses.role,
        label: crmPartyAddresses.label,
        preferred: crmPartyAddresses.preferred,
        sortOrder: crmPartyAddresses.sortOrder
      },
      address: {
        line1: crmAddresses.line1,
        line2: crmAddresses.line2,
        locality: crmAddresses.locality,
        region: crmAddresses.region,
        postalCode: crmAddresses.postalCode,
        countryCode: crmAddresses.countryCode
      }
    })
    .from(crmPartyAddresses)
    .innerJoin(crmAddresses, eq(crmAddresses.id, crmPartyAddresses.addressId))
    .where(inArray(crmPartyAddresses.partyId, memberIds))
    .orderBy(asc(crmPartyAddresses.partyId), asc(crmPartyAddresses.id))
    .limit(maxRecords + 1)
    .for('update');
  const interactionRows = await tx
    .select({
      id: crmInteractions.id,
      partyId: crmInteractions.partyId,
      kind: crmInteractions.kind,
      occurredAt: crmInteractions.occurredAt,
      title: crmInteractions.title,
      body: crmInteractions.body,
      locale: crmInteractions.locale,
      sensitivity: crmInteractions.sensitivity
    })
    .from(crmInteractions)
    .where(inArray(crmInteractions.partyId, memberIds))
    .orderBy(
      asc(crmInteractions.partyId),
      asc(crmInteractions.occurredAt),
      asc(crmInteractions.id)
    )
    .limit(maxRecords + 1)
    .for('update');

  if (
    rowsOverLimit(partyRows, maxRecords) ||
    rowsOverLimit(nameRows, maxRecords) ||
    rowsOverLimit(contactRows, maxRecords) ||
    rowsOverLimit(addressRows, maxRecords) ||
    rowsOverLimit(interactionRows, maxRecords)
  ) {
    return result(identity, requestId, 'pending', ['validation'], [], true);
  }

  try {
    const records: DataSubjectExportRecord[] = [];
    for (const row of partyRows) {
      records.push({
        recordType: 'crm.party',
        recordId: text(row.id),
        fields: fields([
          ['kind', text(row.kind)],
          ['state', text(row.state)],
          [
            'preferredLocale',
            row.preferredLocale === null ? undefined : text(row.preferredLocale)
          ],
          ['version', row.lockVersion]
        ])
      });
    }
    for (const row of nameRows) {
      records.push({
        recordType: 'crm.name',
        recordId: text(row.id),
        fields: fields([
          ['partyId', text(row.partyId)],
          ['purpose', text(row.purpose)],
          ['given', row.givenName === null ? undefined : text(row.givenName)],
          [
            'family',
            row.familyName === null ? undefined : text(row.familyName)
          ],
          [
            'organization',
            row.organizationName === null
              ? undefined
              : text(row.organizationName)
          ],
          [
            'display',
            row.displayName === null ? undefined : text(row.displayName)
          ],
          ['locale', row.locale === null ? undefined : text(row.locale)],
          ['preferred', Boolean(row.preferred)],
          ['sortOrder', row.sortOrder]
        ])
      });
    }
    for (const row of contactRows) {
      records.push({
        recordType: 'crm.contact',
        recordId: text(row.id),
        fields: fields([
          ['partyId', text(row.partyId)],
          ['kind', text(row.kind)],
          ['value', text(row.value)],
          ['label', row.label === null ? undefined : text(row.label)],
          ['preferred', Boolean(row.preferred)],
          ['verified', row.verifiedAt === null ? false : true]
        ])
      });
    }
    for (const row of addressRows) {
      records.push({
        recordType: 'crm.address',
        recordId: text(row.link.id),
        fields: fields([
          ['partyId', text(row.link.partyId)],
          ['role', text(row.link.role)],
          ['label', row.link.label === null ? undefined : text(row.link.label)],
          ['preferred', Boolean(row.link.preferred)],
          ['sortOrder', row.link.sortOrder],
          ['line1', text(row.address.line1)],
          [
            'line2',
            row.address.line2 === null ? undefined : text(row.address.line2)
          ],
          [
            'locality',
            row.address.locality === null
              ? undefined
              : text(row.address.locality)
          ],
          [
            'region',
            row.address.region === null ? undefined : text(row.address.region)
          ],
          [
            'postalCode',
            row.address.postalCode === null
              ? undefined
              : text(row.address.postalCode)
          ],
          ['countryCode', text(row.address.countryCode)]
        ])
      });
    }
    for (const row of interactionRows) {
      records.push({
        recordType: 'crm.interaction',
        recordId: text(row.id),
        fields: fields([
          ['partyId', text(row.partyId)],
          ['kind', text(row.kind)],
          ['occurredAt', dateText(row.occurredAt)],
          ['title', text(row.title)],
          ['body', text(row.body)],
          ['locale', row.locale === null ? undefined : text(row.locale)],
          ['sensitivity', text(row.sensitivity)]
        ])
      });
    }
    if (
      records.length > maxRecords ||
      records.length > privateDomainBounds.exportRecords
    ) {
      return result(identity, requestId, 'pending', ['validation'], [], true);
    }
    const bytes = new TextEncoder().encode(JSON.stringify(records)).byteLength;
    if (bytes > maxBytes || bytes > privateDomainBounds.exportMaxBytes) {
      return result(identity, requestId, 'pending', ['validation'], [], true);
    }
    return result(identity, requestId, 'completed', [], records, false);
  } catch (error) {
    if (error instanceof CrmPrivacyExportBoundExceeded) {
      return result(identity, requestId, 'blocked', ['validation'], [], true);
    }
    throw error;
  }
}

async function insertCompletedExportAction(
  tx: CrmTransaction,
  request: CrmPrivacyExportRequest,
  identity: DataSubjectIdentityResolution,
  requestHash: string,
  actorId: string,
  auditCorrelationId: string,
  createdAt: Date,
  idFactory: { next(): string }
): Promise<void> {
  await tx.insert(crmPartyPrivacyActions).values({
    id: idFactory.next(),
    partyId: identity.canonicalSubjectId,
    operation: 'export',
    requestId: request.requestId,
    requestHash,
    familyCommitment: identity.familyCommitment,
    subjectVersion: identity.canonicalVersion,
    outcome: 'completed',
    actorId,
    auditCorrelationId,
    createdAt
  });
}

function actionEvidence(
  identity: DataSubjectIdentityResolution,
  requestId: string,
  operation: CrmPrivacyActionOperation,
  outcome: RetentionCompletionOutcome,
  blockerCodes: readonly RetentionBlockerCode[]
): DataSubjectActionEvidenceV2 {
  return Object.freeze({
    participantId: 'crm',
    requestId,
    operation,
    ...evidence(identity),
    completed: outcome === 'completed',
    outcome,
    blockerCodes: Object.freeze([...blockerCodes])
  });
}

function actionConflict(
  identity: DataSubjectIdentityResolution,
  requestId: string,
  operation: CrmPrivacyActionOperation,
  outcome: 'blocked' | 'not-found' | 'unavailable',
  blockerCodes: readonly RetentionBlockerCode[]
): DataSubjectActionEvidenceV2 {
  return actionEvidence(identity, requestId, operation, outcome, blockerCodes);
}

function actionMatches(
  row: CrmPrivacyActionRow,
  request: CrmPrivacyActionRequest,
  operation: CrmPrivacyActionOperation,
  requestHash: string,
  audit: CrmPrivacyAuditContext
): boolean {
  return (
    row.operation === operation &&
    row.requestId === request.requestId &&
    row.requestHash === requestHash &&
    row.partyId === request.identityResolution.canonicalSubjectId &&
    row.subjectVersion === request.identityResolution.canonicalVersion &&
    row.familyCommitment === request.identityResolution.familyCommitment &&
    row.actorId === audit.actorId &&
    row.auditCorrelationId === audit.auditCorrelationId &&
    row.outcome === 'completed'
  );
}

function rectificationActionMatches(
  row: CrmPrivacyActionRow,
  request: CrmPrivacyRectificationRequest,
  requestHash: string,
  audit: CrmPrivacyAuditContext,
  fieldCodes: CrmPrivacyRectificationActionFields
): boolean {
  return (
    row.operation === 'rectify' &&
    row.requestId === request.requestId &&
    row.requestHash === requestHash &&
    row.partyId === request.identityResolution.canonicalSubjectId &&
    row.subjectVersion === request.identityResolution.canonicalVersion &&
    row.familyCommitment === request.identityResolution.familyCommitment &&
    row.actorId === audit.actorId &&
    row.auditCorrelationId === audit.auditCorrelationId &&
    row.outcome === 'completed' &&
    fieldCodes.length === 1 &&
    fieldCodes[0] === CRM_PREFERRED_LOCALE_FIELD
  );
}

async function readExistingAction(
  tx: CrmTransaction,
  request: CrmPrivacyActionRequest
): Promise<CrmPrivacyActionRow | undefined> {
  const rows = await tx
    .select({
      id: crmPartyPrivacyActions.id,
      partyId: crmPartyPrivacyActions.partyId,
      operation: crmPartyPrivacyActions.operation,
      requestId: crmPartyPrivacyActions.requestId,
      requestHash: crmPartyPrivacyActions.requestHash,
      familyCommitment: crmPartyPrivacyActions.familyCommitment,
      subjectVersion: crmPartyPrivacyActions.subjectVersion,
      outcome: crmPartyPrivacyActions.outcome,
      actorId: crmPartyPrivacyActions.actorId,
      auditCorrelationId: crmPartyPrivacyActions.auditCorrelationId
    })
    .from(crmPartyPrivacyActions)
    .where(eq(crmPartyPrivacyActions.requestId, request.requestId))
    .limit(1)
    .for('update');
  return rows[0] as CrmPrivacyActionRow | undefined;
}

async function readExistingReviewId(
  tx: CrmTransaction,
  requestId: string
): Promise<string | undefined> {
  const rows = await tx
    .select({ id: crmPartyPrivacyOperationReviews.id })
    .from(crmPartyPrivacyOperationReviews)
    .where(eq(crmPartyPrivacyOperationReviews.requestId, requestId))
    .limit(1)
    .for('update');
  return rows[0]?.id;
}

async function insertCompletedAction(
  tx: CrmTransaction,
  request: CrmPrivacyActionRequest,
  operation: CrmPrivacyActionOperation,
  identity: DataSubjectIdentityResolution,
  requestHash: string,
  audit: CrmPrivacyAuditContext,
  createdAt: Date,
  idFactory: { next(): string }
): Promise<void> {
  await tx.insert(crmPartyPrivacyActions).values({
    id: idFactory.next(),
    partyId: identity.canonicalSubjectId,
    operation,
    requestId: request.requestId,
    requestHash,
    familyCommitment: identity.familyCommitment,
    subjectVersion: identity.canonicalVersion,
    outcome: 'completed',
    actorId: audit.actorId,
    auditCorrelationId: audit.auditCorrelationId,
    createdAt
  });
}

async function insertCompletedRectificationAction(
  tx: CrmTransaction,
  request: CrmPrivacyRectificationRequest,
  identity: DataSubjectIdentityResolution,
  requestHash: string,
  audit: CrmPrivacyAuditContext,
  createdAt: Date,
  idFactory: { next(): string }
): Promise<void> {
  const actionId = idFactory.next();
  await tx.insert(crmPartyPrivacyActions).values({
    id: actionId,
    partyId: identity.canonicalSubjectId,
    operation: 'rectify',
    requestId: request.requestId,
    requestHash,
    familyCommitment: identity.familyCommitment,
    subjectVersion: identity.canonicalVersion,
    outcome: 'completed',
    actorId: audit.actorId,
    auditCorrelationId: audit.auditCorrelationId,
    createdAt
  });
  await tx.insert(crmPartyPrivacyActionFields).values({
    actionId,
    position: 0,
    fieldCode: CRM_PREFERRED_LOCALE_FIELD
  });
}

async function mutateOnce(
  database: CrmDatabase,
  request: CrmPrivacyActionRequest,
  audit: CrmPrivacyAuditContext,
  operation: CrmPrivacyActionOperation,
  hashProvider: CrmPrivacyHashProvider,
  idFactory: { next(): string },
  clock: CrmClock
): Promise<DataSubjectActionEvidenceV2> {
  const current = clock.now();
  if (!(current instanceof Date) || !Number.isFinite(current.getTime())) {
    throw new Error('CRM privacy clock is invalid.');
  }
  return database.transaction(async (tx) => {
    const requestHash = hashProvider.hash(
      canonicalCrmPrivacyActionRequest(operation, request)
    );
    if (!isSha256(requestHash)) {
      return actionConflict(
        request.identityResolution,
        request.requestId,
        operation,
        'blocked',
        ['conflict']
      );
    }
    const existing = await readExistingAction(tx, request);
    if (existing) {
      return actionMatches(existing, request, operation, requestHash, audit)
        ? actionEvidence(
            request.identityResolution,
            request.requestId,
            operation,
            'completed',
            []
          )
        : actionConflict(
            request.identityResolution,
            request.requestId,
            operation,
            'blocked',
            ['conflict']
          );
    }
    if (await readExistingReviewId(tx, request.requestId)) {
      return actionConflict(
        request.identityResolution,
        request.requestId,
        operation,
        'blocked',
        ['conflict']
      );
    }

    const revalidated = await revalidateFamily(tx, request.identityResolution);
    if (revalidated.outcome === 'not-found') {
      return actionConflict(
        request.identityResolution,
        request.requestId,
        operation,
        'not-found',
        ['subject-not-found']
      );
    }
    if (revalidated.outcome !== 'ok') {
      return actionConflict(
        request.identityResolution,
        request.requestId,
        operation,
        'blocked',
        ['conflict']
      );
    }
    const identity = revalidated.identity;
    if (identity.canonicalState === 'anonymized') {
      return actionConflict(identity, request.requestId, operation, 'blocked', [
        'conflict'
      ]);
    }

    if (operation === 'restrict' && identity.canonicalState === 'active') {
      const updated = await tx
        .update(crmParties)
        .set({
          state: 'restricted',
          lockVersion: identity.canonicalVersion + 1,
          updatedAt: current
        })
        .where(
          and(
            eq(crmParties.id, identity.canonicalSubjectId),
            eq(crmParties.state, 'active'),
            eq(crmParties.lockVersion, identity.canonicalVersion)
          )
        );
      if (affectedRowCount(updated) !== 1) {
        return actionConflict(
          identity,
          request.requestId,
          operation,
          'blocked',
          ['conflict']
        );
      }
    }

    if (
      operation === 'place-legal-hold' ||
      operation === 'release-legal-hold'
    ) {
      const holdRows = await tx
        .select({
          active: crmPartyLegalHoldState.active,
          lockVersion: crmPartyLegalHoldState.lockVersion
        })
        .from(crmPartyLegalHoldState)
        .where(eq(crmPartyLegalHoldState.partyId, identity.canonicalSubjectId))
        .limit(1)
        .for('update');
      const hold = holdRows[0];
      if (operation === 'place-legal-hold') {
        if (!hold) {
          await tx.insert(crmPartyLegalHoldState).values({
            partyId: identity.canonicalSubjectId,
            active: true,
            lockVersion: 1,
            placedAt: current,
            placedBy: audit.actorId,
            placedAuditCorrelationId: audit.auditCorrelationId,
            releasedAt: null,
            releasedBy: null,
            releasedAuditCorrelationId: null,
            createdAt: current,
            updatedAt: current
          });
        } else if (!hold.active) {
          const updated = await tx
            .update(crmPartyLegalHoldState)
            .set({
              active: true,
              lockVersion: hold.lockVersion + 1,
              placedAt: current,
              placedBy: audit.actorId,
              placedAuditCorrelationId: audit.auditCorrelationId,
              releasedAt: null,
              releasedBy: null,
              releasedAuditCorrelationId: null,
              updatedAt: current
            })
            .where(
              and(
                eq(crmPartyLegalHoldState.partyId, identity.canonicalSubjectId),
                eq(crmPartyLegalHoldState.lockVersion, hold.lockVersion),
                eq(crmPartyLegalHoldState.active, false)
              )
            );
          if (affectedRowCount(updated) !== 1) {
            return actionConflict(
              identity,
              request.requestId,
              operation,
              'blocked',
              ['conflict']
            );
          }
        }
      } else if (hold?.active) {
        const updated = await tx
          .update(crmPartyLegalHoldState)
          .set({
            active: false,
            lockVersion: hold.lockVersion + 1,
            releasedAt: current,
            releasedBy: audit.actorId,
            releasedAuditCorrelationId: audit.auditCorrelationId,
            updatedAt: current
          })
          .where(
            and(
              eq(crmPartyLegalHoldState.partyId, identity.canonicalSubjectId),
              eq(crmPartyLegalHoldState.lockVersion, hold.lockVersion),
              eq(crmPartyLegalHoldState.active, true)
            )
          );
        if (affectedRowCount(updated) !== 1) {
          return actionConflict(
            identity,
            request.requestId,
            operation,
            'blocked',
            ['conflict']
          );
        }
      }
    }

    await insertCompletedAction(
      tx,
      request,
      operation,
      identity,
      requestHash,
      audit,
      current,
      idFactory
    );
    return actionEvidence(
      identity,
      request.requestId,
      operation,
      'completed',
      []
    );
  });
}

async function rectifyOnce(
  database: CrmDatabase,
  request: CrmPrivacyRectificationRequest,
  audit: CrmPrivacyAuditContext,
  fingerprintProtector: CrmPrivacyRectificationFingerprintProtector,
  idFactory: { next(): string },
  clock: CrmClock
): Promise<DataSubjectRectificationActionEvidenceV2> {
  const current = clock.now();
  if (!(current instanceof Date) || !Number.isFinite(current.getTime())) {
    throw new Error('CRM privacy clock is invalid.');
  }
  if (
    !Array.isArray(request.fields) ||
    (request.expectedCanonicalVersion !== undefined &&
      (!Number.isSafeInteger(request.expectedCanonicalVersion) ||
        request.expectedCanonicalVersion < 1 ||
        request.expectedCanonicalVersion !==
          request.identityResolution.canonicalVersion))
  ) {
    return rectificationConflict(
      request.identityResolution,
      request.requestId,
      'blocked',
      ['validation']
    );
  }
  const locale = rectificationLocale(request);
  if (locale === null) {
    return rectificationConflict(
      request.identityResolution,
      request.requestId,
      'blocked',
      ['validation']
    );
  }
  const requestHash = await fingerprintProtector.protect(
    canonicalCrmPrivacyRectificationRequest(request)
  );
  if (!isSha256(requestHash)) {
    return rectificationConflict(
      request.identityResolution,
      request.requestId,
      'blocked',
      ['conflict']
    );
  }
  return database.transaction(async (tx) => {
    const existing = await readExistingAction(tx, request);
    if (existing) {
      const fieldRows = await tx
        .select({ fieldCode: crmPartyPrivacyActionFields.fieldCode })
        .from(crmPartyPrivacyActionFields)
        .where(eq(crmPartyPrivacyActionFields.actionId, existing.id))
        .orderBy(asc(crmPartyPrivacyActionFields.position));
      const fieldCodes = fieldRows.map((row) => row.fieldCode);
      return rectificationActionMatches(
        existing,
        request,
        requestHash,
        audit,
        fieldCodes
      )
        ? rectificationEvidence(
            request.identityResolution,
            request.requestId,
            'completed',
            [],
            fieldCodes
          )
        : rectificationConflict(
            request.identityResolution,
            request.requestId,
            'blocked',
            ['conflict']
          );
    }

    // Export reviews and completed actions share the public request-id
    // namespace. A pending review is therefore also a collision, even though
    // it is stored in its own table for the reviewed export flow.
    if (await readExistingReviewId(tx, request.requestId)) {
      return rectificationConflict(
        request.identityResolution,
        request.requestId,
        'blocked',
        ['conflict']
      );
    }

    const revalidated = await revalidateFamily(tx, request.identityResolution);
    if (revalidated.outcome === 'not-found') {
      return rectificationConflict(
        request.identityResolution,
        request.requestId,
        'not-found',
        ['subject-not-found']
      );
    }
    if (revalidated.outcome !== 'ok') {
      return rectificationConflict(
        request.identityResolution,
        request.requestId,
        'blocked',
        ['conflict']
      );
    }
    const identity = revalidated.identity;
    if (identity.canonicalState !== 'active') {
      return rectificationConflict(identity, request.requestId, 'blocked', [
        'conflict'
      ]);
    }

    const locales = await tx
      .select({ code: siteLocales.code })
      .from(siteLocales)
      .where(
        and(eq(siteLocales.code, locale), eq(siteLocales.status, 'active'))
      )
      .limit(1)
      .for('update');
    if (!locales[0]) {
      return rectificationConflict(identity, request.requestId, 'blocked', [
        'validation'
      ]);
    }

    const updated = await tx
      .update(crmParties)
      .set({
        preferredLocale: locale,
        lockVersion: identity.canonicalVersion + 1,
        updatedAt: current
      })
      .where(
        and(
          eq(crmParties.id, identity.canonicalSubjectId),
          eq(crmParties.state, 'active'),
          eq(crmParties.lockVersion, identity.canonicalVersion)
        )
      );
    if (affectedRowCount(updated) !== 1) {
      return rectificationConflict(identity, request.requestId, 'blocked', [
        'conflict'
      ]);
    }

    await insertCompletedRectificationAction(
      tx,
      request,
      identity,
      requestHash,
      audit,
      current,
      idFactory
    );
    return rectificationEvidence(
      identity,
      request.requestId,
      'completed',
      [],
      [CRM_PREFERRED_LOCALE_FIELD]
    );
  });
}

type AnonymizationReviewRow = {
  readonly id: string;
  readonly operation: string;
  readonly tokenHash: string;
  readonly requestId: string;
  readonly requestHash: string;
  readonly partyId: string;
  readonly subjectVersion: number;
  readonly familyCommitment: string;
  readonly actorId: string;
  readonly auditCorrelationId: string;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
};

async function readAnonymizationReviewByToken(
  tx: CrmTransaction,
  tokenHash: string
): Promise<AnonymizationReviewRow | undefined> {
  const rows = await tx
    .select({
      id: crmPartyPrivacyOperationReviews.id,
      operation: crmPartyPrivacyOperationReviews.operation,
      tokenHash: crmPartyPrivacyOperationReviews.tokenHash,
      requestId: crmPartyPrivacyOperationReviews.requestId,
      requestHash: crmPartyPrivacyOperationReviews.requestHash,
      partyId: crmPartyPrivacyOperationReviews.partyId,
      subjectVersion: crmPartyPrivacyOperationReviews.subjectVersion,
      familyCommitment: crmPartyPrivacyOperationReviews.familyCommitment,
      actorId: crmPartyPrivacyOperationReviews.actorId,
      auditCorrelationId: crmPartyPrivacyOperationReviews.auditCorrelationId,
      expiresAt: crmPartyPrivacyOperationReviews.expiresAt,
      consumedAt: crmPartyPrivacyOperationReviews.consumedAt
    })
    .from(crmPartyPrivacyOperationReviews)
    .where(eq(crmPartyPrivacyOperationReviews.tokenHash, tokenHash))
    .limit(1)
    .for('update');
  return rows[0] as AnonymizationReviewRow | undefined;
}

function anonymizationReviewMatches(
  review: AnonymizationReviewRow | undefined,
  request: CrmPrivacyAnonymizationRequest,
  requestHash: string,
  tokenHash: string,
  audit: CrmPrivacyAuditContext,
  now: Date,
  consumed: boolean
): boolean {
  if (
    !review ||
    review.operation !== CRM_PRIVACY_ANONYMIZATION_OPERATION ||
    review.tokenHash !== tokenHash ||
    review.requestId !== request.requestId ||
    review.requestHash !== requestHash ||
    review.partyId !== request.identityResolution.canonicalSubjectId ||
    review.subjectVersion !== request.identityResolution.canonicalVersion ||
    review.familyCommitment !== request.identityResolution.familyCommitment ||
    review.actorId !== audit.actorId ||
    review.auditCorrelationId !== audit.auditCorrelationId ||
    !(review.expiresAt instanceof Date) ||
    !(review.consumedAt === null || review.consumedAt instanceof Date)
  )
    return false;
  if (consumed) {
    return (
      review.consumedAt !== null &&
      review.consumedAt.getTime() <= review.expiresAt.getTime()
    );
  }
  return (
    review.consumedAt === null && review.expiresAt.getTime() > now.getTime()
  );
}

async function activeFamilyHold(
  tx: CrmTransaction,
  memberIds: readonly string[]
): Promise<boolean> {
  const rows = await tx
    .select({
      partyId: crmPartyLegalHoldState.partyId,
      active: crmPartyLegalHoldState.active
    })
    .from(crmPartyLegalHoldState)
    .where(
      inArray(
        crmPartyLegalHoldState.partyId,
        [...memberIds].sort(compareStable)
      )
    )
    .orderBy(asc(crmPartyLegalHoldState.partyId))
    .for('update');
  return rows.some((row) => Boolean(row.active));
}

async function deleteAnonymizedFamilyRows(
  tx: CrmTransaction,
  memberIds: readonly string[],
  relationshipRows: readonly AnonymizationRelationshipRow[]
): Promise<void> {
  const ids = [...new Set(memberIds)].sort(compareStable);

  if (relationshipRows.length > 0) {
    await tx.delete(crmPartyRelationships).where(
      inArray(
        crmPartyRelationships.id,
        relationshipRows.map((row) => row.id)
      )
    );
  }

  const tagRows = await tx
    .select({
      partyId: crmPartyTags.partyId,
      tagId: crmPartyTags.tagId
    })
    .from(crmPartyTags)
    .where(inArray(crmPartyTags.partyId, ids))
    .orderBy(asc(crmPartyTags.partyId), asc(crmPartyTags.tagId))
    .for('update');
  if (tagRows.length > 0) {
    for (const row of tagRows) {
      await tx
        .delete(crmPartyTags)
        .where(
          and(
            eq(crmPartyTags.partyId, row.partyId),
            eq(crmPartyTags.tagId, row.tagId)
          )
        );
    }
  }

  const interactionRows = await tx
    .select({ id: crmInteractions.id })
    .from(crmInteractions)
    .where(inArray(crmInteractions.partyId, ids))
    .orderBy(asc(crmInteractions.id))
    .for('update');
  const originRows = await tx
    .select({ id: crmInteractions.id })
    .from(crmInteractions)
    .where(
      and(
        inArray(crmInteractions.originPartyId, ids),
        notInArray(crmInteractions.partyId, ids)
      )
    )
    .orderBy(asc(crmInteractions.id))
    .for('update');
  if (originRows.length > 0) {
    await tx
      .update(crmInteractions)
      .set({ originPartyId: null })
      .where(
        inArray(
          crmInteractions.id,
          originRows.map((row) => row.id)
        )
      );
  }
  if (interactionRows.length > 0) {
    await tx.delete(crmInteractions).where(
      inArray(
        crmInteractions.id,
        interactionRows.map((row) => row.id)
      )
    );
  }

  const addressLinks = await tx
    .select({
      id: crmPartyAddresses.id,
      addressId: crmPartyAddresses.addressId
    })
    .from(crmPartyAddresses)
    .where(inArray(crmPartyAddresses.partyId, ids))
    .orderBy(asc(crmPartyAddresses.addressId), asc(crmPartyAddresses.id))
    .for('update');
  const addressIds = [
    ...new Set(addressLinks.map((row) => row.addressId))
  ].sort(compareStable);
  if (addressIds.length > 0) {
    await tx
      .select({ id: crmAddresses.id })
      .from(crmAddresses)
      .where(inArray(crmAddresses.id, addressIds))
      .orderBy(asc(crmAddresses.id))
      .for('update');
  }
  if (addressLinks.length > 0) {
    await tx.delete(crmPartyAddresses).where(
      inArray(
        crmPartyAddresses.id,
        addressLinks.map((row) => row.id)
      )
    );
  }
  for (const addressId of addressIds) {
    const remaining = await tx
      .select({ id: crmPartyAddresses.id })
      .from(crmPartyAddresses)
      .where(eq(crmPartyAddresses.addressId, addressId))
      .orderBy(asc(crmPartyAddresses.id))
      .limit(1)
      .for('update');
    if (remaining.length === 0) {
      await tx.delete(crmAddresses).where(eq(crmAddresses.id, addressId));
    }
  }

  const names = await tx
    .select({ id: crmPartyNames.id })
    .from(crmPartyNames)
    .where(inArray(crmPartyNames.partyId, ids))
    .orderBy(asc(crmPartyNames.partyId), asc(crmPartyNames.id))
    .for('update');
  if (names.length > 0) {
    await tx.delete(crmPartyNames).where(
      inArray(
        crmPartyNames.id,
        names.map((row) => row.id)
      )
    );
  }
  const contacts = await tx
    .select({ id: crmContactPoints.id })
    .from(crmContactPoints)
    .where(inArray(crmContactPoints.partyId, ids))
    .orderBy(asc(crmContactPoints.partyId), asc(crmContactPoints.id))
    .for('update');
  if (contacts.length > 0) {
    await tx.delete(crmContactPoints).where(
      inArray(
        crmContactPoints.id,
        contacts.map((row) => row.id)
      )
    );
  }
  const sources = await tx
    .select({ id: crmPartySources.id })
    .from(crmPartySources)
    .where(inArray(crmPartySources.partyId, ids))
    .orderBy(asc(crmPartySources.partyId), asc(crmPartySources.id))
    .for('update');
  if (sources.length > 0) {
    await tx.delete(crmPartySources).where(
      inArray(
        crmPartySources.id,
        sources.map((row) => row.id)
      )
    );
  }
}

async function anonymizeOnce(
  database: CrmDatabase,
  request: CrmPrivacyAnonymizationRequest,
  audit: CrmPrivacyAuditContext,
  reviewToken: string,
  hashProvider: CrmPrivacyHashProvider,
  idFactory: { next(): string },
  clock: CrmClock
): Promise<DataSubjectActionEvidenceV2> {
  const current = clock.now();
  if (
    !(current instanceof Date) ||
    !Number.isFinite(current.getTime()) ||
    request.retainEvidence !== true ||
    (request.expectedCanonicalVersion !== undefined &&
      (request.expectedCanonicalVersion !==
        request.identityResolution.canonicalVersion ||
        !Number.isSafeInteger(request.expectedCanonicalVersion) ||
        request.expectedCanonicalVersion < 1)) ||
    !isReviewToken(reviewToken)
  ) {
    return actionConflict(
      request.identityResolution,
      request.requestId,
      'anonymize',
      'blocked',
      ['validation']
    );
  }
  const requestHash = hashProvider.hash(
    canonicalCrmPrivacyAnonymizationRequest(request)
  );
  const tokenHash = hashProvider.hash(reviewToken);
  if (!isSha256(requestHash) || !isSha256(tokenHash)) {
    return actionConflict(
      request.identityResolution,
      request.requestId,
      'anonymize',
      'blocked',
      ['conflict']
    );
  }
  return database.transaction(async (tx) => {
    // A valid carrier is not enough: first lock and validate the persisted,
    // operation-specific review evidence. Random tokens therefore never
    // inspect or mutate the action ledger.
    const review = await readAnonymizationReviewByToken(tx, tokenHash);
    if (!review) {
      return actionConflict(
        request.identityResolution,
        request.requestId,
        'anonymize',
        'blocked',
        ['conflict']
      );
    }
    const existing = await readExistingAction(tx, request);
    if (existing) {
      return anonymizationReviewMatches(
        review,
        request,
        requestHash,
        tokenHash,
        audit,
        current,
        true
      ) && actionMatches(existing, request, 'anonymize', requestHash, audit)
        ? actionEvidence(
            request.identityResolution,
            request.requestId,
            'anonymize',
            'completed',
            []
          )
        : actionConflict(
            request.identityResolution,
            request.requestId,
            'anonymize',
            'blocked',
            ['conflict']
          );
    }
    if (
      !anonymizationReviewMatches(
        review,
        request,
        requestHash,
        tokenHash,
        audit,
        current,
        false
      )
    ) {
      return actionConflict(
        request.identityResolution,
        request.requestId,
        'anonymize',
        'blocked',
        ['conflict']
      );
    }
    const revalidated = await revalidateAnonymizationFamily(
      tx,
      request.identityResolution
    );
    if (revalidated.outcome === 'not-found') {
      return actionConflict(
        request.identityResolution,
        request.requestId,
        'anonymize',
        'not-found',
        ['subject-not-found']
      );
    }
    if (revalidated.outcome !== 'ok') {
      return actionConflict(
        request.identityResolution,
        request.requestId,
        'anonymize',
        'blocked',
        ['conflict']
      );
    }
    const {
      identity,
      memberIds,
      relationshipRows,
      lockedParties,
      externalActiveSourceIds
    } = revalidated.value;
    if (
      identity.canonicalState !== 'restricted' ||
      identity.canonicalSubjectId !== review.partyId ||
      identity.canonicalVersion !== review.subjectVersion ||
      identity.familyCommitment !== review.familyCommitment ||
      (await activeFamilyHold(tx, memberIds))
    ) {
      return actionConflict(
        identity,
        request.requestId,
        'anonymize',
        'blocked',
        ['conflict']
      );
    }

    await deleteAnonymizedFamilyRows(tx, memberIds, relationshipRows);
    for (const predecessorId of memberIds.filter(
      (id) => id !== identity.canonicalSubjectId
    )) {
      const predecessor = lockedParties.get(predecessorId);
      if (!predecessor || predecessor.state !== 'merged') {
        throw new CrmPrivacyTopologyConflict();
      }
      const updatedPredecessor = await tx
        .update(crmParties)
        .set({
          preferredLocale: null,
          lockVersion: predecessor.lockVersion + 1,
          updatedAt: current
        })
        .where(
          and(
            eq(crmParties.id, predecessorId),
            eq(crmParties.state, 'merged'),
            eq(crmParties.lockVersion, predecessor.lockVersion)
          )
        );
      if (affectedRowCount(updatedPredecessor) !== 1) {
        throw new CrmPrivacyTopologyConflict();
      }
    }
    for (const sourcePartyId of externalActiveSourceIds) {
      const source = lockedParties.get(sourcePartyId);
      if (!source || source.state !== 'active') {
        throw new CrmPrivacyTopologyConflict();
      }
      const updatedSource = await tx
        .update(crmParties)
        .set({ lockVersion: source.lockVersion + 1, updatedAt: current })
        .where(
          and(
            eq(crmParties.id, sourcePartyId),
            eq(crmParties.state, 'active'),
            eq(crmParties.lockVersion, source.lockVersion)
          )
        );
      if (affectedRowCount(updatedSource) !== 1) {
        throw new CrmPrivacyTopologyConflict();
      }
    }
    const updated = await tx
      .update(crmParties)
      .set({
        state: 'anonymized',
        preferredLocale: null,
        lockVersion: identity.canonicalVersion + 1,
        updatedAt: current
      })
      .where(
        and(
          eq(crmParties.id, identity.canonicalSubjectId),
          eq(crmParties.state, 'restricted'),
          eq(crmParties.lockVersion, identity.canonicalVersion)
        )
      );
    if (affectedRowCount(updated) !== 1) {
      // Deletion has already started. Returning a normal conflict from this
      // transaction callback would commit the partial erase, so force the
      // bounded retry wrapper to roll the whole transaction back.
      throw new CrmPrivacyTopologyConflict();
    }
    await insertCompletedAction(
      tx,
      request,
      'anonymize',
      identity,
      requestHash,
      audit,
      current,
      idFactory
    );
    const consumed = await tx
      .update(crmPartyPrivacyOperationReviews)
      .set({ consumedAt: current })
      .where(
        and(
          eq(crmPartyPrivacyOperationReviews.id, review.id),
          isNull(crmPartyPrivacyOperationReviews.consumedAt)
        )
      );
    if (affectedRowCount(consumed) !== 1) {
      // Action evidence and review consumption are one atomic terminal step.
      // Never commit an anonymized family with a reusable review receipt.
      throw new CrmPrivacyTopologyConflict();
    }
    return actionEvidence(
      identity,
      request.requestId,
      'anonymize',
      'completed',
      []
    );
  });
}

function mapReviewFailure(
  identity: DataSubjectIdentityResolution,
  requestId: string,
  outcome: 'not-found' | 'conflict' | 'unavailable'
): DataSubjectExportResultV2 {
  if (outcome === 'not-found')
    return result(identity, requestId, 'not-found', ['subject-not-found']);
  if (outcome === 'unavailable')
    return result(identity, requestId, 'unavailable', [
      'participant-unavailable'
    ]);
  return result(identity, requestId, 'blocked', ['conflict']);
}

async function inspectOnce(
  database: CrmDatabase,
  identity: DataSubjectIdentityResolution
): Promise<DataSubjectInspectionV2> {
  return database.transaction(async (tx) => {
    const revalidated = await revalidateTopologyFamily(tx, identity);
    if (revalidated.outcome === 'not-found') {
      return inspection(identity, {
        available: true,
        subjectExists: false,
        restricted: false,
        legalHold: false,
        blockerCodes: ['subject-not-found']
      });
    }
    if (revalidated.outcome === 'conflict') {
      return inspection(identity, {
        available: true,
        subjectExists: false,
        restricted: false,
        legalHold: false,
        blockerCodes: ['conflict']
      });
    }
    const holdRows = await tx
      .select({ active: crmPartyLegalHoldState.active })
      .from(crmPartyLegalHoldState)
      .where(
        eq(
          crmPartyLegalHoldState.partyId,
          revalidated.identity.canonicalSubjectId
        )
      )
      .limit(1)
      .for('update');
    return inspection(identity, {
      available: true,
      subjectExists: true,
      subjectVersion: revalidated.identity.canonicalVersion,
      restricted: revalidated.identity.canonicalState === 'restricted',
      legalHold: Boolean(holdRows[0]?.active),
      blockerCodes: []
    });
  });
}

function validateReviewEvidence(
  request: CrmPrivacyReviewConsumeRequest,
  review: {
    readonly operation: string;
    readonly tokenHash: string;
    readonly requestId: string;
    readonly requestHash: string;
    readonly partyId: string;
    readonly subjectVersion: number;
    readonly familyCommitment: string;
    readonly actorId: string;
    readonly auditCorrelationId: string;
    readonly expiresAt: Date;
    readonly consumedAt: Date | null;
  }
): boolean {
  return (
    review.operation === 'export' &&
    review.tokenHash === request.tokenHash &&
    review.requestId === request.requestId &&
    review.requestHash === request.requestHash &&
    review.partyId === request.identityResolution.canonicalSubjectId &&
    review.subjectVersion === request.identityResolution.canonicalVersion &&
    review.familyCommitment === request.identityResolution.familyCommitment &&
    review.actorId === request.actorId &&
    review.auditCorrelationId === request.auditCorrelationId &&
    review.consumedAt === null &&
    review.expiresAt.getTime() > request.now.getTime()
  );
}

async function consumeReviewOnce(
  database: CrmDatabase,
  request: CrmPrivacyReviewConsumeRequest
): Promise<'consumed' | 'conflict'> {
  return database.transaction(async (tx) => {
    const reviewRows = await tx
      .select({
        id: crmPartyPrivacyOperationReviews.id,
        operation: crmPartyPrivacyOperationReviews.operation,
        tokenHash: crmPartyPrivacyOperationReviews.tokenHash,
        requestId: crmPartyPrivacyOperationReviews.requestId,
        requestHash: crmPartyPrivacyOperationReviews.requestHash,
        partyId: crmPartyPrivacyOperationReviews.partyId,
        subjectVersion: crmPartyPrivacyOperationReviews.subjectVersion,
        familyCommitment: crmPartyPrivacyOperationReviews.familyCommitment,
        actorId: crmPartyPrivacyOperationReviews.actorId,
        auditCorrelationId: crmPartyPrivacyOperationReviews.auditCorrelationId,
        expiresAt: crmPartyPrivacyOperationReviews.expiresAt,
        consumedAt: crmPartyPrivacyOperationReviews.consumedAt
      })
      .from(crmPartyPrivacyOperationReviews)
      .where(eq(crmPartyPrivacyOperationReviews.tokenHash, request.tokenHash))
      .limit(1)
      .for('update');
    const review = reviewRows[0];
    if (!review || !validateReviewEvidence(request, review)) {
      return 'conflict';
    }
    const revalidated = await revalidateFamily(tx, request.identityResolution);
    if (revalidated.outcome !== 'ok') {
      return 'conflict';
    }
    const consumed = await tx
      .update(crmPartyPrivacyOperationReviews)
      .set({ consumedAt: request.now })
      .where(
        and(
          eq(crmPartyPrivacyOperationReviews.id, review.id),
          isNull(crmPartyPrivacyOperationReviews.consumedAt)
        )
      );
    return affectedRowCount(consumed) === 1 ? 'consumed' : 'conflict';
  });
}

async function exportOnce(
  database: CrmDatabase,
  request: CrmPrivacyExportRequest,
  audit: CrmPrivacyAuditContext,
  hashProvider: CrmPrivacyHashProvider,
  idFactory: { next(): string },
  clock: CrmClock
): Promise<DataSubjectExportResultV2> {
  const current = clock.now();
  if (!(current instanceof Date) || !Number.isFinite(current.getTime())) {
    throw new Error('CRM privacy clock is invalid.');
  }
  return database.transaction(async (tx) => {
    const requestHash = hashProvider.hash(
      canonicalCrmPrivacyExportRequest(request)
    );
    if (!isSha256(requestHash)) {
      return mapReviewFailure(
        request.identityResolution,
        request.requestId,
        'conflict'
      );
    }
    const existingActions = await tx
      .select({ id: crmPartyPrivacyActions.id })
      .from(crmPartyPrivacyActions)
      .where(eq(crmPartyPrivacyActions.requestId, request.requestId))
      .limit(1)
      .for('update');
    if (existingActions[0]) {
      return mapReviewFailure(
        request.identityResolution,
        request.requestId,
        'conflict'
      );
    }
    const reviews = await tx
      .select({
        id: crmPartyPrivacyOperationReviews.id,
        operation: crmPartyPrivacyOperationReviews.operation,
        requestId: crmPartyPrivacyOperationReviews.requestId,
        requestHash: crmPartyPrivacyOperationReviews.requestHash,
        partyId: crmPartyPrivacyOperationReviews.partyId,
        subjectVersion: crmPartyPrivacyOperationReviews.subjectVersion,
        familyCommitment: crmPartyPrivacyOperationReviews.familyCommitment,
        actorId: crmPartyPrivacyOperationReviews.actorId,
        auditCorrelationId: crmPartyPrivacyOperationReviews.auditCorrelationId,
        expiresAt: crmPartyPrivacyOperationReviews.expiresAt,
        consumedAt: crmPartyPrivacyOperationReviews.consumedAt
      })
      .from(crmPartyPrivacyOperationReviews)
      .where(eq(crmPartyPrivacyOperationReviews.requestId, request.requestId))
      .limit(1)
      .for('update');
    const review = reviews[0];
    if (
      !review ||
      audit.surface !== 'admin' ||
      review.operation !== 'export' ||
      review.requestHash !== requestHash ||
      review.partyId !== request.identityResolution.canonicalSubjectId ||
      review.subjectVersion !== request.identityResolution.canonicalVersion ||
      review.familyCommitment !== request.identityResolution.familyCommitment ||
      review.actorId !== audit.actorId ||
      review.auditCorrelationId !== audit.auditCorrelationId ||
      review.consumedAt === null ||
      !(review.expiresAt instanceof Date) ||
      !(review.consumedAt instanceof Date) ||
      review.consumedAt.getTime() > review.expiresAt.getTime() ||
      review.expiresAt.getTime() <= current.getTime()
    ) {
      return mapReviewFailure(
        request.identityResolution,
        request.requestId,
        'conflict'
      );
    }
    const revalidated = await revalidateFamily(tx, request.identityResolution);
    if (revalidated.outcome !== 'ok') {
      return mapReviewFailure(
        request.identityResolution,
        request.requestId,
        revalidated.outcome
      );
    }
    const exported = await exportRows(
      tx,
      revalidated.identity,
      request.requestId,
      request.maxRecords,
      request.maxBytes,
      revalidated.memberIds
    );
    if (!exported.completed) return exported;
    await insertCompletedExportAction(
      tx,
      request,
      revalidated.identity,
      review.requestHash,
      audit.actorId,
      audit.auditCorrelationId,
      current,
      idFactory
    );
    return exported;
  });
}

function unavailableInspection(
  identity: DataSubjectIdentityResolution
): DataSubjectInspectionV2 {
  return inspection(identity, {
    available: false,
    subjectExists: false,
    restricted: false,
    legalHold: false,
    blockerCodes: ['participant-unavailable']
  });
}

export function createCrmPrivacyRepository(
  options: CrmPrivacyRepositoryOptions
): CrmPrivacyRepository {
  const idFactory = options.idFactory ?? { next: () => cryptoRandomId() };
  const clock: CrmClock = options.clock ?? { now: () => new Date() };
  const hashProvider = options.hashProvider ?? {
    hash(value: string) {
      return createHash('sha256').update(value).digest('hex');
    }
  };
  const mutate = async (
    request: CrmPrivacyActionRequest,
    audit: CrmPrivacyAuditContext,
    operation: CrmPrivacyActionOperation
  ): Promise<DataSubjectActionEvidenceV2> => {
    if (
      audit.surface !== 'admin' ||
      !isOpaque(audit.actorId, 120) ||
      !isOpaque(
        audit.auditCorrelationId,
        privateDomainBounds.correlationIdCharacters
      )
    ) {
      return actionConflict(
        request.identityResolution,
        request.requestId,
        operation,
        'blocked',
        ['conflict']
      );
    }
    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await mutateOnce(
          options.database,
          request,
          audit,
          operation,
          hashProvider,
          idFactory,
          clock
        );
      } catch (error) {
        if (error instanceof CrmPrivacyTopologyConflict) {
          return actionConflict(
            request.identityResolution,
            request.requestId,
            operation,
            'blocked',
            ['conflict']
          );
        }
        if (
          isRetryableCrmTransactionError(error) &&
          attempt + 1 < MAX_TRANSACTION_ATTEMPTS
        )
          continue;
        return actionConflict(
          request.identityResolution,
          request.requestId,
          operation,
          'unavailable',
          ['participant-unavailable']
        );
      }
    }
    return actionConflict(
      request.identityResolution,
      request.requestId,
      operation,
      'unavailable',
      ['participant-unavailable']
    );
  };
  const runRectification = async (
    request: CrmPrivacyRectificationRequest,
    audit: CrmPrivacyAuditContext
  ): Promise<DataSubjectRectificationActionEvidenceV2> => {
    if (
      audit.surface !== 'admin' ||
      !isOpaque(audit.actorId, 120) ||
      !isOpaque(
        audit.auditCorrelationId,
        privateDomainBounds.correlationIdCharacters
      )
    ) {
      return rectificationConflict(
        request.identityResolution,
        request.requestId,
        'blocked',
        ['conflict']
      );
    }
    for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await rectifyOnce(
          options.database,
          request,
          audit,
          options.rectificationFingerprintProtector,
          idFactory,
          clock
        );
      } catch (error) {
        if (error instanceof CrmPrivacyTopologyConflict) {
          return rectificationConflict(
            request.identityResolution,
            request.requestId,
            'blocked',
            ['conflict']
          );
        }
        if (
          isRetryableCrmTransactionError(error) &&
          attempt + 1 < MAX_TRANSACTION_ATTEMPTS
        )
          continue;
        return rectificationConflict(
          request.identityResolution,
          request.requestId,
          'unavailable',
          ['participant-unavailable']
        );
      }
    }
    return rectificationConflict(
      request.identityResolution,
      request.requestId,
      'unavailable',
      ['participant-unavailable']
    );
  };
  return {
    async inspect(identity) {
      for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
        try {
          return await inspectOnce(options.database, identity);
        } catch (error) {
          if (error instanceof CrmPrivacyTopologyConflict)
            return unavailableInspection(identity);
          if (
            isRetryableCrmTransactionError(error) &&
            attempt + 1 < MAX_TRANSACTION_ATTEMPTS
          )
            continue;
          return unavailableInspection(identity);
        }
      }
      return unavailableInspection(identity);
    },

    async issueReview(request): Promise<CrmPrivacyReviewIssueOutcome> {
      if (
        !isSha256(request.requestHash) ||
        !isSha256(request.tokenHash) ||
        hashProvider.hash(canonicalCrmPrivacyExportRequest(request)) !==
          request.requestHash
      ) {
        return 'conflict';
      }
      for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
        try {
          return await options.database.transaction(async (tx) => {
            const completedAction = await readExistingAction(tx, request);
            if (completedAction) return 'duplicate';
            const prior = await tx
              .select({ id: crmPartyPrivacyOperationReviews.id })
              .from(crmPartyPrivacyOperationReviews)
              .where(
                eq(crmPartyPrivacyOperationReviews.requestId, request.requestId)
              )
              .limit(1)
              .for('update');
            if (prior[0]) return 'duplicate';
            const revalidated = await revalidateFamily(
              tx,
              request.identityResolution
            );
            if (revalidated.outcome !== 'ok') return 'conflict';
            await tx.insert(crmPartyPrivacyOperationReviews).values({
              id: request.idFactory.next(),
              operation: 'export',
              tokenHash: request.tokenHash,
              requestId: request.requestId,
              requestHash: request.requestHash,
              partyId: revalidated.identity.canonicalSubjectId,
              subjectVersion: revalidated.identity.canonicalVersion,
              familyCommitment: revalidated.identity.familyCommitment,
              actorId: request.actorId,
              auditCorrelationId: request.auditCorrelationId,
              expiresAt: request.expiresAt,
              consumedAt: null,
              createdAt: request.now
            });
            return 'issued';
          });
        } catch (error) {
          if (
            isRetryableCrmTransactionError(error) &&
            attempt + 1 < MAX_TRANSACTION_ATTEMPTS
          )
            continue;
          return 'unavailable';
        }
      }
      return 'unavailable';
    },

    async issueAnonymizationReview(
      request: CrmPrivacyAnonymizationReviewIssueRequest
    ): Promise<CrmPrivacyReviewIssueOutcome> {
      if (
        !request.retainEvidence ||
        !isSha256(request.requestHash) ||
        !isSha256(request.tokenHash) ||
        hashProvider.hash(canonicalCrmPrivacyAnonymizationRequest(request)) !==
          request.requestHash
      ) {
        return 'conflict';
      }
      for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
        try {
          return await options.database.transaction(async (tx) => {
            const completedAction = await readExistingAction(tx, request);
            if (completedAction) return 'duplicate';
            const prior = await tx
              .select({ id: crmPartyPrivacyOperationReviews.id })
              .from(crmPartyPrivacyOperationReviews)
              .where(
                eq(crmPartyPrivacyOperationReviews.requestId, request.requestId)
              )
              .limit(1)
              .for('update');
            if (prior[0]) return 'duplicate';
            const revalidated = await revalidateFamily(
              tx,
              request.identityResolution
            );
            if (
              revalidated.outcome !== 'ok' ||
              revalidated.identity.canonicalState !== 'restricted' ||
              (request.expectedCanonicalVersion !== undefined &&
                request.expectedCanonicalVersion !==
                  revalidated.identity.canonicalVersion) ||
              (await activeFamilyHold(tx, revalidated.memberIds))
            ) {
              return 'conflict';
            }
            await tx.insert(crmPartyPrivacyOperationReviews).values({
              id: request.idFactory.next(),
              operation: CRM_PRIVACY_ANONYMIZATION_OPERATION,
              tokenHash: request.tokenHash,
              requestId: request.requestId,
              requestHash: request.requestHash,
              partyId: revalidated.identity.canonicalSubjectId,
              subjectVersion: revalidated.identity.canonicalVersion,
              familyCommitment: revalidated.identity.familyCommitment,
              actorId: request.actorId,
              auditCorrelationId: request.auditCorrelationId,
              expiresAt: request.expiresAt,
              consumedAt: null,
              createdAt: request.now
            });
            return 'issued';
          });
        } catch (error) {
          if (
            isRetryableCrmTransactionError(error) &&
            attempt + 1 < MAX_TRANSACTION_ATTEMPTS
          )
            continue;
          return 'unavailable';
        }
      }
      return 'unavailable';
    },

    async consumeReview(
      request: CrmPrivacyReviewConsumeRequest
    ): Promise<CrmPrivacyReviewConsumeOutcome> {
      if (
        !isSha256(request.requestHash) ||
        !isSha256(request.tokenHash) ||
        hashProvider.hash(canonicalCrmPrivacyExportRequest(request)) !==
          request.requestHash
      ) {
        return 'conflict';
      }
      for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
        try {
          return await consumeReviewOnce(options.database, request);
        } catch (error) {
          if (error instanceof CrmPrivacyTopologyConflict) return 'conflict';
          if (
            isRetryableCrmTransactionError(error) &&
            attempt + 1 < MAX_TRANSACTION_ATTEMPTS
          )
            continue;
          return 'unavailable';
        }
      }
      return 'unavailable';
    },

    async export(request, audit) {
      if (
        audit.surface !== 'admin' ||
        !isOpaque(audit.actorId, 120) ||
        !isOpaque(
          audit.auditCorrelationId,
          privateDomainBounds.correlationIdCharacters
        )
      ) {
        return mapReviewFailure(
          request.identityResolution,
          request.requestId,
          'conflict'
        );
      }
      for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
        try {
          return await exportOnce(
            options.database,
            request,
            audit,
            hashProvider,
            idFactory,
            clock
          );
        } catch (error) {
          if (error instanceof CrmPrivacyTopologyConflict)
            return mapReviewFailure(
              request.identityResolution,
              request.requestId,
              'conflict'
            );
          if (
            isRetryableCrmTransactionError(error) &&
            attempt + 1 < MAX_TRANSACTION_ATTEMPTS
          )
            continue;
          return mapReviewFailure(
            request.identityResolution,
            request.requestId,
            'unavailable'
          );
        }
      }
      return mapReviewFailure(
        request.identityResolution,
        request.requestId,
        'unavailable'
      );
    },

    async rectify(request, audit) {
      return runRectification(request, audit);
    },

    async anonymize(request, audit, reviewToken) {
      if (
        audit.surface !== 'admin' ||
        !isOpaque(audit.actorId, 120) ||
        !isOpaque(
          audit.auditCorrelationId,
          privateDomainBounds.correlationIdCharacters
        )
      ) {
        return actionConflict(
          request.identityResolution,
          request.requestId,
          'anonymize',
          'blocked',
          ['conflict']
        );
      }
      for (let attempt = 0; attempt < MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
        try {
          return await anonymizeOnce(
            options.database,
            request,
            audit,
            reviewToken,
            hashProvider,
            idFactory,
            clock
          );
        } catch (error) {
          if (error instanceof CrmPrivacyTopologyConflict) {
            return actionConflict(
              request.identityResolution,
              request.requestId,
              'anonymize',
              'blocked',
              ['conflict']
            );
          }
          if (
            isRetryableCrmTransactionError(error) &&
            attempt + 1 < MAX_TRANSACTION_ATTEMPTS
          )
            continue;
          return actionConflict(
            request.identityResolution,
            request.requestId,
            'anonymize',
            'unavailable',
            ['participant-unavailable']
          );
        }
      }
      return actionConflict(
        request.identityResolution,
        request.requestId,
        'anonymize',
        'unavailable',
        ['participant-unavailable']
      );
    },

    async restrict(request, audit) {
      return mutate(request, audit, 'restrict');
    },

    async placeLegalHold(request, audit) {
      return mutate(request, audit, 'place-legal-hold');
    },

    async releaseLegalHold(request, audit) {
      return mutate(request, audit, 'release-legal-hold');
    }
  };
}

function cryptoRandomId(): string {
  // Kept local to the repository so the server-only export map does not need
  // to expose an ID implementation. The caller may inject a deterministic
  // factory for tests and installations.
  return randomUUID();
}
