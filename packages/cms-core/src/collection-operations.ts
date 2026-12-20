import type {
  OperationAdapterDefinition,
  OperationDefinition,
  OperationPolicyDefinition,
  OperationRole
} from './cms-registry';

/**
 * The operations over collection records.
 *
 * One fixed set serves every declared collection: each operation takes the
 * collection id as input, so the registry, the REST manifest and the MCP tool
 * list do not grow with every declaration. The policy matches the localized
 * record operations (P1.5): editors draft, publishers publish and unpublish,
 * administrators remove with the operator's attestation.
 */
export const collectionOperationIds = {
  catalogue: 'collection.catalogue',
  list: 'collection.list',
  read: 'collection.read',
  create: 'collection.create',
  translate: 'collection.translate',
  update: 'collection.update',
  reorder: 'collection.reorder',
  publish: 'collection.publish',
  unpublish: 'collection.unpublish',
  remove: 'collection.remove'
} as const;

export type CollectionOperationName = keyof typeof collectionOperationIds;
export type CollectionOperationId =
  (typeof collectionOperationIds)[CollectionOperationName];

/** Audit entity type of every collection record. */
export const COLLECTION_RECORD_ENTITY_TYPE = 'collection_record';

/** Audit actions of the collection commands. */
export const collectionAuditActions = {
  create: 'collection.record.create',
  translate: 'collection.record.translate',
  update: 'collection.record.update',
  reorder: 'collection.record.reorder',
  publish: 'collection.record.publish',
  unpublish: 'collection.record.unpublish',
  remove: 'collection.record.remove'
} as const;

const records = '/api/v1/collections/{collection}/records';

const query = (
  id: CollectionOperationId,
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
    scopes: ['content:read'],
    sideEffect: 'none',
    idempotency: 'none',
    optimisticLock: false,
    dataClassification: 'internal',
    automation: 'automatic'
  },
  adapters
});

const command = (
  id: CollectionOperationId,
  description: string,
  options: {
    role: OperationRole;
    scopes: readonly string[];
    sideEffect: OperationPolicyDefinition['sideEffect'];
    optimisticLock: boolean;
    audit: string;
    adapters: OperationAdapterDefinition;
  }
): OperationDefinition => {
  const confirmed =
    options.sideEffect === 'publish' || options.sideEffect === 'destructive';
  return {
    id,
    moduleId: 'core',
    kind: 'command',
    description,
    policy: {
      audiences: ['staff', 'api'],
      role: options.role,
      scopes: options.scopes,
      sideEffect: options.sideEffect,
      idempotency: 'required',
      optimisticLock: options.optimisticLock,
      dataClassification: 'internal',
      automation: confirmed ? 'human-confirmed' : 'automatic',
      ...(confirmed
        ? {
            automationReason:
              'This changes published or destructive site content.'
          }
        : {}),
      // A permanent deletion needs the operator's explicit authorisation.
      ...(options.sideEffect === 'destructive'
        ? { attestation: 'operator' as const }
        : {}),
      audit: {
        action: options.audit,
        entityType: COLLECTION_RECORD_ENTITY_TYPE
      }
    },
    adapters: options.adapters
  };
};

export const collectionOperations: readonly OperationDefinition[] = [
  query(
    collectionOperationIds.catalogue,
    'List the collections this site declares, with their fields.',
    {
      rest: {
        method: 'GET',
        path: '/api/v1/collections',
        operationId: 'listCollections'
      },
      mcp: { name: 'list_collections', title: 'List collections' }
    }
  ),
  query(
    collectionOperationIds.list,
    'List the records of one collection in one locale or every locale, drafts included.',
    {
      rest: {
        method: 'GET',
        path: records,
        operationId: 'listCollectionRecords'
      },
      mcp: {
        name: 'list_collection_records',
        title: 'List collection records'
      },
      ui: { actions: ['admin.collection#load'] }
    }
  ),
  query(
    collectionOperationIds.read,
    'Read one collection record and its workflow state.',
    {
      rest: {
        method: 'GET',
        path: `${records}/{id}`,
        operationId: 'getCollectionRecord'
      },
      mcp: { name: 'get_collection_record', title: 'Read collection record' },
      ui: { actions: ['admin.collection-record#load'] }
    }
  ),
  command(collectionOperationIds.create, 'Create a collection record draft.', {
    role: 'editor',
    scopes: ['content:write'],
    sideEffect: 'draft',
    optimisticLock: false,
    audit: collectionAuditActions.create,
    adapters: {
      rest: {
        method: 'POST',
        path: records,
        operationId: 'createCollectionRecord'
      },
      mcp: {
        name: 'create_collection_record',
        title: 'Create collection record'
      },
      ui: { actions: ['admin.collection-record#save'] }
    }
  }),
  command(
    collectionOperationIds.translate,
    'Create a linked translation draft of a primary-locale collection record.',
    {
      role: 'editor',
      scopes: ['translations:write'],
      sideEffect: 'draft',
      optimisticLock: false,
      audit: collectionAuditActions.translate,
      adapters: {
        rest: {
          method: 'POST',
          path: `${records}/{id}/translations`,
          operationId: 'createCollectionTranslation'
        },
        mcp: {
          name: 'create_collection_translation',
          title: 'Create collection record translation'
        },
        ui: { actions: ['admin.collection-record#translate'] }
      }
    }
  ),
  command(
    collectionOperationIds.update,
    'Update a collection record draft with optimistic locking.',
    {
      role: 'editor',
      scopes: ['content:write'],
      sideEffect: 'draft',
      optimisticLock: true,
      audit: collectionAuditActions.update,
      adapters: {
        rest: {
          method: 'PATCH',
          path: `${records}/{id}`,
          operationId: 'updateCollectionRecord'
        },
        mcp: {
          name: 'update_collection_record',
          title: 'Update collection record draft'
        },
        ui: { actions: ['admin.collection-record#save'] }
      }
    }
  ),
  command(
    collectionOperationIds.reorder,
    'Set the order of the records of a manually ordered collection in one locale.',
    {
      role: 'editor',
      scopes: ['content:write'],
      sideEffect: 'immediate-live',
      optimisticLock: true,
      audit: collectionAuditActions.reorder,
      adapters: {
        rest: {
          method: 'PUT',
          path: '/api/v1/collections/{collection}/order',
          operationId: 'reorderCollectionRecords'
        },
        mcp: {
          name: 'reorder_collection_records',
          title: 'Reorder collection records'
        },
        ui: { actions: ['admin.collection#move'] }
      }
    }
  ),
  command(
    collectionOperationIds.publish,
    'Publish a collection record draft.',
    {
      role: 'publisher',
      scopes: ['content:publish'],
      sideEffect: 'publish',
      optimisticLock: true,
      audit: collectionAuditActions.publish,
      adapters: {
        rest: {
          method: 'POST',
          path: `${records}/{id}/publish`,
          operationId: 'publishCollectionRecord'
        },
        mcp: {
          name: 'publish_collection_record',
          title: 'Publish collection record'
        },
        ui: { actions: ['admin.collection-record#publish'] }
      }
    }
  ),
  command(
    collectionOperationIds.unpublish,
    'Remove a collection record publication while keeping its draft.',
    {
      role: 'publisher',
      scopes: ['content:publish'],
      sideEffect: 'publish',
      optimisticLock: true,
      audit: collectionAuditActions.unpublish,
      adapters: {
        rest: {
          method: 'POST',
          path: `${records}/{id}/unpublish`,
          operationId: 'unpublishCollectionRecord'
        },
        mcp: {
          name: 'unpublish_collection_record',
          title: 'Unpublish collection record'
        },
        ui: { actions: ['admin.collection-record#unpublish'] }
      }
    }
  ),
  command(
    collectionOperationIds.remove,
    'Permanently remove a collection record that has no translations.',
    {
      role: 'admin',
      scopes: ['content:delete'],
      sideEffect: 'destructive',
      optimisticLock: true,
      audit: collectionAuditActions.remove,
      adapters: {
        rest: {
          method: 'DELETE',
          path: `${records}/{id}`,
          operationId: 'removeCollectionRecord'
        },
        mcp: {
          name: 'remove_collection_record',
          title: 'Remove collection record'
        },
        ui: { actions: ['admin.collection-record#remove'] }
      }
    }
  )
];
