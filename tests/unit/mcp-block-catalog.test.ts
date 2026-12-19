import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import { agentResourceUri } from '@carlinacms/core/site-definition';
import { northstarSiteDefinition } from '$lib/site/definition';
import { northstarMcpApplication } from '$lib/site/server/mcp';

function credential(scopes: ApiScope[]): ApiCredential {
  return {
    id: 'block-catalogue-credential',
    kind: 'app-password',
    userId: 'block-catalogue-user',
    clientId: 'block-catalogue-client',
    name: 'Block catalogue test',
    roles: ['admin'],
    isAdmin: true,
    canPublish: true,
    scopes,
    ipAddress: '127.0.0.1',
    token: 'block-catalogue-token'
  };
}

type CatalogueBlock = {
  kind: string;
  blockKind: string;
  allowedForPageKind?: boolean;
  fields?: Array<{
    path: string;
    kind: string;
    label: string;
    required?: boolean;
    localization: string;
    maxLength?: number;
  }>;
  example: { id: string; type: string; html: string };
  translationGuidance?: string;
};

describe('MCP block catalogue with data blocks', () => {
  it('lists data blocks with fields and page-kind marks, and exposes them in the resource', async () => {
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(
      credential(['schema:read', 'content:read']),
      northstarSiteDefinition,
      northstarMcpApplication
    );
    const client = new Client({
      name: 'Block catalogue test',
      version: '1.0.0'
    });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const result = await client.callTool({
        name: 'northstar_list_block_types',
        arguments: { locale: 'en', pageKind: 'feature-overview' }
      });
      const envelope = result.structuredContent as {
        ok: boolean;
        data: { blocks: CatalogueBlock[]; pageKind: string; rules: string[] };
      };
      expect(envelope.ok).toBe(true);
      expect(envelope.data.pageKind).toBe('feature-overview');
      const data = envelope.data.blocks.find(
        (block) => block.kind === 'data:call-to-action'
      );
      expect(data).toBeDefined();
      expect(data!.blockKind).toBe('call-to-action');
      expect(data!.allowedForPageKind).toBe(true);
      expect(data!.fields).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: 'heading',
            kind: 'text',
            label: 'Heading',
            required: true,
            localization: 'localized',
            maxLength: 90
          })
        ])
      );
      expect(data!.example.html).toContain('data-block-schema="1"');
      expect(
        envelope.data.blocks.find((block) => block.kind === 'figure')
          ?.allowedForPageKind
      ).toBe(false);
      expect(envelope.data.rules.join(' ')).toContain(
        'translate only the localized fields'
      );

      const resource = await client.readResource({
        uri: agentResourceUri(northstarSiteDefinition.agent, 'block-catalog')
      });
      const [content] = resource.contents;
      if (!content || !('text' in content)) {
        throw new Error('The block catalog resource did not return text.');
      }
      const blocks = JSON.parse(content.text) as CatalogueBlock[];
      expect(
        blocks.find((block) => block.kind === 'data:call-to-action')
      ).toMatchObject({
        blockKind: 'call-to-action',
        example: { html: expect.stringContaining('data-block-schema="1"') }
      });
    } finally {
      await client.close();
      await server.close();
    }
  });
});
