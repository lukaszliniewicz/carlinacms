import type {
  OperationAdapterDefinition,
  OperationDataClassification,
  OperationDefinition,
  OperationPolicyDefinition,
  OperationRole
} from './cms-registry';

/**
 * The standard operations a localized record module exposes.
 *
 * One record store owns seven operations and, when the records are ordered, an
 * eighth: `reorder`. The generated policy is the same for every module that
 * adopts the store; only identifiers, descriptions, scopes, adapters and audit
 * action names differ.
 */
export type LocalizedRecordOperationName =
  | 'list'
  | 'read'
  | 'create'
  | 'translate'
  | 'update'
  | 'publish'
  | 'remove'
  | 'reorder';

/** The operations every localized record module declares. */
export type StandardLocalizedRecordOperationName = Exclude<
  LocalizedRecordOperationName,
  'reorder'
>;

export const localizedRecordOperationNames = [
  'list',
  'read',
  'create',
  'translate',
  'update',
  'publish',
  'remove',
  'reorder'
] as const satisfies readonly LocalizedRecordOperationName[];

/** Operation identifiers keyed by the standard operation name. */
export type LocalizedRecordOperationIds = Record<
  StandardLocalizedRecordOperationName,
  string
> & { reorder?: string };

/**
 * Derive the standard operation identifiers from a module's prefix, for
 * example `{ list: 'people.list', read: 'people.read', ... }`.
 */
export function localizedRecordOperationIds(
  idPrefix: string
): LocalizedRecordOperationIds {
  return Object.fromEntries(
    localizedRecordOperationNames.map((name) => [name, `${idPrefix}.${name}`])
  ) as LocalizedRecordOperationIds;
}

export type LocalizedRecordOperationScopes = Record<
  StandardLocalizedRecordOperationName,
  readonly string[]
> & { reorder?: readonly string[] };

export type LocalizedRecordOperationAdapters = Record<
  StandardLocalizedRecordOperationName,
  OperationAdapterDefinition
> & { reorder?: OperationAdapterDefinition };

export type LocalizedRecordOperationDescriptions = Record<
  StandardLocalizedRecordOperationName,
  string
> & { reorder?: string };

export interface LocalizedRecordOperationOptions {
  /** Registry module that owns the records. */
  readonly moduleId: string;
  /** Resolved operation identifiers; see `localizedRecordOperationIds`. */
  readonly ids: LocalizedRecordOperationIds;
  /** Content descriptions keyed by operation name. */
  readonly descriptions: LocalizedRecordOperationDescriptions;
  /** Highest sensitivity of the data these operations read and mutate. */
  readonly dataClassification: OperationDataClassification;
  /** Audit entity type shared by every command. */
  readonly entityType: string;
  /**
   * Required API scopes per operation. Commands always require idempotency and
   * queries never do.
   */
  readonly scopes: LocalizedRecordOperationScopes;
  /** Audit action names for the commands. */
  readonly audit: {
    readonly create: string;
    readonly translate: string;
    readonly update: string;
    readonly publish: string;
    readonly remove: string;
    readonly reorder?: string;
  };
  /** Why publishing and removal need human confirmation. */
  readonly automationReason: string;
  /** Mounted adapters per operation. */
  readonly adapters: LocalizedRecordOperationAdapters;
}

interface SharedOperationOptions {
  dataClassification: OperationDataClassification;
  entityType: string;
  audit: string;
  automationReason: string;
}

const administrative = new Set<LocalizedRecordOperationName>(['remove']);
const publishable = new Set<LocalizedRecordOperationName>(['publish']);
const humanConfirmed = new Set<LocalizedRecordOperationName>([
  'publish',
  'remove'
]);
const locked = new Set<LocalizedRecordOperationName>([
  'update',
  'publish',
  'remove',
  'reorder'
]);

const commandSideEffects: Record<
  LocalizedRecordOperationName,
  OperationPolicyDefinition['sideEffect']
> = {
  list: 'none',
  read: 'none',
  create: 'draft',
  translate: 'draft',
  update: 'draft',
  publish: 'publish',
  remove: 'destructive',
  reorder: 'draft'
};

function commandPolicy(
  name: LocalizedRecordOperationName,
  scopes: readonly string[],
  shared: SharedOperationOptions
): OperationPolicyDefinition {
  return {
    audiences: ['staff', 'api'],
    role: (administrative.has(name)
      ? 'admin'
      : publishable.has(name)
        ? 'publisher'
        : 'editor') satisfies OperationRole,
    scopes,
    sideEffect: commandSideEffects[name],
    idempotency: 'required',
    optimisticLock: locked.has(name),
    dataClassification: shared.dataClassification,
    automation: humanConfirmed.has(name) ? 'human-confirmed' : 'automatic',
    ...(humanConfirmed.has(name)
      ? { automationReason: shared.automationReason }
      : {}),
    // Removal is permanent, so it needs the operator's explicit authorisation.
    ...(commandSideEffects[name] === 'destructive'
      ? { attestation: 'operator' as const }
      : {}),
    audit: { action: shared.audit, entityType: shared.entityType }
  };
}

function queryPolicy(
  scopes: readonly string[],
  dataClassification: OperationDataClassification
): OperationPolicyDefinition {
  return {
    audiences: ['staff', 'api'],
    role: 'editor',
    scopes,
    sideEffect: 'none',
    idempotency: 'none',
    optimisticLock: false,
    dataClassification,
    automation: 'automatic'
  };
}

/**
 * Build the standard operation definitions for a localized record module.
 *
 * The result is client-safe metadata: it names the same audiences, roles,
 * scopes, locks, side effects, automation and adapters that a module would
 * otherwise declare by hand. `reorder` is generated only when the module gives
 * it an identifier and an adapter. Handlers are registered separately, by the
 * store that owns the records.
 */
export function localizedRecordOperations(
  options: LocalizedRecordOperationOptions
): OperationDefinition[] {
  const operations: OperationDefinition[] = [];

  for (const name of localizedRecordOperationNames) {
    if (name === 'reorder') {
      const id = options.ids.reorder;
      const description = options.descriptions.reorder;
      const adapters = options.adapters.reorder;
      const scopes = options.scopes.reorder;
      const audit = options.audit.reorder;
      if (
        id === undefined ||
        description === undefined ||
        adapters === undefined ||
        scopes === undefined ||
        audit === undefined
      )
        continue;
      operations.push({
        id,
        moduleId: options.moduleId,
        kind: 'command',
        description,
        policy: commandPolicy(name, scopes, {
          dataClassification: options.dataClassification,
          entityType: options.entityType,
          audit,
          automationReason: options.automationReason
        }),
        adapters
      });
      continue;
    }

    const audit =
      name === 'list' || name === 'read' ? undefined : options.audit[name];
    operations.push({
      id: options.ids[name],
      moduleId: options.moduleId,
      kind: audit === undefined ? 'query' : 'command',
      description: options.descriptions[name],
      policy:
        audit === undefined
          ? queryPolicy(options.scopes[name], options.dataClassification)
          : commandPolicy(name, options.scopes[name], {
              dataClassification: options.dataClassification,
              entityType: options.entityType,
              audit,
              automationReason: options.automationReason
            }),
      adapters: options.adapters[name]
    });
  }

  return operations;
}
