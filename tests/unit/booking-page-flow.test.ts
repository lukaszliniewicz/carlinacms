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

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
});

function actionsOf(page: ReturnType<typeof bookingPublicPage>) {
  return Object.keys(page.actions).sort();
}

async function loadWithReview(
  page: ReturnType<typeof bookingPublicPage>,
  nextAction: 'confirm' | 'provide-payment-details' | 'begin-payment'
) {
  const resume = bookingResumeToken(`flow-${nextAction}`);
  state.resume.resolvePublicReservationResume.mockResolvedValue(
    bookingOk({ review: review(nextAction), carrier: carrier() })
  );
  const { event } = routeEvent(
    getRequest('/en/booking', {
      cookie: cookieHeader({ [names.resume]: resume.token })
    }),
    { locale: 'en' }
  );
  return outcome(() => page.load(event));
}

function pageData(result: RouteOutcome): Record<string, unknown> {
  if (result.kind !== 'data')
    throw new Error(`Expected data, got ${JSON.stringify(result)}.`);
  return result.data as Record<string, unknown>;
}

describe('Booking page: flow', () => {
  it('mounts the hosted-payment actions for the payment flow', () => {
    expect(actionsOf(bookingPublicPage({ flow: 'payment' }))).toEqual([
      'confirm',
      'offer',
      'prepare-payment-details'
    ]);
  });

  it('mounts the request actions for the request flow', () => {
    expect(actionsOf(bookingPublicPage({ flow: 'request' }))).toEqual([
      'confirm',
      'offer',
      'submit'
    ]);
  });

  it('chooses the prepare stage and redirects to payment only in the payment flow', async () => {
    const payment = bookingPublicPage({ flow: 'payment' });
    const paymentReview = pageData(
      await loadWithReview(payment, 'provide-payment-details')
    );
    expect(paymentReview).toMatchObject({
      stage: 'review',
      action: '?/prepare-payment-details'
    });

    const request = bookingPublicPage({ flow: 'request' });
    const requestReview = pageData(
      await loadWithReview(request, 'provide-payment-details')
    );
    expect(requestReview).toMatchObject({
      stage: 'review',
      action: '?/confirm'
    });
  });

  it('redirects a begun payment only in the payment flow', async () => {
    const payment = bookingPublicPage({ flow: 'payment' });
    expect(await loadWithReview(payment, 'begin-payment')).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/booking/payment'
    });
    const request = bookingPublicPage({ flow: 'request' });
    const requested = await loadWithReview(request, 'begin-payment');
    expect(requested.kind).toBe('data');
  });
});
