import { isActionFailure, isHttpError, isRedirect } from '@sveltejs/kit';
import { expect } from 'vitest';
import {
  BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS,
  bookingPublicReservationLegalFieldName
} from '@carlinacms/module-booking/public';
import { CLIENT_ADDRESS, ORIGIN, bookingConfigurations } from './state';

/** A cookie as a route wrote it through SvelteKit's `cookies.set`. */
interface WrittenCookie {
  readonly name: string;
  readonly value: string;
  readonly options: Readonly<Record<string, unknown>>;
}

export function cookieHeader(
  cookies:
    Readonly<Record<string, string>> | readonly (readonly [string, string])[]
): string {
  const entries = Array.isArray(cookies)
    ? cookies
    : Object.entries(cookies as Record<string, string>);
  return entries.map(([name, value]) => `${name}=${value}`).join('; ');
}

const bookingConfiguration = (locale = 'en') => bookingConfigurations[locale]!;

/** The real Booking cookie names in this profile (HTTPS, so `__Host-`). */
export function bookingCookieNames(locale = 'en') {
  const configuration = bookingConfiguration(locale);
  return Object.freeze({
    csrf: configuration.publicCsrfProtector.cookieOptions().name,
    resume: configuration.publicResume.cookie.name
  });
}

/** A fresh CSRF token from the real Booking protector. */
export function bookingCsrfToken(locale = 'en'): string {
  return bookingConfiguration(locale).publicCsrfProtector.issue();
}

/** A real resume token and its protected form, as the offer action issues it. */
export function bookingResumeToken(
  correlationId = 'resume-correlation',
  locale = 'en'
) {
  const configuration = bookingConfiguration(locale);
  const issued = configuration.publicResume.issue(correlationId);
  return Object.freeze({
    token: issued.token,
    protected: Object.freeze({ keyId: issued.keyId, hash: issued.hash })
  });
}

/** The offer form's domain fields for a stay, with the hidden locale. */
export function offerFields(locale = 'en'): [string, string][] {
  return [
    ['locale', locale],
    ['arrival', '2027-07-01'],
    ['departure', '2027-07-05'],
    ['adults', '2'],
    ['children', '0'],
    ['pets', '0']
  ];
}

/** The guest-details form's domain fields, legal evidence included. */
export function detailsFields(locale = 'en'): [string, string][] {
  const legal = (requirement: 'terms' | 'privacy', evidence: string) =>
    [
      [
        bookingPublicReservationLegalFieldName(requirement, 'document_code'),
        requirement === 'terms' ? 'terms-and-conditions' : 'privacy-policy'
      ],
      [
        bookingPublicReservationLegalFieldName(requirement, 'version_label'),
        '2026-08-01'
      ],
      [bookingPublicReservationLegalFieldName(requirement, 'locale'), locale],
      [
        bookingPublicReservationLegalFieldName(requirement, 'evidence'),
        evidence
      ]
    ] as [string, string][];
  return [
    ['locale', locale],
    ['given_name', 'Ada'],
    ['family_name', 'Lovelace'],
    ['email', 'ada@example.test'],
    ['phone', '+44 20 7946 0000'],
    ['street_address', '1 Example Street'],
    ['postal_code', 'EX1 1AA'],
    ['locality', 'London'],
    ['region', ''],
    ['country_code', 'GB'],
    ['special_wishes', ''],
    ...legal('terms', 'acknowledged'),
    ...legal('privacy', 'presented')
  ];
}

export interface BookingFormOptions {
  readonly csrfToken?: string;
  readonly idempotencyKey?: string;
  readonly honeypot?: string;
  readonly abuseProof?: string;
  readonly fields?: readonly (readonly [string, string])[];
}

/** An urlencoded Booking browser form with the reserved transport fields. */
export function bookingFormBody(options: BookingFormOptions = {}): string {
  const fields = BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS;
  const body = new URLSearchParams();
  if (options.csrfToken !== undefined)
    body.append(fields.csrf, options.csrfToken);
  body.append(
    fields.idempotencyKey,
    options.idempotencyKey ?? '7c9e6679-7425-40de-944b-e07fc1f90ae7'
  );
  body.append(fields.honeypot, options.honeypot ?? '');
  body.append(fields.abuseProof, options.abuseProof ?? 'route-tests-proof');
  for (const [name, value] of options.fields ?? []) body.append(name, value);
  return body.toString();
}

export interface PostOptions {
  readonly body?: BodyInit;
  readonly cookie?: string;
  readonly origin?: string | null;
  readonly secFetchSite?: string | null;
  readonly contentType?: string | null;
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

/** A same-origin browser POST unless the options say otherwise. */
export function postRequest(path: string, options: PostOptions = {}): Request {
  const headers = new Headers(options.headers);
  if (options.origin !== null) headers.set('origin', options.origin ?? ORIGIN);
  if (options.secFetchSite !== null)
    headers.set('sec-fetch-site', options.secFetchSite ?? 'same-origin');
  if (options.contentType !== null)
    headers.set(
      'content-type',
      options.contentType ?? 'application/x-www-form-urlencoded'
    );
  if (options.cookie) headers.set('cookie', options.cookie);
  const method = options.method ?? 'POST';
  return new Request(new URL(path, ORIGIN), {
    method,
    headers,
    ...(method === 'GET' || method === 'HEAD'
      ? {}
      : { body: options.body ?? '' })
  });
}

export function getRequest(
  path: string,
  options: {
    readonly cookie?: string;
    readonly headers?: Record<string, string>;
  } = {}
): Request {
  const headers = new Headers(options.headers);
  if (options.cookie) headers.set('cookie', options.cookie);
  return new Request(new URL(path, ORIGIN), { method: 'GET', headers });
}

function parseCookieHeader(header: string | null): Map<string, string> {
  const values = new Map<string, string>();
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    if (!values.has(name)) values.set(name, part.slice(index + 1).trim());
  }
  return values;
}

/**
 * The parts of a SvelteKit `RequestEvent` the recipe routes use. `setHeaders`
 * refuses a header set twice, as SvelteKit does.
 */
export function routeEvent(
  request: Request,
  params: Readonly<Record<string, string>> = {}
) {
  const written: WrittenCookie[] = [];
  const headers: Record<string, string> = {};
  const incoming = parseCookieHeader(request.headers.get('cookie'));
  const event = {
    request,
    url: new URL(request.url),
    params,
    getClientAddress: () => CLIENT_ADDRESS,
    cookies: {
      get: (name: string) => incoming.get(name),
      getAll: () => [...incoming].map(([name, value]) => ({ name, value })),
      set: (name: string, value: string, options: Record<string, unknown>) => {
        written.push(Object.freeze({ name, value, options: { ...options } }));
      },
      delete: (name: string, options: Record<string, unknown>) => {
        written.push(
          Object.freeze({ name, value: '', options: { ...options, maxAge: 0 } })
        );
      },
      serialize: () => {
        throw new Error('The recipe routes do not serialize cookies.');
      }
    },
    setHeaders: (values: Record<string, string>) => {
      for (const [name, value] of Object.entries(values)) {
        const key = name.toLowerCase();
        if (key === 'set-cookie')
          throw new Error('Use `cookies.set`, not `setHeaders`.');
        if (key in headers) throw new Error(`"${name}" header is already set`);
        headers[key] = value;
      }
    }
  };
  return Object.freeze({ event, written, headers });
}

export type RouteOutcome =
  | {
      readonly kind: 'redirect';
      readonly status: number;
      readonly location: string;
    }
  | {
      readonly kind: 'error';
      readonly status: number;
      readonly message: string;
    }
  | {
      readonly kind: 'failure';
      readonly status: number;
      readonly data: Record<string, unknown>;
    }
  | { readonly kind: 'response'; readonly response: Response }
  | { readonly kind: 'data'; readonly data: unknown }
  | { readonly kind: 'thrown'; readonly error: unknown };

/** Run a `load`, action or handler and classify what SvelteKit would see. */
export async function outcome(run: () => unknown): Promise<RouteOutcome> {
  try {
    const value = await run();
    if (isActionFailure(value))
      return {
        kind: 'failure',
        status: value.status,
        data: value.data as unknown as Record<string, unknown>
      };
    if (value instanceof Response) return { kind: 'response', response: value };
    return { kind: 'data', data: value };
  } catch (cause) {
    if (isRedirect(cause))
      return {
        kind: 'redirect',
        status: cause.status,
        location: cause.location
      };
    if (isHttpError(cause))
      return {
        kind: 'error',
        status: cause.status,
        message: cause.body.message
      };
    return { kind: 'thrown', error: cause };
  }
}

/**
 * The operation context the real guard hands a public operation: exactly the
 * keys Booking's own context check accepts, with the claim's correlation and
 * canonical receipt time.
 */
export function guardedOperationContext(
  protocolId: string,
  idempotencyKey: string
) {
  return {
    surface: 'public-protocol',
    principal: {
      kind: 'public-protocol',
      protocolId,
      correlationId: expect.stringMatching(/^correlation-\d+$/u),
      ipAddress: `ip:${CLIENT_ADDRESS}`
    },
    idempotencyKey,
    receivedAt: expect.stringMatching(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u
    )
  };
}
