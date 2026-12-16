import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry
} from '@carlinacms/core/cms-registry';
import { agentToolName } from '@carlinacms/core/site-definition';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import type { BookingAdminService } from '@carlinacms/module-booking/server/contracts';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import { bookingCommandReceipts } from '@carlinacms/module-booking/server/db-schema';
import { createBookingOperationRegistrations } from '@carlinacms/module-booking/server/operations';
import { registerBookingMcpOperations } from '@carlinacms/module-booking/server/mcp';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { auditEvents } from '@carlinacms/sveltekit/server/db/schema/core';
import { createServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import { northstarSiteDefinition } from '../../apps/reference-site/src/lib/site/definition.ts';

interface McpConnection {
  readonly client: Client;
  readonly server: McpServer;
}

function objectRecord(value: unknown, label: string): Record<string, unknown> {
  assert.ok(
    value !== null && typeof value === 'object' && !Array.isArray(value),
    `${label} must be an object`
  );
  return value as Record<string, unknown>;
}

function expectDomainSuccess(
  result: Awaited<ReturnType<Client['callTool']>>,
  label: string
): Record<string, unknown> {
  assert.notEqual(result.isError, true, `${label} must succeed`);
  const envelope = objectRecord(result.structuredContent, `${label} envelope`);
  assert.equal(envelope.ok, true, `${label} envelope must be successful`);
  const domainResult = objectRecord(envelope.data, `${label} domain result`);
  assert.equal(domainResult.ok, true, `${label} domain operation must succeed`);
  assert.ok(
    typeof domainResult.status === 'number' &&
      domainResult.status >= 200 &&
      domainResult.status < 300,
    `${label} must return a successful domain status`
  );
  return domainResult;
}

function expectConflict(
  result: Awaited<ReturnType<Client['callTool']>>,
  label: string
): void {
  assert.equal(result.isError, true, `${label} must be an MCP tool error`);
  const envelope = objectRecord(result.structuredContent, `${label} envelope`);
  assert.equal(envelope.ok, false, `${label} must return a failure envelope`);
  const error = objectRecord(envelope.error, `${label} error`);
  assert.equal(error.status, 409, `${label} must return HTTP-style status 409`);
}

function isFailureEnvelope(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    'ok' in value &&
    value.ok === false
  );
}

function makeCredential(scopes: ApiCredential['scopes']): ApiCredential {
  return {
    id: randomUUID(),
    kind: 'app-password',
    userId: randomUUID(),
    clientId: randomUUID(),
    name: 'Booking MCP runtime verifier',
    roles: ['admin'],
    isAdmin: true,
    canPublish: scopes.includes('content:publish'),
    scopes: [...scopes],
    ipAddress: '127.0.0.1',
    token: `booking-mcp-runtime-${randomUUID()}`
  };
}

async function closeConnection(connection: McpConnection): Promise<void> {
  await Promise.allSettled([
    connection.client.close(),
    connection.server.close()
  ]);
}

async function openConnection(
  credential: ApiCredential,
  registry: ReturnType<typeof createServerRegistry>
): Promise<McpConnection> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = new McpServer(
    { name: 'booking-mcp-runtime-verifier', version: '1.0.0' },
    { instructions: 'Disposable Booking MCP runtime verification.' }
  );
  const client = new Client({
    name: 'booking-mcp-runtime-client',
    version: '1.0.0'
  });
  registerBookingMcpOperations(
    server,
    credential,
    northstarSiteDefinition,
    registry
  );

  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return { client, server };
  } catch (error) {
    await closeConnection({ client, server });
    throw error;
  }
}

function createServerRegistry(service: BookingAdminService) {
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [{ ...bookingCmsModule, dependencies: [] }]
  });
  return createServerOperationRegistry(
    cmsRegistry,
    createBookingOperationRegistrations(service)
  );
}

function toolName(
  registry: ReturnType<typeof createServerRegistry>,
  operationId: string
): string {
  const operation = registry.cmsRegistry.getOperation(operationId);
  const name = operation?.adapters?.mcp?.name;
  assert.ok(name, `Booking operation ${operationId} must define an MCP tool`);
  return agentToolName(northstarSiteDefinition.agent, name);
}

async function assertCommandReceipt(
  database: BookingDatabase,
  operationId: string,
  requestId: string,
  expectedOutcome: string
): Promise<void> {
  const rows = await database
    .select({
      id: bookingCommandReceipts.id,
      requestHash: bookingCommandReceipts.requestHash,
      outcome: bookingCommandReceipts.outcome
    })
    .from(bookingCommandReceipts)
    .where(
      and(
        eq(bookingCommandReceipts.operationId, operationId),
        eq(bookingCommandReceipts.requestId, requestId)
      )
    );
  assert.equal(
    rows.length,
    1,
    `${operationId} must persist exactly one command receipt`
  );
  assert.match(rows[0]!.requestHash, /^[0-9a-f]{64}$/u);
  assert.equal(rows[0]!.outcome, expectedOutcome);
}

async function assertNoCommandReceipt(
  database: BookingDatabase,
  operationId: string,
  requestId: string
): Promise<void> {
  const rows = await database
    .select({ id: bookingCommandReceipts.id })
    .from(bookingCommandReceipts)
    .where(
      and(
        eq(bookingCommandReceipts.operationId, operationId),
        eq(bookingCommandReceipts.requestId, requestId)
      )
    );
  assert.equal(rows.length, 0, `${operationId} must not persist a receipt`);
}

async function assertMcpAudit(
  database: BookingDatabase,
  action: string,
  entityId: string,
  actorId: string
): Promise<void> {
  const rows = await database
    .select({
      actorId: auditEvents.actorId,
      action: auditEvents.action,
      entityId: auditEvents.entityId,
      payload: auditEvents.payload
    })
    .from(auditEvents)
    .where(
      and(eq(auditEvents.action, action), eq(auditEvents.entityId, entityId))
    );
  assert.equal(rows.length, 1, `${action} must persist exactly one audit`);
  assert.equal(
    rows[0]!.actorId,
    actorId,
    `${action} must retain the MCP actor`
  );
  const payload = objectRecord(rows[0]!.payload, `${action} audit payload`);
  assert.equal(payload.surface, 'mcp', `${action} audit surface must be mcp`);
}

/** Exercise Booking's administrator tools through the real MCP SDK and schema. */
export async function verifyBookingMcpRuntime(
  service: BookingAdminService,
  database: BookingDatabase
): Promise<void> {
  const registry = createServerRegistry(service);
  const adminCredential = makeCredential([
    'booking:read',
    'booking:write',
    'booking:attest'
  ]);
  const readOnlyCredential: ApiCredential = {
    ...adminCredential,
    id: randomUUID(),
    clientId: randomUUID(),
    name: 'Booking MCP runtime read-only verifier',
    scopes: ['booking:read'],
    token: `booking-mcp-read-only-${randomUUID()}`
  };
  const connections: McpConnection[] = [];

  try {
    const admin = await openConnection(adminCredential, registry);
    connections.push(admin);
    assert.equal(
      admin.client.getServerVersion()?.name,
      'booking-mcp-runtime-verifier',
      'MCP initialize must negotiate the Booking verifier server'
    );
    const adminTools = await admin.client.listTools();
    const adminToolNames = new Set(adminTools.tools.map((tool) => tool.name));
    const createResourceTool = toolName(registry, 'booking.resource.create');
    const updateResourceTool = toolName(registry, 'booking.resource.update');
    const readResourceTool = toolName(registry, 'booking.resource.read');
    const createPolicyTool = toolName(
      registry,
      'booking.reservation-policy.create-draft'
    );
    const replacePolicyTool = toolName(
      registry,
      'booking.reservation-policy.replace'
    );
    const publishPolicyTool = toolName(
      registry,
      'booking.reservation-policy.publish'
    );
    for (const name of [
      createResourceTool,
      updateResourceTool,
      readResourceTool,
      createPolicyTool,
      replacePolicyTool,
      publishPolicyTool
    ]) {
      assert.ok(adminToolNames.has(name), `MCP tools/list must expose ${name}`);
    }

    const resourceInput = {
      code: `mcp-${randomUUID()}`,
      label: 'MCP runtime resource',
      timezone: 'Europe/Warsaw',
      currency: 'PLN'
    };
    const createRequestId = randomUUID();
    const createArguments = {
      input: resourceInput,
      requestId: createRequestId
    };
    const createdDomain = expectDomainSuccess(
      await admin.client.callTool({
        name: createResourceTool,
        arguments: createArguments
      }),
      'Booking MCP resource.create'
    );
    const createdResource = objectRecord(
      createdDomain.data,
      'Booking MCP created resource'
    );
    assert.equal(createdResource.code, resourceInput.code);
    assert.equal(createdResource.version, 1);
    assert.equal(createdDomain.replayed, false);
    const resourceId = String(createdResource.id);

    const replayDomain = expectDomainSuccess(
      await admin.client.callTool({
        name: createResourceTool,
        arguments: createArguments
      }),
      'Booking MCP resource.create exact replay'
    );
    const replayedResource = objectRecord(
      replayDomain.data,
      'Booking MCP replayed resource'
    );
    assert.equal(replayedResource.id, resourceId);
    assert.equal(replayDomain.replayed, true);

    expectConflict(
      await admin.client.callTool({
        name: createResourceTool,
        arguments: {
          input: { ...resourceInput, label: 'Changed replay payload' },
          requestId: createRequestId
        }
      }),
      'Booking MCP resource.create changed-request replay'
    );
    await assertCommandReceipt(
      database,
      'booking.resource.create',
      createRequestId,
      'created'
    );
    await assertMcpAudit(
      database,
      'booking.resource.create',
      resourceId,
      adminCredential.userId
    );

    const updateRequestId = randomUUID();
    const updateDomain = expectDomainSuccess(
      await admin.client.callTool({
        name: updateResourceTool,
        arguments: {
          resourceId,
          input: { ...resourceInput, label: 'MCP runtime resource updated' },
          lockVersion: createdResource.version,
          requestId: updateRequestId
        }
      }),
      'Booking MCP resource.update'
    );
    const updatedResource = objectRecord(
      updateDomain.data,
      'Booking MCP updated resource'
    );
    assert.equal(updatedResource.version, 2);
    await assertCommandReceipt(
      database,
      'booking.resource.update',
      updateRequestId,
      'updated'
    );
    await assertMcpAudit(
      database,
      'booking.resource.update',
      resourceId,
      adminCredential.userId
    );

    const staleUpdateRequestId = randomUUID();
    expectConflict(
      await admin.client.callTool({
        name: updateResourceTool,
        arguments: {
          resourceId,
          input: { ...resourceInput, label: 'Stale MCP runtime resource' },
          lockVersion: createdResource.version,
          requestId: staleUpdateRequestId
        }
      }),
      'Booking MCP resource.update stale lock'
    );
    await assertNoCommandReceipt(
      database,
      'booking.resource.update',
      staleUpdateRequestId
    );

    const policySettings = {
      deposit: {
        mode: 'fixed-minor',
        amountMinor: 20_000,
        dueWithinHours: 24
      },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    };
    const createPolicyRequestId = randomUUID();
    const policyDraftDomain = expectDomainSuccess(
      await admin.client.callTool({
        name: createPolicyTool,
        arguments: {
          input: {
            resourceId,
            label: 'MCP runtime policy draft',
            ...policySettings
          },
          requestId: createPolicyRequestId
        }
      }),
      'Booking MCP reservation-policy.create-draft'
    );
    const policyDraft = objectRecord(
      policyDraftDomain.data,
      'Booking MCP created reservation policy'
    );
    assert.equal(policyDraft.state, 'draft');
    assert.equal(policyDraft.lockVersion, 1);
    const policyId = String(policyDraft.id);
    await assertCommandReceipt(
      database,
      'booking.reservation-policy.create-draft',
      createPolicyRequestId,
      'created'
    );

    const replacePolicyRequestId = randomUUID();
    const replacedPolicyDomain = expectDomainSuccess(
      await admin.client.callTool({
        name: replacePolicyTool,
        arguments: {
          policyId,
          label: 'MCP runtime policy reviewed',
          ...policySettings,
          lockVersion: policyDraft.lockVersion,
          requestId: replacePolicyRequestId
        }
      }),
      'Booking MCP reservation-policy.replace'
    );
    const replacedPolicy = objectRecord(
      replacedPolicyDomain.data,
      'Booking MCP replaced reservation policy'
    );
    assert.equal(replacedPolicy.state, 'draft');
    assert.equal(replacedPolicy.lockVersion, 2);
    const policySnapshot = objectRecord(
      replacedPolicy.snapshot,
      'Booking MCP reservation policy snapshot'
    );
    const deposit = objectRecord(policySnapshot.deposit, 'policy deposit');
    const balanceDue = objectRecord(
      policySnapshot.balanceDue,
      'policy balance due'
    );
    const cancellation = objectRecord(
      policySnapshot.cancellation,
      'policy cancellation'
    );
    assert.equal(deposit.mode, 'fixed-minor');
    assert.equal(deposit.amountMinor, 20_000);
    assert.equal(balanceDue.mode, 'on-arrival');
    assert.equal(cancellation.mode, 'non-refundable');
    await assertCommandReceipt(
      database,
      'booking.reservation-policy.replace',
      replacePolicyRequestId,
      'updated'
    );

    const publishPolicyRequestId = randomUUID();
    const publishedPolicyDomain = expectDomainSuccess(
      await admin.client.callTool({
        name: publishPolicyTool,
        arguments: {
          policyId,
          lockVersion: replacedPolicy.lockVersion,
          requestId: publishPolicyRequestId,
          operatorAttested: true
        }
      }),
      'Booking MCP reservation-policy.publish'
    );
    const publishedPolicy = objectRecord(
      publishedPolicyDomain.data,
      'Booking MCP published reservation policy'
    );
    assert.equal(publishedPolicy.state, 'active');
    assert.equal(publishedPolicy.lockVersion, 3);
    await assertCommandReceipt(
      database,
      'booking.reservation-policy.publish',
      publishPolicyRequestId,
      'updated'
    );
    await assertMcpAudit(
      database,
      'booking.reservation-policy.create-draft',
      policyId,
      adminCredential.userId
    );
    await assertMcpAudit(
      database,
      'booking.reservation-policy.replace',
      policyId,
      adminCredential.userId
    );
    await assertMcpAudit(
      database,
      'booking.reservation-policy.publish',
      policyId,
      adminCredential.userId
    );

    const readOnly = await openConnection(readOnlyCredential, registry);
    connections.push(readOnly);
    assert.equal(
      readOnly.client.getServerVersion()?.name,
      'booking-mcp-runtime-verifier',
      'read-only MCP connection must initialize independently'
    );
    const readOnlyTools = await readOnly.client.listTools();
    const readOnlyToolNames = new Set(
      readOnlyTools.tools.map((tool) => tool.name)
    );
    assert.ok(readOnlyToolNames.has(readResourceTool));
    assert.ok(
      !readOnlyToolNames.has(createResourceTool),
      'booking:read credentials must not receive the resource.create tool'
    );
    const deniedRequestId = randomUUID();
    let writeDenied = false;
    try {
      const deniedResult = await readOnly.client.callTool({
        name: createResourceTool,
        arguments: {
          input: {
            code: `mcp-read-only-${randomUUID()}`,
            label: 'Must not be created',
            timezone: 'Europe/Warsaw',
            currency: 'PLN'
          },
          requestId: deniedRequestId
        }
      });
      writeDenied =
        deniedResult.isError === true ||
        isFailureEnvelope(deniedResult.structuredContent);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      writeDenied =
        message.toLowerCase().includes('not found') &&
        message.includes(createResourceTool);
    }
    assert.ok(
      writeDenied,
      'read-only MCP connection must deny resource.create'
    );
    await assertNoCommandReceipt(
      database,
      'booking.resource.create',
      deniedRequestId
    );

    const unchangedDomain = expectDomainSuccess(
      await admin.client.callTool({
        name: readResourceTool,
        arguments: { resourceId }
      }),
      'Booking MCP resource.read after read-only write attempt'
    );
    const unchangedResource = objectRecord(
      unchangedDomain.data,
      'Booking MCP resource after read-only write attempt'
    );
    assert.equal(unchangedResource.version, updatedResource.version);
    assert.equal(unchangedResource.label, updatedResource.label);
  } finally {
    await Promise.all(connections.map(closeConnection));
  }
}
