import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import { agentResourceUri } from '@carlinacms/core/site-definition';
import { northstarSiteDefinition } from '$lib/site/definition';
import { northstarMcpApplication } from '$lib/site/server/mcp';
import { noContactMcpApplication } from '../fixtures/no-contact/application';
import { noNewsMcpApplication } from '../fixtures/no-news/application';
import { noPeopleMcpApplication } from '../fixtures/no-people/application';

const connections: Array<{
  client: Client;
  server: ReturnType<typeof createCmsMcpServer>;
}> = [];

function credential(scopes: ApiScope[]): ApiCredential {
  return {
    id: 'candidate-test-credential',
    kind: 'app-password',
    userId: 'candidate-test-user',
    clientId: 'candidate-test-client',
    name: 'Candidate test',
    roles: ['admin'],
    isAdmin: true,
    canPublish: true,
    scopes,
    ipAddress: '127.0.0.1',
    token: 'candidate-test-token'
  };
}

type BlockCatalogEntry = {
  kind: string;
  managedKind?: string;
};

afterEach(async () => {
  await Promise.all(
    connections.splice(0).map(async ({ client, server }) => {
      await client.close();
      await server.close();
    })
  );
});

describe('MCP operation registration', () => {
  it('registers domain adapters independently of content scopes', async () => {
    const phases: string[] = [];
    const server = createCmsMcpServer(
      credential(['booking:read']),
      northstarSiteDefinition,
      {
        ...northstarMcpApplication,
        registerModuleOperations(
          _server,
          _credential,
          _definition,
          _registry,
          phase
        ) {
          phases.push(phase);
        }
      }
    );
    try {
      expect(phases).toEqual(['domain']);
    } finally {
      await server.close();
    }
  });
  it('runs the publish phase, where removals register, for a credential that may only delete', async () => {
    const phasesFor = async (scopes: ApiScope[]) => {
      const phases: string[] = [];
      const server = createCmsMcpServer(
        credential(scopes),
        northstarSiteDefinition,
        {
          ...northstarMcpApplication,
          registerModuleOperations(
            _server,
            _credential,
            _definition,
            _registry,
            phase
          ) {
            phases.push(phase);
          }
        }
      );
      await server.close();
      return phases;
    };

    expect(await phasesFor(['content:read', 'content:delete'])).toContain(
      'publish'
    );
    expect(await phasesFor(['content:read'])).not.toContain('publish');
  });

  it('registers shared site operations exactly once', async () => {
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(
      credential([
        'schema:read',
        'site:read',
        'site:write',
        'users:read',
        'users:write'
      ]),
      northstarSiteDefinition,
      northstarMcpApplication
    );
    const client = new Client({
      name: 'Candidate gate',
      version: '1.0.0'
    });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    connections.push({ client, server });

    const names = (await client.listTools()).tools.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(
      names.filter((name) => name === 'northstar_get_site_overview')
    ).toHaveLength(1);
    expect(names).toEqual(
      expect.arrayContaining([
        'northstar_get_brand_profile',
        'northstar_get_site_theme',
        'northstar_get_site_seo',
        'northstar_list_users'
      ])
    );
  });

  it('answers an unregistered tool with a protocol error', async () => {
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(
      credential(['content:read']),
      northstarSiteDefinition,
      northstarMcpApplication
    );
    const client = new Client({ name: 'Unknown tool', version: '1.0.0' });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    connections.push({ client, server });

    // MCP SDK 2.x reports an unknown tool as a protocol error, not as a tool
    // result with `isError` set; the JSON-RPC code is Invalid params.
    await expect(
      client.callTool({ name: 'northstar_no_such_tool', arguments: {} })
    ).rejects.toMatchObject({ code: -32602 });
  });

  it('exposes publishing to a publisher credential but not administration', async () => {
    const publisher: ApiCredential = {
      id: 'publisher-credential',
      kind: 'app-password',
      userId: 'publisher-user',
      clientId: 'publisher-client',
      name: 'Publisher',
      roles: ['publisher'],
      isAdmin: false,
      canPublish: true,
      scopes: [
        'content:read',
        'content:write',
        'content:publish',
        'site:read',
        'site:write'
      ],
      ipAddress: '127.0.0.1',
      token: 'publisher-token'
    };
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(
      publisher,
      northstarSiteDefinition,
      northstarMcpApplication
    );
    const client = new Client({ name: 'Publisher gate', version: '1.0.0' });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    connections.push({ client, server });

    const names = (await client.listTools()).tools.map(({ name }) => name);
    expect(names).toContain('northstar_publish_page');
    expect(names).toContain('northstar_unpublish_page');
    expect(names).not.toContain('northstar_update_brand_profile');
    expect(names).not.toContain('northstar_list_users');
  });

  it.each([
    {
      name: 'no-news',
      application: noNewsMcpApplication,
      hasNews: false,
      hasPeople: false
    },
    {
      name: 'no-people',
      application: noPeopleMcpApplication,
      hasNews: true,
      hasPeople: false
    },
    {
      name: 'no-contact',
      application: noContactMcpApplication,
      hasNews: true,
      hasPeople: true
    }
  ])(
    'exposes only mounted optional module operations and blocks for $name',
    async ({ application, hasNews, hasPeople }) => {
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
      const server = createCmsMcpServer(
        credential(['schema:read', 'content:read']),
        northstarSiteDefinition,
        application
      );
      const client = new Client({
        name: 'Optional module omission test',
        version: '1.0.0'
      });
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      connections.push({ client, server });

      const names = (await client.listTools()).tools.map(({ name }) => name);
      expect(new Set(names).size).toBe(names.length);
      expect(names).toEqual(
        expect.arrayContaining([
          'northstar_list_pages',
          'northstar_list_block_types'
        ])
      );
      expect(names.includes('northstar_list_articles')).toBe(hasNews);
      const teamMemberTools = names.filter((name) =>
        name.includes('_team_member')
      );
      if (hasPeople) {
        expect(teamMemberTools).toContain('northstar_list_team_members');
      } else {
        expect(teamMemberTools).toEqual([]);
      }

      const blockCatalogUri = agentResourceUri(
        northstarSiteDefinition.agent,
        'block-catalog'
      );
      expect(blockCatalogUri).toBe('northstar://block-catalog');
      const resource = await client.readResource({ uri: blockCatalogUri });
      expect(resource.contents).toHaveLength(1);
      const [content] = resource.contents;
      if (!content || !('text' in content)) {
        throw new Error('The block catalog resource did not return text.');
      }
      const blocks = JSON.parse(content.text) as BlockCatalogEntry[];
      expect(
        blocks.some(
          ({ kind, managedKind }) =>
            kind === 'managed:team' && managedKind === 'team'
        )
      ).toBe(hasPeople);
    }
  );
});
