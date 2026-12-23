import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_MAX_FORM_BODY_BYTES,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  bookingPublicReservationLegalFieldName
} from '@carlinacms/module-booking/public';
import {
  failGuardPortCreation,
  guardPortOptions,
  limiterChecks,
  rateLimit,
  resetGuardPorts,
  storedClaims,
  claimStatuses,
  guardAudit
} from '../support/recipe-routes/guard-ports';
import { importProfileModule } from '../support/recipe-routes/profile';
import {
  bookingCookieNames,
  bookingCsrfToken,
  bookingFormBody,
  bookingResumeToken,
  cookieHeader,
  offerFields,
  outcome,
  postRequest,
  routeEvent,
  type RouteOutcome,
  guardedOperationContext
} from '../support/recipe-routes/requests';
import { BOOKING_TRANSIENT } from '../support/recipe-routes/transient';
import {
  NOT_FOUND,
  UNAVAILABLE,
  bookingConfigurations,
  bookingOk,
  carrier,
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

interface BookingPageRoute {
  actions: { offer(event: unknown): Promise<unknown> };
}

const route = await importProfileModule<BookingPageRoute>(
  'src/routes/[locale]/booking/+page.server.ts'
);

const OPERATION = BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID;
const PARTITION = 'ip:203.0.113.7';
const KEY = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const PROOF_ID = '10000000-0000-4000-8000-000000000009';
const names = bookingCookieNames();
const config = bookingConfigurations.en!;
const csrf = bookingCsrfToken();
const termsEvidence = bookingPublicReservationLegalFieldName(
  'terms',
  'evidence'
);
const privacyEvidence = bookingPublicReservationLegalFieldName(
  'privacy',
  'evidence'
);

let state: RecipeRouteState;
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetGuardPorts();
  state = resetRecipeRouteState();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  handler.mockClear();
  state.operations.set(OPERATION, handler);
});

afterEach(() => {
  consoleError.mockRestore();
});

const offerResult = (
  kind: string = BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
) => ({
  ok: true,
  data: {
    code: 'offer_ready',
    durableHandoffProof: { id: PROOF_ID, kind }
  }
});

const handler = vi.fn(
  async (_input: unknown, _context: unknown): Promise<unknown> => offerResult()
);

interface SubmitOptions {
  readonly key?: string;
  readonly fields?: readonly (readonly [string, string])[];
  /** `null` leaves the token out of the form. */
  readonly csrfToken?: string | null;
  /** Full cookie header; the default holds the matching CSRF cookie. */
  readonly cookie?: string;
  readonly resumeCookie?: string;
  readonly honeypot?: string;
  readonly origin?: string | null;
  readonly secFetchSite?: string | null;
  readonly contentType?: string | null;
  readonly body?: string;
  readonly locale?: string;
}

function request(options: SubmitOptions = {}) {
  const cookie =
    options.cookie ??
    cookieHeader({
      [names.csrf]: csrf,
      ...(options.resumeCookie === undefined
        ? {}
        : { [names.resume]: options.resumeCookie })
    });
  const body =
    options.body ??
    bookingFormBody({
      ...(options.csrfToken === null
        ? {}
        : { csrfToken: options.csrfToken ?? csrf }),
      idempotencyKey: options.key ?? KEY,
      ...(options.honeypot === undefined ? {} : { honeypot: options.honeypot }),
      fields: options.fields ?? offerFields('en')
    });
  return postRequest(`/${options.locale ?? 'en'}/booking?/offer`, {
    body,
    cookie,
    ...(options.origin === undefined ? {} : { origin: options.origin }),
    ...(options.secFetchSite === undefined
      ? {}
      : { secFetchSite: options.secFetchSite }),
    ...(options.contentType === undefined
      ? {}
      : { contentType: options.contentType })
  });
}

async function submit(options: SubmitOptions = {}) {
  const { event, written, headers } = routeEvent(request(options), {
    locale: options.locale ?? 'en'
  });
  const result = await outcome(() => route.actions.offer(event));
  return { result, written, headers };
}

function failure(
  result: RouteOutcome,
  status: number
): Record<string, unknown> {
  if (result.kind !== 'failure')
    throw new Error(`Expected a failure, got ${JSON.stringify(result)}.`);
  expect(result.status).toBe(status);
  return result.data;
}

const rejected = { success: false, formError: 'rejected' };
const temporary = { success: false, formError: 'temporary' };

const claimKey = (key = KEY) => `${OPERATION}|${PARTITION}|${key}`;
const entriesOf = (fields: readonly (readonly [string, string])[]) =>
  fields.map(([name, value]) => ({ name, value }));

describe('Booking offer action', () => {
  describe('success', () => {
    it('redirects to the booking page with the resume cookie, no-store and the offer input', async () => {
      const { result, written, headers } = await submit();
      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking'
      });
      expect(headers).toEqual({ 'cache-control': 'no-store' });

      expect(written).toHaveLength(1);
      const cookie = written[0]!;
      expect(cookie.name).toBe(names.resume);
      expect(cookie.options).toEqual({ ...config.publicResume.cookie });
      const protectedToken = config.publicResume.protect(cookie.value);
      expect(protectedToken).toBeDefined();

      const claim = storedClaims().get(claimKey())!;
      expect(cookie.value).toBe(
        config.publicResume.issue(claim.correlationId).token
      );
      expect(protectedToken).toEqual({
        keyId: config.publicResume.issue(claim.correlationId).keyId,
        hash: config.publicResume.issue(claim.correlationId).hash
      });
    });

    it('passes the domain form entries without the transport fields and no previous carrier', async () => {
      await submit();
      expect(handler).toHaveBeenCalledTimes(1);
      const input = handler.mock.calls[0]![0] as Record<string, unknown>;
      expect(input).toEqual({ entries: entriesOf(offerFields('en')) });
      expect(input).not.toHaveProperty('previousCarrier');
    });

    it('hands the operation the guarded context with the claim’s receipt time', async () => {
      await submit();
      expect(handler.mock.calls[0]![1]).toEqual(
        guardedOperationContext(OPERATION, KEY)
      );
    });

    it('stores the success response for replay under the idempotency key', async () => {
      await submit();
      expect(storedClaims().size).toBe(1);
      expect(storedClaims().get(claimKey())!.response).toEqual({
        status: 200,
        body: { result: { code: 'offer_ready' } }
      });
    });

    it('creates the guard ports with the offer policy, canonical origin and partition', async () => {
      await submit();
      expect(guardPortOptions).toHaveLength(1);
      const options = guardPortOptions[0]!;
      expect(options.policies).toEqual({
        [OPERATION]: {
          windowSeconds: 60,
          maxRequests: 20,
          idempotencyTtlSeconds: 86_400,
          maxRetryAfterSeconds: 60
        }
      });
      expect(options.canonicalOrigin).toBe('https://booking.example');
      expect(limiterChecks).toEqual([
        { protocolId: OPERATION, partition: PARTITION }
      ]);
    });

    it('asks the runtime for the locale of the route', async () => {
      await submit();
      expect(state.runtimeLocales).toEqual(['en']);
    });

    it('verifies the offer handoff proof through the resume repository', async () => {
      await submit();
      expect(
        state.resume.verifyPublicReservationResumeHandoff
      ).toHaveBeenCalledTimes(1);
      expect(
        state.resume.verifyPublicReservationResumeHandoff.mock.calls[0]![0]
      ).toMatchObject({
        proofId: PROOF_ID,
        proofKind: BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
        protocolId: OPERATION
      });
    });
  });

  describe('previous resume cookie', () => {
    it('resolves the cookie with the protected token and locale and hands the carrier to the operation', async () => {
      const resume = bookingResumeToken('previous-correlation');
      const previous = carrier();
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        bookingOk({ carrier: previous })
      );
      const { result } = await submit({ resumeCookie: resume.token });
      expect(result.kind).toBe('redirect');
      expect(state.resume.resolvePublicReservationResume).toHaveBeenCalledWith(
        resume.protected,
        'en'
      );
      const input = handler.mock.calls[0]![0] as Record<string, unknown>;
      expect(input.previousCarrier).toBe(previous);
      expect(input.entries).toEqual(entriesOf(offerFields('en')));
    });

    it('clears a malformed resume cookie, resolves nothing and still runs the operation', async () => {
      const { result, written } = await submit({ resumeCookie: 'not-a-token' });
      expect(result.kind).toBe('redirect');
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
      expect(written).toHaveLength(2);
      expect(written[0]).toEqual({
        name: names.resume,
        value: '',
        options: { ...config.publicResume.cookie, maxAge: 0 }
      });
      expect(written[1]!.name).toBe(names.resume);
      expect(written[1]!.value).not.toBe('');
      expect(handler.mock.calls[0]![0]).not.toHaveProperty('previousCarrier');
    });

    it('clears a duplicated resume cookie', async () => {
      const resume = bookingResumeToken('previous-correlation');
      const cookie = `${names.csrf}=${csrf}; ${names.resume}=${resume.token}; ${names.resume}=${resume.token}`;
      const { written } = await submit({ cookie });
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
      expect(written[0]).toMatchObject({ name: names.resume, value: '' });
      expect(written[0]!.options.maxAge).toBe(0);
    });

    it('clears the resume cookie when the token resolves NOT_FOUND and passes no previous carrier', async () => {
      const resume = bookingResumeToken('previous-correlation');
      state.resume.resolvePublicReservationResume.mockResolvedValue(NOT_FOUND);
      const { result, written } = await submit({ resumeCookie: resume.token });
      expect(result.kind).toBe('redirect');
      expect(written[0]).toEqual({
        name: names.resume,
        value: '',
        options: { ...config.publicResume.cookie, maxAge: 0 }
      });
      expect(handler.mock.calls[0]![0]).not.toHaveProperty('previousCarrier');
    });

    it('holds nothing more while the previous flow is unavailable, and lets the same submission run again', async () => {
      const resume = bookingResumeToken('previous-correlation');
      state.resume.resolvePublicReservationResume.mockResolvedValueOnce(
        UNAVAILABLE
      );
      const first = await submit({ resumeCookie: resume.token });
      expect(failure(first.result, 503)).toMatchObject({
        ...temporary,
        retryIdempotencyKey: KEY
      });
      expect(first.written).toEqual([]);
      expect(handler).not.toHaveBeenCalled();
      expect(claimStatuses()).toEqual(['retryable']);

      const previous = carrier();
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        bookingOk({ carrier: previous })
      );
      const second = await submit({ resumeCookie: resume.token });
      expect(second.result.kind).toBe('redirect');
      expect(handler.mock.calls[0]![0]).toMatchObject({
        previousCarrier: previous
      });
    });

    it('keeps the cookie but passes no carrier when the result holds no carrier', async () => {
      const resume = bookingResumeToken('previous-correlation');
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        bookingOk({})
      );
      const { written } = await submit({ resumeCookie: resume.token });
      expect(written).toHaveLength(1);
      expect(written[0]!.value).not.toBe('');
      expect(handler.mock.calls[0]![0]).not.toHaveProperty('previousCarrier');
    });
  });

  describe('locale and configuration', () => {
    it.each(['EN', 'e n', '1en'])(
      'rejects the malformed locale %j with 400 before any guard port exists',
      async (locale) => {
        const { result, written } = await submit({ locale });
        expect(failure(result, 400)).toEqual(rejected);
        expect(guardPortOptions).toEqual([]);
        expect(state.runtimeLocales).toEqual([]);
        expect(written).toEqual([]);
        expect(handler).not.toHaveBeenCalled();
      }
    );

    it('rejects a locale the site does not install with 400 before any guard port exists', async () => {
      const { result } = await submit({ locale: 'de' });
      expect(failure(result, 400)).toEqual(rejected);
      expect(guardPortOptions).toEqual([]);
      expect(consoleError).not.toHaveBeenCalled();
    });

    it('answers 503 and logs a fixed message when the locale lookup throws', async () => {
      state.localeFailure = new Error('secret settings failure');
      const { result } = await submit();
      expect(failure(result, 503)).toEqual(temporary);
      expect(guardPortOptions).toEqual([]);
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        '[carlinacms.booking.public] unavailable at guard'
      );
    });

    it('answers 503 when a legal document is not published', async () => {
      state.consentEvidence.readPublishedDocumentVersion.mockResolvedValue({
        ok: false,
        status: 404
      });
      const { result } = await submit();
      expect(failure(result, 503)).toEqual(temporary);
      expect(guardPortOptions).toEqual([]);
      expect(handler).not.toHaveBeenCalled();
    });

    it('answers 503 when the composition services throw', async () => {
      state.servicesFailure = new Error('composition failed');
      const { result } = await submit();
      expect(failure(result, 503)).toEqual(temporary);
      expect(consoleError).toHaveBeenCalledWith(
        '[carlinacms.booking.public] unavailable at guard'
      );
    });

    it('answers 503 when the guard ports cannot be created', async () => {
      failGuardPortCreation();
      const { result } = await submit();
      expect(failure(result, 503)).toEqual(temporary);
      expect(consoleError).toHaveBeenCalledWith(
        '[carlinacms.booking.public] unavailable at guard'
      );
      expect(handler).not.toHaveBeenCalled();
    });

    it('answers 503 at the configuration stage when issuing the resume token throws', async () => {
      const original =
        state.bookingServices.publicReservation.runtime.getMockImplementation()!;
      state.bookingServices.publicReservation.runtime.mockImplementation(
        (locale) => {
          const runtime = original(locale);
          return {
            ...runtime,
            configuration: {
              ...runtime.configuration,
              publicResume: {
                ...runtime.configuration.publicResume,
                issue: () => {
                  throw new Error('issuing failed');
                }
              }
            }
          };
        }
      );
      const { result, written, headers } = await submit();
      expect(failure(result, 503)).toEqual(temporary);
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        '[carlinacms.booking.public] unavailable at configuration'
      );
      expect(written).toEqual([]);
      expect(headers).toEqual({});
      // The operation succeeded and its response was stored before issuing.
      expect(storedClaims().get(claimKey())!.response).toEqual({
        status: 200,
        body: { result: { code: 'offer_ready' } }
      });
    });
  });

  describe('guard rejections', () => {
    it.each([
      ['a cross-origin origin', { origin: 'https://evil.example' }],
      ['a missing origin', { origin: null }],
      ['a cross-site fetch', { secFetchSite: 'cross-site' }],
      ['a missing sec-fetch-site header', { secFetchSite: null }],
      ['a JSON content type', { contentType: 'application/json' }],
      ['a missing content type', { contentType: null }],
      ['a missing CSRF cookie', { cookie: cookieHeader({}) }],
      ['a CSRF token missing from the form', { csrfToken: null }],
      [
        'a CSRF token that does not match the cookie',
        { csrfToken: bookingCsrfToken() }
      ],
      ['a filled honeypot', { honeypot: 'bot@example.test' }]
    ] as const)(
      'answers 400 rejected for %s without running the operation',
      async (_name, options) => {
        const { result, written, headers } = await submit(options);
        expect(failure(result, 400)).toEqual(rejected);
        expect(handler).not.toHaveBeenCalled();
        expect(written).toEqual([]);
        expect(headers).toEqual({});
        expect(storedClaims().size).toBe(0);
      }
    );

    it('answers 400 rejected for a body over 16 KiB (413 mapped)', async () => {
      const padding = 'x'.repeat(
        BOOKING_PUBLIC_RESERVATION_OFFER_MAX_FORM_BODY_BYTES
      );
      const { result } = await submit({
        fields: [...offerFields('en'), ['special_wishes', padding]]
      });
      expect(failure(result, 400)).toEqual(rejected);
      expect(handler).not.toHaveBeenCalled();
      expect(storedClaims().size).toBe(0);
      expect(guardAudit).toContainEqual(
        expect.objectContaining({
          outcome: 'rejected',
          facts: { bodyWithinLimit: false }
        })
      );
    });

    it('answers 429 temporary with the limiter retry-after header', async () => {
      rateLimit(OPERATION, 30);
      const { result, headers } = await submit();
      expect(failure(result, 429)).toEqual(temporary);
      expect(headers).toEqual({ 'retry-after': '30' });
      expect(handler).not.toHaveBeenCalled();
      expect(storedClaims().size).toBe(0);
    });

    it('caps the retry-after header at the policy maximum of 60 seconds', async () => {
      rateLimit(OPERATION, 120);
      const { result, headers } = await submit();
      expect(failure(result, 429)).toEqual(temporary);
      expect(headers).toEqual({ 'retry-after': '60' });
    });

    it('caps a window longer than a day at the same policy maximum', async () => {
      rateLimit(OPERATION, 200_000);
      const { headers } = await submit();
      expect(headers).toEqual({ 'retry-after': '60' });
    });

    // The database limiter always reports seconds; this covers a port that
    // does not, which the guard and the route both tolerate.
    it('sets no retry-after header when the limiter gives no value', async () => {
      rateLimit(OPERATION);
      const { result, headers } = await submit();
      expect(failure(result, 429)).toEqual(temporary);
      expect(headers).toEqual({});
    });

    it('answers 400 when the abuse proof is rejected and leaves the claim retryable', async () => {
      state.abuseProvider.verifyProof.mockResolvedValue({
        outcome: 'rejected'
      });
      const { result } = await submit();
      expect(failure(result, 400)).toEqual(rejected);
      expect(handler).not.toHaveBeenCalled();
      expect(claimStatuses()).toEqual(['retryable']);
    });

    it('answers 503 without a retry key when the abuse proof service is unavailable', async () => {
      state.abuseProvider.verifyProof.mockResolvedValue({
        outcome: 'unavailable'
      });
      const { result } = await submit();
      const data = failure(result, 503);
      expect(data).toEqual(temporary);
      expect(data).not.toHaveProperty('retryIdempotencyKey');
      expect(claimStatuses()).toEqual(['retryable']);
    });

    it('answers 503 without a retry key when verifying the abuse proof throws', async () => {
      state.abuseProvider.verifyProof.mockRejectedValue(
        new Error('provider down')
      );
      const { result } = await submit();
      const data = failure(result, 503);
      expect(data).toEqual(temporary);
      expect(data).not.toHaveProperty('retryIdempotencyKey');
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('idempotency', () => {
    it('answers 400 for the same key with a different payload after a completed request', async () => {
      expect((await submit()).result.kind).toBe('redirect');
      const changed = offerFields('en').map(
        ([name, value]): [string, string] =>
          name === 'adults' ? [name, '3'] : [name, value]
      );
      const { result, written } = await submit({ fields: changed });
      expect(failure(result, 400)).toEqual(rejected);
      expect(written).toEqual([]);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('answers 400 for a request that arrives while the first claim is still open', async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      handler.mockImplementationOnce(async () => {
        await gate;
        return offerResult();
      });
      const first = submit();
      await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));

      const second = await submit();
      expect(failure(second.result, 400)).toEqual(rejected);
      expect(handler).toHaveBeenCalledTimes(1);

      release();
      expect((await first).result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking'
      });
    });
  });

  describe('hidden locale field', () => {
    const withoutLocale = offerFields('en').filter(
      ([name]) => name !== 'locale'
    );
    const presentationFields: [string, string][] = [
      ['arrival', '2027-07-01'],
      ['departure', '2027-07-05'],
      ['adults', '2']
    ];

    it.each([
      ['is missing', withoutLocale],
      [
        'is duplicated',
        [...offerFields('en'), ['locale', 'en']] as [string, string][]
      ],
      ['differs from the route', offerFields('pl')]
    ])(
      'answers 400 with the preserved form when the locale %s and completes the claim',
      async (_name, fields) => {
        const { result, written } = await submit({ fields });
        const data = failure(result, 400);
        expect(data).toEqual({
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
        expect(handler).not.toHaveBeenCalled();
        expect(written).toEqual([]);
        expect(storedClaims().get(claimKey())!.response).toEqual({
          status: 422,
          body: {
            error: {
              code: 'validation_failed',
              message: expect.any(String),
              fields: {}
            }
          }
        });
      }
    );

    it('keeps only visible, bounded and control-free values and drops duplicated ones', async () => {
      const { result } = await submit({
        fields: [
          ['locale', 'pl'],
          ...presentationFields,
          ['departure', '2027-07-06'],
          ['children', '1'],
          ['pets', '10'],
          ['given_name', 'Ada'],
          ['family_name', 'Lo\u0001velace'],
          ['email', 'ada@example.test'],
          ['postal_code', 'EX1 1AA'],
          ['country_code', 'GB'],
          ['region', 'x'.repeat(200)],
          ['special_wishes', 'line one\nline two'],
          ['unknown_field', 'ignored'],
          [termsEvidence, 'acknowledged'],
          [privacyEvidence, 'presented']
        ]
      });
      const data = failure(result, 400);
      expect(data.termsAcknowledged).toBe(true);
      expect(data.values).toEqual({
        arrival: '2027-07-01',
        adults: '2',
        children: '1',
        given_name: 'Ada',
        email: 'ada@example.test',
        postal_code: 'EX1 1AA',
        country_code: 'GB',
        special_wishes: 'line one\nline two'
      });
    });

    it('does not acknowledge the terms for any other evidence value', async () => {
      const { result } = await submit({
        fields: [
          ['locale', 'pl'],
          [termsEvidence, 'presented']
        ]
      });
      const data = failure(result, 400);
      expect(data.termsAcknowledged).toBe(false);
      expect(data.values).toEqual({});
    });
  });

  describe('field errors', () => {
    const present = (fields: Record<string, string>) =>
      handler.mockResolvedValueOnce({ ok: false, fields });

    it('answers 422 with the visible field errors and the preserved form', async () => {
      present({ arrival: 'required', adults: 'out-of-range' });
      const { result, written } = await submit();
      expect(failure(result, 422)).toEqual({
        success: false,
        fieldErrors: { arrival: 'required', adults: 'out-of-range' },
        values: {
          arrival: '2027-07-01',
          departure: '2027-07-05',
          adults: '2',
          children: '0',
          pets: '0'
        },
        termsAcknowledged: false
      });
      expect(written).toEqual([]);
      expect(storedClaims().get(claimKey())!.response).toMatchObject({
        status: 422
      });
    });

    it('discloses the terms evidence field', async () => {
      present({ [termsEvidence]: 'required' });
      const { result } = await submit();
      expect(failure(result, 422).fieldErrors).toEqual({
        [termsEvidence]: 'required'
      });
    });

    it.each([
      ['locale', 'locale'],
      ['the privacy evidence field', privacyEvidence],
      [
        'a legal document code field',
        bookingPublicReservationLegalFieldName('terms', 'document_code')
      ]
    ])(
      'turns the whole answer into 400 when %s is among the errors',
      async (_name, field) => {
        present({ arrival: 'required', [field]: 'mismatch' });
        const { result } = await submit();
        expect(failure(result, 400)).toMatchObject(rejected);
        expect(failure(result, 400)).not.toHaveProperty('fieldErrors');
      }
    );

    it('answers 400 when the only error carries a code the guard drops', async () => {
      present({ arrival: 'RequiredCode' });
      const { result } = await submit();
      expect(failure(result, 400)).toMatchObject(rejected);
      expect(storedClaims().get(claimKey())!.response).toMatchObject({
        status: 422,
        body: { error: { fields: {} } }
      });
    });

    it('keeps the valid errors when the guard drops another invalid code', async () => {
      present({ arrival: 'required', adults: 'BadCode' });
      const { result } = await submit();
      expect(failure(result, 422).fieldErrors).toEqual({ arrival: 'required' });
    });

    it('answers 400 when the operation reports failure without fields', async () => {
      handler.mockResolvedValueOnce({ ok: false });
      const { result } = await submit();
      expect(failure(result, 400)).toMatchObject(rejected);
    });
  });

  describe('operation failures', () => {
    it('answers 503 with the retry key and releases the claim when the operation fails transiently', async () => {
      handler.mockRejectedValueOnce(BOOKING_TRANSIENT);
      const first = await submit();
      const data = failure(first.result, 503);
      expect(data).toMatchObject({
        ...temporary,
        values: {
          arrival: '2027-07-01',
          departure: '2027-07-05',
          adults: '2',
          children: '0',
          pets: '0'
        },
        termsAcknowledged: false
      });
      // The route reads the browser retry key before the retry consumes the
      // request, so the form resubmits with the key of the released claim.
      expect(data).toHaveProperty('retryIdempotencyKey', KEY);
      expect(first.written).toEqual([]);
      expect(claimStatuses()).toEqual(['retryable']);

      // A retry with the same key is processed again and not replayed.
      const second = await submit();
      expect(second.result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking'
      });
      expect(handler).toHaveBeenCalledTimes(2);
    });

    it('answers 400 and stores a 422 when the operation throws anything else', async () => {
      handler.mockRejectedValueOnce(new Error('unexpected'));
      const { result } = await submit();
      expect(failure(result, 400)).toMatchObject(rejected);
      expect(storedClaims().get(claimKey())!.response).toMatchObject({
        status: 422,
        body: { error: { fields: {} } }
      });
      // The claim is completed, so the same key is not processed again.
      const again = await submit();
      expect(failure(again.result, 400)).toMatchObject(rejected);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('answers 400 when the operation returns a proof of the wrong kind', async () => {
      handler.mockResolvedValueOnce(
        offerResult(BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND)
      );
      const { result, written } = await submit();
      expect(failure(result, 400)).toMatchObject(rejected);
      expect(written).toEqual([]);
    });

    it('answers 503 without a retry key when the durable handoff is unproven', async () => {
      state.resume.verifyPublicReservationResumeHandoff.mockResolvedValue(
        false
      );
      const { result, written } = await submit();
      const data = failure(result, 503);
      expect(data).toMatchObject(temporary);
      expect(data).not.toHaveProperty('retryIdempotencyKey');
      expect(written).toEqual([]);
    });
  });

  describe('replay of a successful offer', () => {
    type Candidate = ReturnType<typeof config.publicResume.candidates>[number];

    async function replay(
      resolve: (
        candidate: Candidate,
        candidates: readonly Candidate[]
      ) => unknown
    ) {
      const first = await submit();
      expect(first.result.kind).toBe('redirect');
      const correlationId = storedClaims().get(claimKey())!.correlationId;
      const candidates = config.publicResume.candidates(correlationId);
      state.resume.resolvePublicReservationResume.mockReset();
      state.resume.resolvePublicReservationResume.mockImplementation(
        async (token) => {
          const asked = candidates.find(
            (candidate) =>
              candidate.keyId === (token as { keyId: string }).keyId
          )!;
          return resolve(asked, candidates);
        }
      );
      handler.mockClear();
      return { second: await submit(), candidates };
    }

    it('has two candidates, one per retained resume key', () => {
      expect(config.publicResume.candidates('any-correlation')).toHaveLength(2);
    });

    it('reissues the cookie of the one candidate that resolves', async () => {
      const { second, candidates } = await replay((asked, all) =>
        asked === all[1] ? bookingOk({}) : NOT_FOUND
      );
      expect(second.result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking'
      });
      expect(second.written).toEqual([
        {
          name: names.resume,
          value: candidates[1]!.token,
          options: { ...config.publicResume.cookie }
        }
      ]);
      expect(second.headers).toEqual({ 'cache-control': 'no-store' });
      expect(handler).not.toHaveBeenCalled();
      expect(state.resume.resolvePublicReservationResume.mock.calls).toEqual(
        candidates.map((candidate) => [
          { keyId: candidate.keyId, hash: candidate.hash },
          'en'
        ])
      );
    });

    it('clears the resume cookie and answers 400 when no candidate resolves', async () => {
      const { second } = await replay(() => NOT_FOUND);
      expect(failure(second.result, 400)).toEqual(rejected);
      expect(second.written).toEqual([
        {
          name: names.resume,
          value: '',
          options: { ...config.publicResume.cookie, maxAge: 0 }
        }
      ]);
      expect(handler).not.toHaveBeenCalled();
    });

    it('keeps the resume cookie and answers 503 when a candidate answers 503', async () => {
      const { second } = await replay(() => UNAVAILABLE);
      expect(failure(second.result, 503)).toEqual(temporary);
      expect(second.written).toEqual([]);
    });

    it('keeps the resume cookie and answers 503 when resolving a candidate throws', async () => {
      const { second } = await replay(() => {
        throw new Error('resolver failed');
      });
      expect(failure(second.result, 503)).toEqual(temporary);
      expect(second.written).toEqual([]);
    });

    it('clears the resume cookie and answers 400 when two candidates both resolve', async () => {
      const { second } = await replay(() => bookingOk({}));
      expect(failure(second.result, 400)).toEqual(rejected);
      expect(second.written[0]).toMatchObject({
        name: names.resume,
        value: ''
      });
      expect(second.written[0]!.options.maxAge).toBe(0);
      // The ambiguity is detected after resolving both candidates.
      expect(state.resume.resolvePublicReservationResume).toHaveBeenCalledTimes(
        2
      );
    });
  });
});
