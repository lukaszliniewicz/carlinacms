import { createBookingSchemaExpectations } from './booking-schema.mjs';
import { createPaymentsSchemaExpectations } from './payments-schema.mjs';

/**
 * @param {string} [creationFeature]
 */
export function createStarterProfile(creationFeature = 'crm') {
  if (
    ![
      'crm',
      'crm-consent',
      'crm-booking',
      'crm-consent-booking',
      'crm-consent-booking-payments',
      'crm-consent-booking-payments-stripe-checkout',
      'crm-consent-booking-payments-stripe-checkout-calendar'
    ].includes(creationFeature)
  ) {
    throw new Error(
      'CRM starter verification received an unsupported creation profile.'
    );
  }
  const includesCalendar =
    creationFeature === 'crm-consent-booking-payments-stripe-checkout-calendar';
  const isStripeCheckout =
    creationFeature === 'crm-consent-booking-payments-stripe-checkout' ||
    includesCalendar;
  const includesPayments =
    creationFeature === 'crm-consent-booking-payments' || isStripeCheckout;
  const isCombined =
    creationFeature === 'crm-consent-booking' || includesPayments;
  const includesConsent = creationFeature === 'crm-consent' || isCombined;
  const includesBooking = creationFeature === 'crm-booking' || isCombined;
  // Every Booking-bearing profile deliberately adopts the complete
  // Booking-owned v1-v23 chain, including stay discounts and occupied-night
  // minimums, retained-deposit snapshots and cancellation-resolution evidence.
  // Schema adoption does not select a provider for a provider-neutral profile.
  const installedBookingSchemaVersion = 23;
  const adoptedBookingSchemaVersion = 23;
  const crmMigrationIds = Array.from(
    { length: 6 },
    (_, index) => `@carlinacms/module-crm:${String(index + 1).padStart(4, '0')}`
  );
  const consentMigrationIds = Array.from(
    { length: 8 },
    (_, index) =>
      `@carlinacms/module-consent:${String(index + 1).padStart(4, '0')}`
  );
  const bookingMigrationIds = Array.from(
    { length: adoptedBookingSchemaVersion },
    (_, index) =>
      `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
  );
  const installedBookingMigrationIds = Array.from(
    { length: installedBookingSchemaVersion },
    (_, index) =>
      `@carlinacms/module-booking:${String(index + 1).padStart(4, '0')}`
  );
  const paymentsMigrationIds = Array.from(
    { length: 3 },
    (_, index) =>
      `@carlinacms/module-payments:${String(index + 1).padStart(4, '0')}`
  );
  const calendarMigrationIds = [
    '@carlinacms/module-calendar:0001',
    '@carlinacms/module-calendar:0002'
  ];
  const altchaMigrationIds = ['@carlinacms/integration-altcha:0001'];
  const sveltekitMigrationIds = Array.from(
    { length: 9 },
    (_, index) => `@carlinacms/sveltekit:${String(index + 1).padStart(4, '0')}`
  );
  const expectedAdoptionMigrationCount =
    sveltekitMigrationIds.length +
    crmMigrationIds.length +
    (isCombined ? altchaMigrationIds.length : 0) +
    (includesConsent ? consentMigrationIds.length : 0) +
    (includesBooking ? bookingMigrationIds.length : 0) +
    (includesPayments ? paymentsMigrationIds.length : 0) +
    (includesCalendar ? calendarMigrationIds.length : 0);
  // Deliberately exact final schema shape. CRM:0006 retires the older export
  // review table; any package schema change must update this release verifier.
  const expectedCrmTables = [
    'crm_addresses',
    'crm_contact_points',
    'crm_interactions',
    'crm_parties',
    'crm_party_addresses',
    'crm_party_legal_hold_state',
    'crm_party_merge_redirects',
    'crm_party_merge_reviews',
    'crm_party_names',
    'crm_party_privacy_action_blockers',
    'crm_party_privacy_action_fields',
    'crm_party_privacy_actions',
    'crm_party_privacy_operation_reviews',
    'crm_party_relationships',
    'crm_party_sources',
    'crm_party_tags',
    'crm_tags'
  ];
  const expectedConsentTables = [
    'consent_document_localizations',
    'consent_document_receipts',
    'consent_document_versions',
    'consent_documents',
    'consent_legal_hold_states',
    'consent_privacy_action_blockers',
    'consent_privacy_actions',
    'consent_preference_actions',
    'consent_purpose_events',
    'consent_purposes',
    'consent_subjects'
  ];
  const expectedAltchaTables = ['altcha_challenges'];
  const {
    expectedBookingTablesV9,
    expectedBookingColumnsV9,
    expectedBookingIndexesV9,
    expectedBookingForeignKeysV9,
    expectedBookingChecksV9,
    bookingResumeFlowColumns,
    bookingResumeFlowIndexes,
    bookingResumeFlowForeignKeys,
    bookingResumeFlowChecks,
    bookingPaymentIndexes,
    bookingPaymentForeignKeys,
    bookingPaymentChecks,
    bookingPaymentColumns,
    bookingPaymentTables,
    expectedBookingTables,
    expectedBookingColumns,
    expectedBookingIndexes,
    expectedBookingForeignKeys,
    expectedBookingChecks,
    expectedBookingCompletionProofColumnSignatureV9,
    expectedBookingCompletionProofColumnSignatureV10,
    expectedBookingCompletionProofColumnSignature,
    expectedBookingCommunicationDispatchColumnSignature
  } = createBookingSchemaExpectations();
  const {
    expectedPaymentsColumns,
    expectedPaymentsIndexes,
    expectedPaymentsForeignKeys,
    expectedPaymentsChecks
  } = createPaymentsSchemaExpectations();
  // Every profile composes through contributions and keeps the base
  // template's quality baselines.
  const expectedCrmSourceFiles = isStripeCheckout
    ? [
        'src/lib/site/booking-payment-presentation.ts',
        'src/lib/site/consent-preference-policy.ts',
        'src/lib/site/selected-admin-screens.ts',
        'src/lib/site/selected-modules.ts',
        'src/lib/site/server/booking-payment-return-bridge.ts',
        'src/lib/site/server/booking-payment-return-locale.ts',
        'src/lib/site/server/form-action-policy.ts',
        'src/lib/site/server/selected-contributions.ts',
        'src/lib/site/server/selected-schema.ts',
        'src/routes/[locale]/booking/+page.server.ts',
        'src/routes/[locale]/booking/+page.svelte',
        'src/routes/[locale]/booking/abuse-challenge/+server.ts',
        'src/routes/[locale]/booking/payment/+page.server.ts',
        'src/routes/[locale]/booking/payment/+page.svelte',
        'src/routes/[locale]/booking/payment/cancel/+page.server.ts',
        'src/routes/[locale]/booking/payment/cancel/+page.svelte',
        'src/routes/[locale]/booking/payment/complete/+page.server.ts',
        'src/routes/[locale]/booking/payment/complete/+page.svelte',
        'src/routes/[locale]/booking/payment/start/+server.ts',
        'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts',
        'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.svelte',
        'src/routes/[locale]/privacy-settings/+page.server.ts',
        'src/routes/[locale]/privacy-settings/+page.svelte',
        'src/routes/[locale]/privacy-settings/submit/+server.ts',
        'src/routes/api/stripe/webhook/+server.ts',
        'src/routes/booking/payment/cancel/+page.server.ts',
        'src/routes/booking/payment/complete/+page.server.ts'
      ]
    : isCombined
      ? [
          'src/lib/site/consent-preference-policy.ts',
          'src/lib/site/selected-admin-screens.ts',
          'src/lib/site/selected-modules.ts',
          'src/lib/site/server/selected-contributions.ts',
          'src/lib/site/server/selected-schema.ts',
          'src/routes/[locale]/booking/+page.server.ts',
          'src/routes/[locale]/booking/+page.svelte',
          'src/routes/[locale]/booking/abuse-challenge/+server.ts',
          'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts',
          'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.svelte',
          'src/routes/[locale]/privacy-settings/+page.server.ts',
          'src/routes/[locale]/privacy-settings/+page.svelte',
          'src/routes/[locale]/privacy-settings/submit/+server.ts'
        ]
      : includesConsent
        ? [
            'src/lib/site/consent-preference-policy.ts',
            'src/lib/site/selected-admin-screens.ts',
            'src/lib/site/selected-modules.ts',
            'src/lib/site/server/selected-contributions.ts',
            'src/lib/site/server/selected-schema.ts',
            'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.server.ts',
            'src/routes/[locale]/privacy-documents/[documentCode]/[versionLabel]/+page.svelte',
            'src/routes/[locale]/privacy-settings/+page.server.ts',
            'src/routes/[locale]/privacy-settings/+page.svelte',
            'src/routes/[locale]/privacy-settings/submit/+server.ts'
          ]
        : [
            'src/lib/site/selected-admin-screens.ts',
            'src/lib/site/selected-modules.ts',
            'src/lib/site/server/selected-contributions.ts',
            'src/lib/site/server/selected-schema.ts'
          ];
  const forbiddenClientIdentifiers = [
    'BOOKING_LEGAL_HOLD_REASON_CODE',
    'BOOKING_COMMUNICATION_INTERNAL_LOCALE',
    'BOOKING_COMMUNICATION_INTERNAL_RECIPIENT',
    'BOOKING_COMMUNICATION_MESSAGE_ID_DOMAIN',
    'BOOKING_COMMUNICATION_RETENTION_DAYS',
    'BOOKING_INTAKE_EVIDENCE_ACTIVE_KEY_ID',
    'BOOKING_INTAKE_EVIDENCE_KEYS_JSON',
    'ALTCHA_MASTER_SECRET',
    'BOOKING_PUBLIC_ABUSE_FALLBACK_URLS_JSON',
    'BOOKING_PUBLIC_CSRF_ACTIVE_KEY_ID',
    'BOOKING_PUBLIC_CSRF_KEYS_JSON',
    'BOOKING_PUBLIC_PROTOCOL_HMAC_KEY',
    'BOOKING_PUBLIC_RESUME_ACTIVE_KEY_ID',
    'BOOKING_PUBLIC_RESUME_KEYS_JSON',
    'BOOKING_PUBLIC_RESERVATION_SYSTEM_ACTOR_ID',
    'CRM_LOOKUP_ACTIVE_KEY_ID',
    'CRM_LOOKUP_KEYS_JSON',
    'CRM_RECTIFICATION_HMAC_KEY',
    'crm-config',
    'booking-config',
    'booking-public-reservation-config',
    'booking-abuse-protection',
    'crm-database',
    'crmParties',
    'createCrmAdminService'
  ];
  if (includesConsent) {
    forbiddenClientIdentifiers.push(
      'CONSENT_SUBJECT_TOKEN_KEYS_JSON',
      'CONSENT_LEGAL_HOLD_REASON_CODE',
      'consent-config',
      'consentDocuments',
      'createConsentEvidenceService'
    );
  }
  if (includesBooking) {
    forbiddenClientIdentifiers.push(
      'crm-booking-database',
      'booking-communication-worker',
      'bookingResources',
      'createBookingAdminService',
      'booking.availability-block'
    );
  }
  if (includesPayments) {
    forbiddenClientIdentifiers.push(
      'paymentsObligations',
      'createPaymentsService',
      'paymentObligationProvisioningCapability',
      'paymentSettlementConsumerCapability',
      '@carlinacms/module-payments/server'
    );
  }
  if (isStripeCheckout) {
    forbiddenClientIdentifiers.push(
      'STRIPE_CHECKOUT_MODE',
      'STRIPE_CHECKOUT_PAYMENT_HOLD_DURATION_SECONDS',
      'STRIPE_CHECKOUT_RESTRICTED_API_KEY',
      'STRIPE_CHECKOUT_SUCCESS_URL',
      'STRIPE_CHECKOUT_CANCEL_URL',
      'STRIPE_CHECKOUT_PRODUCT_LABEL',
      'STRIPE_WEBHOOK_CURRENT_ENDPOINT_SECRET',
      'STRIPE_WEBHOOK_PREVIOUS_ENDPOINT_SECRET',
      'stripe-checkout-config',
      'createStripeCheckoutProvider',
      'stripeCheckoutPaymentCollectionProvider',
      '@carlinacms/integration-stripe-checkout'
    );
  }
  if (includesCalendar) {
    forbiddenClientIdentifiers.push(
      'CALENDAR_CHANNELS_JSON',
      'CALENDAR_CREDENTIALS_JSON',
      'CALENDAR_ICALENDAR_EXPORTS_JSON',
      'CALENDAR_PROTECTED_ACTIVE_KEY_ID',
      'CALENDAR_PROTECTED_KEYS_JSON',
      'GOOGLE_CALENDAR_CLIENT_ID',
      'GOOGLE_CALENDAR_CLIENT_SECRET',
      'GOOGLE_CALENDAR_REDIRECT_URI',
      'calendar-config',
      'calendar-protected-values'
    );
  }

  return {
    includesCalendar,
    isStripeCheckout,
    includesPayments,
    isCombined,
    includesConsent,
    includesBooking,
    installedBookingSchemaVersion,
    adoptedBookingSchemaVersion,
    crmMigrationIds,
    consentMigrationIds,
    bookingMigrationIds,
    installedBookingMigrationIds,
    paymentsMigrationIds,
    calendarMigrationIds,
    altchaMigrationIds,
    sveltekitMigrationIds,
    expectedAdoptionMigrationCount,
    expectedCrmTables,
    expectedConsentTables,
    expectedAltchaTables,
    expectedCrmSourceFiles,
    forbiddenClientIdentifiers,
    expectedBookingTablesV9,
    expectedBookingColumnsV9,
    expectedBookingIndexesV9,
    expectedBookingForeignKeysV9,
    expectedBookingChecksV9,
    bookingResumeFlowColumns,
    bookingResumeFlowIndexes,
    bookingResumeFlowForeignKeys,
    bookingResumeFlowChecks,
    bookingPaymentIndexes,
    bookingPaymentForeignKeys,
    bookingPaymentChecks,
    bookingPaymentColumns,
    bookingPaymentTables,
    expectedBookingTables,
    expectedBookingColumns,
    expectedBookingIndexes,
    expectedBookingForeignKeys,
    expectedBookingChecks,
    expectedBookingCompletionProofColumnSignatureV9,
    expectedBookingCompletionProofColumnSignatureV10,
    expectedBookingCompletionProofColumnSignature,
    expectedBookingCommunicationDispatchColumnSignature,
    expectedPaymentsColumns,
    expectedPaymentsIndexes,
    expectedPaymentsForeignKeys,
    expectedPaymentsChecks
  };
}
