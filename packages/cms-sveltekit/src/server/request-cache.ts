import { AsyncLocalStorage } from 'node:async_hooks';

const requestStorage = new AsyncLocalStorage<Map<string, Promise<unknown>>>();

export function withRequestCache<T>(callback: () => Promise<T>): Promise<T> {
  return requestStorage.run(new Map(), callback);
}

export function memoizeRequest<T>(
  key: string,
  load: () => Promise<T>
): Promise<T> {
  const cache = requestStorage.getStore();
  if (!cache) return load();
  const existing = cache.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const pending = load();
  cache.set(key, pending);
  pending.catch(() => cache.delete(key));
  return pending;
}
