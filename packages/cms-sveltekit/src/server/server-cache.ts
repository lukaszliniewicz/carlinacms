type CacheEntry<T> = { expiresAt: number; value: Promise<T> };

const cache = new Map<string, CacheEntry<unknown>>();
const maxEntries = 200;

export function memoizeServer<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const existing = cache.get(key) as CacheEntry<T> | undefined;
  if (existing && existing.expiresAt > now) return existing.value;
  if (existing) cache.delete(key);
  while (cache.size >= maxEntries) cache.delete(cache.keys().next().value!);
  const value = load().catch((cause) => {
    if (cache.get(key)?.value === value) cache.delete(key);
    throw cause;
  });
  cache.set(key, { expiresAt: now + ttlMs, value });
  return value;
}

export function invalidateServerCache(prefix?: string) {
  if (!prefix) return cache.clear();
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
}

export function serverCacheSize() {
  return cache.size;
}
