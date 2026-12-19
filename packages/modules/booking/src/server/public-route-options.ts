import type { RequestEvent } from '@sveltejs/kit';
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

/** The booking page's `load` stages a `decorate` hook is called with. */
export type BookingPublicPageStage = 'offer' | 'review';

export interface BookingPublicPageOptions extends BookingPublicFlowSite {
  /**
   * `payment`: offer, then payment details, then the hosted payment
   * (`offer`, `prepare-payment-details`, `confirm`). `request`: offer, then a
   * reservation request without payment (`offer`, `submit`, `confirm`).
   */
  readonly flow: 'payment' | 'request';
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
   * recovered path, before the redirect. Not on a replay or a failure.
   */
  readonly afterSuccess?: (
    context: BookingPublicRouteContext & {
      readonly action: BookingPublicActionName;
      readonly fields: BookingPublicExtraFieldValues;
    }
  ) => void | Promise<void>;
  /**
   * Runs at the end of `load`; its result is merged over the page data, so
   * it may add view fields or replace one.
   */
  readonly decorate?: (
    context: BookingPublicRouteContext & {
      readonly stage: BookingPublicPageStage;
      readonly data: Readonly<Record<string, unknown>>;
    }
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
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
   * has one. `null` refuses the request. With this option, a runtime that has
   * payment steps but no hosted selection is accepted.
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
   * 503 for `retry`, 400 for anything else.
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
   * normal, replay and recovery paths alike. Not before a `handoffTarget`
   * redirect.
   */
  readonly beforeHostedRedirect?: (event: RequestEvent) => void;
}

/** The payment page's branches a `decorate` hook is called with. */
export type BookingPaymentPageBranch =
  'awaiting-payment' | 'needs-assistance' | 'prepared';

export interface BookingPaymentPageOptions extends BookingPublicFlowSite {
  /** As on the booking page, with the branch in place of the stage. */
  readonly decorate?: (
    context: BookingPublicRouteContext & {
      readonly branch: BookingPaymentPageBranch;
      readonly data: Readonly<Record<string, unknown>>;
    }
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  /**
   * Called once the payment resolves, before the hosted branches. A view it
   * returns is the page's answer, merged over the locale and empty transport
   * fields: the site renders a payment it collects itself.
   */
  readonly siteCollectionView?: (
    context: BookingPublicRouteContext & {
      readonly payment: BookingPublicPaymentTokenResolution;
    }
  ) => Promise<Record<string, unknown> | undefined>;
}

const reservedFieldNames: ReadonlySet<string> = new Set([
  ...Object.values(BOOKING_PUBLIC_RESERVATION_FORM_FIELDS),
  ...Object.values(BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS)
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
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    const submitted = entries.filter((entry) => entry.name === field.name);
    if (submitted.length !== 1) return undefined;
    const parsed = await field.parse(submitted[0]!.value, context);
    if (parsed === undefined) return undefined;
    values[field.name] = parsed;
  }
  const names = new Set(fields.map((field) => field.name));
  return Object.freeze({
    values: Object.freeze(values),
    entries: Object.freeze(entries.filter((entry) => !names.has(entry.name)))
  });
}

/** The extra fields one booking page action accepts. */
export function bookingPublicExtraFieldsFor(
  fields: readonly BookingPublicExtraField[] | undefined,
  action: BookingPublicActionName
): readonly BookingPublicExtraField[] {
  return (fields ?? []).filter((field) => field.actions.includes(action));
}
