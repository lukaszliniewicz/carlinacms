import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID } from '@carlinacms/module-booking/public';
import { createBookingPublicReservationPaymentHandoffProof } from '@carlinacms/module-booking/server/public-reservation-resume';
import {
  createBookingPaymentPage,
  createBookingPaymentStart
} from '@carlinacms/module-booking/server/public-routes';
import * as site from '../support/recipe-routes/site';
import {
  claimStatuses,
  failClaimWrites,
  failGuardPortCreation,
  rateLimit,
  resetGuardPorts
} from '../support/recipe-routes/guard-ports';
import {
  bookingCookieNames,
  bookingCsrfToken,
  bookingFormBody,
  bookingResumeToken,
  cookieHeader,
  getRequest,
  outcome,
  postRequest,
  routeEvent
} from '../support/recipe-routes/requests';
import {
  bookingOk,
  carrier,
  resetRecipeRouteState,
  review,
  type RecipeRouteState
} from '../support/recipe-routes/state';
import { BOOKING_TRANSIENT } from '../support/recipe-routes/transient';

vi.mock('@carlinacms/sveltekit/server/locale', async (original) =>
  (await import('../support/recipe-routes/mocks')).locale(original)
);
vi.mock(
  '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).infrastructure(original)
);
vi.mock(
  '@carlinacms/module-booking/server/public-payment-coordinator',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).paymentCoordinator(
      original
    )
);

const CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_route';
const CLAIM_COOKIE = 'carlinacms_booking_payment_claim';
const CLAIM_KEY = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const PAGE = '/en/booking/payment';

const names = bookingCookieNames();
const resume = bookingResumeToken();
const csrf = bookingCsrfToken();

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
});

type StartOptions = Parameters<typeof createBookingPaymentStart>[0];

function startRoute(overrides: Partial<StartOptions> = {}) {
  return createBookingPaymentStart({
    composition: site.siteComposition as never,
    contribution: site.booking as never,
    database: site.getSiteDatabase,
    operationRegistry: site.getOperationRegistry as never,
    ...overrides
  });
}

interface Submission {
  readonly locale?: string;
  readonly body?: string;
  readonly cookies?: Record<string, string>;
  readonly origin?: string;
  readonly fetchSite?: string;
  readonly fetchMode?: string;
}

/** A submission as a browser makes it when a guest presses the button. */
async function submit(
  options: Submission = {},
  route: ReturnType<typeof startRoute> = startRoute(),
  written: { name: string; value: string }[] = []
): Promise<Response> {
  const locale = options.locale ?? 'en';
  const request = postRequest(`/${locale}/booking/payment/start`, {
    body: options.body ?? bookingFormBody({ csrfToken: csrf }),
    cookie: cookieHeader(
      options.cookies ?? {
        [names.resume]: resume.token,
        [names.csrf]: csrf
      }
    ),
    headers: { 'sec-fetch-mode': options.fetchMode ?? 'navigate' },
    ...(options.origin ? { origin: options.origin } : {}),
    ...(options.fetchSite ? { secFetchSite: options.fetchSite } : {})
  });
  const prepared = routeEvent(request, { locale });
  const result = await outcome(() => route(prepared.event as never));
  written.push(...prepared.written);
  if (result.kind === 'response') return result.response;
  if (result.kind === 'redirect')
    return new Response(null, {
      status: result.status,
      headers: { location: result.location }
    });
  throw new Error(`Expected a response, got ${result.kind}.`);
}

function awaitCarrier(value = carrier()) {
  state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue({
    status: { state: 'awaiting-payment' },
    carrier: value
  });
  return value;
}

function useHandler(
  answer: () => Promise<unknown> = async () => ({
    ok: true,
    data: {
      code: 'payment_ready',
      durableHandoffProof:
        createBookingPublicReservationPaymentHandoffProof(carrier())
    }
  })
) {
  const handler = vi.fn(answer);
  state.operations.set(
    BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
    handler
  );
  return handler;
}

/** The recovery check answers false first, the completion check true. */
function proveHandoffAfterHandler() {
  state.paymentRepository.verifyPublicPaymentResumeHandoff
    .mockResolvedValueOnce(false)
    .mockResolvedValue(true);
}

/** A started payment whose provider answers `kind`. */
function reachCollection(kind: 'retry' | 'rejected' | 'bank-transfer') {
  awaitCarrier();
  useHandler();
  proveHandoffAfterHandler();
  state.coordinator.collect.mockResolvedValue({ kind });
}

const extraField = (parse: (value: string) => Promise<string | undefined>) => ({
  name: 'payment_method',
  maxLength: 32,
  actions: ['prepare-payment-details'] as const,
  parse
});

const withMethod = () =>
  bookingFormBody({
    csrfToken: csrf,
    fields: [['payment_method', 'bank']]
  });

function expectBack(response: Response, location: string) {
  expect(response.status).toBe(303);
  // The exact string: a closed code and nothing that identifies anyone.
  expect(response.headers.get('location')).toBe(location);
}

type Branch = readonly [
  string,
  'retry' | 'released' | 'pending' | 'refused',
  () => Promise<Response>
];

const branches: readonly Branch[] = [
  [
    'the locale lookup fails',
    'retry',
    () => {
      state.localeFailure = new Error('settings unavailable');
      return submit();
    }
  ],
  [
    'the composition services throw',
    'retry',
    () => {
      state.servicesFailure = new Error('down');
      return submit();
    }
  ],
  [
    'the payment steps are not composed',
    'retry',
    () => {
      state.withPayment = false;
      return submit();
    }
  ],
  [
    'the site database fails',
    'retry',
    () => {
      awaitCarrier();
      state.databaseFailure = new Error('down');
      return submit();
    }
  ],
  [
    'the guard ports cannot be created',
    'retry',
    () => {
      awaitCarrier();
      failGuardPortCreation();
      return submit();
    }
  ],
  [
    'the payment repository throws',
    'retry',
    () => {
      state.paymentRepository.resolvePublicPaymentResumeToken.mockRejectedValue(
        new Error('down')
      );
      return submit();
    }
  ],
  ['no booking session is left', 'refused', () => submit({ cookies: {} })],
  [
    'the form token is stale',
    'retry',
    () => {
      awaitCarrier();
      return submit({
        body: bookingFormBody({ csrfToken: bookingCsrfToken() })
      });
    }
  ],
  [
    'the guest is rate limited',
    'retry',
    () => {
      awaitCarrier();
      rateLimit(BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID, 23);
      return submit();
    }
  ],
  [
    'the guard refuses the form',
    'retry',
    () => {
      awaitCarrier();
      return submit({
        body: bookingFormBody({ csrfToken: csrf, honeypot: 'bot' })
      });
    }
  ],
  [
    'the form carries an undeclared entry',
    'refused',
    () => {
      awaitCarrier();
      return submit({ body: withMethod() });
    }
  ],
  [
    'the recovery check throws',
    'released',
    () => {
      awaitCarrier();
      state.paymentRepository.verifyPublicPaymentResumeHandoff.mockRejectedValue(
        new Error('down')
      );
      return submit();
    }
  ],
  [
    'a site parser throws',
    'released',
    () => {
      awaitCarrier();
      return submit(
        { body: withMethod() },
        startRoute({
          extraFields: [
            extraField(async () => {
              throw new Error('site lookup down');
            })
          ]
        })
      );
    }
  ],
  [
    'a site parser refuses the value',
    'refused',
    () => {
      awaitCarrier();
      return submit(
        { body: withMethod() },
        startRoute({ extraFields: [extraField(async () => undefined)] })
      );
    }
  ],
  [
    'the site collection choice throws',
    'released',
    () => {
      awaitCarrier();
      return submit(
        {},
        startRoute({
          collectionFor: async () => {
            throw new Error('site collection lookup down');
          }
        })
      );
    }
  ],
  [
    'the site chooses no collection',
    'refused',
    () => {
      awaitCarrier();
      return submit({}, startRoute({ collectionFor: async () => null }));
    }
  ],
  [
    'the operation fails for now',
    'released',
    () => {
      awaitCarrier();
      useHandler(async () => {
        throw BOOKING_TRANSIENT;
      });
      return submit();
    }
  ],
  [
    'the operation throws anything else',
    'refused',
    () => {
      awaitCarrier();
      useHandler(async () => {
        throw new Error('boom');
      });
      return submit();
    }
  ],
  [
    'the operation answers a failure',
    'refused',
    () => {
      awaitCarrier();
      useHandler(async () => ({ ok: false }));
      return submit();
    }
  ],
  [
    'the durable handoff cannot be verified',
    'retry',
    () => {
      awaitCarrier();
      useHandler();
      return submit();
    }
  ],
  [
    'the provider cannot be reached',
    'retry',
    () => {
      reachCollection('retry');
      return submit();
    }
  ],
  [
    'the provider rejects the collection',
    'refused',
    () => {
      reachCollection('rejected');
      return submit();
    }
  ]
];

describe('payment start refusing a browser form post', () => {
  it.each(branches)(
    'goes back to the page when %s, with notice=%s',
    async (_label, notice, fail) => {
      const response = await fail();
      expectBack(response, `${PAGE}?notice=${notice}`);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).toBe('');
    }
  );

  it('keeps the guest language in the page it goes back to', async () => {
    state.localeFailure = new Error('settings unavailable');
    expectBack(
      await submit({ locale: 'pl' }),
      '/pl/booking/payment?notice=retry'
    );
  });

  it.each([
    ['before a payment exists', () => preparedResume()],
    ['while the obligation is being bound', () => paymentIn('processing')]
  ])(
    'says a submission still being processed is pending %s',
    async (_label, arrange) => {
      arrange();
      let finish = () => {};
      const handler = useHandler(
        () =>
          new Promise((resolve) => {
            finish = () => resolve({ ok: false });
          })
      );
      const first = submit();
      await vi.waitFor(() => expect(handler).toHaveBeenCalledOnce());
      expectBack(await submit(), `${PAGE}?notice=pending`);
      expect(state.coordinator.collect).not.toHaveBeenCalled();
      finish();
      await first;
    }
  );

  it('recovers an earlier commit when the check fails once', async () => {
    awaitCarrier();
    const handler = useHandler();
    state.paymentRepository.verifyPublicPaymentResumeHandoff
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(true);
    expectBack(await submit(), `${PAGE}?notice=released`);
    expect(claimStatuses()).toEqual(['retryable']);
    expectBack(await submit(), CHECKOUT_URL);
    expect(handler).not.toHaveBeenCalled();
    expect(claimStatuses()).toEqual(['completed']);
    const [failed, recovered] =
      state.paymentRepository.verifyPublicPaymentResumeHandoff.mock.calls;
    expect(recovered).toEqual(failed);
  });

  it('reaches a committed payment whose claim could not be completed', async () => {
    preparedResume();
    const handler = useHandler();
    proveHandoffAfterHandler();
    failClaimWrites();
    expectBack(await submit(), `${PAGE}?notice=retry`);
    failClaimWrites(false);
    paymentIn('awaiting-payment');
    expect(claimStatuses()).toEqual(['claimed']);
    expectBack(await submit(), CHECKOUT_URL);
    expect(handler).toHaveBeenCalledOnce();
    expect(state.coordinator.collect).toHaveBeenCalledOnce();
  });

  it('asks for a new key when the claim could not be released', async () => {
    awaitCarrier();
    useHandler();
    state.paymentRepository.verifyPublicPaymentResumeHandoff.mockRejectedValue(
      new Error('down')
    );
    failClaimWrites();
    expectBack(await submit(), `${PAGE}?notice=retry`);
    expect(claimStatuses()).toEqual(['claimed']);
  });

  it('refuses a changed submission under a used key', async () => {
    awaitCarrier();
    useHandler(async () => ({ ok: false }));
    const route = startRoute({
      extraFields: [extraField(async (value) => value)]
    });
    await submit({ body: withMethod() }, route);
    const changed = bookingFormBody({
      csrfToken: csrf,
      fields: [['payment_method', 'card']]
    });
    expectBack(
      await submit({ body: changed }, route),
      `${PAGE}?notice=refused`
    );
  });

  it('hands a released claim key back to the form', async () => {
    awaitCarrier();
    useHandler(async () => {
      throw BOOKING_TRANSIENT;
    });
    const key = '5f0c1a52-6a0e-4f7e-9a53-0a9f7f1f2b11';
    const written: { name: string; value: string }[] = [];
    await submit(
      { body: bookingFormBody({ csrfToken: csrf, idempotencyKey: key }) },
      startRoute(),
      written
    );
    expect(written).toEqual([
      expect.objectContaining({ name: CLAIM_COOKIE, value: key })
    ]);
  });

  it('writes no claim cookie when nothing was released', async () => {
    reachCollection('rejected');
    const written: { name: string; value: string }[] = [];
    await submit({}, startRoute(), written);
    expect(written.map((cookie) => cookie.name)).not.toContain(CLAIM_COOKIE);
  });

  it('keeps refusing a replayed refusal', async () => {
    awaitCarrier();
    const handler = useHandler(async () => ({ ok: false }));
    await submit();
    expectBack(await submit(), `${PAGE}?notice=refused`);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('sends a bank transfer to the page without a notice', async () => {
    reachCollection('bank-transfer');
    expectBack(await submit(), PAGE);
  });

  it('reaches the same payment attempt when the guest submits again', async () => {
    awaitCarrier();
    const handler = useHandler();
    proveHandoffAfterHandler();
    state.coordinator.collect.mockResolvedValueOnce({ kind: 'retry' });
    expectBack(await submit(), `${PAGE}?notice=retry`);
    expectBack(await submit(), CHECKOUT_URL);
    expect(handler).toHaveBeenCalledOnce();
    expect(claimStatuses()).toEqual(['completed']);
    expect(state.coordinator.collect).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a script request', { fetchMode: 'cors' }, 503],
    ['a cross-site post', { fetchSite: 'cross-site' }, 503]
  ] as const)('keeps the status for %s', async (_label, headers, status) => {
    reachCollection('retry');
    state.localeFailure = new Error('settings unavailable');
    const response = await submit(headers);
    expect(response.status).toBe(status);
    expect(response.headers.has('location')).toBe(false);
  });

  it('keeps 403 for a post from another origin', async () => {
    awaitCarrier();
    const response = await submit({
      origin: 'https://evil.example',
      fetchSite: 'cross-site'
    });
    expect(response.status).toBe(403);
  });

  it('keeps 404 for a locale the site does not install', async () => {
    expect((await submit({ locale: 'de' })).status).toBe(404);
  });
});

async function loadPage(
  query: string,
  cookies: Record<string, string> = {
    [names.resume]: resume.token,
    [CLAIM_COOKIE]: CLAIM_KEY
  },
  overrides: Partial<Parameters<typeof createBookingPaymentPage>[0]> = {}
) {
  const route = createBookingPaymentPage({
    composition: site.siteComposition as never,
    contribution: site.booking as never,
    database: site.getSiteDatabase,
    operationRegistry: site.getOperationRegistry as never,
    presentation: (_locale: string, status: string) => status,
    ...overrides
  });
  const prepared = routeEvent(
    getRequest(`${PAGE}${query}`, { cookie: cookieHeader(cookies) }),
    { locale: 'en' }
  );
  const result = await outcome(() => route(prepared.event as never));
  return {
    result,
    written: prepared.written,
    data:
      result.kind === 'data'
        ? (result.data as Record<string, unknown>)
        : undefined
  };
}

function paymentIn(status: string, extra: Record<string, unknown> = {}) {
  state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue({
    status: { state: status },
    carrier: carrier(),
    ...extra
  });
}

function preparedResume() {
  state.resume.resolvePublicReservationResume.mockResolvedValue(
    bookingOk({
      review: review('begin-payment'),
      preparation: { state: 'prepared' },
      carrier: carrier()
    })
  );
}

describe('payment page notice', () => {
  it.each(['retry', 'pending', 'refused'])(
    'passes notice=%s on beside the form',
    async (notice) => {
      paymentIn('awaiting-payment');
      const { data } = await loadPage(`?notice=${notice}`);
      expect(data).toMatchObject({
        notice,
        action: '/en/booking/payment/start',
        idempotencyKey: CLAIM_KEY
      });
    }
  );

  it.each(['', '?notice=', '?notice=paid', '?notice=ended', '?notice=RETRY'])(
    'ignores %s',
    async (query) => {
      paymentIn('awaiting-payment');
      expect((await loadPage(query)).data).toMatchObject({ notice: null });
    }
  );

  it('keeps the notice while the obligation is being bound', async () => {
    paymentIn('processing');
    expect((await loadPage('?notice=retry')).data).toMatchObject({
      notice: 'retry',
      action: null
    });
  });

  it.each(['confirmed', 'expired', 'needs-assistance'])(
    'drops the notice from a %s payment',
    async (status) => {
      paymentIn(status);
      expect((await loadPage('?notice=retry')).data).toMatchObject({
        notice: null,
        action: null
      });
    }
  );

  it('drops the notice when the claim key is gone', async () => {
    paymentIn('awaiting-payment');
    const { data } = await loadPage('?notice=retry', {
      [names.resume]: resume.token
    });
    expect(data).toMatchObject({ notice: null, action: null });
  });

  it('hands the notice to a site collection view', async () => {
    paymentIn('awaiting-payment');
    const { data } = await loadPage('?notice=refused', undefined, {
      siteCollectionView: async () => ({ bank: true })
    });
    expect(data).toMatchObject({ notice: 'refused', bank: true });
  });

  it('reads a released claim as a retry and keeps its key', async () => {
    preparedResume();
    const { data, written } = await loadPage('?notice=released');
    expect(data).toMatchObject({ notice: 'retry', idempotencyKey: CLAIM_KEY });
    expect(written.at(-1)).toMatchObject({
      name: CLAIM_COOKIE,
      value: CLAIM_KEY
    });
  });

  it('mints a key for a released notice without a usable claim', async () => {
    preparedResume();
    const { data } = await loadPage('?notice=released', {
      [names.resume]: resume.token,
      [CLAIM_COOKIE]: 'not-a-uuid'
    });
    expect(data?.idempotencyKey).not.toBe('not-a-uuid');
  });

  it('offers no form while a submission is pending before a payment', async () => {
    preparedResume();
    const { data, written } = await loadPage('?notice=pending');
    expect(data).toMatchObject({
      notice: 'pending',
      action: null,
      csrfToken: null,
      idempotencyKey: null
    });
    expect(written).toEqual([]);
  });

  it('passes the notice on before a payment exists', async () => {
    preparedResume();
    const { data } = await loadPage('?notice=retry');
    expect(data).toMatchObject({
      notice: 'retry',
      action: '/en/booking/payment/start'
    });
    expect(data?.idempotencyKey).not.toBe(CLAIM_KEY);
  });

  it.each([
    ['there is no session cookie', {}],
    ['the session resolves to nothing', { [names.resume]: resume.token }]
  ])('says the step has ended when %s', async (_label, cookies) => {
    const { data, written } = await loadPage('?notice=refused', cookies);
    expect(data).toMatchObject({
      notice: 'ended',
      action: null,
      csrfToken: null,
      idempotencyKey: null,
      paymentPresentation: 'needs-assistance'
    });
    expect(written).toEqual([]);
  });

  it('does not call the step ended when the lookup fails for now', async () => {
    state.resume.resolvePublicReservationResume.mockResolvedValue({
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Unavailable.'
    });
    const { result } = await loadPage('?notice=retry');
    expect(result).toMatchObject({ kind: 'error', status: 503 });
  });

  it.each(['', '?notice=unknown'])(
    'stays a 404 without a known notice (%s)',
    async (query) => {
      const { result } = await loadPage(query, {});
      expect(result).toMatchObject({ kind: 'error', status: 404 });
    }
  );
});
