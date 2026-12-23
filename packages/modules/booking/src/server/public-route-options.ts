import { error, type RequestEvent } from '@sveltejs/kit';
import type {
  SiteComposition,
  SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import type { ServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import {
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  BOOKING_PUBLIC_RESERVATION_FORM_FIELDS
} from '../public/contracts';
import type {
  BookingPublicReservationRuntime,
  BookingServices
} from './contribution';
import type { BookingPaymentCollectionSelection } from './payment-collection';
import type { BookingPublicPaymentTokenResolution } from './payment-domain';
import type { BookingPublicPaymentCoordinator } from './public-payment-coordinator';
import type { BookingPublicReservationResumeReview } from './public-reservation-coordinator';
import type { BookingPublicReservationResumeCarrier } from './public-reservation-resume';

/**
 * The options of Booking's public page and payment route factories. Each
 * option is a contract a site may rely on across upgrades: it names a point
 * in the flow and what the site may change there, and nothing else. A site
 * that needs more than these keeps its own route handler.
 */

/** What the booking page and payment factories need from the site. */
export interface BookingPublicFlowSite {
  readonly composition: Pick<SiteComposition, 'services'>;
  /** The site's selected Booking contribution. */
  readonly contribution: SiteContribution<unknown, BookingServices>;
  /** The site database the public-protocol guard stores its claims in. */
  readonly database: () => unknown;
  /** The site's operation registry, read per request. */
  readonly operationRegistry: () => ServerOperationRegistry;
}

/** The booking page's actions. */
export type BookingPublicActionName =
  'offer' | 'submit' | 'prepare-payment-details' | 'confirm';

/** The two guest flows a booking page mounts. */
export type BookingPublicFlow = 'payment' | 'request';

/** What a site hook learns about the request it runs in. */
export interface BookingPublicRouteContext {
  readonly event: RequestEvent;
  readonly runtime: BookingPublicReservationRuntime;
  /** The route's locale, already checked against the installed locales. */
  readonly locale: string;
}

/**
 * A form field the site adds to Booking's public forms, such as a payment
 * method. Booking never sees it: the factory reads and strips it before the
 * route locale is matched and before the operation runs.
 */
export interface BookingPublicExtraField<Value = unknown> {
  /** A form field name Booking does not use. */
  readonly name: string;
  /**
   * The longest value kept for the form's presentation after a refusal and
   * disclosed with a 422's field errors.
   */
  readonly maxLength: number;
  /**
   * The booking page actions that accept the field. The payment start accepts
   * every field it is given, as its only domain entries.
   */
  readonly actions: readonly BookingPublicActionName[];
  /**
   * Reads the one submitted value. `undefined` refuses the request the way a
   * mismatched route locale is refused: the guard completes as a failure and
   * the form keeps its presentation.
   */
  parse(
    value: string,
    context: BookingPublicRouteContext
  ): Value | undefined | Promise<Value | undefined>;
}

/** The extra fields' parsed values, by field name. */
export type BookingPublicExtraFieldValues = Readonly<Record<string, unknown>>;

/** The keys a hook's result may leave out. */
type BookingPublicOptionalKeys<T> = {
  [K in keyof T]-?: Record<never, never> extends Pick<T, K> ? K : never;
}[keyof T];

type BookingPublicMergedOne<TData, TExtra> = Omit<TData, keyof TExtra> & {
  [K in Exclude<keyof TExtra, BookingPublicOptionalKeys<TExtra>>]: TExtra[K];
} & {
  [K in BookingPublicOptionalKeys<TExtra> & keyof TData]: TData[K] | TExtra[K];
} & {
  [K in Exclude<BookingPublicOptionalKeys<TExtra>, keyof TData>]?: TExtra[K];
};

/**
 * The route data with a hook's fields merged over it, as the runtime merge
 * does: a field the hook always returns replaces the route's field of that
 * name, and a field it may leave out keeps the route's type beside its own.
 * Each member of a union of data or of hook results is merged on its own.
 * With no fields the data type is unchanged.
 */
export type BookingPublicMergedData<
  TData,
  TExtra extends Record<string, unknown>
> = TData extends unknown
  ? TExtra extends unknown
    ? keyof TExtra extends never
      ? TData
      : BookingPublicMergedOne<TData, TExtra>
    : never
  : never;

export function mergeBookingPublicData<
  TData extends object,
  TExtra extends Record<string, unknown>
>(data: TData, extra: TExtra): BookingPublicMergedData<TData, TExtra> {
  // The conditional type cannot be checked against a spread of type
  // parameters; the tests in booking-route-factory-types pin what it means.
  return { ...data, ...extra } as unknown as BookingPublicMergedData<
    TData,
    TExtra
  >;
}

/**
 * Reads the selected Booking contribution's services, answering 503 with the
 * route's message and logging the cause once when the site configuration is
 * invalid. Configuration messages name settings, never their values, so the
 * message is safe to log.
 */
export function bookingPublicServices<TServices>(
  site: {
    readonly composition: Pick<SiteComposition, 'services'>;
    readonly contribution: SiteContribution<unknown, TServices>;
  },
  unavailableMessage: string
): TServices {
  try {
    return site.composition.services(site.contribution);
  } catch (cause) {
    console.error(
      `[carlinacms.booking.public] configuration unavailable: ${
        cause instanceof Error ? cause.message : 'unknown error'
      }`
    );
    throw error(503, unavailableMessage);
  }
}

/** The booking page's `load` stages a `decorate` hook is called with. */
export type BookingPublicPageStage = 'offer' | 'review';

export interface BookingPublicPageOptions<
  TFlow extends BookingPublicFlow = BookingPublicFlow,
  TDecorate extends Record<string, unknown> = Record<never, never>
> extends BookingPublicFlowSite {
  /**
   * `payment`: offer, then payment details, then the hosted payment
   * (`offer`, `prepare-payment-details`, `confirm`). `request`: offer, then a
   * reservation request without payment (`offer`, `submit`, `confirm`).
   */
  readonly flow: TFlow;
  /**
   * Reads one published legal document. The page refuses to take bookings
   * while a document the Booking policy names is not published in exactly the
   * configured code, version and locale.
   */
  readonly legalDocuments: BookingLegalDocumentReader;
  /**
   * How far ahead the availability calendar reads, in days. Omitted, the
   * availability service's own default applies.
   */
  readonly availabilityHorizonDays?: number;
  readonly extraFields?: readonly BookingPublicExtraField[];
  /**
   * Runs after an action completed successfully, on the normal and the
   * recovered path, once the factory has set its own cookies and headers and
   * immediately before the redirect. Not on a replay or a failure. It is best
   * effort and runs at most once per completed success: a rejected hook is
   * logged without guest data and never turns the completed booking into an
   * error or stops its redirect. On a recovered path it gets the fields as
   * they parse now, and is skipped when they no longer parse.
   */
  readonly afterSuccess?: (
    context: BookingPublicRouteContext & {
      readonly action: BookingPublicActionName;
      readonly fields: BookingPublicExtraFieldValues;
    }
  ) => void | Promise<void>;
  /**
   * Runs at the end of `load`; its result is merged over the page data, so
   * it may add view fields or replace one. The result's type is the page's
   * load data too, so a site's `+page.svelte` sees the fields it adds; let
   * TypeScript infer the factory's type arguments, since passing them
   * explicitly leaves this hook's result type at its default. A hook that
   * throws answers the page's 503, except SvelteKit's `redirect` and `error`,
   * which pass through as they do from any `load`.
   */
  readonly decorate?: (
    context: BookingPublicRouteContext & {
      readonly stage: BookingPublicPageStage;
      readonly data: Readonly<Record<string, unknown>>;
    }
  ) => TDecorate | Promise<TDecorate>;
}

export interface BookingLegalDocument {
  readonly documentCode: string;
  readonly versionLabel: string;
  readonly locale: string;
}

/** The published document, or `undefined` when it is not publicly readable. */
export type BookingLegalDocumentReader = (
  document: BookingLegalDocument
) => Promise<BookingLegalDocument | undefined>;

/** A handoff the payment collection answers `payment/start` with. */
export type BookingPaymentCollectionHandoff = Awaited<
  ReturnType<BookingPublicPaymentCoordinator['collect']>
>;

export interface BookingPaymentStartOptions extends Omit<
  BookingPublicFlowSite,
  'composition'
> {
  /** The start route also resolves the payment collection capability. */
  readonly composition: Pick<SiteComposition, 'services' | 'container'>;
  /** The only domain entries the start form may carry. */
  readonly extraFields?: readonly BookingPublicExtraField[];
  /**
   * Chooses the payment collection for this request, after recovery and
   * before the operation. `hosted` is the runtime's hosted selection, if it
   * has one. Any other answer must be issued by
   * `issueBookingPaymentCollectionSelection` or
   * `issueBookingPaymentCollectionSelectionForPolicy`
   * (`@carlinacms/module-booking/server/payment-collection`): the payment
   * operation refuses a plain object with the same fields. `null` refuses the
   * request. With this option, a runtime that has payment steps but no hosted
   * selection is accepted.
   */
  readonly collectionFor?: (
    context: BookingPublicRouteContext & {
      readonly fields: BookingPublicExtraFieldValues;
      readonly hosted: BookingPaymentCollectionSelection | undefined;
      readonly carrier: BookingPublicReservationResumeCarrier;
    }
  ) => Promise<BookingPaymentCollectionSelection | null>;
  /**
   * The site path to answer with a 303 for a handoff other than a hosted
   * redirect, such as a bank transfer. `undefined` keeps the default answer:
   * a browser's form post goes back to the payment page, with
   * `?notice=retry` or `?notice=refused` except for a bank transfer, and any
   * other request gets 503 for `retry` or 400 for anything else.
   */
  readonly handoffTarget?: (context: {
    readonly handoff: Exclude<
      BookingPaymentCollectionHandoff,
      { readonly kind: 'redirect' }
    >;
    readonly locale: string;
  }) => string | undefined;
  /**
   * Runs immediately before the 303 to a hosted collection URL, on the
   * normal, replay and recovery paths alike, and is awaited. Not before a
   * `handoffTarget` redirect. Best effort: the hosted checkout already exists,
   * so a hook that throws is logged and the guest is still redirected.
   */
  readonly beforeHostedRedirect?: (event: RequestEvent) => void | Promise<void>;
}

/**
 * Why the guest is back on the payment page after `payment/start` did not send
 * them to a payment, in the page data's `notice`. No attempt behind a notice
 * charged the guest.
 *
 * - `retry`: a temporary failure, or a form that had gone stale.
 * - `pending`: an earlier submission is still being processed. The page has a
 *   form only if the payment already exists.
 * - `refused`: the start would not take this submission.
 * - `ended`: nothing is left to pay for in this session. The page has no form.
 */
export type BookingPaymentPageNotice =
  'retry' | 'pending' | 'refused' | 'ended';

/** The payment page's branches a `decorate` hook is called with. */
export type BookingPaymentPageBranch =
  'awaiting-payment' | 'needs-assistance' | 'prepared';

export interface BookingPaymentPageOptions<
  TDecorate extends Record<string, unknown> = Record<never, never>,
  TSiteView extends Record<string, unknown> = never
> extends BookingPublicFlowSite {
  /**
   * As on the booking page, with the branch in place of the stage. `review` is
   * the resolved resume review when the page has one: on the `prepared`
   * branch it carries the commercial terms the page is about to pay for, so a
   * hook need not resolve the resume token again. It is `undefined` on the
   * other branches.
   */
  readonly decorate?: (
    context: BookingPublicRouteContext & {
      readonly branch: BookingPaymentPageBranch;
      readonly data: Readonly<Record<string, unknown>>;
      readonly review: BookingPublicReservationResumeReview | undefined;
    }
  ) => TDecorate | Promise<TDecorate>;
  /**
   * Called once the payment resolves, before the hosted branches. A view it
   * returns is the page's answer, merged over the locale and empty transport
   * fields: the site renders a payment it collects itself. Its fields reach
   * the page's load data too. Like `decorate`, a hook that throws answers the
   * page's 503, except SvelteKit's `redirect` and `error`, which pass through.
   */
  readonly siteCollectionView?: (
    context: BookingPublicRouteContext & {
      readonly payment: BookingPublicPaymentTokenResolution;
    }
  ) => Promise<TSiteView | undefined>;
}

const reservedFieldNames: ReadonlySet<string> = new Set([
  ...Object.values(BOOKING_PUBLIC_RESERVATION_FORM_FIELDS),
  ...Object.values(BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS),
  // Assigning these on a plain record would not create an own property (or
  // would replace the record's prototype), so a declared field could never
  // behave like any other key.
  '__proto__',
  'constructor',
  'prototype'
]);

/**
 * Refuses, when a factory is created, an extra field whose name Booking uses
 * or another extra field already has, or whose bound is not a positive
 * integer.
 */
export function assertBookingPublicExtraFields(
  fields: readonly BookingPublicExtraField[]
): void {
  const seen = new Set<string>();
  for (const field of fields) {
    if (
      !field.name ||
      reservedFieldNames.has(field.name) ||
      field.name.startsWith(BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.legalPrefix)
    )
      throw new TypeError(
        `The extra field "${field.name}" uses a name Booking reserves.`
      );
    if (seen.has(field.name))
      throw new TypeError(`The extra field "${field.name}" is declared twice.`);
    if (!Number.isInteger(field.maxLength) || field.maxLength < 1)
      throw new TypeError(
        `The extra field "${field.name}" needs a positive maxLength.`
      );
    seen.add(field.name);
  }
}

type FormEntry = { readonly name: string; readonly value: string };

/**
 * The extra fields an action accepts, taken from the parsed form without
 * running any site code: each declared field must be submitted exactly once.
 * Returns the submitted values and the entries without them, or `undefined`
 * to refuse the request.
 */
export type BookingPublicSubmittedExtraFields = Readonly<{
  submitted: readonly (readonly [string, string])[];
  entries: readonly FormEntry[];
}>;

export function splitBookingPublicExtraFields(
  entries: readonly FormEntry[],
  fields: readonly BookingPublicExtraField[]
): BookingPublicSubmittedExtraFields | undefined {
  const submitted: (readonly [string, string])[] = [];
  for (const field of fields) {
    const matching = entries.filter((entry) => entry.name === field.name);
    if (matching.length !== 1) return undefined;
    submitted.push(Object.freeze([field.name, matching[0]!.value] as const));
  }
  const names = new Set(fields.map((field) => field.name));
  return Object.freeze({
    submitted: Object.freeze(submitted),
    entries: Object.freeze(entries.filter((entry) => !names.has(entry.name)))
  });
}

/**
 * Runs each declared field's `parse` on its submitted value. Returns the
 * parsed values, or `undefined` when a parse refuses; a parse that throws
 * propagates, so the caller can treat it as a temporary failure.
 */
export async function parseBookingPublicExtraFields(
  split: BookingPublicSubmittedExtraFields,
  fields: readonly BookingPublicExtraField[],
  context: BookingPublicRouteContext
): Promise<BookingPublicExtraFieldValues | undefined> {
  const values: [string, unknown][] = [];
  for (const [index, field] of fields.entries()) {
    const parsed = await field.parse(split.submitted[index]![1], context);
    if (parsed === undefined) return undefined;
    values.push([field.name, parsed]);
  }
  // Every declared name is an own property, even one a plain assignment
  // would treat as the record's prototype.
  return Object.freeze(Object.fromEntries(values));
}

/**
 * Reads the extra fields an action accepts from the parsed form: each must
 * be submitted exactly once and parse. Returns the parsed values and the
 * entries without them, or `undefined` to refuse the request.
 */
export async function readBookingPublicExtraFields(
  entries: readonly FormEntry[],
  fields: readonly BookingPublicExtraField[],
  context: BookingPublicRouteContext
): Promise<
  | Readonly<{
      values: BookingPublicExtraFieldValues;
      entries: readonly FormEntry[];
    }>
  | undefined
> {
  const split = splitBookingPublicExtraFields(entries, fields);
  if (!split) return undefined;
  const values = await parseBookingPublicExtraFields(split, fields, context);
  if (!values) return undefined;
  return Object.freeze({ values, entries: split.entries });
}

/** The extra fields one booking page action accepts. */
export function bookingPublicExtraFieldsFor(
  fields: readonly BookingPublicExtraField[] | undefined,
  action: BookingPublicActionName
): readonly BookingPublicExtraField[] {
  return (fields ?? []).filter((field) => field.actions.includes(action));
}
