export type SettingsPayload = Record<string, unknown>;
type SettingsKey<Settings extends object> = Extract<keyof Settings, string>;

export interface SettingsNamespaceDefinition<
  Settings extends object = SettingsPayload
> {
  readonly id: string;
  readonly keys: readonly SettingsKey<Settings>[];
}

export interface AnySettingsNamespaceDefinition {
  readonly id: string;
  readonly keys: readonly string[];
}

export function defineSettingsNamespace<Settings extends object>(
  id: string,
  keys: readonly SettingsKey<Settings>[]
): SettingsNamespaceDefinition<Settings> {
  return Object.freeze({ id, keys: Object.freeze([...keys]) });
}

export function readSettingsNamespace<Settings extends object>(
  payload: SettingsPayload,
  namespace: SettingsNamespaceDefinition<Settings>
): Partial<Settings> {
  const result: Record<string, unknown> = {};
  for (const key of namespace.keys) {
    if (Object.hasOwn(payload, key)) result[key] = payload[key];
  }
  return result as Partial<Settings>;
}

export interface FlatSettingsAdapter {
  readonly namespaces: readonly AnySettingsNamespaceDefinition[];
  readonly keys: readonly string[];
  read(payload: SettingsPayload): SettingsPayload;
  patch(payload: SettingsPayload, patch: SettingsPayload): SettingsPayload;
}

export function createFlatSettingsAdapter(
  definitions: readonly AnySettingsNamespaceDefinition[]
): FlatSettingsAdapter {
  const ids = new Set<string>();
  const keys = new Set<string>();
  const namespaces = Object.freeze(
    definitions.map((definition) => {
      if (!/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(definition.id)) {
        throw new Error(
          `Settings namespace "${definition.id}" must use a lowercase dot- or hyphen-separated ID.`
        );
      }
      if (ids.has(definition.id))
        throw new Error(`Duplicate settings namespace ID "${definition.id}".`);
      ids.add(definition.id);
      for (const key of definition.keys) {
        if (keys.has(key))
          throw new Error(
            `Settings key "${key}" belongs to more than one namespace.`
          );
        keys.add(key);
      }
      return Object.freeze({
        id: definition.id,
        keys: Object.freeze([...definition.keys])
      });
    })
  );
  const knownKeys = Object.freeze([...keys]);

  return Object.freeze({
    namespaces,
    keys: knownKeys,
    read: (payload: SettingsPayload) => {
      const result: SettingsPayload = {};
      for (const key of knownKeys) {
        if (Object.hasOwn(payload, key)) result[key] = payload[key];
      }
      return result;
    },
    patch: (payload: SettingsPayload, patch: SettingsPayload) => {
      const result = { ...payload };
      for (const key of knownKeys) {
        if (Object.hasOwn(patch, key)) result[key] = patch[key];
      }
      return result;
    }
  });
}
