import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it } from 'vitest';
import { API_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import { type ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import { agentToolName } from '@carlinacms/core/site-definition';
import {
  frameworkMcpTools,
  registerFrameworkTool,
  type FrameworkMcpToolName
} from '@carlinacms/agent/mcp/framework-tools';
import {
  success,
  toolEnvelopeSchema,
  toolResult
} from '@carlinacms/agent/mcp/tool-result';
import { northstarSiteDefinition } from '$lib/site/definition';
import { northstarMcpApplication } from '$lib/site/server/mcp';

const connections: Array<{
  client: Client;
  server: ReturnType<typeof createCmsMcpServer>;
}> = [];

afterEach(async () => {
  await Promise.all(
    connections.splice(0).map(async ({ client, server }) => {
      await client.close();
      await server.close();
    })
  );
});

function administratorCredential(): ApiCredential {
  return {
    id: 'manifest-test-credential',
    kind: 'app-password',
    userId: 'manifest-test-user',
    clientId: 'manifest-test-client',
    name: 'Manifest test',
    roles: ['admin'],
    isAdmin: true,
    canPublish: true,
    scopes: [...API_SCOPES],
    ipAddress: '127.0.0.1',
    token: 'manifest-test-token'
  };
}

describe('MCP tool manifest', () => {
  it('accounts for every registered tool as a registry adapter or a framework tool', async () => {
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(
      administratorCredential(),
      northstarSiteDefinition,
      northstarMcpApplication
    );
    const client = new Client({ name: 'Manifest gate', version: '1.0.0' });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    connections.push({ client, server });

    const names = (await client.listTools()).tools.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);

    const agent = northstarSiteDefinition.agent;
    const adapterToolNames = new Set(
      northstarMcpApplication.operationRegistry.operations.flatMap(
        (operation) => {
          const adapter = operation.definition.adapters?.mcp;
          return adapter ? [agentToolName(agent, adapter.name)] : [];
        }
      )
    );
    const frameworkToolNames = new Set(
      Object.keys(frameworkMcpTools).map((name) => agentToolName(agent, name))
    );

    const unaccounted = names.filter(
      (name) => !adapterToolNames.has(name) && !frameworkToolNames.has(name)
    );
    expect(
      unaccounted,
      'Registered tools that are neither registry MCP adapters nor frameworkMcpTools entries'
    ).toEqual([]);

    const unregistered = [...frameworkToolNames].filter(
      (name) => !names.includes(name)
    );
    expect(
      unregistered,
      'frameworkMcpTools entries that were not registered'
    ).toEqual([]);
  });

  it('gives every framework tool a one-sentence reason without an em dash', () => {
    for (const [name, entry] of Object.entries(frameworkMcpTools)) {
      expect(entry.reason.trim(), `${name} reason is empty`).not.toBe('');
      expect(entry.reason, `${name} reason contains an em dash`).not.toContain(
        '—'
      );
      expect(
        entry.reason.trim().endsWith('.'),
        `${name} reason is not a sentence`
      ).toBe(true);
      expect(
        entry.reason.split('. '),
        `${name} reason is more than one sentence`
      ).toHaveLength(1);
    }
  });

  it('rejects an unlisted hand-written tool name', async () => {
    const server = new McpServer({
      name: 'Manifest helper gate',
      version: '1.0.0'
    });
    try {
      const config = {
        inputSchema: toolEnvelopeSchema,
        outputSchema: toolEnvelopeSchema
      };
      const handler = async () => toolResult(success({}));
      expect(() =>
        registerFrameworkTool(
          server,
          northstarSiteDefinition.agent,
          // A caller without the type checker can still pass any name.
          'not_a_framework_tool' as FrameworkMcpToolName,
          config,
          handler
        )
      ).toThrow(/not listed in frameworkMcpTools/);
      expect(() =>
        registerFrameworkTool(
          server,
          northstarSiteDefinition.agent,
          'explain_system',
          config,
          handler
        )
      ).not.toThrow();
    } finally {
      await server.close();
    }
  });
});
