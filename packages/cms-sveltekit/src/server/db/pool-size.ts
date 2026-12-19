/**
 * The connection limit the pool is created with, read from the environment
 * once. It lives apart from the pool so that admission control for API writes
 * can size itself from the same value without loading a pool of its own.
 */
const configuredPoolSize = Number(process.env.DB_POOL_SIZE ?? 10);

export const poolSize = Number.isInteger(configuredPoolSize)
  ? Math.min(50, Math.max(2, configuredPoolSize))
  : 10;
