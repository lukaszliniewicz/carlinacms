import type {
  CmsModule,
  OperationAdapterDefinition,
  OperationDefinition,
  OperationPolicyDefinition
} from '@carlinacms/core/cms-registry';
import {
  defaultDocumentationLocaleMessages,
  documentationLocaleMessageKeys
} from './messages';

const documentationOperation = (
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  policy: OperationPolicyDefinition,
  adapters: OperationAdapterDefinition
): OperationDefinition => ({
  id,
  moduleId: 'documentation',
  kind,
  description,
  policy,
  adapters
});

const documentationQuery = (
  id: string,
  description: string,
  adapters: OperationAdapterDefinition
) =>
  documentationOperation(
    id,
    'query',
    description,
    {
      audiences: ['staff', 'api'],
      role: 'editor',
      scopes: ['content:read'],
      sideEffect: 'none',
      idempotency: 'none',
      optimisticLock: false,
      dataClassification: 'internal',
      automation: 'automatic'
    },
    adapters
  );

const documentationCommand = (
  id: string,
  description: string,
  options: {
    scopes: readonly string[];
    role?: OperationPolicyDefinition['role'];
    sideEffect?: OperationPolicyDefinition['sideEffect'];
    optimisticLock?: boolean;
    automation?: OperationPolicyDefinition['automation'];
    automationReason?: string;
    auditAction: string;
    entityType?: string;
    adapters: OperationAdapterDefinition;
  }
) =>
  documentationOperation(
    id,
    'command',
    description,
    {
      audiences: ['staff', 'api'],
      role: options.role ?? 'editor',
      scopes: options.scopes,
      sideEffect: options.sideEffect ?? 'draft',
      idempotency: 'required',
      optimisticLock: options.optimisticLock ?? false,
      dataClassification: 'internal',
      automation:
        options.automation ??
        (['publish', 'destructive'].includes(options.sideEffect ?? 'draft')
          ? 'human-confirmed'
          : 'automatic'),
      ...(options.automationReason
        ? { automationReason: options.automationReason }
        : ['publish', 'destructive'].includes(options.sideEffect ?? 'draft')
          ? {
              automationReason:
                'This changes public documentation availability or routing.'
            }
          : {}),
      audit: {
        action: options.auditAction,
        entityType: options.entityType ?? 'documentation_entry'
      }
    },
    options.adapters
  );

export const documentationCmsModule = {
  id: 'documentation',
  label: 'Documentation',
  version: '1.0.0',
  engineVersion: '^0.15.2',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  contentTypes: [
    {
      id: 'documentation',
      moduleId: 'documentation',
      label: 'Documentation page',
      localized: true,
      routeContributionId: 'documentation.route.page',
      seoContributionId: 'documentation.seo.page',
      translationReadiness: 'required'
    }
  ],
  messageNamespaces: [
    {
      id: 'documentation.ui',
      moduleId: 'documentation',
      keys: documentationLocaleMessageKeys,
      defaultMessages: defaultDocumentationLocaleMessages
    }
  ],
  operations: [
    documentationQuery(
      'documentation.page.list',
      'List the documentation hierarchy, localized variants, workflow state, metadata, and resolved paths.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/documentation',
          operationId: 'listDocumentation'
        },
        mcp: {
          name: 'list_documentation',
          title: 'List documentation'
        },
        ui: { actions: ['admin.documentation.load'] }
      }
    ),
    documentationQuery(
      'documentation.page.read',
      'Read one localized documentation page with breadcrumbs, table of contents, neighboring pages, and translations.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/documentation/{pageGroupId}',
          operationId: 'getDocumentationPage'
        },
        mcp: {
          name: 'get_documentation',
          title: 'Get documentation page'
        }
      }
    ),
    documentationQuery(
      'documentation.search',
      'Search published documentation in one locale.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/documentation/search',
          operationId: 'searchDocumentation'
        },
        mcp: {
          name: 'search_documentation',
          title: 'Search documentation'
        }
      }
    ),
    documentationCommand(
      'documentation.page.create',
      'Create a primary-locale documentation draft in the shared hierarchy.',
      {
        scopes: ['content:write'],
        auditAction: 'documentation.create',
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/documentation',
            operationId: 'createDocumentationPage'
          },
          mcp: {
            name: 'add_documentation',
            title: 'Add documentation draft'
          },
          ui: { actions: ['admin.documentation.create'] }
        }
      }
    ),
    documentationCommand(
      'documentation.page.update-metadata',
      'Move, reorder, show or hide, and classify a documentation node using optimistic locking.',
      {
        scopes: ['content:write'],
        optimisticLock: true,
        auditAction: 'documentation.metadata.update',
        adapters: {
          rest: {
            method: 'PATCH',
            path: '/api/v1/documentation/{pageGroupId}',
            operationId: 'updateDocumentationMetadata'
          },
          mcp: {
            name: 'organize_documentation',
            title: 'Organize documentation'
          },
          ui: { actions: ['admin.documentation.metadata'] }
        }
      }
    ),
    documentationCommand(
      'documentation.configuration.update',
      'Enable or disable documentation and configure its route section.',
      {
        scopes: ['site:write'],
        role: 'admin',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'site.modules.update',
        entityType: 'documentation_configuration',
        adapters: {
          rest: {
            method: 'PATCH',
            path: '/api/v1/documentation/configuration',
            operationId: 'updateDocumentationConfiguration'
          },
          mcp: {
            name: 'configure_documentation',
            title: 'Configure documentation'
          },
          ui: { actions: ['admin.documentation.configuration'] }
        }
      }
    )
  ],
  contributions: [
    {
      id: 'documentation.configuration',
      moduleId: 'documentation',
      kind: 'configuration',
      description: 'Documentation availability and localized-route section.',
      settingKeys: ['enabled', 'slug']
    },
    {
      id: 'documentation.route.index',
      moduleId: 'documentation',
      kind: 'public-route',
      description: 'Localized public documentation index.',
      path: '/[locale]/[documentationSlug]',
      methods: ['GET']
    },
    {
      id: 'documentation.route.page',
      moduleId: 'documentation',
      kind: 'public-route',
      description: 'Localized hierarchical documentation page.',
      path: '/[locale]/[documentationSlug]/[...documentationPath]',
      methods: ['GET']
    },
    {
      id: 'documentation.admin.navigation',
      moduleId: 'documentation',
      kind: 'admin-navigation',
      description: 'Documentation hierarchy and translation editor.',
      path: '/admin/documentation',
      label: 'Documentation',
      labels: { pl: 'Dokumentacja', de: 'Dokumentation' },
      icon: 'book-open',
      role: 'editor'
    },
    {
      id: 'documentation.admin.screen',
      moduleId: 'documentation',
      kind: 'admin-screen',
      description:
        'Documentation creation, hierarchy, translation coverage, and configuration screen.',
      path: '/admin/documentation',
      methods: ['GET', 'POST']
    },
    {
      id: 'documentation.locale.readiness',
      moduleId: 'documentation',
      kind: 'locale-readiness',
      description:
        'Missing, stale, and unreviewed documentation translation readiness for locale activation.'
    },
    {
      id: 'documentation.seo.page',
      moduleId: 'documentation',
      kind: 'seo',
      description:
        'Documentation canonical paths, breadcrumbs, alternates, and TechArticle data.'
    },
    {
      id: 'documentation.sitemap.public',
      moduleId: 'documentation',
      kind: 'sitemap',
      description: 'Published documentation URLs and localized alternates.'
    },
    {
      id: 'documentation.health.hierarchy',
      moduleId: 'documentation',
      kind: 'health-check',
      description: 'Documentation hierarchy cycle, orphan, and route integrity.'
    }
  ]
} as const satisfies CmsModule;
