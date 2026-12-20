import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { McpServer } from '@modelcontextprotocol/server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule,
  type OperationDefinition
} from '@carlinacms/core/cms-registry';
import { northstarSiteDefinition } from '$lib/site/definition';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { operationCapabilityCatalog } from '@carlinacms/agent/capabilities';
import {
  mcpOperationToolName,
  registerMcpOperation
} from '@carlinacms/agent/mcp/core-operation-registration';
import {
  createServerOperationRegistry,
  operationContextFromCredential,
  operationContextFromEditor,
  operationContextFromGuest
} from '@carlinacms/sveltekit/server/operations';
import {
  createOpenApiDocument,
  findOpenApiOperationMetadata,
  openApiOperationMetadata,
  operationApiScopes
} from '@carlinacms/agent/operations';
import { getOperationRegistry } from '$lib/site/server/operations';
import { DEFAULT_PROFILE_REST_OPERATION_IDS } from '@carlinacms/agent/openapi';
import type { ApiRoute } from '@carlinacms/agent/router';
import { createEngineApiRoutes } from '@carlinacms/agent/routes';
import {
  dataSubjectRetentionAuditContextFromOperation,
  dataSubjectRetentionAuditContextFromWorker,
  dataSubjectRetentionAuditReferenceForParticipant,
  isTrustedDataSubjectRetentionAuditContextV2
} from '@carlinacms/sveltekit/server/operations';

/** The REST endpoints the engine API router mounts, in OpenAPI path form. */
function mountedRestEndpoints(routes: readonly ApiRoute[]): string[] {
  return routes
    .filter((route) => route.path.startsWith('v1/'))
    .flatMap((route) =>
      Object.keys(route.methods).map(
        (method) =>
          `${method} /api/${route.path.replace(/\[([A-Za-z]+)\]/g, '{$1}')}`
      )
    );
}

const updateOperation = {
  id: 'example.update',
  moduleId: 'example',
  kind: 'command',
  description: 'Update an example draft.',
  policy: {
    audiences: ['staff', 'api'],
    role: 'editor',
    scopes: ['content:write'],
    sideEffect: 'draft',
    idempotency: 'required',
    optimisticLock: true,
    dataClassification: 'internal',
    automation: 'automatic',
    audit: { action: 'example.update', entityType: 'example' }
  },
  adapters: {
    rest: {
      method: 'PATCH',
      path: '/api/v1/examples/{id}',
      operationId: 'updateExample'
    },
    mcp: { name: 'update_example', title: 'Update example' },
    ui: { actions: ['admin.example.update'] }
  }
} as const satisfies OperationDefinition;

function moduleWith(operations: readonly OperationDefinition[]): CmsModule {
  return {
    id: 'example',
    label: 'Example',
    version: '1.0.0',
    engineVersion: `^${CMS_ENGINE_VERSION}`,
    operations
  };
}

function credential(surface: 'rest' | 'mcp'): ApiCredential {
  return {
    id: `${surface}-credential`,
    kind: 'app-password',
    userId: 'editor',
    clientId: 'client',
    name: 'Editor',
    roles: ['editor'],
    isAdmin: false,
    canPublish: false,
    scopes: ['content:write'],
    ipAddress: '127.0.0.1',
    token: 'secret'
  };
}

describe('server operation registry', () => {
  it('derives opaque privacy audit provenance only from an admin operation context', () => {
    const context = operationContextFromEditor(
      {
        user: { id: 'privacy-admin' },
        isAdmin: true
      },
      '2001:db8::1'
    );
    const trusted = dataSubjectRetentionAuditContextFromOperation(
      context,
      'privacy-audit-correlation'
    );
    expect(isTrustedDataSubjectRetentionAuditContextV2(trusted)).toBe(true);
    expect(dataSubjectRetentionAuditReferenceForParticipant(trusted)).toEqual({
      surface: 'admin',
      actorId: 'privacy-admin',
      auditCorrelationId: 'privacy-audit-correlation'
    });
    expect(
      dataSubjectRetentionAuditReferenceForParticipant(trusted)
    ).not.toHaveProperty('ipAddress');
    const forged = Object.freeze({
      surface: 'admin',
      actorId: 'forged-admin',
      auditCorrelationId: 'forged-correlation'
    });
    expect(isTrustedDataSubjectRetentionAuditContextV2(forged)).toBe(false);
    expect(() =>
      dataSubjectRetentionAuditReferenceForParticipant(forged as never)
    ).toThrow('not trusted');
    expect(() =>
      dataSubjectRetentionAuditContextFromOperation(
        operationContextFromEditor(
          {
            user: { id: 'editor' },
            isAdmin: false
          },
          '127.0.0.1'
        ),
        'privacy-audit-correlation'
      )
    ).toThrow('administrator');
    const worker = dataSubjectRetentionAuditContextFromWorker(
      'privacy-retention-worker',
      'worker-audit-correlation'
    );
    expect(isTrustedDataSubjectRetentionAuditContextV2(worker)).toBe(true);
    expect(dataSubjectRetentionAuditReferenceForParticipant(worker)).toEqual({
      surface: 'worker',
      actorId: 'privacy-retention-worker',
      auditCorrelationId: 'worker-audit-correlation'
    });
    expect(
      isTrustedDataSubjectRetentionAuditContextV2(Object.freeze({ ...worker }))
    ).toBe(false);
  });

  it('invokes one handler through UI, REST, and MCP contexts', async () => {
    const cms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [moduleWith([updateOperation])]
    });
    const surfaces: string[] = [];
    const registry = createServerOperationRegistry(cms, [
      {
        id: updateOperation.id,
        handler: async (input, context) => {
          surfaces.push(context.surface);
          return { input, principal: context.principal.kind };
        }
      }
    ]);
    const input = { id: 'one', lockVersion: 3 };

    await registry.invoke(
      updateOperation.id,
      input,
      operationContextFromEditor(
        {
          user: { id: 'editor' },
          isAdmin: false
        },
        '127.0.0.1'
      )
    );
    await registry.invoke(
      updateOperation.id,
      input,
      operationContextFromCredential(credential('rest'), 'rest', 'rest-key-123')
    );
    await registry.invoke(
      updateOperation.id,
      input,
      operationContextFromCredential(credential('mcp'), 'mcp', 'mcp-key-1234')
    );

    expect(surfaces).toEqual(['admin', 'rest', 'mcp']);
  });

  it('enforces registered scope, role, idempotency, and optimistic-lock policy', async () => {
    const adminOperation = {
      ...updateOperation,
      policy: { ...updateOperation.policy, role: 'admin' as const }
    };
    const cms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [moduleWith([adminOperation])]
    });
    const registry = createServerOperationRegistry(cms, [
      {
        id: adminOperation.id,
        handler: async () => ({ ok: true })
      }
    ]);
    const editor = credential('rest');

    await expect(
      registry.invoke(
        adminOperation.id,
        { lockVersion: 1 },
        operationContextFromCredential(editor, 'rest', 'request-key')
      )
    ).rejects.toMatchObject({ code: 'operation_forbidden' });

    const admin = {
      ...editor,
      isAdmin: true,
      canPublish: true,
      roles: ['admin']
    };
    await expect(
      registry.invoke(
        adminOperation.id,
        { lockVersion: 1 },
        operationContextFromCredential(admin, 'rest')
      )
    ).rejects.toMatchObject({ code: 'missing_idempotency_key' });
    await expect(
      registry.invoke(
        adminOperation.id,
        {},
        operationContextFromCredential(admin, 'rest', 'request-key')
      )
    ).rejects.toMatchObject({ code: 'missing_lock_version' });
    await expect(
      registry.invoke(
        adminOperation.id,
        { lockVersion: 1 },
        operationContextFromCredential(
          { ...admin, scopes: [] },
          'rest',
          'request-key'
        )
      )
    ).rejects.toMatchObject({ code: 'missing_scope' });
  });

  it('ranks publisher between editor and admin', async () => {
    const publishOperation = {
      ...updateOperation,
      id: 'example.publish',
      policy: { ...updateOperation.policy, role: 'publisher' as const }
    };
    const cms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [moduleWith([publishOperation])]
    });
    const registry = createServerOperationRegistry(cms, [
      {
        id: publishOperation.id,
        handler: async () => ({ ok: true })
      }
    ]);
    const input = { lockVersion: 1 };
    const editor = credential('rest');
    const publisher = {
      ...editor,
      roles: ['publisher'],
      canPublish: true
    };
    const admin = { ...publisher, isAdmin: true, roles: ['admin'] };

    await expect(
      registry.invoke(
        publishOperation.id,
        input,
        operationContextFromEditor(
          { user: { id: 'editor' }, isAdmin: false, canPublish: false },
          '127.0.0.1'
        )
      )
    ).rejects.toMatchObject({ code: 'operation_forbidden' });
    await expect(
      registry.invoke(
        publishOperation.id,
        input,
        operationContextFromEditor(
          { user: { id: 'publisher' }, isAdmin: false, canPublish: true },
          '127.0.0.1'
        )
      )
    ).resolves.toEqual({ ok: true });
    await expect(
      registry.invoke(
        publishOperation.id,
        input,
        operationContextFromCredential(
          { ...publisher, scopes: ['content:write'] },
          'rest',
          'request-key'
        )
      )
    ).resolves.toEqual({ ok: true });
    await expect(
      registry.invoke(
        publishOperation.id,
        input,
        operationContextFromCredential(admin, 'rest', 'request-key')
      )
    ).resolves.toEqual({ ok: true });
  });

  it('derives REST, MCP, and capability discovery from the same active metadata', () => {
    const cms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [moduleWith([updateOperation])]
    });
    const registry = createServerOperationRegistry(cms, [
      {
        id: updateOperation.id,
        handler: async () => ({ ok: true })
      }
    ]);
    const tools: Array<{ name: string; options: Record<string, unknown> }> = [];
    const server = {
      registerTool: (name: string, options: Record<string, unknown>) =>
        tools.push({ name, options })
    } as unknown as McpServer;

    expect(operationApiScopes(updateOperation.id, registry)).toEqual([
      'content:write'
    ]);
    expect(
      openApiOperationMetadata(updateOperation.id, registry)
    ).toMatchObject({
      operationId: 'updateExample',
      method: 'PATCH',
      path: '/api/v1/examples/{id}',
      optimisticLock: true
    });
    expect(
      mcpOperationToolName(
        northstarSiteDefinition,
        updateOperation.id,
        registry
      )
    ).toBe('northstar_update_example');
    expect(
      registerMcpOperation(
        server,
        credential('mcp'),
        northstarSiteDefinition,
        registry,
        updateOperation.id,
        { inputSchema: {}, outputSchema: {} },
        async () => ({})
      )
    ).toBe(true);
    expect(tools).toEqual([
      expect.objectContaining({
        name: 'northstar_update_example',
        options: expect.objectContaining({ title: 'Update example' })
      })
    ]);
    expect(
      operationCapabilityCatalog(northstarSiteDefinition, registry)
    ).toEqual([
      expect.objectContaining({
        id: updateOperation.id,
        scopes: ['content:write'],
        dataClassification: 'internal',
        automation: 'automatic',
        adapters: expect.objectContaining({
          mcp: expect.objectContaining({ tool: 'northstar_update_example' })
        })
      })
    ]);

    const openApi = createOpenApiDocument(northstarSiteDefinition, registry);
    expect(openApi.openapi).toBe('3.1.0');
    expect(openApi.paths['/api/v1/examples/{id}']?.patch).toMatchObject({
      operationId: 'updateExample',
      'x-carlinacms-operation-id': updateOperation.id,
      'x-carlinacms-scopes': ['content:write']
    });
  });

  it('fails closed across staff, API, public-protocol, and guest audiences', async () => {
    const guestOperation = {
      id: 'example.guest-read',
      moduleId: 'example',
      kind: 'query',
      description: 'Read one guest resource.',
      policy: {
        audiences: ['guest'],
        scopes: [],
        guestEntitlements: ['reservation:read'],
        sideEffect: 'none',
        idempotency: 'none',
        optimisticLock: false,
        dataClassification: 'restricted',
        automation: 'automatic'
      }
    } as const satisfies OperationDefinition;
    const cms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [moduleWith([updateOperation, guestOperation])]
    });
    const registry = createServerOperationRegistry(cms, [
      { id: updateOperation.id, handler: async () => ({ ok: true }) },
      {
        id: guestOperation.id,
        handler: async (_input, context) => ({
          principal: context.principal.kind
        })
      }
    ]);
    const publicContext = {
      surface: 'public-protocol',
      principal: {
        kind: 'public-protocol',
        protocolId: 'booking.quote',
        correlationId: 'forged-correlation',
        ipAddress: '127.0.0.1'
      },
      idempotencyKey: 'public-key'
    } as const;
    const entitledGuest = operationContextFromGuest({
      guestId: 'guest-one',
      sessionId: 'session-one',
      entitlements: ['reservation:read'],
      ipAddress: '127.0.0.1'
    });
    const unentitledGuest = operationContextFromGuest({
      guestId: 'guest-one',
      sessionId: 'session-two',
      entitlements: [],
      ipAddress: '127.0.0.1'
    });
    const editorContext = operationContextFromEditor(
      {
        user: { id: 'editor' },
        isAdmin: false
      },
      '127.0.0.1'
    );
    const apiContext = operationContextFromCredential(
      credential('rest'),
      'rest',
      'api-key'
    );

    for (const context of [publicContext, entitledGuest]) {
      await expect(
        registry.invoke(updateOperation.id, { lockVersion: 1 }, context)
      ).rejects.toMatchObject({ code: 'operation_forbidden' });
    }
    for (const context of [editorContext, apiContext]) {
      await expect(
        registry.invoke(guestOperation.id, {}, context)
      ).rejects.toMatchObject({ code: 'operation_forbidden' });
    }
    await expect(
      registry.invoke(guestOperation.id, {}, unentitledGuest)
    ).rejects.toMatchObject({ code: 'operation_forbidden' });
    await expect(
      registry.invoke(guestOperation.id, {}, entitledGuest)
    ).resolves.toEqual({ principal: 'guest' });
    expect(
      operationCapabilityCatalog(northstarSiteDefinition, registry)
    ).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: guestOperation.id })
      ])
    );
  });

  it('limits OpenAPI discovery to the explicitly mounted REST profile', () => {
    const registry = getOperationRegistry();
    const openApi = createOpenApiDocument(northstarSiteDefinition, registry, {
      mountedOperationIds: DEFAULT_PROFILE_REST_OPERATION_IDS
    });

    expect(openApi.paths['/api/v1/site']?.get).toBeDefined();
    expect(
      openApi.paths['/api/v1/pages/{id}/editable-surfaces/{surfaceId}']?.patch
    ).toBeDefined();
    expect(openApi.paths['/api/v1/pages']?.get?.operationId).toBe('listPages');
    expect(() =>
      createOpenApiDocument(northstarSiteDefinition, registry, {
        mountedOperationIds: ['page.missing']
      })
    ).toThrow('inactive or has no REST adapter');

    const expected = [
      ...DEFAULT_PROFILE_REST_OPERATION_IDS.map((id) => {
        const rest = registry.get(id)?.definition.adapters?.rest;
        if (!rest) throw new Error(`${id} has no mounted REST adapter`);
        return `${rest.method} ${rest.path}`;
      }),
      // redirect.save has one adapter name and mounts both its create and
      // update routes; the update route is the alias.
      'PATCH /api/v1/site/redirects/{id}'
    ].sort();
    const mounted = mountedRestEndpoints(
      createEngineApiRoutes({
        registry,
        siteDefinition: northstarSiteDefinition
      })
    )
      .filter((endpoint) => endpoint !== 'GET /api/v1/openapi.json')
      .sort();
    expect(mounted).toEqual(expected);
    for (const relative of [
      '../../packages/cms-cli/template/site/src/routes/api/[...path]/+server.ts',
      '../../apps/reference-site/src/routes/api/[...path]/+server.ts'
    ]) {
      const source = readFileSync(
        fileURLToPath(new URL(relative, import.meta.url)),
        'utf8'
      );
      expect(source).toContain('...createEngineApiRoutes({');
    }
  });

  it('removes disabled operations from invocation and every discovery adapter', () => {
    const cms = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [moduleWith([])]
    });
    const registry = createServerOperationRegistry(cms, [
      {
        id: updateOperation.id,
        handler: async () => ({ ok: true })
      }
    ]);

    expect(registry.operations).toEqual([]);
    expect(
      operationCapabilityCatalog(northstarSiteDefinition, registry)
    ).toEqual([]);
    expect(() => operationApiScopes(updateOperation.id, registry)).toThrow(
      'inactive operation'
    );
    expect(
      findOpenApiOperationMetadata(updateOperation.id, registry)
    ).toBeUndefined();
    expect(() =>
      openApiOperationMetadata(updateOperation.id, registry)
    ).toThrow('no active REST adapter');
    expect(
      registerMcpOperation(
        {} as McpServer,
        credential('mcp'),
        northstarSiteDefinition,
        registry,
        updateOperation.id,
        {},
        async () => ({})
      )
    ).toBe(false);
  });

  it('exposes editable surfaces through equivalent UI, REST, and MCP definitions', () => {
    const registry = getOperationRegistry();
    const update = registry.get('editable-surface.update')!.definition;
    const validation = registry.get('editable-surface.validate')!.definition;

    expect(update).toMatchObject({
      policy: {
        scopes: ['content:write'],
        idempotency: 'required',
        optimisticLock: true,
        audit: {
          action: 'editable-surface.update',
          entityType: 'page'
        }
      },
      adapters: {
        rest: {
          method: 'PATCH',
          operationId: 'updateEditableSurface'
        },
        mcp: {
          name: 'update_editable_surface'
        },
        ui: {
          actions: expect.arrayContaining([
            'admin.page-editor#save',
            'frontend.editor.structuredContent'
          ])
        }
      }
    });
    expect(validation).toMatchObject({
      kind: 'query',
      policy: { sideEffect: 'none' },
      adapters: {
        rest: {
          method: 'POST',
          safe: true
        },
        mcp: {
          name: 'validate_editable_surface'
        }
      }
    });
    expect(
      openApiOperationMetadata('editable-surface.validate', registry)
    ).toMatchObject({
      method: 'POST',
      path: '/api/v1/pages/{id}/editable-surfaces/{surfaceId}/validate'
    });
  });

  it('exposes site presentation and user administration through the shared adapters', () => {
    const registry = getOperationRegistry();
    const operationIds = [
      'site.overview',
      'brand.read',
      'brand.update',
      'theme.read',
      'theme.validate',
      'theme.update',
      'theme.list-revisions',
      'theme.restore',
      'site-seo.read',
      'site-seo.update',
      'user.list',
      'user.invite',
      'user.update'
    ];

    for (const id of operationIds) {
      const operation = registry.get(id)?.definition;
      expect(operation, `${id} should be active`).toBeDefined();
      expect(operation?.adapters?.rest, `${id} REST adapter`).toBeDefined();
      expect(operation?.adapters?.mcp, `${id} MCP adapter`).toBeDefined();
      if (id !== 'theme.validate')
        expect(operation?.adapters?.ui, `${id} UI adapter`).toBeDefined();
    }
    // Theme validation previews a payload and has no screen action of its own.
    expect(
      registry.get('theme.validate')?.definition.adapters?.ui
    ).toBeUndefined();

    for (const id of [
      'brand.update',
      'theme.update',
      'theme.restore',
      'site-seo.update'
    ]) {
      expect(registry.get(id)?.definition.policy).toMatchObject({
        role: 'admin',
        idempotency: 'required',
        optimisticLock: true
      });
    }
    expect(registry.get('user.invite')?.definition.policy).toMatchObject({
      role: 'admin',
      scopes: ['users:write'],
      idempotency: 'required'
    });
  });
});
