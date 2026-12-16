import { describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import {
  createCrmAdminActions,
  loadAdminCrm,
  crmPartyInputFromForm,
  crmSubmittedDraftFromForm
} from '@carlinacms/module-crm/server/admin';
import {
  createCrmAdminService,
  type CrmAdminService
} from '@carlinacms/module-crm/server/admin-service';
import { CRM_MANUAL_SOURCE } from '@carlinacms/module-crm/server/admin-contracts';
import { createCrmAdminRepository } from '@carlinacms/module-crm/server/admin-repository';
import {
  crmParties,
  crmPartyMergeRedirects
} from '@carlinacms/module-crm/server/db-schema';
import { createCrmOperationRegistrations } from '@carlinacms/module-crm/server/operations';
import { buildCrmAuditEvent } from '@carlinacms/module-crm/server/repository';
import {
  createServerOperationRegistry,
  operationContextFromEditor,
  operationContextFromGuest
} from '@carlinacms/sveltekit/server/operations';

const clock = new Date('2026-08-22T12:00:00.000Z');

function service() {
  return {
    list: vi.fn<CrmAdminService['list']>(async () => ({
      ok: true,
      status: 200,
      data: { items: [] }
    })),
    read: vi.fn<CrmAdminService['read']>(async () => ({
      ok: false,
      status: 404,
      message: 'missing'
    })),
    findCandidates: vi.fn<CrmAdminService['findCandidates']>(async () => ({
      ok: true,
      status: 200,
      data: []
    })),
    create: vi.fn<CrmAdminService['create']>(async () => ({
      ok: true,
      status: 201,
      data: { partyId: 'party-1', version: 1, outcome: 'created' }
    })),
    update: vi.fn<CrmAdminService['update']>(async () => ({
      ok: true,
      status: 200,
      data: { partyId: 'party-1', version: 2, outcome: 'updated' }
    })),
    listInteractions: vi.fn<CrmAdminService['listInteractions']>(async () => ({
      ok: true,
      status: 200,
      data: { items: [] }
    })),
    createInteraction: vi.fn<CrmAdminService['createInteraction']>(
      async () => ({
        ok: true,
        status: 201,
        data: {
          interaction: {
            id: 'interaction-1',
            kind: 'note',
            occurredAt: clock.toISOString(),
            title: 'Fixture note',
            body: '',
            locale: null,
            sensitivity: 'personal',
            actorId: 'admin-1'
          },
          outcome: 'created'
        }
      })
    ),
    readAssociations: vi.fn<CrmAdminService['readAssociations']>(async () => ({
      ok: false,
      status: 503,
      message: 'unavailable'
    })),
    replaceTags: vi.fn<CrmAdminService['replaceTags']>(async () => ({
      ok: false,
      status: 503,
      message: 'unavailable'
    })),
    replaceRelationships: vi.fn<CrmAdminService['replaceRelationships']>(
      async () => ({ ok: false, status: 503, message: 'unavailable' })
    ),
    prepareMerge: vi.fn<CrmAdminService['prepareMerge']>(async () => ({
      ok: false,
      status: 404,
      message: 'missing'
    })),
    applyMerge: vi.fn<CrmAdminService['applyMerge']>(async () => ({
      ok: false,
      status: 409,
      message: 'stale'
    }))
  };
}

function registryFor(implementation: ReturnType<typeof service>) {
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [coreCmsModule, crmCmsModule]
  });
  return createServerOperationRegistry(cmsRegistry, [
    ...cmsRegistry.operations
      .filter((operation) => operation.moduleId !== 'crm')
      .map((operation) => ({
        id: operation.id,
        handler: async () => ({ ok: true })
      })),
    ...createCrmOperationRegistrations(implementation)
  ]);
}

describe('CRM administrator operations', () => {
  it('declares administrator operations for the admin surface and MCP with scoped policies', () => {
    const operations = crmCmsModule.operations ?? [];
    expect(operations.map((operation) => operation.id)).toEqual([
      'crm.party.list',
      'crm.party.read',
      'crm.party.find-candidates',
      'crm.party.create',
      'crm.party.update',
      'crm.interaction.list',
      'crm.interaction.create',
      'crm.party.associations.read',
      'crm.party.tags.replace',
      'crm.party.relationships.replace',
      'crm.party.merge.prepare',
      'crm.party.merge.apply'
    ]);
    const expectedScopes: Readonly<Record<string, readonly string[]>> = {
      'crm.party.list': ['crm:read'],
      'crm.party.read': ['crm:read'],
      'crm.party.find-candidates': ['crm:read'],
      'crm.party.create': ['crm:write'],
      'crm.party.update': ['crm:write'],
      'crm.interaction.list': ['crm:read'],
      'crm.interaction.create': ['crm:write'],
      'crm.party.associations.read': ['crm:read'],
      'crm.party.tags.replace': ['crm:write'],
      'crm.party.relationships.replace': ['crm:write'],
      'crm.party.merge.prepare': ['crm:write'],
      'crm.party.merge.apply': ['crm:write', 'crm:privacy']
    };
    for (const operation of operations) {
      const isMergeApply = operation.id === 'crm.party.merge.apply';
      expect(operation.policy).toMatchObject({
        audiences: ['staff', 'api'],
        role: 'admin',
        scopes: expectedScopes[operation.id],
        automation: isMergeApply ? 'human-confirmed' : 'automatic'
      });
      if (isMergeApply) {
        expect(operation.policy?.attestation).toBe('operator');
      } else {
        expect(operation.policy?.attestation).toBeUndefined();
      }
      expect(operation.policy?.dataClassification).toBe(
        operation.id.startsWith('crm.party.merge.') ? 'restricted' : 'personal'
      );
      expect(operation.adapters?.ui).toEqual(expect.any(Object));
      expect(operation.adapters?.mcp).toEqual({
        name: operation.id.replace(/[.-]/gu, '_'),
        title: expect.any(String)
      });
      expect(operation.adapters?.omitted?.rest).toEqual(expect.any(String));
      expect(operation.adapters?.rest).toBeUndefined();
    }
    expect(
      operations
        .filter((operation) => operation.kind === 'command')
        .map((operation) => operation.policy)
    ).toEqual([
      expect.objectContaining({
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: false
      }),
      expect.objectContaining({
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: true
      }),
      expect.objectContaining({
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: false
      }),
      expect.objectContaining({
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: true
      }),
      expect.objectContaining({
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: true
      }),
      expect.objectContaining({
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: false,
        dataClassification: 'restricted'
      }),
      expect.objectContaining({
        sideEffect: 'destructive',
        idempotency: 'required',
        // Dual expected-version locks are service-enforced; see definition.ts.
        optimisticLock: false,
        dataClassification: 'restricted'
      })
    ]);
  });

  it('rejects non-administrators and non-admin surfaces before invoking staff handlers', async () => {
    const implementation = service();
    const registry = registryFor(implementation);
    await expect(
      registry.invoke(
        'crm.party.list',
        {},
        operationContextFromEditor(
          {
            user: { id: 'editor-1' },
            isAdmin: false
          },
          '127.0.0.1'
        )
      )
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      registry.invoke(
        'crm.party.list',
        {},
        operationContextFromGuest({
          guestId: 'guest-1',
          sessionId: 'session-1',
          entitlements: [],
          ipAddress: '127.0.0.1'
        })
      )
    ).rejects.toMatchObject({ status: 403 });
    expect(implementation.list).not.toHaveBeenCalled();

    const handler = createCrmOperationRegistrations(implementation).find(
      (registration) => registration.id === 'crm.party.list'
    )!;
    expect(() =>
      handler.handler(
        {},
        operationContextFromEditor(
          {
            user: { id: 'admin-1' },
            isAdmin: true
          },
          '127.0.0.1',
          'frontend'
        )
      )
    ).toThrow('admin surface');
  });

  it('passes server-derived administrator identity to the staff service', async () => {
    const implementation = service();
    const registry = registryFor(implementation);
    await registry.invoke(
      'crm.party.create',
      {
        input: { kind: 'person', names: [], contactPoints: [], addresses: [] },
        createRequestId: 'server-issued-request-1'
      },
      operationContextFromEditor(
        { user: { id: 'admin-1' }, isAdmin: true },
        '2001:db8::1'
      )
    );
    expect(implementation.create).toHaveBeenCalledWith(
      expect.any(Object),
      'server-issued-request-1',
      { userId: 'admin-1', ipAddress: '2001:db8::1', surface: 'admin' }
    );
  });

  it('lets an administrator apply a reviewed merge through the registry', async () => {
    // Regression: the operation once declared optimisticLock without a
    // top-level lockVersion, so the registry refused it on every surface.
    const implementation = service();
    const registry = registryFor(implementation);
    await registry.invoke(
      'crm.party.merge.apply',
      {
        survivorPartyId: 'party-1',
        loserPartyId: 'party-2',
        survivorExpectedVersion: 3,
        loserExpectedVersion: 5,
        planHash: 'a'.repeat(64),
        reviewToken: 'raw-token',
        requestId: 'apply-request-1'
      },
      operationContextFromEditor(
        { user: { id: 'admin-1' }, isAdmin: true },
        '2001:db8::1'
      )
    );
    expect(implementation.applyMerge).toHaveBeenCalledTimes(1);
  });

  it('keeps merge receipt and apply commands on the administrator-only operation boundary', async () => {
    const implementation = service();
    const registry = registryFor(implementation);
    await registry.invoke(
      'crm.party.merge.prepare',
      {
        survivorPartyId: 'party-1',
        loserPartyId: 'party-2',
        requestId: 'prepare-request-1'
      },
      operationContextFromEditor(
        { user: { id: 'admin-1' }, isAdmin: true },
        '2001:db8::1'
      )
    );
    expect(implementation.prepareMerge).toHaveBeenCalledWith(
      {
        survivorPartyId: 'party-1',
        loserPartyId: 'party-2',
        requestId: 'prepare-request-1'
      },
      { userId: 'admin-1', ipAddress: '2001:db8::1', surface: 'admin' }
    );
    await expect(
      registry.invoke(
        'crm.party.merge.apply',
        {
          survivorPartyId: 'party-1',
          loserPartyId: 'party-2',
          survivorExpectedVersion: 1,
          loserExpectedVersion: 1,
          planHash: 'a'.repeat(64),
          reviewToken: 'raw-token',
          requestId: 'apply-request-1'
        },
        operationContextFromGuest({
          guestId: 'guest-1',
          sessionId: 'session-1',
          entitlements: [],
          ipAddress: '127.0.0.1'
        })
      )
    ).rejects.toMatchObject({ status: 403 });
    expect(implementation.applyMerge).not.toHaveBeenCalled();
  });

  it('preserves repeated form element order and unchecked verification state', () => {
    const form = new FormData();
    form.set('kind', 'person');
    form.append('nameDisplay', 'Ada Lovelace');
    form.append('nameGiven', 'Ada');
    form.append('nameFamily', 'Lovelace');
    form.append('contactKind', 'email');
    form.append('contactValue', 'ada@example.test');
    form.append('contactKind', 'phone');
    form.append('contactValue', '+48123123123');
    form.set('contactVerified-1', 'true');
    form.append('addressStreet', '1 Analytical Engine Way');
    form.append('addressCountryCode', 'PL');
    const input = crmPartyInputFromForm(form);
    expect(input.contactPoints).toEqual([
      { kind: 'email', value: 'ada@example.test', verified: false },
      { kind: 'phone', value: '+48123123123', verified: true }
    ]);
    expect(input.addresses).toEqual([
      expect.objectContaining({
        street: '1 Analytical Engine Way',
        countryCode: 'PL'
      })
    ]);
  });

  it('creates PII-free staff audit evidence from trusted actor and IP metadata', () => {
    const event = buildCrmAuditEvent(
      'crm.party.create',
      'party-1',
      1,
      {
        kind: 'person',
        names: [
          {
            display: 'Ada Lovelace',
            purpose: 'display',
            preferred: true,
            sortOrder: 0
          }
        ],
        contactPoints: [],
        addresses: [],
        source: 'crm.manual',
        sourceKey: 'not-exposed',
        correlationId: 'caller-1',
        auditCorrelationId: 'provider-1'
      },
      {
        now: clock,
        idFactory: { next: () => 'unused' },
        staffAuditMetadata: { actorId: 'admin-1', ipAddress: '127.0.0.1' }
      }
    );
    expect(event).toMatchObject({
      actorId: 'admin-1',
      ipAddress: '127.0.0.1',
      surface: 'admin'
    });
    expect(event).not.toHaveProperty('credentialId');
    expect(event).not.toHaveProperty('operatorAttested');
    expect(JSON.stringify(event)).not.toContain('Ada Lovelace');
    expect(JSON.stringify(event)).not.toContain('not-exposed');
  });

  it('records the MCP surface, credential and attestation in staff audit evidence', () => {
    const snapshot = {
      kind: 'person' as const,
      names: [],
      contactPoints: [],
      addresses: [],
      source: 'crm.manual',
      sourceKey: 'not-exposed',
      correlationId: 'caller-1',
      auditCorrelationId: 'provider-1'
    };
    const attested = buildCrmAuditEvent(
      'crm.party.create',
      'party-1',
      1,
      snapshot,
      {
        now: clock,
        idFactory: { next: () => 'unused' },
        staffAuditMetadata: {
          actorId: 'crm-mcp-admin',
          ipAddress: '127.0.0.1',
          surface: 'mcp',
          credentialId: 'crm-mcp-test-credential',
          operatorAttested: true
        }
      }
    );
    expect(attested).toMatchObject({
      actorId: 'crm-mcp-admin',
      surface: 'mcp',
      credentialId: 'crm-mcp-test-credential',
      operatorAttested: true
    });

    const unattested = buildCrmAuditEvent(
      'crm.party.create',
      'party-1',
      1,
      snapshot,
      {
        now: clock,
        idFactory: { next: () => 'unused' },
        staffAuditMetadata: {
          actorId: 'crm-mcp-admin',
          ipAddress: '127.0.0.1',
          surface: 'mcp',
          credentialId: 'crm-mcp-test-credential'
        }
      }
    );
    expect(unattested).toMatchObject({
      surface: 'mcp',
      credentialId: 'crm-mcp-test-credential'
    });
    expect(unattested).not.toHaveProperty('operatorAttested');
  });

  it('fails closed before touching persistence when the administrator context is malformed', async () => {
    const service = createCrmAdminService({
      database: {} as never,
      lookupProtector: {
        protect: async () => ({ currentKey: 'key', activeKeys: ['key'] })
      }
    });
    await expect(
      service.list(
        {},
        {
          userId: 'admin-1',
          ipAddress: '',
          surface: 'admin'
        }
      )
    ).resolves.toEqual(expect.objectContaining({ ok: false, status: 400 }));
  });

  it('uses the internal manual source and a server-issued request key without exposing source keys in reads', async () => {
    const upsertBySourceKey = vi.fn(async (snapshot: any) => ({
      ok: true as const,
      value: {
        outcome: 'created' as const,
        partyId: 'party-1',
        version: 1,
        source: snapshot.source,
        sourceKey: snapshot.sourceKey,
        correlationId: snapshot.correlationId
      }
    }));
    const adminRepository = {
      list: vi.fn(),
      read: vi.fn(async () => ({
        id: 'party-1',
        kind: 'person' as const,
        state: 'active' as const,
        displayName: 'Ada Lovelace',
        version: 1,
        updatedAt: clock.toISOString(),
        names: [],
        contactPoints: [],
        addresses: [],
        sourceCount: 1,
        editable: true
      })),
      manualSourceKey: vi.fn(async () => 'server-issued-request-1'),
      findCandidates: vi.fn()
    };
    const service = createCrmAdminService({
      database: {} as never,
      lookupProtector: {
        protect: async () => ({ currentKey: 'key', activeKeys: ['key'] })
      },
      adminRepository: adminRepository as never,
      directoryRepository: { upsertBySourceKey } as never,
      auditCorrelationIdFactory: { next: () => 'provider-correlation-1' }
    });
    const actor = {
      userId: 'admin-1',
      ipAddress: '127.0.0.1',
      surface: 'admin' as const
    };
    await expect(
      service.create(
        {
          kind: 'person',
          names: [{ display: 'Ada Lovelace' }],
          contactPoints: [],
          addresses: []
        },
        'server-issued-request-1',
        actor
      )
    ).resolves.toMatchObject({ ok: true, status: 201 });
    expect(upsertBySourceKey).toHaveBeenCalledWith(
      expect.objectContaining({
        source: CRM_MANUAL_SOURCE,
        sourceKey: 'server-issued-request-1',
        correlationId: 'provider-correlation-1',
        auditCorrelationId: 'provider-correlation-1'
      }),
      expect.objectContaining({
        staffAuditMetadata: {
          actorId: 'admin-1',
          ipAddress: '127.0.0.1',
          surface: 'admin'
        }
      })
    );
    const read = await service.read('party-1', actor);
    expect(read).toMatchObject({ ok: true });
    expect(JSON.stringify(read)).not.toContain('server-issued-request-1');

    await expect(
      service.create(
        {
          kind: 'person',
          names: [{ display: 'Ada Lovelace' }],
          contactPoints: [],
          addresses: []
        },
        'server-issued-request-2',
        {
          userId: 'crm-mcp-admin',
          ipAddress: '127.0.0.1',
          surface: 'mcp',
          credentialId: 'crm-mcp-test-credential',
          operatorAttested: true
        }
      )
    ).resolves.toMatchObject({ ok: true, status: 201 });
    expect(upsertBySourceKey).toHaveBeenLastCalledWith(
      expect.any(Object),
      expect.objectContaining({
        staffAuditMetadata: {
          actorId: 'crm-mcp-admin',
          ipAddress: '127.0.0.1',
          surface: 'mcp',
          credentialId: 'crm-mcp-test-credential',
          operatorAttested: true
        }
      })
    );
  });

  it('fails closed on read-only records and optimistic-write conflicts', async () => {
    const upsertBySourceKey = vi.fn(async () => ({
      ok: false as const,
      error: {
        code: 'conflict' as const,
        retryable: false,
        correlationId: 'provider-correlation-1'
      }
    }));
    const manualSourceKey = vi.fn(async () => null);
    const service = createCrmAdminService({
      database: {} as never,
      lookupProtector: {
        protect: async () => ({ currentKey: 'key', activeKeys: ['key'] })
      },
      adminRepository: { manualSourceKey } as never,
      directoryRepository: { upsertBySourceKey } as never
    });
    const actor = {
      userId: 'admin-1',
      ipAddress: '127.0.0.1',
      surface: 'admin' as const
    };
    await expect(
      service.update(
        'party-1',
        {
          kind: 'person',
          names: [{ display: 'Ada Lovelace' }],
          contactPoints: [],
          addresses: []
        },
        1,
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 409 });
    expect(upsertBySourceKey).not.toHaveBeenCalled();
  });

  it('keeps the form action on the admin authorization and registry boundary', async () => {
    const invoke = vi.fn(async () => ({
      ok: true,
      status: 201,
      data: { partyId: 'party-1' }
    }));
    const form = new FormData();
    form.set('kind', 'person');
    form.set('nameDisplay', 'Ada Lovelace');
    form.set('contactKind', 'email');
    form.set('contactValue', 'ada@example.test');
    form.set('addressStreet', '1 Analytical Engine Way');
    form.set('addressCountryCode', 'PL');
    form.set('createRequestId', 'server-issued-request-1');
    const actions = createCrmAdminActions({ invoke } as never);
    await expect(
      actions.create({
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        request: new Request('http://localhost/admin/crm', {
          method: 'POST',
          body: form
        })
      } as never)
    ).rejects.toMatchObject({
      status: 303,
      location: '/admin/crm?partyId=party-1'
    });
    expect(invoke).toHaveBeenCalledWith(
      'crm.party.create',
      expect.objectContaining({
        createRequestId: 'server-issued-request-1',
        input: expect.objectContaining({ kind: 'person' })
      }),
      expect.objectContaining({ surface: 'admin' })
    );
  });

  it('keeps a merge review secret only in the bounded apply-form result and discards it after a conflict', async () => {
    const prepareInvoke = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: {
        survivor: { partyId: 'party-1', expectedVersion: 4 },
        loser: { partyId: 'party-2', expectedVersion: 3 },
        planHash: 'a'.repeat(64),
        reviewToken: 'raw-review-secret',
        expiresAt: clock.toISOString(),
        plan: {
          counts: {
            names: 2,
            contacts: 1,
            addresses: 0,
            sources: 1,
            tags: 0,
            interactions: 1
          }
        }
      }
    }));
    const prepareForm = new FormData();
    prepareForm.set('selectedPartyId', 'party-1');
    prepareForm.set('candidatePartyId', 'party-2');
    prepareForm.set('survivorChoice', 'selected');
    prepareForm.set('mergePrepareRequestId', 'prepare-request-1');
    const actions = createCrmAdminActions(
      { invoke: prepareInvoke } as never,
      () => 'merge-request-1'
    );
    await expect(
      actions.prepareMerge({
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        request: new Request('http://localhost/admin/crm', {
          method: 'POST',
          body: prepareForm
        })
      } as never)
    ).resolves.toMatchObject({
      mergeReview: {
        reviewToken: 'raw-review-secret',
        requestId: 'merge-request-1',
        planHash: 'a'.repeat(64)
      }
    });
    expect(prepareInvoke).toHaveBeenCalledWith(
      'crm.party.merge.prepare',
      {
        survivorPartyId: 'party-1',
        loserPartyId: 'party-2',
        requestId: 'prepare-request-1'
      },
      expect.objectContaining({ surface: 'admin' })
    );

    const applyInvoke = vi.fn(async () => ({
      ok: false,
      status: 409,
      message: 'stale review secret'
    }));
    const applyForm = new FormData();
    for (const [name, value] of Object.entries({
      selectedPartyId: 'party-1',
      candidatePartyId: 'party-2',
      survivorChoice: 'selected',
      survivorPartyId: 'party-1',
      loserPartyId: 'party-2',
      survivorExpectedVersion: '4',
      loserExpectedVersion: '3',
      planHash: 'a'.repeat(64),
      reviewToken: 'raw-review-secret',
      requestId: 'merge-request-1',
      mergeAcknowledged: 'true'
    }))
      applyForm.set(name, value);
    const applyActions = createCrmAdminActions({
      invoke: applyInvoke
    } as never);
    const apply = await applyActions.applyMerge({
      locals: {
        user: { id: 'admin-1', role: 'admin' },
        session: { id: 'session-1' }
      },
      getClientAddress: () => '127.0.0.1',
      request: new Request('http://localhost/admin/crm', {
        method: 'POST',
        body: applyForm
      })
    } as never);
    expect(JSON.stringify(apply)).not.toContain('raw-review-secret');
    expect(JSON.stringify(apply)).not.toContain('merge-request-1');
    expect(apply).toMatchObject({
      status: 409,
      data: {
        mergeValues: { selectedPartyId: 'party-1', candidatePartyId: 'party-2' }
      }
    });
  });

  it('starts a fresh prepare attempt after an unrecoverable duplicate receipt command', async () => {
    const invoke = vi.fn(async () => ({
      ok: false,
      status: 409,
      message: 'duplicate'
    }));
    const form = new FormData();
    form.set('selectedPartyId', 'party-1');
    form.set('candidatePartyId', 'party-2');
    form.set('survivorChoice', 'candidate');
    form.set('mergePrepareRequestId', 'prepare-request-duplicate');
    const result = await createCrmAdminActions({
      invoke
    } as never).prepareMerge({
      locals: {
        user: { id: 'admin-1', role: 'admin' },
        session: { id: 'session-1' }
      },
      getClientAddress: () => '127.0.0.1',
      request: new Request('http://localhost/admin/crm', {
        method: 'POST',
        body: form
      })
    } as never);
    expect(result).toMatchObject({
      status: 409,
      data: {
        mergeValues: {
          selectedPartyId: 'party-1',
          candidatePartyId: 'party-2',
          survivorChoice: 'candidate'
        }
      }
    });
    expect(JSON.stringify(result)).not.toContain('prepare-request-duplicate');
  });

  it('preserves bounded merge choices and explains a capacity refusal', async () => {
    const invoke = vi.fn(async () => ({
      ok: false,
      status: 413,
      message: 'internal capacity detail'
    }));
    const form = new FormData();
    form.set('selectedPartyId', 'party-1');
    form.set('candidatePartyId', 'party-2');
    form.set('survivorChoice', 'selected');
    form.set('mergePrepareRequestId', 'prepare-request-capacity');
    const result = await createCrmAdminActions({
      invoke
    } as never).prepareMerge({
      locals: {
        user: { id: 'admin-1', role: 'admin' },
        session: { id: 'session-1' }
      },
      getClientAddress: () => '127.0.0.1',
      request: new Request('http://localhost/admin/crm', {
        method: 'POST',
        body: form
      })
    } as never);
    expect(result).toMatchObject({
      status: 413,
      data: {
        message:
          'This merge exceeds the supported CRM record limits. Rectify the parties before reviewing it again.',
        mergeValues: {
          selectedPartyId: 'party-1',
          candidatePartyId: 'party-2',
          prepareRequestId: 'prepare-request-capacity'
        }
      }
    });
    expect(JSON.stringify(result)).not.toContain('internal capacity detail');
  });

  it('normalizes note text and passes trusted actor/IP metadata to the timeline repository', async () => {
    const createInteraction = vi.fn(async (request: any) => ({
      outcome: 'created' as const,
      interaction: {
        id: 'interaction-1',
        kind: 'note' as const,
        occurredAt: clock.toISOString(),
        title: request.title,
        body: request.body,
        locale: null,
        sensitivity: 'personal' as const,
        actorId: request.actorId
      }
    }));
    const service = createCrmAdminService({
      database: {} as never,
      lookupProtector: {
        protect: async () => ({ currentKey: 'key', activeKeys: ['key'] })
      },
      interactionRepository: {
        createInteraction,
        listInteractions: vi.fn()
      } as never,
      idFactory: { next: () => 'interaction-id-1' },
      auditCorrelationIdFactory: {
        next: () => 'provider-interaction-correlation'
      },
      clock: { now: () => clock }
    });
    const actor = {
      userId: 'admin-1',
      ipAddress: '2001:db8::1',
      surface: 'admin' as const
    };
    await expect(
      service.createInteraction(
        'party-1',
        { title: '  Cafe\u0301  ', body: 'Line one\r\nLine two' },
        'server-issued-note-request',
        actor
      )
    ).resolves.toMatchObject({ ok: true, status: 201 });
    expect(createInteraction).toHaveBeenCalledWith(
      expect.objectContaining({
        partyId: 'party-1',
        requestId: 'server-issued-note-request',
        title: 'Café',
        body: 'Line one\nLine two',
        actorId: actor.userId,
        ipAddress: actor.ipAddress,
        auditCorrelationId: 'provider-interaction-correlation'
      })
    );
  });

  it('rejects note controls and Unicode/UTF-8 overflow before persistence', async () => {
    const createInteraction = vi.fn();
    const service = createCrmAdminService({
      database: {} as never,
      lookupProtector: {
        protect: async () => ({ currentKey: 'key', activeKeys: ['key'] })
      },
      interactionRepository: {
        createInteraction,
        listInteractions: vi.fn()
      } as never
    });
    const actor = {
      userId: 'admin-1',
      ipAddress: '127.0.0.1',
      surface: 'admin' as const
    };
    await expect(
      service.createInteraction(
        'party-1',
        { title: 'No\te', body: 'Body' },
        'request-controls',
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      service.createInteraction(
        'party-1',
        { title: 'Two\nlines', body: 'Body' },
        'request-title-lines',
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      service.createInteraction(
        'party-1',
        { title: 'Note', body: '🌿'.repeat(12_001) },
        'request-points',
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      service.createInteraction(
        'party-1',
        { title: 'Note', body: 'é'.repeat(30_001) },
        'request-bytes',
        actor
      )
    ).resolves.toMatchObject({ ok: false, status: 400 });
    expect(createInteraction).not.toHaveBeenCalled();
  });

  it('keeps failed note hydration separate from party form values and uses PRG on success', async () => {
    const form = new FormData();
    form.set('partyId', 'party-1');
    form.set('interactionTitle', 'Follow-up');
    form.set('interactionBody', 'Call back tomorrow');
    form.set('interactionRequestId', 'server-issued-note-request');
    let result: any = {
      ok: true,
      status: 201,
      data: { interaction: { id: 'interaction-1' }, outcome: 'created' }
    };
    const invoke = vi.fn(async () => result);
    const event = (requestForm: FormData) =>
      ({
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        request: new Request('http://localhost/admin/crm', {
          method: 'POST',
          body: requestForm
        })
      }) as never;
    const actions = createCrmAdminActions({ invoke } as never);
    await expect(actions.createInteraction(event(form))).rejects.toMatchObject({
      status: 303,
      location: '/admin/crm?partyId=party-1'
    });
    result = {
      ok: false,
      status: 409,
      message: 'provider detail must not cross the boundary'
    };
    const failed: any = await actions.createInteraction(event(form));
    expect(failed).toMatchObject({
      status: 409,
      data: {
        message:
          'This note request is no longer current. Reload the party before retrying.',
        noteValues: {
          partyId: 'party-1',
          title: 'Follow-up',
          body: 'Call back tomorrow',
          interactionRequestId: 'server-issued-note-request'
        }
      }
    });
    expect(failed.data).not.toHaveProperty('values');
    expect(JSON.stringify(failed)).not.toContain('provider detail');

    const forged = new FormData();
    forged.set('partyId', 'x'.repeat(10_000));
    forged.set('interactionTitle', 'Follow-up');
    forged.set('interactionBody', 'Call back tomorrow');
    forged.set('interactionRequestId', 'server-issued-note-request');
    result = { ok: false, status: 400, message: 'invalid' };
    const bounded: any = await actions.createInteraction(event(forged));
    expect(bounded.data.noteValues.partyId).toBe('');
    expect(JSON.stringify(bounded).length).toBeLessThan(1_000);

    const oversized = new FormData();
    oversized.set('partyId', 'party-1');
    oversized.set('interactionTitle', 'Follow-up');
    oversized.set('interactionBody', '🌿'.repeat(100_000));
    oversized.set('interactionRequestId', 'server-issued-note-request');
    const recovered: any = await actions.createInteraction(event(oversized));
    expect(Array.from(recovered.data.noteValues.body)).toHaveLength(12_001);
    expect(recovered.data.noteValues.recoveryTruncated).toBe(true);
  });

  it('returns bounded repeated drafts for no-JS create and update retries without raw failures', async () => {
    const invoke = vi.fn(async () => ({
      ok: false,
      status: 409,
      message: 'ER_DUP_ENTRY: do not reflect this'
    }));
    const createForm = new FormData();
    createForm.set('kind', 'person');
    createForm.append('nameDisplay', 'Ada Lovelace');
    createForm.append('nameDisplay', 'Augusta Ada');
    createForm.append('contactKind', 'email');
    createForm.append('contactValue', 'ada@example.test');
    createForm.append('contactKind', 'phone');
    createForm.append('contactValue', '+48123123123');
    createForm.set('contactVerified-1', 'true');
    createForm.append('addressStreet', '1 Analytical Engine Way');
    createForm.append('addressCountryCode', 'PL');
    createForm.append('addressStreet', '2 Analytical Engine Way');
    createForm.append('addressCountryCode', 'PL');
    createForm.set('createRequestId', 'server-issued-request-1');
    const event = (form: FormData) =>
      ({
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        request: new Request('http://localhost/admin/crm', {
          method: 'POST',
          body: form
        })
      }) as never;
    const actions = createCrmAdminActions({ invoke } as never);
    const created: any = await actions.create(event(createForm));
    expect(created).toMatchObject({
      status: 409,
      data: {
        message:
          'This create request is no longer current. Reload the form before retrying.',
        values: {
          createRequestId: 'server-issued-request-1',
          names: [{ display: 'Ada Lovelace' }, { display: 'Augusta Ada' }],
          contactPoints: [
            { kind: 'email', value: 'ada@example.test', verified: false },
            { kind: 'phone', value: '+48123123123', verified: true }
          ],
          addresses: [
            { street: '1 Analytical Engine Way', countryCode: 'PL' },
            { street: '2 Analytical Engine Way', countryCode: 'PL' }
          ]
        }
      }
    });
    expect(JSON.stringify(created)).not.toContain('ER_DUP_ENTRY');

    const updateForm = new FormData();
    for (const [key, value] of createForm.entries()) {
      if (key !== 'createRequestId') updateForm.append(key, value);
    }
    updateForm.set('partyId', 'party-1');
    updateForm.set('lockVersion', '1');
    const updated: any = await actions.update(event(updateForm));
    expect(updated.data.values).toMatchObject({
      names: [{ display: 'Ada Lovelace' }, { display: 'Augusta Ada' }],
      contactPoints: [
        { kind: 'email', value: 'ada@example.test' },
        { kind: 'phone', value: '+48123123123' }
      ],
      addresses: [
        { street: '1 Analytical Engine Way' },
        { street: '2 Analytical Engine Way' }
      ]
    });
    expect(updated.data.values).not.toHaveProperty('createRequestId');
  });

  it('keeps a failed selected-record draft dirty through reactive hydration', async () => {
    const component = await readFile(
      'packages/modules/crm/src/components/CrmAdminScreen.svelte',
      'utf8'
    );
    expect(component).toContain(
      'selectedId = data.selected?.id;\n      if (data.selected) editDraft = toDraft(submitted);'
    );
    expect(component).toContain('bind:value={contact.value}');
  });

  it('keeps association no-JS actions on the registry boundary with bounded recovery', async () => {
    const invoke = vi.fn(async (id: string) => ({
      ok: id === 'crm.party.tags.replace',
      status: id === 'crm.party.tags.replace' ? 200 : 409,
      ...(id === 'crm.party.tags.replace'
        ? { data: { outcome: 'updated' } }
        : { message: 'provider detail' })
    }));
    const event = (form: FormData) =>
      ({
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        request: new Request('http://localhost/admin/crm', {
          method: 'POST',
          body: form
        })
      }) as never;
    const actions = createCrmAdminActions({ invoke } as never);
    const tags = new FormData();
    tags.set('partyId', 'party-1');
    tags.set('lockVersion', '3');
    tags.append('tagKey', 'vip');
    await expect(actions.replaceTags(event(tags))).rejects.toMatchObject({
      status: 303,
      location: '/admin/crm?partyId=party-1'
    });
    const relationships = new FormData();
    relationships.set('partyId', 'party-1');
    relationships.set('lockVersion', '3');
    relationships.append('relationshipTargetPartyId', 'party-2');
    relationships.append('relationshipType', 'colleague');
    const failed = await actions.replaceRelationships(event(relationships));
    expect(failed).toMatchObject({
      status: 409,
      data: {
        relationshipValues: {
          partyId: 'party-1',
          relationships: [
            { targetPartyId: 'party-2', relationType: 'colleague' }
          ]
        }
      }
    });
    expect(JSON.stringify(failed)).not.toContain('provider detail');
    expect(invoke).toHaveBeenNthCalledWith(
      1,
      'crm.party.tags.replace',
      expect.objectContaining({
        tagKeys: ['vip']
      }),
      expect.objectContaining({ surface: 'admin' })
    );
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      'crm.party.relationships.replace',
      expect.objectContaining({
        relationships: [{ targetPartyId: 'party-2', relationType: 'colleague' }]
      }),
      expect.objectContaining({ surface: 'admin' })
    );
  });

  it('requires deliberate review when invalid associations cannot be represented exactly', async () => {
    const invoke = vi.fn(async () => ({
      ok: false,
      status: 400,
      message: 'private detail'
    }));
    const actions = createCrmAdminActions({ invoke } as never);
    const event = (form: FormData) =>
      ({
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        request: new Request('http://localhost/admin/crm', {
          method: 'POST',
          body: form
        })
      }) as never;
    const tags = new FormData();
    tags.set('partyId', 'party-1');
    tags.set('lockVersion', '3');
    tags.append('tagKey', 'vip');
    tags.append('tagKey', 'vip');
    const failedTags = await actions.replaceTags(event(tags));
    expect(failedTags).toMatchObject({
      status: 400,
      data: {
        tagValues: {
          tagKeys: ['vip', 'vip'],
          recoveryRequiresReview: true
        }
      }
    });

    const relationships = new FormData();
    relationships.set('partyId', 'party-1');
    relationships.set('lockVersion', '3');
    relationships.append('relationshipTargetPartyId', 'party-gone');
    relationships.append('relationshipType', 'unknown');
    const failedRelationships = await actions.replaceRelationships(
      event(relationships)
    );
    expect(failedRelationships).toMatchObject({
      status: 400,
      data: {
        relationshipValues: {
          relationships: [
            { targetPartyId: 'party-gone', relationType: 'unknown' }
          ],
          recoveryRequiresReview: true
        }
      }
    });
    expect(JSON.stringify(failedRelationships)).not.toContain('private detail');
  });

  it('enforces recovered-association review on the server without JavaScript', async () => {
    const invoke = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: { outcome: 'updated' }
    }));
    const actions = createCrmAdminActions({ invoke } as never);
    const event = (form: FormData) =>
      ({
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        request: new Request('http://localhost/admin/crm', {
          method: 'POST',
          body: form
        })
      }) as never;
    const tags = new FormData();
    tags.set('partyId', 'party-1');
    tags.set('lockVersion', '3');
    tags.set('associationRecoveryRequired', 'true');
    tags.append('tagKey', 'vip');
    const unreviewed = await actions.replaceTags(event(tags));
    expect(unreviewed).toMatchObject({
      status: 400,
      data: { tagValues: { recoveryRequiresReview: true } }
    });
    expect(invoke).not.toHaveBeenCalled();

    tags.set('associationRecoveryReviewed', 'true');
    await expect(actions.replaceTags(event(tags))).rejects.toMatchObject({
      status: 303,
      location: '/admin/crm?partyId=party-1'
    });
    expect(invoke).toHaveBeenCalledOnce();
  });

  it('does not truncate operation input before the CRM normalizer rejects it', async () => {
    const tooLong = 'A'.repeat(241);
    const form = new FormData();
    form.set('kind', 'person');
    form.set('nameDisplay', tooLong);
    const input = crmPartyInputFromForm(form);
    expect(input.names[0]).toMatchObject({ display: tooLong });
    const upsertBySourceKey = vi.fn();
    const service = createCrmAdminService({
      database: {} as never,
      lookupProtector: {
        protect: async () => ({ currentKey: 'key', activeKeys: ['key'] })
      },
      directoryRepository: { upsertBySourceKey } as never
    });
    await expect(
      service.create(input, 'server-issued-request-1', {
        userId: 'admin-1',
        ipAddress: '127.0.0.1',
        surface: 'admin'
      })
    ).resolves.toMatchObject({ ok: false, status: 400 });
    expect(upsertBySourceKey).not.toHaveBeenCalled();
  });

  it('keeps recovered overflow invalid and marks any clipped remainder for review', async () => {
    const justOver = new FormData();
    justOver.set('kind', 'person');
    justOver.set('nameDisplay', 'A'.repeat(241));
    expect(crmSubmittedDraftFromForm(justOver)).toMatchObject({
      names: [{ display: 'A'.repeat(241) }]
    });
    expect(crmSubmittedDraftFromForm(justOver)).not.toHaveProperty(
      'recoveryTruncated'
    );

    const farOver = new FormData();
    farOver.set('kind', 'person');
    farOver.set('nameDisplay', 'B'.repeat(600));
    const recovered = crmSubmittedDraftFromForm(farOver);
    expect(recovered).toMatchObject({
      names: [{ display: 'B'.repeat(241) }],
      recoveryTruncated: true
    });
    expect(recovered.names[0]?.display.length).toBeGreaterThan(240);

    const unicodeOverflow = new FormData();
    unicodeOverflow.set('kind', 'person');
    unicodeOverflow.set('nameDisplay', '🌿'.repeat(241));
    expect(
      Array.from(
        crmSubmittedDraftFromForm(unicodeOverflow).names[0]?.display ?? ''
      )
    ).toHaveLength(241);
  });

  it('passes page sizes from the query string as numbers the list operations accept', async () => {
    const invoke = vi.fn(async (id: string) =>
      id === 'crm.party.read'
        ? { ok: true, status: 200, data: { id: 'party-1', state: 'active' } }
        : { ok: true, status: 200, data: { items: [] } }
    );
    const data = await loadAdminCrm(
      {
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        url: new URL(
          'http://localhost/admin/crm?limit=50&partyId=party-1&interactionLimit=50'
        )
      } as never,
      { invoke } as never
    );
    expect(invoke).toHaveBeenCalledWith(
      'crm.party.list',
      expect.objectContaining({ limit: 50 }),
      expect.anything()
    );
    expect(invoke).toHaveBeenCalledWith(
      'crm.interaction.list',
      expect.objectContaining({ partyId: 'party-1', limit: 50 }),
      expect.anything()
    );
    expect(data.filters.limit).toBe('50');

    invoke.mockClear();
    await loadAdminCrm(
      {
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        url: new URL('http://localhost/admin/crm?limit=lots')
      } as never,
      { invoke } as never
    );
    // Not a number: passed on for the service to refuse with its own message.
    expect(invoke).toHaveBeenCalledWith(
      'crm.party.list',
      expect.objectContaining({ limit: 'lots' }),
      expect.anything()
    );
  });

  it('uses a fresh server-issued create key when the admin loader renders again', async () => {
    const invoke = vi.fn(async (id: string) =>
      id === 'crm.party.list'
        ? { ok: true, status: 200, data: { items: [] } }
        : { ok: true, status: 200, data: { id: 'party-1' } }
    );
    const data = await loadAdminCrm(
      {
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        url: new URL('http://localhost/admin/crm?partyId=party-1')
      } as never,
      { invoke } as never,
      () => 'fresh-server-request-2'
    );
    expect(data.createRequestId).toBe('fresh-server-request-2');
    expect(data.selected).toEqual({ id: 'party-1' });
  });

  it('loads merge candidates through a separate active same-kind projection only', async () => {
    const invoke = vi.fn(async (id: string, input: Record<string, unknown>) => {
      if (id === 'crm.party.read')
        return {
          ok: true,
          status: 200,
          data: { id: 'party-1', kind: 'person', state: 'active' }
        };
      if (id === 'crm.party.list' && input.state === 'active')
        return {
          ok: true,
          status: 200,
          data: {
            items: [
              {
                id: 'party-2',
                kind: 'person',
                state: 'active',
                displayName: 'Candidate'
              }
            ]
          }
        };
      return { ok: true, status: 200, data: { items: [] } };
    });
    const data = await loadAdminCrm(
      {
        locals: {
          user: { id: 'admin-1', role: 'admin' },
          session: { id: 'session-1' }
        },
        getClientAddress: () => '127.0.0.1',
        url: new URL('http://localhost/admin/crm?partyId=party-1')
      } as never,
      { invoke } as never,
      () => 'create-request-1',
      () => 'note-request-1',
      () => 'prepare-request-1'
    );
    expect(invoke).toHaveBeenCalledWith(
      'crm.party.list',
      {
        limit: 50,
        kind: 'person',
        state: 'active'
      },
      expect.objectContaining({ surface: 'admin' })
    );
    expect(data.mergeCandidates).toEqual([
      {
        id: 'party-2',
        kind: 'person',
        state: 'active',
        displayName: 'Candidate'
      }
    ]);
    expect(data.mergePrepareRequestId).toBe('prepare-request-1');
  });

  it('does not query or project PII for a restricted party detail', async () => {
    const select = vi.fn(() => ({
      from: (table: unknown) => {
        expect(table).toBe(crmParties);
        return {
          where: () => ({
            limit: async () => [
              {
                id: 'party-1',
                kind: 'person',
                state: 'restricted',
                lockVersion: 4,
                updatedAt: clock
              }
            ]
          })
        };
      }
    }));
    const repository = createCrmAdminRepository({ select } as never);
    await expect(repository.read('party-1')).resolves.toEqual({
      id: 'party-1',
      kind: 'person',
      state: 'restricted',
      displayName: 'Restricted party',
      version: 4,
      updatedAt: clock.toISOString(),
      names: [],
      contactPoints: [],
      addresses: [],
      sourceCount: 0,
      editable: false
    });
    expect(select).toHaveBeenCalledTimes(1);
  });

  it('keeps a merged party metadata-only and resolves only its canonical survivor link', async () => {
    const select = vi.fn((fields?: unknown) => ({
      from: (table: unknown) => {
        if (table === crmParties) {
          expect(fields).toBeUndefined();
          return {
            where: () => ({
              limit: async () => [
                {
                  id: 'loser-1',
                  kind: 'person',
                  state: 'merged',
                  lockVersion: 5,
                  updatedAt: clock
                }
              ]
            })
          };
        }
        expect(table).toBe(crmPartyMergeRedirects);
        expect(fields).toEqual({
          survivorPartyId: crmPartyMergeRedirects.survivorPartyId
        });
        return {
          where: () => ({
            limit: async () => [{ survivorPartyId: 'survivor-1' }]
          })
        };
      }
    }));
    const repository = createCrmAdminRepository({ select } as never);
    await expect(repository.read('loser-1')).resolves.toEqual({
      id: 'loser-1',
      kind: 'person',
      state: 'merged',
      displayName: 'Merged party',
      version: 5,
      updatedAt: clock.toISOString(),
      names: [],
      contactPoints: [],
      addresses: [],
      sourceCount: 0,
      editable: false,
      canonicalPartyId: 'survivor-1'
    });
    expect(select).toHaveBeenCalledTimes(2);
  });

  it('does not query names while listing only anonymized records', async () => {
    const select = vi.fn(() => ({
      from: (table: unknown) => {
        expect(table).toBe(crmParties);
        return {
          where: () => ({
            orderBy: () => ({
              limit: async () => [
                {
                  id: 'party-1',
                  kind: 'person',
                  state: 'anonymized',
                  lockVersion: 7,
                  updatedAt: clock
                }
              ]
            })
          })
        };
      }
    }));
    const repository = createCrmAdminRepository({ select } as never);
    await expect(
      repository.list({ limit: 25, state: 'anonymized' })
    ).resolves.toEqual({
      items: [
        {
          id: 'party-1',
          kind: 'person',
          state: 'anonymized',
          displayName: 'Anonymized party',
          version: 7,
          updatedAt: clock.toISOString()
        }
      ]
    });
    expect(select).toHaveBeenCalledTimes(1);
  });
});
