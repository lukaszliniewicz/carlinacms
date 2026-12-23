import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
} from '@carlinacms/module-booking/public';
import { resetGuardPorts } from '../support/recipe-routes/guard-ports';
import { importProfileModule } from '../support/recipe-routes/profile';
import {
  bookingCookieNames,
  bookingResumeToken,
  cookieHeader,
  getRequest,
  outcome,
  routeEvent,
  type RouteOutcome
} from '../support/recipe-routes/requests';
import {
  NOT_FOUND,
  UNAVAILABLE,
  bookingConfigurations,
  bookingOk,
  carrier,
  resetRecipeRouteState,
  review,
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

interface BookingPageRoute {
  load(event: unknown): Promise<unknown>;
}

const route = await importProfileModule<BookingPageRoute>(
  'src/routes/[locale]/booking/+page.server.ts'
);

let state: RecipeRouteState;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
});

const names = bookingCookieNames();
const config = bookingConfigurations.en!;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

async function run(
  locale: string,
  options: { cookie?: string; query?: string } = {}
) {
  const { event, written, headers } = routeEvent(
    getRequest(`/${locale}/booking${options.query ?? ''}`, {
      ...(options.cookie ? { cookie: options.cookie } : {})
    }),
    { locale }
  );
  const result = await outcome(() => route.load(event));
  return { result, written, headers };
}

function data(result: RouteOutcome): Record<string, unknown> {
  if (result.kind !== 'data')
    throw new Error(`Expected data, got ${result.kind}.`);
  return result.data as Record<string, unknown>;
}

const resumeCookie = (value: string) => cookieHeader({ [names.resume]: value });

describe('Booking page load', () => {
  describe('locale and availability of the page', () => {
    it.each(['EN', 'e n', '1en', 'a'.repeat(36), 'en_GB', ''])(
      'answers 404 for the malformed locale %j with no-store',
      async (locale) => {
        const { result, headers, written } = await run(locale);
        expect(result).toEqual({
          kind: 'error',
          status: 404,
          message: 'Not found.'
        });
        expect(headers['cache-control']).toBe('no-store');
        expect(written).toEqual([]);
        expect(state.runtimeLocales).toEqual([]);
      }
    );

    it('answers 404 for a well-formed locale the site does not install', async () => {
      const { result, headers } = await run('de');
      expect(result).toEqual({
        kind: 'error',
        status: 404,
        message: 'Not found.'
      });
      expect(headers['cache-control']).toBe('no-store');
      expect(state.runtimeLocales).toEqual([]);
    });

    it('answers 503 when the locale lookup throws', async () => {
      state.localeFailure = new Error('settings unreadable');
      const { result, headers } = await run('en');
      expect(result).toEqual({
        kind: 'error',
        status: 503,
        message: 'Booking is temporarily unavailable.'
      });
      expect(headers['cache-control']).toBe('no-store');
    });
  });

  describe('temporary unavailability', () => {
    async function expectUnavailable() {
      const { result, headers, written } = await run('en');
      expect(result).toEqual({
        kind: 'error',
        status: 503,
        message: 'Booking is temporarily unavailable.'
      });
      expect(headers['cache-control']).toBe('no-store');
      return written;
    }

    it('answers 503 and logs the configuration cause once when the composition services throw', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        state.servicesFailure = new Error('composition failed');
        await expectUnavailable();
        expect(logged).toHaveBeenCalledTimes(1);
        expect(logged.mock.calls[0]![0]).toBe(
          '[carlinacms.booking.public] configuration unavailable: composition failed'
        );
      } finally {
        logged.mockRestore();
      }
    });

    it('answers 503 when the Booking runtime throws', async () => {
      state.bookingServices.publicReservation.runtime.mockImplementation(() => {
        throw new Error('runtime misconfigured');
      });
      await expectUnavailable();
    });

    it('answers 503 when the site database cannot be reached', async () => {
      state.databaseFailure = new Error('no database');
      await expectUnavailable();
    });

    it('answers 503 when the policy legal documents belong to another locale', async () => {
      const original =
        state.bookingServices.publicReservation.runtime.getMockImplementation()!;
      state.bookingServices.publicReservation.runtime.mockImplementation(
        (locale) => original(locale === 'en' ? 'pl' : locale)
      );
      await expectUnavailable();
      expect(
        state.consentEvidence.readPublishedDocumentVersion
      ).not.toHaveBeenCalled();
    });

    it('answers 503 when a legal document is not published', async () => {
      state.consentEvidence.readPublishedDocumentVersion.mockResolvedValue({
        ok: false,
        status: 404
      });
      const written = await expectUnavailable();
      expect(written).toEqual([]);
    });

    it('answers 503 when a published legal document has another version label', async () => {
      state.consentEvidence.readPublishedDocumentVersion.mockResolvedValue({
        ok: true,
        data: {
          documentCode: 'terms-and-conditions',
          versionLabel: 'another-version',
          locale: 'en'
        }
      });
      await expectUnavailable();
    });

    it('answers 503 when the availability read is not ok', async () => {
      state.availability.read.mockResolvedValue({ ok: false });
      const written = await expectUnavailable();
      expect(written).toEqual([]);
    });

    it('answers 503 when the availability read throws', async () => {
      state.availability.read.mockRejectedValue(new Error('query failed'));
      await expectUnavailable();
    });
  });

  describe('offer stage', () => {
    it('asks the runtime for the locale of the page', async () => {
      await run('en');
      expect(state.runtimeLocales).toEqual(['en']);
      await run('pl');
      expect(state.runtimeLocales).toEqual(['en', 'pl']);
    });

    it('returns the offer form data with a fresh CSRF cookie and no-store', async () => {
      state.availability.read.mockResolvedValue({
        ok: true,
        data: {
          today: '2026-12-17',
          availability: [{ date: '2027-07-01', available: true }]
        }
      });
      const { result, written, headers } = await run('en');
      const page = data(result);
      const csrfOptions = config.publicCsrfProtector.cookieOptions();

      expect(headers).toEqual({ 'cache-control': 'no-store' });
      expect(written).toHaveLength(1);
      expect(written[0]!.name).toBe(names.csrf);
      expect(written[0]!.options).toEqual({ ...csrfOptions });
      expect(page.csrfToken).toBe(written[0]!.value);
      expect(
        config.publicCsrfProtector.validate(
          written[0]!.value,
          page.csrfToken as string
        )
      ).toBe(true);

      expect(page).toMatchObject({
        submitted: false,
        stage: 'offer',
        action: '?/offer',
        locale: 'en',
        operationId: BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
        today: '2026-12-17',
        availability: [{ date: '2027-07-01', available: true }]
      });
      expect(page.idempotencyKey).toMatch(UUID_V4);
      expect(page.abuseChallengeUrl).toBe(
        state.abuse.challengeUrl(
          'en',
          BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
        )
      );
      expect(page.abuseFallbackHref).toBe('/en/contact');
      expect(page).not.toHaveProperty('review');
    });

    it('lists the legal documents with localized public hrefs', async () => {
      const { result } = await run('en');
      const legal = data(result).legal as {
        requirementCode: string;
        href: string;
        kind: string;
        locale: string;
      }[];
      expect(
        legal.map((document) => [
          document.requirementCode,
          document.kind,
          document.locale,
          document.href
        ])
      ).toEqual(
        expect.arrayContaining([
          [
            'terms',
            'acknowledged',
            'en',
            '/en/privacy-documents/terms-and-conditions/2026-08-01'
          ],
          [
            'privacy',
            'presented',
            'en',
            '/en/privacy-documents/privacy-policy/2026-08-01'
          ]
        ])
      );
      expect(legal).toHaveLength(2);
      for (const document of legal)
        expect(document.href).toMatch(/^\/en\/privacy-documents\//u);
    });

    it('checks every legal document against the published versions', async () => {
      await run('en');
      expect(
        state.consentEvidence.readPublishedDocumentVersion.mock.calls.map(
          ([input]) => input
        )
      ).toEqual(
        expect.arrayContaining([
          {
            documentCode: 'terms-and-conditions',
            versionLabel: '2026-08-01',
            locale: 'en'
          },
          {
            documentCode: 'privacy-policy',
            versionLabel: '2026-08-01',
            locale: 'en'
          }
        ])
      );
    });

    it('marks the page as submitted with ?submitted=1', async () => {
      const { result } = await run('en', { query: '?submitted=1' });
      expect(data(result)).toMatchObject({ stage: 'offer', submitted: true });
    });

    it('does not mark the page as submitted for another submitted value', async () => {
      const { result } = await run('en', { query: '?submitted=2' });
      expect(data(result).submitted).toBe(false);
    });

    it('issues a new idempotency key for every load', async () => {
      const first = data((await run('en')).result).idempotencyKey;
      const second = data((await run('en')).result).idempotencyKey;
      expect(first).not.toBe(second);
    });
  });

  describe('resume cookie', () => {
    it('resolves a valid resume cookie with the protected token and the locale', async () => {
      const resume = bookingResumeToken('load-correlation');
      await run('en', { cookie: resumeCookie(resume.token) });
      expect(state.resume.resolvePublicReservationResume).toHaveBeenCalledTimes(
        1
      );
      expect(state.resume.resolvePublicReservationResume).toHaveBeenCalledWith(
        resume.protected,
        'en'
      );
    });

    it('does not resolve anything when there is no resume cookie', async () => {
      await run('en');
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
    });

    it.each([
      ['confirm', '?/confirm', BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID],
      [
        'provide-payment-details',
        '?/prepare-payment-details',
        BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
      ]
    ] as const)(
      'shows the review stage for the next action %s',
      async (nextAction, action, operationId) => {
        const resume = bookingResumeToken('load-correlation');
        const projected = review(nextAction);
        state.resume.resolvePublicReservationResume.mockResolvedValue(
          bookingOk({ review: projected, carrier: carrier() })
        );
        const { result, written } = await run('en', {
          cookie: resumeCookie(resume.token)
        });
        const page = data(result);

        expect(page).toMatchObject({
          submitted: false,
          stage: 'review',
          action,
          offerAction: '?/offer',
          locale: 'en',
          operationId,
          abuseChallengeUrl: state.abuse.challengeUrl('en', operationId),
          offerAbuseChallengeUrl: state.abuse.challengeUrl(
            'en',
            BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID
          ),
          abuseFallbackHref: '/en/contact',
          today: '2026-12-17',
          availability: []
        });
        expect(page.idempotencyKey).toMatch(UUID_V4);
        expect(page.offerIdempotencyKey).toMatch(UUID_V4);
        expect(page.idempotencyKey).not.toBe(page.offerIdempotencyKey);
        expect(typeof page.serverNow).toBe('string');
        expect(page.review).toMatchObject({ nextAction, locale: 'en' });
        // The carrier and intake preparation stay server-only.
        expect(JSON.stringify(page)).not.toContain('flowId');
        expect(written.map((cookie) => cookie.name)).toEqual([names.csrf]);
      }
    );

    it('redirects to the payment page when the next action is begin-payment', async () => {
      const resume = bookingResumeToken('load-correlation');
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        bookingOk({ review: review('begin-payment'), carrier: carrier() })
      );
      const { result, headers } = await run('en', {
        cookie: resumeCookie(resume.token)
      });
      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking/payment'
      });
      expect(headers['cache-control']).toBe('no-store');
    });

    it('clears an unprotectable resume cookie and shows the offer stage', async () => {
      const { result, written } = await run('en', {
        cookie: resumeCookie('not-a-token')
      });
      expect(data(result)).toMatchObject({ stage: 'offer' });
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
      expect(written.map((cookie) => cookie.name)).toEqual([
        names.csrf,
        names.resume
      ]);
      expect(written[1]).toEqual({
        name: names.resume,
        value: '',
        options: { ...config.publicResume.cookie, maxAge: 0 }
      });
    });

    it('clears a duplicated resume cookie and shows the offer stage', async () => {
      const resume = bookingResumeToken('load-correlation');
      const cookie = `${names.resume}=${resume.token}; ${names.resume}=${resume.token}`;
      const { result, written } = await run('en', { cookie });
      expect(data(result)).toMatchObject({ stage: 'offer' });
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
      expect(written[1]).toMatchObject({ name: names.resume, value: '' });
      expect(written[1]!.options.maxAge).toBe(0);
    });

    it.each([
      ['resolves NOT_FOUND', NOT_FOUND],
      [
        'carries a review that fails projection',
        bookingOk({ review: { nextAction: 'confirm' } })
      ],
      ['carries no review', bookingOk({ carrier: carrier() })]
    ])(
      'clears the resume cookie and shows the offer stage when the token %s',
      async (_name, resolved) => {
        const resume = bookingResumeToken('load-correlation');
        state.resume.resolvePublicReservationResume.mockResolvedValue(resolved);
        const { result, written } = await run('en', {
          cookie: resumeCookie(resume.token)
        });
        expect(data(result)).toMatchObject({
          stage: 'offer',
          action: '?/offer'
        });
        expect(written).toHaveLength(2);
        expect(written[1]).toEqual({
          name: names.resume,
          value: '',
          options: { ...config.publicResume.cookie, maxAge: 0 }
        });
      }
    );

    it('answers 503 and keeps the resume cookie when the token is unavailable', async () => {
      const resume = bookingResumeToken('load-correlation');
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        UNAVAILABLE
      );
      const { result, written } = await run('en', {
        cookie: resumeCookie(resume.token)
      });
      expect(result).toEqual({
        kind: 'error',
        status: 503,
        message: 'Booking is temporarily unavailable.'
      });
      expect(written.map((cookie) => cookie.name)).not.toContain(names.resume);
    });

    it('answers 503 when resolving the resume token throws', async () => {
      const resume = bookingResumeToken('load-correlation');
      state.resume.resolvePublicReservationResume.mockRejectedValue(
        new Error('boom')
      );
      const { result } = await run('en', {
        cookie: resumeCookie(resume.token)
      });
      expect(result).toEqual({
        kind: 'error',
        status: 503,
        message: 'Booking is temporarily unavailable.'
      });
    });
  });
});
