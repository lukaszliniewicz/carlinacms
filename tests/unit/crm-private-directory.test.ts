import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { compactCode } from '../helpers/source-contracts';
import {
  partyDirectoryCapability,
  type PartyDirectoryContract,
  type PartyDirectoryResult
} from '@carlinacms/core/private-domain-capabilities';
import { createCrmPartyDirectoryProvider } from '@carlinacms/module-crm/server/provider';
import {
  CrmInputError,
  CrmProtectorError,
  addressLookupMaterial,
  compareContactOrder,
  normalizePartySnapshot,
  normalizeEmail,
  normalizePhone,
  parseCrmPhoneCountryCode,
  protectLookup
} from '@carlinacms/module-crm/server/normalizers';
import { createCrmPartyDirectoryService } from '@carlinacms/module-crm/server/service';
import {
  buildCrmAuditEvent,
  buildCrmRekeyPlan,
  resolveLockedRekey,
  isRetryableCrmTransactionError
} from '@carlinacms/module-crm/server/repository';
import type { CrmDatabase } from '@carlinacms/module-crm/server/database';
import type {
  CrmExactCandidateLookup,
  CrmLookupProtector,
  CrmNormalizedPartySnapshot,
  CrmPartyDirectoryRepository
} from '@carlinacms/module-crm/server/contracts';

function protector(
  keys: readonly string[] = ['v1:opaque']
): CrmLookupProtector {
  return {
    protect: vi.fn(async () => ({ currentKey: keys[0], activeKeys: keys }))
  };
}

function success<T>(value: T): PartyDirectoryResult<T> {
  return { ok: true, value };
}

function repository(): CrmPartyDirectoryRepository & {
  snapshots: CrmNormalizedPartySnapshot[];
  candidates?: CrmExactCandidateLookup;
} {
  const state = {
    snapshots: [] as CrmNormalizedPartySnapshot[],
    candidates: undefined as CrmExactCandidateLookup | undefined
  };
  return {
    snapshots: state.snapshots,
    get candidates() {
      return state.candidates;
    },
    resolveCanonicalParty: async (request) =>
      success({
        status: 'canonical',
        requestedPartyId: request.partyId,
        canonicalPartyId: request.partyId,
        version: 1,
        correlationId: request.correlationId
      }),
    readPartySnapshot: async () => success(null),
    findCandidates: async (request) => {
      state.candidates = request;
      return success([]);
    },
    upsertBySourceKey: async (snapshot) => {
      state.snapshots.push(snapshot);
      return success({
        outcome: 'created',
        partyId: 'party-1',
        version: 1,
        source: snapshot.source,
        sourceKey: snapshot.sourceKey,
        correlationId: snapshot.correlationId
      });
    }
  };
}

describe('CRM private party-directory behavior', () => {
  it('keeps email local-part identity while normalizing only the domain', () => {
    expect(normalizeEmail('  Alice.Example@BÜCHER.example  ')).toEqual({
      display: 'Alice.Example@BÜCHER.example',
      canonical: 'Alice.Example@xn--bcher-kva.example'
    });
    expect(normalizeEmail('Alice+tag@example.com').canonical).toBe(
      'Alice+tag@example.com'
    );
    expect(() => normalizeEmail('"Alice"@example.com')).toThrow(CrmInputError);
    expect(() => normalizeEmail('alice@localhost')).toThrow(CrmInputError);
  });

  it('requires explicit national phone country and persists E.164 without extensions', () => {
    expect(normalizePhone('+48 600 123 456').canonical).toBe('+48600123456');
    expect(normalizePhone('600 123 456', 'PL').canonical).toBe('+48600123456');
    expect(() => normalizePhone('600 123 456')).toThrow(CrmInputError);
    expect(() => normalizePhone('+48 600 123 456 ext 3')).toThrow(
      CrmInputError
    );
  });

  it('keeps default phone-country parsing inside the CRM package boundary', () => {
    expect(parseCrmPhoneCountryCode('PL')).toBe('PL');
    expect(parseCrmPhoneCountryCode('US')).toBe('US');
    expect(() => parseCrmPhoneCountryCode('pl')).toThrow(CrmInputError);
    expect(() => parseCrmPhoneCountryCode('ZZ')).toThrow(CrmInputError);
    expect(() => parseCrmPhoneCountryCode('')).toThrow(CrmInputError);
  });

  it('validates rotated lookup material and keeps current key in bounded active keys', async () => {
    await expect(
      protectLookup(
        protector(['v2:key', 'v1:key']),
        'contact-email',
        'a@example.com'
      )
    ).resolves.toEqual({
      currentKey: 'v2:key',
      activeKeys: ['v2:key', 'v1:key']
    });
    await expect(
      protectLookup(
        protector(['v2:key', 'v2:key']),
        'contact-email',
        'a@example.com'
      )
    ).rejects.toThrow();
    await expect(
      protectLookup(protector(['v2:key']), 'contact-email', 'a@example.com')
    ).resolves.toEqual({ currentKey: 'v2:key', activeKeys: ['v2:key'] });
  });

  it('retries only bounded transient MariaDB transaction failures', () => {
    expect(
      isRetryableCrmTransactionError({ code: 'ER_DUP_ENTRY', errno: 1062 })
    ).toBe(true);
    expect(
      isRetryableCrmTransactionError({
        code: 'ER_LOCK_DEADLOCK',
        errno: 1213,
        sqlState: '40001'
      })
    ).toBe(true);
    expect(
      isRetryableCrmTransactionError({
        code: 'ER_LOCK_WAIT_TIMEOUT',
        errno: 1205
      })
    ).toBe(true);
    expect(
      isRetryableCrmTransactionError({ code: 'ER_CHECKREAD', errno: 1020 })
    ).toBe(true);
    expect(
      isRetryableCrmTransactionError({ code: 'ER_UNKNOWN', sqlState: '40001' })
    ).toBe(true);
    expect(
      isRetryableCrmTransactionError({
        code: 'ER_DUP_ENTRY',
        errno: 1062,
        sqlState: '23000'
      })
    ).toBe(true);
    expect(
      isRetryableCrmTransactionError({
        name: 'DrizzleQueryError',
        cause: { code: 'ER_LOCK_DEADLOCK', errno: 1213, sqlState: '40001' }
      })
    ).toBe(true);
    expect(
      isRetryableCrmTransactionError({
        name: 'DrizzleQueryError',
        cause: { code: 'ER_CHECKREAD', errno: 1020, sqlState: 'HY000' }
      })
    ).toBe(true);
    expect(
      isRetryableCrmTransactionError({
        code: 'ER_NO_REFERENCED_ROW',
        sqlState: '23000'
      })
    ).toBe(false);
    expect(
      isRetryableCrmTransactionError({ code: 'ER_CONSTRAINT', errno: 1451 })
    ).toBe(false);
  });

  it('uses component-preserving address lookup material', () => {
    expect(addressLookupMaterial(['ab|c', undefined, 'de'])).not.toBe(
      addressLookupMaterial(['ab', 'c|de', undefined])
    );
    expect(addressLookupMaterial(['ab', undefined])).not.toBe(
      addressLookupMaterial(['ab', ''])
    );
  });

  it('orders nonpreferred contacts by stable content instead of database IDs', () => {
    const contacts = [
      {
        kind: 'email' as const,
        value: 'z@example.com',
        preferred: false,
        verified: false,
        id: 'a'
      },
      {
        kind: 'email' as const,
        value: 'm@example.com',
        preferred: false,
        verified: false,
        id: 'm'
      },
      {
        kind: 'email' as const,
        value: 'a@example.com',
        preferred: false,
        verified: false,
        id: 'z'
      }
    ].sort(compareContactOrder);
    expect(contacts.map((contact) => contact.value)).toEqual([
      'a@example.com',
      'm@example.com',
      'z@example.com'
    ]);
    expect(
      compareContactOrder(
        {
          kind: 'email',
          value: 'z@example.com',
          preferred: true,
          verified: false,
          id: 'z'
        },
        {
          kind: 'email',
          value: 'a@example.com',
          preferred: false,
          verified: false,
          id: 'a'
        }
      )
    ).toBeLessThan(0);
  });

  it('keeps repeated multi-child normalization ordering stable and preserves verification state', async () => {
    const request = {
      source: 'fixture',
      sourceKey: 'party-1',
      kind: 'person' as const,
      names: [{ given: 'Ada' }, { family: 'Lovelace' }],
      contactPoints: [
        { kind: 'email' as const, value: 'ada@example.com', verified: true },
        { kind: 'phone' as const, value: '+48 600 123 456', verified: false }
      ],
      addresses: [
        { street: 'First 1', locality: 'Warsaw', countryCode: 'PL' },
        { street: 'Second 2', locality: 'Krakow', countryCode: 'PL' }
      ],
      correlationId: 'corr-order'
    };
    const uniqueProtector: CrmLookupProtector = {
      protect: vi.fn(async ({ namespace, value }) => ({
        currentKey: `v1:${namespace}:${value}`,
        activeKeys: [`v1:${namespace}:${value}`]
      }))
    };
    const first = await normalizePartySnapshot(
      request,
      uniqueProtector,
      'PL',
      'audit-order'
    );
    const second = await normalizePartySnapshot(
      request,
      uniqueProtector,
      'PL',
      'audit-order'
    );
    expect(second).toEqual(first);
    expect(first.names.map((item) => item.preferred)).toEqual([true, false]);
    expect(first.contactPoints.map((item) => item.verified)).toEqual([
      true,
      false
    ]);
    expect(first.addresses.map((item) => item.preferred)).toEqual([
      true,
      false
    ]);
  });

  it('rejects duplicate canonical identities and protector collisions within a snapshot', async () => {
    const fixedProtector = protector(['same-key']);
    const base = {
      source: 'fixture',
      sourceKey: 'party-2',
      kind: 'person' as const,
      names: [{ display: 'Ada' }],
      addresses: [],
      correlationId: 'corr-duplicate'
    };
    await expect(
      normalizePartySnapshot(
        {
          ...base,
          contactPoints: [
            { kind: 'email' as const, value: 'ada@example.com' },
            { kind: 'email' as const, value: 'ada@example.com' }
          ]
        },
        fixedProtector
      )
    ).rejects.toThrow(CrmInputError);
    await expect(
      normalizePartySnapshot(
        {
          ...base,
          contactPoints: [
            { kind: 'email' as const, value: 'ada@example.com' },
            { kind: 'email' as const, value: 'other@example.com' }
          ]
        },
        fixedProtector
      )
    ).rejects.toThrow(CrmProtectorError);
    await expect(
      normalizePartySnapshot(
        {
          ...base,
          contactPoints: [],
          addresses: [
            { street: 'Same 1', countryCode: 'PL' },
            { street: 'Same 1', countryCode: 'PL' }
          ]
        },
        protector()
      )
    ).rejects.toThrow(CrmInputError);
  });

  it('passes exact-only candidate evidence and never exposes raw lookup input to a repository', async () => {
    const store = repository();
    const service = createCrmPartyDirectoryService({
      repository: store,
      lookupProtector: protector(['v1:email']),
      defaultPhoneCountry: 'PL'
    });
    const result = await service.findCandidates({
      contactPoints: [{ kind: 'email', value: 'Alice@example.com' }],
      correlationId: 'corr-1',
      limit: 10
    });
    expect(result).toEqual({ ok: true, value: [] });
    expect(store.candidates).toEqual({
      contacts: [{ kind: 'email', activeKeys: ['v1:email'] }],
      correlationId: 'corr-1',
      limit: 10
    });
    expect(store.candidates).not.toHaveProperty('rawValue');
  });

  it('rejects duplicate candidate identities and protector collisions before repository lookups', async () => {
    const duplicateService = createCrmPartyDirectoryService({
      repository: repository(),
      lookupProtector: protector(['same-key'])
    });
    await expect(
      duplicateService.findCandidates({
        contactPoints: [
          { kind: 'email', value: 'ada@example.com' },
          { kind: 'email', value: 'ada@example.com' }
        ],
        correlationId: 'corr-duplicate-find',
        limit: 2
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'invalid-input',
        retryable: false,
        correlationId: 'corr-duplicate-find'
      }
    });
    await expect(
      duplicateService.findCandidates({
        contactPoints: [
          { kind: 'email', value: 'ada@example.com' },
          { kind: 'email', value: 'other@example.com' }
        ],
        correlationId: 'corr-collision-find',
        limit: 2
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: 'corr-collision-find'
      }
    });
  });

  it('maps name/address matching to stable invalid-input rather than silently widening matching', async () => {
    const service = createCrmPartyDirectoryService({
      repository: repository(),
      lookupProtector: protector()
    });
    const result = await service.findCandidates({
      names: [{ display: 'Alice Example' }],
      correlationId: 'corr-2',
      limit: 1
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'invalid-input',
        retryable: false,
        correlationId: 'corr-2'
      }
    });
  });

  it('rejects malformed candidate requests and never reflects an invalid correlation identifier', async () => {
    const service = createCrmPartyDirectoryService({
      repository: repository(),
      lookupProtector: protector()
    });
    const invalidKind = await service.findCandidates({
      kind: 'other' as never,
      correlationId: 'x'.repeat(129),
      limit: 1
    });
    expect(invalidKind).toEqual({
      ok: false,
      error: { code: 'invalid-input', retryable: false, correlationId: '' }
    });
    const nullRequest = await service.findCandidates(null as never);
    expect(nullRequest).toEqual({
      ok: false,
      error: { code: 'invalid-input', retryable: false, correlationId: '' }
    });
  });

  it('accepts only non-secret caller correlations and separates provider audit correlation', async () => {
    const store = repository();
    const service = createCrmPartyDirectoryService({
      repository: store,
      lookupProtector: protector(),
      auditCorrelationIdFactory: { next: () => 'audit-corr-1' }
    });
    const result = await service.upsertBySourceKey({
      source: 'fixture',
      sourceKey: 'party-correlation',
      kind: 'person',
      names: [{ display: 'Ada' }],
      contactPoints: [],
      addresses: [],
      correlationId: 'caller-corr-1'
    });
    expect(result).toMatchObject({
      ok: true,
      value: { correlationId: 'caller-corr-1' }
    });
    expect(store.snapshots[0]?.auditCorrelationId).toBe('audit-corr-1');
    await expect(
      service.upsertBySourceKey({
        source: 'fixture',
        sourceKey: 'party-email-correlation',
        kind: 'person',
        names: [{ display: 'Ada' }],
        contactPoints: [],
        addresses: [],
        correlationId: 'alice@example.com'
      })
    ).resolves.toEqual({
      ok: false,
      error: { code: 'invalid-input', retryable: false, correlationId: '' }
    });
    await expect(
      createCrmPartyDirectoryService({
        repository: repository(),
        lookupProtector: protector(),
        auditCorrelationIdFactory: { next: () => 'audit@example.com' }
      }).upsertBySourceKey({
        source: 'fixture',
        sourceKey: 'party-bad-audit',
        kind: 'person',
        names: [{ display: 'Ada' }],
        contactPoints: [],
        addresses: [],
        correlationId: 'caller-corr-2'
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: 'caller-corr-2'
      }
    });
  });

  it('enforces the physical 36-character party-id limit', async () => {
    const service = createCrmPartyDirectoryService({
      repository: repository(),
      lookupProtector: protector()
    });
    await expect(
      service.resolveCanonicalParty({
        partyId: 'x'.repeat(37),
        correlationId: 'corr-id'
      })
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'invalid-input',
        retryable: false,
        correlationId: 'corr-id'
      }
    });
  });

  it('keeps the optimistic party-version guard before destructive child deletes', () => {
    const source = readFileSync(
      'packages/modules/crm/src/server/repository.ts',
      'utf8'
    );
    const updateGuard = compactCode(source).indexOf(
      compactCode('const updated = await tx.update(crmParties)')
    );
    const childDelete = compactCode(source).indexOf(
      compactCode('await tx.delete(crmPartyNames)'),
      updateGuard
    );
    expect(updateGuard).toBeGreaterThanOrEqual(0);
    expect(childDelete).toBeGreaterThan(updateGuard);
  });

  it('fails closed for non-active parties before loading child PII', () => {
    const source = readFileSync(
      'packages/modules/crm/src/server/repository.ts',
      'utf8'
    );
    const stateGuard = compactCode(source).indexOf(
      compactCode("if (party.state !== 'active') {")
    );
    const childQuery = compactCode(source).indexOf(
      compactCode('database.select().from(crmPartyNames)'),
      stateGuard
    );
    expect(stateGuard).toBeGreaterThanOrEqual(0);
    expect(childQuery).toBeGreaterThan(stateGuard);
    expect(source).toContain("eq(crmParties.state, 'active')");
  });

  it('plans lookup-key rotation without changing content or party version', async () => {
    const rotatingProtector: CrmLookupProtector = {
      protect: vi.fn(async ({ namespace }) => ({
        currentKey: `v2:${namespace}`,
        activeKeys: [`v2:${namespace}`, `v1:${namespace}`]
      }))
    };
    const incoming = await normalizePartySnapshot(
      {
        source: 'fixture',
        sourceKey: 'party-rekey',
        kind: 'person',
        names: [{ display: 'Ada' }],
        contactPoints: [{ kind: 'email', value: 'ada@example.com' }],
        addresses: [{ street: 'Main 1', countryCode: 'PL' }],
        correlationId: 'caller-rekey'
      },
      rotatingProtector,
      undefined,
      'audit-rekey'
    );
    const first = buildCrmRekeyPlan(
      [
        {
          id: 'contact-1',
          kind: 'email',
          value: 'ada@example.com',
          lookupKey: 'v1:contact-email',
          lockVersion: 3
        }
      ],
      incoming.contactPoints,
      [{ addressId: 'address-1', lookupKey: 'v1:address', lockVersion: 7 }],
      incoming.addresses
    );
    expect(first).toEqual({
      valid: true,
      contacts: [
        {
          id: 'contact-1',
          expectedLookupKey: 'v1:contact-email',
          expectedLockVersion: 3,
          lookupKey: 'v2:contact-email'
        }
      ],
      addresses: [
        {
          addressId: 'address-1',
          expectedLookupKey: 'v1:address',
          expectedLockVersion: 7,
          lookupKey: 'v2:address'
        }
      ]
    });
    const converged = buildCrmRekeyPlan(
      [
        {
          id: 'contact-1',
          kind: 'email',
          value: 'ada@example.com',
          lookupKey: 'v2:contact-email',
          lockVersion: 4
        }
      ],
      incoming.contactPoints,
      [{ addressId: 'address-1', lookupKey: 'v2:address', lockVersion: 8 }],
      incoming.addresses
    );
    expect(converged).toEqual({ valid: true, contacts: [], addresses: [] });
    expect(resolveLockedRekey('v1:address', 'v2:address', 'v2:address')).toBe(
      'skip'
    );
    expect(resolveLockedRekey('v1:address', 'v2:address', 'v1:address')).toBe(
      'update'
    );
    expect(resolveLockedRekey('v1:address', 'v2:address', 'v3:address')).toBe(
      'conflict'
    );
  });

  it('maps invalid injected clock output to unavailable without exposing dependency errors', async () => {
    const service = createCrmPartyDirectoryService({
      repository: repository(),
      lookupProtector: protector(),
      clock: { now: () => new Date(Number.NaN) }
    });
    const result = await service.upsertBySourceKey({
      source: 'fixture',
      sourceKey: 'party-clock',
      kind: 'person',
      names: [{ display: 'Ada' }],
      contactPoints: [],
      addresses: [],
      correlationId: 'corr-clock'
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        retryable: true,
        correlationId: 'corr-clock'
      }
    });
  });

  it('normalizes a source-key snapshot, preserves display values, and emits PII-free audit metadata', async () => {
    const store = repository();
    const service = createCrmPartyDirectoryService({
      repository: store,
      lookupProtector: protector(['v2:email']),
      defaultPhoneCountry: 'PL',
      systemAuditMetadata: { systemActorId: 'operator-1' }
    });
    const result = await service.upsertBySourceKey({
      source: 'booking',
      sourceKey: 'reservation-1',
      kind: 'person',
      names: [{ given: 'Alice', family: 'Example' }],
      contactPoints: [{ kind: 'email', value: ' Alice@EXAMPLE.COM ' }],
      addresses: [{ street: 'Main 1', locality: 'Warsaw', countryCode: 'PL' }],
      correlationId: 'corr-3'
    });
    expect(result).toMatchObject({
      ok: true,
      value: { outcome: 'created', partyId: 'party-1' }
    });
    expect(store.snapshots[0]).toMatchObject({
      source: 'booking',
      sourceKey: 'reservation-1',
      contactPoints: [
        { value: 'Alice@EXAMPLE.COM', canonicalValue: 'Alice@example.com' }
      ],
      addresses: [{ line1: 'Main 1', locality: 'Warsaw', countryCode: 'PL' }]
    });
    const audit = buildCrmAuditEvent(
      'crm.party.create',
      'party-1',
      1,
      store.snapshots[0]!,
      {
        now: new Date('2026-08-22T00:00:00Z'),
        idFactory: { next: () => 'audit-1' },
        systemAuditMetadata: { systemActorId: 'operator-1' }
      }
    );
    expect(audit).toEqual(
      expect.objectContaining({
        entityId: 'party-1',
        correlationId: store.snapshots[0]!.auditCorrelationId,
        surface: 'system'
      })
    );
    const auditPayload = JSON.stringify(audit);
    expect(auditPayload).not.toContain('Alice');
    expect(auditPayload).not.toContain('example.com');
    expect(auditPayload).not.toContain('Main 1');
  });

  it('returns the exact core capability token from the provider factory', () => {
    const provider = createCrmPartyDirectoryProvider({
      database: {} as CrmDatabase,
      lookupProtector: protector()
    });
    expect(provider.capability).toBe(partyDirectoryCapability);
    expect(provider.capability.id).toBe('crm.party-directory');
    expect(provider.capability.version).toBe(1);
    expect(
      typeof (provider.value as PartyDirectoryContract).upsertBySourceKey
    ).toBe('function');
  });

  it('keeps audit evidence bounded and free of personal snapshot fields', () => {
    const snapshot = {
      kind: 'person' as const,
      names: [
        {
          given: 'Ada',
          purpose: 'display' as const,
          preferred: true,
          sortOrder: 0
        }
      ],
      contactPoints: [
        {
          kind: 'email' as const,
          value: 'Ada@example.com',
          canonicalValue: 'Ada@example.com',
          lookup: { currentKey: 'v1:key', activeKeys: ['v1:key'] },
          preferred: true,
          verified: true
        }
      ],
      addresses: [],
      source: 'fixture',
      sourceKey: 'party-a',
      correlationId: 'corr-a',
      auditCorrelationId: 'audit-corr-a'
    };
    const event = buildCrmAuditEvent(
      'crm.party.create',
      'party-1',
      1,
      snapshot,
      {
        now: new Date('2026-08-22T00:00:00Z'),
        idFactory: { next: () => 'audit-1' },
        systemAuditMetadata: {}
      }
    );
    expect(JSON.stringify(event)).not.toContain('Ada');
    expect(JSON.stringify(event)).not.toContain('example.com');
    expect(() =>
      buildCrmAuditEvent('crm.party.create', 'party-1', 1, snapshot, {
        now: new Date(),
        idFactory: { next: () => 'audit-1' },
        systemAuditMetadata: { systemActorId: 'bad\u0000actor' }
      })
    ).toThrow();
    expect(() =>
      buildCrmAuditEvent('crm.party.create', 'party-1', 0, snapshot, {
        now: new Date(),
        idFactory: { next: () => 'audit-1' },
        systemAuditMetadata: {}
      })
    ).toThrow();
    expect(() =>
      buildCrmAuditEvent('crm.party.create', 'party-1', 1, snapshot, {
        now: new Date(),
        idFactory: { next: () => 'audit-1' },
        systemAuditMetadata: { systemActorId: '' }
      })
    ).toThrow();
  });
});
