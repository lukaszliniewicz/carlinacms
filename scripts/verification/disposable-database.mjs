const SAFE_DATABASE_NAME = /^[a-z][a-z0-9_]{0,63}$/u;
const TEST_DATABASE_MARKER = /(^|_)(?:test|verify)(_|$)/u;

export function parseDisposableDatabaseUrl(
  value,
  variableName = 'TEST_DATABASE_URL'
) {
  const name = /^[A-Z][A-Z0-9_]{0,79}$/u.test(variableName)
    ? variableName
    : 'TEST_DATABASE_URL';
  const invalid = () =>
    new Error(
      `${name} must be a mysql:// or mariadb:// URL for a loopback test/verify schema on a valid TCP port with a username.`
    );
  if (typeof value !== 'string') throw invalid();
  const trimmed = value.trim();
  for (const character of trimmed) {
    const code = character.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f) throw invalid();
  }
  // Check the raw path too: URL() normalizes dot segments before pathname is exposed.
  const rawPath =
    /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+(\/[a-z][a-z0-9_]{0,63})$/iu.exec(
      trimmed
    )?.[1];
  if (!rawPath) throw invalid();

  let parsed;
  let username;
  let password;
  try {
    parsed = new URL(trimmed);
    username = decodeURIComponent(parsed.username);
    password = decodeURIComponent(parsed.password);
  } catch {
    throw invalid();
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase();
  const port = Number(parsed.port || 3306);
  const databaseName = rawPath.slice(1);
  if (
    !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
    !['127.0.0.1', 'localhost', '::1'].includes(hostname) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    username === '' ||
    parsed.pathname !== rawPath ||
    !SAFE_DATABASE_NAME.test(databaseName) ||
    !TEST_DATABASE_MARKER.test(databaseName) ||
    parsed.search !== '' ||
    parsed.hash !== ''
  )
    throw invalid();

  return Object.freeze({
    host: hostname,
    port,
    username,
    password,
    databaseName,
    sourceUrl: parsed
  });
}

/**
 * @param {{ cleanup: () => Promise<unknown>, close: () => Promise<unknown> }} actions
 * @param {{ failed: boolean, error: unknown }} [primary]
 */
export async function closeDisposableDatabase(
  actions,
  primary = { failed: false, error: undefined }
) {
  let cleanupFailed = false;
  let cleanupError;
  let closeFailed = false;
  let closeError;
  try {
    await actions.cleanup();
  } catch (error) {
    cleanupFailed = true;
    cleanupError = error;
  } finally {
    try {
      await actions.close();
    } catch (error) {
      closeFailed = true;
      closeError = error;
    }
  }

  if (primary.failed) throw primary.error;
  if (cleanupFailed) throw cleanupError;
  if (closeFailed) throw closeError;
}
