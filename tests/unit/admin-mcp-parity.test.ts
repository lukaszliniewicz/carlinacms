import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';
import type { ApiCredential } from '@carlinacms/agent/auth';
import { createAgentAccessAdminScreens } from '@carlinacms/agent/admin/agent-access';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import { agentToolName } from '@carlinacms/core/site-definition';
import {
  createMediaAdminScreens,
  createMediaApiRoutes
} from '@carlinacms/media/server/mount';
import { createEngineAdminScreens } from '@carlinacms/sveltekit/server/admin/screens';
import { createEngineApiRoutes } from '@carlinacms/sveltekit/server/api/routes';
import {
  API_SCOPES,
  filterApiScopesForRole
} from '@carlinacms/sveltekit/server/api/scopes';
import { northstarSiteDefinition } from '$lib/site/definition';
import { northstarApplicationRuntime } from '$lib/site/server/application-runtime';
import { northstarMcpApplication } from '$lib/site/server/mcp';
import { getOperationRegistry } from '$lib/site/server/operations';

type Role = 'editor' | 'publisher' | 'admin';

/**
 * What an agent uses for each action the reference administration offers:
 * every screen load and form action, and every admin JSON route. `tools`
 * maps each MCP tool to the least role the admin action requires; a
 * credential of that role must be offered the tool. `browser` is maintainer decision M11's
 * only exception: a step that needs the person's own browser.
 */
const adminParity: Readonly<
  Record<
    string,
    | { readonly tools: Readonly<Record<string, Role>> }
    | { readonly browser: string }
  >
> = {
  'admin.dashboard#load': {
    tools: { get_site_overview: 'editor', get_maintenance_status: 'editor' }
  },
  'admin.pages#load': { tools: { list_pages: 'editor' } },
  'admin.pages#create': { tools: { create_source_page: 'editor' } },
  'admin.pages#createTranslation': { tools: { create_translation: 'editor' } },
  'admin.pages#unpublish': { tools: { unpublish_page: 'publisher' } },
  'admin.page-editor#load': { tools: { get_page: 'editor' } },
  'admin.page-editor#save': {
    tools: { update_page: 'editor', publish_page: 'publisher' }
  },
  'admin.page-editor#unpublish': { tools: { unpublish_page: 'publisher' } },
  'admin.revisions#load': {
    tools: { list_page_revisions: 'admin', get_page_revision: 'admin' }
  },
  'admin.revisions#restore': { tools: { restore_page_revision: 'admin' } },
  'admin.brand#load': { tools: { get_brand_profile: 'admin' } },
  'admin.brand#save': { tools: { update_brand_profile: 'admin' } },
  'admin.theme#load': {
    tools: { get_site_theme: 'admin', list_theme_revisions: 'admin' }
  },
  'admin.theme#save': { tools: { update_site_theme: 'admin' } },
  'admin.theme#restore': { tools: { restore_theme_revision: 'admin' } },
  'admin.seo#load': { tools: { get_site_seo: 'admin' } },
  'admin.seo#save': { tools: { update_site_seo: 'admin' } },
  'admin.navigation#load': { tools: { list_navigation: 'admin' } },
  'admin.navigation#save': { tools: { update_navigation_item: 'admin' } },
  'admin.navigation#add': { tools: { add_navigation_item: 'admin' } },
  'admin.navigation#move': { tools: { reorder_navigation: 'admin' } },
  'admin.navigation#remove': { tools: { remove_navigation_item: 'admin' } },
  'admin.redirects#load': { tools: { list_redirects: 'admin' } },
  'admin.redirects#save': {
    tools: { add_redirect: 'admin', update_redirect: 'admin' }
  },
  'admin.redirects#toggle': { tools: { update_redirect: 'admin' } },
  'admin.users#load': { tools: { list_users: 'admin' } },
  'admin.users#invite': { tools: { invite_user: 'admin' } },
  'admin.users#updateAccess': { tools: { update_user_access: 'admin' } },
  'admin.oauth-consent#load': {
    browser:
      'The person approves an OAuth client in their own browser session; an agent cannot consent on their behalf.'
  },
  'admin.change-password#change': {
    browser: 'The person enters their own new password.'
  },
  'admin.media#load': { tools: { list_media: 'editor' } },
  'admin.media#upload': { tools: { upload_media: 'editor' } },
  'admin.media#delete': { tools: { delete_media: 'admin' } },
  'admin.agent-access#load': { tools: { list_agent_credentials: 'admin' } },
  'admin.agent-access#create': { tools: { create_app_password: 'admin' } },
  'admin.agent-access#revoke': { tools: { revoke_app_password: 'admin' } },
  'admin.agent-access#revokeOAuth': { tools: { revoke_oauth_grant: 'admin' } },
  'POST interface-language': {
    browser:
      'It sets the interface language cookie of the browser that sends it.'
  },
  'PATCH admin/pages/[id]': {
    tools: { update_page: 'editor', publish_page: 'publisher' }
  },
  'PATCH admin/page-groups/[pageGroupId]': {
    tools: { update_page_pair: 'editor', publish_page_pair: 'publisher' }
  },
  'GET admin/link-targets': { tools: { list_pages: 'editor' } },
  'GET admin/pages/[id]/revisions': {
    tools: { list_page_revisions: 'editor' }
  },
  'GET admin/pages/[id]/revisions/[revisionId]': {
    tools: { get_page_revision: 'editor' }
  },
  'POST admin/pages/[id]/revisions/[revisionId]/restore': {
    tools: { restore_page_revision: 'admin' }
  },
  'POST admin/pages/[id]/revert': {
    tools: { revert_page_to_published: 'editor' }
  },
  'GET admin/media': { tools: { list_media: 'editor' } },
  'POST admin/media': { tools: { upload_media: 'editor' } },
  'PATCH admin/media/[id]': { tools: { update_media: 'editor' } },
  'POST admin/media/openverse/search': {
    tools: { search_openverse_images: 'editor' }
  },
  'POST admin/media/openverse/import': {
    tools: { import_openverse_image: 'editor' }
  },
  'GET admin/media/openverse/preview/[id]': {
    browser:
      'It streams a preview image for the picker to display; search results already give an agent the preview addresses.'
  }
};

/** Every load, form action and admin JSON route the reference site mounts. */
function mountedAdminActions(): string[] {
  const registry = getOperationRegistry();
  const screens = [
    ...createEngineAdminScreens({
      registry,
      runtime: northstarApplicationRuntime
    }),
    ...createMediaAdminScreens(),
    ...createAgentAccessAdminScreens(northstarSiteDefinition, registry)
  ];
  const actions = screens.flatMap((screen) => [
    ...(screen.load ? [`${screen.id}#load`] : []),
    ...Object.keys(screen.actions ?? {}).map(
      (action) => `${screen.id}#${action}`
    )
  ]);
  const routes = [
    ...createEngineApiRoutes({
      registry,
      siteDefinition: northstarSiteDefinition
    }),
    ...createMediaApiRoutes()
  ]
    // The versioned REST profile is the agent API itself, not an admin action.
    .filter((route) => !route.path.startsWith('v1/'))
    .flatMap((route) =>
      Object.keys(route.methods).map((method) => `${method} ${route.path}`)
    );
  return [...actions, ...routes];
}

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

function credentialFor(role: Role): ApiCredential {
  const isAdmin = role === 'admin';
  const canPublish = role !== 'editor';
  return {
    id: `parity-${role}`,
    kind: 'app-password',
    userId: `parity-${role}-user`,
    clientId: `parity-${role}-client`,
    name: `Parity ${role}`,
    roles: [role],
    isAdmin,
    canPublish,
    // Everything the role may hold: the widest credential of that role.
    scopes: filterApiScopesForRole([...API_SCOPES], { isAdmin, canPublish }),
    ipAddress: '127.0.0.1',
    token: `parity-${role}-token`
  };
}

async function toolsFor(role: Role): Promise<Set<string>> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = createCmsMcpServer(
    credentialFor(role),
    northstarSiteDefinition,
    northstarMcpApplication
  );
  const client = new Client({ name: 'Admin parity', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  closers.push(async () => {
    await client.close();
    await server.close();
  });
  return new Set((await client.listTools()).tools.map(({ name }) => name));
}

describe('admin interface parity through MCP', () => {
  it('accounts for every admin action the reference site mounts', () => {
    const mounted = mountedAdminActions();
    expect(new Set(mounted).size).toBe(mounted.length);
    expect(
      mounted.filter((action) => !(action in adminParity)),
      'Admin actions with no MCP equivalent and no browser-only reason'
    ).toEqual([]);
    expect(
      Object.keys(adminParity).filter((action) => !mounted.includes(action)),
      'Parity entries for actions that are no longer mounted'
    ).toEqual([]);
  });

  it('offers each mapped tool to a credential of the role the admin requires', async () => {
    const offered = {
      editor: await toolsFor('editor'),
      publisher: await toolsFor('publisher'),
      admin: await toolsFor('admin')
    };
    const missing: string[] = [];
    for (const [action, entry] of Object.entries(adminParity)) {
      if (!('tools' in entry)) continue;
      for (const [tool, role] of Object.entries(entry.tools)) {
        const name = agentToolName(northstarSiteDefinition.agent, tool);
        if (!offered[role].has(name))
          missing.push(`${action}: ${tool} (${role})`);
      }
    }
    expect(
      missing,
      'Mapped tools a credential of that role cannot use'
    ).toEqual([]);
  });

  it('gives every browser-only step a reason', () => {
    for (const [action, entry] of Object.entries(adminParity)) {
      if ('browser' in entry) {
        expect(entry.browser.trim(), `${action} reason`).not.toBe('');
      }
    }
  });
});
