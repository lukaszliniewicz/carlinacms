import type { LocalizedRecordOperationIds } from '@carlinacms/core/localized-record-operations';
import {
  operationActor,
  operationActorSurface,
  type OperationContext
} from '../operations/context';
import type { OperationRegistration } from '../operations/registry';
import type { LocalizedRecordActor, LocalizedRecordStore } from './types';

export interface LocalizedRecordOperationRegistrationOptions<TRecord> {
  /** Operation identifiers the module also declares in its registry. */
  ids: LocalizedRecordOperationIds;
  /**
   * Map an operation context to the store's actor.
   *
   * The default keeps the staff and API identity, the credential's API key id
   * and the audit surface, and reports the frontend editor as `admin`.
   */
  toActor?(context: OperationContext): LocalizedRecordActor;
  /**
   * Keep a module's existing translation payload.
   *
   * The store answers `{ record, sourceLockVersion }`. A module whose published
   * operation contract already names the record differently, or adds its own
   * fields, returns that payload here instead of changing its adapters.
   */
  translateResult?(data: {
    record: TRecord;
    sourceLockVersion: number;
  }): unknown;
}

export function localizedRecordActor(
  context: OperationContext
): LocalizedRecordActor {
  const actor = operationActor(context);
  const surface = operationActorSurface(context);
  return {
    userId: actor.userId,
    isAdmin: actor.isAdmin,
    canPublish: actor.canPublish ?? actor.isAdmin,
    ipAddress: actor.ipAddress,
    apiKeyId: actor.kind === 'api' ? actor.credentialId : undefined,
    surface: surface === 'frontend' ? 'admin' : surface,
    ...('operatorAttested' in context && context.operatorAttested
      ? { operatorAttested: true as const }
      : {})
  };
}

/**
 * The standard operation handlers over one record store.
 *
 * Every handler returns the store's `{ ok, status, data | message, details }`
 * envelope unchanged, so REST, MCP, the admin screen and any site adapter see
 * the same authority. Reorder is registered only when the module declares its
 * identifier and the store owns an order.
 */
export function localizedRecordOperationRegistrations<TRecord>(
  store: LocalizedRecordStore<TRecord>,
  options: LocalizedRecordOperationRegistrationOptions<TRecord>
): readonly OperationRegistration[] {
  const toActor = options.toActor ?? localizedRecordActor;
  const translateResult = options.translateResult;
  const registrations: OperationRegistration[] = [
    {
      id: options.ids.list,
      handler: ({ locale }: { locale?: string }) =>
        store.list(locale, { includeDrafts: true })
    },
    {
      id: options.ids.read,
      handler: ({ id }: { id: string }) => store.get(id)
    },
    {
      id: options.ids.create,
      handler: (
        { input }: { input: Record<string, unknown> },
        context: OperationContext
      ) => store.create(input, toActor(context))
    },
    {
      id: options.ids.translate,
      handler: async (
        {
          sourceId,
          input
        }: {
          sourceId: string;
          input: { locale: string; sourceLockVersion: number };
        },
        context: OperationContext
      ) => {
        const result = await store.createTranslation(
          sourceId,
          input,
          toActor(context)
        );
        if (!translateResult || !result.ok) return result;
        return { ...result, data: translateResult(result.data) };
      }
    },
    {
      id: options.ids.update,
      handler: (
        { id, input }: { id: string; input: Record<string, unknown> },
        context: OperationContext
      ) => store.save(id, input, 'save', toActor(context))
    },
    {
      id: options.ids.publish,
      handler: (
        { id, input }: { id: string; input: Record<string, unknown> },
        context: OperationContext
      ) => store.save(id, input, 'publish', toActor(context))
    },
    {
      id: options.ids.remove,
      handler: (
        { id, lockVersion }: { id: string; lockVersion: number },
        context: OperationContext
      ) => store.remove(id, lockVersion, toActor(context))
    }
  ];

  const reorderId = options.ids.reorder;
  const reorder = store.reorder;
  if (reorderId && reorder) {
    registrations.push({
      id: reorderId,
      handler: (
        {
          locale,
          items
        }: {
          locale: string;
          items: readonly { id: string; lockVersion: number }[];
        },
        context: OperationContext
      ) => reorder.call(store, locale, items, toActor(context))
    });
  }

  return registrations;
}
