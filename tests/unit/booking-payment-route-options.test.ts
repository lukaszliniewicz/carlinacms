import { error, redirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID
} from '@carlinacms/module-booking/public';
import type { BookingPaymentCollectionSelection } from '@carlinacms/module-booking/server/payment-collection';
import { createBookingPublicReservationPaymentHandoffProof } from '@carlinacms/module-booking/server/public-reservation-resume';
import {
  createBookingPaymentPage,
  createBookingPaymentStart
} from '@carlinacms/module-booking/server/public-routes';
import * as site from '../support/recipe-routes/site';
import {
  claimStatuses,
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

vi.mock('@carlinacms/sveltekit/server/locale', async (original) =>
  (await import('../support/recipe-routes/mocks')).locale(original)
);
vi.mock(
  '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure',
  async (original) =>
    (await import('../support/recipe-routes/mocks')).infrastructure(original)
);

const CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_route';
const CLAIM_COOKIE = 'carlinacms_booking_payment_claim';
const CLAIM_KEY = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

const names = bookingCookieNames();
const resume = bookingResumeToken();
const csrf = bookingCsrfToken();

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
});

function startRoute(
  overrides: Partial<Parameters<typeof createBookingPaymentStart>[0]> = {}
) {
  return createBookingPaymentStart({
    composition: site.siteComposition as never,
    contribution: site.booking as never,
    database: site.getSiteDatabase,
    operationRegistry: site.getOperationRegistry as never,
    ...overrides
  });
}

function startEvent(fields: [string, string][] = []) {
  const request = postRequest('/en/booking/payment/start', {
    body: bookingFormBody({ csrfToken: csrf, fields }),
    cookie: cookieHeader({ [names.resume]: resume.token, [names.csrf]: csrf })
  });
  return routeEvent(request, { locale: 'en' });
}

async function runStart(
  route: ReturnType<typeof startRoute>,
  fields: [string, string][] = []
) {
  const prepared = startEvent(fields);
  const result = await outcome(() => route(prepared.event as never));
  return { result, written: prepared.written };
}

function response(result: Awaited<ReturnType<typeof runStart>>['result']) {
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
      durableHandoffProof:
        createBookingPublicReservationPaymentHandoffProof(value)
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

function extraField(
  parse: (value: string) => string | undefined | Promise<string | undefined> = (
    value
  ) => value,
  name = 'payment_method'
) {
  return {
    name,
    maxLength: 32,
    actions: ['prepare-payment-details'] as const,
    parse
  };
}

const bankSelection = {
  method: 'bank-transfer',
  policyId: 'bank-transfer',
  policyVersion: 1,
  paymentHoldDurationSeconds: 60
} as unknown as BookingPaymentCollectionSelection;

describe('payment start extra fields', () => {
  it('accepts exactly one entry of a declared field and strips it before the operation', async () => {
    awaitCarrier();
    const handler = useHandler();
    proveHandoffAfterHandler();
    const parse = vi.fn(async (value: string) => value);
    const { result } = await runStart(
      startRoute({ extraFields: [extraField(parse)] }),
      [['payment_method', 'bank']]
    );
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: CHECKOUT_URL
    });
    expect(parse).toHaveBeenCalledWith(
      'bank',
      expect.objectContaining({
        locale: 'en',
        event: expect.objectContaining({ params: { locale: 'en' } }),
        runtime: expect.objectContaining({
          configuration: expect.anything()
        })
      })
    );
    expect(handler.mock.calls[0]![0]).toMatchObject({ entries: [] });
  });

  it.each([
    ['a missing entry', []],
    [
      'a duplicated entry',
      [
        ['payment_method', 'bank'],
        ['payment_method', 'bank']
      ]
    ],
    ['an unparsed value', [['payment_method', 'card']]],
    [
      'an undeclared entry',
      [
        ['payment_method', 'bank'],
        ['other', 'x']
      ]
    ]
  ])('refuses %s through the guard failure', async (_label, fields) => {
    awaitCarrier();
    const handler = useHandler();
    const route = startRoute({
      extraFields: [
        extraField((value) => (value === 'bank' ? value : undefined))
      ]
    });
    const { result } = await runStart(route, fields as [string, string][]);
    const res = response(result);
    expect(res.status).toBe(422);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toMatchObject({
      error: { code: 'validation_failed' }
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps the empty-form rule when the site declares no field', async () => {
    awaitCarrier();
    const handler = useHandler();
    const { result } = await runStart(startRoute(), [
      ['payment_method', 'bank']
    ]);
    expect(response(result).status).toBe(422);
    expect(handler).not.toHaveBeenCalled();
  });

  it('recovers a committed start before the site parses its fields', async () => {
    awaitCarrier();
    const handler = useHandler();
    state.paymentRepository.verifyPublicPaymentResumeHandoff.mockResolvedValue(
      true
    );
    // The lookup answered on the committed attempt and refuses now.
    const parse = vi.fn((_value: string): string | undefined => undefined);
    const { result } = await runStart(
      startRoute({ extraFields: [extraField(parse)] }),
      [['payment_method', 'bank']]
    );
    expect(result).toMatchObject({ kind: 'redirect', status: 303 });
    expect(parse).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it('releases the claim for retry when parse rejects', async () => {
    awaitCarrier();
    const handler = useHandler();
    const parse = vi
      .fn<(value: string) => Promise<string>>()
      .mockRejectedValueOnce(new Error('site lookup down'))
      .mockResolvedValue('bank');
    const route = startRoute({ extraFields: [extraField(parse)] });
    const { result } = await runStart(route, [['payment_method', 'bank']]);
    const res = response(result);
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('retry-after')).toBeTruthy();
    expect(claimStatuses()).toEqual(['retryable']);
    expect(handler).not.toHaveBeenCalled();

    // The same submission is processed again once the lookup answers.
    proveHandoffAfterHandler();
    const retried = await runStart(route, [['payment_method', 'bank']]);
    expect(retried.result.kind).toBe('redirect');
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe('payment start extra field declarations', () => {
  it('throws when created with a duplicate name', () => {
    expect(() =>
      startRoute({ extraFields: [extraField(), extraField()] })
    ).toThrowError(TypeError);
  });

  it('throws when created with a name the start form reserves', () => {
    expect(() =>
      startRoute({
        extraFields: [
          extraField(
            undefined,
            BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS.csrf
          )
        ]
      })
    ).toThrowError(TypeError);
  });
});

describe('payment start collectionFor', () => {
  it('receives the event, locale, parsed fields, hosted selection and carrier', async () => {
    const current = awaitCarrier();
    const handler = useHandler();
    proveHandoffAfterHandler();
    const collectionFor = vi.fn(async () => bankSelection);
    await runStart(
      startRoute({
        extraFields: [extraField()],
        collectionFor
      }),
      [['payment_method', 'bank']]
    );
    expect(collectionFor).toHaveBeenCalledWith({
      event: expect.objectContaining({ params: { locale: 'en' } }),
      runtime: expect.objectContaining({ configuration: expect.anything() }),
      locale: 'en',
      fields: { payment_method: 'bank' },
      hosted: state.payment.collectionSelection,
      carrier: current
    });
    expect(handler.mock.calls[0]![0]).toMatchObject({
      collection: bankSelection
    });
  });

  it('refuses the request when it answers null', async () => {
    awaitCarrier();
    const handler = useHandler();
    const { result } = await runStart(
      startRoute({ collectionFor: async () => null })
    );
    expect(response(result).status).toBe(422);
    expect(handler).not.toHaveBeenCalled();
  });

  it('releases the claim for retry when it rejects', async () => {
    awaitCarrier();
    const handler = useHandler();
    const { result } = await runStart(
      startRoute({
        collectionFor: async () => {
          throw new Error('site collection lookup down');
        }
      })
    );
    const res = response(result);
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('retry-after')).toBeTruthy();
    expect(claimStatuses()).toEqual(['retryable']);
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps the hosted requirement when it is not given', async () => {
    awaitCarrier();
    state.payment.collectionSelection = undefined;
    const handler = useHandler();
    const { result } = await runStart(startRoute());
    expect(response(result).status).toBe(503);
    expect(handler).not.toHaveBeenCalled();
  });

  it('accepts payment steps without a hosted selection when given', async () => {
    awaitCarrier();
    state.payment.collectionSelection = undefined;
    const handler = useHandler();
    proveHandoffAfterHandler();
    const hosted: unknown[] = [];
    const collectionFor = vi.fn(async (input: { hosted: unknown }) => {
      hosted.push(input.hosted);
      return bankSelection;
    });
    const { result } = await runStart(startRoute({ collectionFor }));
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: CHECKOUT_URL
    });
    expect(hosted).toEqual([undefined]);
    expect(handler.mock.calls[0]![0]).toMatchObject({
      collection: bankSelection
    });
  });
});

describe('payment start handoffTarget', () => {
  it('answers a bank-transfer handoff with the site path as a 303', async () => {
    awaitCarrier();
    useHandler();
    proveHandoffAfterHandler();
    state.coordinator.collect.mockResolvedValue({ kind: 'bank-transfer' });
    const handoffTarget = vi.fn(
      (input: { handoff: { kind: string }; locale: string }) =>
        input.handoff.kind === 'bank-transfer'
          ? `/${input.locale}/booking/payment?prepared=1`
          : undefined
    );
    const { result } = await runStart(startRoute({ handoffTarget }));
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/booking/payment?prepared=1'
    });
    expect(handoffTarget).toHaveBeenCalledWith({
      handoff: { kind: 'bank-transfer' },
      locale: 'en'
    });
  });

  it.each([
    '//evil.example',
    'https://evil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    '/\r/evil.example',
    '/\\evil.example'
  ])('refuses %s instead of redirecting off the site', async (target) => {
    awaitCarrier();
    useHandler();
    proveHandoffAfterHandler();
    state.coordinator.collect.mockResolvedValue({ kind: 'bank-transfer' });
    const { result } = await runStart(
      startRoute({ handoffTarget: () => target })
    );
    if (result.kind !== 'thrown')
      throw new Error(`Expected a thrown error, got ${result.kind}.`);
    expect(result.error).toBeInstanceOf(Error);
    expect((result.error as Error).message).toContain('handoffTarget');
  });

  it.each([
    ['retry', 503],
    ['rejected', 400]
  ] as const)(
    'keeps the %s answer without the option',
    async (kind, status) => {
      awaitCarrier();
      useHandler();
      proveHandoffAfterHandler();
      state.coordinator.collect.mockResolvedValue({ kind });
      const { result } = await runStart(startRoute());
      expect(response(result).status).toBe(status);
      expect(response(result).headers.get('cache-control')).toBe('no-store');
    }
  );

  it('keeps the default answer when it returns undefined', async () => {
    awaitCarrier();
    useHandler();
    proveHandoffAfterHandler();
    state.coordinator.collect.mockResolvedValue({ kind: 'retry' });
    const { result } = await runStart(
      startRoute({ handoffTarget: () => undefined })
    );
    expect(response(result).status).toBe(503);
  });
});

describe('payment start beforeHostedRedirect', () => {
  it('runs after the collection and before the hosted 303', async () => {
    awaitCarrier();
    useHandler();
    proveHandoffAfterHandler();
    const order: string[] = [];
    state.coordinator.collect.mockImplementation(async () => {
      order.push('collect');
      return { kind: 'redirect', url: CHECKOUT_URL };
    });
    const { result } = await runStart(
      startRoute({
        beforeHostedRedirect: () => {
          order.push('before');
        }
      })
    );
    expect(result).toEqual({
      kind: 'redirect',
      status: 303,
      location: CHECKOUT_URL
    });
    expect(order).toEqual(['collect', 'before']);
  });

  it('awaits an async hook before the 303', async () => {
    awaitCarrier();
    useHandler();
    proveHandoffAfterHandler();
    const order: string[] = [];
    const { result } = await runStart(
      startRoute({
        beforeHostedRedirect: async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          order.push('hook finished');
        }
      })
    );
    expect(result).toMatchObject({ kind: 'redirect', status: 303 });
    expect(order).toEqual(['hook finished']);
  });

  it('still redirects to the hosted checkout when the hook rejects', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      awaitCarrier();
      useHandler();
      proveHandoffAfterHandler();
      const { result } = await runStart(
        startRoute({
          beforeHostedRedirect: async () => {
            throw new Error('site cookie store down');
          }
        })
      );
      expect(result).toMatchObject({ kind: 'redirect', status: 303 });
      expect(logged).toHaveBeenCalledWith(
        '[carlinacms.booking.public] beforeHostedRedirect failed; redirecting anyway.'
      );
    } finally {
      logged.mockRestore();
    }
  });

  it('runs on a replay', async () => {
    awaitCarrier();
    useHandler();
    proveHandoffAfterHandler();
    const beforeHostedRedirect = vi.fn();
    const route = startRoute({ beforeHostedRedirect });
    await runStart(route);
    expect(beforeHostedRedirect).toHaveBeenCalledOnce();
    beforeHostedRedirect.mockClear();
    const { result } = await runStart(route);
    expect(result.kind).toBe('redirect');
    expect(beforeHostedRedirect).toHaveBeenCalledOnce();
  });

  it('runs on the recovery path', async () => {
    awaitCarrier();
    useHandler();
    state.paymentRepository.verifyPublicPaymentResumeHandoff.mockResolvedValue(
      true
    );
    const beforeHostedRedirect = vi.fn();
    const { result } = await runStart(startRoute({ beforeHostedRedirect }));
    expect(result.kind).toBe('redirect');
    expect(beforeHostedRedirect).toHaveBeenCalledOnce();
  });

  it('does not run before a handoffTarget redirect', async () => {
    awaitCarrier();
    useHandler();
    proveHandoffAfterHandler();
    state.coordinator.collect.mockResolvedValue({ kind: 'bank-transfer' });
    const beforeHostedRedirect = vi.fn();
    const { result } = await runStart(
      startRoute({
        handoffTarget: () => '/en/booking/payment?prepared=1',
        beforeHostedRedirect
      })
    );
    expect(result.kind).toBe('redirect');
    expect(beforeHostedRedirect).not.toHaveBeenCalled();
  });

  it('does not run on a refusal', async () => {
    awaitCarrier();
    useHandler();
    proveHandoffAfterHandler();
    state.coordinator.collect.mockResolvedValue({ kind: 'rejected' });
    const beforeHostedRedirect = vi.fn();
    await runStart(startRoute({ beforeHostedRedirect }));
    expect(beforeHostedRedirect).not.toHaveBeenCalled();
  });
});

const presentation = (locale: string, status: string) => ({
  title: status,
  body: locale
});

function pageRoute(
  overrides: Partial<Parameters<typeof createBookingPaymentPage>[0]> = {}
) {
  return createBookingPaymentPage({
    composition: site.siteComposition as never,
    contribution: site.booking as never,
    database: site.getSiteDatabase,
    operationRegistry: site.getOperationRegistry as never,
    presentation,
    ...overrides
  });
}

function pageEvent(cookies: Record<string, string> = {}) {
  return routeEvent(
    getRequest('/en/booking/payment', { cookie: cookieHeader(cookies) }),
    { locale: 'en' }
  );
}

async function runPage(
  route: ReturnType<typeof pageRoute>,
  cookies: Record<string, string> = {}
) {
  return outcome(() => route(pageEvent(cookies).event as never));
}

function pageData(result: Awaited<ReturnType<typeof runPage>>) {
  if (result.kind !== 'data')
    throw new Error(`Expected data, got ${result.kind}.`);
  return result.data as Record<string, unknown>;
}

function awaitingPayment() {
  state.paymentRepository.resolvePublicPaymentResumeToken.mockResolvedValue({
    status: { state: 'awaiting-payment' },
    carrier: carrier()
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

describe('payment page decorate', () => {
  it.each([
    [
      'awaiting-payment',
      () => {
        awaitingPayment();
        return { [names.resume]: resume.token, [CLAIM_COOKIE]: CLAIM_KEY };
      }
    ],
    [
      'needs-assistance',
      () => {
        awaitingPayment();
        return { [names.resume]: resume.token };
      }
    ],
    [
      'prepared',
      () => {
        preparedResume();
        return { [names.resume]: resume.token };
      }
    ]
  ] as const)(
    'runs on the %s branch and merges its result',
    async (branch, prepare) => {
      const cookies = prepare();
      const decorate = vi.fn(async () => ({
        added: branch,
        action: 'replaced'
      }));
      const data = pageData(await runPage(pageRoute({ decorate }), cookies));
      expect(decorate).toHaveBeenCalledWith({
        event: expect.objectContaining({ params: { locale: 'en' } }),
        runtime: expect.objectContaining({ configuration: expect.anything() }),
        locale: 'en',
        branch,
        data: expect.any(Object),
        review:
          branch === 'prepared'
            ? expect.objectContaining({ nextAction: 'begin-payment' })
            : undefined
      });
      expect(data).toMatchObject({ added: branch, action: 'replaced' });
    }
  );

  it('leaves the data as it is when it is not given', async () => {
    awaitingPayment();
    const data = pageData(
      await runPage(pageRoute(), {
        [names.resume]: resume.token,
        [CLAIM_COOKIE]: CLAIM_KEY
      })
    );
    expect(data).not.toHaveProperty('added');
    expect(data.action).toBe('/en/booking/payment/start');
    expect(data.paymentPresentation).toEqual(
      presentation('en', 'awaiting-payment')
    );
  });

  it.each([
    [
      'awaiting-payment',
      () => {
        awaitingPayment();
        return { [names.resume]: resume.token, [CLAIM_COOKIE]: CLAIM_KEY };
      }
    ],
    [
      'needs-assistance',
      () => {
        awaitingPayment();
        return { [names.resume]: resume.token };
      }
    ],
    [
      'prepared',
      () => {
        preparedResume();
        return { [names.resume]: resume.token };
      }
    ]
  ] as const)(
    'answers 503 when decorate rejects on the %s branch',
    async (branch, prepare) => {
      const cookies = prepare();
      const decorate = vi.fn(async () => {
        throw new Error(`site decorate failed on ${branch}`);
      });
      const result = await runPage(pageRoute({ decorate }), cookies);
      expect(result).toEqual({
        kind: 'error',
        status: 503,
        message: 'Payment is temporarily unavailable.'
      });
      expect(decorate).toHaveBeenCalledOnce();
    }
  );

  it('answers 503 when siteCollectionView rejects', async () => {
    awaitingPayment();
    const siteCollectionView = vi.fn(async () => {
      throw new Error('site collection view failed');
    });
    const result = await runPage(pageRoute({ siteCollectionView }), {
      [names.resume]: resume.token,
      [CLAIM_COOKIE]: CLAIM_KEY
    });
    expect(result).toEqual({
      kind: 'error',
      status: 503,
      message: 'Payment is temporarily unavailable.'
    });
    expect(siteCollectionView).toHaveBeenCalledOnce();
  });

  it("passes SvelteKit's redirect and error from either hook through", async () => {
    awaitingPayment();
    const moved = await runPage(
      pageRoute({
        siteCollectionView: async () => {
          redirect(303, '/en/help');
        }
      }),
      { [names.resume]: resume.token, [CLAIM_COOKIE]: CLAIM_KEY }
    );
    expect(moved).toEqual({
      kind: 'redirect',
      status: 303,
      location: '/en/help'
    });
    const notFound = await runPage(
      pageRoute({
        decorate: () => {
          error(404, 'Not found.');
        }
      }),
      { [names.resume]: resume.token, [CLAIM_COOKIE]: CLAIM_KEY }
    );
    expect(notFound).toEqual({
      kind: 'error',
      status: 404,
      message: 'Not found.'
    });
  });
});

describe('payment page siteCollectionView', () => {
  it('replaces the hosted branches with the view it returns', async () => {
    awaitingPayment();
    const siteCollectionView = vi.fn(async () => ({
      bankTransfer: { iban: 'GB00 TEST' },
      paymentPresentation: { title: 'bank', body: 'transfer' }
    }));
    const data = pageData(
      await runPage(pageRoute({ siteCollectionView }), {
        [names.resume]: resume.token,
        [CLAIM_COOKIE]: CLAIM_KEY
      })
    );
    expect(siteCollectionView).toHaveBeenCalledWith({
      event: expect.objectContaining({ params: { locale: 'en' } }),
      runtime: expect.objectContaining({ configuration: expect.anything() }),
      locale: 'en',
      payment: expect.objectContaining({ carrier: expect.anything() })
    });
    expect(data).toMatchObject({
      locale: 'en',
      action: null,
      csrfToken: null,
      idempotencyKey: null,
      bankTransfer: { iban: 'GB00 TEST' },
      paymentPresentation: { title: 'bank', body: 'transfer' }
    });
  });

  it('builds the presentation once, for the branch the page shows', async () => {
    awaitingPayment();
    const built = vi.fn(presentation);
    // No claim cookie: the page shows the needs-assistance branch.
    pageData(
      await runPage(
        pageRoute({
          presentation: built,
          siteCollectionView: async () => undefined
        }),
        { [names.resume]: resume.token }
      )
    );
    expect(built.mock.calls).toEqual([['en', 'needs-assistance']]);
    built.mockClear();
    pageData(
      await runPage(
        pageRoute({
          presentation: built,
          siteCollectionView: async () => undefined
        }),
        { [names.resume]: resume.token, [CLAIM_COOKIE]: CLAIM_KEY }
      )
    );
    expect(built.mock.calls).toEqual([['en', 'awaiting-payment']]);
  });

  it('keeps the hosted branches when it returns undefined', async () => {
    awaitingPayment();
    const data = pageData(
      await runPage(pageRoute({ siteCollectionView: async () => undefined }), {
        [names.resume]: resume.token,
        [CLAIM_COOKIE]: CLAIM_KEY
      })
    );
    expect(data).toMatchObject({
      action: '/en/booking/payment/start',
      idempotencyKey: CLAIM_KEY,
      paymentPresentation: presentation('en', 'awaiting-payment')
    });
  });
});
