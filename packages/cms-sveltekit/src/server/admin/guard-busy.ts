import { fail, json } from '@sveltejs/kit';
import { REDIRECT_GUARD_LOCK } from '@carlinacms/sveltekit/server/content/redirect-lock';
import { NamedLockTimeoutError } from '@carlinacms/sveltekit/server/db/named-lock';

/**
 * The admin answer while another transaction holds the redirect guard.
 *
 * Publication, address changes and redirect writes wait for the guard, which
 * is held for another writer's whole transaction. Its timeout arrives here
 * before those operations change anything, so the request is retryable and
 * says so instead of failing as an unhandled server error. The API's
 * idempotency envelope handles the same exception itself, as `busy`; this
 * mapping is only for the admin screens and their JSON handlers.
 */
export const REDIRECT_GUARD_BUSY_MESSAGE =
  'Another change to these pages is in progress. Try again in a moment.';

export function isRedirectGuardTimeout(
  cause: unknown
): cause is NamedLockTimeoutError {
  return (
    cause instanceof NamedLockTimeoutError &&
    cause.lockName === REDIRECT_GUARD_LOCK
  );
}

/**
 * The form-action failure for a redirect guard timeout, or undefined when the
 * error is something else. `extra` carries the fields that shape needs, such
 * as the publishing action or the submitted values.
 */
export function redirectGuardBusyFailure(
  cause: unknown,
  extra: Record<string, unknown> = {}
) {
  if (!isRedirectGuardTimeout(cause)) return undefined;
  return fail(503, {
    success: false,
    code: 'busy',
    message: REDIRECT_GUARD_BUSY_MESSAGE,
    ...extra
  });
}

/** The JSON-handler answer for the same timeout, in the same shape. */
export function redirectGuardBusyResponse(cause: unknown) {
  if (!isRedirectGuardTimeout(cause)) return undefined;
  return json(
    {
      success: false,
      code: 'busy',
      message: REDIRECT_GUARD_BUSY_MESSAGE
    },
    { status: 503 }
  );
}
