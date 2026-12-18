import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID
} from '@carlinacms/module-booking/public';
import {
  resetGuardPorts,
  storedClaims
} from '../support/recipe-routes/guard-ports';
import {
  importProfileModule,
  importRecipeModule
} from '../support/recipe-routes/profile';
import {
  bookingCookieNames,
  bookingCsrfToken,
  bookingFormBody,
  bookingResumeToken,
  cookieHeader,
  detailsFields,
  getRequest,
  offerFields,
  outcome,
  postRequest,
  routeEvent
} from '../support/recipe-routes/requests';
import {
  NOT_FOUND,
  bookingOk,
  carrier,
  resetRecipeRouteState,
  review,
  type RecipeRouteState
} from '../support/recipe-routes/state';

// Three edge cases CodeRabbit raised on PR #37 (the recipes' booking locale
// fix) and the maintainer declined there, for P5.5 to decide deliberately.
// They are pinned as the recipes behave today. The second one, the Stripe
// Checkout details replay, lives with the rest of that action in
// recipe-route-booking-prepare.test.ts under "DECLINED FINDING 2".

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

type Action = (event: unknown) => Promise<unknown>;
interface BookingPage {
  load(event: unknown): Promise<unknown>;
  actions: Record<string, Action>;
}

const stripePage = await importProfileModule<BookingPage>(
  'src/routes/[locale]/booking/+page.server.ts'
);
// The Booking with Consent and the Payments recipes ship the single-step
// `submit` action; the Stripe Checkout recipe replaces that page.
const paymentsPage = await importRecipeModule<BookingPage>(
  'payments/files/src/routes/[locale]/booking/+page.server.ts'
);
const consentPage = await importRecipeModule<BookingPage>(
  'booking/with/consent/files/src/routes/[locale]/booking/+page.server.ts'
);

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
});

function cleared(
  written: readonly {
    name: string;
    value: string;
    options: Record<string, unknown>;
  }[]
) {
  return written.filter(
    (cookie) =>
      cookie.name === bookingCookieNames().resume &&
      cookie.value === '' &&
      cookie.options.maxAge === 0
  );
}

describe('DECLINED FINDING 1 (PR #37): another locale clears a live resume cookie', () => {
  // A guest has an active flow in English. Booking resolves a resume token
  // only for the flow's own locale, and answers `not-found` for a locale
  // mismatch exactly as for an invalid token, so the Polish page cannot tell
  // the two apart and expires the shared cookie.
  const resume = bookingResumeToken('flow-in-english');

  beforeEach(() => {
    state.resume.resolvePublicReservationResume.mockImplementation(
      async (_token: unknown, locale: unknown) =>
        locale === 'en'
          ? bookingOk({
              review: review('confirm', 'en'),
              preparation: { state: 'draft' },
              carrier: carrier({ locale: 'en' })
            })
          : NOT_FOUND
    );
  });

  it('keeps the cookie on the flow’s own page', async () => {
    const { event, written } = routeEvent(
      getRequest('/en/booking', {
        cookie: cookieHeader({ [bookingCookieNames().resume]: resume.token })
      }),
      { locale: 'en' }
    );
    const result = await outcome(() => stripePage.load(event));
    expect(result).toMatchObject({ kind: 'data', data: { stage: 'review' } });
    expect(cleared(written)).toEqual([]);
  });

  it('clears it when the guest opens the Polish booking page', async () => {
    const { event, written } = routeEvent(
      getRequest('/pl/booking', {
        cookie: cookieHeader({
          [bookingCookieNames('pl').resume]: resume.token
        })
      }),
      { locale: 'pl' }
    );
    const result = await outcome(() => stripePage.load(event));
    expect(result).toMatchObject({ kind: 'data', data: { stage: 'offer' } });
    expect(state.resume.resolvePublicReservationResume).toHaveBeenCalledWith(
      resume.protected,
      'pl'
    );
    expect(cleared(written)).toHaveLength(1);
  });

  it('clears it when the guest asks for an offer on the Polish page', async () => {
    const csrf = bookingCsrfToken();
    state.operations.set(
      BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
      vi.fn(async () => ({
        ok: true,
        data: {
          code: 'offer_ready',
          durableHandoffProof: {
            id: '10000000-0000-4000-8000-000000000009',
            kind: BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
          }
        }
      }))
    );
    const names = bookingCookieNames('pl');
    const { event, written } = routeEvent(
      postRequest('/pl/booking?/offer', {
        body: bookingFormBody({ csrfToken: csrf, fields: offerFields('pl') }),
        cookie: cookieHeader({
          [names.csrf]: csrf,
          [names.resume]: resume.token
        })
      }),
      { locale: 'pl' }
    );
    const result = await outcome(() => stripePage.actions.offer!(event));
    expect(result).toMatchObject({
      kind: 'redirect',
      status: 303,
      location: '/pl/booking'
    });
    // The new offer starts without the English flow as its predecessor.
    expect(
      state.operations.get(BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID)
    ).toHaveBeenCalledWith(
      expect.not.objectContaining({ previousCarrier: expect.anything() }),
      expect.anything()
    );
    expect(cleared(written)).toHaveLength(1);
  });
});

describe.each([
  ['Payments', () => paymentsPage],
  ['Booking with Consent', () => consentPage]
])(
  'DECLINED FINDING 3 (PR #37): the %s submit replay acknowledges before the locale check',
  (_recipe, page) => {
    // The protocol identifies a replay by operation, partition, key and form
    // payload, not by route locale. A stored success therefore becomes the
    // Polish page's confirmation although the form said English.
    it('redirects a replay of an English submission to the Polish confirmation', async () => {
      const csrf = bookingCsrfToken();
      const handler = vi.fn(async () => ({
        ok: true,
        data: {
          code: 'reservation_submitted',
          durableHandoffProof: {
            id: '10000000-0000-4000-8000-000000000010',
            kind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
          }
        }
      }));
      state.operations.set(BOOKING_PUBLIC_RESERVATION_OPERATION_ID, handler);
      const body = bookingFormBody({
        csrfToken: csrf,
        fields: [...offerFields('en'), ...detailsFields('en').slice(1)]
      });
      const submit = (locale: string) => {
        const names = bookingCookieNames(locale);
        return routeEvent(
          postRequest(`/${locale}/booking?/submit`, {
            body,
            cookie: cookieHeader({ [names.csrf]: csrf })
          }),
          { locale }
        );
      };

      const first = submit('en');
      await expect(
        outcome(() => page().actions.submit!(first.event))
      ).resolves.toMatchObject({
        kind: 'redirect',
        status: 303,
        location: '/en/booking?submitted=1'
      });

      const replay = submit('pl');
      await expect(
        outcome(() => page().actions.submit!(replay.event))
      ).resolves.toMatchObject({
        kind: 'redirect',
        status: 303,
        location: '/pl/booking?submitted=1'
      });
      expect(replay.headers).toEqual({ 'cache-control': 'no-store' });
      expect(handler).toHaveBeenCalledOnce();
    });

    it('rejects the same English form as a fresh Polish submission', async () => {
      const csrf = bookingCsrfToken();
      const handler = vi.fn();
      state.operations.set(BOOKING_PUBLIC_RESERVATION_OPERATION_ID, handler);
      const names = bookingCookieNames('pl');
      const { event } = routeEvent(
        postRequest('/pl/booking?/submit', {
          body: bookingFormBody({
            csrfToken: csrf,
            fields: [...offerFields('en'), ...detailsFields('en').slice(1)]
          }),
          cookie: cookieHeader({ [names.csrf]: csrf })
        }),
        { locale: 'pl' }
      );
      await expect(
        outcome(() => page().actions.submit!(event))
      ).resolves.toMatchObject({
        kind: 'failure',
        status: 400,
        data: { success: false, formError: 'rejected' }
      });
      expect(handler).not.toHaveBeenCalled();
      // It passed the guard: the locale check completed the claim with a 422.
      expect(
        [...storedClaims().values()].map((claim) => claim.response?.status)
      ).toEqual([422]);
    });
  }
);
