import { redirect, type RequestEvent } from '@sveltejs/kit';
import {
  completePublicProtocolRequest,
  createPublicProtocolTransientFailure,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  parsePublicProtocolFormBody,
  publicProtocolBrowserRetryKey,
  publicProtocolReplayCorrelationId,
  retryPublicProtocolRequest
} from '@carlinacms/sveltekit/server/operations/public-protocol';
import {
  createDatabaseBackedPublicProtocolGuardPorts,
  readUniquePublicProtocolCookie,
  type PublicProtocolDatabase
} from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import {
  BOOKING_PUBLIC_RESERVATION_CONFIRM_MAX_FORM_BODY_BYTES,
  BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_MAX_FORM_BODY_BYTES,
  BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OFFER_MAX_FORM_BODY_BYTES,
  BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE,
  BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID
} from '../public';
import {
  bookingAbuseProtection,
  bookingPaymentRepository,
  bookingPublicReservationRuntime,
  type BookingPublicReservationRuntime
} from './contribution';
import type {
  BookingPublicReservationConfirmResult,
  BookingPublicReservationOfferResult,
  BookingPublicReservationPreparePaymentDetailsResult,
  BookingPublicReservationSubmitResult
} from './public-operation';
import { isBookingPublicReservationTransientFailure } from './public-reservation-coordinator';
import {
  bookingPublicFormPolicy,
  bookingPublicProtocolFailure,
  genericActionFailure,
  plainObject,
  preservedFormPresentation,
  reportPublicActionUnavailable,
  responseIsSafeSuccess,
  routeLocaleMatches,
  type BookingPublicFormPolicy,
  type BookingPublicPresentation
} from './public-booking-form';
import {
  bookingLookupUnavailable,
  bookingPath,
  clearResumeCookie,
  configuredBookingActionLocale,
  durableProof,
  paymentPath,
  publicBookingGuard,
  replayResumeCookie,
  resumeCarrier,
  resumeTokenFromRequest,
  successfulBookingResult,
  validLocale,
  type BookingPublicGuardProofKind
} from './public-booking-guard';
import {
  bookingPublicExtraFieldsFor,
  parseBookingPublicExtraFields,
  readBookingPublicExtraFields,
  splitBookingPublicExtraFields,
  type BookingPublicSubmittedExtraFields,
  type BookingPublicActionName,
  type BookingPublicExtraField,
  type BookingPublicExtraFieldValues,
  type BookingPublicPageOptions,
  type BookingPublicRouteContext
} from './public-route-options';

/**
 * The booking page's four actions. `offer` and `confirm` serve both flows;
 * `prepare-payment-details` is the hosted-payment flow's second step and
 * `submit` is the request flow's, with the guard it has always built for
 * itself. Statuses, message keys, cookies, headers and redirect targets are
 * the protocol and change only through a package upgrade.
 */

type FormEntry = { readonly name: string; readonly value: string };

type ActionRefusal = ReturnType<typeof genericActionFailure>;

interface GuardedActionStart {
  readonly runtime: BookingPublicReservationRuntime;
  readonly guarded: Awaited<ReturnType<typeof publicBookingGuard>>;
}

const noExtraFieldValues: BookingPublicExtraFieldValues = Object.freeze({});

function bookingServices(options: BookingPublicPageOptions) {
  return options.composition.services(options.contribution);
}

function actionContext(
  event: RequestEvent,
  runtime: BookingPublicReservationRuntime,
  locale: string
): BookingPublicRouteContext {
  return { event, runtime, locale };
}

async function startGuardedAction(
  options: BookingPublicPageOptions,
  event: RequestEvent,
  locale: string,
  operationId: string,
  maxBodyBytes: number,
  proofKind: BookingPublicGuardProofKind
): Promise<{ readonly failure: ActionRefusal } | GuardedActionStart> {
  try {
    const runtime = bookingPublicReservationRuntime(
      bookingServices(options),
      locale
    );
    if (
      !(await configuredBookingActionLocale(
        locale,
        runtime,
        options.legalDocuments
      ))
    ) {
      return { failure: genericActionFailure(400) };
    }
    const guarded = await publicBookingGuard(
      options,
      event,
      runtime,
      operationId,
      maxBodyBytes,
      proofKind
    );
    return { runtime, guarded };
  } catch {
    return { failure: reportPublicActionUnavailable('guard') };
  }
}

/**
 * The parsed values of the extra fields this action accepts and the form
 * entries without them. `undefined` refuses the request.
 */
async function acceptedFields(
  options: BookingPublicPageOptions,
  action: BookingPublicActionName,
  entries: readonly FormEntry[],
  context: BookingPublicRouteContext
): Promise<
  readonly [BookingPublicExtraFieldValues, readonly FormEntry[]] | undefined
> {
  const extraFields = bookingPublicExtraFieldsFor(options.extraFields, action);
  if (extraFields.length === 0) return [noExtraFieldValues, entries] as const;
  const accepted = await readBookingPublicExtraFields(
    entries,
    extraFields,
    context
  );
  return accepted === undefined
    ? undefined
    : ([accepted.values, accepted.entries] as const);
}

/**
 * A site callback or a recovery check that threw is a temporary failure of its
 * lookup, not a refusal: release the claim through the protocol's retry path
 * and keep the browser's key, as the actions do for a transient operation
 * failure. A callback that returns `undefined` refuses and is handled by the
 * caller.
 */
async function retryAfterLookupFailure(
  guarded: Extract<
    Awaited<ReturnType<typeof publicBookingGuard>>,
    { readonly ok: true }
  >,
  failure: ReturnType<typeof bookingPublicProtocolFailure>,
  presentation: BookingPublicPresentation
) {
  const retryIdempotencyKey = publicProtocolBrowserRetryKey(guarded);
  const retried = await retryPublicProtocolRequest(
    guarded,
    createPublicProtocolTransientFailure()
  );
  return failure(retried, presentation, retryIdempotencyKey);
}

async function reportSuccess(
  options: BookingPublicPageOptions,
  context: BookingPublicRouteContext,
  action: BookingPublicActionName,
  fields: BookingPublicExtraFieldValues
) {
  try {
    await options.afterSuccess?.({ ...context, action, fields });
  } catch {
    // The booking is already complete and a replay will not run the hook
    // again, so its failure is logged and never turned into an error. One line
    // of fixed text: the exception is not read at all, since its fields come
    // from the site's code and could carry guest data or throw themselves.
    console.error(
      `[carlinacms.booking.public] afterSuccess failed for ${action}.`
    );
  }
}

/**
 * `afterSuccess` on a recovered path: the operation committed on an earlier
 * attempt, so the request recovers whatever the site's parsers answer now.
 * The hook still gets the parsed fields when they parse; when they no longer
 * do, it is skipped and one fixed line is logged.
 */
async function reportRecoveredSuccess(
  options: BookingPublicPageOptions,
  context: BookingPublicRouteContext,
  action: BookingPublicActionName,
  fields: readonly BookingPublicExtraField[],
  split: BookingPublicSubmittedExtraFields
): Promise<void> {
  if (!options.afterSuccess) return;
  let values: BookingPublicExtraFieldValues | undefined;
  try {
    values = await parseBookingPublicExtraFields(split, fields, context);
  } catch {
    values = undefined;
  }
  if (values === undefined) {
    console.error(
      `[carlinacms.booking.public] afterSuccess skipped for ${action}: its fields no longer parse.`
    );
    return;
  }
  await reportSuccess(options, context, action, values);
}

export function bookingOfferAction(options: BookingPublicPageOptions) {
  const policy: BookingPublicFormPolicy = bookingPublicFormPolicy(
    options.extraFields ?? []
  );
  return async (event: RequestEvent) => {
    const failure = bookingPublicProtocolFailure(policy, event.setHeaders);
    const locale = event.params.locale;
    if (!validLocale(locale)) return genericActionFailure(400);
    const start = await startGuardedAction(
      options,
      event,
      locale,
      BOOKING_PUBLIC_RESERVATION_OFFER_OPERATION_ID,
      BOOKING_PUBLIC_RESERVATION_OFFER_MAX_FORM_BODY_BYTES,
      BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
    );
    if ('failure' in start) return start.failure;
    const { runtime, guarded } = start;
    if (!guarded.ok) {
      if (guarded.replayed && responseIsSafeSuccess(guarded.response)) {
        const correlationId = publicProtocolReplayCorrelationId(guarded);
        if (!correlationId) return failure(guarded.response);
        const reissued = await replayResumeCookie(
          runtime,
          locale,
          correlationId
        );
        if (reissued.kind === 'match') {
          event.cookies.set(
            runtime.configuration.publicResume.cookie.name,
            reissued.token,
            runtime.configuration.publicResume.cookie
          );
          event.setHeaders({ 'cache-control': 'no-store' });
          redirect(303, bookingPath(locale));
        }
        // The browser may hold the flow this offer created: keep it while
        // the lookup cannot say.
        if (reissued.kind === 'unavailable') return genericActionFailure(503);
        clearResumeCookie(event.cookies, runtime);
        return genericActionFailure(400);
      }
      return failure(guarded.response);
    }
    const form = await parsePublicProtocolFormBody(guarded);
    if (!form.ok) return failure(form.response);
    const presentation = preservedFormPresentation(form.value, policy.bounds);
    const context = actionContext(event, runtime, locale);
    let accepted: Awaited<ReturnType<typeof acceptedFields>>;
    try {
      accepted = await acceptedFields(options, 'offer', form.value, context);
    } catch {
      return retryAfterLookupFailure(guarded, failure, presentation);
    }
    if (accepted === undefined || !routeLocaleMatches(accepted[1], locale)) {
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }

    let previousCarrier;
    const previousToken = resumeTokenFromRequest(event.request, runtime);
    if (previousToken === null) clearResumeCookie(event.cookies, runtime);
    if (previousToken !== undefined && previousToken !== null) {
      const previous = await runtime.resume.resolvePublicReservationResume(
        previousToken,
        locale
      );
      // Going on without the previous carrier would leave its hold beside the
      // new one, so the submission waits until the flow can be read.
      if (bookingLookupUnavailable(previous))
        return retryAfterLookupFailure(guarded, failure, presentation);
      if (successfulBookingResult(previous) && plainObject(previous.data)) {
        previousCarrier = resumeCarrier(previous.data.carrier);
      } else {
        clearResumeCookie(event.cookies, runtime);
      }
    }

    let result: BookingPublicReservationOfferResult;
    try {
      result =
        await invokeGuardedPublicProtocolOperation<BookingPublicReservationOfferResult>(
          guarded,
          {
            entries: accepted[1],
            ...(previousCarrier === undefined ? {} : { previousCarrier })
          }
        );
    } catch (cause) {
      if (isBookingPublicReservationTransientFailure(cause)) {
        const retryIdempotencyKey = publicProtocolBrowserRetryKey(guarded);
        const retried = await retryPublicProtocolRequest(
          guarded,
          createPublicProtocolTransientFailure()
        );
        return failure(retried, presentation, retryIdempotencyKey);
      }
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }
    if (
      !result ||
      result.ok !== true ||
      result.data.durableHandoffProof.kind !==
        BOOKING_PUBLIC_RESERVATION_OFFER_HANDOFF_PROOF_KIND
    ) {
      return failure(
        await completePublicProtocolRequest(guarded, {
          ok: false,
          ...(result?.ok === false && result.fields
            ? { fieldErrors: result.fields }
            : {})
        }),
        presentation
      );
    }
    const completed = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: { status: 200, body: { result: { code: result.data.code } } },
      durableHandoffProof: result.data.durableHandoffProof
    });
    if (!responseIsSafeSuccess(completed))
      return failure(completed, presentation);
    let issuedToken: string;
    try {
      issuedToken = runtime.configuration.publicResume.issue(
        guarded.correlationId
      ).token;
    } catch {
      return reportPublicActionUnavailable('configuration');
    }
    event.cookies.set(
      runtime.configuration.publicResume.cookie.name,
      issuedToken,
      runtime.configuration.publicResume.cookie
    );
    event.setHeaders({ 'cache-control': 'no-store' });
    // The hook runs after the factory's own cookie and headers, so a header it
    // sets cannot reserve one the redirect needs.
    await reportSuccess(options, context, 'offer', accepted[0]);
    redirect(303, bookingPath(locale));
  };
}

export function bookingSubmitAction(options: BookingPublicPageOptions) {
  const policy: BookingPublicFormPolicy = bookingPublicFormPolicy(
    options.extraFields ?? []
  );
  return async (event: RequestEvent) => {
    const failure = bookingPublicProtocolFailure(policy, event.setHeaders);
    const locale = event.params.locale;
    if (!validLocale(locale)) return genericActionFailure(400);

    let runtime: BookingPublicReservationRuntime;
    let guarded: Awaited<ReturnType<typeof publicBookingGuard>>;
    let unavailableStage:
      'configuration' | 'guard-ports' | 'client-address' | 'guard' =
      'configuration';
    try {
      runtime = bookingPublicReservationRuntime(
        bookingServices(options),
        locale
      );
      if (
        !(await configuredBookingActionLocale(
          locale,
          runtime,
          options.legalDocuments
        ))
      ) {
        return genericActionFailure(400);
      }
      const services = bookingServices(options);
      const abuse = bookingAbuseProtection(services);
      const csrfCookie =
        runtime.configuration.publicCsrfProtector.cookieOptions();
      unavailableStage = 'guard-ports';
      const databasePorts = createDatabaseBackedPublicProtocolGuardPorts({
        database: options.database() as unknown as PublicProtocolDatabase,
        canonicalOrigin: runtime.configuration.publicCanonicalOrigin,
        allowLoopbackHttpDevelopment:
          runtime.configuration.publicAllowsLoopbackHttpDevelopment,
        policies: {
          [BOOKING_PUBLIC_RESERVATION_OPERATION_ID]: {
            windowSeconds: 60,
            maxRequests: 20,
            idempotencyTtlSeconds: 24 * 60 * 60,
            maxRetryAfterSeconds: 60
          }
        },
        keyedProtector: runtime.configuration.publicProtocolKeyedProtector,
        durableHandoffVerifier: ({ proof, protocolId, correlationId }) =>
          proof.kind === BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND &&
          services.intake.verifyPublicReservationHandoff(
            {
              proofId: proof.id,
              proofKind: proof.kind,
              protocolId,
              correlationId
            },
            runtime.configuration.systemActor
          )
      });
      unavailableStage = 'client-address';
      const clientAddress = event.getClientAddress();
      unavailableStage = 'guard';
      guarded = await guardPublicProtocolRequest(
        {
          request: event.request,
          operationId: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
          registry: options.operationRegistry(),
          partition: `ip:${clientAddress}`,
          maxBodyBytes: BOOKING_PUBLIC_RESERVATION_MAX_FORM_BODY_BYTES,
          acceptedContentTypes: ['application/x-www-form-urlencoded'],
          cookieAuthenticated: false
        },
        {
          ...databasePorts,
          abuseProof: abuse.proofVerifier,
          csrf: {
            validate: ({ request, submittedToken }) => {
              const csrf = readUniquePublicProtocolCookie(
                request.headers.get('cookie'),
                csrfCookie.name
              );
              return (
                csrf.kind === 'present' &&
                runtime.configuration.publicCsrfProtector.validate(
                  csrf.value,
                  submittedToken
                )
              );
            }
          }
        }
      );
    } catch {
      return reportPublicActionUnavailable(unavailableStage);
    }

    if (!guarded.ok) {
      if (guarded.replayed && responseIsSafeSuccess(guarded.response)) {
        event.setHeaders({ 'cache-control': 'no-store' });
        redirect(303, `${bookingPath(locale)}?submitted=1`);
      }
      return failure(guarded.response);
    }

    const form = await parsePublicProtocolFormBody(guarded);
    if (!form.ok) return failure(form.response);
    const presentation = preservedFormPresentation(form.value, policy.bounds);
    const context = actionContext(event, runtime, locale);
    let accepted: Awaited<ReturnType<typeof acceptedFields>>;
    try {
      accepted = await acceptedFields(options, 'submit', form.value, context);
    } catch {
      return retryAfterLookupFailure(guarded, failure, presentation);
    }
    if (accepted === undefined || !routeLocaleMatches(accepted[1], locale)) {
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }

    let result: BookingPublicReservationSubmitResult;
    try {
      result =
        await invokeGuardedPublicProtocolOperation<BookingPublicReservationSubmitResult>(
          guarded,
          { entries: accepted[1] }
        );
    } catch (cause) {
      if (isBookingPublicReservationTransientFailure(cause)) {
        const retryIdempotencyKey = publicProtocolBrowserRetryKey(guarded);
        const retried = await retryPublicProtocolRequest(
          guarded,
          createPublicProtocolTransientFailure()
        );
        return failure(retried, presentation, retryIdempotencyKey);
      }
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }

    if (
      !result ||
      result.ok !== true ||
      result.data.durableHandoffProof.kind !==
        BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
    ) {
      return failure(
        await completePublicProtocolRequest(guarded, {
          ok: false,
          ...(result?.ok === false && result.fields
            ? { fieldErrors: result.fields }
            : {})
        }),
        presentation
      );
    }

    const completed = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: {
        status: 200,
        body: { result: { code: result.data.code } }
      },
      durableHandoffProof: result.data.durableHandoffProof
    });
    if (responseIsSafeSuccess(completed)) {
      event.setHeaders({ 'cache-control': 'no-store' });
      await reportSuccess(options, context, 'submit', accepted[0]);
      redirect(303, `${bookingPath(locale)}?submitted=1`);
    }
    return failure(completed, presentation);
  };
}

export function bookingPreparePaymentDetailsAction(
  options: BookingPublicPageOptions
) {
  const policy: BookingPublicFormPolicy = bookingPublicFormPolicy(
    options.extraFields ?? []
  );
  return async (event: RequestEvent) => {
    const failure = bookingPublicProtocolFailure(policy, event.setHeaders);
    const locale = event.params.locale;
    if (!validLocale(locale)) return genericActionFailure(400);
    const start = await startGuardedAction(
      options,
      event,
      locale,
      BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
      BOOKING_PUBLIC_RESERVATION_CONFIRM_MAX_FORM_BODY_BYTES,
      BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
    );
    if ('failure' in start) return start.failure;
    const { runtime, guarded } = start;
    if (!guarded.ok) {
      if (guarded.replayed && responseIsSafeSuccess(guarded.response)) {
        event.setHeaders({ 'cache-control': 'no-store' });
        redirect(303, paymentPath(locale));
      }
      return failure(guarded.response);
    }
    const form = await parsePublicProtocolFormBody(guarded);
    if (!form.ok) return failure(form.response);
    const presentation = preservedFormPresentation(form.value, policy.bounds);
    const context = actionContext(event, runtime, locale);
    // Only the form's shape is checked before recovery; the site's parsers run
    // once it is known that no earlier attempt committed, so a lookup that
    // answers differently now cannot refuse a committed step.
    const fields = bookingPublicExtraFieldsFor(
      options.extraFields,
      'prepare-payment-details'
    );
    const split = splitBookingPublicExtraFields(form.value, fields);
    const token = resumeTokenFromRequest(event.request, runtime);
    if (split === undefined) {
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }
    if (
      !routeLocaleMatches(split.entries, locale) ||
      token === undefined ||
      token === null
    ) {
      if (token === null) clearResumeCookie(event.cookies, runtime);
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }
    const active = await runtime.resume.resolvePublicReservationResume(
      token,
      locale
    );
    if (bookingLookupUnavailable(active))
      return retryAfterLookupFailure(guarded, failure, presentation);
    const carrier =
      successfulBookingResult(active) && plainObject(active.data)
        ? resumeCarrier(active.data.carrier)
        : undefined;
    if (!carrier) {
      clearResumeCookie(event.cookies, runtime);
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }

    // First repair a process loss after Booking atomically persisted the
    // details marker. The verifier binds flow, operation, and this exact guard
    // correlation, so CRM/Consent writes never run a second time.
    let recovered: boolean;
    try {
      const paymentRepository = bookingPaymentRepository(
        bookingServices(options)
      );
      recovered = await paymentRepository.verifyPublicPaymentDetailsHandoff({
        proofId: carrier.flowId,
        proofKind:
          BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND,
        protocolId:
          BOOKING_PUBLIC_RESERVATION_PREPARE_PAYMENT_DETAILS_OPERATION_ID,
        correlationId: guarded.correlationId
      });
    } catch {
      reportPublicActionUnavailable('guard');
      return retryAfterLookupFailure(guarded, failure, presentation);
    }
    if (recovered) {
      const completed = await completePublicProtocolRequest(guarded, {
        ok: true,
        response: {
          status: 200,
          body: {
            result: {
              code: BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE
            }
          }
        },
        durableHandoffProof: {
          id: carrier.flowId,
          kind: BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
        }
      });
      if (responseIsSafeSuccess(completed)) {
        event.setHeaders({ 'cache-control': 'no-store' });
        await reportRecoveredSuccess(
          options,
          context,
          'prepare-payment-details',
          fields,
          split
        );
        redirect(303, paymentPath(locale));
      }
      return failure(completed, presentation);
    }

    let values: BookingPublicExtraFieldValues | undefined;
    try {
      values = await parseBookingPublicExtraFields(split, fields, context);
    } catch {
      return retryAfterLookupFailure(guarded, failure, presentation);
    }
    if (values === undefined) {
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }

    let result: BookingPublicReservationPreparePaymentDetailsResult;
    try {
      result =
        await invokeGuardedPublicProtocolOperation<BookingPublicReservationPreparePaymentDetailsResult>(
          guarded,
          { entries: split.entries, carrier }
        );
    } catch (cause) {
      if (isBookingPublicReservationTransientFailure(cause)) {
        const retryIdempotencyKey = publicProtocolBrowserRetryKey(guarded);
        const retried = await retryPublicProtocolRequest(
          guarded,
          createPublicProtocolTransientFailure()
        );
        return failure(retried, presentation, retryIdempotencyKey);
      }
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }
    if (
      !result ||
      result.ok !== true ||
      result.data.code !==
        BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_COMPLETION_CODE ||
      result.data.durableHandoffProof.kind !==
        BOOKING_PUBLIC_RESERVATION_PAYMENT_DETAILS_HANDOFF_PROOF_KIND
    ) {
      return failure(
        await completePublicProtocolRequest(guarded, {
          ok: false,
          ...(result?.ok === false && result.fields
            ? { fieldErrors: result.fields }
            : {})
        }),
        presentation
      );
    }
    const completed = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: { status: 200, body: { result: { code: result.data.code } } },
      durableHandoffProof: result.data.durableHandoffProof
    });
    if (responseIsSafeSuccess(completed)) {
      event.setHeaders({ 'cache-control': 'no-store' });
      await reportSuccess(options, context, 'prepare-payment-details', values);
      redirect(303, paymentPath(locale));
    }
    return failure(completed, presentation);
  };
}

export function bookingConfirmAction(options: BookingPublicPageOptions) {
  const policy: BookingPublicFormPolicy = bookingPublicFormPolicy(
    options.extraFields ?? []
  );
  return async (event: RequestEvent) => {
    const failure = bookingPublicProtocolFailure(policy, event.setHeaders);
    const locale = event.params.locale;
    if (!validLocale(locale)) return genericActionFailure(400);
    const start = await startGuardedAction(
      options,
      event,
      locale,
      BOOKING_PUBLIC_RESERVATION_CONFIRM_OPERATION_ID,
      BOOKING_PUBLIC_RESERVATION_CONFIRM_MAX_FORM_BODY_BYTES,
      BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
    );
    if ('failure' in start) return start.failure;
    const { runtime, guarded } = start;

    const token = resumeTokenFromRequest(event.request, runtime);
    if (token === null) clearResumeCookie(event.cookies, runtime);
    if (!guarded.ok) {
      if (
        guarded.replayed &&
        responseIsSafeSuccess(guarded.response) &&
        token !== undefined &&
        token !== null
      ) {
        const correlationId = publicProtocolReplayCorrelationId(guarded);
        if (correlationId) {
          const recovered =
            await runtime.resume.recoverPublicReservationResumeCompletion(
              token,
              locale,
              correlationId
            );
          if (successfulBookingResult(recovered)) {
            clearResumeCookie(event.cookies, runtime);
            event.setHeaders({ 'cache-control': 'no-store' });
            redirect(303, `${bookingPath(locale)}?submitted=1`);
          }
        }
      }
      return failure(guarded.response);
    }
    const form = await parsePublicProtocolFormBody(guarded);
    if (!form.ok) return failure(form.response);
    const presentation = preservedFormPresentation(form.value, policy.bounds);
    const context = actionContext(event, runtime, locale);
    // As in prepare-payment-details: the form's shape before recovery, the
    // site's parsers only once no earlier attempt committed.
    const fields = bookingPublicExtraFieldsFor(options.extraFields, 'confirm');
    const split = splitBookingPublicExtraFields(form.value, fields);
    if (
      split === undefined ||
      !routeLocaleMatches(split.entries, locale) ||
      token === undefined ||
      token === null
    ) {
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }

    // First make an exact recovery attempt. This is the only path allowed to
    // repair a confirmation committed before its browser response was stored.
    const recovered =
      await runtime.resume.recoverPublicReservationResumeCompletion(
        token,
        locale,
        guarded.correlationId
      );
    if (successfulBookingResult(recovered)) {
      const proof = durableProof(
        plainObject(recovered.data)
          ? recovered.data.durableHandoffProof
          : undefined,
        BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
      );
      if (!proof) {
        return failure(
          await completePublicProtocolRequest(guarded, { ok: false }),
          presentation
        );
      }
      const completed = await completePublicProtocolRequest(guarded, {
        ok: true,
        response: {
          status: 200,
          body: { result: { code: 'reservation_confirmed' } }
        },
        durableHandoffProof: proof
      });
      if (responseIsSafeSuccess(completed)) {
        clearResumeCookie(event.cookies, runtime);
        event.setHeaders({ 'cache-control': 'no-store' });
        await reportRecoveredSuccess(
          options,
          context,
          'confirm',
          fields,
          split
        );
        redirect(303, `${bookingPath(locale)}?submitted=1`);
      }
      return failure(completed, presentation);
    }
    if (bookingLookupUnavailable(recovered))
      return retryAfterLookupFailure(guarded, failure, presentation);

    let values: BookingPublicExtraFieldValues | undefined;
    try {
      values = await parseBookingPublicExtraFields(split, fields, context);
    } catch {
      return retryAfterLookupFailure(guarded, failure, presentation);
    }
    if (values === undefined) {
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }

    const active = await runtime.resume.resolvePublicReservationResume(
      token,
      locale
    );
    if (bookingLookupUnavailable(active))
      return retryAfterLookupFailure(guarded, failure, presentation);
    const carrier =
      successfulBookingResult(active) && plainObject(active.data)
        ? resumeCarrier(active.data.carrier)
        : undefined;
    if (!carrier) {
      clearResumeCookie(event.cookies, runtime);
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }
    let result: BookingPublicReservationConfirmResult;
    try {
      result =
        await invokeGuardedPublicProtocolOperation<BookingPublicReservationConfirmResult>(
          guarded,
          { entries: split.entries, carrier }
        );
    } catch (cause) {
      if (isBookingPublicReservationTransientFailure(cause)) {
        const retryIdempotencyKey = publicProtocolBrowserRetryKey(guarded);
        const retried = await retryPublicProtocolRequest(
          guarded,
          createPublicProtocolTransientFailure()
        );
        return failure(retried, presentation, retryIdempotencyKey);
      }
      return failure(
        await completePublicProtocolRequest(guarded, { ok: false }),
        presentation
      );
    }
    if (
      !result ||
      result.ok !== true ||
      result.data.durableHandoffProof.kind !==
        BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
    ) {
      return failure(
        await completePublicProtocolRequest(guarded, {
          ok: false,
          ...(result?.ok === false && result.fields
            ? { fieldErrors: result.fields }
            : {})
        }),
        presentation
      );
    }
    const completed = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: { status: 200, body: { result: { code: result.data.code } } },
      durableHandoffProof: result.data.durableHandoffProof
    });
    if (responseIsSafeSuccess(completed)) {
      clearResumeCookie(event.cookies, runtime);
      event.setHeaders({ 'cache-control': 'no-store' });
      await reportSuccess(options, context, 'confirm', values);
      redirect(303, `${bookingPath(locale)}?submitted=1`);
    }
    return failure(completed, presentation);
  };
}
