import { error, redirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBookingPaymentReturnRedirect } from '@carlinacms/module-booking/server/public-routes';
import * as site from '../support/recipe-routes/site';
import { resetGuardPorts } from '../support/recipe-routes/guard-ports';
import {
  cookieHeader,
  getRequest,
  outcome,
  bookingCookieNames,
  bookingResumeToken
} from '../support/recipe-routes/requests';
import { resetRecipeRouteState } from '../support/recipe-routes/state';

vi.mock('@carlinacms/sveltekit/server/locale', async (original) =>
  (await import('../support/recipe-routes/mocks')).locale(original)
);

beforeEach(() => {
  resetGuardPorts();
  resetRecipeRouteState();
});

function redirectFor(
  beforeReturn?: Parameters<
    typeof createBookingPaymentReturnRedirect
  >[0]['beforeReturn']
) {
  return createBookingPaymentReturnRedirect({
    composition: site.siteComposition as never,
    contribution: site.booking as never,
    ...(beforeReturn ? { beforeReturn } : {})
  });
}

async function run(
  bridge: ReturnType<typeof redirectFor>,
  terminal: 'complete' | 'cancel' = 'complete',
  cookies: Record<string, string> = {}
) {
  const headers: Record<string, string> = {};
  const request = getRequest(`/booking/payment/${terminal}`, {
    cookie: cookieHeader(cookies)
  });
  const result = await outcome(() =>
    bridge(request, (values) => Object.assign(headers, values), terminal)
  );
  return { result, headers };
}

describe('Booking payment return redirect: beforeReturn', () => {
  it('sets the no-store and noindex headers before it runs', async () => {
    const seen: Record<string, string>[] = [];
    const { headers } = await run(
      redirectFor(() => {
        throw error(404, 'Not found.');
      })
    );
    seen.push(headers);
    expect(seen[0]).toEqual({
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow'
    });
  });

  it('receives the request and the terminal', async () => {
    const beforeReturn = vi.fn();
    await run(redirectFor(beforeReturn), 'cancel');
    expect(beforeReturn).toHaveBeenCalledOnce();
    const input = beforeReturn.mock.calls[0]![0];
    expect(input.terminal).toBe('cancel');
    expect(new URL(input.request.url).pathname).toBe('/booking/payment/cancel');
  });

  it('lets the site answer with its own redirect', async () => {
    const { result } = await run(
      redirectFor(() => redirect(303, '/en/booking/balance?returned=complete'))
    );
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/booking/balance?returned=complete'
    });
  });

  it('lets the site answer with its own HTTP error', async () => {
    const { result } = await run(
      redirectFor(() => {
        throw error(503, 'Payment status is unavailable.');
      })
    );
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Payment status is unavailable.'
    });
  });

  it('answers 503 when the site hook fails otherwise', async () => {
    const { result } = await run(
      redirectFor(async () => {
        throw new Error('balance store unavailable');
      })
    );
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Payment is temporarily unavailable.'
    });
  });

  it('continues with the reservation payment when the hook returns', async () => {
    const names = bookingCookieNames();
    const { result: withoutCookie } = await run(redirectFor(() => undefined));
    expect(withoutCookie).toEqual({
      kind: 'error',
      status: 404,
      message: 'Not found.'
    });
    const resume = bookingResumeToken();
    const { result } = await run(
      redirectFor(async () => undefined),
      'complete',
      {
        [names.resume]: resume.token
      }
    );
    // The route test state has no payment for this token: 404, as without a hook.
    expect(result).toEqual({
      kind: 'error',
      status: 404,
      message: 'Not found.'
    });
  });
});
