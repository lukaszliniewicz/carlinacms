import { describe, expect, it } from 'vitest';
import { consentCmsModule } from '@carlinacms/module-consent/definition';
import type { OperationDefinition } from '@carlinacms/core/cms-registry';
import { createServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import { createConsentCatalogueAdminOperationRegistrations } from '@carlinacms/module-consent/server/catalogue-admin-operations';
import {
  CONSENT_PUBLIC_VERSION_LABEL_PATTERN,
  createConsentCatalogueAdminService
} from '@carlinacms/module-consent/server/catalogue-admin-service';
import {
  computeConsentContentHash,
  type ConsentCatalogueAdminActor,
  type ConsentCatalogueAdminRepository,
  type ConsentCatalogueRepository,
  type ConsentDocumentLocalizationRecord,
  type ConsentDocumentRecord,
  type ConsentDocumentVersionRecord,
  type ConsentPurposeRecord
} from '@carlinacms/module-consent/server/contracts';
import { createConsentCatalogueRepository } from '@carlinacms/module-consent/server/catalogue-repository';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';

const now = new Date('2026-08-25T12:00:00.000Z');
const actor: ConsentCatalogueAdminActor = Object.freeze({
  userId: '11111111-1111-4111-8111-111111111111',
  ipAddress: '192.0.2.10',
  surface: 'admin'
});
const document: ConsentDocumentRecord = Object.freeze({
  id: 'doc-1',
  code: 'privacy-notice' as never,
  kind: 'privacy-notice',
  enabled: true,
  lockVersion: 2,
  createdAt: now,
  updatedAt: now
});
const version: ConsentDocumentVersionRecord = Object.freeze({
  id: 'version-1',
  documentId: document.id,
  versionLabel: '2026.08-r1',
  state: 'draft',
  effectiveAt: null,
  publishedAt: null,
  publishedBy: null,
  lockVersion: 3,
  createdAt: now,
  updatedAt: now
});
const localizationSource = {
  documentCode: document.code,
  versionLabel: version.versionLabel,
  locale: 'pl',
  title: 'Polityka prywatności',
  bodyHtml: '<p>Canonically stored legal prose.</p>'
};
const localization: ConsentDocumentLocalizationRecord = Object.freeze({
  id: 'localization-1',
  versionId: version.id,
  ...localizationSource,
  contentHash: computeConsentContentHash(localizationSource),
  lockVersion: 4,
  createdAt: now,
  updatedAt: now
});
const purpose: ConsentPurposeRecord = Object.freeze({
  id: 'purpose-1',
  code: 'analytics' as never,
  categoryCode: 'measurement' as never,
  policyCode: 'optional-consent' as never,
  labelMessageKey: 'consent.analytics.label',
  descriptionMessageKey: null,
  active: false,
  sortOrder: 1,
  lockVersion: 1,
  createdAt: now,
  updatedAt: now
});

function repository(
  overrides: Partial<ConsentCatalogueRepository> = {}
): ConsentCatalogueRepository {
  return {
    async listCatalogue() {
      return {
        documents: [document],
        versions: [version],
        localizations: [localization],
        purposes: [purpose]
      };
    },
    async readDocument() {
      return document;
    },
    async writeDocument() {
      return document;
    },
    async createDraftVersion() {
      return version;
    },
    async writeDraftLocalization() {
      return localization;
    },
    async publishVersion() {
      return {
        ...version,
        state: 'published' as const,
        lockVersion: 4,
        publishedAt: now,
        publishedBy: actor.userId
      };
    },
    async retireVersion() {
      return { ...version, state: 'retired' as const, lockVersion: 4 };
    },
    async writePurpose() {
      return purpose;
    },
    ...overrides
  };
}

function service(
  overrides: Partial<ConsentCatalogueAdminRepository> = {},
  activeLocales: readonly string[] = ['pl']
) {
  return createConsentCatalogueAdminService({
    repository: repository(overrides),
    activeLocales,
    sanitizer: {
      sanitize: ({ title, bodyHtml }) => ({
        title: title.replace(/\s+/gu, ' ').trim(),
        bodyHtml: bodyHtml.replace('<script>bad()</script>', '').trim()
      })
    }
  });
}

describe('Consent catalogue administration', () => {
  it('sanitizes at the private adapter boundary and persists exactly the canonical result', async () => {
    const calls: unknown[][] = [];
    const admin = service({
      async writeDraftLocalization(...args) {
        calls.push(args);
        return {
          ...localization,
          title: args[1].title,
          bodyHtml: args[1].bodyHtml
        };
      }
    });
    const result = await admin.writeDraftLocalization(
      version.id,
      {
        id: localization.id,
        locale: 'pl',
        title: '  Polityka   prywatności  ',
        bodyHtml: '<p>Canonical legal prose.</p><script>bad()</script>',
        expectedLockVersion: localization.lockVersion
      },
      actor
    );
    expect(result).toMatchObject({
      ok: true,
      data: {
        title: 'Polityka prywatności',
        bodyHtml: '<p>Canonical legal prose.</p>'
      }
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1]).toMatchObject({
      title: 'Polityka prywatności',
      bodyHtml: '<p>Canonical legal prose.</p>'
    });
    expect(JSON.stringify(calls[0])).not.toContain('<script>');
    expect(calls[0]?.[2]).toEqual(actor);
  });

  it('fails safely when canonicalization fails or returns malformed output', async () => {
    const failing = createConsentCatalogueAdminService({
      repository: repository(),
      activeLocales: ['pl'],
      sanitizer: {
        sanitize: () => {
          throw new Error('policy unavailable');
        }
      }
    });
    expect(
      await failing.writeDraftLocalization(
        version.id,
        {
          id: localization.id,
          locale: 'pl',
          title: 'Tytuł',
          bodyHtml: '<p>Treść</p>'
        },
        actor
      )
    ).toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    const malformed = createConsentCatalogueAdminService({
      repository: repository(),
      activeLocales: ['pl'],
      sanitizer: { sanitize: () => ({ title: '', bodyHtml: '' }) }
    });
    expect(
      await malformed.writeDraftLocalization(
        version.id,
        {
          id: localization.id,
          locale: 'pl',
          title: 'Tytuł',
          bodyHtml: '<p>Treść</p>'
        },
        actor
      )
    ).toMatchObject({ ok: false, status: 503, code: 'unavailable' });
  });

  it('requires strict public version labels before a draft mutation reaches storage', async () => {
    let calls = 0;
    const admin = service({
      async createDraftVersion() {
        calls += 1;
        return version;
      }
    });
    expect(CONSENT_PUBLIC_VERSION_LABEL_PATTERN.test('2026.08-r1')).toBe(true);
    expect(
      await admin.createDraftVersion(
        {
          id: 'version-2',
          documentId: document.id,
          versionLabel: '2026/08',
          expectedDocumentLockVersion: 2
        },
        actor
      )
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    expect(calls).toBe(0);
  });

  it('redacts canonical hashes from the private UI projection', async () => {
    const result = await service().listCatalogue(actor);
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toContain(localization.contentHash);
    expect(
      result.ok ? result.data.localizations[0] : undefined
    ).not.toHaveProperty('contentHash');
  });

  it('freezes stored sanitized snapshots only when every active locale is present exactly once', async () => {
    let published = 0;
    const absentLocale = service(
      {
        async publishVersion() {
          published += 1;
          return version;
        }
      },
      ['pl', 'en']
    );
    expect(
      await absentLocale.publishVersion(
        { versionId: version.id, expectedLockVersion: version.lockVersion },
        actor
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    expect(published).toBe(0);

    const duplicateLocale = service(
      {
        async publishVersion() {
          published += 1;
          return version;
        }
      },
      ['pl', 'pl']
    );
    expect(
      await duplicateLocale.publishVersion(
        { versionId: version.id, expectedLockVersion: version.lockVersion },
        actor
      )
    ).toMatchObject({ ok: false, status: 503, code: 'unavailable' });
    expect(published).toBe(0);
  });

  it('does not report a successful mutation or audit-capable actor for stale/conflicting writes', async () => {
    const actors: unknown[] = [];
    const admin = service({
      async writeDocument(_input, suppliedActor) {
        actors.push(suppliedActor);
        return null;
      }
    });
    expect(
      await admin.writeDocument(
        {
          id: document.id,
          code: document.code,
          kind: document.kind,
          enabled: true,
          expectedLockVersion: document.lockVersion
        },
        actor
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
    // A real repository inserts its audit only after this method has a written
    // row; the adapter never converts a null/stale outcome into success.
    expect(actors).toEqual([actor]);
  });

  it('keeps controller-owned purpose activation read-only in the admin contract', async () => {
    const result = await service().listCatalogue(actor);
    expect(result).toMatchObject({
      ok: true,
      data: { purposes: [{ code: 'analytics', active: false }] }
    });
    expect('writePurpose' in service()).toBe(false);
    expect(
      consentCmsModule.operations.some((operation) =>
        operation.id.startsWith('consent.purpose.')
      )
    ).toBe(false);
  });

  it('registers admin operations for the admin and MCP surfaces and rejects non-admin contexts', async () => {
    const registrations =
      createConsentCatalogueAdminOperationRegistrations(service());
    expect(registrations).toHaveLength(7);
    const read = registrations.find(
      (entry) => entry.id === 'consent.catalogue.read'
    )!;
    expect(() =>
      read.handler({}, {
        surface: 'frontend',
        principal: {
          kind: 'staff',
          userId: actor.userId,
          ipAddress: actor.ipAddress,
          isAdmin: false
        }
      } as never)
    ).toThrow(/administrator/u);
    const definition: readonly OperationDefinition[] =
      consentCmsModule.operations.filter(
        (operation) =>
          operation.id.startsWith('consent.') &&
          operation.id !== 'consent.preference.replace'
      );
    expect(definition).toHaveLength(7);
    const expectedScopes: Readonly<Record<string, string>> = {
      'consent.catalogue.read': 'consent:read',
      'consent.document.create': 'consent:write',
      'consent.document.update': 'consent:publish',
      'consent.document-version.create': 'consent:write',
      'consent.document-localization.save': 'consent:write',
      'consent.document-version.publish': 'consent:publish',
      'consent.document-version.retire': 'consent:publish'
    };
    for (const operation of definition) {
      expect(operation.policy).toMatchObject({
        audiences: ['staff', 'api'],
        role: 'admin',
        scopes: [expectedScopes[operation.id]]
      });
      expect(['automatic', 'human-confirmed']).toContain(
        operation.policy?.automation
      );
      expect(operation.adapters?.ui).toEqual(expect.any(Object));
      expect(operation.adapters?.mcp).toEqual(expect.any(Object));
      expect(operation.adapters).not.toHaveProperty('rest');
      expect(operation.adapters?.omitted?.rest).toEqual(expect.any(String));
    }
    expect(
      definition.find(
        (operation) => operation.id === 'consent.document-version.publish'
      )?.policy
    ).toMatchObject({
      sideEffect: 'immediate-live',
      automation: 'human-confirmed',
      attestation: 'operator'
    });
    expect(
      definition.find((operation) => operation.id === 'consent.catalogue.read')
        ?.policy
    ).toMatchObject({ automation: 'automatic' });
  });

  it('uses the registry-standard lockVersion envelope for every optimistic admin operation', async () => {
    const registrations =
      createConsentCatalogueAdminOperationRegistrations(service());
    const definitions = consentCmsModule.operations.filter(
      (operation) => operation.id !== 'consent.preference.replace'
    );
    const registry = createServerOperationRegistry(
      { operations: definitions } as never,
      registrations
    );
    const context = {
      surface: 'admin',
      principal: {
        kind: 'staff',
        userId: actor.userId,
        ipAddress: actor.ipAddress,
        isAdmin: true
      }
    } as never;
    const invocations: ReadonlyArray<
      readonly [string, Record<string, unknown>]
    > = [
      [
        'consent.document.update',
        { ...document, lockVersion: document.lockVersion }
      ],
      [
        'consent.document-version.create',
        {
          id: 'version-2',
          documentId: document.id,
          versionLabel: '2026.09',
          lockVersion: document.lockVersion
        }
      ],
      [
        'consent.document-localization.save',
        {
          versionId: version.id,
          input: {
            id: localization.id,
            locale: localization.locale,
            title: localization.title,
            bodyHtml: localization.bodyHtml
          },
          lockVersion: localization.lockVersion
        }
      ],
      [
        'consent.document-version.publish',
        { versionId: version.id, lockVersion: version.lockVersion }
      ],
      [
        'consent.document-version.retire',
        { versionId: version.id, lockVersion: version.lockVersion }
      ]
    ];
    for (const [id, input] of invocations) {
      await expect(registry.invoke(id, input, context)).resolves.toBeDefined();
      await expect(
        registry.invoke(
          id,
          { ...input, lockVersion: undefined, unexpected: true },
          context
        )
      ).resolves.toBeDefined();
      const { lockVersion: _omitted, ...withoutLock } = input;
      await expect(
        registry.invoke(id, withoutLock, context)
      ).rejects.toMatchObject({
        status: 400,
        code: 'missing_lock_version'
      });
    }
  });

  it('refuses a stale publication only after the localisation checks', async () => {
    // A draft at version 1, asked for with version 2, and only one of the two
    // stored localisations supplied: correcting the version alone could not
    // make this request succeed, so it is a plain refusal, not a stale one.
    const draft = { ...version, lockVersion: 1 };
    const updates: unknown[] = [];
    const selects: unknown[][] = [
      [draft],
      [document],
      [draft],
      [localization, { ...localization, id: 'localization-2', locale: 'en' }]
    ];
    const query = (): Record<string, unknown> => {
      const chain: Record<string, unknown> = {
        from: () => chain,
        where: () => chain,
        limit: () => chain,
        for: () => chain,
        then: (
          resolve: (value: unknown[]) => unknown,
          reject?: (reason: unknown) => unknown
        ) => Promise.resolve(selects.shift() ?? []).then(resolve, reject)
      };
      return chain;
    };
    const repository = createConsentCatalogueRepository({
      database: {
        transaction: async (callback: (tx: unknown) => unknown) =>
          callback({
            select: query,
            update: () => ({
              set: () => ({
                where: async () => {
                  updates.push(1);
                  return [{ affectedRows: 1 }];
                }
              })
            }),
            insert: () => ({ values: async () => undefined })
          })
      } as never,
      clock: { now: () => now }
    });

    const result = await repository.publishVersion(
      {
        versionId: version.id,
        actorId: actor.userId,
        expectedLockVersion: 2,
        localizations: [
          {
            id: localization.id,
            locale: localization.locale,
            title: localization.title,
            bodyHtml: localization.bodyHtml
          }
        ]
      },
      actor
    );

    expect(result).toBeNull();
    expect(updates).toHaveLength(0);
  });

  it('writes the MCP surface, credential and attestation into the catalogue audit payload', async () => {
    const inserted: { readonly table: unknown; readonly values: unknown }[] =
      [];
    const selects: unknown[][] = [[], [], [document]];
    const query = (): Record<string, unknown> => {
      const chain: Record<string, unknown> = {
        from: () => chain,
        where: () => chain,
        limit: () => chain,
        for: () => chain,
        then: (
          resolve: (value: unknown[]) => unknown,
          reject?: (reason: unknown) => unknown
        ) => Promise.resolve(selects.shift() ?? []).then(resolve, reject)
      };
      return chain;
    };
    const tx = {
      select: query,
      insert: (table: unknown) => ({
        values: (values: unknown) => {
          inserted.push({ table, values });
          return Promise.resolve();
        }
      })
    };
    const repository = createConsentCatalogueRepository({
      database: {
        transaction: async (callback: (value: typeof tx) => unknown) =>
          callback(tx)
      } as never,
      clock: { now: () => now }
    });
    const input = {
      id: document.id,
      code: document.code,
      kind: 'privacy-notice' as const,
      enabled: true
    };

    await repository.writeDocument(input, {
      userId: 'consent-mcp-admin',
      ipAddress: '192.0.2.10',
      surface: 'mcp',
      credentialId: 'consent-mcp-test-credential',
      operatorAttested: true
    });
    const mcpAudit = inserted.find((item) => item.table === auditEvents);
    expect(mcpAudit?.values).toMatchObject({
      actorId: 'consent-mcp-admin',
      action: 'consent.document.create',
      payload: {
        documentCode: 'privacy-notice',
        surface: 'mcp',
        credentialId: 'consent-mcp-test-credential',
        operatorAttested: true
      }
    });

    inserted.length = 0;
    selects.push([], [], [document]);
    await repository.writeDocument(input, actor);
    const adminAudit = inserted.find((item) => item.table === auditEvents);
    expect(adminAudit?.values).toMatchObject({
      actorId: actor.userId,
      action: 'consent.document.create',
      payload: { documentCode: 'privacy-notice', surface: 'admin' }
    });
    const adminPayload = (
      adminAudit?.values as { payload: Record<string, unknown> }
    ).payload;
    expect(adminPayload).not.toHaveProperty('credentialId');
    expect(adminPayload).not.toHaveProperty('operatorAttested');
  });
});
