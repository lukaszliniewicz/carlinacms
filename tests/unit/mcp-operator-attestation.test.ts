import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { API_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import { type ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule,
  type OperationDefinition
} from '@carlinacms/core/cms-registry';
import { agentToolName } from '@carlinacms/core/site-definition';
import {
  moduleResultEnvelope,
  registerModuleMcpOperations
} from '@carlinacms/agent/mcp/module-operations';
import {
  OPERATOR_ATTESTATION_FIELD,
  registerMcpOperation
} from '@carlinacms/agent/mcp/operation-registration';
import {
  success,
  toolEnvelopeSchema,
  toolResult
} from '@carlinacms/agent/mcp/tool-result';
import { createServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import { northstarSiteDefinition } from '$lib/site/definition';
import { northstarMcpApplication } from '$lib/site/server/mcp';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

function administratorCredential(): ApiCredential {
  return {
    id: 'attestation-test-credential',
    kind: 'app-password',
    userId: 'attestation-test-user',
    clientId: 'attestation-test-client',
    name: 'Attestation test',
    roles: ['admin'],
    isAdmin: true,
    canPublish: true,
    scopes: [...API_SCOPES],
    ipAddress: '127.0.0.1',
    token: 'attestation-test-token'
  };
}

async function connect(server: McpServer) {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'Attestation gate', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  closers.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

const erasePolicy = {
  audiences: ['staff', 'api'],
  role: 'admin',
  scopes: ['site:write'],
  sideEffect: 'destructive',
  idempotency: 'required',
  optimisticLock: false,
  dataClassification: 'internal',
  automation: 'human-confirmed',
  automationReason: 'Erasure is permanent.',
  attestation: 'operator',
  audit: { action: 'example.erase', entityType: 'example_record' }
} as const;

const eraseOperation = {
  id: 'example.erase',
  moduleId: 'example',
  kind: 'command',
  description: 'Erase an example record.',
  policy: erasePolicy,
  adapters: {
    mcp: { name: 'erase_example', title: 'Erase example' },
    omitted: { rest: 'Example erasure is offered through MCP only.' }
  }
} as const satisfies OperationDefinition;

function exampleModule(operations: readonly OperationDefinition[]): CmsModule {
  return {
    id: 'example',
    label: 'Example',
    version: '1.0.0',
    engineVersion: `^${CMS_ENGINE_VERSION}`,
    operations
  };
}

function exampleRegistry() {
  const calls: Array<{ input: unknown; idempotencyKey: unknown }> = [];
  const cms = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [exampleModule([eraseOperation])]
  });
  const registry = createServerOperationRegistry(cms, [
    {
      id: 'example.erase',
      handler: async (input: unknown, context: unknown) => {
        calls.push({
          input,
          idempotencyKey: (context as { idempotencyKey?: unknown })
            .idempotencyKey
        });
        return { ok: true, status: 200, erased: true };
      }
    }
  ]);
  return { registry, calls };
}

const eraseTool = agentToolName(northstarSiteDefinition.agent, 'erase_example');

describe('operator attestation in the registry', () => {
  const build = (policy: Record<string, unknown>, kind = 'command') =>
    createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [
        exampleModule([
          {
            ...eraseOperation,
            kind,
            policy: { ...erasePolicy, ...policy }
          } as unknown as OperationDefinition
        ])
      ]
    });

  it('accepts an operator attestation on a human-confirmed command', () => {
    expect(build({}).getOperation('example.erase')?.policy.attestation).toBe(
      'operator'
    );
  });

  it('rejects an unknown attestation', () => {
    expect(() => build({ attestation: 'manager' })).toThrow(
      'declares an unknown attestation "manager"'
    );
  });

  it('rejects an attestation on a query or an automatic command', () => {
    expect(() => build({ sideEffect: 'none' }, 'query')).toThrow(
      'only a human-confirmed command may require'
    );
    expect(() => build({ automation: 'automatic' })).toThrow(
      'only a human-confirmed command may require'
    );
  });
});

describe('operator attestation at the MCP boundary', () => {
  it('refuses an attested tool without operatorAttested before its handler runs', async () => {
    const { registry } = exampleRegistry();
    const server = new McpServer({ name: 'Attestation', version: '1.0.0' });
    let handled = 0;
    registerMcpOperation(
      server,
      administratorCredential(),
      northstarSiteDefinition,
      registry,
      'example.erase',
      {
        // A schema that forgets the field: the boundary still refuses.
        inputSchema: z.looseObject({}),
        outputSchema: toolEnvelopeSchema
      },
      async () => {
        handled += 1;
        return toolResult(success({}));
      }
    );
    const client = await connect(server);

    const refused = await client.callTool({ name: eraseTool, arguments: {} });
    expect(refused.isError).toBe(true);
    expect(refused.structuredContent).toMatchObject({
      ok: false,
      error: { code: 'attestation-required', status: 400 }
    });
    expect(handled).toBe(0);

    const accepted = await client.callTool({
      name: eraseTool,
      arguments: { [OPERATOR_ATTESTATION_FIELD]: true }
    });
    expect(accepted.isError).toBeFalsy();
    expect(handled).toBe(1);

    const { tools } = await client.listTools();
    expect(
      tools.find((tool) => tool.name === eraseTool)?.description
    ).toContain(`set ${OPERATOR_ATTESTATION_FIELD} to true only when`);
  });

  it('removes the attestation and the idempotency key before a module operation runs', async () => {
    const { registry, calls } = exampleRegistry();
    const server = new McpServer({ name: 'Module helper', version: '1.0.0' });
    const offered = registerModuleMcpOperations(
      server,
      administratorCredential(),
      northstarSiteDefinition,
      registry,
      {
        moduleLabel: 'Example',
        inputSchemas: {
          'example.erase': z.strictObject({
            id: z.string(),
            idempotencyKey: z.string(),
            operatorAttested: z.literal(true)
          })
        }
      }
    );
    expect(offered).toEqual(['example.erase']);
    const client = await connect(server);

    const refused = await client.callTool({
      name: eraseTool,
      arguments: { id: 'record-1', idempotencyKey: 'erase-record-1' }
    });
    expect(refused.isError).toBe(true);
    expect(calls).toHaveLength(0);

    const accepted = await client.callTool({
      name: eraseTool,
      arguments: {
        id: 'record-1',
        idempotencyKey: 'erase-record-1',
        operatorAttested: true
      }
    });
    expect(accepted.structuredContent).toMatchObject({ ok: true });
    expect(calls).toEqual([
      { input: { id: 'record-1' }, idempotencyKey: 'erase-record-1' }
    ]);
  });

  it('declares operatorAttested on every attested tool the reference server offers', async () => {
    const client = await connect(
      createCmsMcpServer(
        administratorCredential(),
        northstarSiteDefinition,
        northstarMcpApplication
      ) as unknown as McpServer
    );
    const { tools } = await client.listTools();
    const attestedTools = northstarMcpApplication.operationRegistry.operations
      .filter(
        (operation) =>
          operation.definition.policy.attestation === 'operator' &&
          operation.definition.adapters?.mcp &&
          // Collection tools exist only on a site that declares a collection.
          (!operation.definition.id.startsWith('collection.') ||
            northstarMcpApplication.operationRegistry.cmsRegistry.collections
              .length > 0)
      )
      .map((operation) =>
        agentToolName(
          northstarSiteDefinition.agent,
          operation.definition.adapters?.mcp?.name ?? ''
        )
      );
    expect(attestedTools.length).toBeGreaterThan(0);
    for (const name of attestedTools) {
      const tool = tools.find((candidate) => candidate.name === name);
      expect(tool, `${name} is registered`).toBeDefined();
      expect(
        tool?.inputSchema.required,
        `${name} requires ${OPERATOR_ATTESTATION_FIELD}`
      ).toContain(OPERATOR_ATTESTATION_FIELD);
    }
  });
});

describe('module result envelope', () => {
  it('maps a top-level failure code to its status', () => {
    expect(
      moduleResultEnvelope({ ok: false, code: 'conflict' }, 'Example')
    ).toMatchObject({ ok: false, error: { code: 'conflict', status: 409 } });
  });

  it('maps a nested failure code and field, as Calendar reports them', () => {
    expect(
      moduleResultEnvelope(
        { ok: false, error: { code: 'invalid-input', field: 'code' } },
        'Calendar'
      )
    ).toMatchObject({
      ok: false,
      error: { code: 'invalid-input', status: 400, details: { field: 'code' } }
    });
    expect(
      moduleResultEnvelope(
        { ok: false, error: { code: 'not-found' } },
        'Calendar'
      )
    ).toMatchObject({ ok: false, error: { code: 'not-found', status: 404 } });
  });

  it('keeps the status a module gives a nested failure code', () => {
    expect(
      moduleResultEnvelope(
        {
          ok: false,
          error: {
            code: 'calendar.connection.configuration_mismatch',
            field: 'timezone',
            status: 409
          }
        },
        'Calendar'
      )
    ).toMatchObject({
      ok: false,
      error: {
        code: 'calendar.connection.configuration_mismatch',
        status: 409,
        details: { field: 'timezone' }
      }
    });
  });

  it('treats an unrecognised result as unavailable', () => {
    expect(moduleResultEnvelope({ value: 1 }, 'Example')).toMatchObject({
      ok: false,
      error: { status: 503 }
    });
  });
});
