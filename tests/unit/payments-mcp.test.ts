import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { paymentsCmsModule } from '@carlinacms/module-payments/definition';
import { paymentsMcpInputSchemas } from '@carlinacms/module-payments/server/mcp-schemas';
import { registerPaymentsMcpOperations } from '@carlinacms/module-payments/server/mcp';
import {
  createPaymentsOperationRegistrations,
  type PaymentsOperationDependencies
} from '@carlinacms/module-payments/server/operations';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { DEFAULT_AGENT_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import {
  createServerOperationRegistry,
  operationContextFromCredential,
  operationContextFromGuest,
  type OperationContext,
  type OperationRegistration
} from '@carlinacms/sveltekit/server/operations';
import { afterEach, describe, expect, it, vi } from 'vitest';

const TOOL_PREFIX = 'paymentstest';
const OBLIGATION_ID = '11111111-1111-4111-8111-111111111111';
const SETTLEMENT_ID = '22222222-2222-4222-8222-222222222222';
const REQUEST_ID = 'create-request-1';
const CORRELATION_ID = 'correlation-1';

const siteDefinition = {
  agent: {
    serverName: 'Payments test',
    apiName: 'Payments test',
    toolPrefix: TOOL_PREFIX,
    resourceScheme: 'paymentstest',
    appPasswordHeader: 'x-payments-test'
  }
} as SiteDefinition;

const activeConnections: Array<{ client: Client; server: McpServer }> = [];

const paymentsOperations = paymentsCmsModule.operations;
const paymentsOperationIds = paymentsOperations.map(({ id }) => id);

function operationToolName(id: string) {
  return `${TOOL_PREFIX}_${id.replace(/[.-]/gu, '_')}`;
}

function credential(
  scopes: readonly ApiScope[],
  isAdmin = true
): ApiCredential {
  return {
    id: 'payments-mcp-test-credential',
    kind: 'app-password',
    userId: 'payments-mcp-admin',
    clientId: 'payments-mcp-client',
    name: 'Payments MCP test',
    roles: isAdmin ? ['admin'] : ['editor'],
    isAdmin,
    canPublish: isAdmin,
    scopes: [...scopes],
    ipAddress: '203.0.113.9',
    token: 'payments-mcp-test-token'
  };
}

function fakeDependencies(
  overrides: Partial<PaymentsOperationDependencies['service']> = {}
) {
  const result = {
    ok: true,
    status: 200,
    data: { sentinel: true },
    replayed: false
  };
  const service = {
    createObligation: vi.fn(async () => result),
    beginCollection: vi.fn(async () => result),
    requestRefund: vi.fn(async () => result),
    recordDispute: vi.fn(async () => result),
    cancelObligation: vi.fn(async () => result),
    ...overrides
  } as unknown as PaymentsOperationDependencies['service'];
  const repository = {
    findObligation: vi.fn(async () => ({ id: OBLIGATION_ID }))
  } as unknown as PaymentsOperationDependencies['repository'];
  return { service, repository, result };
}

function operationRegistry(
  dependencies: PaymentsOperationDependencies,
  contexts: Array<{ id: string; context: OperationContext }>
) {
  const modules = [
    { ...coreCmsModule, operations: [] },
    { ...paymentsCmsModule, operations: paymentsOperations }
  ];
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules
  });
  const registrations: readonly OperationRegistration[] =
    createPaymentsOperationRegistrations(dependencies).map((registration) => ({
      id: registration.id,
      handler: async (input: unknown, context: OperationContext) => {
        contexts.push({ id: registration.id, context });
        return registration.handler(input, context);
      }
    }));
  return createServerOperationRegistry(cmsRegistry, registrations);
}

async function openHarness(options: {
  readonly scopes: readonly ApiScope[];
  readonly isAdmin?: boolean;
  readonly serviceOverrides?: Partial<PaymentsOperationDependencies['service']>;
}): Promise<{
  readonly client: Client;
  readonly server: McpServer;
  readonly dependencies: ReturnType<typeof fakeDependencies>;
  readonly contexts: Array<{ id: string; context: OperationContext }>;
  readonly beforeInvoke: ReturnType<typeof vi.fn>;
}> {
  const apiCredential = credential(options.scopes, options.isAdmin);
  const dependencies = fakeDependencies(options.serviceOverrides);
  const contexts: Array<{ id: string; context: OperationContext }> = [];
  const registry = operationRegistry(dependencies, contexts);
  const beforeInvoke = vi.fn(async () => undefined);
  const server = new McpServer({ name: 'Payments MCP test', version: '1.0.0' });
  registerPaymentsMcpOperations(
    server,
    apiCredential,
    siteDefinition,
    registry,
    { beforeInvoke }
  );
  const client = new Client({
    name: 'Payments MCP test client',
    version: '1.0.0'
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  activeConnections.push({ client, server });
  return { client, server, dependencies, contexts, beforeInvoke };
}

function toolNames(tools: readonly { readonly name: string }[]): string[] {
  return tools.map(({ name }) => name).sort();
}

afterEach(async () => {
  await Promise.all(
    activeConnections.splice(0).map(async ({ client, server }) => {
      await client.close();
      await server.close();
    })
  );
});

describe('Payments MCP operations', () => {
  it('discovers all six operations with write and refund scopes', async () => {
    const { client } = await openHarness({
      scopes: ['payments:write', 'payments:refund']
    });
    const names = toolNames((await client.listTools()).tools);
    const schemaIds = Object.keys(paymentsMcpInputSchemas).sort();

    expect(paymentsOperations).toHaveLength(6);
    expect(schemaIds).toEqual([...paymentsOperationIds].sort());
    expect(names).toEqual(paymentsOperationIds.map(operationToolName).sort());
    expect(new Set(names).size).toBe(names.length);
  });

  it('shows tools only to an administrator credential holding their scopes', async () => {
    const readOnly = await openHarness({ scopes: ['payments:read'] });
    expect(toolNames((await readOnly.client.listTools()).tools)).toEqual([
      operationToolName('payments.obligation.read')
    ]);

    const writeOnly = await openHarness({ scopes: ['payments:write'] });
    expect(toolNames((await writeOnly.client.listTools()).tools)).toEqual(
      [
        'payments.obligation.read',
        'payments.obligation.create',
        'payments.collection-attempt.begin',
        'payments.dispute.record',
        'payments.obligation.cancel'
      ]
        .map(operationToolName)
        .sort()
    );
    expect(toolNames((await writeOnly.client.listTools()).tools)).not.toContain(
      operationToolName('payments.refund.request')
    );

    const refundOnly = await openHarness({ scopes: ['payments:refund'] });
    expect(toolNames((await refundOnly.client.listTools()).tools)).toEqual([
      operationToolName('payments.refund.request')
    ]);

    const defaults = await openHarness({ scopes: DEFAULT_AGENT_SCOPES });
    expect((await defaults.client.listTools()).tools).toEqual([]);

    const nonAdmin = await openHarness({
      scopes: ['payments:write', 'payments:refund'],
      isAdmin: false
    });
    expect((await nonAdmin.client.listTools()).tools).toEqual([]);
  });

  it('dispatches reads and commands through the registry with MCP actor and context key', async () => {
    const { client, dependencies, contexts, beforeInvoke } = await openHarness({
      scopes: ['payments:write', 'payments:refund']
    });
    const { service, repository } = dependencies;
    const actor = {
      surface: 'mcp',
      actorId: 'payments-mcp-admin',
      credentialId: 'payments-mcp-test-credential'
    } as const;

    const read = await client.callTool({
      name: operationToolName('payments.obligation.read'),
      arguments: { obligationId: OBLIGATION_ID }
    });
    expect(read.structuredContent).toMatchObject({ ok: true });
    expect(repository.findObligation).toHaveBeenCalledWith(OBLIGATION_ID);

    const createInput = {
      ownerReference: 'owner-1',
      kind: 'deposit',
      amountMinor: 100,
      currency: 'PLN',
      dueAt: '2026-02-01T00:00:00.000Z',
      expiresAt: '2026-03-01T00:00:00.000Z',
      requestId: REQUEST_ID,
      correlationId: CORRELATION_ID
    };
    await client.callTool({
      name: operationToolName('payments.obligation.create'),
      arguments: createInput
    });
    expect(service.createObligation).toHaveBeenCalledWith(
      {
        ...createInput,
        dueAt: new Date(createInput.dueAt),
        expiresAt: new Date(createInput.expiresAt)
      },
      actor
    );
    expect(
      contexts.find(({ id }) => id === 'payments.obligation.create')?.context
        .idempotencyKey
    ).toBe(REQUEST_ID);

    const beginInput = {
      obligationId: OBLIGATION_ID,
      providerKey: 'provider',
      idempotencyKey: 'attempt-1',
      amountMinor: 100,
      currency: 'PLN',
      requestId: 'begin-request-1',
      correlationId: CORRELATION_ID
    };
    await client.callTool({
      name: operationToolName('payments.collection-attempt.begin'),
      arguments: beginInput
    });
    // The provider idempotency key is domain evidence: it stays in the
    // input the service hashes, while `requestId` is the invocation key.
    expect(service.beginCollection).toHaveBeenCalledWith(beginInput, actor);
    expect(
      contexts.find(({ id }) => id === 'payments.collection-attempt.begin')
        ?.context.idempotencyKey
    ).toBe('begin-request-1');

    const refundInput = {
      settlementId: SETTLEMENT_ID,
      amountMinor: 100,
      currency: 'PLN',
      requestId: 'refund-request-1',
      correlationId: CORRELATION_ID
    };
    await client.callTool({
      name: operationToolName('payments.refund.request'),
      arguments: { ...refundInput, operatorAttested: true }
    });
    expect(service.requestRefund).toHaveBeenCalledWith(refundInput, {
      ...actor,
      operatorAttested: true
    });
    expect(
      contexts.find(({ id }) => id === 'payments.refund.request')?.context
        .idempotencyKey
    ).toBe('refund-request-1');
    expect(beforeInvoke).toHaveBeenCalledWith(
      'payments.refund.request',
      refundInput
    );

    const cancelInput = {
      obligationId: OBLIGATION_ID,
      ownerReference: 'owner-1',
      lockVersion: 3,
      requestId: 'cancel-request-1',
      correlationId: CORRELATION_ID
    };
    await client.callTool({
      name: operationToolName('payments.obligation.cancel'),
      arguments: cancelInput
    });
    expect(service.cancelObligation).toHaveBeenCalledWith(cancelInput, actor);
  });

  it('refuses the attested refund tool without operatorAttested', async () => {
    const { client, dependencies, beforeInvoke } = await openHarness({
      scopes: ['payments:refund']
    });
    const advertised = toolNames((await client.listTools()).tools);
    expect(advertised).toContain(operationToolName('payments.refund.request'));

    const base = {
      settlementId: SETTLEMENT_ID,
      amountMinor: 100,
      currency: 'PLN',
      requestId: 'refund-request-1',
      correlationId: CORRELATION_ID
    };
    for (const args of [base, { ...base, operatorAttested: false }]) {
      const refused = await client
        .callTool({
          name: operationToolName('payments.refund.request'),
          arguments: args
        })
        .catch(() => undefined);
      expect(refused?.isError ?? true).toBe(true);
    }
    expect(dependencies.service.requestRefund).not.toHaveBeenCalled();
    expect(beforeInvoke).not.toHaveBeenCalled();
  });

  it('rejects spoofed and malformed input before invoking the operation boundary', async () => {
    const { client, dependencies, beforeInvoke } = await openHarness({
      scopes: ['payments:write', 'payments:refund']
    });
    const invalidCalls = [
      {
        name: operationToolName('payments.obligation.read'),
        arguments: { obligationId: OBLIGATION_ID, userId: 'spoofed-user' }
      },
      {
        name: operationToolName('payments.obligation.create'),
        arguments: {
          ownerReference: 'owner-1',
          kind: 'deposit',
          amountMinor: 100,
          currency: 'PLN',
          requestId: REQUEST_ID
        }
      },
      {
        name: operationToolName('payments.obligation.create'),
        arguments: {
          ownerReference: 'owner-1',
          kind: 'deposit',
          amountMinor: 100,
          currency: 'PLN',
          ownerRequestHash: 'a'.repeat(64),
          requestId: REQUEST_ID,
          correlationId: CORRELATION_ID
        }
      },
      {
        name: operationToolName('payments.obligation.cancel'),
        arguments: {
          obligationId: OBLIGATION_ID,
          ownerReference: 'owner-1',
          requestId: 'cancel-request-1',
          correlationId: CORRELATION_ID
        }
      },
      {
        name: operationToolName('payments.collection-attempt.begin'),
        arguments: {
          obligationId: OBLIGATION_ID,
          providerKey: 'provider',
          idempotencyKey: 'attempt-1',
          amountMinor: 0,
          currency: 'PLN',
          requestId: 'begin-request-1',
          correlationId: CORRELATION_ID
        }
      }
    ];

    const denied = await Promise.all(
      invalidCalls.map(async (call) => {
        try {
          return (await client.callTool(call)).isError === true;
        } catch {
          return true;
        }
      })
    );
    expect(denied).toEqual(invalidCalls.map(() => true));
    expect(beforeInvoke).not.toHaveBeenCalled();
    expect(dependencies.service.createObligation).not.toHaveBeenCalled();
    expect(dependencies.service.beginCollection).not.toHaveBeenCalled();
    expect(dependencies.service.cancelObligation).not.toHaveBeenCalled();
    expect(dependencies.repository.findObligation).not.toHaveBeenCalled();
  });

  it('sanitizes unexpected errors and enforces registry authorization scopes', async () => {
    const failing = await openHarness({
      scopes: ['payments:write'],
      serviceOverrides: {
        createObligation: (async () => {
          throw new Error('database-password=private-value');
        }) as PaymentsOperationDependencies['service']['createObligation']
      }
    });
    const failure = await failing.client.callTool({
      name: operationToolName('payments.obligation.create'),
      arguments: {
        ownerReference: 'owner-1',
        kind: 'deposit',
        amountMinor: 100,
        currency: 'PLN',
        requestId: REQUEST_ID,
        correlationId: CORRELATION_ID
      }
    });
    expect(failure).toMatchObject({
      isError: true,
      structuredContent: {
        ok: false,
        error: { status: 503 }
      }
    });
    expect(JSON.stringify(failure)).not.toContain('database-password');

    const contexts: Array<{ id: string; context: OperationContext }> = [];
    const registry = operationRegistry(fakeDependencies(), contexts);
    const guest = operationContextFromGuest({
      guestId: 'guest-1',
      sessionId: 'session-1',
      entitlements: [],
      ipAddress: '127.0.0.1'
    });
    await expect(
      registry.invoke(
        'payments.obligation.read',
        { obligationId: OBLIGATION_ID },
        guest
      )
    ).rejects.toMatchObject({ status: 403, code: 'operation_forbidden' });
    await expect(
      registry.invoke(
        'payments.obligation.read',
        { obligationId: OBLIGATION_ID },
        operationContextFromCredential(credential([], true), 'mcp')
      )
    ).rejects.toMatchObject({ status: 403, code: 'missing_scope' });
    await expect(
      registry.invoke(
        'payments.obligation.read',
        { obligationId: OBLIGATION_ID },
        operationContextFromCredential(
          credential(['payments:read'], false),
          'mcp'
        )
      )
    ).rejects.toMatchObject({ status: 403, code: 'operation_forbidden' });
    await expect(
      registry.invoke(
        'payments.obligation.create',
        {
          ownerReference: 'owner-1',
          kind: 'deposit',
          amountMinor: 100,
          currency: 'PLN',
          requestId: REQUEST_ID,
          correlationId: CORRELATION_ID
        },
        operationContextFromCredential(
          credential(['payments:write'], true),
          'mcp'
        )
      )
    ).rejects.toMatchObject({
      status: 400,
      code: 'missing_idempotency_key'
    });
    await expect(
      registry.invoke(
        'payments.obligation.create',
        {
          ownerReference: 'owner-1',
          kind: 'deposit',
          amountMinor: 100,
          currency: 'PLN',
          requestId: REQUEST_ID,
          correlationId: CORRELATION_ID
        },
        operationContextFromCredential(
          credential(['payments:write'], true),
          'mcp',
          REQUEST_ID
        )
      )
    ).resolves.toMatchObject({ ok: true });
  });
});

describe('Payments MCP timestamps', () => {
  const create = (dueAt: string) =>
    paymentsMcpInputSchemas['payments.obligation.create'].safeParse({
      ownerReference: 'booking-1',
      kind: 'deposit',
      amountMinor: 1000,
      currency: 'EUR',
      dueAt,
      requestId: 'payments-request-1',
      correlationId: 'payments-correlation-1'
    });

  it('refuses a date that does not exist instead of rolling it over', () => {
    expect(create('2026-02-28T00:00:00Z').success).toBe(true);
    expect(create('2028-02-29T12:00:00.000Z').success).toBe(true);
    expect(create('2026-02-31T00:00:00Z').success).toBe(false);
    expect(create('2026-02-29T00:00:00Z').success).toBe(false);
    expect(create('2026-04-31T00:00:00Z').success).toBe(false);
  });
});
