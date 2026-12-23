import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
} from '@carlinacms/module-booking/public';
import { createBookingPublicReservationPaymentHandoffProof } from '@carlinacms/module-booking/server/public-reservation-resume';
import { paymentCollectionCapabilityV2 } from '@carlinacms/domain-contracts';
import {
  guardPortOptions,
  rateLimit,
  failGuardPortCreation,
  resetGuardPorts,
  storedClaims,
  claimStatuses
} from '../support/recipe-routes/guard-ports';
import { importProfileModule } from '../support/recipe-routes/profile';
import {
  bookingConfigurations,
  bookingOk,
  carrier,
  resetRecipeRouteState,
  UNAVAILABLE,
  review,
  type RecipeRouteState
} from '../support/recipe-routes/state';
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
import { BOOKING_TRANSIENT } from '../support/recipe-routes/transient';

vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/composition',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/selected-contributions',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/site-database',
  () => import('../support/recipe-routes/site')
);
vi.mock(
  '../../packages/cms-cli/template/site/src/lib/site/server/operations',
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

interface PaymentPageRoute {
  load(event: unknown): Promise<unknown>;
}
interface PaymentStartRoute {
  POST(event: unknown): Promise<Response>;
}
type Presentation = (
  locale: string,
  status: string
) => { title: string; body: string };

const page = await importProfileModule<PaymentPageRoute>(
  'src/routes/[locale]/booking/payment/+page.server.ts'
);
const start = await importProfileModule<PaymentStartRoute>(
  'src/routes/[locale]/booking/payment/start/+server.ts'
);
const { bookingPaymentPresentation, bookingPaymentNotice } =
  await importProfileModule<{
    bookingPaymentPresentation: Presentation;
    bookingPaymentNotice: (
      locale: string,
      notice: string,
      payable: boolean
    ) => { title: string | null; body: string };
  }>('src/lib/site/booking-payment-presentation.ts');

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
});

const names = bookingCookieNames();
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const CLAIM_COOKIE = 'carlinacms_booking_payment_claim';
const CLAIM_KEY = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_route';
const NO_STORE_HEADERS = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow'
};
const awaitingPayment = (extra: Record<string, unknown> = {}) => ({
  status: { state: 'awaiting-payment' },
  carrier: carrier(),
  ...extra
});

function resumeCookie(correlationId?: string) {
  const resume = bookingResumeToken(correlationId);
  return { resume, header: { [names.resume]: resume.token } };
}

function pageEvent(
  locale: string,
  cookies: Record<string, string> = {},
  path = `/${locale}/booking/payment`
) {
  return routeEvent(getRequest(path, { cookie: cookieHeader(cookies) }), {
    locale
  });
}

async function load(locale: string, cookies: Record<string, string> = {}) {
  const prepared = pageEvent(locale, cookies);
  const result = await outcome(() => page.load(prepared.event));
  return { result, written: prepared.written, headers: prepared.headers };
}

describe('payment page load', () => {
  it('sets no-store and noindex headers before anything else', async () => {
    const { headers } = await load('en');
    expect(headers).toEqual(NO_STORE_HEADERS);
  });

  it.each([
    ['a malformed locale', 'EN!'],
    ['a locale the site does not install', 'de']
  ])('answers 404 for %s', async (_label, locale) => {
    const { result, headers } = await load(locale);
    expect(result).toEqual({
      kind: 'error',
      status: 404,
      message: 'Not found.'
    });
    expect(headers).toEqual(NO_STORE_HEADERS);
    expect(state.runtimeLocales).toEqual([]);
  });

  it('answers 503 when the locale lookup fails', async () => {
    state.localeFailure = new Error('settings unavailable');
    const { result } = await load('en');
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Payment is temporarily unavailable.'
    });
  });

  it('uses the base runtime, not a locale runtime', async () => {
    await load('en');
    expect(state.runtimeLocales).toEqual([undefined]);
  });

  describe('without a resolvable payment resume token', () => {
    it.each([
      ['no cookie', {}],
      ['a malformed cookie', { [names.resume]: 'not-a-token' }]
    ])('answers 404 for %s', async (_label, cookies) => {
      const { result, written } = await load('en', cookies);
      expect(result).toEqual({
        kind: 'error',
        status: 404,
        message: 'Not found.'
      });
      expect(
        state.paymentRepository.resolvePublicPaymentResumeToken
      ).not.toHaveBeenCalled();
      expect(written).toEqual([]);
    });

    it('answers 404 when neither payment nor resume resolves the token', async () => {
      const { header } = resumeCookie();
      const { result, written } = await load('en', header);
      expect(result).toEqual({
        kind: 'error',
        status: 404,
        message: 'Not found.'
      });
      expect(
        state.paymentRepository.resolvePublicPaymentResumeToken
      ).toHaveBeenCalledOnce();
      expect(
        state.resume.resolvePublicReservationResume
      ).toHaveBeenCalledOnce();
      expect(written).toEqual([]);
    });

    it('asks the repository with the protected token and the locale', async () => {
      const { header, resume } = resumeCookie();
      await load('pl', header);
      expect(
        state.paymentRepository.resolvePublicPaymentResumeToken
      ).toHaveBeenCalledWith(resume.protected, 'pl');
    });
  });

  describe('with a payment awaiting payment', () => {
    it('offers the payment form for a valid claim cookie', async () => {
      const { header } = resumeCookie();
      state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue(
        awaitingPayment()
      );
      const { result, written } = await load('en', {
        ...header,
        [CLAIM_COOKIE]: CLAIM_KEY
      });
      expect(result.kind).toBe('data');
      const data = (result as { data: Record<string, unknown> }).data;
      expect(data).toMatchObject({
        locale: 'en',
        action: '/en/booking/payment/start',
        idempotencyKey: CLAIM_KEY,
        paymentPresentation: bookingPaymentPresentation(
          'en',
          'awaiting-payment'
        )
      });
      expect(typeof data.csrfToken).toBe('string');
      expect(data.abuseChallengeUrl).toEqual(expect.any(String));
      expect(data.abuseFallbackHref).toBe('/en/contact');
      expect(written).toEqual([
        expect.objectContaining({
          name: names.csrf,
          value: data.csrfToken
        })
      ]);
      expect(
        bookingConfigurations.en!.publicCsrfProtector.validate(
          written[0]!.value,
          data.csrfToken as string
        )
      ).toBe(true);
    });

    it('localises the form action and the copy for Polish', async () => {
      const { header } = resumeCookie();
      state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue(
        awaitingPayment()
      );
      const { result } = await load('pl', {
        ...header,
        [CLAIM_COOKIE]: CLAIM_KEY
      });
      expect((result as { data: unknown }).data).toMatchObject({
        action: '/pl/booking/payment/start',
        paymentPresentation: bookingPaymentPresentation(
          'pl',
          'awaiting-payment'
        )
      });
    });

    it.each([
      ['no claim cookie', {}],
      [
        'a claim cookie that is not a UUID v4',
        { [CLAIM_COOKIE]: 'not-a-uuid' }
      ],
      [
        'a claim cookie of another UUID version',
        { [CLAIM_COOKIE]: '7c9e6679-7425-10de-944b-e07fc1f90ae7' }
      ]
    ])(
      'asks for assistance with %s and writes no cookie',
      async (_label, claim) => {
        const { header } = resumeCookie();
        state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue(
          awaitingPayment()
        );
        const { result, written } = await load('en', { ...header, ...claim });
        expect(result.kind).toBe('data');
        expect((result as { data: unknown }).data).toMatchObject({
          locale: 'en',
          action: null,
          csrfToken: null,
          idempotencyKey: null,
          paymentPresentation: bookingPaymentPresentation(
            'en',
            'needs-assistance'
          )
        });
        expect(written).toEqual([]);
      }
    );

    it('asks for assistance when the payment carries no carrier', async () => {
      const { header } = resumeCookie();
      state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue(
        {
          status: { state: 'awaiting-payment' }
        }
      );
      const { result } = await load('en', {
        ...header,
        [CLAIM_COOKIE]: CLAIM_KEY
      });
      expect((result as { data: unknown }).data).toMatchObject({
        action: null,
        csrfToken: null,
        paymentPresentation: bookingPaymentPresentation(
          'en',
          'needs-assistance'
        )
      });
    });
  });

  it.each(['processing', 'confirmed', 'expired', 'needs-assistance'])(
    'shows the %s presentation without a form even with a valid claim cookie',
    async (status) => {
      const { header } = resumeCookie();
      state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue(
        {
          status: { state: status },
          carrier: carrier()
        }
      );
      const { result, written } = await load('en', {
        ...header,
        [CLAIM_COOKIE]: CLAIM_KEY
      });
      expect((result as { data: unknown }).data).toMatchObject({
        action: null,
        csrfToken: null,
        idempotencyKey: null,
        paymentPresentation: bookingPaymentPresentation('en', status)
      });
      expect(written).toEqual([]);
    }
  );

  describe('with no payment yet but a prepared resume', () => {
    const prepared = (
      nextAction: 'begin-payment' | 'confirm' = 'begin-payment'
    ) =>
      bookingOk({
        review: review(nextAction),
        preparation: { state: 'prepared' },
        carrier: carrier()
      });

    it('issues a csrf cookie and a new claim cookie, and shows the ready copy', async () => {
      const { header } = resumeCookie();
      state.resume.resolvePublicReservationResume.mockResolvedValue(prepared());
      const { result, written } = await load('en', header);
      const data = (result as { data: Record<string, unknown> }).data;
      expect(data).toMatchObject({
        locale: 'en',
        action: '/en/booking/payment/start',
        paymentPresentation: bookingPaymentPresentation('en', 'ready')
      });
      expect(data.idempotencyKey).toMatch(UUID_V4);
      expect(written.map((cookie) => cookie.name)).toEqual([
        names.csrf,
        CLAIM_COOKIE
      ]);
      expect(written[0]!.value).toBe(data.csrfToken);
      expect(written[1]).toEqual({
        name: CLAIM_COOKIE,
        value: data.idempotencyKey,
        options: {
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'lax',
          maxAge: 600
        }
      });
      expect(state.resume.resolvePublicReservationResume).toHaveBeenCalledWith(
        expect.anything(),
        'en'
      );
    });

    it('mints a different claim key on every load', async () => {
      const { header } = resumeCookie();
      state.resume.resolvePublicReservationResume.mockResolvedValue(prepared());
      const first = await load('en', header);
      const second = await load('en', header);
      expect(first.written[1]!.value).not.toBe(second.written[1]!.value);
    });

    it.each([
      [
        'another next action',
        bookingOk({
          review: review('confirm'),
          preparation: { state: 'prepared' },
          carrier: carrier()
        })
      ],
      [
        'a preparation that is not prepared',
        bookingOk({
          review: review('begin-payment'),
          preparation: { state: 'pending' },
          carrier: carrier()
        })
      ],
      [
        'no preparation',
        bookingOk({ review: review('begin-payment'), carrier: carrier() })
      ],
      [
        'no carrier',
        bookingOk({
          review: review('begin-payment'),
          preparation: { state: 'prepared' }
        })
      ],
      [
        'an unprojectable review',
        bookingOk({
          review: {},
          preparation: { state: 'prepared' },
          carrier: carrier()
        })
      ],
      [
        'a failed resolution',
        { ok: false, status: 404, code: 'not-found', message: 'Not found.' }
      ]
    ])('answers 404 for %s', async (_label, resolved) => {
      const { header } = resumeCookie();
      state.resume.resolvePublicReservationResume.mockResolvedValue(resolved);
      const { result, written } = await load('en', header);
      expect(result).toEqual({
        kind: 'error',
        status: 404,
        message: 'Not found.'
      });
      expect(written).toEqual([]);
    });
  });

  describe('when a service fails', () => {
    it('answers 503 and logs the configuration cause once when the composition services throw', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const { header } = resumeCookie();
        state.servicesFailure = new Error('down');
        const { result } = await load('en', header);
        expect(result).toEqual({
          kind: 'error',
          status: 503,
          message: 'Payment is temporarily unavailable.'
        });
        expect(logged).toHaveBeenCalledTimes(1);
        expect(logged.mock.calls[0]![0]).toBe(
          '[carlinacms.booking.public] configuration unavailable: down'
        );
      } finally {
        logged.mockRestore();
      }
    });

    it('answers 503, not 404, when the resume lookup is unavailable', async () => {
      const { header } = resumeCookie();
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        UNAVAILABLE
      );
      const { result, written } = await load('en', header);
      expect(result).toEqual({
        kind: 'error',
        status: 503,
        message: 'Payment is temporarily unavailable.'
      });
      expect(written).toEqual([]);
    });

    it.each([
      [
        'the payment repository throws',
        () => {
          state.paymentRepository.resolvePublicPaymentResumeToken.mockRejectedValue(
            new Error('down')
          );
        }
      ],
      [
        'the resume resolution throws',
        () => {
          state.resume.resolvePublicReservationResume.mockRejectedValue(
            new Error('down')
          );
        }
      ]
    ])('answers 503 when %s', async (_label, fail) => {
      const { header } = resumeCookie();
      fail();
      const { result } = await load('en', header);
      expect(result).toEqual({
        kind: 'error',
        status: 503,
        message: 'Payment is temporarily unavailable.'
      });
    });
  });
});

describe('payment notice copy', () => {
  it.each(['retry', 'pending', 'refused', 'ended'])(
    'has %s copy in both shipped languages',
    (notice) => {
      const english = bookingPaymentNotice('en', notice, false);
      const polish = bookingPaymentNotice('pl', notice, false);
      expect(english.body).toContain('did not charge you');
      expect(polish.body).not.toBe(english.body);
      expect(english.title === null).toBe(notice !== 'ended');
      expect(bookingPaymentNotice('de', notice, false)).toEqual(english);
    }
  );

  it('says the dates are held only where the form is offered', () => {
    expect(bookingPaymentNotice('en', 'retry', true).body).toContain(
      'Your dates stay held'
    );
    expect(bookingPaymentNotice('en', 'retry', false).body).not.toContain(
      'held'
    );
  });
});

describe('payment start action', () => {
  const resume = bookingResumeToken();
  const csrf = bookingCsrfToken();
  const handoffProofFor = (value = carrier()) =>
    createBookingPublicReservationPaymentHandoffProof(value);

  function post(
    options: {
      locale?: string;
      body?: string;
      cookies?: Record<string, string> | null;
      origin?: string | null;
      secFetchSite?: string | null;
      method?: string;
    } = {}
  ) {
    const locale = options.locale ?? 'en';
    const cookies =
      options.cookies === undefined
        ? { [names.resume]: resume.token, [names.csrf]: csrf }
        : (options.cookies ?? {});
    const request = postRequest(`/${locale}/booking/payment/start`, {
      body: options.body ?? bookingFormBody({ csrfToken: csrf }),
      cookie: cookieHeader(cookies),
      ...(options.origin === undefined ? {} : { origin: options.origin }),
      ...(options.secFetchSite === undefined
        ? {}
        : { secFetchSite: options.secFetchSite })
    });
    return routeEvent(request, { locale });
  }

  async function run(options: Parameters<typeof post>[0] = {}) {
    const prepared = post(options);
    const result = await outcome(() => start.POST(prepared.event));
    return { result, written: prepared.written };
  }

  async function response(options: Parameters<typeof post>[0] = {}) {
    const { result } = await run(options);
    if (result.kind !== 'response')
      throw new Error(`Expected a response, got ${result.kind}.`);
    return result.response;
  }

  function awaitCarrier(value = carrier()) {
    state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue({
      status: { state: 'awaiting-payment' },
      carrier: value
    });
    return value;
  }

  function useHandler(value = carrier()) {
    const handler = vi.fn(async (_input: unknown) => ({
      ok: true,
      data: {
        code: 'payment_ready',
        durableHandoffProof: handoffProofFor(value)
      }
    }));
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

  function expectNoStore(res: Response, status: number) {
    expect(res.status).toBe(status);
    expect(res.headers.get('cache-control')).toBe('no-store');
  }

  describe('locale and runtime', () => {
    it.each([
      ['a malformed locale', 'EN!'],
      ['a locale the site does not install', 'de']
    ])('answers 404 with no-store for %s', async (_label, locale) => {
      const res = await response({ locale });
      expectNoStore(res, 404);
      expect(state.runtimeLocales).toEqual([]);
    });

    it('answers 503 with no-store when the locale lookup fails', async () => {
      state.localeFailure = new Error('settings unavailable');
      expectNoStore(await response(), 503);
      expect(state.runtimeLocales).toEqual([]);
    });

    it.each([
      [
        'the runtime has no payment steps',
        () => {
          state.withPayment = false;
        }
      ],
      [
        'no hosted collection policy is selected',
        () => {
          (
            state.payment as { collectionSelection: unknown }
          ).collectionSelection = undefined;
        }
      ],
      [
        'the composition services throw',
        () => {
          state.servicesFailure = new Error('down');
        }
      ],
      [
        'the site database fails',
        () => {
          state.databaseFailure = new Error('down');
        }
      ],
      [
        'the guard ports cannot be created',
        () => {
          failGuardPortCreation();
        }
      ],
      [
        'the payment repository throws',
        () => {
          state.paymentRepository.resolvePublicPaymentResumeToken.mockRejectedValue(
            new Error('down')
          );
        }
      ]
    ])('answers 503 with no-store when %s', async (_label, fail) => {
      awaitCarrier();
      fail();
      expectNoStore(await response(), 503);
      expect(state.coordinator.collect).not.toHaveBeenCalled();
    });

    it('uses the base runtime', async () => {
      awaitCarrier();
      await run();
      expect(state.runtimeLocales).toEqual([undefined]);
    });
  });

  describe('current carrier', () => {
    it.each([
      ['no cookie', {}],
      [
        'a malformed cookie',
        { [names.resume]: 'not-a-token', [names.csrf]: csrf }
      ]
    ])('answers 400 with no-store for %s', async (_label, cookies) => {
      expectNoStore(await response({ cookies }), 400);
      expect(
        state.paymentRepository.resolvePublicPaymentResumeToken
      ).not.toHaveBeenCalled();
    });

    it('answers 400 when no repository or resume resolution yields a carrier', async () => {
      expectNoStore(await response(), 400);
      expect(
        state.paymentRepository.resolvePublicPaymentResumeToken
      ).toHaveBeenCalledWith(resume.protected, 'en');
      expect(
        state.resume.resolvePublicReservationResume
      ).toHaveBeenCalledOnce();
      expect(guardPortOptions).toEqual([]);
    });

    it('answers 503, not a refusal, when the resume lookup is unavailable', async () => {
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        UNAVAILABLE
      );
      expectNoStore(await response(), 503);
      expect(guardPortOptions).toEqual([]);
    });

    it('falls back to the resume resolution carrier when there is no payment', async () => {
      const resumed = carrier({ lockVersion: 4 });
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        bookingOk({ review: review('begin-payment'), carrier: resumed })
      );
      useHandler(resumed);
      proveHandoffAfterHandler();
      const { result } = await run();
      expect(result.kind).toBe('redirect');
      expect(state.coordinator.collect).toHaveBeenCalledWith(
        expect.objectContaining({ lockVersion: 5 }),
        state.collection
      );
    });

    it('prefers the payment carrier over the resume resolution', async () => {
      awaitCarrier(carrier({ lockVersion: 2 }));
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        bookingOk({ carrier: carrier({ lockVersion: 9 }) })
      );
      await run();
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
    });
  });

  describe('guard', () => {
    it('passes the payment policy to the guard ports', async () => {
      awaitCarrier();
      await run();
      expect(guardPortOptions).toHaveLength(1);
      expect(guardPortOptions[0]!.policies).toEqual({
        [BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID]: {
          windowSeconds: 60,
          maxRequests: 20,
          idempotencyTtlSeconds: 86_400,
          maxRetryAfterSeconds: 60
        }
      });
    });

    it('returns a cross-origin rejection as 403 with no-store', async () => {
      awaitCarrier();
      const res = await response({
        origin: 'https://evil.example',
        secFetchSite: 'cross-site'
      });
      expectNoStore(res, 403);
    });

    it('returns a csrf rejection as 403 with no-store', async () => {
      awaitCarrier();
      const res = await response({
        body: bookingFormBody({ csrfToken: bookingCsrfToken() })
      });
      expectNoStore(res, 403);
      expect(state.operations.size).toBe(0);
    });

    it('returns a missing csrf cookie as 403 with no-store', async () => {
      awaitCarrier();
      const res = await response({ cookies: { [names.resume]: resume.token } });
      expectNoStore(res, 403);
    });

    it('returns a rate limit as 429 with the limiter retry-after', async () => {
      awaitCarrier();
      rateLimit(BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID, 23);
      const res = await response();
      expectNoStore(res, 429);
      expect(res.headers.get('retry-after')).toBe('23');
    });

    it('rejects a body over 8192 bytes with 413', async () => {
      awaitCarrier();
      const res = await response({
        body:
          bookingFormBody({ csrfToken: csrf }) + `&padding=${'x'.repeat(8_200)}`
      });
      expectNoStore(res, 413);
    });

    it('rejects a filled honeypot with 400', async () => {
      awaitCarrier();
      const res = await response({
        body: bookingFormBody({ csrfToken: csrf, honeypot: 'bot' })
      });
      expectNoStore(res, 400);
      expect(state.coordinator.collect).not.toHaveBeenCalled();
    });
  });

  describe('form', () => {
    it('answers 422 with no-store when the domain form is not empty', async () => {
      awaitCarrier();
      useHandler();
      const res = await response({
        body: bookingFormBody({ csrfToken: csrf, fields: [['amount', '1']] })
      });
      expectNoStore(res, 422);
      expect(await res.json()).toMatchObject({
        error: { code: 'validation_failed' }
      });
      expect(
        state.operations.get(BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID)
      ).not.toHaveBeenCalled();
      expect(state.coordinator.collect).not.toHaveBeenCalled();
    });
  });

  describe('success', () => {
    it('invokes the payment operation, resets the resume cookie and redirects to Checkout', async () => {
      const original = awaitCarrier(carrier({ lockVersion: 3 }));
      const handler = useHandler(original);
      proveHandoffAfterHandler();
      const { result, written } = await run();
      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: CHECKOUT_URL
      });
      expect(handler).toHaveBeenCalledOnce();
      expect(handler.mock.calls[0]![0]).toEqual({
        entries: [],
        carrier: original,
        collection: state.payment.collectionSelection
      });
      expect(written).toEqual([
        {
          name: names.resume,
          value: resume.token,
          options: { ...bookingConfigurations.en!.publicResume.cookie }
        }
      ]);
      expect(state.resolvedCapabilities).toEqual([
        paymentCollectionCapabilityV2
      ]);
      expect(state.coordinator.collect).toHaveBeenCalledOnce();
      const [collected, collection] = state.coordinator.collect.mock.calls[0]!;
      expect(collected).toMatchObject({
        ...original,
        lockVersion: original.lockVersion + 1
      });
      expect(collection).toBe(state.collection);
      expect(
        state.paymentRepository.verifyPublicPaymentResumeHandoff
      ).toHaveBeenCalledTimes(2);
      expect(
        state.paymentRepository.verifyPublicPaymentResumeHandoff.mock
          .calls[1]![0]
      ).toMatchObject({
        proofKind: BOOKING_PUBLIC_RESERVATION_PAYMENT_HANDOFF_PROOF_KIND,
        protocolId: BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
      });
    });

    it('stores the response without the Checkout URL', async () => {
      awaitCarrier();
      useHandler();
      proveHandoffAfterHandler();
      await run();
      const stored = [...storedClaims().values()];
      expect(stored).toHaveLength(1);
      expect(JSON.stringify(stored[0]!.response)).not.toContain(
        'checkout.stripe.com'
      );
      expect(stored[0]!.response).toMatchObject({ status: 200 });
    });

    it('answers 503 when collection asks to retry', async () => {
      awaitCarrier();
      useHandler();
      proveHandoffAfterHandler();
      state.coordinator.collect.mockResolvedValue({ kind: 'retry' });
      const { result, written } = await run();
      expect(result.kind).toBe('response');
      const res = (result as { response: Response }).response;
      expectNoStore(res, 503);
      expect(written).toHaveLength(1);
    });

    it('answers 400 when collection returns any other kind', async () => {
      awaitCarrier();
      useHandler();
      proveHandoffAfterHandler();
      state.coordinator.collect.mockResolvedValue({ kind: 'refused' });
      const { result } = await run();
      expectNoStore((result as { response: Response }).response, 400);
    });
  });

  describe('operation outcomes', () => {
    it('answers 422 for another operation code', async () => {
      awaitCarrier();
      state.operations.set(
        BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
        vi.fn(async () => ({
          ok: true,
          data: { code: 'other', durableHandoffProof: handoffProofFor() }
        }))
      );
      expectNoStore(await response(), 422);
      expect(state.coordinator.collect).not.toHaveBeenCalled();
    });

    it('answers 422 for a proof of another kind', async () => {
      awaitCarrier();
      state.operations.set(
        BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
        vi.fn(async () => ({
          ok: true,
          data: {
            code: 'payment_ready',
            durableHandoffProof: {
              id: handoffProofFor().id,
              kind: 'other-kind'
            }
          }
        }))
      );
      expectNoStore(await response(), 422);
      expect(state.coordinator.collect).not.toHaveBeenCalled();
    });

    it('answers 422 for a failed result', async () => {
      awaitCarrier();
      state.operations.set(
        BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
        vi.fn(async () => ({
          ok: false,
          status: 409,
          code: 'conflict',
          message: 'no'
        }))
      );
      expectNoStore(await response(), 422);
    });

    it('answers 422 for any other throw', async () => {
      awaitCarrier();
      state.operations.set(
        BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
        vi.fn(async () => {
          throw new Error('boom');
        })
      );
      expectNoStore(await response(), 422);
      expect(state.coordinator.collect).not.toHaveBeenCalled();
    });

    it('answers 503 with the guard retry response and releases the claim on a transient failure', async () => {
      awaitCarrier();
      state.operations.set(
        BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID,
        vi.fn(async () => {
          throw BOOKING_TRANSIENT;
        })
      );
      const res = await response();
      expectNoStore(res, 503);
      expect(res.headers.get('retry-after')).toBeTruthy();
      expect(claimStatuses()).toEqual(['retryable']);
      expect(state.coordinator.collect).not.toHaveBeenCalled();
    });

    it('answers 503 when the durable handoff cannot be verified', async () => {
      awaitCarrier();
      useHandler();
      state.paymentRepository.verifyPublicPaymentResumeHandoff.mockResolvedValue(
        false
      );
      const { result, written } = await run();
      expectNoStore((result as { response: Response }).response, 503);
      expect(state.coordinator.collect).not.toHaveBeenCalled();
      expect(written).toEqual([]);
    });
  });

  describe('process-loss recovery', () => {
    it('completes from the recovered proof without invoking the operation', async () => {
      const original = awaitCarrier(carrier({ lockVersion: 2 }));
      const handler = useHandler(original);
      state.paymentRepository.verifyPublicPaymentResumeHandoff.mockResolvedValue(
        true
      );
      const { result, written } = await run();
      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: CHECKOUT_URL
      });
      expect(handler).not.toHaveBeenCalled();
      const proof = handoffProofFor(original);
      expect(
        state.paymentRepository.verifyPublicPaymentResumeHandoff.mock
          .calls[0]![0]
      ).toMatchObject({
        proofId: proof.id,
        proofKind: proof.kind,
        protocolId: BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
      });
      expect(written).toEqual([
        {
          name: names.resume,
          value: resume.token,
          options: { ...bookingConfigurations.en!.publicResume.cookie }
        }
      ]);
      expect(state.coordinator.collect).toHaveBeenCalledOnce();
      expect(state.coordinator.collect.mock.calls[0]![0]).toBe(original);
      expect(state.coordinator.collect.mock.calls[0]![0]).toMatchObject({
        lockVersion: 2
      });
    });

    it('answers 503 when the recovery check throws', async () => {
      awaitCarrier();
      const handler = useHandler();
      state.paymentRepository.verifyPublicPaymentResumeHandoff.mockRejectedValue(
        new Error('down')
      );
      const { result } = await run();
      expectNoStore((result as { response: Response }).response, 503);
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('replay', () => {
    it('re-sets the cookie and collects again with the current carrier', async () => {
      const original = awaitCarrier(carrier({ lockVersion: 3 }));
      useHandler(original);
      proveHandoffAfterHandler();
      const first = await run();
      expect(first.result.kind).toBe('redirect');
      state.coordinator.collect.mockClear();
      state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue(
        {
          status: { state: 'awaiting-payment' },
          carrier: carrier({ lockVersion: 4 })
        }
      );
      const second = await run();
      expect(second.result).toEqual({
        kind: 'redirect',
        status: 303,
        location: CHECKOUT_URL
      });
      expect(second.written).toEqual([
        {
          name: names.resume,
          value: resume.token,
          options: { ...bookingConfigurations.en!.publicResume.cookie }
        }
      ]);
      expect(state.coordinator.collect).toHaveBeenCalledOnce();
      expect(state.coordinator.collect.mock.calls[0]![0]).toMatchObject({
        lockVersion: 4
      });
      expect(
        state.operations.get(BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID)
      ).toHaveBeenCalledOnce();
    });
  });
});
