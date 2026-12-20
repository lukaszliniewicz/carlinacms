import type {
  OperationAdapterDefinition,
  OperationDefinition,
  OperationPolicyDefinition
} from './cms-registry';

const mediaQuery = (
  id: string,
  description: string,
  adapters: OperationAdapterDefinition,
  scopes: readonly string[] = ['media:read']
): OperationDefinition => ({
  id,
  moduleId: 'core',
  kind: 'query',
  description,
  policy: {
    audiences: ['staff', 'api'],
    role: 'editor',
    scopes,
    sideEffect: 'none',
    idempotency: 'none',
    optimisticLock: false,
    dataClassification: 'internal',
    automation: 'automatic'
  },
  adapters
});

const mediaCommand = (
  id: string,
  description: string,
  options: {
    readonly role?: OperationPolicyDefinition['role'];
    readonly scopes?: readonly string[];
    readonly sideEffect: OperationPolicyDefinition['sideEffect'];
    readonly optimisticLock?: boolean;
    readonly automation?: OperationPolicyDefinition['automation'];
    readonly automationReason?: string;
    readonly attestation?: OperationPolicyDefinition['attestation'];
    readonly auditAction: string;
    readonly adapters: OperationAdapterDefinition;
  }
): OperationDefinition => ({
  id,
  moduleId: 'core',
  kind: 'command',
  description,
  policy: {
    audiences: ['staff', 'api'],
    role: options.role ?? 'editor',
    scopes: options.scopes ?? ['media:write'],
    sideEffect: options.sideEffect,
    idempotency: 'required',
    optimisticLock: options.optimisticLock ?? false,
    dataClassification: 'internal',
    automation: options.automation ?? 'automatic',
    ...(options.automationReason
      ? { automationReason: options.automationReason }
      : {}),
    ...(options.attestation ? { attestation: options.attestation } : {}),
    audit: { action: options.auditAction, entityType: 'media' }
  },
  adapters: options.adapters
});

/** The shared media library that editors and administrators work in. */
export const mediaOperations: readonly OperationDefinition[] = [
  mediaQuery('media.list', 'List media assets and generated variants.', {
    rest: {
      method: 'GET',
      path: '/api/v1/media',
      operationId: 'listMedia'
    },
    mcp: { name: 'list_media', title: 'List media' }
  }),
  mediaQuery(
    'media.read',
    'Read one media asset with its localized text, variants and recorded usages.',
    {
      rest: {
        method: 'GET',
        path: '/api/v1/media/{id}',
        operationId: 'getMedia'
      },
      mcp: { name: 'get_media', title: 'Get media asset' }
    }
  ),
  mediaCommand(
    'media.upload',
    'Upload a raster image, video, caption file, PDF or administrator SVG to the media library.',
    {
      sideEffect: 'draft',
      auditAction: 'media.upload',
      adapters: {
        mcp: { name: 'upload_media', title: 'Upload media' },
        omitted: {
          rest: 'The v1 REST profile has no convention for a binary body; editors upload through the existing administration media route (POST admin/media), and agents upload through MCP.'
        }
      }
    }
  ),
  mediaCommand(
    'media.update',
    'Update media alternative text, credit and focal point with optimistic locking.',
    {
      sideEffect: 'immediate-live',
      optimisticLock: true,
      auditAction: 'media.update',
      adapters: {
        rest: {
          method: 'PATCH',
          path: '/api/v1/media/{id}',
          operationId: 'updateMedia'
        },
        mcp: { name: 'update_media', title: 'Update media metadata' }
      }
    }
  ),
  mediaCommand(
    'media.delete',
    'Permanently delete an unused media asset, its generated files and its recorded references.',
    {
      role: 'admin',
      scopes: ['content:delete'],
      sideEffect: 'destructive',
      optimisticLock: true,
      automation: 'human-confirmed',
      automationReason:
        'Deleting media removes the original file and its derivatives and breaks every reference to it, so the operator must confirm this exact deletion.',
      attestation: 'operator',
      auditAction: 'media.delete',
      adapters: {
        rest: {
          method: 'DELETE',
          path: '/api/v1/media/{id}',
          operationId: 'deleteMedia'
        },
        mcp: { name: 'delete_media', title: 'Delete unused media' },
        ui: { actions: ['admin.media#delete'] }
      }
    }
  ),
  mediaQuery(
    'media.openverse.search',
    'Search Openverse for openly licensed images without changing the library.',
    {
      rest: {
        method: 'GET',
        path: '/api/v1/media/openverse/search',
        operationId: 'searchOpenverse'
      },
      mcp: {
        name: 'search_openverse_images',
        title: 'Search openly licensed images'
      }
    },
    // Search feeds an import, so it keeps the write scope the media tools use.
    ['media:write']
  ),
  mediaCommand(
    'media.openverse.import',
    'Import a selected Openverse result into the media library with its attribution.',
    {
      sideEffect: 'draft',
      auditAction: 'media.openverse.import',
      adapters: {
        rest: {
          method: 'POST',
          path: '/api/v1/media/openverse/imports',
          operationId: 'importOpenverseImage'
        },
        mcp: {
          name: 'import_openverse_image',
          title: 'Import an Openverse image'
        }
      }
    }
  )
];
