import type { McpServer } from '@modelcontextprotocol/server';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@carlinacms/sveltekit/server/api/auth', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@carlinacms/sveltekit/server/api/auth')
  >()),
  runIdempotentOperation: async (
    _credential: { id: string },
    _key: string | undefined,
    _fingerprint: string,
    perform: () => Promise<{ status: number; body: unknown }>
  ) => ({ ok: true, ...(await perform()), replayed: false })
}));

import { newsCmsModule } from '@carlinacms/module-news/definition';
import { registerNewsMcpOperations } from '@carlinacms/module-news/server/mcp';

const siteDefinition = {
  agent: {
    serverName: 'News test',
    apiName: 'News test',
    toolPrefix: 'newstest',
    resourceScheme: 'newstest',
    appPasswordHeader: 'x-news-test'
  }
} as SiteDefinition;

const credential = {
  id: 'news-mcp-test',
  kind: 'app-password',
  userId: 'news-mcp-editor',
  clientId: 'news-mcp-client',
  name: 'News MCP test',
  roles: ['admin'],
  isAdmin: true,
  canPublish: true,
  scopes: ['content:read', 'content:write', 'content:publish', 'site:write'],
  ipAddress: '203.0.113.9',
  token: 'news-mcp-token'
} as ApiCredential;

type RegisteredTool = {
  name: string;
  options: { description?: string };
  handler: (args: Record<string, unknown>, extra?: unknown) => Promise<unknown>;
};

function openPublishTools(invoke: (id: string, input: unknown) => unknown) {
  const operations = new Map(
    newsCmsModule.operations.map((operation) => [
      operation.id,
      { definition: operation }
    ])
  );
  const registry = {
    get: (id: string) => operations.get(id),
    has: (id: string) => operations.has(id),
    invoke: vi.fn(async (id: string, input: unknown) => invoke(id, input))
  } as unknown as ServerOperationRegistry;
  const tools: RegisteredTool[] = [];
  const server = {
    registerTool: (
      name: string,
      options: { description?: string },
      handler: RegisteredTool['handler']
    ) => {
      tools.push({ name, options, handler });
    }
  } as unknown as McpServer;
  registerNewsMcpOperations(
    server,
    credential,
    siteDefinition,
    registry,
    'publish'
  );
  return { tools, registry };
}

describe('News MCP scheduling tools', () => {
  it('documents scheduleVersion and passes service conflict codes through', async () => {
    const { tools, registry } = openPublishTools((id) =>
      id === 'news.article.schedule'
        ? {
            ok: false,
            status: 409,
            code: 'news.article_changed_elsewhere',
            message: 'This article changed elsewhere.',
            details: { code: 'news.article_changed_elsewhere' }
          }
        : {
            ok: false,
            status: 409,
            code: 'news.article_archived',
            message: 'Restore this article before scheduling it.',
            details: { code: 'news.article_archived' }
          }
    );
    const scheduleTool = tools.find((tool) =>
      tool.name.endsWith('schedule_article')
    );
    const cancelTool = tools.find((tool) =>
      tool.name.endsWith('cancel_article_schedule')
    );
    expect(scheduleTool?.options.description).toContain(
      'Pass scheduleVersion as the article list reports it'
    );
    expect(scheduleTool?.options.description).toContain(
      'page.schedule_changed_elsewhere'
    );
    expect(cancelTool?.options.description).toContain(
      'Pass scheduleVersion as the article list reports it'
    );
    expect(cancelTool?.options.description).toContain(
      'page.schedule_changed_elsewhere'
    );

    const scheduled = (await scheduleTool!.handler({
      idempotencyKey: 'news-schedule-1',
      pageId: 'page-1',
      lockVersion: 4,
      scheduleVersion: 3,
      publishAt: new Date(Date.now() + 10 * 60_000).toISOString()
    })) as {
      structuredContent: {
        error: { code: string; retryable: boolean };
      };
    };
    expect(scheduled.structuredContent.error).toMatchObject({
      code: 'news.article_changed_elsewhere',
      retryable: true
    });

    const cancelled = (await cancelTool!.handler({
      idempotencyKey: 'news-cancel-1',
      pageId: 'page-1',
      lockVersion: 4,
      scheduleVersion: 3
    })) as {
      structuredContent: {
        error: { code: string; retryable: boolean };
      };
    };
    expect(cancelled.structuredContent.error).toMatchObject({
      code: 'news.article_archived',
      retryable: false
    });
    expect(registry.invoke).toHaveBeenCalledWith(
      'news.article.cancel-schedule',
      expect.objectContaining({
        pageId: 'page-1',
        lockVersion: 4,
        scheduleVersion: 3
      }),
      expect.anything()
    );
  });
});
