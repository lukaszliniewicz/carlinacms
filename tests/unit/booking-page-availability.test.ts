import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGuardPorts } from '../support/recipe-routes/guard-ports';
import {
  getRequest,
  outcome,
  routeEvent
} from '../support/recipe-routes/requests';
import { bookingPublicPage } from '../support/recipe-routes/booking-page';
import { resetRecipeRouteState } from '../support/recipe-routes/state';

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

beforeEach(() => {
  resetGuardPorts();
  resetRecipeRouteState();
});

async function load(page: ReturnType<typeof bookingPublicPage>) {
  const { event } = routeEvent(getRequest('/en/booking'), { locale: 'en' });
  return outcome(() => page.load(event));
}

describe('Booking page: availabilityHorizonDays', () => {
  it('passes the horizon to the availability read', async () => {
    const state = resetRecipeRouteState();
    const result = await load(
      bookingPublicPage({ availabilityHorizonDays: 550 })
    );
    expect(result.kind).toBe('data');
    expect(state.availabilityOptions).toHaveLength(1);
    expect(state.availabilityOptions[0]).toMatchObject({
      includeNightlyRates: true,
      horizonDays: 550
    });
  });

  it('leaves the availability service its own default when it is omitted', async () => {
    const state = resetRecipeRouteState();
    const result = await load(bookingPublicPage());
    expect(result.kind).toBe('data');
    expect(state.availabilityOptions).toHaveLength(1);
    expect(state.availabilityOptions[0]).not.toHaveProperty('horizonDays');
    expect(state.availabilityOptions[0]).toMatchObject({
      database: state.database,
      includeNightlyRates: true
    });
  });
});
