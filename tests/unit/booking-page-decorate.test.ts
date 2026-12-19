import { error, redirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGuardPorts } from '../support/recipe-routes/guard-ports';
import {
  bookingCookieNames,
  bookingResumeToken,
  cookieHeader,
  getRequest,
  outcome,
  routeEvent,
  type RouteOutcome
} from '../support/recipe-routes/requests';
import { bookingPublicPage } from '../support/recipe-routes/booking-page';
import {
  bookingConfigurations,
  bookingOk,
  carrier,
  resetRecipeRouteState,
  review,
  type RecipeRouteState
} from '../support/recipe-routes/state';

vi.mock('@carlinacms/sveltekit/server/locale', async (original) =>
  (await import('../support/recipe-routes/mocks')).locale(original)
);
vi.mock(
  '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).infrastructure(original)
);
vi.mock(
  '@carlinacms/module-booking/server/public-availability',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).availability(original)
);
vi.mock(
  '@carlinacms/module-booking/server/public-reservation-coordinator',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).reservationCoordinator(
      original
    )
);
vi.mock(
  '@carlinacms/module-booking/server/public-payment-coordinator',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).paymentCoordinator(
      original
    )
);

const names = bookingCookieNames();
const config = bookingConfigurations.en!;

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
});

async function load(
  page: ReturnType<typeof bookingPublicPage>,
  options: { readonly resume?: string; readonly locale?: string } = {}
) {
  const locale = options.locale ?? 'en';
  const { event, written, headers } = routeEvent(
    getRequest(`/${locale}/booking`, {
      ...(options.resume === undefined
        ? {}
        : { cookie: cookieHeader({ [names.resume]: options.resume }) })
    }),
    { locale }
  );
  const result = await outcome(() => page.load(event));
  return { result, event, written, headers };
}

function pageData(result: RouteOutcome): Record<string, unknown> {
  if (result.kind !== 'data')
    throw new Error(`Expected data, got ${JSON.stringify(result)}.`);
  return result.data as Record<string, unknown>;
}

describe('Booking page: decorate', () => {
  it('runs at the offer stage with the event, runtime, locale and data', async () => {
    const decorate = vi.fn((_context: unknown) => ({}));
    const page = bookingPublicPage({ decorate });
    const { result, event } = await load(page);
    expect(decorate).toHaveBeenCalledOnce();
    const context = decorate.mock.calls[0]![0] as {
      event: unknown;
      runtime: { configuration: unknown };
      locale: string;
      stage: string;
      data: Record<string, unknown>;
    };
    expect(context.stage).toBe('offer');
    expect(context.locale).toBe('en');
    expect(context.event).toBe(event);
    expect(context.runtime.configuration).toBe(config);
    expect(context.data).toMatchObject({ stage: 'offer', locale: 'en' });
    expect(pageData(result).stage).toBe('offer');
  });

  it('runs at the review stage', async () => {
    const decorate = vi.fn((_context: unknown) => ({}));
    const page = bookingPublicPage({ decorate });
    const resume = bookingResumeToken('decorate-review');
    state.resume.resolvePublicReservationResume.mockResolvedValue(
      bookingOk({ review: review('confirm'), carrier: carrier() })
    );
    await load(page, { resume: resume.token });
    expect(decorate).toHaveBeenCalledOnce();
    expect(decorate.mock.calls[0]![0]).toMatchObject({
      stage: 'review',
      locale: 'en'
    });
  });

  it('merges its result over the page data', async () => {
    state.availability.read.mockResolvedValue({
      ok: true,
      data: {
        today: '2026-12-17',
        availability: [{ date: '2027-07-01', available: true }]
      }
    });
    const page = bookingPublicPage({
      decorate: async () => ({
        availability: [{ date: '2027-07-02', available: false }],
        canonicalOrigin: 'https://booking.example',
        guestBounds: { adults: 12 }
      })
    });
    const { result } = await load(page);
    const data = pageData(result);
    expect(data.availability).toEqual([
      { date: '2027-07-02', available: false }
    ]);
    expect(data.canonicalOrigin).toBe('https://booking.example');
    expect(data.guestBounds).toEqual({ adults: 12 });
    // Everything the factory already answered stays as it was.
    expect(data).toMatchObject({
      stage: 'offer',
      action: '?/offer',
      locale: 'en',
      today: '2026-12-17'
    });
  });

  it('answers 503 when it throws an ordinary error', async () => {
    const page = bookingPublicPage({
      decorate: () => {
        throw new Error('site view failed');
      }
    });
    const { result } = await load(page);
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Booking is temporarily unavailable.'
    });
  });

  it("passes SvelteKit's error and redirect through", async () => {
    const notFound = await load(
      bookingPublicPage({
        decorate: () => {
          error(404, 'Not found.');
        }
      })
    );
    expect(notFound.result).toEqual({
      kind: 'error',
      status: 404,
      message: 'Not found.'
    });
    const moved = await load(
      bookingPublicPage({
        decorate: () => {
          redirect(303, '/en/help');
        }
      })
    );
    expect(moved.result).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/help'
    });
  });

  it('changes nothing when the site sets no hook', async () => {
    const page = bookingPublicPage();
    const { result } = await load(page);
    expect(pageData(result)).toMatchObject({
      stage: 'offer',
      locale: 'en',
      availability: []
    });
  });
});
