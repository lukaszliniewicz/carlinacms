/**
 * A forwarder is a stand-in for a value that is only known after another
 * contribution binds. Member reads stay inert; only calls resolve the value.
 */
export function createForwarder<T extends object>(
  label: string,
  resolve: () => T
): T {
  let target: T | undefined;
  const members = new Map<PropertyKey, (...args: unknown[]) => unknown>();

  // A resolved null, undefined, or primitive is not a usable target; such a
  // value is reported as a missing method and is deliberately not cached.
  const usableTarget = (value: unknown): value is T =>
    value !== null &&
    (typeof value === 'object' || typeof value === 'function');

  const materialise = (): T | undefined => {
    if (target !== undefined) return target;
    const resolved: unknown = resolve();
    if (!usableTarget(resolved)) return undefined;
    target = resolved;
    return target;
  };

  const handler: ProxyHandler<T> = {
    get(_target, key) {
      if (typeof key === 'symbol' || key === 'then' || key === 'toJSON') {
        return undefined;
      }
      if (key in Object.prototype) {
        return Reflect.get(Object.prototype, key) as unknown;
      }
      const cached = members.get(key);
      if (cached) return cached;
      const member = (...args: unknown[]): unknown => {
        const value = materialise();
        if (value === undefined) {
          throw new TypeError(`"${String(key)}" is not a method of ${label}.`);
        }
        const property: unknown = Reflect.get(value, key);
        if (typeof property !== 'function') {
          throw new TypeError(`"${String(key)}" is not a method of ${label}.`);
        }
        return Reflect.apply(property, value, args);
      };
      members.set(key, member);
      return member;
    },
    set() {
      throw new TypeError(`${label} is read-only.`);
    },
    defineProperty() {
      throw new TypeError(`${label} is read-only.`);
    },
    deleteProperty() {
      throw new TypeError(`${label} is read-only.`);
    }
  };

  // The proxy carries the contract; its target stays an empty object.
  return new Proxy({} as T, handler);
}

/**
 * A lazy view of one contribution's services. Reading a member binds nothing;
 * calling a forwarded method binds the contribution on first use.
 */
export function createServicesView<T extends object>(
  id: string,
  resolve: () => T
): T {
  const members = new Map<PropertyKey, unknown>();

  const handler: ProxyHandler<T> = {
    get(_target, key) {
      if (typeof key === 'symbol' || key === 'then' || key === 'toJSON') {
        return undefined;
      }
      if (key in Object.prototype) {
        return Reflect.get(Object.prototype, key) as unknown;
      }
      if (members.has(key)) return members.get(key);
      const forwarder = createForwarder(
        `service "${String(key)}" of "${id}"`,
        () => {
          const value: unknown = Reflect.get(resolve(), key);
          return value as object;
        }
      );
      members.set(key, forwarder);
      return forwarder;
    },
    set() {
      throw new TypeError(`service "${id}" is read-only.`);
    },
    defineProperty() {
      throw new TypeError(`service "${id}" is read-only.`);
    },
    deleteProperty() {
      throw new TypeError(`service "${id}" is read-only.`);
    }
  };

  // The proxy carries the contract; its target stays an empty object.
  return new Proxy({} as T, handler);
}
