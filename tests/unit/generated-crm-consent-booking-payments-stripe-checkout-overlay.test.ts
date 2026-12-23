import { compactCode } from '../helpers/source-contracts';
import { execFile } from 'node:child_process';
import { access, cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { dataSubjectRetentionParticipantCollection } from '@carlinacms/core/data-subject-retention';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import { STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS } from '@carlinacms/integration-stripe-checkout/server';
import { bookingPublicReservationRuntime } from '@carlinacms/module-booking/server/contribution';
import {
  composeSite,
  type SiteComposition
} from '@carlinacms/sveltekit/server/composition';
import {
  materializeProfile,
  recordedRecipes,
  profileManifest
} from '../helpers/profile-recipes';
import { bookingPaymentPresentation } from '../../packages/cms-cli/template/recipes/stripe-checkout/files/src/lib/site/booking-payment-presentation';
import { selectedCmsModules } from '../fixtures/profiles/crm-consent-booking-payments-stripe-checkout/src/lib/site/selected-modules';
import { uniqueBookingPaymentReturnLocale } from '@carlinacms/module-booking/server/public-routes';
import {
  booking,
  selectedContributions,
  stripeCheckout
} from '../fixtures/profiles/crm-consent-booking-payments-stripe-checkout/src/lib/site/server/selected-contributions';

const execute = promisify(execFile);
const packageDirectory = path.resolve('packages/cms-cli');
const templateDirectory = path.join(packageDirectory, 'template', 'site');
const platformVersion: string = JSON.parse(
  await readFile('packages/cms-cli/package.json', 'utf8')
).version;
const profile = 'crm-consent-booking-payments-stripe-checkout';

async function materializedSite() {
  const root = await mkdtemp(
    path.join(
      tmpdir(),
      'carlinacms-generated-crm-consent-booking-payments-stripe-checkout-'
    )
  );
  const target = path.join(root, 'site');
  await cp(templateDirectory, target, { recursive: true });
  await materializeProfile(target, profile);
  return { root, target };
}

const key = (byte: number) => Buffer.alloc(32, byte).toString('base64url');

// The engine reads none of the site fields beyond localization, ids and the
// sender Booking's mail delivery uses.
const site = {
  id: 'test-site',
  name: 'Test site',
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 1
      }
    ]
  },
  mail: { defaultFrom: 'site@example.test' }
} as unknown as SiteDefinition;

/** Every variable the profile reads, with Stripe's test-shaped values. */
function configuredEnvironment(): NodeJS.ProcessEnv {
  return {
    ALTCHA_MASTER_SECRET: 'correct horse battery staple has enough bytes',
    BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
    BOOKING_COMMUNICATION_INTERNAL_RECIPIENT:
      'booking-operations@example.invalid',
    BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN: 'example.invalid',
    BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
    BOOKING_LEGAL_HOLD_REASON_CODE: 'booking-retention-v1',
    BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID: 'booking-current',
    BOOKING_INTAKE_EVIDENCE_KEYS_JSON: JSON.stringify([
      { id: 'booking-current', key: key(16) }
    ]),
    BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: JSON.stringify({
      en: '/en/contact'
    }),
    BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID: 'booking-public-current',
    BOOKING_PUBLIC_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'booking-public-current', key: key(22) }
    ]),
    BOOKING_PUBLIC_PROTOCOL_HMAC_KEY: key(21),
    BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS: '600',
    BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE: 'deposit',
    BOOKING_PUBLIC_RESERVATION_POLICY_VERSION: 'booking-public-v1',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE: 'privacy-policy',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE: 'en',
    BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESERVATION_RESOURCE_ID:
      '11111111-1111-4111-8111-111111111111',
    BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID: 'booking-public-reservation-v1',
    BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE: 'terms-and-conditions',
    BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE: 'en',
    BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL: '2026-08-01',
    BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID: 'booking-resume-current',
    BOOKING_PUBLIC_RESUME_KEYS_JSON: JSON.stringify([
      { id: 'booking-resume-current', key: key(24) }
    ]),
    BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
    BOOKING_STAFF_CANCELLATION_ENABLED: 'false',
    CONSENT_CSRF_ACTIVE_KEY_ID: 'consent-csrf-current',
    CONSENT_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'consent-csrf-current', key: key(5) }
    ]),
    CONSENT_LEGAL_HOLD_REASON_CODE: 'controller-legal-dispute',
    CONSENT_PUBLIC_PROTOCOL_HMAC_KEY: key(7),
    CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'consent-current',
    CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
      { id: 'consent-current', key: key(4) }
    ]),
    CRM_DEFAULT_PHONE_COUNTRY: 'PL',
    CRM_LOOKUP_ACTIVE_KEY_ID: 'crm-current',
    CRM_LOOKUP_KEYS_JSON: JSON.stringify([{ id: 'crm-current', key: key(1) }]),
    CRM_RECTIFICATION_HMAC_KEY: key(3),
    ORIGIN: 'https://example.test',
    STRIPE_CHECKOUT_CANCEL_URL: 'https://example.test/booking/payment/cancel',
    STRIPE_CHECKOUT_MODE: 'test',
    STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS: String(
      STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS
    ),
    STRIPE_CHECKOUT_PRODUCT_LABEL: 'Reservation payment',
    STRIPE_CHECKOUT_RESTRICTED_API_KEY: 'rk_test_fixture',
    STRIPE_CHECKOUT_SUCCESS_URL:
      'https://example.test/booking/payment/complete',
    STRIPE_WEBHOOK_CURRENT_ENDPOINT_SECRET: 'whsec_current_fixture',
    STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET: 'whsec_previous_fixture'
  };
}

/**
 * The overlay's own contribution list over a stub database; Payments checks
 * the database's shape when it binds, and nothing here queries it.
 */
function composeOverlay(environment: NodeJS.ProcessEnv): SiteComposition {
  return composeSite({
    site,
    registry: {
      hasModule: (id: string) =>
        selectedCmsModules.some((module) => module.id === id)
    },
    database: () => ({
      execute: vi.fn(),
      select: vi.fn(),
      transaction: vi.fn()
    }),
    contributions: selectedContributions,
    environment: () => environment
  });
}

describe('generated CRM, Consent, Booking, Payments, and Stripe Checkout creation profile', () => {
  it('materializes Stripe-only browser payment and signed webhook routes while provider-neutral profiles remain route-free', async () => {
    const { root, target } = await materializedSite();
    try {
      const manifest = JSON.parse(
        await readFile(path.join(target, 'package.json'), 'utf8')
      );
      const adoption = JSON.parse(
        await readFile(path.join(target, 'carlinacms.schema.json'), 'utf8')
      );
      const contributions = await readFile(
        path.join(target, 'src/lib/site/server/selected-contributions.ts'),
        'utf8'
      );
      const bookingRoute = await readFile(
        path.join(target, 'src/routes/[locale]/booking/+page.server.ts'),
        'utf8'
      );
      const interstitialRoute = await readFile(
        path.join(
          target,
          'src/routes/[locale]/booking/payment/+page.server.ts'
        ),
        'utf8'
      );
      const interstitialPage = await readFile(
        path.join(target, 'src/routes/[locale]/booking/payment/+page.svelte'),
        'utf8'
      );
      const returnBridge = await readFile(
        path.join(
          target,
          'src/lib/site/server/booking-payment-return-bridge.ts'
        ),
        'utf8'
      );
      const startRoute = await readFile(
        path.join(
          target,
          'src/routes/[locale]/booking/payment/start/+server.ts'
        ),
        'utf8'
      );
      const webhookRoute = await readFile(
        path.join(target, 'src/routes/api/stripe/webhook/+server.ts'),
        'utf8'
      );
      const completeRoute = await readFile(
        path.join(
          target,
          'src/routes/[locale]/booking/payment/complete/+page.server.ts'
        ),
        'utf8'
      );
      const cancelRoute = await readFile(
        path.join(
          target,
          'src/routes/[locale]/booking/payment/cancel/+page.server.ts'
        ),
        'utf8'
      );
      const completePage = await readFile(
        path.join(
          target,
          'src/routes/[locale]/booking/payment/complete/+page.svelte'
        ),
        'utf8'
      );
      const cancelPage = await readFile(
        path.join(
          target,
          'src/routes/[locale]/booking/payment/cancel/+page.svelte'
        ),
        'utf8'
      );

      expect(manifest.carlinacms.recipes).toEqual(recordedRecipes(profile));
      expect(manifest.dependencies).toMatchObject({
        '@carlinacms/integration-altcha': platformVersion,
        '@carlinacms/integration-stripe-checkout': platformVersion,
        '@carlinacms/module-booking': platformVersion,
        '@carlinacms/module-consent': platformVersion,
        '@carlinacms/module-crm': platformVersion,
        '@carlinacms/module-payments': platformVersion
      });
      expect(
        manifest.carlinacms.schema.owners['@carlinacms/module-booking']
      ).toBe(23);
      expect(
        manifest.carlinacms.schema.owners['@carlinacms/integration-altcha']
      ).toBe(1);
      expect(
        adoption.owners['@carlinacms/integration-altcha'].adoptedMigrations
      ).toEqual(['@carlinacms/integration-altcha:0001']);
      expect(
        adoption.owners['@carlinacms/module-booking'].adoptedMigrations
      ).toEqual(
        Array.from(
          { length: 23 },
          (_, index) =>
            `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
        )
      );
      // The packages own the provider wiring, the guest flow's payment steps
      // and the webhook operation; the site lists its contributions.
      expect(compactCode(contributions)).toContain(
        compactCode(
          'export const selectedContributions = [ dataSubjectRetentionContribution(), consent, altchaContribution(), booking, paymentsContribution(), stripeCheckout, crmContribution() ]'
        )
      );
      expect(compactCode(contributions)).toContain(
        compactCode(
          'export const stripeCheckout = stripeCheckoutContribution()'
        )
      );
      for (const retired of [
        'scripts/booking-communication-worker.ts',
        'src/lib/site/server/booking-public-payment-coordinator.ts',
        'src/lib/site/server/booking-public-reservation-config.ts',
        'src/lib/site/server/booking-public-reservation-coordinator.ts',
        'src/lib/site/server/crm-consent-booking-payments-stripe-checkout-composition.ts',
        'src/lib/site/server/stripe-checkout-config.ts',
        'src/lib/site/selected-capability-requirements.ts',
        'src/lib/site/server/selected-application-runtimes.ts',
        'src/lib/site/server/selected-capability-providers.ts',
        'src/lib/site/server/selected-operation-registrations.ts'
      ]) {
        await expect(access(path.join(target, retired))).rejects.toThrow();
      }
      // The page is Booking's factory call; the factory always resolves the
      // guest runtime of the route's own locale, and the payment flow's stages
      // and actions live in the package. The recipe route tests pin both
      // through this same file.
      expect(compactCode(bookingRoute)).toContain(
        compactCode("flow: 'payment'")
      );
      expect(compactCode(bookingRoute)).not.toContain(
        compactCode('bookingPublicReservationRuntime(')
      );
      const bookingPageFactory = await readFile(
        'packages/modules/booking/src/server/public-booking-page.ts',
        'utf8'
      );
      const bookingActionsFactory = await readFile(
        'packages/modules/booking/src/server/public-booking-actions.ts',
        'utf8'
      );
      expect(compactCode(bookingPageFactory)).toContain(
        compactCode(
          "bookingPublicReservationRuntime( bookingPublicServices( options, 'Booking is temporarily unavailable.' ), locale )"
        )
      );
      expect(bookingPageFactory).toContain("'provide-payment-details'");
      expect(bookingPageFactory).toContain("'begin-payment'");
      expect(bookingRoute).not.toMatch(/\bsubmit:\s*async\s*\(/u);
      expect(bookingRoute).not.toContain(
        'BOOKING_PUBLIC_RESERVATION_OPERATION_ID'
      );
      expect(bookingPageFactory).toContain(
        'if (isRedirect(cause) || isHttpError(cause)) throw cause;'
      );
      expect(bookingActionsFactory).toContain(
        'verifyPublicPaymentDetailsHandoff'
      );
      expect(bookingActionsFactory).toContain('prepare-payment-details');
      // The payment start and the payment page are calls to the packages'
      // factories; the protocol they run is pinned by the recipe route tests
      // and the packages.
      expect(compactCode(startRoute)).toContain(
        compactCode(
          'createBookingPaymentStart({ composition: siteComposition, contribution: booking, database: getSiteDatabase, operationRegistry: getOperationRegistry })'
        )
      );
      expect(compactCode(interstitialRoute)).toContain(
        compactCode(
          'createBookingPaymentPage({ composition: siteComposition, contribution: booking, database: getSiteDatabase, operationRegistry: getOperationRegistry, presentation: bookingPaymentPresentation })'
        )
      );
      expect(interstitialPage).toContain(
        '<meta name="robots" content="noindex, nofollow" />'
      );
      expect(interstitialPage).toContain('data.transportFields.csrf');
      expect(interstitialPage).toContain('data.transportFields.idempotencyKey');
      expect(interstitialPage).toContain('data.transportFields.honeypot');
      expect(interstitialPage).toContain('data.transportFields.abuseProof');
      expect(interstitialPage).toContain('AltchaWidget');
      expect(interstitialPage).toContain('class="payment-form-trap"');
      expect(interstitialPage).not.toMatch(
        /carrier|collectable|obligation|amount|currency|provider/i
      );

      // The routes are calls to the packages' factories; the protocol they
      // run (statuses, headers, redirects, guard calls) is pinned by the
      // recipe route tests and the packages.
      expect(compactCode(returnBridge)).toContain(
        compactCode(
          'createBookingPaymentReturnRedirect({ composition: siteComposition, contribution: booking })'
        )
      );
      expect(compactCode(webhookRoute)).toContain(
        compactCode(
          'createStripeWebhookRoute({ composition: siteComposition, contribution: stripeCheckout, protocol: () => {'
        )
      );
      expect(compactCode(webhookRoute)).toContain(
        compactCode(
          'database: getSiteDatabase, operationRegistry: getOperationRegistry'
        )
      );
      expect(webhookRoute).not.toContain('gate');
      for (const [route, terminal] of [
        [completeRoute, 'complete'],
        [cancelRoute, 'cancel']
      ] as const) {
        expect(terminal).toMatch(/^(?:complete|cancel)$/u);
        expect(compactCode(route)).toContain(
          compactCode(
            'createBookingPaymentReturnPage({ composition: siteComposition, contribution: booking, presentation: bookingPaymentPresentation,'
          )
        );
        expect(route).not.toMatch(/searchParams|url\.search/i);
      }
      const factories = {
        booking: await readFile(
          'packages/modules/booking/src/server/public-routes.ts',
          'utf8'
        ),
        payment: await readFile(
          'packages/modules/booking/src/server/public-payment-routes.ts',
          'utf8'
        ),
        stripe: await readFile(
          'packages/integration-stripe-checkout/src/webhook-route.ts',
          'utf8'
        )
      };
      expect(factories.booking).toContain('getSiteLocales()');
      expect(factories.booking).toContain(
        'uniqueBookingPaymentReturnLocale(matches)'
      );
      expect(factories.booking).toContain('resolvePublicPaymentResumeToken');
      expect(factories.booking).toContain(
        'isHttpError(cause) || isRedirect(cause)'
      );
      expect(factories.booking).toContain("'cache-control': 'no-store'");
      expect(factories.booking).toContain(
        "'x-robots-tag': 'noindex, nofollow'"
      );
      expect(
        factories.booking.slice(
          factories.booking.indexOf(
            'export function createBookingPaymentReturnPage'
          )
        )
      ).not.toMatch(/searchParams|url\.search/i);
      expect(factories.payment).toContain(
        'BOOKING_PUBLIC_RESERVATION_PAYMENT_OPERATION_ID'
      );
      expect(factories.payment).toContain('bookingAbuseProtection(');
      expect(factories.payment).toContain('abuseProof: abuse.proofVerifier');
      expect(factories.payment).not.toContain('booking-abuse-protection');
      expect(factories.payment).toContain('parsePublicProtocolFormBody');
      expect(factories.payment).toContain('paymentCollectionCapabilityV2');
      expect(factories.payment).toContain('resolvePublicPaymentResumeToken');
      expect(factories.payment).toContain(
        'createBookingPublicReservationPaymentHandoffProof'
      );
      expect(factories.payment).toContain('current.rawToken');
      expect(factories.payment).not.toContain(
        'publicResume.issue(advanced.correlationId)'
      );
      expect(factories.payment).toContain('split.entries.length !== 0');
      expect(factories.payment).toContain(
        'redirect(303, handoff.url, { external: true })'
      );
      expect(factories.payment).not.toMatch(
        /amountMinor|currency|providerAttempt|checkoutSession/i
      );
      // The only thing read from a URL is the closed notice code.
      expect(factories.payment.match(/searchParams[^;]*/g)).toEqual([
        "searchParams.get('notice')"
      ]);
      expect(compactCode(factories.payment)).toContain(
        compactCode("'cache-control': 'no-store'")
      );
      expect(compactCode(factories.payment)).toContain(
        compactCode("'x-robots-tag': 'noindex, nofollow'")
      );
      expect(compactCode(factories.payment)).toContain(
        compactCode(
          "notice === 'pending' && claimed && IDEMPOTENCY_KEY.test(claimed) ? claimed : randomUUID()"
        )
      );
      expect(compactCode(factories.payment)).toContain(
        compactCode("PAYMENT_CLAIM_COOKIE = 'carlinacms_booking_payment_claim'")
      );
      expect(compactCode(factories.payment)).toContain(
        compactCode("sameSite: 'lax'")
      );
      expect(compactCode(factories.payment)).toContain(
        compactCode('resolvePublicReservationResume(resume.token, locale)')
      );
      expect(compactCode(factories.payment)).toContain(
        compactCode('resolvePublicPaymentResumeToken(resume.token, locale)')
      );
      expect(compactCode(factories.payment)).toContain(
        compactCode("review.nextAction !== 'begin-payment'")
      );
      expect(compactCode(factories.payment)).toContain(
        compactCode(
          "paymentPresentation: options.presentation(locale, 'awaiting-payment')"
        )
      );
      expect(compactCode(factories.payment)).toContain(
        compactCode(
          "paymentPresentation: options.presentation(locale, 'ready')"
        )
      );
      expect(factories.payment).toContain(
        'BOOKING_PUBLIC_RESERVATION_BROWSER_FORM_FIELDS'
      );
      expect(factories.payment).toContain('bookingAbuseProtection(services)');
      expect(factories.payment).toContain('abuse.challengeUrl(');
      expect(factories.payment).toContain('abuse.fallbackHref(locale)');
      expect(factories.stripe).toContain('provider may redeliver after repair');
      expect(factories.stripe).toContain('guardedBody.buffer');
      expect(factories.stripe).not.toContain('reference: received.proof.id');
      expect(factories.stripe).not.toMatch(
        /cookies\.|getSession|customer|card|address|console\./i
      );
      for (const page of [completePage, cancelPage]) {
        expect(page).toContain(
          '<meta name="robots" content="noindex, nofollow" />'
        );
        expect(page).toContain('data.resumeHref');
        expect(page).not.toMatch(
          /session|attempt|obligation|provider|carrier/i
        );
      }
      await expect(
        access(
          path.join(
            target,
            'src/routes/[locale]/booking/payment/start/+server.ts'
          )
        )
      ).resolves.toBeUndefined();
      await expect(
        access(
          path.join(
            target,
            'src/routes/[locale]/booking/payment/+page.server.ts'
          )
        )
      ).resolves.toBeUndefined();
      await expect(
        access(
          path.join(
            target,
            'src/routes/booking/payment/complete/+page.server.ts'
          )
        )
      ).resolves.toBeUndefined();
      await expect(
        access(
          path.join(
            target,
            'src/routes/[locale]/booking/payment/complete/+page.server.ts'
          )
        )
      ).resolves.toBeUndefined();
      await expect(
        access(
          path.join(
            target,
            'src/routes/[locale]/booking/payment/cancel/+page.server.ts'
          )
        )
      ).resolves.toBeUndefined();
      await expect(
        access(path.join(target, 'src/routes/api/stripe/webhook/+server.ts'))
      ).resolves.toBeUndefined();
      await expect(
        access(
          path.join(target, 'src/routes/[locale]/payments/+page.server.ts')
        )
      ).rejects.toThrow();
      await expect(
        access(path.join(target, 'src/routes/stripe/webhook/+server.ts'))
      ).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('composes hosted Stripe collection into the guest flow and the webhook services', () => {
    const composition = composeOverlay(configuredEnvironment());

    expect(composition.readiness().ready).toBe(true);
    expect(
      composition
        .collect(dataSubjectRetentionParticipantCollection)
        .map(
          (registration) => registration.participant.descriptor.participantId
        )
    ).toEqual(['consent', 'booking', 'payments', 'crm']);

    const runtime = bookingPublicReservationRuntime(
      composition.services(booking)
    );
    expect(runtime.payment?.collectionSelection).toMatchObject({
      method: 'hosted-online',
      policyId: 'stripe-checkout-hosted-online',
      policyVersion: 1,
      paymentHoldDurationSeconds:
        STRIPE_CHECKOUT_MINIMUM_PAYMENT_HOLD_DURATION_SECONDS
    });
    // The provider returns the guest through a top-level cross-site navigation.
    expect(runtime.configuration.publicResume.cookie.sameSite).toBe('lax');

    const checkout = composition.services(stripeCheckout);
    expect(checkout.mode).toBe('test');
    expect(checkout.client).toBeDefined();
    expect(checkout.webhookSecretRing).toMatchObject({
      currentEndpointSecret: 'whsec_current_fixture',
      previousEndpointSecret: 'whsec_previous_fixture'
    });
  });

  it('does not place browser payment routes in provider-neutral profile templates', async () => {
    for (const profile of [
      'crm-consent-booking',
      'crm-consent-booking-payments'
    ]) {
      const targets = (await profileManifest(profile)).files.map(
        (file) => file.target
      );
      expect(targets, profile).not.toContain(
        'src/routes/[locale]/booking/payment/start/+server.ts'
      );
      expect(targets, profile).not.toContain(
        'src/routes/booking/payment/complete/+page.server.ts'
      );
    }
  });

  it('selects bounded Polish payment-status copy server-side', () => {
    expect(bookingPaymentPresentation('pl', 'ready')).toEqual({
      title: 'Przejdź do bezpiecznej płatności',
      body: 'Dane rezerwacji zostały zapisane. Przejdź do bezpiecznej strony płatności, aby dokończyć rezerwację.'
    });
    expect(bookingPaymentPresentation('pl', 'processing')).toEqual({
      title: 'Płatność jest przetwarzana',
      body: 'Czekamy na zakończenie przetwarzania płatności. Rezerwacja nie jest jeszcze potwierdzona.'
    });
    expect(bookingPaymentPresentation('en', 'processing').title).toBe(
      'Payment is processing'
    );
  });

  it('uses exactly one active configured locale for a provider return bridge', () => {
    expect(
      uniqueBookingPaymentReturnLocale([
        { locale: 'pl', resolution: null },
        { locale: 'fr', resolution: { status: 'confirmed' } }
      ])
    ).toBe('fr');
    expect(
      uniqueBookingPaymentReturnLocale([
        { locale: 'en', resolution: null },
        { locale: 'pl', resolution: null }
      ])
    ).toBeUndefined();
    expect(
      uniqueBookingPaymentReturnLocale([
        { locale: 'en', resolution: { status: 'confirmed' } },
        { locale: 'pl', resolution: { status: 'confirmed' } }
      ])
    ).toBeUndefined();
  });

  it('is selectable through both CLI forms', async () => {
    const root = await mkdtemp(
      path.join(
        tmpdir(),
        'carlinacms-cli-crm-consent-booking-payments-stripe-checkout-'
      )
    );
    try {
      for (const [name, flag] of [
        ['space', ['--with', profile]],
        ['equals', [`--with=${profile}`]]
      ] as const) {
        const target = path.join(root, name);
        await execute(
          process.execPath,
          ['packages/cms-cli/src/cli.mjs', 'create', target, ...flag],
          {
            cwd: process.cwd()
          }
        );
        const manifest = JSON.parse(
          await readFile(path.join(target, 'package.json'), 'utf8')
        );
        expect(manifest.carlinacms.recipes).toEqual(recordedRecipes(profile));
        expect(
          manifest.dependencies['@carlinacms/integration-stripe-checkout']
        ).toBe(platformVersion);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);
});
