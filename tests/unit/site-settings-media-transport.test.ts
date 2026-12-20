import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import type { ApiScope } from '@carlinacms/sveltekit/server/api/scopes';

vi.mock('@carlinacms/sveltekit/server/db', () => ({ db: null }));

const authState = vi.hoisted(() => ({
  credentials: new Map<string, ApiCredential>()
}));

const mediaState = vi.hoisted(() => ({
  deleteActors: [] as Array<Record<string, unknown>>
}));

vi.mock('@carlinacms/sveltekit/server/api/auth', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('@carlinacms/sveltekit/server/api/auth')
    >();
  return {
    ...actual,
    authenticateApiRequest: async (request: Request) => {
      const token = request.headers
        .get('authorization')
        ?.replace(/^Bearer\s+/i, '');
      const credential = token ? authState.credentials.get(token) : undefined;
      return credential
        ? { ok: true as const, credential }
        : {
            ok: false as const,
            response: Response.json(
              { error: { code: 'missing_token', message: 'Authenticate.' } },
              { status: 401 }
            )
          };
    },
    runIdempotentOperation: async (
      _credential: ApiCredential,
      _key: string,
      _fingerprint: string,
      perform: () => Promise<{ status: number; body: unknown }>
    ) => {
      const { status, body } = await perform();
      return { ok: true as const, status, body, replayed: false };
    }
  };
});

const assetRow = {
  id: 'asset-1',
  originalFilename: 'harbour.jpg',
  mimeType: 'image/jpeg',
  width: 10,
  height: 10,
  altEn: '',
  altDe: '',
  credit: null,
  creditPending: false,
  sourceUrl: null,
  focalX: 50,
  focalY: 50,
  lockVersion: 1,
  localizations: {}
};

vi.mock(
  '@carlinacms/sveltekit/server/api/agent-operations',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('@carlinacms/sveltekit/server/api/agent-operations')
      >();
    return {
      ...actual,
      uploadApiMedia: async () => ({
        ok: true as const,
        status: 202,
        asset: { ...assetRow, src: '/media/asset-1', duplicate: false }
      }),
      listApiMedia: async () => ({
        ok: true as const,
        status: 200,
        assets: [
          {
            ...assetRow,
            src: '/media/asset-1',
            variants: [
              {
                id: 'variant-1',
                mediaId: 'asset-1',
                kind: 'management',
                format: 'webp',
                width: 256
              }
            ]
          }
        ],
        nextCursor: 'cursor-2'
      }),
      updateApiMedia: async () => ({
        ok: true as const,
        status: 200,
        asset: { ...assetRow, lockVersion: 2, src: '/media/asset-1' }
      })
    };
  }
);

vi.mock(
  '@carlinacms/sveltekit/server/media-admin-service',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('@carlinacms/sveltekit/server/media-admin-service')
      >();
    return {
      ...actual,
      deleteMediaAsset: async (
        id: string,
        lockVersion: number,
        actor: Record<string, unknown>
      ) => {
        mediaState.deleteActors.push(actor);
        return {
          ok: true as const,
          status: 200,
          data: { id, filename: 'harbour.jpg', deleted: true, lockVersion }
        };
      }
    };
  }
);

import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import { createEngineApiRoutes } from '@carlinacms/agent/routes';
import type { ApiRoute } from '@carlinacms/agent/router';
import {
  createMediaAdminActions,
  listMediaForPicker
} from '@carlinacms/media/server/routes';
import { createAdminNavigationActions } from '@carlinacms/sveltekit/server/admin/navigation';
import { agentToolName } from '@carlinacms/core/site-definition';
import { API_SCOPES } from '@carlinacms/sveltekit/server/api/scopes';
import { northstarSiteDefinition } from '$lib/site/definition';
import { northstarMcpApplication } from '$lib/site/server/mcp';
import { getOperationRegistry } from '$lib/site/server/operations';

const credential = (
  role: 'editor' | 'admin',
  scopes: readonly ApiScope[] = [...API_SCOPES]
): ApiCredential => ({
  id: `transport-${role}`,
  kind: 'app-password',
  userId: `transport-${role}-user`,
  clientId: `transport-${role}-client`,
  name: `Transport ${role}`,
  roles: [role],
  isAdmin: role === 'admin',
  canPublish: role === 'admin',
  scopes: [...scopes],
  ipAddress: '127.0.0.1',
  token: `transport-${role}-token`
});

authState.credentials.set('editor', credential('editor'));
authState.credentials.set('admin', credential('admin'));
authState.credentials.set(
  'reader',
  credential('editor', ['media:read', 'site:read'])
);

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

async function toolsFor(token: string) {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = createCmsMcpServer(
    authState.credentials.get(token)!,
    northstarSiteDefinition,
    northstarMcpApplication
  );
  const client = new Client({ name: 'Transport parity', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  closers.push(async () => {
    await client.close();
    await server.close();
  });
  return {
    names: new Set((await client.listTools()).tools.map(({ name }) => name)),
    client
  };
}

const tool = (name: string) =>
  agentToolName(northstarSiteDefinition.agent, name);

function route(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
) {
  const routes = createEngineApiRoutes({
    registry: getOperationRegistry(),
    siteDefinition: northstarSiteDefinition
  });
  const found = routes.find((entry) => entry.path === path) as ApiRoute;
  const handler = found.methods[method];
  if (!handler) throw new Error(`${method} ${path} is not mounted.`);
  return handler;
}

function restEvent(
  token: string,
  method: string,
  body: unknown,
  params: Record<string, string> = {},
  idempotencyKey = 'transport-key'
) {
  return {
    request: new Request('http://example.test/api/admin-test', {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    }),
    url: new URL('http://example.test/api/admin-test'),
    params,
    getClientAddress: () => '127.0.0.1'
  } as never;
}

const json = async (response: Response) =>
  (await response.json()) as Record<string, unknown>;

const textOf = (result: { content?: unknown }) =>
  Array.isArray(result.content)
    ? result.content
        .map((part) =>
          part && typeof part === 'object' && 'text' in part
            ? String(part.text)
            : ''
        )
        .join('\n')
    : '';

const adminLocals = {
  user: { id: 'admin-1', role: 'admin' },
  session: { id: 'session-1' }
} as never;

const editorLocals = {
  user: { id: 'editor-1', role: 'editor' },
  session: { id: 'session-2' }
} as never;

const formEvent = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return {
    locals: adminLocals,
    request: new Request('http://example.test/admin', {
      method: 'POST',
      body: data
    }),
    getClientAddress: () => '127.0.0.1'
  } as never;
};

describe('site settings and media transport policy', () => {
  it('offers the configuration commands only to an administrator', async () => {
    const editor = await toolsFor('editor');
    const admin = await toolsFor('admin');
    for (const name of [
      'add_navigation_item',
      'update_navigation_item',
      'reorder_navigation',
      'remove_navigation_item',
      'add_redirect',
      'update_redirect',
      'remove_redirect',
      'add_locale',
      'update_locale',
      'update_locale_messages',
      'delete_media'
    ]) {
      expect(editor.names.has(tool(name)), `${name} for an editor`).toBe(false);
      expect(admin.names.has(tool(name)), `${name} for an administrator`).toBe(
        true
      );
    }
    // The reads stay available to an editor, as the existing tools were.
    for (const name of [
      'list_navigation',
      'list_redirects',
      'list_locales',
      'get_locale_messages',
      'list_media',
      'get_media',
      'search_openverse_images',
      'import_openverse_image',
      'upload_media',
      'update_media'
    ]) {
      expect(editor.names.has(tool(name)), `${name} for an editor`).toBe(true);
    }
  });

  it('refuses media deletion without the operator attestation', async () => {
    const admin = await toolsFor('admin');
    const without = await admin.client.callTool({
      name: tool('delete_media'),
      arguments: { id: 'asset-1', lockVersion: 1, idempotencyKey: 'delete-1' }
    });
    expect(without.isError).toBe(true);
    // The refusal names the missing attestation, not some unrelated error.
    expect(textOf(without)).toMatch(/operatorAttested/u);
    const withFalse = await admin.client.callTool({
      name: tool('delete_media'),
      arguments: {
        id: 'asset-1',
        lockVersion: 1,
        idempotencyKey: 'delete-2',
        operatorAttested: false
      }
    });
    expect(withFalse.isError).toBe(true);
    expect(textOf(withFalse)).toMatch(/operatorAttested/u);

    const withAttestation = await admin.client.callTool({
      name: tool('delete_media'),
      arguments: {
        id: 'asset-1',
        lockVersion: 1,
        idempotencyKey: 'delete-3',
        operatorAttested: true
      }
    });
    expect(withAttestation.structuredContent).toMatchObject({ ok: true });
  });

  it('returns the uploaded asset from upload_media after a successful upload', async () => {
    const admin = await toolsFor('admin');
    const uploaded = await admin.client.callTool({
      name: tool('upload_media'),
      arguments: {
        filename: 'harbour.jpg',
        mimeType: 'image/jpeg',
        dataBase64: 'aGFyYm91cg==',
        idempotencyKey: 'upload-1'
      }
    });
    expect(uploaded.isError).toBeFalsy();
    expect(uploaded.structuredContent).toMatchObject({
      ok: true,
      data: { id: 'asset-1', originalFilename: 'harbour.jpg' }
    });
  });

  it('answers the media REST list and update with the resource, not an empty object', async () => {
    const listed = await route(
      'v1/media',
      'GET'
    )(restEvent('admin', 'GET', undefined));
    expect(listed.status).toBe(200);
    expect(await json(listed)).toMatchObject({
      data: [{ id: 'asset-1' }],
      count: 1,
      nextCursor: 'cursor-2'
    });
    const updated = await route(
      'v1/media/[id]',
      'PATCH'
    )(
      restEvent(
        'admin',
        'PATCH',
        { lockVersion: 1, credit: 'Harbour' },
        { id: 'asset-1' },
        'update-rest-1'
      )
    );
    expect(updated.status).toBe(200);
    expect(await json(updated)).toMatchObject({
      id: 'asset-1',
      lockVersion: 2
    });
  });

  it('keeps the picker asset fields, including filename', async () => {
    const response = await listMediaForPicker(
      {
        locals: editorLocals,
        url: new URL('http://example.test/api/admin/media'),
        getClientAddress: () => '127.0.0.1'
      },
      getOperationRegistry()
    );
    const body = (await response.json()) as {
      assets: Array<Record<string, unknown>>;
      hasMore: boolean;
    };
    expect(body.assets[0]).toMatchObject({
      id: 'asset-1',
      filename: 'harbour.jpg',
      src: '/media/asset-1',
      thumbnail: '/media/asset-1/256.webp'
    });
    // No storage keys or row timestamps leak into the picker payload.
    expect(body.assets[0]).not.toHaveProperty('storedFilename');
    expect(body.assets[0]).not.toHaveProperty('originalFilename');
    expect(body.hasMore).toBe(true);
  });

  it('records the operator attestation for a REST media deletion', async () => {
    mediaState.deleteActors.length = 0;
    const response = await route(
      'v1/media/[id]',
      'DELETE'
    )(
      restEvent(
        'admin',
        'DELETE',
        { lockVersion: 1, operatorAttested: true },
        { id: 'asset-1' },
        'delete-rest-2'
      )
    );
    expect(response.status).toBe(200);
    expect(mediaState.deleteActors).toHaveLength(1);
    expect(mediaState.deleteActors[0]).toMatchObject({
      surface: 'rest',
      operatorAttested: true
    });
  });

  it('lets an administrator delete media from the screen, as a person present', async () => {
    mediaState.deleteActors.length = 0;
    const actions = createMediaAdminActions(getOperationRegistry());
    const result = (await actions.delete(
      formEvent({ id: 'asset-1', lockVersion: '1' })
    )) as { success?: boolean; code?: string };
    expect(result).toMatchObject({ success: true, code: 'media.deleted' });
    expect(mediaState.deleteActors[0]).toMatchObject({ surface: 'admin' });
    // The person is at the screen, so no agent attestation is recorded.
    expect(mediaState.deleteActors[0]).not.toHaveProperty('operatorAttested');

    await expect(
      actions.delete({
        ...(formEvent({ id: 'asset-1', lockVersion: '1' }) as object),
        locals: editorLocals
      } as never)
    ).rejects.toMatchObject({ status: 403 });
  });

  it('omits an absent translation group when adding navigation', async () => {
    const calls: Array<{ id: string; input: unknown }> = [];
    const actions = createAdminNavigationActions({
      invoke: async (id: string, input: unknown) => {
        calls.push({ id, input });
        return { ok: true, status: 201, data: { label: 'Home', locale: 'en' } };
      }
    } as never);
    await actions.add(
      formEvent({ locale: 'en', area: 'primary', label: 'Home', href: '/' })
    );
    expect(calls[0]).toMatchObject({ id: 'navigation.item.add' });
    expect(calls[0]!.input).not.toHaveProperty('translationGroupId');

    await actions.add(
      formEvent({
        locale: 'en',
        area: 'primary',
        label: 'Start',
        href: '/start',
        translationGroupId: 'group-1'
      })
    );
    expect(calls[1]!.input).toMatchObject({ translationGroupId: 'group-1' });
  });

  it('refuses every configuration command to an editor over REST', async () => {
    const cases: Array<{
      path: string;
      method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      body: unknown;
      params?: Record<string, string>;
    }> = [
      {
        path: 'v1/site/navigation/items',
        method: 'POST',
        body: { locale: 'en', area: 'main', label: 'Home', href: '/' }
      },
      {
        path: 'v1/site/navigation/items/[id]',
        method: 'PATCH',
        body: { lockVersion: 1, label: 'Home' },
        params: { id: 'nav-1' }
      },
      {
        path: 'v1/site/navigation/order',
        method: 'PUT',
        body: {
          locale: 'en',
          area: 'main',
          items: [{ id: 'nav-1', lockVersion: 1 }]
        }
      },
      {
        path: 'v1/site/navigation/items/[id]',
        method: 'DELETE',
        body: { lockVersion: 1 },
        params: { id: 'nav-1' }
      },
      {
        path: 'v1/site/locales',
        method: 'POST',
        body: {
          code: 'de',
          englishName: 'German',
          nativeName: 'Deutsch',
          direction: 'ltr',
          ogLocale: 'de_DE',
          configurationLockVersion: 1
        }
      },
      {
        path: 'v1/site/locales/[code]',
        method: 'PATCH',
        body: { lockVersion: 1, status: 'active' },
        params: { code: 'de' }
      },
      {
        path: 'v1/site/locales/[code]/messages',
        method: 'PUT',
        body: { lockVersion: 1, messages: {} },
        params: { code: 'de' }
      },
      {
        path: 'v1/site/redirects',
        method: 'POST',
        body: { fromPath: '/old', toPath: '/new' }
      },
      {
        path: 'v1/site/redirects/[id]',
        method: 'PATCH',
        body: { lockVersion: 1, active: false },
        params: { id: 'redirect-1' }
      },
      {
        path: 'v1/site/redirects/[id]',
        method: 'DELETE',
        body: { lockVersion: 1 },
        params: { id: 'redirect-1' }
      },
      {
        path: 'v1/media/[id]',
        method: 'DELETE',
        body: { lockVersion: 1, operatorAttested: true },
        params: { id: 'asset-1' }
      }
    ];
    const problems: string[] = [];
    for (const entry of cases) {
      const response = await route(
        entry.path,
        entry.method
      )(
        restEvent(
          'editor',
          entry.method,
          entry.body,
          entry.params,
          `${entry.method}-${entry.path}`
        )
      );
      const payload = await json(response);
      const code = (payload.error as { code?: string } | undefined)?.code;
      if (response.status !== 403 || code !== 'operation_forbidden')
        problems.push(
          `${entry.method} ${entry.path}: ${response.status} ${String(code)}`
        );
    }
    expect(problems).toEqual([]);
  });

  it('validates the body before invoking a configuration command', async () => {
    const response = await route(
      'v1/site/navigation/items',
      'POST'
    )(restEvent('admin', 'POST', { locale: 'en' }));
    expect(response.status).toBe(400);
    const payload = await json(response);
    expect((payload.error as { code?: string }).code).toBe('invalid_request');
  });

  it('requires the REST attestation for media deletion', async () => {
    const response = await route(
      'v1/media/[id]',
      'DELETE'
    )(
      restEvent(
        'admin',
        'DELETE',
        { lockVersion: 1 },
        { id: 'asset-1' },
        'delete-rest-1'
      )
    );
    expect(response.status).toBe(400);
    const payload = await json(response);
    expect((payload.error as { code?: string }).code).toBe('invalid_request');
  });

  it('withholds only the media write tools from a media read reader', async () => {
    const reader = await toolsFor('reader');
    expect(reader.names.has(tool('list_media'))).toBe(true);
    expect(reader.names.has(tool('get_media'))).toBe(true);
    // Search reads an external service and changes nothing.
    expect(reader.names.has(tool('search_openverse_images'))).toBe(true);
    expect(reader.names.has(tool('upload_media'))).toBe(false);
    expect(reader.names.has(tool('update_media'))).toBe(false);
    expect(reader.names.has(tool('import_openverse_image'))).toBe(false);
    expect(reader.names.has(tool('delete_media'))).toBe(false);
  });
});
