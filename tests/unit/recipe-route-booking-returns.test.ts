import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGuardPorts } from '../support/recipe-routes/guard-ports';
import { importProfileModule } from '../support/recipe-routes/profile';
import {
  bookingCookieNames,
  bookingResumeToken,
  cookieHeader,
  getRequest,
  outcome,
  routeEvent
} from '../support/recipe-routes/requests';
import {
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

interface ReturnRoute {
  load(event: unknown): Promise<unknown>;
}
type Presentation = (
  locale: string,
  status: string
) => { title: string; body: string };

const { bookingPaymentPresentation } = await importProfileModule<{
  bookingPaymentPresentation: Presentation;
}>('src/lib/site/booking-payment-presentation.ts');

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
});

const names = bookingCookieNames();
const NO_STORE_HEADERS = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow'
};
const STATES = [
  'ready',
  'awaiting-payment',
  'processing',
  'confirmed',
  'expired',
  'needs-assistance'
] as const;

function loadEvent(
  path: string,
  locale: string | undefined,
  cookies: Record<string, string> = {}
) {
  return routeEvent(
    getRequest(path, { cookie: cookieHeader(cookies) }),
    locale === undefined ? {} : { locale }
  );
}

const localized = [
  ['complete', 'src/routes/[locale]/booking/payment/complete/+page.server.ts'],
  ['cancel', 'src/routes/[locale]/booking/payment/cancel/+page.server.ts']
] as const;

describe.each(localized)('localized %s page', (terminal, target) => {
  const route = () => importProfileModule<ReturnRoute>(target);
  const resume = bookingResumeToken();

  async function load(
    locale: string,
    cookies: Record<string, string> = {},
    query = ''
  ) {
    const prepared = loadEvent(
      `/${locale}/booking/payment/${terminal}${query}`,
      locale,
      cookies
    );
    const result = await outcome(async () =>
      (await route()).load(prepared.event)
    );
    return { result, written: prepared.written, headers: prepared.headers };
  }
  const withCookie = { [names.resume]: resume.token };
  const data = (result: Awaited<ReturnType<typeof load>>['result']) => {
    if (result.kind !== 'data')
      throw new Error(`Expected data, got ${result.kind}.`);
    return result.data;
  };

  it('sets no-store and noindex headers and writes no cookie', async () => {
    const { headers, written } = await load('en');
    expect(headers).toEqual(NO_STORE_HEADERS);
    expect(written).toEqual([]);
  });

  it.each([
    ['a malformed locale', 'EN!'],
    ['a locale the site does not install', 'de']
  ])('answers 404 for %s', async (_label, locale) => {
    const { result, headers } = await load(locale, withCookie);
    expect(result).toEqual({
      kind: 'error',
      status: 404,
      message: 'Not found.'
    });
    expect(headers).toEqual(NO_STORE_HEADERS);
    expect(
      state.paymentRepository.resolvePublicPaymentResumeToken
    ).not.toHaveBeenCalled();
  });

  it('answers 503 when the locale lookup fails', async () => {
    state.localeFailure = new Error('settings unavailable');
    const { result } = await load('en', withCookie);
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Payment status is temporarily unavailable.'
    });
    expect(
      state.paymentRepository.resolvePublicPaymentResumeToken
    ).not.toHaveBeenCalled();
  });

  it('uses the base runtime', async () => {
    await load('en', withCookie);
    expect(state.runtimeLocales).toEqual([undefined]);
  });

  describe.each([
    ['no cookie', {}],
    ['a cookie that cannot be unprotected', { [names.resume]: 'not-a-token' }],
    ['a token the repository does not resolve', withCookie]
  ])('with %s', (_label, cookies) => {
    it.each(['en', 'pl'])('asks for assistance in %s', async (locale) => {
      const { result } = await load(locale, cookies);
      expect(data(result)).toEqual({
        status: 'needs-assistance',
        paymentPresentation: bookingPaymentPresentation(
          locale,
          'needs-assistance'
        ),
        resumeHref: null,
        resumeLabel: null
      });
    });
  });

  it('does not ask the repository without a usable cookie', async () => {
    await load('en');
    await load('en', { [names.resume]: 'not-a-token' });
    expect(
      state.paymentRepository.resolvePublicPaymentResumeToken
    ).not.toHaveBeenCalled();
  });

  it('asks the repository with the protected token and the locale', async () => {
    await load('pl', withCookie);
    expect(
      state.paymentRepository.resolvePublicPaymentResumeToken
    ).toHaveBeenCalledWith(resume.protected, 'pl');
  });

  it.each(STATES.filter((status) => status !== 'awaiting-payment'))(
    'shows the %s status without a resume link',
    async (status) => {
      state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue(
        {
          status: { state: status }
        }
      );
      const { result } = await load('en', withCookie);
      expect(data(result)).toEqual({
        status,
        paymentPresentation: bookingPaymentPresentation('en', status),
        resumeHref: null,
        resumeLabel: null
      });
    }
  );

  it.each([
    ['en', 'Continue payment'],
    ['pl', 'Kontynuuj płatność']
  ])(
    'links back to the payment page in %s while awaiting payment',
    async (locale, label) => {
      state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue(
        {
          status: { state: 'awaiting-payment' }
        }
      );
      const { result } = await load(locale, withCookie);
      expect(data(result)).toEqual({
        status: 'awaiting-payment',
        paymentPresentation: bookingPaymentPresentation(
          locale,
          'awaiting-payment'
        ),
        resumeHref: `/${locale}/booking/payment`,
        resumeLabel: label
      });
    }
  );

  it('ignores the query string', async () => {
    state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue({
      status: { state: 'confirmed' }
    });
    const plain = await load('en', withCookie);
    const withQuery = await load(
      'en',
      withCookie,
      '?session_id=cs_test&status=expired'
    );
    expect(data(withQuery.result)).toEqual(data(plain.result));
    expect(
      state.paymentRepository.resolvePublicPaymentResumeToken
    ).toHaveBeenLastCalledWith(resume.protected, 'en');
  });

  it('answers 503 and logs once when the composition services throw', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      state.servicesFailure = new Error('down');
      const { result } = await load('en', withCookie);
      expect(result).toEqual({
        kind: 'error',
        status: 503,
        message: 'Payment status is temporarily unavailable.'
      });
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0]![0]).toBe(
        '[carlinacms.booking.public] configuration unavailable: down'
      );
    } finally {
      logged.mockRestore();
    }
  });

  it('answers 503 when the repository throws', async () => {
    state.paymentRepository.resolvePublicPaymentResumeToken.mockRejectedValue(
      new Error('down')
    );
    const { result } = await load('en', withCookie);
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Payment status is temporarily unavailable.'
    });
  });
});

const unprefixed = [
  ['complete', 'src/routes/booking/payment/complete/+page.server.ts'],
  ['cancel', 'src/routes/booking/payment/cancel/+page.server.ts']
] as const;

describe.each(unprefixed)('unprefixed %s redirect', (terminal, target) => {
  const route = () => importProfileModule<ReturnRoute>(target);
  const resume = bookingResumeToken();
  const withCookie = { [names.resume]: resume.token };

  async function load(cookies: Record<string, string> = {}) {
    const prepared = loadEvent(
      `/booking/payment/${terminal}?session_id=cs_test`,
      undefined,
      cookies
    );
    const result = await outcome(async () =>
      (await route()).load(prepared.event)
    );
    return { result, written: prepared.written, headers: prepared.headers };
  }

  /** Resolve the token only for the given locales. */
  function resolveIn(...locales: string[]) {
    state.paymentRepository.resolvePublicPaymentResumeToken.mockImplementation(
      async (_token, locale) =>
        locales.includes(locale) ? { status: { state: 'confirmed' } } : null
    );
  }

  const notFound = { kind: 'error', status: 404, message: 'Not found.' };

  it('sets no-store and noindex headers and writes no cookie', async () => {
    const { headers, written } = await load();
    expect(headers).toEqual(NO_STORE_HEADERS);
    expect(written).toEqual([]);
  });

  it.each([
    ['no cookie', {}],
    ['a cookie that cannot be unprotected', { [names.resume]: 'not-a-token' }]
  ])('answers 404 for %s', async (_label, cookies) => {
    const { result } = await load(cookies);
    expect(result).toEqual(notFound);
    expect(
      state.paymentRepository.resolvePublicPaymentResumeToken
    ).not.toHaveBeenCalled();
  });

  it('redirects with 303 to the one locale that resolves the token', async () => {
    resolveIn('pl');
    const { result } = await load(withCookie);
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: `/pl/booking/payment/${terminal}`
    });
  });

  it('asks the resolver once per installed locale with the protected token', async () => {
    resolveIn('pl');
    await load(withCookie);
    expect(
      state.paymentRepository.resolvePublicPaymentResumeToken.mock.calls
    ).toEqual([
      [resume.protected, 'en'],
      [resume.protected, 'pl']
    ]);
  });

  it('answers 404 when no locale resolves the token', async () => {
    resolveIn();
    const { result } = await load(withCookie);
    expect(result).toEqual(notFound);
  });

  it('answers 404 when more than one locale resolves the token', async () => {
    resolveIn('en', 'pl');
    const { result } = await load(withCookie);
    expect(result).toEqual(notFound);
  });

  it.each([
    [
      'the resolver throws',
      () => {
        state.paymentRepository.resolvePublicPaymentResumeToken.mockRejectedValue(
          new Error('down')
        );
      }
    ],
    [
      'the locale list cannot be read',
      () => {
        state.localeFailure = new Error('down');
      }
    ]
  ])('answers 503 when %s', async (_label, fail) => {
    fail();
    const { result } = await load(withCookie);
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Payment is temporarily unavailable.'
    });
  });

  it('answers 503 and logs once when the composition services throw', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      state.servicesFailure = new Error('down');
      const { result } = await load(withCookie);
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
});
