import Stripe from 'stripe';
import { vi } from 'vitest';
import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule
} from '@carlinacms/core/cms-registry';
import type { OperationContext } from '@carlinacms/sveltekit/server/operations';
import { createServerOperationRegistry } from '@carlinacms/sveltekit/server/operations/registry';
import type { PublicProtocolDatabase } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import { coreCmsModule } from '@carlinacms/core/core-module';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import { crmCmsModule } from '@carlinacms/module-crm/definition';
import { paymentsCmsModule } from '@carlinacms/module-payments/definition';
import { consentCmsModule } from '@carlinacms/module-consent/definition';
import { createBookingAbuseProtection } from '@carlinacms/module-booking/server/public-abuse-protection';
import { readBookingPublicReservationConfiguration } from '@carlinacms/module-booking/server/public-reservation-configuration';
import {
  issueBookingPublicReservationResumeCarrier,
  type BookingPublicReservationResumeCarrier
} from '@carlinacms/module-booking/server/public-reservation-resume';
import type { BookingPublicReservationRuntime } from '@carlinacms/module-booking/server/contribution';
import { readConsentConfiguration } from '@carlinacms/module-consent/server/configuration';
import {
  STRIPE_API_VERSION,
  normalizeStripeWebhookSecretRing
} from '@carlinacms/integration-stripe-checkout/server';
import { stripeCheckoutCmsModule } from '@carlinacms/integration-stripe-checkout/definition';

/**
 * Shared state behind the site seams a recipe route imports. Each test file
 * mocks `$lib/site/server/*` and the locale module with `site.ts`, which reads
 * this state, and calls `resetRecipeRouteState()` in `beforeEach`.
 *
 * Real: the Booking and Consent configuration readers (cookie names, CSRF and
 * resume-token crypto, keyed protectors), Booking's abuse protection, the
 * module definitions behind the operation registry, and Stripe's signature
 * check. Fake: everything that would reach a database or a provider, as
 * `vi.fn()` doubles a test reprograms.
 */

export const ORIGIN = 'https://booking.example';
export const CLIENT_ADDRESS = '203.0.113.7';
export const STRIPE_WEBHOOK_SECRET = 'whsec_route_tests_current';
const BOOKING_RESOURCE_ID = '11111111-1111-4111-8111-111111111111';

const testKey = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

function bookingEnvironment(locale: string): Record<string, string> {
  return {
    BOOKING_PUBLIC_RESERVATION_POLICY_VERSION: 'route-tests-v1',
    BOOKING_PUBLIC_RESERVATION_RESOURCE_ID: BOOKING_RESOURCE_ID,
    BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID: 'booking-public-reservation-v1',
    BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE: 'deposit',
    BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS: '120',
    BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE: 'terms-and-conditions',
    BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE: locale,
    BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE: 'privacy-policy',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE: locale,
    BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: testKey(21),
    BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID: 'booking-public-current',
    BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'booking-public-current', key: testKey(22) }
    ]),
    BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID: 'booking-resume-current',
    BOOKING_PUBLIC_RESUME_KEYS_JSON: JSON.stringify([
      { id: 'booking-resume-current', key: testKey(24) },
      { id: 'booking-resume-retiring', key: testKey(25) }
    ]),
    BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
    BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: JSON.stringify({
      en: '/en/contact',
      pl: '/pl/kontakt'
    }),
    ORIGIN
  };
}

const consentEnvironment = {
  CONSENT_LEGAL_HOLD_REASON_CODE: 'controller-legal-dispute',
  CONSENT_CSRF_ACTIVE_KEY_ID: 'consent-csrf-current',
  CONSENT_CSRF_KEYS_JSON: JSON.stringify([
    { id: 'consent-csrf-current', key: testKey(5) }
  ]),
  CONSENT_PUBLIC_PROTOCOL_HMAC_KEY: testKey(7),
  CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'consent-current',
  CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
    { id: 'consent-current', key: testKey(4) }
  ]),
  ORIGIN
};

/** The site's installed locales; the first one owns the base policy. */
const SITE_LOCALES = Object.freeze(['en', 'pl']);

/** Real Booking configuration per locale, read once: the keys are shared. */
export const bookingConfigurations: Readonly<
  Record<string, ReturnType<typeof readBookingPublicReservationConfiguration>>
> = Object.freeze(
  Object.fromEntries(
    SITE_LOCALES.map((locale) => [
      locale,
      readBookingPublicReservationConfiguration(
        bookingEnvironment(locale),
        undefined,
        {
          resumeCookieSameSite: 'lax'
        }
      )
    ])
  )
);

const consentConfiguration = readConsentConfiguration(consentEnvironment);

const uuid = (tail: number) =>
  `10000000-0000-4000-8000-${String(tail).padStart(12, '0')}`;

/** A real branded resume carrier, as Booking would hand it to a route. */
export function carrier(
  overrides: Partial<{
    flowId: string;
    locale: string;
    lockVersion: number;
    correlationId: string;
  }> = {}
): BookingPublicReservationResumeCarrier {
  return issueBookingPublicReservationResumeCarrier({
    flowId: overrides.flowId ?? uuid(1),
    resourceId: BOOKING_RESOURCE_ID,
    quoteId: uuid(3),
    quoteSnapshotHash: 'a'.repeat(64),
    holdId: uuid(4),
    intakeId: uuid(5),
    correlationId: overrides.correlationId ?? 'route-tests-carrier',
    locale: overrides.locale ?? 'en',
    lockVersion: overrides.lockVersion ?? 1
  });
}

/** A review the real projection accepts. */
export function review(
  nextAction: 'confirm' | 'provide-payment-details' | 'begin-payment',
  locale = 'en'
) {
  return {
    state: 'active' as const,
    expiresAt: '2026-12-17T12:00:00.000Z',
    locale,
    nextAction,
    stay: {
      arrival: '2027-07-01',
      departure: '2027-07-05',
      adults: 2,
      children: 0,
      pets: 0
    },
    quote: {
      currency: 'EUR',
      accommodationTotalMinor: 80_000,
      mandatoryFeesTotalMinor: 5_000,
      discountTotalMinor: 0,
      grandTotalMinor: 85_000
    }
  };
}

/** Booking's 404 result, the shape every not-found resolution takes. */
export const NOT_FOUND = Object.freeze({
  ok: false as const,
  status: 404 as const,
  code: 'not-found' as const,
  message: 'Not found.'
});

/** Booking's 503 result. */
export const UNAVAILABLE = Object.freeze({
  ok: false as const,
  status: 503 as const,
  code: 'unavailable' as const,
  message: 'Unavailable.'
});

export function bookingOk<T>(data: T) {
  return Object.freeze({
    ok: true as const,
    status: 200 as const,
    data,
    replayed: false
  });
}

type Handler = (input: unknown, context: OperationContext) => unknown;

function createState() {
  const database = Object.freeze({
    kind: 'route-tests-site-database',
    transaction: () => {
      throw new Error('The route tests have no SQL database.');
    },
    select: () => {
      throw new Error('The route tests have no SQL database.');
    },
    insert: () => {
      throw new Error('The route tests have no SQL database.');
    },
    update: () => {
      throw new Error('The route tests have no SQL database.');
    },
    delete: () => {
      throw new Error('The route tests have no SQL database.');
    }
  });

  const resume = {
    resolvePublicReservationResume: vi.fn(
      async (_token: unknown, _locale: unknown): Promise<unknown> => NOT_FOUND
    ),
    recoverPublicReservationResumeCompletion: vi.fn(
      async (
        _token: unknown,
        _locale: unknown,
        _correlationId: unknown
      ): Promise<unknown> => NOT_FOUND
    ),
    verifyPublicReservationResumeHandoff: vi.fn(
      async (_input: unknown, _actor: unknown) => true
    )
  };
  const paymentRepository = {
    resolvePublicPaymentResumeToken: vi.fn(
      async (_token: unknown, _locale: string): Promise<unknown> => undefined
    ),
    verifyPublicPaymentDetailsHandoff: vi.fn(
      async (_input: unknown): Promise<boolean> => false
    ),
    verifyPublicPaymentResumeHandoff: vi.fn(
      async (_input: unknown): Promise<boolean> => false
    )
  };
  const intake = {
    verifyPublicReservationHandoff: vi.fn(
      async (_input: unknown, _actor: unknown) => true
    )
  };
  const coordinator = {
    collect: vi.fn(
      async (
        _carrier: unknown,
        _collection: unknown
      ): Promise<
        { kind: 'redirect'; url: string } | { kind: 'retry' } | { kind: string }
      > => ({
        kind: 'redirect',
        url: 'https://checkout.stripe.com/c/pay/cs_test_route'
      })
    )
  };
  const payment = {
    detailsBinding: {},
    binding: {},
    coordinator,
    collectionSelection: {
      method: 'hosted-online',
      policyId: 'stripe-checkout-hosted-online',
      policyVersion: 1,
      paymentHoldDurationSeconds: 3600
    } as unknown
  };
  const abuseProvider = {
    issueChallenge: vi.fn(
      async (input: { protocolId: string; partition: string }) =>
        new Response(JSON.stringify({ challenge: input.protocolId }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    ),
    verifyProof: vi.fn(
      async (
        _input: unknown
      ): Promise<
        | { outcome: 'accepted' }
        | { outcome: 'rejected' }
        | { outcome: 'unavailable' }
      > => ({ outcome: 'accepted' })
    )
  };
  const abuse = createBookingAbuseProtection({
    configuration: bookingConfigurations.en!,
    database: database as unknown as PublicProtocolDatabase,
    provider: abuseProvider
  });

  /** Locale arguments, in call order (`undefined` means the base runtime). */
  const runtimeLocales: (string | undefined)[] = [];
  const runtimeFor = (locale?: string) => {
    runtimeLocales.push(locale);
    const configuration =
      bookingConfigurations[locale ?? SITE_LOCALES[0]!] ??
      bookingConfigurations[SITE_LOCALES[0]!]!;
    return {
      configuration,
      resume,
      binding: {},
      offerBinding: {},
      confirmBinding: {},
      payment: state.withPayment ? payment : undefined
    } as unknown as BookingPublicReservationRuntime;
  };

  const bookingServices = {
    intake,
    payments: { repository: paymentRepository },
    publicReservation: {
      configuration: bookingConfigurations.en,
      abuse,
      runtime: vi.fn((locale?: string) => runtimeFor(locale))
    }
  };

  const consentEvidence = {
    readPublishedDocumentVersion: vi.fn(
      async (input: {
        documentCode: string;
        versionLabel: string;
        locale: string;
      }): Promise<unknown> => ({
        ok: true,
        data: {
          documentCode: input.documentCode,
          versionLabel: input.versionLabel,
          locale: input.locale
        }
      })
    )
  };
  const consentServices = {
    evidence: consentEvidence,
    preferenceRepository: {
      verifyPreferenceHandoff: vi.fn(async (_input: unknown) => true)
    },
    protocol: {
      subjectTokenProtector: consentConfiguration.subjectTokenProtector,
      boundCsrfProtector: consentConfiguration.boundCsrfProtector,
      publicProtocolKeyedProtector:
        consentConfiguration.publicProtocolKeyedProtector,
      canonicalOrigin: consentConfiguration.canonicalOrigin,
      allowLoopbackHttpDevelopment:
        consentConfiguration.allowLoopbackHttpDevelopment,
      subjectCookie: consentConfiguration.subjectCookie
    }
  };

  const stripeClient = new Stripe('sk_test_route_tests', {
    apiVersion: STRIPE_API_VERSION
  });
  const stripeServices = {
    client: stripeClient,
    webhookSecretRing: normalizeStripeWebhookSecretRing({
      mode: 'test',
      currentEndpointSecret: STRIPE_WEBHOOK_SECRET
    })
  };

  /** Operation handlers by id; a test replaces the one its route invokes. */
  const operations = new Map<string, ReturnType<typeof vi.fn<Handler>>>();
  const cms = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [
      coreCmsModule,
      crmCmsModule,
      paymentsCmsModule,
      bookingCmsModule,
      consentCmsModule,
      stripeCheckoutCmsModule
    ] as unknown as CmsModule[]
  });
  const registry = createServerOperationRegistry(
    cms,
    cms.operations.map((definition) => ({
      id: definition.id,
      handler: async (input: unknown, context: OperationContext) => {
        const handler = operations.get(definition.id);
        if (!handler)
          throw new Error(
            `Unexpected operation ${definition.id} in a route test.`
          );
        return handler(input, context);
      }
    }))
  );

  const availability = {
    read: vi.fn(async (_resourceId: string): Promise<unknown> => ({
      ok: true,
      data: { today: '2026-12-17', availability: [] }
    }))
  };

  const state = {
    /** False removes Booking's payment steps from the runtime. */
    withPayment: true,
    locales: [...SITE_LOCALES] as string[],
    /** Throw from the locale lookup, as a failed settings read would. */
    localeFailure: undefined as Error | undefined,
    /** Throw from `siteComposition.services(...)`. */
    servicesFailure: undefined as Error | undefined,
    /** Throw from `getSiteDatabase()`. */
    databaseFailure: undefined as Error | undefined,
    database,
    registry,
    operations,
    runtimeLocales,
    bookingServices,
    consentServices,
    stripeServices,
    resume,
    paymentRepository,
    intake,
    coordinator,
    payment,
    abuse,
    abuseProvider,
    consentEvidence,
    availability,
    /** What `siteComposition.container.resolve(...)` was asked for. */
    resolvedCapabilities: [] as unknown[],
    collection: Object.freeze({ kind: 'route-tests-payment-collection' }),
    /** Every options object a route passed to the availability service. */
    availabilityOptions: [] as {
      readonly database: unknown;
      readonly includeNightlyRates?: boolean;
      readonly horizonDays?: number;
    }[]
  };
  return state;
}

export type RecipeRouteState = ReturnType<typeof createState>;

let current: RecipeRouteState | undefined;

/** Fresh fakes for every test; call from `beforeEach`. */
export function resetRecipeRouteState(): RecipeRouteState {
  current = createState();
  return current;
}

export function routeState(): RecipeRouteState {
  if (!current)
    throw new Error('Call resetRecipeRouteState() before using a route.');
  return current;
}
