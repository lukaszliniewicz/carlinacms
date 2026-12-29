import type {
  CmsModule,
  OperationAdapterDefinition,
  OperationDefinition,
  OperationPolicyDefinition
} from './cms-registry';
import { coreLocaleMessageKeys } from './message-keys';
import { builtInBlockKit } from './block-kit';
import { collectionOperations } from './collection-operations';
import { mediaOperations } from './media-operations';
import { siteConfigurationOperations } from './site-configuration-operations';

const pageOperation = (
  id: string,
  kind: OperationDefinition['kind'],
  description: string,
  policy: OperationPolicyDefinition,
  adapters: OperationAdapterDefinition
): OperationDefinition => ({
  id,
  moduleId: 'core',
  kind,
  description,
  policy,
  adapters
});

const pageQuery = (
  id: string,
  description: string,
  adapters: OperationAdapterDefinition
) =>
  pageOperation(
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

const pageCommand = (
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
    adapters: OperationAdapterDefinition;
  }
) =>
  pageOperation(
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
                'This changes published or destructive site content.'
            }
          : {}),
      // A permanent deletion needs the operator's explicit authorisation.
      ...(options.sideEffect === 'destructive'
        ? { attestation: 'operator' as const }
        : {}),
      audit: { action: options.auditAction, entityType: 'page' }
    },
    options.adapters
  );

const siteQuery = (
  id: string,
  description: string,
  options: {
    scopes?: readonly string[];
    role?: OperationPolicyDefinition['role'];
    adapters: OperationAdapterDefinition;
  }
) =>
  pageOperation(
    id,
    'query',
    description,
    {
      audiences: ['staff', 'api'],
      role: options.role ?? 'editor',
      scopes: options.scopes ?? ['site:read'],
      sideEffect: 'none',
      idempotency: 'none',
      optimisticLock: false,
      dataClassification: 'internal',
      automation: 'automatic'
    },
    options.adapters
  );

const siteCommand = (
  id: string,
  description: string,
  options: {
    scopes?: readonly string[];
    role?: OperationPolicyDefinition['role'];
    optimisticLock?: boolean;
    automation?: OperationPolicyDefinition['automation'];
    automationReason?: string;
    auditAction: string;
    entityType: string;
    adapters: OperationAdapterDefinition;
  }
) =>
  pageOperation(
    id,
    'command',
    description,
    {
      audiences: ['staff', 'api'],
      role: options.role ?? 'admin',
      scopes: options.scopes ?? ['site:write'],
      sideEffect: 'draft',
      idempotency: 'required',
      optimisticLock: options.optimisticLock ?? false,
      dataClassification: 'internal',
      automation: options.automation ?? 'human-confirmed',
      ...(options.automationReason
        ? { automationReason: options.automationReason }
        : {
            automationReason:
              'This changes immediately live site-wide configuration or access.'
          }),
      audit: {
        action: options.auditAction,
        entityType: options.entityType
      }
    },
    options.adapters
  );

export const coreCmsModule = {
  id: 'core',
  label: 'CMS core',
  version: '1.0.0',
  engineVersion: '^0.17.0',
  contentTypes: [
    { id: 'page', moduleId: 'core', label: 'Page', localized: true }
  ],
  messageNamespaces: [
    { id: 'core.ui', moduleId: 'core', keys: coreLocaleMessageKeys }
  ],
  blocks: builtInBlockKit,
  mediaDerivatives: [
    {
      id: 'media.management',
      moduleId: 'core',
      kind: 'management',
      widths: [256],
      clampToSourceWidth: true,
      formats: [
        {
          format: 'webp',
          extension: 'webp',
          mimeType: 'image/webp',
          quality: 78,
          effort: 5
        }
      ]
    },
    {
      id: 'media.logo',
      moduleId: 'core',
      kind: 'logo',
      widths: [192, 384, 640],
      formats: [
        {
          format: 'webp',
          extension: 'webp',
          mimeType: 'image/webp',
          quality: 88,
          effort: 5
        }
      ]
    },
    {
      id: 'media.responsive',
      moduleId: 'core',
      kind: 'responsive',
      widths: [480, 768, 1200, 1600, 2000],
      formats: [
        {
          format: 'avif',
          extension: 'avif',
          mimeType: 'image/avif',
          quality: 52,
          effort: 5
        },
        {
          format: 'webp',
          extension: 'webp',
          mimeType: 'image/webp',
          quality: 78,
          effort: 5
        },
        {
          format: 'jpeg',
          extension: 'jpg',
          mimeType: 'image/jpeg',
          quality: 82,
          progressive: true,
          mozjpeg: true
        }
      ]
    }
  ],
  operations: [
    siteQuery(
      'site.overview',
      'Read global identity, presentation, SEO, and administration status.',
      {
        adapters: {
          rest: {
            method: 'GET',
            path: '/api/v1/site',
            operationId: 'getSiteOverview'
          },
          mcp: {
            name: 'get_site_overview',
            title: 'Get site overview'
          },
          ui: { actions: ['admin.dashboard#load'] }
        }
      }
    ),
    siteQuery(
      'brand.read',
      'Read the declared brand profile, stored media IDs, fallbacks, and validation state.',
      {
        adapters: {
          rest: {
            method: 'GET',
            path: '/api/v1/site/brand',
            operationId: 'getBrandProfile'
          },
          mcp: {
            name: 'get_brand_profile',
            title: 'Get brand profile'
          },
          ui: { actions: ['admin.brand#load'] }
        }
      }
    ),
    siteCommand(
      'brand.update',
      'Update declared organization identity and media-backed brand roles with optimistic locking.',
      {
        optimisticLock: true,
        auditAction: 'site.brand.update',
        entityType: 'site_brand',
        adapters: {
          rest: {
            method: 'PUT',
            path: '/api/v1/site/brand',
            operationId: 'updateBrandProfile'
          },
          mcp: {
            name: 'update_brand_profile',
            title: 'Update brand profile'
          },
          ui: { actions: ['admin.brand#save'] }
        }
      }
    ),
    siteQuery(
      'theme.read',
      'Read the implementation-declared theme definition, current values, resolved CSS variables, and contrast warnings.',
      {
        adapters: {
          rest: {
            method: 'GET',
            path: '/api/v1/site/theme',
            operationId: 'getSiteTheme'
          },
          mcp: {
            name: 'get_site_theme',
            title: 'Get site theme'
          },
          ui: { actions: ['admin.theme#load'] }
        }
      }
    ),
    siteQuery(
      'theme.validate',
      'Validate and preview declared theme values without saving them.',
      {
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/site/theme/validate',
            operationId: 'validateSiteTheme',
            safe: true
          },
          mcp: {
            name: 'validate_site_theme',
            title: 'Validate site theme'
          }
        }
      }
    ),
    siteCommand(
      'theme.update',
      'Update editable theme tokens with optimistic locking, audit history, and contrast warnings.',
      {
        optimisticLock: true,
        auditAction: 'site.theme.update',
        entityType: 'site_theme',
        adapters: {
          rest: {
            method: 'PUT',
            path: '/api/v1/site/theme',
            operationId: 'updateSiteTheme'
          },
          mcp: {
            name: 'update_site_theme',
            title: 'Update site theme'
          },
          ui: { actions: ['admin.theme#save'] }
        }
      }
    ),
    siteQuery(
      'theme.list-revisions',
      'List immutable theme revisions available for review and restoration.',
      {
        role: 'admin',
        adapters: {
          rest: {
            method: 'GET',
            path: '/api/v1/site/theme/revisions',
            operationId: 'listThemeRevisions'
          },
          mcp: {
            name: 'list_theme_revisions',
            title: 'List theme revisions'
          },
          ui: { actions: ['admin.theme#load'] }
        }
      }
    ),
    siteCommand(
      'theme.restore',
      'Restore a reviewed theme revision as the current values.',
      {
        optimisticLock: true,
        auditAction: 'site.theme.restore',
        entityType: 'site_theme',
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/site/theme/revisions/{revisionId}/restore',
            operationId: 'restoreThemeRevision'
          },
          mcp: {
            name: 'restore_theme_revision',
            title: 'Restore theme revision'
          },
          ui: { actions: ['admin.theme#restore'] }
        }
      }
    ),
    siteQuery(
      'site-seo.read',
      'Read localized global SEO defaults and indexing state.',
      {
        adapters: {
          rest: {
            method: 'GET',
            path: '/api/v1/site/seo',
            operationId: 'getSiteSeo'
          },
          mcp: {
            name: 'get_site_seo',
            title: 'Get site SEO'
          },
          ui: { actions: ['admin.seo#load'] }
        }
      }
    ),
    siteCommand(
      'site-seo.update',
      'Update declared localized SEO defaults and indexing state with optimistic locking.',
      {
        optimisticLock: true,
        auditAction: 'site.seo.update',
        entityType: 'site_seo',
        adapters: {
          rest: {
            method: 'PUT',
            path: '/api/v1/site/seo',
            operationId: 'updateSiteSeo'
          },
          mcp: {
            name: 'update_site_seo',
            title: 'Update site SEO'
          },
          ui: { actions: ['admin.seo#save'] }
        }
      }
    ),
    siteQuery(
      'user.list',
      'List managed users, provisioning state, and access status.',
      {
        role: 'admin',
        scopes: ['users:read'],
        adapters: {
          rest: {
            method: 'GET',
            path: '/api/v1/users',
            operationId: 'listUsers'
          },
          mcp: { name: 'list_users', title: 'List users' },
          ui: { actions: ['admin.users#load'] }
        }
      }
    ),
    siteCommand(
      'user.invite',
      'Provision a user with an email setup link or one-time temporary password.',
      {
        scopes: ['users:write'],
        auditAction: 'user.invite',
        entityType: 'user',
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/users',
            operationId: 'inviteUser'
          },
          mcp: { name: 'invite_user', title: 'Invite user' },
          ui: { actions: ['admin.users#invite'] }
        }
      }
    ),
    siteCommand(
      'user.update',
      'Update a user role or suspension state using the current timestamp as a concurrency token.',
      {
        scopes: ['users:write'],
        auditAction: 'user.access.update',
        entityType: 'user',
        adapters: {
          rest: {
            method: 'PATCH',
            path: '/api/v1/users/{id}',
            operationId: 'updateUserAccess'
          },
          mcp: {
            name: 'update_user_access',
            title: 'Update user access'
          },
          ui: { actions: ['admin.users#updateAccess'] }
        }
      }
    ),
    pageOperation(
      'credential.list',
      'query',
      'List app passwords and OAuth grants for agent credentials.',
      {
        audiences: ['staff', 'api'],
        role: 'admin',
        scopes: ['credentials:manage'],
        sideEffect: 'none',
        idempotency: 'none',
        optimisticLock: false,
        dataClassification: 'restricted',
        automation: 'automatic'
      },
      {
        mcp: {
          name: 'list_agent_credentials',
          title: 'List agent credentials'
        },
        omitted: {
          rest: 'Agent credentials are managed through the administration screen and its MCP tools; the engine mounts no REST routes for them.'
        },
        ui: { actions: ['admin.agent-access#load'] }
      }
    ),
    pageOperation(
      'credential.create',
      'command',
      'Create an app password for the calling administrator; the token is returned once.',
      {
        audiences: ['staff', 'api'],
        role: 'admin',
        scopes: ['credentials:manage'],
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: false,
        dataClassification: 'restricted',
        automation: 'human-confirmed',
        automationReason:
          'Creating an app password issues a new credential with immediate access, so a person must authorise it.',
        attestation: 'operator',
        audit: { action: 'api-key.create', entityType: 'api_key' }
      },
      {
        mcp: { name: 'create_app_password', title: 'Create app password' },
        omitted: {
          rest: 'Creating an app password returns a new credential once and requires an explicit operator attestation; the administration screen and its MCP tool carry it, and the engine mounts no REST route for it.'
        },
        ui: { actions: ['admin.agent-access#create'] }
      }
    ),
    pageOperation(
      'credential.revoke',
      'command',
      'Revoke an app password so it can no longer authenticate.',
      {
        audiences: ['staff', 'api'],
        role: 'admin',
        scopes: ['credentials:manage'],
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: false,
        dataClassification: 'restricted',
        automation: 'automatic',
        audit: { action: 'api-key.revoke', entityType: 'api_key' }
      },
      {
        mcp: { name: 'revoke_app_password', title: 'Revoke app password' },
        omitted: {
          rest: 'Agent credentials are managed through the administration screen and its MCP tools; the engine mounts no REST routes for them.'
        },
        ui: { actions: ['admin.agent-access#revoke'] }
      }
    ),
    pageOperation(
      'credential.oauth-grant.update',
      'command',
      'Change what a connected app may do without connecting it again.',
      {
        audiences: ['staff'],
        role: 'admin',
        scopes: [],
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: false,
        dataClassification: 'restricted',
        automation: 'human-only',
        automationReason:
          'An agent that could change a grant could widen its own, so a person decides in the administration screen.',
        audit: { action: 'oauth-consent.update', entityType: 'oauth_client' }
      },
      { ui: { actions: ['admin.agent-access#updateOAuth'] } }
    ),
    pageOperation(
      'credential.oauth-grant.revoke',
      'command',
      'Revoke an OAuth grant together with its access and refresh tokens.',
      {
        audiences: ['staff', 'api'],
        role: 'admin',
        scopes: ['credentials:manage'],
        sideEffect: 'immediate-live',
        idempotency: 'required',
        optimisticLock: false,
        dataClassification: 'restricted',
        automation: 'automatic',
        audit: { action: 'oauth-consent.revoke', entityType: 'oauth_client' }
      },
      {
        mcp: { name: 'revoke_oauth_grant', title: 'Revoke OAuth grant' },
        omitted: {
          rest: 'Agent credentials are managed through the administration screen and its MCP tools; the engine mounts no REST routes for them.'
        },
        ui: { actions: ['admin.agent-access#revokeOAuth'] }
      }
    ),
    pageQuery('page.list', 'List localized pages.', {
      rest: { method: 'GET', path: '/api/v1/pages', operationId: 'listPages' },
      mcp: { name: 'list_pages', title: 'List pages' }
    }),
    pageQuery('page.read', 'Read a localized page and its workflow state.', {
      rest: {
        method: 'GET',
        path: '/api/v1/pages/{id}',
        operationId: 'getPage'
      },
      mcp: { name: 'get_page', title: 'Get page' }
    }),
    pageQuery(
      'page.translation-status',
      'Read page translation and review state.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/pages/{id}/translation-status',
          operationId: 'getTranslationStatus'
        },
        mcp: { name: 'translation_status', title: 'Get translation status' }
      }
    ),
    pageQuery('page.list-revisions', 'List immutable page revisions.', {
      rest: {
        method: 'GET',
        path: '/api/v1/pages/{id}/revisions',
        operationId: 'listPageRevisions'
      },
      mcp: { name: 'list_page_revisions', title: 'List page revisions' },
      ui: { actions: ['admin.revisions#load', 'frontend.history.list'] }
    }),
    pageQuery('page.read-revision', 'Read an immutable page revision.', {
      rest: {
        method: 'GET',
        path: '/api/v1/pages/{id}/revisions/{revisionId}',
        operationId: 'getPageRevision'
      },
      mcp: { name: 'get_page_revision', title: 'Get page revision' },
      ui: { actions: ['frontend.history.read'] }
    }),
    pageQuery(
      'page.preview-seo',
      'Preview resolved SEO data for a page draft.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/pages/{id}/seo-preview',
          operationId: 'previewPageSeo'
        },
        mcp: { name: 'preview_page_seo', title: 'Preview page SEO' }
      }
    ),
    pageQuery('page.validate', 'Validate a page draft without publishing it.', {
      rest: {
        method: 'POST',
        path: '/api/v1/pages/{id}/validate',
        operationId: 'validatePage',
        safe: true
      },
      mcp: { name: 'validate_page', title: 'Validate page changes' }
    }),
    pageQuery(
      'editable-surface.list',
      'List registered editable surfaces and their declared controls.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/editable-surfaces',
          operationId: 'listEditableSurfaces'
        },
        mcp: {
          name: 'list_editable_surfaces',
          title: 'List editable surfaces'
        },
        ui: {
          actions: [
            'admin.page-editor#load',
            'frontend.editor.structuredContent'
          ]
        }
      }
    ),
    pageQuery(
      'editable-surface.read',
      'Read one page-owned editable surface and its schema contract.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/pages/{id}/editable-surfaces/{surfaceId}',
          operationId: 'getEditableSurface'
        },
        mcp: {
          name: 'get_editable_surface',
          title: 'Get editable surface'
        },
        ui: {
          actions: [
            'admin.page-editor#load',
            'frontend.editor.structuredContent'
          ]
        }
      }
    ),
    pageQuery(
      'editable-surface.translation-status',
      'Read translation state for one structured editable surface.',
      {
        rest: {
          method: 'GET',
          path: '/api/v1/pages/{id}/editable-surfaces/{surfaceId}/translation-status',
          operationId: 'getEditableSurfaceTranslationStatus'
        },
        mcp: {
          name: 'editable_surface_translation_status',
          title: 'Get editable-surface translation status'
        },
        ui: {
          actions: [
            'admin.page-editor#load',
            'frontend.translation.structuredContent'
          ]
        }
      }
    ),
    pageQuery(
      'editable-surface.validate',
      'Validate a proposed editable-surface draft without changing the page.',
      {
        rest: {
          method: 'POST',
          path: '/api/v1/pages/{id}/editable-surfaces/{surfaceId}/validate',
          operationId: 'validateEditableSurface',
          safe: true
        },
        mcp: {
          name: 'validate_editable_surface',
          title: 'Validate editable-surface changes'
        },
        ui: {
          actions: [
            'admin.page-editor#save',
            'frontend.editor.structuredContent'
          ]
        }
      }
    ),
    pageCommand('page.create', 'Create a primary-locale page draft.', {
      scopes: ['content:write'],
      auditAction: 'api.page.create-source',
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/page-groups',
          operationId: 'createSourcePage'
        },
        mcp: { name: 'create_source_page', title: 'Create source-page draft' },
        ui: { actions: ['admin.pages#create'] }
      }
    }),
    pageCommand('page.translate', 'Create a linked page translation draft.', {
      scopes: ['translations:write'],
      auditAction: 'api.translation.create',
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/pages/{id}/translations',
          operationId: 'createTranslation'
        },
        mcp: { name: 'create_translation', title: 'Create translation draft' },
        ui: {
          actions: ['admin.pages#createTranslation']
        }
      }
    }),
    pageCommand('page.update', 'Update a page draft with optimistic locking.', {
      scopes: ['content:write'],
      optimisticLock: true,
      auditAction: 'page.inline-save',
      adapters: {
        rest: {
          method: 'PATCH',
          path: '/api/v1/pages/{id}',
          operationId: 'updatePage'
        },
        mcp: { name: 'update_page', title: 'Update page draft' },
        ui: { actions: ['admin.page-editor#save', 'frontend.editor.save'] }
      }
    }),
    pageCommand(
      'editable-surface.update',
      'Update one editable surface through the page draft lifecycle.',
      {
        scopes: ['content:write'],
        optimisticLock: true,
        auditAction: 'editable-surface.update',
        adapters: {
          rest: {
            method: 'PATCH',
            path: '/api/v1/pages/{id}/editable-surfaces/{surfaceId}',
            operationId: 'updateEditableSurface'
          },
          mcp: {
            name: 'update_editable_surface',
            title: 'Update editable surface'
          },
          ui: {
            actions: [
              'admin.page-editor#save',
              'frontend.editor.structuredContent'
            ]
          }
        }
      }
    ),
    pageCommand(
      'page.update-pair',
      'Update a linked source and translation draft atomically.',
      {
        scopes: ['content:write'],
        optimisticLock: true,
        auditAction: 'page-pair.save',
        adapters: {
          rest: {
            method: 'PATCH',
            path: '/api/v1/page-groups/{pageGroupId}',
            operationId: 'updatePagePair'
          },
          mcp: { name: 'update_page_pair', title: 'Update page pair' },
          ui: { actions: ['frontend.translation.save'] }
        }
      }
    ),
    pageCommand('page.publish', 'Publish a validated page draft.', {
      scopes: ['content:publish'],
      role: 'publisher',
      sideEffect: 'publish',
      optimisticLock: true,
      auditAction: 'page.publish',
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/pages/{id}/publish',
          operationId: 'publishPage'
        },
        mcp: { name: 'publish_page', title: 'Publish page' },
        ui: { actions: ['admin.page-editor#save', 'frontend.editor.publish'] }
      }
    }),
    pageCommand(
      'page.publish-pair',
      'Publish one or both pages in a linked translation workspace.',
      {
        scopes: ['content:publish'],
        role: 'publisher',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'page-pair.publish',
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/page-groups/{pageGroupId}/publish',
            operationId: 'publishPagePair'
          },
          mcp: { name: 'publish_page_pair', title: 'Publish page pair' },
          ui: { actions: ['frontend.translation.publish'] }
        }
      }
    ),
    pageCommand(
      'page.unpublish',
      'Remove a page publication while retaining its draft.',
      {
        scopes: ['content:publish'],
        role: 'publisher',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'page.unpublish',
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/pages/{id}/unpublish',
            operationId: 'unpublishPage'
          },
          mcp: { name: 'unpublish_page', title: 'Unpublish page' },
          ui: {
            actions: ['admin.pages#unpublish', 'admin.page-editor#unpublish']
          }
        }
      }
    ),
    pageCommand(
      'page.change-slug',
      'Move a page to a new address in its language, redirecting the old one.',
      {
        scopes: ['content:publish'],
        role: 'publisher',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'page.change-slug',
        adapters: {
          rest: {
            method: 'PUT',
            path: '/api/v1/pages/{id}/slug',
            operationId: 'changePageSlug'
          },
          mcp: { name: 'change_page_slug', title: 'Change page address' },
          ui: { actions: ['admin.page-editor#changeSlug'] }
        }
      }
    ),
    pageCommand(
      'page.schedule',
      'Schedule the saved page draft for publication at a set time.',
      {
        scopes: ['content:publish'],
        role: 'publisher',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'page.schedule',
        adapters: {
          rest: {
            method: 'PUT',
            path: '/api/v1/pages/{id}/publication-schedule',
            operationId: 'schedulePage'
          },
          mcp: {
            name: 'schedule_page_publication',
            title: 'Schedule page publication'
          },
          ui: { actions: ['admin.page-editor#schedule'] }
        }
      }
    ),
    pageCommand(
      'page.cancel-schedule',
      'Cancel a page’s pending scheduled publication.',
      {
        scopes: ['content:publish'],
        role: 'publisher',
        sideEffect: 'publish',
        optimisticLock: true,
        auditAction: 'page.schedule-cancel',
        adapters: {
          rest: {
            method: 'DELETE',
            path: '/api/v1/pages/{id}/publication-schedule',
            operationId: 'cancelPageSchedule'
          },
          mcp: {
            name: 'cancel_page_publication_schedule',
            title: 'Cancel scheduled page publication'
          },
          ui: { actions: ['admin.page-editor#cancelSchedule'] }
        }
      }
    ),
    pageCommand('page.delete-draft', 'Delete an unpublished page draft.', {
      scopes: ['content:delete'],
      role: 'admin',
      sideEffect: 'destructive',
      optimisticLock: true,
      auditAction: 'page.delete',
      adapters: {
        rest: {
          method: 'DELETE',
          path: '/api/v1/pages/{id}',
          operationId: 'deletePageDraft'
        },
        mcp: { name: 'delete_page_draft', title: 'Delete custom page draft' }
      }
    }),
    pageCommand(
      'page.restore-revision',
      'Restore an earlier page revision into the draft.',
      {
        scopes: ['content:write'],
        role: 'admin',
        optimisticLock: true,
        auditAction: 'page.inline-save',
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/pages/{id}/revisions/{revisionId}/restore',
            operationId: 'restorePageRevision'
          },
          mcp: {
            name: 'restore_page_revision',
            title: 'Restore page revision as draft'
          },
          ui: {
            actions: ['admin.revisions#restore', 'frontend.history.restore']
          }
        }
      }
    ),
    pageCommand(
      'page.revert-to-published',
      'Revert the page draft to the currently published version.',
      {
        scopes: ['content:write'],
        role: 'editor',
        optimisticLock: true,
        auditAction: 'page.revert-to-published',
        adapters: {
          rest: {
            method: 'POST',
            path: '/api/v1/pages/{id}/revert',
            operationId: 'revertPageToPublished'
          },
          mcp: {
            name: 'revert_page_to_published',
            title: 'Revert page draft to published version'
          },
          ui: { actions: ['frontend.editor.revert'] }
        }
      }
    ),
    ...collectionOperations,
    ...siteConfigurationOperations,
    ...mediaOperations
  ]
} as const satisfies CmsModule;
