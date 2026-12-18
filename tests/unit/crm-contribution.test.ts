import type { SQL } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { profileManifest } from '../helpers/profile-recipes';
import { describe, expect, it, vi } from 'vitest';
import {
  dataSubjectIdentityCapability,
  dataSubjectRetentionParticipantCollection
} from '@carlinacms/core/data-subject-retention';
import {
  outboundCommunicationTimelineCapability,
  partyDirectoryCapability
} from '@carlinacms/core/private-domain-capabilities';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  composeSite,
  type SiteComposition
} from '@carlinacms/sveltekit/server/composition';
import { readCrmConfiguration } from '@carlinacms/module-crm/server/configuration';
import { crmContribution } from '@carlinacms/module-crm/server/contribution';
import type { CrmDatabase } from '@carlinacms/module-crm/server/database';

// The engine reads none of the site fields beyond localization and ids.
const site = {
  id: 'test-site',
  name: 'Test site',
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 1
      }
    ]
  }
} as unknown as SiteDefinition;

const testKey = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

function configuredEnvironment(
  overrides: Readonly<Record<string, string | undefined>> = {}
): Record<string, string | undefined> {
  return {
    CRM_DEFAULT_PHONE_COUNTRY: 'PL',
    CRM_LOOKUP_ACTIVE_KEY_ID: 'current',
    CRM_LOOKUP_KEYS_JSON: JSON.stringify([
      { id: 'current', key: testKey(1) },
      { id: 'retiring', key: testKey(2) }
    ]),
    CRM_RECTIFICATION_HMAC_KEY: testKey(3),
    ...overrides
  };
}

function composeCrmCms(options: {
  readonly database: () => unknown;
  readonly environment?: () => Record<string, string | undefined>;
  readonly operationRegistry?: () => ServerOperationRegistry;
}): SiteComposition {
  const modules = ['crm'];
  return composeSite({
    site,
    registry: { hasModule: (id: string) => modules.includes(id) },
    database: options.database,
    contributions: [crmContribution()],
    ...(options.environment ? { environment: options.environment } : {}),
    ...(options.operationRegistry
      ? { operationRegistry: options.operationRegistry }
      : {})
  });
}

/**
 * The storage runtime's probe text, rendered by the dialect a MySQL database
 * would use, so a test names tables without opening a connection.
 */
function probeSql(query: SQL): string {
  return new MySqlDialect().sqlToQuery(query).sql;
}

async function storageHealth(composition: SiteComposition, moduleId: string) {
  const runtime = composition.runtimes.find(
    (candidate) => candidate.moduleId === moduleId
  );
  const health = runtime?.health;
  if (!health) throw new Error(`The composition has no ${moduleId} runtime.`);
  return health();
}

describe('CRM reader', () => {
  it('uses keyed, domain-separated lookup and rectification protection with bounded rotation', async () => {
    const configuration = readCrmConfiguration(configuredEnvironment());
    const email = await configuration.lookupProtector.protect({
      namespace: 'contact-email',
      value: 'person@example.test'
    });
    const phone = await configuration.lookupProtector.protect({
      namespace: 'contact-phone',
      value: 'person@example.test'
    });
    const rectification =
      await configuration.rectificationFingerprintProtector.protect(
        'canonical-request'
      );

    expect(configuration.defaultPhoneCountry).toBe('PL');
    expect(email.currentKey).toMatch(/^[a-f0-9]{64}$/u);
    expect(email.activeKeys).toHaveLength(2);
    expect(email.activeKeys[0]).toBe(email.currentKey);
    expect(phone.currentKey).not.toBe(email.currentKey);
    expect(rectification).toMatch(/^[a-f0-9]{64}$/u);
    expect(rectification).not.toBe(email.currentKey);
  });

  it('rejects duplicate lookup material and lookup/rectification key reuse', () => {
    expect(() =>
      readCrmConfiguration(
        configuredEnvironment({
          CRM_LOOKUP_KEYS_JSON: JSON.stringify([
            { id: 'current', key: testKey(1) },
            { id: 'retiring', key: testKey(1) }
          ])
        })
      )
    ).toThrow(/lookup key material must be unique/u);
    expect(() =>
      readCrmConfiguration(
        configuredEnvironment({
          CRM_RECTIFICATION_HMAC_KEY: testKey(2)
        })
      )
    ).toThrow(/must differ from every lookup key/u);
    expect(() =>
      readCrmConfiguration(
        configuredEnvironment({
          CRM_RECTIFICATION_HMAC_KEY: testKey(1)
        })
      )
    ).toThrow(/must differ from every lookup key/u);
  });

  it.each([
    ['missing active id', { CRM_LOOKUP_ACTIVE_KEY_ID: undefined }],
    [
      'weak lookup key',
      {
        CRM_LOOKUP_KEYS_JSON: JSON.stringify([{ id: 'current', key: 'weak' }])
      }
    ],
    [
      'duplicate key ids',
      {
        CRM_LOOKUP_KEYS_JSON: JSON.stringify([
          { id: 'current', key: testKey(1) },
          { id: 'current', key: testKey(2) }
        ])
      }
    ],
    ['malformed keyring', { CRM_LOOKUP_KEYS_JSON: '{' }],
    ['unknown active key', { CRM_LOOKUP_ACTIVE_KEY_ID: 'missing' }],
    ['weak rectification key', { CRM_RECTIFICATION_HMAC_KEY: 'weak' }],
    ['invalid phone country', { CRM_DEFAULT_PHONE_COUNTRY: 'ZZ' }]
  ])(
    'rejects %s without accepting placeholder-like configuration',
    (_name, overrides) => {
      expect(() =>
        readCrmConfiguration(configuredEnvironment(overrides))
      ).toThrow(/CRM configuration is invalid|Default phone country/u);
    }
  );

  it('rejects the exact packaged placeholder configuration', async () => {
    const feature = await profileManifest('crm');
    expect(() => readCrmConfiguration(feature.env)).toThrow(
      /CRM configuration is invalid/u
    );
  });

  it('claims lookup and rectification key material under their own domains', () => {
    const claims: {
      readonly domain: string;
      readonly keys: readonly string[];
    }[] = [];
    readCrmConfiguration(configuredEnvironment(), (domain, keys) => {
      claims.push({
        domain,
        keys: keys.map((key) => Buffer.from(key).toString('base64url'))
      });
    });

    expect(claims.map((claim) => claim.domain)).toEqual([
      'crm.lookup',
      'crm.rectification'
    ]);
    expect(claims[0].keys).toEqual([testKey(1), testKey(2)]);
    expect(claims[1].keys).toEqual([testKey(3)]);
  });

  it('claims nothing when validation fails', () => {
    const claimKeys = vi.fn();
    expect(() =>
      readCrmConfiguration(
        configuredEnvironment({ CRM_RECTIFICATION_HMAC_KEY: testKey(1) }),
        claimKeys
      )
    ).toThrow(/must differ from every lookup key/u);
    expect(claimKeys).not.toHaveBeenCalled();
  });
});

describe('CRM contribution', () => {
  it('declares the private ports and the retention participant collection', () => {
    const contribution = crmContribution();
    expect(contribution.id).toBe('@carlinacms/module-crm');
    expect(contribution.moduleId).toBe('crm');
    expect(contribution.requires ?? []).toEqual([]);
    expect((contribution.provides ?? []).map((port) => port.id)).toEqual([
      'crm.party-directory',
      'privacy.data-subject-identity',
      'crm.outbound-communication-timeline'
    ]);
    expect((contribution.adds ?? []).map((added) => added.id)).toEqual([
      'privacy.data-subject-retention-participant'
    ]);
    expect(contribution.collects ?? []).toEqual([]);
  });

  it('composes without binding, touching the database, or reading the environment', () => {
    const database = vi.fn(() => ({}) as CrmDatabase);
    const environment = vi.fn(() => configuredEnvironment());
    const operationRegistry = vi.fn(() => stubRegistry());

    const composition = composeCrmCms({
      database,
      environment,
      operationRegistry
    });

    expect(database).not.toHaveBeenCalled();
    expect(environment).not.toHaveBeenCalled();
    expect(operationRegistry).not.toHaveBeenCalled();
    expect(composition.operations.map((operation) => operation.id)).toContain(
      'crm.party.list'
    );
    expect(composition.runtimes.map((runtime) => runtime.moduleId)).toContain(
      'crm'
    );
    expect(composition.adminScreens).toHaveLength(1);
    expect(composition.adminScreens[0].contribution).toBe('crm.admin.screen');
    expect(typeof composition.adminScreens[0].load).toBe('function');
    expect(Object.keys(composition.adminScreens[0].actions ?? {})).toContain(
      'create'
    );
  });

  it('binds once when the party directory port is first called', async () => {
    const database = vi.fn(() => ({}) as CrmDatabase);
    const composition = composeCrmCms({
      database,
      environment: () => configuredEnvironment()
    });
    const partyDirectory = composition.container.resolve(
      partyDirectoryCapability
    );

    expect(database).not.toHaveBeenCalled();
    const first = await partyDirectory.resolveCanonicalParty({
      partyId: '',
      correlationId: 'correlation-1'
    });
    expect(first.ok).toBe(false);
    expect(database).toHaveBeenCalledTimes(1);
    await partyDirectory.resolveCanonicalParty({
      partyId: '',
      correlationId: 'correlation-2'
    });
    expect(database).toHaveBeenCalledTimes(1);
  });

  it('provides the identity and timeline ports from the bound contribution', () => {
    const contribution = crmContribution();
    const composition = composeCrmCms({
      database: () => ({}) as CrmDatabase,
      environment: () => configuredEnvironment()
    });
    expect(contribution.id).toBe('@carlinacms/module-crm');
    expect(
      composition.container.resolve(dataSubjectIdentityCapability)
    ).toBeDefined();
    expect(
      composition.container.resolve(outboundCommunicationTimelineCapability)
    ).toBeDefined();
    expect(
      composition.collect(dataSubjectRetentionParticipantCollection)
    ).toHaveLength(1);
  });

  it('probes the CRM party table through its storage runtime', async () => {
    const execute = vi.fn<(query: SQL) => Promise<unknown>>(
      async () => undefined
    );
    const composition = composeCrmCms({
      database: () => ({ execute }) as unknown as CrmDatabase
    });

    await expect(storageHealth(composition, 'crm-storage')).resolves.toEqual([
      {
        id: 'crm.health.storage',
        status: 'ok',
        summary: 'CRM storage is available.'
      }
    ]);
    expect(execute.mock.calls.map(([query]) => probeSql(query))).toEqual([
      'select 1 from `crm_parties` limit 1'
    ]);
  });

  it('reports unavailable CRM storage when the probe rejects', async () => {
    const execute = vi.fn<(query: SQL) => Promise<unknown>>(async () => {
      throw new Error('crm_parties is missing');
    });
    const composition = composeCrmCms({
      database: () => ({ execute }) as unknown as CrmDatabase
    });

    const contributions = await storageHealth(composition, 'crm-storage');
    expect(contributions).toEqual([
      {
        id: 'crm.health.storage',
        status: 'error',
        summary: 'CRM storage is unavailable.'
      }
    ]);
    expect(JSON.stringify(contributions)).not.toContain('crm_parties');
  });
});

function stubRegistry(): ServerOperationRegistry {
  // The CRM screen is built, not run: the stub never serves an operation.
  return {
    cmsRegistry: {} as CmsRegistry,
    operations: [],
    has: () => false,
    get: () => undefined,
    invoke: async <TResult>(): Promise<TResult> => {
      return undefined as TResult;
    }
  };
}
