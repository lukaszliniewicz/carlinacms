import { collectionOperationIds } from '@carlinacms/core/collection-operations';
import {
  collectionSurface,
  type CollectionDefinition
} from '@carlinacms/core/collections';
import type { CmsRegistry } from '@carlinacms/core/cms-registry';
import type { OperationContext } from '../operations/context';
import type { OperationRegistration } from '../operations/registry';
import { localizedRecordActor } from '../records/operations';
import type {
  LocalizedRecordFailure,
  LocalizedRecordStore
} from '../records/types';
import { createCollectionStores, type CollectionRecord } from './records';

type CollectionInput = { collection: string };

const unknownCollection = (collection: unknown): LocalizedRecordFailure => ({
  ok: false,
  status: 404,
  message: 'Unknown collection.',
  details: { code: 'collection.not_found', collection }
});

/** The catalogue entry an agent or a script reads to write records. */
export function collectionCatalogueEntry(collection: CollectionDefinition) {
  return {
    id: collection.id,
    label: collection.label,
    itemLabel: collection.itemLabel,
    ...(collection.description ? { description: collection.description } : {}),
    schemaVersion: collection.schemaVersion,
    title: collection.title,
    localized: collection.localized,
    ordering: collection.ordering,
    tags: collection.tags,
    ...(collection.route ? { route: collection.route } : {}),
    fields: collectionSurface(collection).fields,
    ...(collection.agentGuidance
      ? { agentGuidance: collection.agentGuidance }
      : {})
  };
}

/**
 * The handlers of the `collection.*` operations over one registry's
 * collections. Each answers the record store's envelope, so REST, MCP and
 * the admin screens share one authority; an unknown collection answers 404.
 */
export function createCollectionOperationRegistrations(
  registry: Pick<CmsRegistry, 'collections' | 'getCollection'> | undefined
): readonly OperationRegistration[] {
  const storeFor = registry
    ? createCollectionStores(registry)
    : () => undefined;
  const withStore = <TResult>(
    collectionId: unknown,
    run: (
      store: LocalizedRecordStore<CollectionRecord>,
      collection: CollectionDefinition
    ) => Promise<TResult>
  ): Promise<TResult | LocalizedRecordFailure> => {
    const found =
      typeof collectionId === 'string' ? storeFor(collectionId) : undefined;
    return found
      ? run(found.store, found.collection)
      : Promise.resolve(unknownCollection(collectionId));
  };

  return [
    {
      id: collectionOperationIds.catalogue,
      handler: () =>
        Promise.resolve({
          ok: true as const,
          status: 200 as const,
          data: (registry?.collections ?? []).map(collectionCatalogueEntry)
        })
    },
    {
      id: collectionOperationIds.list,
      handler: ({
        collection,
        locale
      }: CollectionInput & { locale?: string }) =>
        withStore(collection, (store) =>
          store.list(locale, { includeDrafts: true })
        )
    },
    {
      id: collectionOperationIds.read,
      handler: ({ collection, id }: CollectionInput & { id: string }) =>
        withStore(collection, (store) => store.get(id))
    },
    {
      id: collectionOperationIds.create,
      handler: (
        {
          collection,
          input
        }: CollectionInput & { input: Record<string, unknown> },
        context: OperationContext
      ) =>
        withStore(collection, (store) =>
          store.create(input, localizedRecordActor(context))
        )
    },
    {
      id: collectionOperationIds.translate,
      handler: (
        {
          collection,
          id,
          input
        }: CollectionInput & {
          id: string;
          input: { locale: string; sourceLockVersion: number };
        },
        context: OperationContext
      ) =>
        withStore(collection, (store, definition) =>
          definition.localized
            ? store.createTranslation(id, input, localizedRecordActor(context))
            : Promise.resolve<LocalizedRecordFailure>({
                ok: false,
                status: 400,
                message:
                  'This collection is not localized; its records have no translations.',
                details: { code: 'collection.not_localized' }
              })
        )
    },
    {
      id: collectionOperationIds.update,
      handler: (
        {
          collection,
          id,
          input
        }: CollectionInput & { id: string; input: Record<string, unknown> },
        context: OperationContext
      ) =>
        withStore(collection, (store) =>
          store.save(id, input, 'save', localizedRecordActor(context))
        )
    },
    {
      id: collectionOperationIds.publish,
      handler: (
        {
          collection,
          id,
          input
        }: CollectionInput & { id: string; input: Record<string, unknown> },
        context: OperationContext
      ) =>
        withStore(collection, (store) =>
          store.save(id, input, 'publish', localizedRecordActor(context))
        )
    },
    {
      id: collectionOperationIds.unpublish,
      handler: (
        {
          collection,
          id,
          lockVersion
        }: CollectionInput & { id: string; lockVersion: number },
        context: OperationContext
      ) =>
        withStore(collection, (store) =>
          store.unpublish
            ? store.unpublish(id, lockVersion, localizedRecordActor(context))
            : Promise.resolve(unknownCollection(collection))
        )
    },
    {
      id: collectionOperationIds.remove,
      handler: (
        {
          collection,
          id,
          lockVersion
        }: CollectionInput & { id: string; lockVersion: number },
        context: OperationContext
      ) =>
        withStore(collection, (store) =>
          store.remove(id, lockVersion, localizedRecordActor(context))
        )
    },
    {
      id: collectionOperationIds.reorder,
      handler: (
        {
          collection,
          locale,
          items
        }: CollectionInput & {
          locale: string;
          items: readonly { id: string; lockVersion: number }[];
        },
        context: OperationContext
      ) =>
        withStore(collection, (store, definition) =>
          definition.ordering === 'manual' && store.reorder
            ? store.reorder(locale, items, localizedRecordActor(context))
            : Promise.resolve<LocalizedRecordFailure>({
                ok: false,
                status: 400,
                message: 'Only a manually ordered collection can be reordered.',
                details: { code: 'collection.not_manual' }
              })
        )
    }
  ];
}
