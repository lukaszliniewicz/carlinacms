import type {
  OperationAdapterDefinition,
  OperationDefinition,
  OperationPolicyDefinition
} from './cms-registry';

const configurationQuery = (
  id: string,
  description: string,
  adapters: OperationAdapterDefinition
): OperationDefinition => ({
  id,
  moduleId: 'core',
  kind: 'query',
  description,
  policy: {
    audiences: ['staff', 'api'],
    role: 'editor',
    scopes: ['site:read'],
    sideEffect: 'none',
    idempotency: 'none',
    optimisticLock: false,
    dataClassification: 'internal',
    automation: 'automatic'
  },
  adapters
});

const configurationCommand = (
  id: string,
  description: string,
  options: {
    readonly optimisticLock?: boolean;
    readonly sideEffect?: OperationPolicyDefinition['sideEffect'];
    readonly automation?: OperationPolicyDefinition['automation'];
    readonly automationReason?: string;
    readonly auditAction: string;
    readonly entityType: string;
    readonly adapters: OperationAdapterDefinition;
  }
): OperationDefinition => ({
  id,
  moduleId: 'core',
  kind: 'command',
  description,
  policy: {
    audiences: ['staff', 'api'],
    role: 'admin',
    scopes: ['site:write'],
    sideEffect: options.sideEffect ?? 'immediate-live',
    idempotency: 'required',
    optimisticLock: options.optimisticLock ?? false,
    dataClassification: 'internal',
    automation: options.automation ?? 'human-confirmed',
    automationReason:
      options.automationReason ??
      'This changes immediately live site-wide configuration.',
    audit: {
      action: options.auditAction,
      entityType: options.entityType
    }
  },
  adapters: options.adapters
});

/**
 * Navigation, languages and redirects are site-wide configuration an
 * administrator changes in the dashboard. The read operations keep the editor
 * role their existing MCP tools have, so an agent writing content can read the
 * current configuration; the administration screens that edit it stay
 * administrator-only.
 */
export const siteConfigurationOperations: readonly OperationDefinition[] = [
  configurationQuery(
    'navigation.read',
    'Read website navigation for one language and menu area, or every item.',
    {
      rest: {
        method: 'GET',
        path: '/api/v1/site/navigation',
        operationId: 'listNavigation'
      },
      mcp: { name: 'list_navigation', title: 'List website navigation' },
      ui: { actions: ['admin.navigation#load'] }
    }
  ),
  configurationCommand(
    'navigation.item.add',
    'Add an immediately visible link to a declared navigation area.',
    {
      auditAction: 'navigation.create',
      entityType: 'navigation_item',
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/site/navigation/items',
          operationId: 'createNavigationItem'
        },
        mcp: { name: 'add_navigation_item', title: 'Add navigation link' },
        ui: { actions: ['admin.navigation#add'] }
      }
    }
  ),
  configurationCommand(
    'navigation.item.update',
    'Change a navigation label or destination using optimistic locking.',
    {
      optimisticLock: true,
      auditAction: 'navigation.update',
      entityType: 'navigation_item',
      adapters: {
        rest: {
          method: 'PATCH',
          path: '/api/v1/site/navigation/items/{id}',
          operationId: 'updateNavigationItem'
        },
        mcp: {
          name: 'update_navigation_item',
          title: 'Update navigation link'
        },
        ui: { actions: ['admin.navigation#save'] }
      }
    }
  ),
  configurationCommand(
    'navigation.item.move',
    'Set the complete order of one language and menu area.',
    {
      optimisticLock: true,
      auditAction: 'navigation.reorder',
      entityType: 'navigation_item',
      adapters: {
        rest: {
          method: 'PUT',
          path: '/api/v1/site/navigation/order',
          operationId: 'reorderNavigation'
        },
        mcp: { name: 'reorder_navigation', title: 'Reorder navigation links' },
        ui: { actions: ['admin.navigation#move'] }
      }
    }
  ),
  configurationCommand(
    'navigation.item.remove',
    'Remove a navigation link. The edit is configuration an administrator can repeat.',
    {
      optimisticLock: true,
      auditAction: 'navigation.delete',
      entityType: 'navigation_item',
      adapters: {
        rest: {
          method: 'DELETE',
          path: '/api/v1/site/navigation/items/{id}',
          operationId: 'removeNavigationItem'
        },
        mcp: {
          name: 'remove_navigation_item',
          title: 'Remove navigation link'
        },
        ui: { actions: ['admin.navigation#remove'] }
      }
    }
  ),
  configurationQuery(
    'locale.list',
    'Read configured languages, activation readiness and message-catalog versions.',
    {
      rest: {
        method: 'GET',
        path: '/api/v1/site/locales',
        operationId: 'listLocales'
      },
      mcp: { name: 'list_locales', title: 'List languages and readiness' },
      ui: { actions: ['admin.languages#load'] }
    }
  ),
  configurationQuery(
    'locale.messages.read',
    'Read one language interface-message catalog and its lock version.',
    {
      rest: {
        method: 'GET',
        path: '/api/v1/site/locales/{code}/messages',
        operationId: 'getLocaleMessages'
      },
      mcp: { name: 'get_locale_messages', title: 'Get interface messages' },
      ui: { actions: ['admin.languages#load'] }
    }
  ),
  configurationCommand(
    'locale.create',
    'Add a draft language, clone source settings and create its message catalog.',
    {
      auditAction: 'locale.create',
      entityType: 'locale',
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/site/locales',
          operationId: 'createLocale'
        },
        mcp: { name: 'add_locale', title: 'Add website language' },
        ui: { actions: ['admin.languages#create'] }
      }
    }
  ),
  configurationCommand(
    'locale.update',
    'Update a language and its activation state using optimistic locking.',
    {
      optimisticLock: true,
      auditAction: 'locale.update',
      entityType: 'locale',
      adapters: {
        rest: {
          method: 'PATCH',
          path: '/api/v1/site/locales/{code}',
          operationId: 'updateLocale'
        },
        mcp: {
          name: 'update_locale',
          title: 'Update or activate language'
        },
        ui: { actions: ['admin.languages#update'] }
      }
    }
  ),
  configurationCommand(
    'locale.messages.update',
    'Update interface labels for one language using optimistic locking.',
    {
      optimisticLock: true,
      auditAction: 'locale.messages.update',
      entityType: 'locale_messages',
      adapters: {
        rest: {
          method: 'PUT',
          path: '/api/v1/site/locales/{code}/messages',
          operationId: 'updateLocaleMessages'
        },
        mcp: {
          name: 'update_locale_messages',
          title: 'Update interface messages'
        },
        ui: { actions: ['admin.languages#messages'] }
      }
    }
  ),
  configurationQuery(
    'redirect.list',
    'Read internal website redirects and their active state.',
    {
      rest: {
        method: 'GET',
        path: '/api/v1/site/redirects',
        operationId: 'listRedirects'
      },
      mcp: { name: 'list_redirects', title: 'List redirects' },
      ui: { actions: ['admin.redirects#load'] }
    }
  ),
  configurationCommand(
    'redirect.create',
    'Create a redirect after conflict and loop checks.',
    {
      auditAction: 'redirect.create',
      entityType: 'redirect',
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/site/redirects',
          operationId: 'createRedirect'
        },
        mcp: { name: 'add_redirect', title: 'Add redirect' },
        ui: { actions: ['admin.redirects#save'] }
      }
    }
  ),
  configurationCommand(
    'redirect.update',
    'Change or toggle a redirect after conflict and loop checks.',
    {
      optimisticLock: true,
      auditAction: 'redirect.update',
      entityType: 'redirect',
      adapters: {
        rest: {
          method: 'PATCH',
          path: '/api/v1/site/redirects/{id}',
          operationId: 'updateRedirect'
        },
        mcp: { name: 'update_redirect', title: 'Update redirect' },
        ui: { actions: ['admin.redirects#toggle', 'admin.redirects#save'] }
      }
    }
  ),
  configurationCommand(
    'redirect.remove',
    'Remove a redirect. The edit is configuration an administrator can repeat.',
    {
      optimisticLock: true,
      auditAction: 'redirect.delete',
      entityType: 'redirect',
      adapters: {
        rest: {
          method: 'DELETE',
          path: '/api/v1/site/redirects/{id}',
          operationId: 'removeRedirect'
        },
        mcp: { name: 'remove_redirect', title: 'Remove redirect' }
      }
    }
  )
];
