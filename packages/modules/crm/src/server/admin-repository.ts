import { and, asc, desc, eq, inArray, lt, or } from 'drizzle-orm';
import {
  crmAddresses,
  crmContactPoints,
  crmParties,
  crmPartyAddresses,
  crmPartyMergeRedirects,
  crmPartyNames,
  crmPartySources
} from './db-schema';
import { compareStableText } from './normalizers';
import {
  CRM_MANUAL_SOURCE,
  type CrmAdminCandidate,
  type CrmAdminCandidateLookup,
  type CrmAdminListPage,
  type CrmAdminListRepositoryRequest,
  type CrmAdminPartyDetail,
  type CrmAdminPartySummary,
  type CrmAdminRepository
} from './admin-contracts';
import type { CrmDatabase } from './database';

function partyKind(value: string): 'person' | 'organization' {
  return value === 'organization' ? 'organization' : 'person';
}

function partyState(
  value: string
): 'active' | 'restricted' | 'anonymized' | 'merged' {
  if (value === 'restricted' || value === 'anonymized' || value === 'merged')
    return value;
  return 'active';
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

function summary(value: {
  readonly id: string;
  readonly kind: string;
  readonly state: string;
  readonly lockVersion: number;
  readonly updatedAt: Date;
  readonly displayName?: string | null;
  readonly organizationName?: string | null;
  readonly givenName?: string | null;
  readonly familyName?: string | null;
}): CrmAdminPartySummary {
  const state = partyState(value.state);
  return {
    id: value.id,
    kind: partyKind(value.kind),
    state,
    // Restricted and anonymized records have no staff PII projection until a
    // dedicated lawful-access workflow exists. This is deliberately not a
    // presentation-only guard: their names are never selected for a list.
    displayName:
      state === 'active'
        ? displayName(value)
        : state === 'restricted'
          ? 'Restricted party'
          : state === 'anonymized'
            ? 'Anonymized party'
            : 'Merged party',
    version: value.lockVersion,
    updatedAt: value.updatedAt.toISOString()
  };
}

/**
 * Staff-only PII projection. It does not share a public/service projection
 * with PartyDirectoryContract and deliberately exposes neither source keys nor
 * protected lookup material.
 */
export function createCrmAdminRepository(
  database: CrmDatabase
): CrmAdminRepository {
  async function list(
    request: CrmAdminListRepositoryRequest
  ): Promise<CrmAdminListPage> {
    const cursorCondition = request.cursor
      ? or(
          lt(crmParties.updatedAt, request.cursor.updatedAt),
          and(
            eq(crmParties.updatedAt, request.cursor.updatedAt),
            lt(crmParties.id, request.cursor.id)
          )
        )
      : undefined;
    const rows = await database
      .select({
        id: crmParties.id,
        kind: crmParties.kind,
        state: crmParties.state,
        lockVersion: crmParties.lockVersion,
        updatedAt: crmParties.updatedAt
      })
      .from(crmParties)
      .where(
        and(
          request.kind ? eq(crmParties.kind, request.kind) : undefined,
          request.state ? eq(crmParties.state, request.state) : undefined,
          cursorCondition
        )
      )
      .orderBy(desc(crmParties.updatedAt), desc(crmParties.id))
      .limit(request.limit + 1);
    const pageRows = rows.slice(0, request.limit);
    const activeIds = pageRows
      .filter((party) => party.state === 'active')
      .map((party) => party.id);
    // Do not join/hydrate names for restricted or anonymized records. The
    // active-only lookup is intentionally separate from the metadata page.
    const names = activeIds.length
      ? await database
          .select()
          .from(crmPartyNames)
          .where(inArray(crmPartyNames.partyId, activeIds))
          .orderBy(
            desc(crmPartyNames.preferred),
            asc(crmPartyNames.sortOrder),
            asc(crmPartyNames.id)
          )
      : [];
    const preferred = new Map<string, (typeof names)[number]>();
    for (const name of names)
      if (!preferred.has(name.partyId)) preferred.set(name.partyId, name);
    const visible = pageRows.map((party) => {
      const name = preferred.get(party.id);
      return summary({
        ...party,
        displayName: name?.displayName,
        organizationName: name?.organizationName,
        givenName: name?.givenName,
        familyName: name?.familyName
      });
    });
    const last = visible.at(-1);
    return {
      items: visible,
      ...(rows.length > request.limit && last
        ? { nextCursor: JSON.stringify([last.updatedAt, last.id]) }
        : {})
    };
  }

  async function read(partyId: string): Promise<CrmAdminPartyDetail | null> {
    const partyRows = await database
      .select()
      .from(crmParties)
      .where(eq(crmParties.id, partyId))
      .limit(1);
    const party = partyRows[0];
    if (!party) return null;
    if (party.state !== 'active') {
      const base = summary(party);
      // A merged party is an audit-safe tombstone. Resolve its canonical
      // successor explicitly, without selecting any child PII rows.
      const redirect =
        party.state === 'merged'
          ? (
              await database
                .select({
                  survivorPartyId: crmPartyMergeRedirects.survivorPartyId
                })
                .from(crmPartyMergeRedirects)
                .where(eq(crmPartyMergeRedirects.loserPartyId, partyId))
                .limit(1)
            )[0]
          : undefined;
      return {
        ...base,
        names: [],
        contactPoints: [],
        addresses: [],
        sourceCount: 0,
        editable: false,
        ...(redirect?.survivorPartyId
          ? { canonicalPartyId: redirect.survivorPartyId }
          : {})
      };
    }
    const [names, contacts, addressRows, sources] = await Promise.all([
      database
        .select()
        .from(crmPartyNames)
        .where(eq(crmPartyNames.partyId, partyId))
        .orderBy(
          desc(crmPartyNames.preferred),
          asc(crmPartyNames.sortOrder),
          asc(crmPartyNames.id)
        ),
      database
        .select()
        .from(crmContactPoints)
        .where(eq(crmContactPoints.partyId, partyId))
        .orderBy(desc(crmContactPoints.preferred), asc(crmContactPoints.id)),
      database
        .select({ link: crmPartyAddresses, address: crmAddresses })
        .from(crmPartyAddresses)
        .innerJoin(
          crmAddresses,
          eq(crmAddresses.id, crmPartyAddresses.addressId)
        )
        .where(eq(crmPartyAddresses.partyId, partyId))
        .orderBy(
          desc(crmPartyAddresses.preferred),
          asc(crmPartyAddresses.sortOrder),
          asc(crmPartyAddresses.id)
        ),
      database
        .select({ id: crmPartySources.id, source: crmPartySources.source })
        .from(crmPartySources)
        .where(eq(crmPartySources.partyId, partyId))
    ]);
    const firstName = names[0];
    const base = summary({
      ...party,
      displayName: firstName?.displayName ?? null,
      organizationName: firstName?.organizationName ?? null,
      givenName: firstName?.givenName ?? null,
      familyName: firstName?.familyName ?? null
    });
    return {
      ...base,
      names: names.map((name) => ({
        given: name.givenName ?? undefined,
        family: name.familyName ?? undefined,
        organization: name.organizationName ?? undefined,
        display: name.displayName ?? undefined
      })),
      contactPoints: contacts.map((contact) => ({
        kind:
          contact.kind === 'phone' ? ('phone' as const) : ('email' as const),
        value: contact.value,
        verified: Boolean(contact.verifiedAt)
      })),
      addresses: addressRows.map(({ link, address }) => ({
        street: address.line1,
        locality: address.locality ?? undefined,
        region: address.region ?? undefined,
        postalCode: address.postalCode ?? undefined,
        countryCode: address.countryCode,
        label: link.label ?? undefined
      })),
      sourceCount: sources.length,
      editable:
        party.state === 'active' &&
        sources.length === 1 &&
        sources[0]?.source === CRM_MANUAL_SOURCE
    };
  }

  async function manualSourceKey(partyId: string): Promise<string | null> {
    const partyRows = await database
      .select({ state: crmParties.state })
      .from(crmParties)
      .where(eq(crmParties.id, partyId))
      .limit(1);
    if (partyRows[0]?.state !== 'active') return null;
    const sources = await database
      .select({
        source: crmPartySources.source,
        sourceKey: crmPartySources.sourceKey
      })
      .from(crmPartySources)
      .where(eq(crmPartySources.partyId, partyId));
    return sources.length === 1 && sources[0]?.source === CRM_MANUAL_SOURCE
      ? sources[0].sourceKey
      : null;
  }

  async function findCandidates(
    request: CrmAdminCandidateLookup
  ): Promise<readonly CrmAdminCandidate[]> {
    const evidence = new Map<string, Set<'exact-email' | 'exact-phone'>>();
    for (const contact of request.contacts) {
      if (!contact.activeKeys.length) continue;
      const rows = await database
        .select({
          partyId: crmContactPoints.partyId,
          kind: crmContactPoints.kind
        })
        .from(crmContactPoints)
        .where(
          and(
            eq(crmContactPoints.kind, contact.kind),
            inArray(crmContactPoints.lookupKey, [...contact.activeKeys])
          )
        );
      for (const row of rows) {
        const reasons =
          evidence.get(row.partyId) ?? new Set<'exact-email' | 'exact-phone'>();
        reasons.add(row.kind === 'phone' ? 'exact-phone' : 'exact-email');
        evidence.set(row.partyId, reasons);
      }
    }
    const ids = [...evidence.keys()];
    if (!ids.length) return [];
    const parties = await database
      .select()
      .from(crmParties)
      .where(
        and(
          inArray(crmParties.id, ids),
          eq(crmParties.state, 'active'),
          request.kind ? eq(crmParties.kind, request.kind) : undefined
        )
      );
    const names = await database
      .select()
      .from(crmPartyNames)
      .where(
        inArray(
          crmPartyNames.partyId,
          parties.map((party) => party.id)
        )
      )
      .orderBy(
        desc(crmPartyNames.preferred),
        asc(crmPartyNames.sortOrder),
        asc(crmPartyNames.id)
      );
    const preferred = new Map<string, (typeof names)[number]>();
    for (const name of names)
      if (!preferred.has(name.partyId)) preferred.set(name.partyId, name);
    return parties
      .map((party) => {
        const reasonCodes = [...(evidence.get(party.id) ?? [])].sort();
        const name = preferred.get(party.id);
        return {
          ...summary({
            ...party,
            displayName: name?.displayName ?? null,
            organizationName: name?.organizationName ?? null,
            givenName: name?.givenName ?? null,
            familyName: name?.familyName ?? null
          }),
          rank: reasonCodes.includes('exact-email') ? 1 : 2,
          reasonCodes
        } satisfies CrmAdminCandidate;
      })
      .sort(
        (left, right) =>
          left.rank - right.rank || compareStableText(left.id, right.id)
      )
      .slice(0, request.limit);
  }

  return { list, read, manualSourceKey, findCandidates };
}
