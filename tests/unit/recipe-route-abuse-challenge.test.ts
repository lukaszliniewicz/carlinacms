import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID } from '@carlinacms/module-booking/public';
import {
  limiterChecks,
  rateLimit,
  resetGuardPorts
} from '../support/recipe-routes/guard-ports';
import { importProfileModule } from '../support/recipe-routes/profile';
import {
  getRequest,
  outcome,
  routeEvent
} from '../support/recipe-routes/requests';
import {
  CLIENT_ADDRESS,
  ORIGIN,
  resetRecipeRouteState,
  type RecipeRouteState
} from '../support/recipe-routes/state';

vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/composition',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/selected-contributions',
  () => import('../support/recipe-routes/site')
);
vi.mock('@carlinacms/sveltekit/server/locale', async (original) =>
  (await import('../support/recipe-routes/mocks')).locale(original)
);
vi.mock(
  '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).infrastructure(original)
);

interface AbuseChallengeRoute {
  GET(event: unknown): Promise<Response>;
}

const route = await importProfileModule<AbuseChallengeRoute>(
  'src/routes/[locale]/booking/abuse-challenge/+server.ts'
);

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
});

const challengeHeaders = {
  'sec-fetch-dest': 'empty',
  'sec-fetch-mode': 'cors',
  'sec-fetch-site': 'same-origin',
  referer: `${ORIGIN}/en/booking`
};

function challenge(
  locale: string,
  query = `?protocol=${encodeURIComponent(BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID)}`,
  headers: Record<string, string> = challengeHeaders
) {
  return routeEvent(
    getRequest(`/${locale}/booking/abuse-challenge${query}`, { headers }),
    { locale }
  ).event;
}

async function respond(event: unknown) {
  const result = await outcome(() => route.GET(event));
  if (result.kind !== 'response')
    throw new Error(`Expected a response, got ${result.kind}.`);
  return result.response;
}

function expectRejected(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store, max-age=0');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
}

describe('Booking abuse challenge route', () => {
  it('passes the provider challenge through for a valid same-origin request', async () => {
    const response = await respond(challenge('en'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      challenge: BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
    });
    expect(state.abuseProvider.issueChallenge).toHaveBeenCalledOnce();
    expect(limiterChecks).toEqual([
      expect.objectContaining({ partition: `ip:${CLIENT_ADDRESS}` })
    ]);
  });

  it('answers 404 for a locale the site does not install', async () => {
    expectRejected(await respond(challenge('de')), 404);
    expect(state.abuseProvider.issueChallenge).not.toHaveBeenCalled();
  });

  it('answers 404 without a locale parameter', async () => {
    expectRejected(await respond(challenge('')), 404);
  });

  it('answers 403 for a request that is not a same-origin fetch', async () => {
    expectRejected(
      await respond(
        challenge('en', undefined, { 'sec-fetch-site': 'cross-site' })
      ),
      403
    );
    expect(state.abuseProvider.issueChallenge).not.toHaveBeenCalled();
  });

  it.each([
    ['no protocol', ''],
    [
      'two protocols',
      `?protocol=${BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID}&protocol=${BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID}`
    ],
    ['an unknown protocol', '?protocol=booking.unknown']
  ])('answers 400 for %s', async (_label, query) => {
    expectRejected(await respond(challenge('en', query)), 400);
    expect(state.abuseProvider.issueChallenge).not.toHaveBeenCalled();
  });

  it('answers 429 with the limiter retry-after when the challenge rate is exceeded', async () => {
    rateLimit('booking.abuse-challenge.issue', 17);
    const response = await respond(challenge('en'));
    expectRejected(response, 429);
    expect(response.headers.get('retry-after')).toBe('17');
    expect(state.abuseProvider.issueChallenge).not.toHaveBeenCalled();
  });

  it('answers 503 and logs once when the composition cannot be read', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      state.servicesFailure = new Error('composition unavailable');
      expectRejected(await respond(challenge('en')), 503);
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0]![0]).toBe(
        '[carlinacms.booking.public] configuration unavailable: composition unavailable'
      );
    } finally {
      logged.mockRestore();
    }
  });

  it('answers 503 when the locale lookup fails', async () => {
    state.localeFailure = new Error('settings unavailable');
    expectRejected(await respond(challenge('en')), 503);
  });

  it('answers 503 when the provider throws', async () => {
    state.abuseProvider.issueChallenge.mockRejectedValueOnce(
      new Error('provider down')
    );
    expectRejected(await respond(challenge('en')), 503);
  });
});
