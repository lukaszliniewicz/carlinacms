/**
 * Run verifier cleanup and close every supplied resource while preserving all
 * failures in deterministic order.
 *
 * @param {{
 *   failure?: { error: unknown },
 *   cleanup: () => Promise<void>,
 *   close: readonly (() => Promise<void>)[]
 * }} options
 * @returns {Promise<void>}
 */
export async function finishVerification({ failure, cleanup, close }) {
  const errors = [];
  if (failure !== undefined) errors.push(failure.error);

  try {
    await cleanup();
  } catch (error) {
    errors.push(error);
  }

  const closeResults = await Promise.allSettled(
    close.map(async (closeResource) => await closeResource())
  );
  for (const result of closeResults) {
    if (result.status === 'rejected') errors.push(result.reason);
  }

  if (errors.length === 0) return;
  if (errors.length === 1) throw errors[0];
  throw new AggregateError(errors, 'Database verification or cleanup failed.', {
    cause: errors[0]
  });
}
