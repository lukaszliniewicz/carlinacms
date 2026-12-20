import { describe, expect, it } from 'vitest';
import {
  AGENT_SCOPE_PROFILES,
  DEFAULT_AGENT_SCOPES
} from '@carlinacms/sveltekit/server/api/scopes';
import { coreCmsModule } from '@carlinacms/core/core-module';

const operations = new Map(
  coreCmsModule.operations.map((operation) => [operation.id, operation])
);

type ExpectedOperation = {
  kind: 'query' | 'command';
  role: 'editor' | 'publisher' | 'admin';
  scopes: readonly string[];
  sideEffect?: 'none' | 'draft' | 'immediate-live' | 'destructive';
  attestation?: 'operator';
  rest?: `${string} ${string}`;
  mcp: string;
  omittedRest?: string;
  ui?: readonly string[];
};

const expected: Readonly<Record<string, ExpectedOperation>> = {
  'navigation.read': {
    kind: 'query',
    role: 'editor',
    scopes: ['site:read'],
    rest: 'GET /api/v1/site/navigation',
    mcp: 'list_navigation',
    ui: ['admin.navigation#load']
  },
  'navigation.item.add': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'POST /api/v1/site/navigation/items',
    mcp: 'add_navigation_item',
    ui: ['admin.navigation#add']
  },
  'navigation.item.update': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'PATCH /api/v1/site/navigation/items/{id}',
    mcp: 'update_navigation_item',
    ui: ['admin.navigation#save']
  },
  'navigation.item.move': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'PUT /api/v1/site/navigation/order',
    mcp: 'reorder_navigation',
    ui: ['admin.navigation#move']
  },
  'navigation.item.remove': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'DELETE /api/v1/site/navigation/items/{id}',
    mcp: 'remove_navigation_item',
    ui: ['admin.navigation#remove']
  },
  'locale.list': {
    kind: 'query',
    role: 'editor',
    scopes: ['site:read'],
    rest: 'GET /api/v1/site/locales',
    mcp: 'list_locales',
    ui: ['admin.languages#load']
  },
  'locale.messages.read': {
    kind: 'query',
    role: 'editor',
    scopes: ['site:read'],
    rest: 'GET /api/v1/site/locales/{code}/messages',
    mcp: 'get_locale_messages',
    ui: ['admin.languages#load']
  },
  'locale.create': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'POST /api/v1/site/locales',
    mcp: 'add_locale',
    ui: ['admin.languages#create']
  },
  'locale.update': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'PATCH /api/v1/site/locales/{code}',
    mcp: 'update_locale',
    ui: ['admin.languages#update']
  },
  'locale.messages.update': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'PUT /api/v1/site/locales/{code}/messages',
    mcp: 'update_locale_messages',
    ui: ['admin.languages#messages']
  },
  'redirect.list': {
    kind: 'query',
    role: 'editor',
    scopes: ['site:read'],
    rest: 'GET /api/v1/site/redirects',
    mcp: 'list_redirects',
    ui: ['admin.redirects#load']
  },
  'redirect.create': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'POST /api/v1/site/redirects',
    mcp: 'add_redirect',
    ui: ['admin.redirects#save']
  },
  'redirect.update': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'PATCH /api/v1/site/redirects/{id}',
    mcp: 'update_redirect',
    ui: ['admin.redirects#toggle', 'admin.redirects#save']
  },
  'redirect.remove': {
    kind: 'command',
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: 'immediate-live',
    rest: 'DELETE /api/v1/site/redirects/{id}',
    mcp: 'remove_redirect'
  },
  'media.list': {
    kind: 'query',
    role: 'editor',
    scopes: ['media:read'],
    rest: 'GET /api/v1/media',
    mcp: 'list_media'
  },
  'media.read': {
    kind: 'query',
    role: 'editor',
    scopes: ['media:read'],
    rest: 'GET /api/v1/media/{id}',
    mcp: 'get_media'
  },
  'media.upload': {
    kind: 'command',
    role: 'editor',
    scopes: ['media:write'],
    sideEffect: 'draft',
    mcp: 'upload_media',
    omittedRest:
      'The v1 REST profile has no convention for a binary body; editors upload through the existing administration media route (POST admin/media), and agents upload through MCP.'
  },
  'media.update': {
    kind: 'command',
    role: 'editor',
    scopes: ['media:write'],
    sideEffect: 'immediate-live',
    rest: 'PATCH /api/v1/media/{id}',
    mcp: 'update_media'
  },
  'media.delete': {
    kind: 'command',
    role: 'admin',
    scopes: ['content:delete'],
    sideEffect: 'destructive',
    attestation: 'operator',
    rest: 'DELETE /api/v1/media/{id}',
    mcp: 'delete_media',
    ui: ['admin.media#delete']
  },
  'media.openverse.search': {
    kind: 'query',
    role: 'editor',
    scopes: ['media:read'],
    rest: 'GET /api/v1/media/openverse/search',
    mcp: 'search_openverse_images'
  },
  'media.openverse.import': {
    kind: 'command',
    role: 'editor',
    scopes: ['media:write'],
    sideEffect: 'draft',
    rest: 'POST /api/v1/media/openverse/imports',
    mcp: 'import_openverse_image'
  }
};

describe('site settings and media operation policy', () => {
  it('declares every packet operation with its transport and policy', () => {
    const problems: string[] = [];
    for (const [id, want] of Object.entries(expected)) {
      const operation = operations.get(id);
      if (!operation) {
        problems.push(`${id} is not declared`);
        continue;
      }
      if (operation.kind !== want.kind) problems.push(`${id} kind`);
      if ((operation.policy.role ?? 'editor') !== want.role)
        problems.push(`${id} role`);
      expect(operation.policy.scopes, `${id} scopes`).toEqual(want.scopes);
      if (want.sideEffect && operation.policy.sideEffect !== want.sideEffect)
        problems.push(`${id} side effect`);
      if ((operation.policy.attestation ?? undefined) !== want.attestation)
        problems.push(`${id} attestation`);
      if (want.rest) {
        const rest = operation.adapters?.rest;
        if (!rest || `${rest.method} ${rest.path}` !== want.rest)
          problems.push(`${id} REST adapter`);
      } else if (want.omittedRest) {
        if (operation.adapters?.omitted?.rest !== want.omittedRest)
          problems.push(`${id} REST omission reason`);
      }
      if (operation.adapters?.mcp?.name !== want.mcp)
        problems.push(`${id} MCP adapter`);
      expect(
        [...(operation.adapters?.ui?.actions ?? [])],
        `${id} UI actions`
      ).toEqual([...(want.ui ?? [])]);
    }
    expect(problems).toEqual([]);
  });

  it('keeps content:delete out of every default credential preset', () => {
    const presets = [
      { name: 'DEFAULT_AGENT_SCOPES', scopes: DEFAULT_AGENT_SCOPES },
      ...Object.entries(AGENT_SCOPE_PROFILES).map(([name, scopes]) => ({
        name,
        scopes
      }))
    ];
    expect(
      presets
        .filter(({ scopes }) =>
          (scopes as readonly string[]).includes('content:delete')
        )
        .map(({ name }) => name)
    ).toEqual([]);
  });
});
