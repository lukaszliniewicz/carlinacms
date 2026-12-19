import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
} from '@carlinacms/module-booking/public';
import type { BookingPublicExtraField } from '@carlinacms/module-booking/server/public-routes';
import { readBookingPublicExtraFields } from '@carlinacms/module-booking/server/public-route-options';
import {
  claimStatuses,
  resetGuardPorts
} from '../support/recipe-routes/guard-ports';
import {
  bookingCookieNames,
  bookingCsrfToken,
  cookieHeader,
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
const FIELD = 'payment_method';
const PROOF_ID = '10000000-0000-4000-8000-000000000009';
const KEY = '9d1b7f0c-8e59-4b73-9f0b-5c3e0a1d2e44';
const names = bookingCookieNames();
const config = bookingConfigurations.en!;

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
  state.operations.set(OFFER_OPERATION, offerHandler);
  offerHandler.mockReset();
  offerHandler.mockImplementation(async () => offerResult());
});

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

function extraField(
  overrides: Partial<BookingPublicExtraField> = {}
): BookingPublicExtraField {
  return {
    name: FIELD,
    maxLength: 32,
    actions: ['offer'],
    parse: vi.fn((value: string) => value),
    ...overrides
  };
}

function offerFieldsWith(
  extra: readonly (readonly [string, string])[] = [[FIELD, 'card']],
  locale = 'en'
) {
  return [...offerFields(locale), ...extra];
}

async function submitOffer(
  page: ReturnType<typeof bookingPublicPage>,
  options: {
    readonly fields?: readonly (readonly [string, string])[];
    readonly locale?: string;
    readonly key?: string;
  } = {}
) {
  const locale = options.locale ?? 'en';
  const csrf = bookingCsrfToken();
  const { event, written, headers } = routeEvent(
    postRequest(`/${locale}/booking?/offer`, {
      body: offerBody(options.fields ?? offerFieldsWith(undefined, locale), {
        csrfToken: csrf,
        idempotencyKey: options.key ?? randomUUID()
      }),
      cookie: cookieHeader({ [names.csrf]: csrf })
    }),
    { locale }
  );
  const result = await outcome(() => page.actions.offer!(event));
  return { result, written, headers };
}

function failure(result: RouteOutcome, status: number) {
  if (result.kind !== 'failure')
    throw new Error(`Expected a failure, got ${JSON.stringify(result)}.`);
  expect(result.status).toBe(status);
  return result.data;
}

const rejected = { success: false, formError: 'rejected' };

describe('Booking page: extraFields', () => {
  it('refuses a field submitted twice and keeps the presentation', async () => {
    const parse = vi.fn((value: string) => value);
    const page = bookingPublicPage({
      extraFields: [extraField({ parse })]
    });
    const { result, written } = await submitOffer(page, {
      fields: offerFieldsWith([
        [FIELD, 'card'],
        [FIELD, 'card']
      ])
    });
    expect(failure(result, 400)).toMatchObject({
      ...rejected,
      values: {
        arrival: '2027-07-01',
        departure: '2027-07-05',
        adults: '2',
        children: '0',
        pets: '0'
      },
      termsAcknowledged: false
    });
    expect(parse).not.toHaveBeenCalled();
    expect(offerHandler).not.toHaveBeenCalled();
    expect(written).toEqual([]);
  });

  it('refuses a declared field that was not submitted', async () => {
    const page = bookingPublicPage({ extraFields: [extraField()] });
    const { result } = await submitOffer(page, {
      fields: offerFields('en')
    });
    expect(failure(result, 400)).toMatchObject(rejected);
    expect(offerHandler).not.toHaveBeenCalled();
  });

  it('refuses a request its parse refuses, with the presentation', async () => {
    const page = bookingPublicPage({
      extraFields: [extraField({ parse: () => undefined })]
    });
    const { result } = await submitOffer(page);
    expect(failure(result, 400)).toMatchObject({
      ...rejected,
      values: { arrival: '2027-07-01', departure: '2027-07-05' }
    });
    expect(offerHandler).not.toHaveBeenCalled();
  });

  it('answers a transient failure with the retry key when parse rejects, and retries', async () => {
    const parse = vi
      .fn<(value: string) => Promise<string>>()
      .mockRejectedValueOnce(new Error('site lookup down'))
      .mockResolvedValue('card');
    const page = bookingPublicPage({ extraFields: [extraField({ parse })] });
    const first = await submitOffer(page, { key: KEY });
    expect(failure(first.result, 503)).toMatchObject({
      success: false,
      formError: 'temporary',
      retryIdempotencyKey: KEY
    });
    expect(first.written).toEqual([]);
    expect(claimStatuses()).toEqual(['retryable']);
    expect(offerHandler).not.toHaveBeenCalled();

    // The same submission under the same key is processed again.
    const second = await submitOffer(page, { key: KEY });
    expect(second.result).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/booking'
    });
    expect(parse).toHaveBeenCalledTimes(2);
  });

  it('stores a declared name as an own property of the parsed record', async () => {
    const accepted = await readBookingPublicExtraFields(
      [{ name: '__proto__', value: 'submitted' }],
      [extraField({ name: '__proto__', parse: () => 'parsed' })],
      { event: {} as never, runtime: {} as never, locale: 'en' }
    );
    expect(accepted).toBeDefined();
    expect(Object.hasOwn(accepted!.values, '__proto__')).toBe(true);
    expect(accepted!.values['__proto__']).toBe('parsed');
    expect(accepted!.entries).toEqual([]);
  });

  it('strips the field from the locale match and from the operation', async () => {
    const page = bookingPublicPage({ extraFields: [extraField()] });
    const { result } = await submitOffer(page);
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/booking'
    });
    expect(offerHandler).toHaveBeenCalledOnce();
    expect(offerHandler.mock.calls[0]![0]).toEqual({
      entries: offerFields('en').map(([name, value]) => ({ name, value }))
    });
  });

  it('handles the field before it matches the route locale', async () => {
    const parse = vi.fn((value: string) => value);
    const page = bookingPublicPage({ extraFields: [extraField({ parse })] });
    const { result } = await submitOffer(page, {
      fields: offerFieldsWith([[FIELD, 'card']], 'pl')
    });
    // The field is read and stripped first, so its parse has run when the
    // mismatched hidden locale refuses the request.
    expect(parse).toHaveBeenCalledOnce();
    expect(failure(result, 400)).toMatchObject(rejected);
    expect(offerHandler).not.toHaveBeenCalled();
  });

  it('discloses the field in a 422 and keeps its value', async () => {
    offerHandler.mockResolvedValueOnce({
      ok: false,
      fields: { [FIELD]: 'required' }
    });
    const page = bookingPublicPage({ extraFields: [extraField()] });
    const { result } = await submitOffer(page);
    expect(failure(result, 422)).toMatchObject({
      fieldErrors: { [FIELD]: 'required' },
      values: { [FIELD]: 'card' }
    });
  });

  it('does not disclose a 422 that names only another field', async () => {
    offerHandler.mockResolvedValueOnce({
      ok: false,
      fields: { unexpected_field: 'required' }
    });
    const page = bookingPublicPage({ extraFields: [extraField()] });
    const { result } = await submitOffer(page);
    expect(failure(result, 400)).toMatchObject(rejected);
    expect(failure(result, 400)).not.toHaveProperty('fieldErrors');
  });

  it('keeps the field’s value only within maxLength', async () => {
    offerHandler.mockResolvedValue({
      ok: false,
      fields: { arrival: 'required' }
    });
    const page = bookingPublicPage({
      extraFields: [extraField({ maxLength: 4 })]
    });
    const kept = failure(
      (await submitOffer(page, { fields: offerFieldsWith([[FIELD, 'card']]) }))
        .result,
      422
    );
    expect(kept.values).toMatchObject({ [FIELD]: 'card' });
    const dropped = failure(
      (
        await submitOffer(page, {
          fields: offerFieldsWith([[FIELD, 'card!']])
        })
      ).result,
      422
    );
    expect(dropped.values).not.toHaveProperty(FIELD);
  });

  it('awaits an async parse and gives it the event, runtime and locale', async () => {
    const seen: unknown[] = [];
    const page = bookingPublicPage({
      extraFields: [
        extraField({
          parse: async (value, context) => {
            seen.push({ value, context });
            await Promise.resolve();
            return value === 'refuse' ? undefined : value;
          }
        })
      ]
    });
    const refused = await submitOffer(page, {
      fields: offerFieldsWith([[FIELD, 'refuse']])
    });
    expect(failure(refused.result, 400)).toMatchObject(rejected);
    const parsed = seen[0] as {
      value: string;
      context: {
        event: { params: Record<string, string> };
        runtime: { configuration: unknown };
        locale: string;
      };
    };
    expect(parsed.value).toBe('refuse');
    expect(parsed.context.locale).toBe('en');
    expect(parsed.context.event.params.locale).toBe('en');
    expect(parsed.context.runtime.configuration).toBe(config);
    const accepted = await submitOffer(page);
    expect(accepted.result.kind).toBe('redirect');
  });

  it('consumes the field only on the actions it names', async () => {
    const parse = vi.fn((value: string) => value);
    const page = bookingPublicPage({
      extraFields: [
        extraField({ name: FIELD, actions: ['prepare-payment-details'], parse })
      ]
    });
    const { result } = await submitOffer(page);
    expect(result.kind).toBe('redirect');
    expect(parse).not.toHaveBeenCalled();
    expect(offerHandler.mock.calls[0]![0]).toMatchObject({
      entries: [...offerFields('en'), [FIELD, 'card']].map(([name, value]) => ({
        name,
        value
      }))
    });
  });

  it.each([
    ['a name Booking uses', () => [extraField({ name: 'locale' })]],
    ['a transport field', () => [extraField({ name: 'booking_csrf_token' })]],
    [
      'a legal field prefix',
      () => [extraField({ name: 'legal.terms.evidence' })]
    ],
    ['the record prototype', () => [extraField({ name: '__proto__' })]],
    ['the record constructor', () => [extraField({ name: 'constructor' })]],
    [
      'the record prototype property',
      () => [extraField({ name: 'prototype' })]
    ],
    ['the same name twice', () => [extraField(), extraField()]],
    ['a zero bound', () => [extraField({ maxLength: 0 })]]
  ])('throws when the factory is created with %s', (_name, fields) => {
    expect(() => bookingPublicPage({ extraFields: fields() })).toThrowError(
      TypeError
    );
  });

  it('changes nothing when the site declares no extra fields', async () => {
    const page = bookingPublicPage();
    const { result } = await submitOffer(page, { fields: offerFields('en') });
    expect(result.kind).toBe('redirect');
    expect(offerHandler.mock.calls[0]![0]).toEqual({
      entries: offerFields('en').map(([name, value]) => ({ name, value }))
    });
  });
});
