import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
} from '@carlinacms/module-booking/public';
import type { BookingPublicExtraField } from '@carlinacms/module-booking/server/public-routes';
import {
  resetGuardPorts,
  storedClaims
} from '../support/recipe-routes/guard-ports';
import {
  bookingCookieNames,
  bookingCsrfToken,
  bookingResumeToken,
  cookieHeader,
  detailsFields,
  offerFields,
  outcome,
  postRequest,
  routeEvent,
  type RouteOutcome
} from '../support/recipe-routes/requests';
import {
  bookingPublicPage,
  offerBody
} from '../support/recipe-routes/booking-page';
import {
  bookingConfigurations,
  bookingOk,
  carrier,
  resetRecipeRouteState,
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

const OFFER_OPERATION = BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID;
const PROOF_ID = '10000000-0000-4000-8000-000000000009';
const names = bookingCookieNames();
const config = bookingConfigurations.en!;

let state: RecipeRouteState;

const offerHandler = vi.fn(
  async (_input: unknown, _context: unknown): Promise<unknown> => offerResult()
);

function offerResult() {
  return {
    ok: true as const,
    data: {
      code: 'offer_ready',
      durableHandoffProof: {
        id: PROOF_ID,
        kind: BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
      }
    }
  };
}

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
  state.operations.set(OFFER_OPERATION, offerHandler);
  offerHandler.mockReset();
  offerHandler.mockImplementation(async () => offerResult());
});

function methodField(
  actions: BookingPublicExtraField['actions']
): BookingPublicExtraField {
  return {
    name: 'payment_method',
    maxLength: 32,
    actions,
    parse: (value: string) => value.toUpperCase()
  };
}

/** What the factory hands an `afterSuccess` hook, as this test reads it. */
interface SuccessContext {
  readonly action: string;
  readonly locale: string;
  readonly fields: Record<string, unknown>;
  readonly event: {
    readonly params: Record<string, string>;
    readonly request: Request;
  };
  readonly runtime: { readonly configuration: unknown };
}

function failure(result: RouteOutcome, status: number) {
  if (result.kind !== 'failure')
    throw new Error(`Expected a failure, got ${JSON.stringify(result)}.`);
  expect(result.status).toBe(status);
  return result.data;
}

function post(
  page: ReturnType<typeof bookingPublicPage>,
  action: string,
  fields: readonly (readonly [string, string])[],
  options: { readonly key?: string; readonly resume?: string } = {}
) {
  const csrf = bookingCsrfToken();
  const { event, written, headers } = routeEvent(
    postRequest(`/en/booking?/${action}`, {
      body: offerBody(fields, {
        csrfToken: csrf,
        idempotencyKey: options.key ?? randomUUID()
      }),
      cookie: cookieHeader({
        [names.csrf]: csrf,
        ...(options.resume === undefined
          ? {}
          : { [names.resume]: options.resume })
      })
    }),
    { locale: 'en' }
  );
  return { event, written, headers };
}

describe('Booking page: afterSuccess', () => {
  it('runs on a normal success with the event, runtime, locale, action and fields', async () => {
    const writtenAtHook: number[] = [];
    let written: readonly unknown[] = [];
    const afterSuccess = vi.fn((_context: SuccessContext) => {
      writtenAtHook.push(written.length);
    });
    const page = bookingPublicPage({
      extraFields: [methodField(['offer'])],
      afterSuccess
    });
    const posted = post(page, 'offer', [
      ...offerFields('en'),
      ['payment_method', 'card']
    ]);
    written = posted.written;
    const result = await outcome(() => page.actions.offer(posted.event));
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/booking'
    });
    expect(afterSuccess).toHaveBeenCalledOnce();
    const context = afterSuccess.mock.calls[0]![0];
    expect(context.action).toBe('offer');
    expect(context.locale).toBe('en');
    expect(context.fields).toEqual({ payment_method: 'CARD' });
    expect(context.event.params.locale).toBe('en');
    expect(context.event.request).toBe(posted.event.request);
    expect(context.runtime.configuration).toBe(config);
    // The hook runs before the resume cookie and the redirect.
    expect(writtenAtHook).toEqual([0]);
  });

  it('keeps the redirect and the cookies when the hook rejects', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const afterSuccess = vi.fn(async () => {
        throw new RangeError('site hook failed');
      });
      const page = bookingPublicPage({
        extraFields: [methodField(['offer'])],
        afterSuccess
      });
      const { event, written } = post(page, 'offer', [
        ...offerFields('en'),
        ['payment_method', 'card']
      ]);
      const result = await outcome(() => page.actions.offer(event));
      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking'
      });
      expect(afterSuccess).toHaveBeenCalledOnce();
      // The completed booking still gets its cookie and its redirect.
      expect(written.map((cookie) => cookie.name)).toEqual([names.resume]);
      // One fixed line: the module, the action and the error's name.
      expect(logged).toHaveBeenCalledWith(
        '[carlinacms.booking.public] afterSuccess failed for offer: RangeError'
      );
      expect(JSON.stringify(logged.mock.calls)).not.toContain('card');
    } finally {
      logged.mockRestore();
    }
  });

  it('runs on the prepare-payment-details recovered path', async () => {
    const afterSuccess = vi.fn((_context: SuccessContext) => undefined);
    const page = bookingPublicPage({
      extraFields: [methodField(['prepare-payment-details'])],
      afterSuccess
    });
    const resume = bookingResumeToken('after-success-prepare');
    state.resume.resolvePublicReservationResume.mockResolvedValue(
      bookingOk({ carrier: carrier() })
    );
    state.paymentRepository.verifyPublicPaymentDetailsHandoff.mockResolvedValue(
      true
    );
    const { event, written } = post(
      page,
      'prepare-payment-details',
      [...detailsFields('en'), ['payment_method', 'card']],
      { resume: resume.token }
    );
    const result = await outcome(() =>
      page.actions['prepare-payment-details'](event)
    );
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/booking/payment'
    });
    expect(afterSuccess).toHaveBeenCalledOnce();
    const context = afterSuccess.mock.calls[0]![0];
    expect(context.action).toBe('prepare-payment-details');
    expect(context.fields).toEqual({ payment_method: 'CARD' });
    // The recovered path keeps the guest's resume cookie.
    expect(written).toEqual([]);
  });

  it('runs on the confirm recovered path', async () => {
    const afterSuccess = vi.fn((_context: SuccessContext) => undefined);
    const page = bookingPublicPage({
      extraFields: [methodField(['confirm'])],
      afterSuccess
    });
    const resume = bookingResumeToken('after-success-confirm');
    state.resume.recoverPublicReservationResumeCompletion.mockResolvedValue(
      bookingOk({
        durableHandoffProof: {
          id: PROOF_ID,
          kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
        }
      })
    );
    const { event } = post(
      page,
      'confirm',
      [...detailsFields('en'), ['payment_method', 'bank']],
      { resume: resume.token }
    );
    const result = await outcome(() => page.actions.confirm(event));
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/booking?submitted=1'
    });
    expect(afterSuccess).toHaveBeenCalledOnce();
    expect(afterSuccess.mock.calls[0]![0]).toMatchObject({
      action: 'confirm',
      fields: { payment_method: 'BANK' }
    });
  });

  it('does not run on a replay', async () => {
    const afterSuccess = vi.fn((_context: SuccessContext) => undefined);
    const page = bookingPublicPage({
      extraFields: [methodField(['offer'])],
      afterSuccess
    });
    const key = '9d1b7f0c-8e59-4b73-9f0b-5c3e0a1d2e44';
    const first = post(
      page,
      'offer',
      [...offerFields('en'), ['payment_method', 'card']],
      { key }
    );
    expect((await outcome(() => page.actions.offer(first.event))).kind).toBe(
      'redirect'
    );
    expect(afterSuccess).toHaveBeenCalledOnce();
    // The second request under the same key is a stored replay, not a new
    // success: the resume candidates do not resolve, so it answers 400.
    const second = post(
      page,
      'offer',
      [...offerFields('en'), ['payment_method', 'card']],
      { key }
    );
    expect(
      failure(await outcome(() => page.actions.offer(second.event)), 400)
    ).toMatchObject({ success: false, formError: 'rejected' });
    expect(afterSuccess).toHaveBeenCalledOnce();
  });

  it('does not run on a failure', async () => {
    const afterSuccess = vi.fn((_context: SuccessContext) => undefined);
    const page = bookingPublicPage({
      extraFields: [methodField(['offer'])],
      afterSuccess
    });
    offerHandler.mockResolvedValueOnce({ ok: false });
    const { event } = post(page, 'offer', [
      ...offerFields('en'),
      ['payment_method', 'card']
    ]);
    expect(
      failure(await outcome(() => page.actions.offer(event)), 400)
    ).toMatchObject({ success: false, formError: 'rejected' });
    expect(afterSuccess).not.toHaveBeenCalled();
  });

  it('changes nothing when the site sets no hook', async () => {
    const page = bookingPublicPage({
      extraFields: [methodField(['offer'])]
    });
    const { event } = post(page, 'offer', [
      ...offerFields('en'),
      ['payment_method', 'card']
    ]);
    const result = await outcome(() => page.actions.offer(event));
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/booking'
    });
    expect(storedClaims().size).toBe(1);
  });
});
