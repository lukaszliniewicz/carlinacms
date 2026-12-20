import type {
  CmsModule,
  OperationAdapterDefinition,
  OperationDefinition,
  OperationPolicyDefinition
} from '@carlinacms/core/cms-registry';
import { defaultNewsLocaleMessages, newsLocaleMessageKeys } from './messages';

const newsOperation = (
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  policy: OperationPolicyDefinition,
  adapters: OperationAdapterDefinition
): OperationDefinition => ({
  id,
  moduleId: 'news',
  kind,
  description,
  policy,
  adapters
});

const newsQuery = (
  id: string,
  description: string,
  adapters: OperationAdapterDefinition
) =>
  newsOperation(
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

const newsCommand = (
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
  newsOperation(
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
                'This changes published or scheduled public content.'
            }
          : {}),
      audit: {
        action: options.auditAction,
        entityType: options.entityType ?? 'article'
      }
    },
    options.adapters
  );

export const newsCmsModule = {
  id: 'news',
  label: 'News',
  version: '1.1.0',
  engineVersion: '^0.13.0',
  dependencies: [{ id: 'core', version: '^1.0.0' }],
  contentTypes: [
    {
      id: 'article',
      moduleId: 'news',
      label: 'Article',
      localized: true,
      routeContributionId: 'news.route.article',
      seoContributionId: 'news.seo.article',
      translationReadiness: 'optional'
    }
  ],
  messageNamespaces: [
    {
      id: 'news.ui',
      moduleId: 'news',
      keys: newsLocaleMessageKeys,
      defaultMessages: defaultNewsLocaleMessages
    }
  ],
  operations: [
    newsQuery(
      'news.article.list',
      'List article groups and localized article pages.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/articles',
          operationId: 'listArticles'
        },
        mcp: { name: 'list_articles', title: 'List news articles' },
        ui: { actions: ['admin.news.load'] }
      }
    ),
    newsQuery(
      'news.author.list',
      'List News-owned author profiles and localized profile fields.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/news-authors',
          operationId: 'listNewsAuthors'
        },
        mcp: { name: 'list_news_authors', title: 'List news author profiles' },
        ui: { actions: ['admin.news.authors.load'] }
      }
    ),
    newsCommand(
      'news.author.save',
      'Create or update a localized News author profile.',
      {
        scopes: ['content:write'],
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'news.author.update',
        entityType: 'news_author',
        adapters: {
          rest: {
            method: 'PUT',
            path: '/api/v1/news-authors',
            operationId: 'saveNewsAuthor'
          },
          mcp: { name: 'save_news_author', title: 'Save news author profile' },
          ui: { actions: ['admin.news.author.save'] }
        }
      }
    ),
    newsCommand(
      'news.article.create',
      'Create a primary-locale article draft.',
      {
        scopes: ['content:write'],
        auditAction: 'article.create',
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/articles',
            operationId: 'createArticle'
          },
          mcp: { name: 'add_article', title: 'Add news article draft' },
          ui: { actions: ['admin.news.create', 'frontend.news.create'] }
        }
      }
    ),
    newsCommand(
      'news.article.update-metadata',
      'Update shared article metadata.',
      {
        scopes: ['content:write'],
        optimisticLock: true,
        auditAction: 'article.metadata-update',
        adapters: {
          rest: {
            method: 'PATCH',
            path: '/api/v1/articles/{pageGroupId}',
            operationId: 'updateArticleMetadata'
          },
          mcp: {
            name: 'update_article_metadata',
            title: 'Update article author and prominence'
          },
          ui: { actions: ['admin.news.metadata'] }
        }
      }
    ),
    newsCommand(
      'news.article.archive',
      'Archive or restore an article group.',
      {
        scopes: ['content:publish'],
        role: 'publisher',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'article.archive',
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/articles/{pageGroupId}/archive',
            operationId: 'archiveArticle'
          },
          mcp: { name: 'archive_article', title: 'Archive or restore article' },
          ui: { actions: ['admin.news.archive'] }
        }
      }
    ),
    newsCommand('news.article.unpublish', 'Unpublish one localized article.', {
      scopes: ['content:publish'],
      role: 'publisher',
      sideEffect: 'publish',
      optimisticLock: true,
      auditAction: 'article.unpublish',
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/pages/{id}/unpublish-article',
          operationId: 'unpublishArticle'
        },
        mcp: { name: 'unpublish_article', title: 'Unpublish article language' },
        ui: { actions: ['admin.news.unpublish'] }
      }
    }),
    newsCommand(
      'news.article.schedule',
      'Schedule an immutable article snapshot for publication.',
      {
        scopes: ['content:publish'],
        role: 'publisher',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'article.schedule',
        adapters: {
          rest: {
            method: 'PUT',
            path: '/api/v1/pages/{id}/schedule',
            operationId: 'scheduleArticle'
          },
          mcp: {
            name: 'schedule_article',
            title: 'Schedule article publication'
          },
          ui: { actions: ['admin.news.schedule'] }
        }
      }
    ),
    newsCommand(
      'news.article.cancel-schedule',
      'Cancel a pending article publication.',
      {
        scopes: ['content:publish'],
        role: 'publisher',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'article.schedule-cancel',
        adapters: {
          rest: {
            method: 'DELETE',
            path: '/api/v1/pages/{id}/schedule',
            operationId: 'cancelArticleSchedule'
          },
          mcp: {
            name: 'cancel_article_schedule',
            title: 'Cancel scheduled article publication'
          },
          ui: { actions: ['admin.news.cancelSchedule'] }
        }
      }
    ),
    newsCommand(
      'news.configuration.update',
      'Update the active News configuration.',
      {
        scopes: ['site:write'],
        role: 'admin',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'site.modules.update',
        entityType: 'site_configuration',
        adapters: {
          rest: {
            method: 'PATCH',
            path: '/api/v1/site-configuration',
            operationId: 'updateNewsConfiguration'
          },
          mcp: {
            name: 'update_news_configuration',
            title: 'Configure news module'
          },
          ui: { actions: ['admin.settings.news'] }
        }
      }
    )
  ],
  contributions: [
    {
      id: 'news.configuration',
      moduleId: 'news',
      kind: 'configuration',
      description: 'Global News availability and localized-route segment.',
      settingKeys: ['enabled', 'slug']
    },
    {
      id: 'news.route.index',
      moduleId: 'news',
      kind: 'public-route',
      description: 'Localized public article index.',
      path: '/[locale]/[newsSlug]',
      methods: ['GET']
    },
    {
      id: 'news.route.article',
      moduleId: 'news',
      kind: 'public-route',
      description: 'Localized public article detail.',
      path: '/[locale]/[newsSlug]/[articleSlug]',
      methods: ['GET']
    },
    {
      id: 'news.admin.navigation',
      moduleId: 'news',
      kind: 'admin-navigation',
      description: 'News editor navigation entry.',
      path: '/admin/news',
      label: 'News',
      labels: { pl: 'Aktualności', de: 'Aktuelles' },
      icon: 'newspaper',
      role: 'editor'
    },
    {
      id: 'news.admin.screen',
      moduleId: 'news',
      kind: 'admin-screen',
      description:
        'Article creation, translation, metadata, scheduling, and archive screen.',
      path: '/admin/news',
      methods: ['GET', 'POST']
    },
    {
      id: 'news.media.author-portrait',
      moduleId: 'news',
      kind: 'media-usage',
      description: 'News author profile portraits.'
    },
    {
      id: 'news.seo.article',
      moduleId: 'news',
      kind: 'seo',
      description:
        'Article canonical paths, Open Graph metadata, breadcrumbs, and NewsArticle JSON-LD.'
    },
    {
      id: 'news.feed.public',
      moduleId: 'news',
      kind: 'feed',
      description: 'Localized JSON Feed and Atom news feeds.',
      path: '/[locale]/[newsSlug]/feed.[format]',
      formats: ['json', 'xml'],
      methods: ['GET']
    },
    {
      id: 'news.sitemap.public',
      moduleId: 'news',
      kind: 'sitemap',
      description: 'Published, non-archived article URLs and alternates.'
    },
    {
      id: 'news.health.schedules',
      moduleId: 'news',
      kind: 'health-check',
      description:
        'Scheduled-article queue failures, overdue work, and stale leases.'
    },
    {
      id: 'news.job.publication',
      moduleId: 'news',
      kind: 'job',
      description: 'Promote due immutable article snapshots to publications.',
      command: 'pnpm publication:worker'
    }
  ]
} as const satisfies CmsModule;
