import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  readStarterLayer,
  readStarterManifest,
  readStarterRecipes
} from './manifest.mjs';
import { compactCode } from '../../source-contracts.mjs';
import { readdir } from 'node:fs/promises';

export function createSourceVerification(context) {
  const {
    adoptedBookingSchemaVersion,
    altchaMigrationIds,
    assert,
    bookingMigrationIds,
    calendarMigrationIds,
    consentMigrationIds,
    creationFeature,
    crmMigrationIds,
    directorySnapshot,
    expectedCrmSourceFiles,
    includesBooking,
    includesCalendar,
    includesConsent,
    includesPayments,
    isCombined,
    isStripeCheckout,
    pathExists,
    paymentsMigrationIds,
    readJson,
    siteDirectory,
    sveltekitMigrationIds,
    verificationDirectory
  } = context;

  async function assertDefaultAndOverlaySources(manifest, packedCliRoot) {
    const packedConsumerTest = await readFile(
      path.join(packedCliRoot, 'template/site/tests/application.test.ts'),
      'utf8'
    );
    assert(
      packedConsumerTest.includes('selectedCmsModules.map('),
      'Packed starter tests do not derive the selected CMS module composition.'
    );
    assert(
      packedConsumerTest.includes('...siteComposition.runtimes'),
      'Packed starter tests do not derive the composed application runtime.'
    );
    assert(
      packedConsumerTest.includes('`@carlinacms/module-${module.id}`'),
      'Packed starter tests do not verify selected module package metadata.'
    );
    const selectedOverlayManifest = includesCalendar
      ? await readStarterLayer(
          packedCliRoot,
          creationFeature,
          'crm-consent-booking-payments-stripe-checkout'
        )
      : await readStarterManifest(packedCliRoot, creationFeature);
    const overlayManifest = await readStarterManifest(
      packedCliRoot,
      includesCalendar
        ? 'crm-consent-booking-payments-stripe-checkout'
        : creationFeature
    );
    const crmVersion = manifest.packages.find(
      (item) => item.name === '@carlinacms/module-crm'
    )?.version;
    assert(crmVersion, 'CRM package is absent from packed manifest.');
    const consentVersion = manifest.packages.find(
      (item) => item.name === '@carlinacms/module-consent'
    )?.version;
    assert(consentVersion, 'Consent package is absent from packed manifest.');
    const bookingVersion = manifest.packages.find(
      (item) => item.name === '@carlinacms/module-booking'
    )?.version;
    assert(bookingVersion, 'Booking package is absent from packed manifest.');
    const altchaVersion = manifest.packages.find(
      (item) => item.name === '@carlinacms/integration-altcha'
    )?.version;
    assert(
      altchaVersion,
      'ALTCHA integration package is absent from packed manifest.'
    );
    const paymentsVersion = manifest.packages.find(
      (item) => item.name === '@carlinacms/module-payments'
    )?.version;
    assert(paymentsVersion, 'Payments package is absent from packed manifest.');
    const stripeCheckoutVersion = manifest.packages.find(
      (item) => item.name === '@carlinacms/integration-stripe-checkout'
    )?.version;
    assert(
      stripeCheckoutVersion,
      'Stripe Checkout integration package is absent from packed manifest.'
    );
    const calendarVersion = manifest.packages.find(
      (item) => item.name === '@carlinacms/module-calendar'
    )?.version;
    const googleCalendarVersion = manifest.packages.find(
      (item) => item.name === '@carlinacms/integration-google-calendar'
    )?.version;
    const iCalendarVersion = manifest.packages.find(
      (item) => item.name === '@carlinacms/integration-icalendar'
    )?.version;
    assert(
      calendarVersion && googleCalendarVersion && iCalendarVersion,
      'Calendar release-train artifacts are incomplete.'
    );
    if (includesCalendar) {
      assert(
        selectedOverlayManifest.extends ===
          'crm-consent-booking-payments-stripe-checkout',
        'Calendar profile does not inherit the exact Stripe Checkout installation profile.'
      );
      assert(
        selectedOverlayManifest.dependencies['@carlinacms/module-calendar'] ===
          calendarVersion,
        'Calendar overlay dependency is not pinned to the packed release.'
      );
      assert(
        selectedOverlayManifest.dependencies[
          '@carlinacms/integration-google-calendar'
        ] === googleCalendarVersion,
        'Google Calendar overlay dependency is not pinned to the packed release.'
      );
      assert(
        selectedOverlayManifest.dependencies[
          '@carlinacms/integration-icalendar'
        ] === iCalendarVersion,
        'iCalendar overlay dependency is not pinned to the packed release.'
      );
      assert(
        selectedOverlayManifest.schema.owners['@carlinacms/module-calendar']
          .schemaVersion === 2,
        'Calendar overlay schema owner is not version 2.'
      );
      assert(
        JSON.stringify(
          selectedOverlayManifest.schema.owners['@carlinacms/module-calendar']
            .adoptedMigrations
        ) === JSON.stringify(calendarMigrationIds),
        'Calendar overlay does not adopt exactly Calendar:0001-0002.'
      );
    }
    assert(
      overlayManifest.dependencies['@carlinacms/module-crm'] === crmVersion,
      'CRM overlay dependency is not pinned to the packed release.'
    );
    assert(
      overlayManifest.schema.owners['@carlinacms/module-crm'].schemaVersion ===
        6,
      'CRM overlay schema owner is not version 6.'
    );
    assert(
      JSON.stringify(
        overlayManifest.schema.owners['@carlinacms/module-crm']
          .adoptedMigrations
      ) === JSON.stringify(crmMigrationIds),
      'CRM overlay does not adopt exactly CRM migrations 0001-0006.'
    );
    if (includesConsent) {
      assert(
        overlayManifest.dependencies['@carlinacms/module-consent'] ===
          consentVersion,
        'Joined overlay dependency is not pinned to the packed Consent release.'
      );
      assert(
        overlayManifest.schema.owners['@carlinacms/module-consent']
          .schemaVersion === 8,
        'Joined overlay Consent schema owner is not version 8.'
      );
      assert(
        JSON.stringify(
          overlayManifest.schema.owners['@carlinacms/module-consent']
            .adoptedMigrations
        ) === JSON.stringify(consentMigrationIds),
        'Joined overlay does not adopt exactly Consent migrations 0001-0008.'
      );
      if (!isCombined) {
        assert(
          !overlayManifest.dependencies['@carlinacms/module-booking'],
          'CRM-Consent overlay unexpectedly depends on Booking.'
        );
      }
    }
    if (isCombined) {
      assert(
        overlayManifest.dependencies['@carlinacms/integration-altcha'] ===
          altchaVersion,
        'Booking overlay does not pin the packed ALTCHA integration release.'
      );
      assert(
        overlayManifest.schema.owners['@carlinacms/integration-altcha']
          .schemaVersion === 1,
        'Booking overlay ALTCHA schema owner is not version 1.'
      );
      assert(
        JSON.stringify(
          overlayManifest.schema.owners['@carlinacms/integration-altcha']
            .adoptedMigrations
        ) === JSON.stringify(altchaMigrationIds),
        'Booking overlay does not adopt exactly ALTCHA:0001.'
      );
      assert(
        overlayManifest.dependencies['@carlinacms/module-booking'] ===
          bookingVersion,
        'CRM-Booking overlay dependency is not pinned to the packed Booking release.'
      );
      assert(
        overlayManifest.schema.owners['@carlinacms/module-booking']
          .schemaVersion === adoptedBookingSchemaVersion,
        `CRM-${creationFeature} overlay schema owner is not Booking v${adoptedBookingSchemaVersion}.`
      );
      assert(
        JSON.stringify(
          overlayManifest.schema.owners['@carlinacms/module-booking']
            .adoptedMigrations
        ) === JSON.stringify(bookingMigrationIds),
        `CRM-${creationFeature} overlay does not adopt exactly Booking migrations 0001-v${adoptedBookingSchemaVersion}.`
      );
      if (!isCombined) {
        assert(
          !overlayManifest.dependencies['@carlinacms/module-consent'],
          'CRM-Booking overlay unexpectedly depends on Consent.'
        );
      }
    }
    if (includesPayments) {
      assert(
        overlayManifest.dependencies['@carlinacms/module-payments'] ===
          paymentsVersion,
        'Payments overlay dependency is not pinned to the packed release.'
      );
      assert(
        overlayManifest.schema.owners['@carlinacms/module-payments']
          .schemaVersion === 3,
        'Payments overlay schema owner is not version 3.'
      );
      assert(
        JSON.stringify(
          overlayManifest.schema.owners['@carlinacms/module-payments']
            .adoptedMigrations
        ) === JSON.stringify(paymentsMigrationIds),
        'Payments overlay does not adopt exactly Payments migrations 0001-0003.'
      );
    }
    if (isStripeCheckout) {
      assert(
        overlayManifest.dependencies[
          '@carlinacms/integration-stripe-checkout'
        ] === stripeCheckoutVersion,
        'Stripe Checkout overlay dependency is not pinned to the packed release.'
      );
    }
    if (!includesConsent && !includesBooking) {
      assert(
        !overlayManifest.dependencies['@carlinacms/module-consent'],
        'CRM-only overlay unexpectedly depends on Consent.'
      );
      assert(
        !overlayManifest.dependencies['@carlinacms/module-booking'],
        'CRM-only overlay unexpectedly depends on Booking.'
      );
    }
    assert(
      Object.keys(overlayManifest.env).every(
        (key) =>
          key.startsWith('CRM_') ||
          (includesConsent && key.startsWith('CONSENT_')) ||
          (includesBooking && key.startsWith('BOOKING_')) ||
          (isCombined && key === 'ALTCHA_MASTER_SECRET') ||
          (isStripeCheckout && key.startsWith('STRIPE_'))
      ),
      'Creation overlay contains an unexpected environment key.'
    );
    const expectedBookingCommunicationExamples = Object.freeze({
      BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON: '{"en":"/en/contact"}',
      BOOKING_COMMUNICATION_INTERNAL_LOCALE: 'en',
      BOOKING_COMMUNICATION_INTERNAL_RECIPIENT:
        'replace-with-internal-recipient',
      BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN: 'replace-with-message-id-domain',
      BOOKING_COMMUNICATION_RETENTION_DAYS: '30',
      BOOKING_PUBLIC_RESUME_TTL_SECONDS: '600',
      ...(isStripeCheckout
        ? { BOOKING_STAFF_CANCELLATION_ENABLED: 'false' }
        : {})
    });
    assert(
      Object.entries(overlayManifest.env).every(([key, value]) =>
        Object.hasOwn(expectedBookingCommunicationExamples, key)
          ? value === expectedBookingCommunicationExamples[key]
          : String(value).includes('replace-with')
      ),
      'CRM examples must contain only the exact non-secret Booking communication defaults and placeholders, never key material.'
    );
    const expectedEnvironmentKeys = isStripeCheckout
      ? [
          'ALTCHA_MASTER_SECRET',
          'BOOKING_COMMUNICATION_INTERNAL_LOCALE',
          'BOOKING_COMMUNICATION_INTERNAL_RECIPIENT',
          'BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN',
          'BOOKING_COMMUNICATION_RETENTION_DAYS',
          'BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID',
          'BOOKING_INTAKE_EVIDENCE_KEYS_JSON',
          'BOOKING_LEGAL_HOLD_REASON_CODE',
          'BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON',
          'BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID',
          'BOOKING_PUBLIC_CSRF_KEYS_JSON',
          'BOOKING_PUBLIC_PROTOCOL_HMAC_KEY',
          'BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS',
          'BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE',
          'BOOKING_PUBLIC_RESERVATION_POLICY_VERSION',
          'BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE',
          'BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE',
          'BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL',
          'BOOKING_PUBLIC_RESERVATION_RESOURCE_ID',
          'BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID',
          'BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE',
          'BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE',
          'BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL',
          'BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID',
          'BOOKING_PUBLIC_RESUME_KEYS_JSON',
          'BOOKING_PUBLIC_RESUME_TTL_SECONDS',
          'BOOKING_STAFF_CANCELLATION_ENABLED',
          'CONSENT_CSRF_ACTIVE_KEY_ID',
          'CONSENT_CSRF_KEYS_JSON',
          'CONSENT_LEGAL_HOLD_REASON_CODE',
          'CONSENT_PUBLIC_PROTOCOL_HMAC_KEY',
          'CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID',
          'CONSENT_SUBJECT_TOKEN_KEYS_JSON',
          'CRM_DEFAULT_PHONE_COUNTRY',
          'CRM_LOOKUP_ACTIVE_KEY_ID',
          'CRM_LOOKUP_KEYS_JSON',
          'CRM_RECTIFICATION_HMAC_KEY',
          'STRIPE_CHECKOUT_CANCEL_URL',
          'STRIPE_CHECKOUT_MODE',
          'STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS',
          'STRIPE_CHECKOUT_PRODUCT_LABEL',
          'STRIPE_CHECKOUT_RESTRICTED_API_KEY',
          'STRIPE_CHECKOUT_SUCCESS_URL',
          'STRIPE_WEBHOOK_CURRENT_ENDPOINT_SECRET',
          'STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET'
        ]
      : isCombined
        ? [
            'ALTCHA_MASTER_SECRET',
            'BOOKING_COMMUNICATION_INTERNAL_LOCALE',
            'BOOKING_COMMUNICATION_INTERNAL_RECIPIENT',
            'BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN',
            'BOOKING_COMMUNICATION_RETENTION_DAYS',
            'BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID',
            'BOOKING_INTAKE_EVIDENCE_KEYS_JSON',
            'BOOKING_LEGAL_HOLD_REASON_CODE',
            'BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON',
            'BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID',
            'BOOKING_PUBLIC_CSRF_KEYS_JSON',
            'BOOKING_PUBLIC_PROTOCOL_HMAC_KEY',
            'BOOKING_PUBLIC_RESERVATION_HOLD_DURATION_SECONDS',
            'BOOKING_PUBLIC_RESERVATION_PAYMENT_MODE',
            'BOOKING_PUBLIC_RESERVATION_POLICY_VERSION',
            'BOOKING_PUBLIC_RESERVATION_PRIVACY_DOCUMENT_CODE',
            'BOOKING_PUBLIC_RESERVATION_PRIVACY_LOCALE',
            'BOOKING_PUBLIC_RESERVATION_PRIVACY_VERSION_LABEL',
            'BOOKING_PUBLIC_RESERVATION_RESOURCE_ID',
            'BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID',
            'BOOKING_PUBLIC_RESERVATION_TERMS_DOCUMENT_CODE',
            'BOOKING_PUBLIC_RESERVATION_TERMS_LOCALE',
            'BOOKING_PUBLIC_RESERVATION_TERMS_VERSION_LABEL',
            'BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID',
            'BOOKING_PUBLIC_RESUME_KEYS_JSON',
            'BOOKING_PUBLIC_RESUME_TTL_SECONDS',
            'CONSENT_CSRF_ACTIVE_KEY_ID',
            'CONSENT_CSRF_KEYS_JSON',
            'CONSENT_LEGAL_HOLD_REASON_CODE',
            'CONSENT_PUBLIC_PROTOCOL_HMAC_KEY',
            'CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID',
            'CONSENT_SUBJECT_TOKEN_KEYS_JSON',
            'CRM_DEFAULT_PHONE_COUNTRY',
            'CRM_LOOKUP_ACTIVE_KEY_ID',
            'CRM_LOOKUP_KEYS_JSON',
            'CRM_RECTIFICATION_HMAC_KEY'
          ]
        : includesConsent
          ? [
              'CONSENT_CSRF_ACTIVE_KEY_ID',
              'CONSENT_CSRF_KEYS_JSON',
              'CONSENT_LEGAL_HOLD_REASON_CODE',
              'CONSENT_PUBLIC_PROTOCOL_HMAC_KEY',
              'CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID',
              'CONSENT_SUBJECT_TOKEN_KEYS_JSON',
              'CRM_DEFAULT_PHONE_COUNTRY',
              'CRM_LOOKUP_ACTIVE_KEY_ID',
              'CRM_LOOKUP_KEYS_JSON',
              'CRM_RECTIFICATION_HMAC_KEY'
            ]
          : includesBooking
            ? [
                'BOOKING_COMMUNICATION_INTERNAL_LOCALE',
                'BOOKING_COMMUNICATION_INTERNAL_RECIPIENT',
                'BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN',
                'BOOKING_COMMUNICATION_RETENTION_DAYS',
                'BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID',
                'BOOKING_INTAKE_EVIDENCE_KEYS_JSON',
                'BOOKING_LEGAL_HOLD_REASON_CODE',
                'CRM_DEFAULT_PHONE_COUNTRY',
                'CRM_LOOKUP_ACTIVE_KEY_ID',
                'CRM_LOOKUP_KEYS_JSON',
                'CRM_RECTIFICATION_HMAC_KEY'
              ]
            : [
                'CRM_DEFAULT_PHONE_COUNTRY',
                'CRM_LOOKUP_ACTIVE_KEY_ID',
                'CRM_LOOKUP_KEYS_JSON',
                'CRM_RECTIFICATION_HMAC_KEY'
              ];
    assert(
      JSON.stringify(Object.keys(overlayManifest.env)) ===
        JSON.stringify(expectedEnvironmentKeys),
      `Creation overlay environment contract changed unexpectedly: ${Object.keys(overlayManifest.env).join(', ')}`
    );
    assert(
      overlayManifest.files.length === expectedCrmSourceFiles.length,
      'CRM overlay file contract changed unexpectedly.'
    );
    assert(
      JSON.stringify(overlayManifest.files.map((file) => file.target)) ===
        JSON.stringify(expectedCrmSourceFiles),
      'CRM overlay source file ownership changed unexpectedly.'
    );
    const calendarSourceFiles = [
      'scripts/calendar-channel-scheduler.ts',
      'src/lib/site/selected-admin-screens.ts',
      'src/lib/site/selected-modules.ts',
      'src/lib/site/server/selected-contributions.ts',
      'src/lib/site/server/selected-schema.ts',
      'src/routes/availability/calendar/[token].ics/+server.ts'
    ];
    const calendarEnvironmentKeys = [
      'CALENDAR_CHANNELS_JSON',
      'CALENDAR_CREDENTIALS_JSON',
      'CALENDAR_ICALENDAR_EXPORTS_JSON',
      'CALENDAR_PROTECTED_ACTIVE_KEY_ID',
      'CALENDAR_PROTECTED_KEYS_JSON',
      'GOOGLE_CALENDAR_CLIENT_ID',
      'GOOGLE_CALENDAR_CLIENT_SECRET',
      'GOOGLE_CALENDAR_REDIRECT_URI'
    ];
    if (includesCalendar) {
      assert(
        JSON.stringify(Object.keys(selectedOverlayManifest.env)) ===
          JSON.stringify(calendarEnvironmentKeys),
        'Calendar overlay environment contract changed unexpectedly.'
      );
      assert(
        JSON.stringify(
          selectedOverlayManifest.files.map((file) => file.target)
        ) === JSON.stringify(calendarSourceFiles),
        'Calendar overlay source file ownership changed unexpectedly.'
      );
    }

    const defaultPackage = await readJson(
      path.join(verificationDirectory, 'default-site', 'package.json')
    );
    assert(
      !defaultPackage.carlinacms.recipes && !defaultPackage.carlinacms.features,
      'The ordinary starter unexpectedly records a recipe or creation feature.'
    );
    const selectedRecipes = await readStarterRecipes(
      packedCliRoot,
      creationFeature
    );
    assert(
      !JSON.stringify(defaultPackage).includes('module-crm'),
      'The ordinary starter depends on CRM.'
    );
    assert(
      !JSON.stringify(defaultPackage).includes('module-consent'),
      'The ordinary starter depends on Consent.'
    );
    const defaultSource = await directorySnapshot(
      path.join(verificationDirectory, 'default-site', 'src')
    );
    assert(
      Object.keys(defaultSource).every(
        (entry) => !entry.toLowerCase().includes('crm')
      ),
      'The ordinary starter contains a CRM source mount.'
    );
    assert(
      Object.keys(defaultSource).every(
        (entry) =>
          !entry.toLowerCase().includes('crm-consent') &&
          !entry.toLowerCase().includes('consent-config')
      ),
      'The ordinary starter contains a Consent-module source mount.'
    );
    const overlayTargets = new Set(
      [
        ...overlayManifest.files,
        ...(includesCalendar ? selectedOverlayManifest.files : [])
      ].map((file) => file.target)
    );
    for (const root of ['src', 'scripts']) {
      const baseFiles = await directorySnapshot(
        path.join(verificationDirectory, 'default-site', root)
      );
      const undeclared = Object.keys(
        await directorySnapshot(path.join(siteDirectory, root))
      ).filter(
        (entry) =>
          !Object.hasOwn(baseFiles, entry) &&
          !overlayTargets.has(`${root}/${entry}`)
      );
      assert(
        undeclared.length === 0,
        `Generated ${creationFeature} ${root} carries files neither the starter nor the overlay declares: ${undeclared.join(', ')}.`
      );
    }
    assert(
      !JSON.stringify(defaultPackage).includes('module-booking'),
      'The ordinary starter depends on Booking.'
    );
    assert(
      !JSON.stringify(defaultPackage).includes('module-payments'),
      'The ordinary starter depends on Payments.'
    );
    assert(
      Object.keys(defaultSource).every(
        (entry) => !entry.toLowerCase().includes('booking')
      ),
      'The ordinary starter contains a Booking source mount.'
    );

    const packageJson = await readJson(
      path.join(siteDirectory, 'package.json')
    );
    assert(
      JSON.stringify(packageJson.carlinacms.recipes) ===
        JSON.stringify(selectedRecipes) && !packageJson.carlinacms.features,
      'Creation did not record exactly the selected recipes.'
    );
    assert(
      packageJson.dependencies['@carlinacms/module-crm'] === crmVersion,
      'Generated CRM site does not pin the packed module version.'
    );
    assert(
      packageJson.carlinacms.schema.owners['@carlinacms/module-crm'] === 6,
      'Generated package schema owner is not CRM v6.'
    );
    if (includesConsent) {
      assert(
        packageJson.dependencies['@carlinacms/module-consent'] ===
          consentVersion,
        'Generated joined site does not pin the packed Consent module version.'
      );
      assert(
        packageJson.carlinacms.schema.owners['@carlinacms/module-consent'] ===
          8,
        'Generated package schema owner is not Consent v8.'
      );
      if (!isCombined) {
        assert(
          !packageJson.dependencies['@carlinacms/module-booking'],
          'Generated CRM-Consent site unexpectedly depends on Booking.'
        );
      }
    }
    if (isCombined) {
      assert(
        packageJson.dependencies['@carlinacms/integration-altcha'] ===
          altchaVersion,
        'Generated Booking site does not pin the packed ALTCHA integration version.'
      );
      assert(
        packageJson.carlinacms.schema.owners[
          '@carlinacms/integration-altcha'
        ] === 1,
        'Generated package schema owner is not ALTCHA v1.'
      );
    }
    if (includesBooking) {
      assert(
        packageJson.dependencies['@carlinacms/module-booking'] ===
          bookingVersion,
        'Generated CRM-Booking site does not pin the packed Booking module version.'
      );
      if (includesPayments) {
        assert(
          packageJson.dependencies['@carlinacms/module-payments'] ===
            paymentsVersion,
          'Generated Payments profile does not pin the packed Payments module version.'
        );
        assert(
          packageJson.carlinacms.schema.owners[
            '@carlinacms/module-payments'
          ] === 3,
          'Generated package schema owner is not Payments v3.'
        );
      } else {
        assert(
          !packageJson.dependencies['@carlinacms/module-payments'],
          'Generated Booking site unexpectedly selects the optional Payments module.'
        );
      }
      assert(
        packageJson.carlinacms.schema.owners['@carlinacms/module-booking'] ===
          adoptedBookingSchemaVersion,
        `Generated package schema owner is not Booking v${adoptedBookingSchemaVersion}.`
      );
      if (!isCombined) {
        assert(
          !packageJson.dependencies['@carlinacms/module-consent'],
          'Generated CRM-Booking site unexpectedly depends on Consent.'
        );
      }
    }
    if (includesCalendar) {
      assert(
        packageJson.dependencies['@carlinacms/module-calendar'] ===
          calendarVersion,
        'Generated Calendar site does not pin the packed module version.'
      );
      assert(
        packageJson.dependencies['@carlinacms/integration-google-calendar'] ===
          googleCalendarVersion,
        'Generated Calendar site does not pin the Google integration version.'
      );
      assert(
        packageJson.dependencies['@carlinacms/integration-icalendar'] ===
          iCalendarVersion,
        'Generated Calendar site does not pin the iCalendar integration version.'
      );
      assert(
        packageJson.carlinacms.schema.owners['@carlinacms/module-calendar'] ===
          2,
        'Generated package schema owner is not Calendar v2.'
      );
    }
    if (!includesConsent && !includesBooking) {
      assert(
        !packageJson.dependencies['@carlinacms/module-booking'],
        'Generated CRM-only site unexpectedly depends on Booking.'
      );
    }
    const adoption = await readJson(
      path.join(siteDirectory, 'carlinacms.schema.json')
    );
    const sveltekitOwner = adoption.owners['@carlinacms/sveltekit'];
    assert(
      sveltekitOwner?.schemaVersion === 10 &&
        sveltekitOwner.mode === 'site-history',
      'Generated SvelteKit adoption owner is not site-history v10.'
    );
    assert(
      JSON.stringify(sveltekitOwner.adoptedMigrations) ===
        JSON.stringify(sveltekitMigrationIds),
      'Generated SvelteKit adoption list is incomplete or reordered.'
    );
    const owner = adoption.owners['@carlinacms/module-crm'];
    assert(
      owner?.schemaVersion === 6 && owner.mode === 'site-history',
      'Generated CRM adoption owner is not site-history v6.'
    );
    assert(
      owner.sourceJournal === 'drizzle/meta/_journal.json',
      'Generated CRM source journal is not the site journal.'
    );
    assert(
      JSON.stringify(owner.adoptedMigrations) ===
        JSON.stringify(crmMigrationIds),
      'Generated CRM adoption list is incomplete or reordered.'
    );
    const consentOwner = adoption.owners['@carlinacms/module-consent'];
    if (includesConsent) {
      assert(
        consentOwner?.schemaVersion === 8 &&
          consentOwner.mode === 'site-history',
        'Generated Consent adoption owner is not site-history v8.'
      );
      assert(
        consentOwner.sourceJournal === 'drizzle/meta/_journal.json',
        'Generated Consent source journal is not the site journal.'
      );
      assert(
        JSON.stringify(consentOwner.adoptedMigrations) ===
          JSON.stringify(consentMigrationIds),
        'Generated Consent adoption list is incomplete or reordered.'
      );
      if (!isCombined) {
        assert(
          !adoption.owners['@carlinacms/module-booking'],
          'Generated CRM-Consent adoption unexpectedly contains Booking.'
        );
      }
    }
    if (isCombined) {
      const altchaOwner = adoption.owners['@carlinacms/integration-altcha'];
      assert(
        altchaOwner?.schemaVersion === 1 && altchaOwner.mode === 'site-history',
        'Generated ALTCHA adoption owner is not site-history v1.'
      );
      assert(
        altchaOwner.sourceJournal === 'drizzle/meta/_journal.json',
        'Generated ALTCHA source journal is not the site journal.'
      );
      assert(
        JSON.stringify(altchaOwner.adoptedMigrations) ===
          JSON.stringify(altchaMigrationIds),
        'Generated ALTCHA adoption list is incomplete or reordered.'
      );
    }
    if (includesBooking) {
      if (!isCombined)
        assert(
          !consentOwner,
          'Generated CRM-Booking adoption unexpectedly contains Consent.'
        );
      const bookingOwner = adoption.owners['@carlinacms/module-booking'];
      assert(
        bookingOwner?.schemaVersion === adoptedBookingSchemaVersion &&
          bookingOwner.mode === 'site-history',
        `Generated Booking adoption owner is not site-history v${adoptedBookingSchemaVersion}.`
      );
      assert(
        bookingOwner.sourceJournal === 'drizzle/meta/_journal.json',
        'Generated Booking source journal is not the site journal.'
      );
      assert(
        JSON.stringify(bookingOwner.adoptedMigrations) ===
          JSON.stringify(bookingMigrationIds),
        `Generated Booking v${adoptedBookingSchemaVersion} adoption list is incomplete or reordered.`
      );
    }
    if (includesCalendar) {
      const calendarOwner = adoption.owners['@carlinacms/module-calendar'];
      assert(
        calendarOwner?.schemaVersion === 2 &&
          calendarOwner.mode === 'site-history',
        'Generated Calendar adoption owner is not site-history v2.'
      );
      assert(
        calendarOwner.sourceJournal === 'drizzle/meta/_journal.json',
        'Generated Calendar source journal is not the site journal.'
      );
      assert(
        JSON.stringify(calendarOwner.adoptedMigrations) ===
          JSON.stringify(calendarMigrationIds),
        'Generated Calendar adoption list is incomplete or reordered.'
      );
    }
    const paymentsOwner = adoption.owners['@carlinacms/module-payments'];
    if (includesPayments) {
      assert(
        paymentsOwner?.schemaVersion === 3 &&
          paymentsOwner.mode === 'site-history',
        'Generated Payments adoption owner is not site-history v3.'
      );
      assert(
        paymentsOwner.sourceJournal === 'drizzle/meta/_journal.json',
        'Generated Payments source journal is not the site journal.'
      );
      assert(
        JSON.stringify(paymentsOwner.adoptedMigrations) ===
          JSON.stringify(paymentsMigrationIds),
        'Generated Payments adoption list is incomplete or reordered.'
      );
    } else {
      assert(
        !paymentsOwner,
        'Generated non-Payments profile adoption unexpectedly contains Payments.'
      );
    }
    if (isStripeCheckout) {
      assert(
        packageJson.dependencies['@carlinacms/integration-stripe-checkout'] ===
          stripeCheckoutVersion,
        'Generated Stripe Checkout profile does not pin the packed integration version.'
      );
    } else {
      assert(
        !packageJson.dependencies['@carlinacms/integration-stripe-checkout'],
        'Generated non-Stripe profile unexpectedly selects the Stripe Checkout integration.'
      );
    }
    if (!includesConsent && !includesBooking) {
      assert(
        !consentOwner,
        'Generated CRM-only adoption unexpectedly contains Consent.'
      );
      assert(
        !adoption.owners['@carlinacms/module-booking'],
        'Generated CRM-only adoption unexpectedly contains Booking.'
      );
    }
    const equalsPackage = await readJson(
      path.join(verificationDirectory, 'crm-equals-site', 'package.json')
    );
    const equalsAdoption = await readJson(
      path.join(
        verificationDirectory,
        'crm-equals-site',
        'carlinacms.schema.json'
      )
    );
    assert(
      JSON.stringify(equalsPackage.carlinacms.recipes) ===
        JSON.stringify(selectedRecipes),
      'The --with=<feature> syntax did not record the selected recipes.'
    );
    assert(
      equalsPackage.dependencies['@carlinacms/module-crm'] === crmVersion,
      'The --with=<feature> syntax did not pin the CRM dependency.'
    );
    assert(
      JSON.stringify(equalsAdoption.owners['@carlinacms/module-crm']) ===
        JSON.stringify(owner),
      'The two supported --with syntaxes produced different CRM schema adoption metadata.'
    );
    if (includesConsent) {
      assert(
        equalsPackage.dependencies['@carlinacms/module-consent'] ===
          consentVersion,
        'The equals syntax did not pin the Consent dependency.'
      );
      assert(
        JSON.stringify(equalsAdoption.owners['@carlinacms/module-consent']) ===
          JSON.stringify(consentOwner),
        'The two supported --with syntaxes produced different Consent schema adoption metadata.'
      );
    }
    if (includesBooking) {
      assert(
        equalsPackage.dependencies['@carlinacms/module-booking'] ===
          bookingVersion,
        'The equals syntax did not pin the Booking dependency.'
      );
      assert(
        JSON.stringify(equalsAdoption.owners['@carlinacms/module-booking']) ===
          JSON.stringify(adoption.owners['@carlinacms/module-booking']),
        'The two supported --with syntaxes produced different Booking schema adoption metadata.'
      );
    }
    if (includesPayments) {
      assert(
        equalsPackage.dependencies['@carlinacms/module-payments'] ===
          paymentsVersion,
        'The equals syntax did not pin the Payments dependency.'
      );
      assert(
        JSON.stringify(equalsAdoption.owners['@carlinacms/module-payments']) ===
          JSON.stringify(paymentsOwner),
        'The two supported --with syntaxes produced different Payments schema adoption metadata.'
      );
    }
    if (isStripeCheckout) {
      assert(
        equalsPackage.dependencies[
          '@carlinacms/integration-stripe-checkout'
        ] === stripeCheckoutVersion,
        'The equals syntax did not pin the Stripe Checkout integration dependency.'
      );
    }
    const environment = await readFile(
      path.join(siteDirectory, '.env.example'),
      'utf8'
    );
    const productionEnvironment = await readFile(
      path.join(siteDirectory, '.env.production.example'),
      'utf8'
    );
    for (const [name, value] of Object.entries(overlayManifest.env)) {
      assert(
        environment.includes(`${name}=${value}`),
        `Generated .env.example is missing ${name}.`
      );
      assert(
        productionEnvironment.includes(`${name}=${value}`),
        `Generated .env.production.example is missing ${name}.`
      );
      const expectedCommunicationValue =
        expectedBookingCommunicationExamples[name];
      assert(
        expectedCommunicationValue === undefined
          ? value.includes('replace-with')
          : value === expectedCommunicationValue,
        `Generated example has an unexpected value for ${name}.`
      );
    }
    if (includesCalendar) {
      for (const [name, value] of Object.entries(selectedOverlayManifest.env)) {
        assert(
          environment.includes(`${name}=${value}`),
          `Generated .env.example is missing ${name}.`
        );
        assert(
          productionEnvironment.includes(`${name}=${value}`),
          `Generated .env.production.example is missing ${name}.`
        );
      }
    }
    for (const relative of expectedCrmSourceFiles) {
      assert(
        await pathExists(path.join(siteDirectory, relative)),
        `Generated CRM file is missing: ${relative}.`
      );
    }
    if (includesCalendar) {
      for (const relative of calendarSourceFiles) {
        assert(
          await pathExists(path.join(siteDirectory, relative)),
          `Generated Calendar file is missing: ${relative}.`
        );
      }
      assert(
        packageJson.scripts?.['calendar:scheduler'] ===
          'tsx scripts/calendar-channel-scheduler.ts',
        'Generated Calendar profile does not expose the scheduler command.'
      );
    }
    if (includesBooking) {
      assert(
        packageJson.scripts?.['booking:worker'] === undefined &&
          packageJson.scripts?.['durable-work:worker'] ===
            'tsx scripts/durable-work-worker.ts',
        'Generated Booking profile must run its communication handlers on the base durable work worker.'
      );
      const contributions = compactCode(
        await readFile(
          path.join(
            siteDirectory,
            'src/lib/site/server/selected-contributions.ts'
          ),
          'utf8'
        )
      );
      // Retention participants run in list order and CRM finalizes the
      // identity family, so it stays last.
      const expectedContributions = [
        'dataSubjectRetentionContribution()',
        ...(includesConsent ? ['consent'] : []),
        ...(includesBooking && includesConsent ? ['altchaContribution()'] : []),
        isCombined ? 'booking' : 'bookingContribution()',
        ...(includesPayments ? ['paymentsContribution()'] : []),
        ...(isStripeCheckout ? ['stripeCheckout'] : []),
        ...(includesCalendar
          ? [
              'calendar',
              'googleCalendarContribution()',
              'icalendarContribution()'
            ]
          : []),
        'crmContribution()'
      ];
      assert(
        contributions.includes(
          compactCode(
            `export const selectedContributions = [${expectedContributions.join(', ')}]`
          )
        ),
        `Generated ${creationFeature} contributions are not listed exactly in retention order.`
      );
      if (isCombined) {
        assert(
          contributions.includes(
            compactCode(
              includesPayments
                ? 'export const booking = bookingContribution({ publicReservation: true, payments: true });'
                : 'export const booking = bookingContribution({ publicReservation: true });'
            )
          ),
          'Generated Booking contribution does not select the profile guest flow and payments.'
        );
        const bookingRoute = await readFile(
          path.join(
            siteDirectory,
            'src/routes/[locale]/booking/+page.server.ts'
          ),
          'utf8'
        );
        // The route mounts Booking's page factory on the composed contribution;
        // the factory resolves the guest flow, which the platform's route tests
        // and package keep.
        assert(
          bookingRoute.includes('createBookingPublicPage') &&
            bookingRoute.includes('contribution: booking') &&
            bookingRoute.includes('siteComposition'),
          'Generated Booking route does not reach the guest flow through the composed Booking contribution.'
        );
      }
      const adminScreens = await readFile(
        path.join(siteDirectory, 'src/lib/site/selected-admin-screens.ts'),
        'utf8'
      );
      for (const components of [
        'bookingAdminScreenComponents',
        ...(includesCalendar ? ['calendarAdminScreenComponents'] : []),
        ...(includesConsent ? ['consentAdminScreenComponents'] : []),
        'crmAdminScreenComponents'
      ]) {
        assert(
          adminScreens.includes(`...${components}`),
          `Generated Booking administration screens omit ${components}.`
        );
      }
      if (includesPayments) {
        const selectedModules = await readFile(
          path.join(siteDirectory, 'src/lib/site/selected-modules.ts'),
          'utf8'
        );
        const selectedSchema = await readFile(
          path.join(siteDirectory, 'src/lib/site/server/selected-schema.ts'),
          'utf8'
        );
        assert(
          selectedModules.includes('paymentsCmsModule'),
          'Generated Payments selected-module export omits Payments.'
        );
        assert(
          selectedSchema.includes(
            '@carlinacms/module-payments/server/db-schema'
          ),
          'Generated Payments selected schema omits the Payments server schema export.'
        );
      }
      if (isStripeCheckout) {
        const webhook = await readFile(
          path.join(siteDirectory, 'src/routes/api/stripe/webhook/+server.ts'),
          'utf8'
        );
        assert(
          webhook.includes('createStripeWebhookRoute') &&
            webhook.includes('contribution: stripeCheckout'),
          'Generated Stripe webhook does not read the composed Stripe Checkout contribution.'
        );
      }
      if (includesCalendar) {
        const scheduler = compactCode(
          await readFile(
            path.join(siteDirectory, 'scripts/calendar-channel-scheduler.ts'),
            'utf8'
          )
        );
        assert(
          scheduler.includes(
            compactCode('siteComposition.services(calendar).scheduler.run(')
          ),
          'Generated Calendar scheduler does not run the composed Calendar scheduler.'
        );
        const feed = compactCode(
          await readFile(
            path.join(
              siteDirectory,
              'src/routes/availability/calendar/[token].ics/+server.ts'
            ),
            'utf8'
          )
        );
        assert(
          feed.includes(
            compactCode('siteComposition.services(calendar).feeds')
          ),
          'Generated iCalendar route does not read the composed Calendar feeds.'
        );
      }
    }
    const publicSourceRoot = path.join(siteDirectory, 'src');
    const publicSource = [];
    async function collect(directory, prefix = '') {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const relative = path.join(prefix, entry.name).replaceAll('\\', '/');
        const target = path.join(directory, entry.name);
        if (entry.isDirectory()) await collect(target, relative);
        else if (entry.name.endsWith('.ts') || entry.name.endsWith('.svelte'))
          publicSource.push([relative, await readFile(target, 'utf8')]);
      }
    }
    await collect(publicSourceRoot);
    for (const [relative, source] of publicSource) {
      if (
        expectedCrmSourceFiles.some(
          (file) => file.replace(/^src\//u, '') === relative
        ) ||
        (includesCalendar &&
          calendarSourceFiles.some(
            (file) => file.replace(/^src\//u, '') === relative
          )) ||
        relative.startsWith('routes/admin/crm/') ||
        relative.includes('/server/crm-') ||
        relative.includes('/server/selected-')
      )
        continue;
      assert(
        !source.includes('@carlinacms/module-crm'),
        `CRM implementation leaked into public/default source: ${relative}.`
      );
      assert(
        !source.includes('CRM_LOOKUP_') &&
          !source.includes('CRM_RECTIFICATION_'),
        `CRM secret configuration leaked into source: ${relative}.`
      );
      assert(
        !source.includes('@carlinacms/module-consent'),
        `Consent implementation leaked into public/default source: ${relative}.`
      );
      assert(
        !source.includes('CONSENT_SUBJECT_TOKEN_'),
        `Consent secret configuration leaked into source: ${relative}.`
      );
      assert(
        !source.includes('@carlinacms/module-booking'),
        `Booking implementation leaked into public/default source: ${relative}.`
      );
      assert(
        !source.includes('@carlinacms/module-payments'),
        `Payments implementation leaked into public/default source: ${relative}.`
      );
    }
  }
  return { assertDefaultAndOverlaySources };
}
