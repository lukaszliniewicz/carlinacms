import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
} from '@carlinacms/module-booking/public';
import {
  failClaimWrites,
  failGuardPortCreation,
  guardPortOptions,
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
  detailsFields,
  outcome,
  postRequest,
  routeEvent
} from '../support/recipe-routes/requests';
import {
  NOT_FOUND,
  UNAVAILABLE,
  bookingOk,
  carrier,
  resetRecipeRouteState,
  review,
  type RecipeRouteState
} from '../support/recipe-routes/state';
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

interface BookingRoute {
  actions: Record<string, (event: unknown) => Promise<unknown>>;
}

const route = await importProfileModule<BookingRoute>(
  'src/routes/[locale]/booking/+page.server.ts'
);

const OPERATION =
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID;
const DETAILS_KIND =
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND;
const DETAILS_CODE = BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE;
const FLOW_ID = '10000000-0000-4000-8000-000000000001';
const KEY = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const names = bookingCookieNames();

let state: RecipeRouteState;
// Unavailable stages log a fixed line; keep it out of the output and restore
// the spy even when a test fails, so no test sees another's log.
let consoleError: ReturnType<typeof vi.spyOn>;

afterEach(() => {
  consoleError.mockRestore();
});

beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  resetGuardPorts();
  state = resetRecipeRouteState();
});

interface SendOptions {
  readonly locale?: string;
  readonly path?: string;
  readonly params?: Record<string, string>;
  readonly fields?: [string, string][];
  readonly key?: string;
  readonly csrf?: 'valid' | 'missing' | 'mismatch';
  readonly resume?: 'none' | 'valid' | 'malformed';
  readonly body?: string;
}

/** Posts the guest-details form to the action, as the browser would. */
async function send(options: SendOptions = {}) {
  const locale = options.locale ?? 'en';
  const csrfToken = bookingCsrfToken();
  const cookies: Record<string, string> = {};
  if (options.csrf !== 'missing') cookies[names.csrf] = csrfToken;
  if (options.resume === 'valid')
    cookies[names.resume] = bookingResumeToken().token;
  if (options.resume === 'malformed')
    cookies[names.resume] = 'not-a-resume-token';
  const body =
    options.body ??
    bookingFormBody({
      csrfToken: options.csrf === 'mismatch' ? bookingCsrfToken() : csrfToken,
      idempotencyKey: options.key ?? KEY,
      fields: options.fields ?? detailsFields(locale)
    });
  const routed = routeEvent(
    postRequest(options.path ?? `/${locale}/booking?/prepare-payment-details`, {
      body,
      cookie: cookieHeader(cookies)
    }),
    options.params ?? { locale }
  );
  const result = await outcome(() =>
    route.actions['prepare-payment-details']!(routed.event)
  );
  return { result, written: routed.written, headers: routed.headers };
}

/** Programs the resume cookie to resolve to an active review with a carrier. */
function resolveResume(locale = 'en', flowId = FLOW_ID) {
  state.resume.resolvePublicReservationResume.mockResolvedValue(
    bookingOk({
      review: review('provide-payment-details', locale),
      preparation: {},
      carrier: carrier({ flowId, locale })
    })
  );
}

function handler(
  result: unknown = {
    ok: true,
    data: {
      code: DETAILS_CODE,
      durableHandoffProof: { id: FLOW_ID, kind: DETAILS_KIND }
    }
  }
) {
  const fn = vi.fn(async (_input: unknown, _context: unknown) => result);
  state.operations.set(OPERATION, fn);
  return fn;
}

const resumeCookieCleared = (
  written: { name: string; value: string; options: Record<string, unknown> }[]
) =>
  written.some(
    (cookie) =>
      cookie.name === names.resume &&
      cookie.value === '' &&
      cookie.options.maxAge === 0
  );

function expectFailure(
  result: Awaited<ReturnType<typeof send>>['result'],
  status: number
) {
  expect(result.kind).toBe('failure');
  if (result.kind !== 'failure') throw new Error('unreachable');
  expect(result.status).toBe(status);
  return result.data;
}

describe('Booking prepare-payment-details action', () => {
  describe('success', () => {
    it('invokes the operation with the entries and carrier, then redirects to the payment page', async () => {
      resolveResume();
      const operation = handler();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);
      const { result, written, headers } = await send({ resume: 'valid' });

      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking/payment'
      });
      expect(headers).toEqual({ 'cache-control': 'no-store' });
      expect(written).toEqual([]);

      expect(operation).toHaveBeenCalledTimes(1);
      const input = operation.mock.calls[0]![0] as {
        entries: { name: string; value: string }[];
        carrier: unknown;
      };
      expect(Object.keys(input).sort()).toEqual(['carrier', 'entries']);
      expect(input.entries).toEqual(
        expect.arrayContaining([
          { name: 'locale', value: 'en' },
          { name: 'given_name', value: 'Ada' }
        ])
      );
      expect(input.carrier).toMatchObject({ flowId: FLOW_ID, locale: 'en' });
      expect(state.resume.resolvePublicReservationResume).toHaveBeenCalledWith(
        { keyId: expect.any(String), hash: expect.any(String) },
        'en'
      );
    });

    it('checks the durable handoff first for recovery and again when completing', async () => {
      resolveResume();
      handler();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);
      await send({ resume: 'valid' });

      const calls =
        state.paymentRepository.verifyPublicPaymentDetailsHandoff.mock.calls;
      expect(calls).toHaveLength(2);
      const [recovery, completion] = calls.map((call) => call[0]) as {
        proofId: string;
        proofKind: string;
        protocolId: string;
        correlationId: string;
      }[];
      expect(recovery).toEqual({
        proofId: FLOW_ID,
        proofKind: DETAILS_KIND,
        protocolId: OPERATION,
        correlationId: expect.any(String)
      });
      expect(completion).toEqual(recovery);
      expect([...storedClaims().values()][0]?.correlationId).toBe(
        recovery!.correlationId
      );
    });

    it('uses the guard policy for the operation and a 128 KiB body limit', async () => {
      resolveResume();
      handler();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);
      await send({ resume: 'valid' });
      expect(guardPortOptions).toHaveLength(1);
      expect(guardPortOptions[0]!.policies).toEqual({
        [OPERATION]: {
          windowSeconds: 60,
          maxRequests: 20,
          idempotencyTtlSeconds: 86_400,
          maxRetryAfterSeconds: 60
        }
      });
      // A key of its own, so only the body limit can reject it.
      const oversized = await send({
        resume: 'valid',
        key: 'c0a80121-7ac0-4e1c-9a3f-0d3b5c1e2f40',
        fields: [...detailsFields(), ['special_wishes', 'x'.repeat(130 * 1024)]]
      });
      expect(expectFailure(oversized.result, 400)).toMatchObject({
        formError: 'rejected'
      });
      expect(guardAudit).toContainEqual(
        expect.objectContaining({
          outcome: 'rejected',
          facts: { bodyWithinLimit: false }
        })
      );
    });
  });

  describe('process-loss recovery', () => {
    it('completes from a recovered durable marker without invoking the operation', async () => {
      resolveResume();
      const operation = handler();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff.mockResolvedValue(
        true
      );
      const { result, written, headers } = await send({ resume: 'valid' });

      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking/payment'
      });
      expect(headers).toEqual({ 'cache-control': 'no-store' });
      expect(written).toEqual([]);
      expect(operation).not.toHaveBeenCalled();
      const stored = [...storedClaims().values()][0]!;
      expect(stored.response?.status).toBe(200);
    });

    it('logs the guard stage and releases the claim when the recovery check throws', async () => {
      resolveResume();
      const operation = handler();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff
        .mockRejectedValueOnce(new Error('database down'))
        .mockResolvedValue(true);
      const { result } = await send({ resume: 'valid' });

      expect(expectFailure(result, 503)).toEqual({
        success: false,
        formError: 'temporary',
        values: expect.objectContaining({ given_name: 'Ada' }),
        termsAcknowledged: true,
        retryIdempotencyKey: KEY
      });
      expect(consoleError).toHaveBeenCalledWith(
        '[carlinacms.booking.public] unavailable at guard'
      );
      expect(claimStatuses()).toEqual(['retryable']);

      // The same submission recovers the earlier commit under the same claim.
      const second = await send({ resume: 'valid' });
      expect(second.result).toMatchObject({
        kind: 'redirect',
        location: '/en/booking/payment'
      });
      expect(operation).not.toHaveBeenCalled();
      expect(claimStatuses()).toEqual(['completed']);
    });

    it('does not offer the key of a claim that could not be released', async () => {
      resolveResume();
      handler();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff.mockRejectedValue(
        new Error('database down')
      );
      failClaimWrites();
      const { result } = await send({ resume: 'valid' });

      expect(expectFailure(result, 503)).toEqual({
        success: false,
        formError: 'temporary',
        values: expect.objectContaining({ given_name: 'Ada' }),
        termsAcknowledged: true
      });
      expect(claimStatuses()).toEqual(['claimed']);
    });

    it('answers 503 when the recovered completion cannot be proven durable', async () => {
      resolveResume();
      const operation = handler();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);
      const { result, written } = await send({ resume: 'valid' });

      expect(expectFailure(result, 503)).toMatchObject({
        success: false,
        formError: 'temporary',
        termsAcknowledged: true
      });
      expect(operation).not.toHaveBeenCalled();
      expect(written).toEqual([]);
    });
  });

  describe('locale and configuration', () => {
    it('answers 400 for an invalid route locale', async () => {
      const operation = handler();
      const { result } = await send({ params: { locale: 'EN!' } });
      expect(expectFailure(result, 400)).toEqual({
        success: false,
        formError: 'rejected'
      });
      expect(operation).not.toHaveBeenCalled();
      expect(guardPortOptions).toHaveLength(0);
    });

    it('answers 400 for a locale the site does not install', async () => {
      const { result } = await send({ locale: 'de' });
      expect(expectFailure(result, 400)).toEqual({
        success: false,
        formError: 'rejected'
      });
      expect(guardPortOptions).toHaveLength(0);
    });

    it('answers 503 when the locale lookup throws', async () => {
      state.localeFailure = new Error('settings read failed');
      const { result } = await send({ resume: 'valid' });
      expect(expectFailure(result, 503)).toEqual({
        success: false,
        formError: 'temporary'
      });
      expect(consoleError).toHaveBeenCalledWith(
        '[carlinacms.booking.public] unavailable at guard'
      );
    });

    it('answers 503 when a legal document is no longer published', async () => {
      state.consentEvidence.readPublishedDocumentVersion.mockResolvedValue({
        ok: false
      });
      const { result } = await send({ resume: 'valid' });
      expect(expectFailure(result, 503)).toEqual({
        success: false,
        formError: 'temporary'
      });
      expect(guardPortOptions).toHaveLength(0);
    });

    it('answers 503 when the guard ports cannot be created', async () => {
      failGuardPortCreation();
      const { result } = await send({ resume: 'valid' });
      expect(expectFailure(result, 503)).toEqual({
        success: false,
        formError: 'temporary'
      });
      expect(consoleError).toHaveBeenCalledWith(
        '[carlinacms.booking.public] unavailable at guard'
      );
    });
  });

  describe('guard mapping', () => {
    it('answers 429 with a bounded retry-after header when rate limited', async () => {
      rateLimit(OPERATION, 30);
      const operation = handler();
      const { result, headers } = await send({ resume: 'valid' });
      expect(expectFailure(result, 429)).toEqual({
        success: false,
        formError: 'temporary'
      });
      expect(headers['retry-after']).toBe('30');
      expect(operation).not.toHaveBeenCalled();
    });

    it('answers 400 when the CSRF token does not match', async () => {
      const operation = handler();
      const { result, written } = await send({
        resume: 'valid',
        csrf: 'mismatch'
      });
      expect(expectFailure(result, 400)).toEqual({
        success: false,
        formError: 'rejected'
      });
      expect(written).toEqual([]);
      expect(operation).not.toHaveBeenCalled();
    });

    it('answers 400 when the CSRF cookie is missing', async () => {
      const { result } = await send({ resume: 'valid', csrf: 'missing' });
      expect(expectFailure(result, 400)).toEqual({
        success: false,
        formError: 'rejected'
      });
    });
  });

  describe('resume cookie and form checks', () => {
    it('answers 400 with the form presentation when the hidden locale differs', async () => {
      resolveResume();
      const operation = handler();
      const { result, written } = await send({
        resume: 'valid',
        fields: detailsFields('pl')
      });
      const data = expectFailure(result, 400);
      expect(data).toMatchObject({
        success: false,
        formError: 'rejected',
        termsAcknowledged: true
      });
      expect((data.values as Record<string, string>).given_name).toBe('Ada');
      expect(operation).not.toHaveBeenCalled();
      expect(written).toEqual([]);
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
    });

    it('answers 400 without clearing anything when there is no resume cookie', async () => {
      const operation = handler();
      const { result, written } = await send({ resume: 'none' });
      expect(expectFailure(result, 400)).toMatchObject({
        success: false,
        formError: 'rejected',
        termsAcknowledged: true
      });
      expect(written).toEqual([]);
      expect(operation).not.toHaveBeenCalled();
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
    });

    it('clears a malformed resume cookie and answers 400', async () => {
      const operation = handler();
      const { result, written } = await send({ resume: 'malformed' });
      expect(expectFailure(result, 400)).toMatchObject({
        formError: 'rejected'
      });
      expect(resumeCookieCleared(written)).toBe(true);
      expect(written).toHaveLength(1);
      expect(operation).not.toHaveBeenCalled();
    });

    it('clears the cookie and answers 400 when it resolves to nothing', async () => {
      const operation = handler();
      state.resume.resolvePublicReservationResume.mockResolvedValue(NOT_FOUND);
      const { result, written } = await send({ resume: 'valid' });
      expect(expectFailure(result, 400)).toMatchObject({
        formError: 'rejected'
      });
      expect(resumeCookieCleared(written)).toBe(true);
      expect(operation).not.toHaveBeenCalled();
      expect(
        state.paymentRepository.verifyPublicPaymentDetailsHandoff
      ).not.toHaveBeenCalled();
    });

    it('keeps the cookie and releases the claim while the flow is unavailable, so the same submission runs again', async () => {
      const operation = handler();
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        UNAVAILABLE
      );
      const first = await send({ resume: 'valid' });
      expect(expectFailure(first.result, 503)).toMatchObject({
        formError: 'temporary',
        retryIdempotencyKey: KEY
      });
      expect(first.written).toEqual([]);
      expect(claimStatuses()).toEqual(['retryable']);
      expect(operation).not.toHaveBeenCalled();

      resolveResume();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);
      const second = await send({ resume: 'valid' });
      expect(second.result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking/payment'
      });
      expect(operation).toHaveBeenCalledTimes(1);
    });

    it('clears the cookie and answers 400 when the resolution has no carrier', async () => {
      const operation = handler();
      state.resume.resolvePublicReservationResume.mockResolvedValue(
        bookingOk({
          review: review('provide-payment-details'),
          preparation: {}
        })
      );
      const { result, written } = await send({ resume: 'valid' });
      expect(expectFailure(result, 400)).toMatchObject({
        formError: 'rejected'
      });
      expect(resumeCookieCleared(written)).toBe(true);
      expect(operation).not.toHaveBeenCalled();
    });
  });

  describe('operation results', () => {
    beforeEach(() => {
      resolveResume();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff.mockResolvedValue(
        false
      );
    });

    it('answers 400 when the result has the wrong completion code', async () => {
      handler({
        ok: true,
        data: {
          code: 'other_code',
          durableHandoffProof: { id: FLOW_ID, kind: DETAILS_KIND }
        }
      });
      const { result, written } = await send({ resume: 'valid' });
      expect(expectFailure(result, 400)).toMatchObject({
        formError: 'rejected'
      });
      expect(written).toEqual([]);
    });

    it('answers 400 when the proof kind is wrong', async () => {
      handler({
        ok: true,
        data: {
          code: DETAILS_CODE,
          durableHandoffProof: {
            id: FLOW_ID,
            kind: 'booking-reservation-handoff'
          }
        }
      });
      const { result } = await send({ resume: 'valid' });
      expect(expectFailure(result, 400)).toMatchObject({
        formError: 'rejected'
      });
    });

    it('answers 422 with the visible field errors, terms evidence included', async () => {
      handler({
        ok: false,
        fields: {
          given_name: 'required',
          'legal.terms.evidence': 'required'
        }
      });
      const { result } = await send({ resume: 'valid' });
      expect(expectFailure(result, 422)).toEqual({
        success: false,
        fieldErrors: {
          given_name: 'required',
          'legal.terms.evidence': 'required'
        },
        values: expect.objectContaining({ given_name: 'Ada' }),
        termsAcknowledged: true
      });
    });

    it('answers 400 when a failed result names a field the form does not show', async () => {
      handler({ ok: false, fields: { hold_id: 'required' } });
      const { result } = await send({ resume: 'valid' });
      expect(expectFailure(result, 400)).toMatchObject({
        formError: 'rejected'
      });
    });

    it('answers 503 and releases the claim for a transient failure', async () => {
      const operation = vi.fn(async () => {
        throw BOOKING_TRANSIENT;
      });
      state.operations.set(OPERATION, operation);
      const { result } = await send({ resume: 'valid' });
      // The key is read before the retry consumes the request, as `confirm`
      // does, so the form resubmits with the key of the released claim.
      const data = expectFailure(result, 503);
      expect(data).toEqual({
        success: false,
        formError: 'temporary',
        values: expect.objectContaining({ given_name: 'Ada' }),
        termsAcknowledged: true,
        retryIdempotencyKey: KEY
      });
      expect(claimStatuses()).toEqual(['retryable']);
    });

    it('answers 400 for any other thrown error and stores the failure', async () => {
      state.operations.set(
        OPERATION,
        vi.fn(async () => {
          throw new Error('boom');
        })
      );
      const { result } = await send({ resume: 'valid' });
      expect(expectFailure(result, 400)).toEqual({
        success: false,
        formError: 'rejected',
        values: expect.any(Object),
        termsAcknowledged: true
      });
      expect(storedClaims().size).toBe(1);
    });
  });

  describe('replay of a stored success', () => {
    async function firstSuccess() {
      resolveResume();
      const operation = handler();
      state.paymentRepository.verifyPublicPaymentDetailsHandoff
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);
      const first = await send({ resume: 'valid' });
      expect(first.result.kind).toBe('redirect');
      state.resume.resolvePublicReservationResume.mockClear();
      return operation;
    }

    it('redirects to the payment page again without running the operation', async () => {
      const operation = await firstSuccess();
      const { result, written, headers } = await send({ resume: 'valid' });
      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking/payment'
      });
      expect(headers).toEqual({ 'cache-control': 'no-store' });
      expect(written).toEqual([]);
      expect(operation).toHaveBeenCalledTimes(1);
    });

    // DECLINED FINDING 2 (PR #37): pinned as is for P5.5 to decide.
    it('redirects on replay without any resume cookie and never resolves the resume', async () => {
      await firstSuccess();
      const { result, written } = await send({ resume: 'none' });
      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/en/booking/payment'
      });
      expect(written).toEqual([]);
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
    });

    // DECLINED FINDING 2 (PR #37): pinned as is for P5.5 to decide.
    it('replays when posted to another locale route, because key and payload omit the route locale', async () => {
      const operation = await firstSuccess();
      const { result, written } = await send({
        path: '/pl/booking?/prepare-payment-details',
        params: { locale: 'pl' },
        resume: 'none'
      });
      expect(result).toEqual({
        kind: 'redirect',
        status: 303,
        location: '/pl/booking/payment'
      });
      expect(written).toEqual([]);
      expect(
        state.resume.resolvePublicReservationResume
      ).not.toHaveBeenCalled();
      expect(operation).toHaveBeenCalledTimes(1);
    });
  });
});
