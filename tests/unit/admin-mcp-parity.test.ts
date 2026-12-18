import { readFileSync } from 'node:fs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiCredential } from '@carlinacms/sveltekit/server/api/auth';
import { createAgentAccessAdminScreens } from '@carlinacms/agent/admin/agent-access';
import { createCmsMcpServer } from '@carlinacms/agent/mcp-server';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule
} from '@carlinacms/core/cms-registry';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { agentToolName } from '@carlinacms/core/site-definition';
import { documentationCmsModule } from '@carlinacms/module-documentation/definition';
import { createDocumentationAdminActions } from '@carlinacms/module-documentation/server/admin';
import { newsCmsModule } from '@carlinacms/module-news/definition';
import { createNewsAdminActions } from '@carlinacms/module-news/server/admin';
import { peopleCmsModule } from '@carlinacms/module-people/definition';
import { createPeopleAdminActions } from '@carlinacms/module-people/server/admin';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import { crmContribution } from '@carlinacms/module-crm/server/contribution';
import { composeSite } from '@carlinacms/sveltekit/server/composition';
import { createServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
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
import { compactCode } from '../helpers/source-contracts';
import { selectedContributions as fullProfileContributions } from '../fixtures/profiles/crm-consent-booking-payments-stripe-checkout-calendar/src/lib/site/server/selected-contributions';
import { selectedCmsModules as fullProfileModules } from '../fixtures/profiles/crm-consent-booking-payments-stripe-checkout-calendar/src/lib/site/selected-modules';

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
  'admin.page-editor#changeSlug': {
    tools: { change_page_slug: 'publisher' }
  },
  'admin.page-editor#schedule': {
    tools: { schedule_page_publication: 'publisher' }
  },
  'admin.page-editor#cancelSchedule': {
    tools: { cancel_page_publication_schedule: 'publisher' }
  },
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
  'admin.languages#load': {
    tools: { list_locales: 'admin', get_locale_messages: 'admin' }
  },
  'admin.languages#create': { tools: { add_locale: 'admin' } },
  'admin.languages#update': { tools: { update_locale: 'admin' } },
  'admin.languages#messages': { tools: { update_locale_messages: 'admin' } },
  'admin.redirects#load': { tools: { list_redirects: 'admin' } },
  'admin.redirects#save': {
    tools: { add_redirect: 'admin', update_redirect: 'admin' }
  },
  'admin.redirects#toggle': { tools: { update_redirect: 'admin' } },
  'admin.users#load': { tools: { list_users: 'admin' } },
  'admin.users#invite': { tools: { invite_user: 'admin' } },
  'admin.users#updateAccess': { tools: { update_user_access: 'admin' } },
  'admin.collection#load': { tools: { list_collection_records: 'editor' } },
  'admin.collection#move': { tools: { reorder_collection_records: 'editor' } },
  'admin.collection-record#load': {
    tools: { get_collection_record: 'editor' }
  },
  'admin.collection-record#save': {
    tools: {
      create_collection_record: 'editor',
      update_collection_record: 'editor'
    }
  },
  'admin.collection-record#publish': {
    tools: { publish_collection_record: 'publisher' }
  },
  'admin.collection-record#unpublish': {
    tools: { unpublish_collection_record: 'publisher' }
  },
  'admin.collection-record#remove': {
    tools: { remove_collection_record: 'admin' }
  },
  'admin.collection-record#translate': {
    tools: { create_collection_translation: 'editor' }
  },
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
  'GET admin/reference-targets': {
    tools: { list_pages: 'editor', list_collection_records: 'editor' }
  },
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

/**
 * The module screens a generated site mounts, from the profile that selects
 * every module with a screen: CRM, Consent, Booking (with Payments) and
 * Calendar. Payments has no screen of its own. Every module operation needs
 * the administrator role.
 */
const moduleAdminParity: Readonly<Record<string, readonly string[]>> = {
  'crm.admin.screen#load': [
    'crm_party_list',
    'crm_party_read',
    'crm_interaction_list',
    'crm_party_associations_read'
  ],
  'crm.admin.screen#create': ['crm_party_create'],
  'crm.admin.screen#update': ['crm_party_update'],
  'crm.admin.screen#findCandidates': ['crm_party_find_candidates'],
  'crm.admin.screen#createInteraction': ['crm_interaction_create'],
  'crm.admin.screen#replaceTags': ['crm_party_tags_replace'],
  'crm.admin.screen#replaceRelationships': ['crm_party_relationships_replace'],
  'crm.admin.screen#prepareMerge': ['crm_party_merge_prepare'],
  'crm.admin.screen#applyMerge': ['crm_party_merge_apply'],
  'consent.admin.screen#load': ['consent_catalogue_read'],
  'consent.admin.screen#createDocument': ['consent_document_create'],
  'consent.admin.screen#updateDocument': ['consent_document_update'],
  'consent.admin.screen#createVersion': ['consent_document_version_create'],
  'consent.admin.screen#saveLocalization': [
    'consent_document_localization_save'
  ],
  'consent.admin.screen#publishVersion': ['consent_document_version_publish'],
  'consent.admin.screen#retireVersion': ['consent_document_version_retire'],
  'booking.admin.reservations.screen#load': [
    'booking_reservation_list',
    'booking_reservation_read',
    'booking_quote_read',
    'booking_reservation_cancellation_read',
    'booking_communication_status_list'
  ],
  'booking.admin.reservations.screen#checkIn': ['booking_reservation_check_in'],
  'booking.admin.reservations.screen#complete': [
    'booking_reservation_complete'
  ],
  'booking.admin.reservations.screen#previewCancellation': [
    'booking_reservation_cancellation_preview'
  ],
  'booking.admin.reservations.screen#cancelReservation': [
    'booking_reservation_cancellation_request'
  ],
  'calendar.admin.screen#load': [
    'calendar_connection_list',
    'calendar_connection_read',
    'calendar_event_list',
    'calendar_publication_list'
  ],
  'calendar.admin.screen#update': ['calendar_connection_update'],
  'calendar.admin.screen#pause': ['calendar_connection_set_state'],
  'calendar.admin.screen#resume': ['calendar_connection_set_state'],
  'calendar.admin.screen#revoke': ['calendar_connection_set_state'],
  'calendar.admin.screen#refresh': ['calendar_connection_refresh'],
  'calendar.admin.setup.screen#load': ['calendar_channel_list'],
  'calendar.admin.setup.screen#create': ['calendar_connection_create']
};

function composeFullProfile() {
  return composeSite({
    site: northstarSiteDefinition,
    registry: {
      hasModule: (id: string) =>
        fullProfileModules.some((module) => module.id === id)
    },
    // Composing and listing tools read neither the database nor the
    // environment; nothing here runs a handler.
    database: () => ({
      execute: vi.fn(),
      select: vi.fn(),
      transaction: vi.fn()
    }),
    contributions: fullProfileContributions,
    environment: () => ({})
  });
}

/** The tools a generated full-profile site offers a credential of `role`. */
async function fullProfileToolsFor(
  role: Role,
  credential: ApiCredential = credentialFor(role)
): Promise<Set<string>> {
  const composition = composeFullProfile();
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [coreCmsModule, ...(fullProfileModules as readonly CmsModule[])]
  });
  const composed = new Set(composition.operations.map(({ id }) => id));
  const registry = createServerOperationRegistry(cmsRegistry, [
    ...cmsRegistry.operations
      .filter(({ id }) => !composed.has(id))
      .map(({ id }) => ({ id, handler: async () => ({ ok: true }) })),
    ...composition.operations
  ]);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  // The starter's MCP application wires the composition the same way.
  const server = createCmsMcpServer(credential, northstarSiteDefinition, {
    operationRegistry: registry,
    registerModuleOperations(
      server,
      credential,
      definition,
      operations,
      phase
    ) {
      if (phase === 'domain')
        composition.registerMcpOperations(
          server,
          credential,
          definition,
          operations
        );
    }
  });
  const client = new Client({ name: 'Module parity', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  closers.push(async () => {
    await client.close();
    await server.close();
  });
  return new Set((await client.listTools()).tools.map(({ name }) => name));
}

describe('module admin screen parity through MCP', () => {
  it('accounts for every module screen load and action a generated site mounts', () => {
    const mounted = composeFullProfile().adminScreens.flatMap((screen) => [
      ...(screen.load ? [`${screen.contribution}#load`] : []),
      ...Object.keys(screen.actions ?? {}).map(
        (action) => `${screen.contribution}#${action}`
      )
    ]);
    expect(new Set(mounted).size).toBe(mounted.length);
    expect(
      mounted.filter((action) => !(action in moduleAdminParity)),
      'Module admin actions with no MCP equivalent'
    ).toEqual([]);
    expect(
      Object.keys(moduleAdminParity).filter(
        (action) => !mounted.includes(action)
      ),
      'Parity entries for module actions that are no longer mounted'
    ).toEqual([]);
  });

  it('offers each mapped module tool to an administrator credential, and none to an editor whatever its scopes', async () => {
    const admin = await fullProfileToolsFor('admin');
    // The role gate on its own: an editor credential holding every scope,
    // as no real editor credential can, is still offered no module tool.
    const editor = await fullProfileToolsFor('editor', {
      ...credentialFor('editor'),
      scopes: [...API_SCOPES]
    });
    const missing: string[] = [];
    for (const [action, tools] of Object.entries(moduleAdminParity)) {
      for (const tool of tools) {
        const name = agentToolName(northstarSiteDefinition.agent, tool);
        if (!admin.has(name)) missing.push(`${action}: ${tool}`);
        expect(editor.has(name), `${tool} offered to an editor`).toBe(false);
      }
    }
    expect(missing, 'Mapped module tools an administrator cannot use').toEqual(
      []
    );
  });

  it("applies a contribution's MCP options, such as an installation guard, to its tools", async () => {
    const beforeInvoke = vi.fn(async () => ({
      status: 403,
      message: 'Closed by the installation.'
    }));
    const composition = composeSite({
      site: northstarSiteDefinition,
      registry: { hasModule: (id: string) => id === 'crm' },
      database: () => ({}),
      contributions: [crmContribution({ mcp: { beforeInvoke } })],
      environment: () => ({})
    });
    const cmsRegistry = createCmsRegistry({
      engineVersion: CMS_ENGINE_VERSION,
      modules: [coreCmsModule, crmCmsModule]
    });
    const handler = vi.fn(async () => ({ ok: true }));
    const registry = createServerOperationRegistry(cmsRegistry, [
      ...cmsRegistry.operations.map(({ id }) => ({ id, handler }))
    ]);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createCmsMcpServer(
      credentialFor('admin'),
      northstarSiteDefinition,
      {
        operationRegistry: registry,
        registerModuleOperations(
          server,
          credential,
          definition,
          operations,
          phase
        ) {
          if (phase === 'domain')
            composition.registerMcpOperations(
              server,
              credential,
              definition,
              operations
            );
        }
      }
    );
    const client = new Client({ name: 'Module guard', version: '1.0.0' });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    closers.push(async () => {
      await client.close();
      await server.close();
    });
    const result = await client.callTool({
      name: agentToolName(northstarSiteDefinition.agent, 'crm_party_list'),
      arguments: {}
    });
    expect(result.isError).toBe(true);
    expect(beforeInvoke).toHaveBeenCalledWith('crm.party.list', {});
    expect(handler).not.toHaveBeenCalled();
  });

  it('mounts the composition tools in the starter MCP application', () => {
    const source = compactCode(
      readFileSync(
        'packages/cms-cli/template/site/src/lib/site/server/mcp.ts',
        'utf8'
      )
    );
    expect(source).toContain(
      compactCode(`if (phase === 'domain')
        siteComposition.registerMcpOperations(server, credential, definition, registry);`)
    );
  });
});

/**
 * News, People and Documentation export their screens' loaders and actions
 * for an installation to mount; no generated site mounts them. Each maps to
 * the operations an agent uses instead, with the least role the action
 * requires. Their loaders read through services, so a load maps to the list
 * operations that return the same records.
 */
const unmountedModuleParity: Readonly<
  Record<
    string,
    {
      readonly actions: readonly string[];
      readonly map: Readonly<Record<string, Readonly<Record<string, Role>>>>;
    }
  >
> = {
  news: {
    actions: Object.keys(createNewsAdminActions({} as never)),
    map: {
      load: { 'news.article.list': 'editor', 'news.author.list': 'editor' },
      saveAuthor: { 'news.author.save': 'editor' },
      create: { 'news.article.create': 'editor' },
      createTranslation: { 'page.translate': 'editor' },
      metadata: { 'news.article.update-metadata': 'editor' },
      archive: { 'news.article.archive': 'publisher' },
      unpublish: { 'news.article.unpublish': 'publisher' },
      schedule: { 'news.article.schedule': 'publisher' },
      cancelSchedule: { 'news.article.cancel-schedule': 'publisher' }
    }
  },
  people: {
    actions: Object.keys(createPeopleAdminActions({} as never)),
    map: {
      load: { 'people.list': 'editor' },
      save: { 'people.update': 'editor', 'people.publish': 'publisher' },
      createTranslation: { 'people.translate': 'editor' }
    }
  },
  documentation: {
    actions: Object.keys(createDocumentationAdminActions({} as never)),
    map: {
      load: { 'documentation.page.list': 'editor' },
      create: { 'documentation.page.create': 'editor' },
      metadata: { 'documentation.page.update-metadata': 'editor' },
      createTranslation: { 'page.translate': 'editor' },
      configuration: { 'documentation.configuration.update': 'admin' }
    }
  }
};

const roleRank: Readonly<Record<Role, number>> = {
  editor: 0,
  publisher: 1,
  admin: 2
};

describe('unmounted module screen parity', () => {
  it('maps every exported module action to an operation an agent can call at the same role', () => {
    const operations = new Map(
      [
        coreCmsModule,
        newsCmsModule,
        peopleCmsModule,
        documentationCmsModule
      ].flatMap((module) =>
        module.operations.map((operation) => [operation.id, operation])
      )
    );
    const problems: string[] = [];
    for (const [moduleId, { actions, map }] of Object.entries(
      unmountedModuleParity
    )) {
      expect([...actions, 'load'].sort(), `${moduleId} actions`).toEqual(
        Object.keys(map).sort()
      );
      for (const [action, entries] of Object.entries(map)) {
        for (const [operationId, role] of Object.entries(entries)) {
          const operation = operations.get(operationId);
          if (!operation?.adapters?.mcp) {
            problems.push(
              `${moduleId}#${action}: ${operationId} has no MCP adapter`
            );
            continue;
          }
          const required = (operation.policy.role ?? 'editor') as Role;
          if (roleRank[required] > roleRank[role])
            problems.push(
              `${moduleId}#${action}: ${operationId} needs ${required}, the screen ${role}`
            );
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
