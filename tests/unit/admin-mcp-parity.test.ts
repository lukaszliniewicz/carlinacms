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
import { createEngineApiRoutes } from '@carlinacms/agent/routes';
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
 * Every load, form action and admin JSON route the reference administration
 * mounts, mapped to the registry operations behind it and the role its outer
 * guard requires. `branch` records an action whose form intent chooses between
 * operations of different roles: its outer guard is the lower branch's role
 * and the operation enforces the other. `uiStricter` records a settings screen
 * that stays administrator-only while its read operation is editor level, so
 * an agent writing content can read the configuration. `browser` is the only
 * other exception: a step that needs the person's own browser.
 */
type CoreParityEntry =
  | {
      readonly uiRole: Role;
      readonly operations: Readonly<Record<string, Role>>;
      readonly branch?: string;
      readonly uiStricter?: string;
    }
  | { readonly browser: string };

const adminParity: Readonly<Record<string, CoreParityEntry>> = {
  'admin.dashboard#load': {
    uiRole: 'editor',
    operations: { 'site.overview': 'editor' }
  },
  'admin.pages#load': {
    uiRole: 'editor',
    operations: { 'page.list': 'editor' }
  },
  'admin.pages#create': {
    uiRole: 'editor',
    operations: { 'page.create': 'editor' }
  },
  'admin.pages#createTranslation': {
    uiRole: 'editor',
    operations: { 'page.translate': 'editor' }
  },
  'admin.pages#unpublish': {
    uiRole: 'publisher',
    operations: { 'page.unpublish': 'publisher' }
  },
  'admin.page-editor#load': {
    uiRole: 'editor',
    operations: { 'page.read': 'editor' }
  },
  'admin.page-editor#save': {
    uiRole: 'editor',
    operations: { 'page.update': 'editor', 'page.publish': 'publisher' },
    branch:
      'The save form chooses save or publish; its outer guard is the editor save branch and the publish operation enforces the publisher role.'
  },
  'admin.page-editor#unpublish': {
    uiRole: 'publisher',
    operations: { 'page.unpublish': 'publisher' }
  },
  'admin.page-editor#changeSlug': {
    uiRole: 'publisher',
    operations: { 'page.change-slug': 'publisher' }
  },
  'admin.page-editor#schedule': {
    uiRole: 'publisher',
    operations: { 'page.schedule': 'publisher' }
  },
  'admin.page-editor#cancelSchedule': {
    uiRole: 'publisher',
    operations: { 'page.cancel-schedule': 'publisher' }
  },
  'admin.revisions#load': {
    uiRole: 'editor',
    operations: {
      'page.list-revisions': 'editor',
      'page.read-revision': 'editor'
    }
  },
  'admin.revisions#restore': {
    uiRole: 'admin',
    operations: { 'page.restore-revision': 'admin' }
  },
  'admin.brand#load': {
    uiRole: 'admin',
    operations: { 'brand.read': 'editor' },
    uiStricter:
      'The brand screen is an administrator settings editor; the read operation stays editor so an agent writing content can read the profile.'
  },
  'admin.brand#save': {
    uiRole: 'admin',
    operations: { 'brand.update': 'admin' }
  },
  'admin.theme#load': {
    uiRole: 'admin',
    operations: { 'theme.read': 'editor', 'theme.list-revisions': 'admin' },
    uiStricter:
      'The theme screen is an administrator settings editor; the theme read operation stays editor so an agent writing content can read the tokens.'
  },
  'admin.theme#save': {
    uiRole: 'admin',
    operations: { 'theme.update': 'admin' }
  },
  'admin.theme#restore': {
    uiRole: 'admin',
    operations: { 'theme.restore': 'admin' }
  },
  'admin.seo#load': {
    uiRole: 'admin',
    operations: { 'site-seo.read': 'editor' },
    uiStricter:
      'The SEO screen is an administrator settings editor; the read operation stays editor so an agent writing content can read the defaults.'
  },
  'admin.seo#save': {
    uiRole: 'admin',
    operations: { 'site-seo.update': 'admin' }
  },
  'admin.navigation#load': {
    uiRole: 'admin',
    operations: { 'navigation.read': 'editor' },
    uiStricter:
      'The navigation screen is an administrator settings editor; the read operation stays editor as the existing tool does.'
  },
  'admin.navigation#save': {
    uiRole: 'admin',
    operations: { 'navigation.item.update': 'admin' }
  },
  'admin.navigation#add': {
    uiRole: 'admin',
    operations: { 'navigation.item.add': 'admin' }
  },
  'admin.navigation#move': {
    uiRole: 'admin',
    operations: { 'navigation.item.move': 'admin' }
  },
  'admin.navigation#remove': {
    uiRole: 'admin',
    operations: { 'navigation.item.remove': 'admin' }
  },
  'admin.languages#load': {
    uiRole: 'admin',
    operations: {
      'locale.list': 'editor',
      'locale.messages.read': 'editor'
    },
    uiStricter:
      'The languages screen is an administrator settings editor; the read operations stay editor as the existing tools do.'
  },
  'admin.languages#create': {
    uiRole: 'admin',
    operations: { 'locale.create': 'admin' }
  },
  'admin.languages#update': {
    uiRole: 'admin',
    operations: { 'locale.update': 'admin' }
  },
  'admin.languages#messages': {
    uiRole: 'admin',
    operations: { 'locale.messages.update': 'admin' }
  },
  'admin.redirects#load': {
    uiRole: 'admin',
    operations: { 'redirect.list': 'editor' },
    uiStricter:
      'The redirects screen is an administrator settings editor; the read operation stays editor as the existing tool does.'
  },
  'admin.redirects#save': {
    uiRole: 'admin',
    operations: { 'redirect.create': 'admin', 'redirect.update': 'admin' }
  },
  'admin.redirects#toggle': {
    uiRole: 'admin',
    operations: { 'redirect.update': 'admin' }
  },
  'admin.users#load': { uiRole: 'admin', operations: { 'user.list': 'admin' } },
  'admin.users#invite': {
    uiRole: 'admin',
    operations: { 'user.invite': 'admin' }
  },
  'admin.users#updateAccess': {
    uiRole: 'admin',
    operations: { 'user.update': 'admin' }
  },
  'admin.collection#load': {
    uiRole: 'editor',
    operations: { 'collection.list': 'editor' }
  },
  'admin.collection#move': {
    uiRole: 'editor',
    operations: {
      'collection.list': 'editor',
      'collection.reorder': 'editor'
    }
  },
  'admin.collection-record#load': {
    uiRole: 'editor',
    operations: { 'collection.read': 'editor' }
  },
  'admin.collection-record#save': {
    uiRole: 'editor',
    operations: {
      'collection.create': 'editor',
      'collection.update': 'editor'
    }
  },
  'admin.collection-record#publish': {
    uiRole: 'publisher',
    operations: { 'collection.publish': 'publisher' }
  },
  'admin.collection-record#unpublish': {
    uiRole: 'publisher',
    operations: { 'collection.unpublish': 'publisher' }
  },
  'admin.collection-record#remove': {
    uiRole: 'admin',
    operations: { 'collection.remove': 'admin' }
  },
  'admin.collection-record#translate': {
    uiRole: 'editor',
    operations: { 'collection.translate': 'editor' }
  },
  'admin.oauth-consent#load': {
    browser:
      'The person approves an OAuth client in their own browser session; an agent cannot consent on their behalf.'
  },
  'admin.change-password#change': {
    browser: 'The person enters their own new password.'
  },
  'admin.media#load': {
    uiRole: 'editor',
    operations: { 'media.list': 'editor' }
  },
  'admin.media#upload': {
    uiRole: 'editor',
    operations: { 'media.upload': 'editor' }
  },
  'admin.media#delete': {
    uiRole: 'admin',
    operations: { 'media.delete': 'admin' }
  },
  'admin.agent-access#load': {
    uiRole: 'admin',
    operations: { 'credential.list': 'admin' }
  },
  'admin.agent-access#create': {
    uiRole: 'admin',
    operations: { 'credential.create': 'admin' }
  },
  'admin.agent-access#revoke': {
    uiRole: 'admin',
    operations: { 'credential.revoke': 'admin' }
  },
  'admin.agent-access#updateOAuth': {
    browser:
      'A person decides what a connected app may do; an agent that could would widen its own access.'
  },
  'admin.agent-access#revokeOAuth': {
    uiRole: 'admin',
    operations: { 'credential.oauth-grant.revoke': 'admin' }
  },
  'POST interface-language': {
    browser:
      'It sets the interface language cookie of the browser that sends it.'
  },
  'PATCH admin/pages/[id]': {
    uiRole: 'editor',
    operations: { 'page.update': 'editor', 'page.publish': 'publisher' },
    branch:
      'The endpoint accepts a draft save or a publish request; its outer guard is the editor save branch and the publish operation enforces the publisher role.'
  },
  'PATCH admin/page-groups/[pageGroupId]': {
    uiRole: 'editor',
    operations: {
      'page.update-pair': 'editor',
      'page.publish-pair': 'publisher'
    },
    branch:
      'The endpoint accepts a draft save or a publish request; its outer guard is the editor save branch and the publish operation enforces the publisher role.'
  },
  'GET admin/link-targets': {
    uiRole: 'editor',
    operations: { 'page.list': 'editor' }
  },
  'GET admin/reference-targets': {
    uiRole: 'editor',
    operations: {
      'page.list': 'editor',
      'collection.list': 'editor'
    }
  },
  'GET admin/pages/[id]/revisions': {
    uiRole: 'editor',
    operations: { 'page.list-revisions': 'editor' }
  },
  'GET admin/pages/[id]/revisions/[revisionId]': {
    uiRole: 'editor',
    operations: { 'page.read-revision': 'editor' }
  },
  'POST admin/pages/[id]/revisions/[revisionId]/restore': {
    uiRole: 'admin',
    operations: { 'page.restore-revision': 'admin' }
  },
  'POST admin/pages/[id]/revert': {
    uiRole: 'editor',
    operations: { 'page.revert-to-published': 'editor' }
  },
  'GET admin/media': {
    uiRole: 'editor',
    operations: { 'media.list': 'editor' }
  },
  'POST admin/media': {
    uiRole: 'editor',
    operations: { 'media.upload': 'editor' }
  },
  'PATCH admin/media/[id]': {
    uiRole: 'editor',
    operations: { 'media.update': 'editor' }
  },
  'POST admin/media/openverse/search': {
    uiRole: 'editor',
    operations: { 'media.openverse.search': 'editor' }
  },
  'POST admin/media/openverse/import': {
    uiRole: 'editor',
    operations: { 'media.openverse.import': 'editor' }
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
    ...createMediaAdminScreens(registry),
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
    ...createMediaApiRoutes(registry)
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

const roleRank: Readonly<Record<Role, number>> = {
  editor: 0,
  publisher: 1,
  admin: 2
};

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

/** An editor credential holding every scope no real editor credential can. */
const editorWithEveryScope = {
  ...credentialFor('editor'),
  scopes: [...API_SCOPES]
};

async function toolsFor(role: Role): Promise<Set<string>> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = createCmsMcpServer(
    role === 'editor' ? editorWithEveryScope : credentialFor(role),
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

function operationTool(operationId: string): string {
  const operation = getOperationRegistry().get(operationId);
  const adapter = operation?.definition.adapters?.mcp;
  if (!adapter) throw new Error(`${operationId} has no MCP adapter.`);
  return agentToolName(northstarSiteDefinition.agent, adapter.name);
}

function operationRole(operationId: string): Role {
  const operation = getOperationRegistry().get(operationId);
  if (!operation) throw new Error(`Operation ${operationId} is not active.`);
  return (operation.definition.policy.role ?? 'editor') as Role;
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

  it('maps every core screen entry to active operations with MCP tools', () => {
    const problems: string[] = [];
    for (const [action, entry] of Object.entries(adminParity)) {
      if (!('operations' in entry)) continue;
      for (const operationId of Object.keys(entry.operations)) {
        const operation = getOperationRegistry().get(operationId);
        if (!operation) {
          problems.push(`${action}: ${operationId} is not active`);
          continue;
        }
        if (!operation.definition.adapters?.mcp)
          problems.push(`${action}: ${operationId} has no MCP adapter`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('offers each operation tool exactly to a credential of its role, and not to an editor holding every scope above it', async () => {
    const offered = {
      editor: await toolsFor('editor'),
      publisher: await toolsFor('publisher'),
      admin: await toolsFor('admin')
    };
    const missing: string[] = [];
    const tooBroad: string[] = [];
    for (const [action, entry] of Object.entries(adminParity)) {
      if (!('operations' in entry)) continue;
      for (const operationId of Object.keys(entry.operations)) {
        const role = operationRole(operationId);
        const tool = operationTool(operationId);
        if (!offered[role].has(tool))
          missing.push(`${action}: ${operationId} tool (${role})`);
        const editorOffered = offered.editor.has(tool);
        if (editorOffered !== (role === 'editor'))
          tooBroad.push(
            `${action}: ${operationId} editor offered=${editorOffered}, role=${role}`
          );
      }
    }
    expect(
      missing,
      'Operation tools a credential of that role cannot use'
    ).toEqual([]);
    expect(
      tooBroad,
      'Tools offered to an editor above the operation role, or withheld at editor level'
    ).toEqual([]);
  });

  it('matches each UI role to its operation role, or records the branch or stricter screen', () => {
    const problems: string[] = [];
    for (const [action, entry] of Object.entries(adminParity)) {
      if (!('operations' in entry)) continue;
      for (const [operationId, declaredRole] of Object.entries(
        entry.operations
      )) {
        const actual = operationRole(operationId);
        if (actual !== declaredRole)
          problems.push(
            `${action}: ${operationId} declares ${declaredRole} but requires ${actual}`
          );
      }
      const uiRole = roleRank[entry.uiRole];
      const operationRoles = Object.values(entry.operations).map(
        (role) => roleRank[role]
      );
      const highest = Math.max(...operationRoles);
      const lowest = Math.min(...operationRoles);
      const mismatched = operationRoles.some((rank) => rank !== uiRole);
      if (!mismatched) {
        if (entry.branch || entry.uiStricter)
          problems.push(`${action}: declares an exception without one`);
        continue;
      }
      if (entry.branch) {
        if (uiRole !== lowest)
          problems.push(
            `${action}: branch guard is not the lower operation role`
          );
        continue;
      }
      if (entry.uiStricter) {
        if (uiRole < highest || uiRole === lowest)
          problems.push(`${action}: stricter screen is not above its reads`);
        continue;
      }
      problems.push(
        `${action}: UI role ${entry.uiRole} differs without a reason`
      );
    }
    expect(problems).toEqual([]);
  });

  it('gives every browser-only step a reason', () => {
    for (const [action, entry] of Object.entries(adminParity)) {
      if ('browser' in entry) {
        expect(entry.browser.trim(), `${action} reason`).not.toBe('');
      }
    }
  });

  it('names only admin actions the router mounts in a UI adapter', () => {
    const mounted = new Set(mountedAdminActions());
    const stale = coreCmsModule.operations.flatMap((operation) =>
      (operation.adapters?.ui?.actions ?? [])
        .filter((action) => action.startsWith('admin.'))
        .filter((action) => !mounted.has(action))
        .map((action) => `${operation.id}: ${action}`)
    );
    expect(stale).toEqual([]);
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
    'booking_reservation_awaiting_list',
    'booking_reservation_price_read',
    'booking_reservation_refund_unconfirmed_list',
    'booking_communication_status_list'
  ],
  'booking.admin.reservations.screen#checkIn': ['booking_reservation_check_in'],
  'booking.admin.reservations.screen#complete': [
    'booking_reservation_complete'
  ],
  'booking.admin.reservations.screen#previewPrice': [
    'booking_reservation_price_preview'
  ],
  'booking.admin.reservations.screen#adjustPrice': [
    'booking_reservation_price_adjust'
  ],
  'booking.admin.reservations.screen#previewCancellation': [
    'booking_reservation_cancellation_preview'
  ],
  'booking.admin.reservations.screen#cancelReservation': [
    'booking_reservation_cancellation_request'
  ],
  'booking.admin.reservations.screen#checkRefund': [
    'booking_reservation_refund_check'
  ],
  'booking.admin.reservations.screen#settleRefund': [
    'booking_reservation_refund_settle'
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
