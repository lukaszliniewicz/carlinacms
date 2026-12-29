import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import * as crmSchema from '@carlinacms/module-crm/server/db-schema';
import * as bookingSchema from '@carlinacms/module-booking/server/db-schema';
import {
  createBookingAdminService,
  createBookingReservationIntakeService
} from '@carlinacms/module-booking/server/service';
import {
  createBookingLegalReceiptSnapshot,
  type BookingGuestIntakeInput
} from '@carlinacms/module-booking/server/reservation-intake';
import { createBookingPrivacyParticipantComposition } from '@carlinacms/module-booking/server/privacy-participant';
import { createBookingCommunicationDeliveryHandler } from '@carlinacms/module-booking/server/communication-delivery';
import { createBookingPriceAdjustmentService } from '@carlinacms/module-booking/server/price-adjustments';
import { createCrmDataSubjectIdentityProvider } from '@carlinacms/module-crm/server/provider';
import { createCrmOutboundCommunicationTimelineProvider } from '@carlinacms/module-crm/server/provider';
import { isSafeBookingPrivacyExportRecord } from '@carlinacms/module-booking/server/privacy-contracts';
import { chunkBookingCommunicationExportText } from '@carlinacms/module-booking/server/privacy-repository';
import { createCrmPrivacyParticipantComposition } from '@carlinacms/module-crm/server/privacy-participant';
import type { CrmDatabase } from '@carlinacms/module-crm/server/database';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type { BookingSystemActor } from '@carlinacms/module-booking/server/contracts';
import type { DurableOutboxJob } from '@carlinacms/sveltekit/server/durable-work';
import type {
  MailDeliveryResult,
  TransactionalMailDeliveryAdapter,
  TransactionalMailDeliveryRequest
} from '@carlinacms/core/mail-delivery';
import { createDataSubjectRetentionCoordinatorV2 } from '@carlinacms/sveltekit/server/data-subject-retention';
import { dataSubjectRetentionAuditContextFromOperation } from '@carlinacms/sveltekit/server/privacy-audit';
import { issueDataSubjectRetentionReviewTokenCarrierV2 } from '@carlinacms/sveltekit/server/privacy-review-token';
import {
  normalizeDataSubjectRetentionCompositionV2,
  type DataSubjectIdentityResolution
} from '@carlinacms/core/data-subject-retention';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.MIGRATION_TEST_DATABASE_URL?.trim();
if (!url) throw new Error('MIGRATION_TEST_DATABASE_URL is required.');
const parsed = new URL(url);
const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
if (
  !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
  !/^[A-Za-z0-9_]+$/u.test(databaseName) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
) {
  throw new Error(
    'Combined runtime verification requires a loopback disposable test/verify database.'
  );
}

const pool = createPool({
  host: parsed.hostname,
  port: Number(parsed.port || 3306),
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
  database: databaseName,
  multipleStatements: true,
  connectionLimit: 4,
  timezone: 'Z'
});
const database = drizzle(pool, {
  schema: { ...coreSchema, ...crmSchema, ...bookingSchema },
  mode: 'default'
});
const crmDatabase = database as unknown as CrmDatabase;
const bookingDatabase = database as unknown as BookingDatabase;
const clock = { now: () => new Date() };
const bookingActor = {
  userId: 'combined-booking-admin',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
const systemActor: BookingSystemActor = {
  systemActorId: 'combined-booking-system',
  surface: 'system'
};

function factory(prefix: string) {
  let sequence = 0;
  return { next: () => `${prefix}-${String(++sequence).padStart(4, '0')}` };
}

async function apply(file: string): Promise<void> {
  await pool.query(await readFile(path.join(root, file), 'utf8'));
}

/**
 * Applies every migration a module's manifest lists, in order, so this
 * verifier keeps up with the module's schema instead of a copied list.
 */
async function applyModuleMigrations(
  packageDirectory: string,
  owner: string
): Promise<void> {
  const directory = path.join(root, packageDirectory);
  const manifest = JSON.parse(
    await readFile(path.join(directory, 'migrations/manifest.json'), 'utf8')
  ) as {
    readonly owner: string;
    readonly schemaVersion: number;
    readonly migrations: readonly {
      readonly id: string;
      readonly file: string;
    }[];
  };
  if (
    manifest.owner !== owner ||
    !Number.isSafeInteger(manifest.schemaVersion) ||
    manifest.schemaVersion !== manifest.migrations.length
  ) {
    throw new Error(`The ${owner} migration manifest is invalid.`);
  }
  for (const [index, migration] of manifest.migrations.entries()) {
    const file = path.resolve(directory, migration.file);
    if (
      migration.id !== `${owner}:${String(index + 1).padStart(4, '0')}` ||
      !migration.file.endsWith('.sql') ||
      !file.startsWith(`${directory}${path.sep}`)
    ) {
      throw new Error(`The ${owner} migration manifest sequence is invalid.`);
    }
    await apply(path.relative(root, file));
  }
}

async function clean(): Promise<void> {
  await pool.query(`
    SET FOREIGN_KEY_CHECKS = 0;
    DROP TRIGGER IF EXISTS crm_booking_retention_order;
    DROP TABLE IF EXISTS booking_public_reservation_resume_flows;
    DROP TABLE IF EXISTS booking_scheduled_mail_dispatches;
    DROP TABLE IF EXISTS booking_reservation_adjustments, booking_cancellation_requests; DROP TABLE IF EXISTS booking_payment_reconciliation_cases;
    DROP TABLE IF EXISTS booking_payment_settlement_receipts;
    DROP TABLE IF EXISTS booking_payment_schedule_items;
    DROP TABLE IF EXISTS booking_payment_schedules;
    DROP TABLE IF EXISTS booking_payment_holds;
    DROP TABLE IF EXISTS booking_reservation_retained_legal_evidence;
    DROP TABLE IF EXISTS booking_communication_dispatches;
    DROP TABLE IF EXISTS booking_public_reservation_completion_proofs;
    DROP TABLE IF EXISTS booking_party_legal_hold_states;
    DROP TABLE IF EXISTS booking_privacy_action_blockers;
    DROP TABLE IF EXISTS booking_privacy_actions;
    DROP TABLE IF EXISTS booking_reservations;
    DROP TABLE IF EXISTS booking_reservation_legal_receipt_snapshots;
    DROP TABLE IF EXISTS booking_reservation_special_wishes;
    DROP TABLE IF EXISTS booking_reservation_guest_snapshots;
    DROP TABLE IF EXISTS booking_reservation_intakes;
    DROP TABLE IF EXISTS booking_holds;
    DROP TABLE IF EXISTS booking_quotes;
    DROP TABLE IF EXISTS booking_reservation_policies;
    DROP TABLE IF EXISTS booking_pricing_rules;
    DROP TABLE IF EXISTS booking_pricing_plans;
    DROP TABLE IF EXISTS booking_command_receipts;
    DROP TABLE IF EXISTS booking_availability_blocks;
    DROP TABLE IF EXISTS booking_resources;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews;
    DROP TABLE IF EXISTS crm_party_privacy_operation_reviews__0006_rollback_retired;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews;
    DROP TABLE IF EXISTS crm_party_privacy_export_reviews__0006_retired;
    DROP TABLE IF EXISTS crm_party_privacy_actions;
    DROP TABLE IF EXISTS crm_party_privacy_action_fields;
    DROP TABLE IF EXISTS crm_party_privacy_action_blockers;
    DROP TABLE IF EXISTS crm_party_legal_hold_state;
    DROP TABLE IF EXISTS crm_party_merge_reviews;
    DROP TABLE IF EXISTS crm_party_merge_redirects;
    DROP TABLE IF EXISTS crm_party_sources;
    DROP TABLE IF EXISTS crm_interactions;
    DROP TABLE IF EXISTS crm_party_tags;
    DROP TABLE IF EXISTS crm_tags;
    DROP TABLE IF EXISTS crm_party_relationships;
    DROP TABLE IF EXISTS crm_party_addresses;
    DROP TABLE IF EXISTS crm_addresses;
    DROP TABLE IF EXISTS crm_contact_points;
    DROP TABLE IF EXISTS crm_party_names;
    DROP TABLE IF EXISTS crm_parties;
    DROP TABLE IF EXISTS audit_events;
    DROP TABLE IF EXISTS durable_outbox_jobs;
    DROP TABLE IF EXISTS durable_inbox_receipts;
    DROP TABLE IF EXISTS site_locales;
    DROP TABLE IF EXISTS pages;
    SET FOREIGN_KEY_CHECKS = 1;
  `);
}

const existing = await pool.query(
  'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
);
if (!Array.isArray(existing[0]) || existing[0].length > 0) {
  await pool.end();
  throw new Error(
    `Refusing to use non-empty combined runtime database "${databaseName}".`
  );
}
const owned = true;
try {
  await pool.query(`
    CREATE TABLE pages (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      body_html LONGTEXT NOT NULL
    ) ENGINE=InnoDB;
    CREATE TABLE site_locales (
      code VARCHAR(35) NOT NULL PRIMARY KEY,
      english_name VARCHAR(120) NOT NULL,
      native_name VARCHAR(120) NOT NULL,
      direction VARCHAR(3) NOT NULL DEFAULT 'ltr',
      og_locale VARCHAR(35) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'published',
      sort_order INT NOT NULL DEFAULT 0,
      lock_version INT NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX site_locales_status_order_idx (status, sort_order)
    ) ENGINE=InnoDB;
    CREATE TABLE audit_events (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      actor_id VARCHAR(36),
      action VARCHAR(120) NOT NULL,
      entity_type VARCHAR(40),
      entity_id VARCHAR(36),
      payload JSON,
      ip_address VARCHAR(64),
      created_at DATETIME(6) NOT NULL
    ) ENGINE=InnoDB;
    INSERT INTO site_locales (code, english_name, native_name, direction, og_locale, status)
      VALUES ('en', 'English', 'English', 'ltr', 'en_US', 'active'),
             ('pl', 'Polish', 'Polski', 'ltr', 'pl_PL', 'active');
  `);
  await apply('packages/cms-sveltekit/migrations/0001-structured-content.sql');
  await apply(
    'packages/cms-sveltekit/migrations/0004-durable-integration-work.sql'
  );
  await applyModuleMigrations('packages/modules/crm', '@carlinacms/module-crm');
  await applyModuleMigrations(
    'packages/modules/booking',
    '@carlinacms/module-booking'
  );

  const partyId = 'combined-retention-party';
  await pool.query(
    "INSERT INTO crm_parties (id, kind, state, lock_version) VALUES (?, 'person', 'active', 1)",
    [partyId]
  );
  const bookingService = createBookingAdminService({
    database: bookingDatabase,
    clock,
    idFactory: factory('combined-booking')
  });
  const resource = await bookingService.createResource(
    {
      code: 'combined-retention-resource',
      label: 'Combined retention resource',
      timezone: 'Europe/Warsaw',
      currency: 'PLN'
    },
    'combined-resource-create',
    bookingActor
  );
  assert.equal(resource.ok, true);
  if (!resource.ok)
    throw new Error('Combined runtime resource creation failed.');
  const draft = await bookingService.createPricingPlanDraft(
    {
      resourceId: resource.data.id,
      label: 'Combined retention pricing',
      currency: 'PLN'
    },
    'combined-pricing-draft',
    bookingActor
  );
  assert.equal(draft.ok, true);
  if (!draft.ok) throw new Error('Combined runtime pricing draft failed.');
  const rules = await bookingService.replacePricingPlanRules(
    {
      planId: draft.data.id,
      lockVersion: draft.data.version,
      rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 100 }]
    },
    'combined-pricing-rules',
    bookingActor
  );
  assert.equal(rules.ok, true);
  if (!rules.ok) throw new Error('Combined runtime pricing rules failed.');
  const published = await bookingService.publishPricingPlan(
    {
      planId: draft.data.id,
      lockVersion: rules.data.version
    },
    'combined-pricing-publish',
    bookingActor
  );
  assert.equal(published.ok, true);
  if (!published.ok)
    throw new Error('Combined runtime pricing publish failed.');
  const policyDraft = await bookingService.createReservationPolicyDraft(
    {
      resourceId: resource.data.id,
      label: 'Combined retention policy',
      deposit: { mode: 'basis-points', basisPoints: 300, dueWithinHours: 24 },
      balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 7 },
      cancellation: { mode: 'non-refundable' }
    },
    'combined-policy-draft',
    bookingActor
  );
  assert.equal(policyDraft.ok, true);
  if (!policyDraft.ok) throw new Error('Combined runtime policy draft failed.');
  const policy = await bookingService.publishReservationPolicy(
    {
      policyId: policyDraft.data.id,
      lockVersion: policyDraft.data.lockVersion
    },
    'combined-policy-publish',
    bookingActor
  );
  assert.equal(policy.ok, true);
  if (!policy.ok) throw new Error('Combined runtime policy publish failed.');
  const ahead = (days: number) =>
    new Date(new Date().setUTCHours(12, 0, 0, 0) + days * 24 * 60 * 60 * 1_000);
  const quote = await bookingService.issueQuote(
    {
      resourceId: resource.data.id,
      request: {
        arrival: ahead(120).toISOString().slice(0, 10),
        departure: ahead(122).toISOString().slice(0, 10),
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      },
      offerExpiresAt: ahead(30).toISOString()
    },
    'combined-quote',
    bookingActor
  );
  if (quote.ok !== true)
    throw new Error(`Combined runtime quote failed: ${JSON.stringify(quote)}`);
  const quoteId = (quote.data as { readonly id: string }).id;
  const hold = await bookingService.createHold(
    {
      quoteId,
      expiresAt: ahead(29).toISOString()
    },
    'combined-hold',
    bookingActor
  );
  if (hold.ok !== true) throw new Error('Combined runtime hold failed.');
  const intakeService = createBookingReservationIntakeService({
    database: bookingDatabase,
    clock,
    idFactory: { next: randomUUID },
    communication: {
      internalRecipient: 'owner@example.invalid',
      internalLocale: 'en',
      messageIdDomain: 'example.invalid',
      retentionDays: 30
    },
    evidenceProtector: {
      async protect(input) {
        const digest = createHmac(
          'sha256',
          'combined-booking-evidence-key-32-bytes'
        )
          .update(
            `carlinacms.booking.intake-evidence.v1\0${input.purpose}\0${input.canonicalEvidence}`
          )
          .digest('hex');
        return { currentKey: digest, activeKeys: [digest] };
      }
    }
  });
  const begun = await intakeService.beginReservationIntake(
    { holdId: hold.data.id, lockVersion: hold.data.version },
    'combined-intake-begin',
    systemActor
  );
  if (begun.ok !== true)
    throw new Error('Combined runtime intake begin failed.');
  const guest: BookingGuestIntakeInput = {
    partyId,
    partyVersion: 1,
    preferredLocale: 'en',
    givenName: 'Combined',
    familyName: 'Retention Guest',
    email: 'combined-retention@example.invalid',
    phone: '+48123456789',
    address: {
      streetAddress: 'Combined Street 1',
      postalCode: '00-001',
      locality: 'Warsaw',
      region: 'Mazowieckie',
      countryCode: 'PL'
    }
  };
  const occurredAt = '2026-08-25T12:00:00.000Z';
  const legal = createBookingLegalReceiptSnapshot({
    requirementCode: 'terms-and-conditions',
    receipt: {
      receiptId: 'combined-retention-receipt',
      subjectId: begun.data.id,
      partyId,
      documentCode: 'terms-and-conditions',
      versionLabel: '2026-01',
      locale: 'en',
      contentHash: createHash('sha256')
        .update('combined-retention-terms')
        .digest('hex'),
      kind: 'acknowledged',
      channel: 'system',
      requestId: 'combined-retention-legal-request',
      occurredAt,
      recordedAt: occurredAt,
      correlationId: 'combined-retention-legal-correlation'
    }
  });
  const prepared = await intakeService.prepareReservationIntake(
    {
      intakeId: begun.data.id,
      lockVersion: begun.data.version,
      partyId,
      partyVersion: 1,
      guestSnapshot: guest,
      legalReceipts: [legal],
      specialWishes: 'Combined runtime privacy fixture'
    },
    'combined-intake-prepare',
    systemActor
  );
  if (prepared.ok !== true)
    throw new Error('Combined runtime intake preparation failed.');

  const confirmed = await intakeService.confirmReservation(
    {
      intakeId: begun.data.id,
      lockVersion: prepared.data.version
    },
    'combined-intake-confirm',
    systemActor
  );
  if (confirmed.ok !== true)
    throw new Error(
      `Combined runtime reservation confirmation failed: ${confirmed.status}/${confirmed.code}`
    );
  const reservationId = confirmed.data.id;

  // This reservation was taken without site payments: only its price changes.
  const prices = createBookingPriceAdjustmentService({
    database: bookingDatabase
  });
  const discount = { kind: 'discount', basisPoints: 1_000 } as const;
  const priceReason = 'Returning guest, agreed with Ada';
  const pricePreview = await prices.preview({
    reservationId,
    change: discount
  });
  assert.ok(pricePreview.ok);
  assert.equal(pricePreview.data.payments, null);
  const adjustPrice = () =>
    prices.adjust(
      {
        reservationId,
        change: discount,
        reason: priceReason,
        reviewedTotalMinor: pricePreview.data.totalMinor,
        reviewedRefundMinor: 0,
        requestId: randomUUID()
      },
      {
        surface: 'admin',
        userId: 'combined-retention-admin',
        ipAddress: '127.0.0.1'
      }
    );
  const adjusted = await adjustPrice();
  assert.ok(adjusted.ok);
  assert.equal(adjusted.data.adjustments[0]?.state, 'applied');
  assert.equal(adjusted.data.totalMinor, pricePreview.data.totalMinor);
  assert.ok(adjusted.data.totalMinor < adjusted.data.quotedTotalMinor);

  const identityProvider = createCrmDataSubjectIdentityProvider({
    database: crmDatabase
  }).value;
  const resolved = await identityProvider.resolveIdentityFamily({
    subjectId: partyId,
    correlationId: 'combined-retention-correlation'
  });
  if (resolved.ok !== true)
    throw new Error(
      `Combined runtime identity resolution failed: ${resolved.error.code}`
    );
  const activeIdentity: DataSubjectIdentityResolution = resolved.value;
  const audit = dataSubjectRetentionAuditContextFromOperation(
    {
      surface: 'admin',
      principal: {
        kind: 'staff',
        userId: 'combined-retention-admin',
        isAdmin: true,
        canPublish: true,
        ipAddress: '127.0.0.1'
      }
    },
    'combined-retention-audit'
  );
  const crmPrivacy = createCrmPrivacyParticipantComposition({
    database: crmDatabase,
    rectificationFingerprintProtector: {
      async protect(value: string) {
        return createHmac('sha256', 'combined-crm-rectification-key-32-bytes')
          .update(value)
          .digest('hex');
      }
    },
    clock,
    idFactory: factory('combined-crm'),
    tokenProvider: {
      next: (() => {
        let tokenSequence = 0;
        return () =>
          `combined-review-token-${String(++tokenSequence)}-${'a'.repeat(48)}`;
      })()
    }
  });
  const bookingPrivacy = createBookingPrivacyParticipantComposition({
    database: bookingDatabase,
    legalHoldReasonCode: 'booking-retention-review',
    clock,
    idFactory: factory('combined-booking-privacy')
  });
  const retentionComposition = normalizeDataSubjectRetentionCompositionV2([
    bookingPrivacy.registration,
    crmPrivacy.registration
  ]);
  const coordinator = createDataSubjectRetentionCoordinatorV2({
    identityResolver: identityProvider,
    composition: retentionComposition
  });
  const subject = {
    subjectId: partyId,
    correlationId: activeIdentity.correlationId
  } as const;

  type CommunicationRow = {
    id: string;
    reservation_id: string;
    party_id: string | null;
    topic: string;
    recipient_kind: string;
    recipient: string | null;
    locale: string;
    template_id: string;
    template_version: number;
    template_hash: string;
    rendered_subject: string | null;
    rendered_text: string | null;
    rendered_hash: string | null;
    message_id: string;
    deduplication_key: string;
    correlation_id: string;
    outbox_job_id: string;
    dispatch_state: string;
    accepted_at: Date | null;
    provider_message_reference: string | null;
    crm_recorded_at: Date | null;
    privacy_state: string;
    privacy_version: number;
    payload_redacted_at: Date | null;
    retention_expires_at: Date;
    created_at: Date;
    outbox_owner: string;
    outbox_topic: string;
    outbox_payload: unknown;
    outbox_payload_hash: string;
    outbox_deduplication_key: string;
    outbox_correlation_id: string | null;
    outbox_status: string;
    outbox_attempts: number;
    outbox_max_attempts: number;
    outbox_available_at: Date;
    outbox_retention_expires_at: Date;
    outbox_payload_redacted_at: Date | null;
    outbox_completed_at: Date | null;
    outbox_dead_lettered_at: Date | null;
    lease_owner: string | null;
    lease_token: string | null;
    lease_expires_at: Date | null;
  };
  const readCommunications = async (): Promise<CommunicationRow[]> => {
    const [rows] = await pool.query(
      `SELECT d.id, d.reservation_id, d.party_id, d.topic, d.recipient_kind, d.recipient,
              d.locale, d.template_id, d.template_version, d.template_hash,
              d.rendered_subject, d.rendered_text, d.rendered_hash, d.message_id,
              d.deduplication_key, d.correlation_id, d.outbox_job_id, d.dispatch_state,
              d.accepted_at, d.provider_message_reference, d.crm_recorded_at,
              d.privacy_state, d.privacy_version, d.payload_redacted_at,
              d.retention_expires_at, d.created_at,
              j.owner AS outbox_owner, j.topic AS outbox_topic, j.payload AS outbox_payload,
              j.payload_hash AS outbox_payload_hash, j.deduplication_key AS outbox_deduplication_key,
              j.correlation_id AS outbox_correlation_id, j.status AS outbox_status,
              j.attempts AS outbox_attempts, j.max_attempts AS outbox_max_attempts,
              j.available_at AS outbox_available_at, j.retention_expires_at AS outbox_retention_expires_at,
              j.payload_redacted_at AS outbox_payload_redacted_at, j.completed_at AS outbox_completed_at,
              j.dead_lettered_at AS outbox_dead_lettered_at, j.lease_owner, j.lease_token, j.lease_expires_at
         FROM booking_communication_dispatches d
         JOIN durable_outbox_jobs j ON j.id = d.outbox_job_id
        WHERE d.reservation_id = ?
        ORDER BY d.id ASC`,
      [reservationId]
    );
    return rows as CommunicationRow[];
  };
  const initialCommunications = await readCommunications();
  assert.equal(initialCommunications.length, 2);
  assert.deepEqual(initialCommunications.map((row) => row.topic).sort(), [
    'reservation-confirmation',
    'reservation-internal-notification'
  ]);
  assert.equal(
    initialCommunications.every((row) => row.party_id === partyId),
    true
  );
  assert.equal(
    initialCommunications.every((row) => row.dispatch_state === 'queued'),
    true
  );
  assert.equal(
    initialCommunications.every((row) => row.privacy_state === 'active'),
    true
  );
  assert.equal(
    initialCommunications.every(
      (row) => row.outbox_owner === 'carlinacms.booking'
    ),
    true
  );
  assert.equal(
    initialCommunications.every((row) => row.outbox_status === 'queued'),
    true
  );
  assert.equal(
    initialCommunications.every(
      (row) => row.outbox_payload_redacted_at === null
    ),
    true
  );
  for (const row of initialCommunications) {
    const payload =
      typeof row.outbox_payload === 'string'
        ? JSON.parse(row.outbox_payload)
        : row.outbox_payload;
    assert.deepEqual(Object.keys(payload as Record<string, unknown>).sort(), [
      'contractVersion',
      'dispatchId'
    ]);
    assert.equal(
      (payload as { contractVersion: string }).contractVersion,
      'booking-communication-dispatch-v1'
    );
    assert.equal((payload as { dispatchId: string }).dispatchId, row.id);
    assert.equal(row.outbox_deduplication_key, row.deduplication_key);
    assert.equal(row.outbox_correlation_id, row.correlation_id);
    assert.equal(row.outbox_payload_hash.length, 64);
  }

  const acceptedDispatch = initialCommunications.find(
    (row) => row.recipient_kind === 'guest'
  );
  const queuedDispatch = initialCommunications.find(
    (row) => row.recipient_kind === 'internal'
  );
  if (!acceptedDispatch || !queuedDispatch)
    throw new Error(
      'Communication fixture did not produce guest/internal dispatches.'
    );
  // Exercise the second-precision CRM persistence boundary with a non-zero
  // millisecond receipt after the worker persists its send intent. A receipt
  // created before delivery starts must be rejected by the production fence.
  let acceptedAt: Date | undefined;
  const timelineProvider = createCrmOutboundCommunicationTimelineProvider({
    database: crmDatabase,
    clock,
    idFactory: factory('combined-timeline'),
    auditCorrelationIdFactory: factory('combined-timeline-audit'),
    systemAuditMetadata: { systemActorId: 'combined-timeline-worker' }
  });

  type DurableOutboxVerifierRow = Omit<DurableOutboxJob, 'payload'> & {
    payload: unknown;
  };
  const deliveryWorkerId = 'combined-delivery-verifier';
  const deliveryLeaseToken = randomUUID();
  const deliveryLeaseExpiresAt = new Date(clock.now().getTime() + 60_000);
  const [deliveryClaimResult] = await pool.query(
    `UPDATE durable_outbox_jobs
        SET status = 'processing', attempts = attempts + 1,
            lease_owner = ?, lease_token = ?, lease_expires_at = ?, updated_at = ?
      WHERE id = ? AND status = 'queued'`,
    [
      deliveryWorkerId,
      deliveryLeaseToken,
      deliveryLeaseExpiresAt,
      clock.now(),
      acceptedDispatch.outbox_job_id
    ]
  );
  assert.equal(
    (deliveryClaimResult as { affectedRows: number }).affectedRows,
    1
  );
  const [guestOutboxRows] = await pool.query(
    `SELECT id, owner, topic, payload, payload_classification AS payloadClassification,
            payload_hash AS payloadHash, deduplication_key AS deduplicationKey, status,
            attempts, max_attempts AS maxAttempts, available_at AS availableAt,
            retention_expires_at AS retentionExpiresAt, payload_redacted_at AS payloadRedactedAt,
            lease_owner AS leaseOwner, lease_token AS leaseToken, lease_expires_at AS leaseExpiresAt,
            completed_at AS completedAt, dead_lettered_at AS deadLetteredAt,
            last_error_code AS lastErrorCode, last_error_diagnostic AS lastErrorDiagnostic,
            correlation_id AS correlationId, inbox_receipt_id AS inboxReceiptId,
            created_at AS createdAt, updated_at AS updatedAt
       FROM durable_outbox_jobs
      WHERE id = ?`,
    [acceptedDispatch.outbox_job_id]
  );
  const guestOutboxRow = (guestOutboxRows as DurableOutboxVerifierRow[])[0];
  if (!guestOutboxRow)
    throw new Error('Combined runtime claimed guest outbox job is missing.');
  const guestJob = {
    ...guestOutboxRow,
    payload:
      typeof guestOutboxRow.payload === 'string'
        ? JSON.parse(guestOutboxRow.payload)
        : guestOutboxRow.payload
  } as DurableOutboxJob;
  assert.equal(guestJob.status, 'processing');
  assert.equal(guestJob.leaseOwner, deliveryWorkerId);
  assert.equal(guestJob.leaseToken, deliveryLeaseToken);
  assert.notEqual(guestJob.leaseExpiresAt, null);
  const originalGuestLeaseExpiresAt = guestJob.leaseExpiresAt!.getTime();
  assert.equal(guestJob.attempts, acceptedDispatch.outbox_attempts + 1);

  const mailCalls: TransactionalMailDeliveryRequest[] = [];
  const mailDelivery: TransactionalMailDeliveryAdapter = {
    async send(): Promise<unknown> {
      throw new Error('Legacy mail delivery path must not be used.');
    },
    async sendTransactional(request): Promise<MailDeliveryResult> {
      mailCalls.push(request);
      acceptedAt = new Date(
        Math.floor(clock.now().getTime() / 1_000) * 1_000 + 999
      );
      while (clock.now().getTime() < acceptedAt.getTime()) {
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.max(1, acceptedAt!.getTime() - clock.now().getTime())
          )
        );
      }
      return Object.freeze({
        acceptedAt,
        providerMessageReference: 'simulated-provider-accepted'
      });
    }
  };
  let renewCalls = 0;
  let renewedGuestLeaseExpiresAt: Date | null = null;
  const renewLease = async (): Promise<void> => {
    renewCalls += 1;
    const prior =
      renewedGuestLeaseExpiresAt?.getTime() ?? originalGuestLeaseExpiresAt;
    const next = new Date(
      Math.max(clock.now().getTime() + 120_000, prior + 30_000)
    );
    const [renewResult] = await pool.query(
      `UPDATE durable_outbox_jobs
          SET lease_expires_at = ?, updated_at = ?
        WHERE id = ? AND status = 'processing'
          AND lease_owner = ? AND lease_token = ?
          AND lease_expires_at > ? AND retention_expires_at > ?
          AND payload_redacted_at IS NULL`,
      [
        next,
        clock.now(),
        guestJob.id,
        deliveryWorkerId,
        deliveryLeaseToken,
        clock.now(),
        clock.now()
      ]
    );
    assert.equal((renewResult as { affectedRows: number }).affectedRows, 1);
    const [renewedRows] = await pool.query(
      'SELECT lease_expires_at AS leaseExpiresAt FROM durable_outbox_jobs WHERE id = ?',
      [guestJob.id]
    );
    const renewed = (renewedRows as Array<{ leaseExpiresAt: Date }>)[0];
    if (!renewed)
      throw new Error('Combined runtime renewed guest outbox job is missing.');
    assert.equal(renewed.leaseExpiresAt.getTime() > prior, true);
    renewedGuestLeaseExpiresAt = renewed.leaseExpiresAt;
  };
  const deliveryHandler = createBookingCommunicationDeliveryHandler({
    database: bookingDatabase,
    clock,
    mailDelivery,
    crmTimeline: timelineProvider.value
  });
  await deliveryHandler({ job: guestJob, renewLease });
  assert.ok(acceptedAt instanceof Date);
  const timelineRequest = {
    partyId,
    dispatchId: acceptedDispatch.id,
    owner: 'carlinacms.booking',
    topic: acceptedDispatch.topic,
    locale: acceptedDispatch.locale,
    acceptedAt: acceptedAt.toISOString(),
    correlationId: `timeline:${acceptedDispatch.id}`
  } as const;
  assert.equal(renewCalls, 1);
  assert.equal(guestJob.status, 'processing');
  assert.equal(guestJob.leaseExpiresAt?.getTime(), originalGuestLeaseExpiresAt);
  assert.equal(renewedGuestLeaseExpiresAt !== null, true);
  assert.equal(
    renewedGuestLeaseExpiresAt!.getTime() > originalGuestLeaseExpiresAt,
    true
  );
  assert.equal(mailCalls.length, 1);
  const { html, ...plainRequest } = mailCalls[0]!;
  assert.ok(typeof html === 'string' && html.length > 0);
  assert.deepEqual(plainRequest, {
    to: acceptedDispatch.recipient,
    subject: acceptedDispatch.rendered_subject,
    text: acceptedDispatch.rendered_text,
    idempotencyKey: acceptedDispatch.deduplication_key,
    messageId: acceptedDispatch.message_id
  });
  const [deliveryCompleteResult] = await pool.query(
    `UPDATE durable_outbox_jobs
        SET status = 'completed', completed_at = ?,
            lease_owner = NULL, lease_token = NULL, lease_expires_at = NULL,
            last_error_code = NULL, last_error_diagnostic = NULL, updated_at = ?
      WHERE id = ? AND status = 'processing' AND lease_owner = ? AND lease_token = ?
        AND lease_expires_at > ? AND retention_expires_at > ?
        AND payload_redacted_at IS NULL`,
    [
      clock.now(),
      clock.now(),
      guestJob.id,
      deliveryWorkerId,
      deliveryLeaseToken,
      clock.now(),
      clock.now()
    ]
  );
  assert.equal(
    (deliveryCompleteResult as { affectedRows: number }).affectedRows,
    1
  );
  const deliveredCommunications = await readCommunications();
  const deliveredGuest = deliveredCommunications.find(
    (row) => row.id === acceptedDispatch.id
  );
  if (!deliveredGuest)
    throw new Error(
      'Combined runtime delivered guest communication is missing.'
    );
  assert.equal(deliveredGuest.dispatch_state, 'accepted');
  assert.equal(deliveredGuest.accepted_at?.getTime(), acceptedAt.getTime());
  assert.notEqual(deliveredGuest.crm_recorded_at, null);
  assert.equal(deliveredGuest.outbox_status, 'completed');
  assert.equal(deliveredGuest.outbox_payload !== null, true);
  assert.equal(deliveredGuest.lease_owner, null);
  assert.equal(deliveredGuest.lease_token, null);
  assert.equal(deliveredGuest.lease_expires_at, null);
  const timelineReplay =
    await timelineProvider.value.recordAccepted(timelineRequest);
  assert.deepEqual(timelineReplay, {
    ok: true,
    outcome: 'replayed',
    correlationId: timelineRequest.correlationId
  });
  const timelineDrift = await timelineProvider.value.recordAccepted({
    ...timelineRequest,
    topic: 'reservation-internal-notification'
  });
  assert.deepEqual(timelineDrift, {
    ok: false,
    error: {
      code: 'conflict',
      retryable: false,
      correlationId: timelineRequest.correlationId
    }
  });
  const [timelineInteractionRows] = await pool.query(
    `SELECT i.id, i.party_id, i.kind, i.occurred_at, i.title, i.body, i.locale,
            i.sensitivity, i.actor_id, i.request_id
       FROM crm_interactions i
      WHERE i.request_id = ?`,
    [`crm.outbound-communication:${acceptedDispatch.id}`]
  );
  assert.equal((timelineInteractionRows as unknown[]).length, 1);
  const timelineInteraction = (
    timelineInteractionRows as Array<Record<string, unknown>>
  )[0]!;
  assert.equal(timelineInteraction.kind, 'email');
  assert.equal(timelineInteraction.party_id, partyId);
  assert.equal(timelineInteraction.sensitivity, 'personal');
  assert.equal(
    (timelineInteraction.occurred_at as Date).getTime(),
    Math.floor(acceptedAt.getTime() / 1_000) * 1_000
  );
  assert.equal(
    String(timelineInteraction.body).includes(
      `acceptedAt=${acceptedAt.toISOString()}`
    ),
    true
  );
  assert.equal(
    String(timelineInteraction.body).includes(acceptedDispatch.recipient ?? ''),
    false
  );
  assert.equal(
    String(timelineInteraction.body).includes(
      acceptedDispatch.rendered_text ?? ''
    ),
    false
  );
  const [timelineAuditRows] = await pool.query(
    `SELECT payload FROM audit_events
      WHERE action = 'crm.communication.accepted' AND entity_id = ?`,
    [timelineInteraction.id]
  );
  assert.equal((timelineAuditRows as unknown[]).length, 1);
  const timelineAuditPayload = (
    timelineAuditRows as Array<{ payload: unknown }>
  )[0]!.payload;
  assert.equal(
    JSON.stringify(timelineAuditPayload).includes(
      acceptedDispatch.recipient ?? ''
    ),
    false
  );
  assert.equal(
    JSON.stringify(timelineAuditPayload).includes(
      acceptedDispatch.rendered_text ?? ''
    ),
    false
  );
  assert.equal(
    JSON.stringify(timelineAuditPayload).includes(
      'simulated-provider-accepted'
    ),
    false
  );

  const exportRequest = {
    identityResolution: activeIdentity,
    requestId: 'combined-communication-export',
    maxRecords: 1_000,
    maxBytes: 1_000_000
  } as const;
  const bookingExport = await bookingPrivacy.participant.export(
    exportRequest,
    audit
  );
  assert.equal(bookingExport.completed, true);
  assert.equal(bookingExport.outcome, 'completed');
  assert.equal(bookingExport.truncated, false);
  assert.equal(
    bookingExport.records.every((record) =>
      isSafeBookingPrivacyExportRecord(record)
    ),
    true
  );
  assert.equal(
    bookingExport.records.some((record) =>
      record.recordType.includes('outbox-payload')
    ),
    false
  );
  assert.equal(
    bookingExport.records.some(
      (record) =>
        'payload' in record.fields ||
        'rawPayload' in record.fields ||
        'outboxPayload' in record.fields
    ),
    false
  );
  assert.deepEqual(
    bookingExport.records
      .filter((record) => record.recordType === 'booking.price-adjustment')
      .map((record) => record.fields.reason),
    [priceReason]
  );
  const dispatchRecords = bookingExport.records.filter(
    (record) => record.recordType === 'booking.communication-dispatch'
  );
  assert.equal(dispatchRecords.length, 2);
  assert.deepEqual(
    dispatchRecords.map((record) => record.recordId),
    initialCommunications.map((row) => row.id).sort()
  );
  const chunkRecords = bookingExport.records.filter(
    (record) =>
      record.recordType === 'booking.communication-dispatch-field-chunk'
  );
  assert.equal(chunkRecords.length >= 6, true);
  for (const field of [
    'recipient',
    'renderedSubject',
    'renderedText'
  ] as const) {
    for (const dispatch of initialCommunications) {
      const chunks = chunkRecords
        .filter(
          (record) =>
            record.fields.dispatchId === dispatch.id &&
            record.fields.field === field
        )
        .sort(
          (left, right) =>
            Number(left.fields.chunkIndex) - Number(right.fields.chunkIndex)
        );
      assert.equal(chunks.length > 0, true);
      assert.equal(
        chunks.every((chunk) => String(chunk.fields.content).length <= 4_096),
        true
      );
      const original =
        field === 'recipient'
          ? dispatch.recipient
          : field === 'renderedSubject'
            ? dispatch.rendered_subject
            : dispatch.rendered_text;
      assert.equal(
        chunks.length,
        chunkBookingCommunicationExportText(original).length
      );
      assert.equal(
        chunks.map((chunk) => String(chunk.fields.content)).join(''),
        original
      );
      assert.equal(
        chunks.every((chunk) => chunk.fields.chunkCount === chunks.length),
        true
      );
    }
  }
  const exportReplay = await bookingPrivacy.participant.export(
    exportRequest,
    audit
  );
  assert.equal(exportReplay.completed, true);
  assert.deepEqual(exportReplay.records, bookingExport.records);

  const beforeFence = await readCommunications();
  const [intakeBeforeFenceRows] = await pool.query(
    'SELECT privacy_state, lock_version FROM booking_reservation_intakes WHERE id = ?',
    [prepared.data.id]
  );
  const intakeBeforeFence = (
    intakeBeforeFenceRows as Array<{
      privacy_state: string;
      lock_version: number;
    }>
  )[0];
  if (!intakeBeforeFence)
    throw new Error('Combined runtime intake fence fixture is missing.');
  const leaseToken = randomUUID();
  const leaseExpiresAt = new Date(clock.now().getTime() + 60_000);
  const [claimResult] = await pool.query(
    `UPDATE durable_outbox_jobs
        SET status = 'processing', attempts = attempts + 1,
            lease_owner = ?, lease_token = ?, lease_expires_at = ?, updated_at = ?
      WHERE id = ? AND status = 'queued'`,
    [
      'combined-runtime-verifier',
      leaseToken,
      leaseExpiresAt,
      clock.now(),
      queuedDispatch.outbox_job_id
    ]
  );
  assert.equal((claimResult as { affectedRows: number }).affectedRows, 1);
  const pendingRestriction = await coordinator.restrict(
    {
      ...subject,
      requestId: 'combined-restrict-pending'
    },
    audit
  );
  assert.equal(pendingRestriction.completed, false);
  assert.equal(pendingRestriction.outcome, 'pending');
  assert.equal(
    pendingRestriction.evidence.some(
      (entry) =>
        entry.participantId === 'booking' && entry.outcome === 'pending'
    ),
    true
  );
  const afterFence = await readCommunications();
  assert.deepEqual(
    afterFence.map((row) => ({
      id: row.id,
      privacy_state: row.privacy_state,
      dispatch_state: row.dispatch_state,
      payload: row.outbox_payload,
      status: row.outbox_status,
      lease_token: row.lease_token
    })),
    beforeFence.map((row) => ({
      id: row.id,
      privacy_state: row.privacy_state,
      dispatch_state: row.dispatch_state,
      payload: row.outbox_payload,
      status:
        row.outbox_job_id === queuedDispatch.outbox_job_id
          ? 'processing'
          : row.outbox_status,
      lease_token:
        row.outbox_job_id === queuedDispatch.outbox_job_id
          ? leaseToken
          : row.lease_token
    }))
  );
  const [intakeAfterFenceRows] = await pool.query(
    'SELECT privacy_state, lock_version FROM booking_reservation_intakes WHERE id = ?',
    [prepared.data.id]
  );
  assert.deepEqual(
    (
      intakeAfterFenceRows as Array<{
        privacy_state: string;
        lock_version: number;
      }>
    )[0],
    intakeBeforeFence
  );
  const [releaseResult] = await pool.query(
    `UPDATE durable_outbox_jobs
        SET status = 'queued', available_at = ?, lease_owner = NULL,
            lease_token = NULL, lease_expires_at = NULL, updated_at = ?
      WHERE id = ? AND status = 'processing' AND lease_owner = ? AND lease_token = ?`,
    [
      clock.now(),
      clock.now(),
      queuedDispatch.outbox_job_id,
      'combined-runtime-verifier',
      leaseToken
    ]
  );
  assert.equal((releaseResult as { affectedRows: number }).affectedRows, 1);
  const restricted = await coordinator.restrict(
    { ...subject, requestId: 'combined-restrict' },
    audit
  );
  assert.equal(restricted.completed, true);
  assert.deepEqual(
    restricted.evidence.map((entry) => entry.participantId),
    ['booking', 'crm']
  );
  const refreshed = await identityProvider.resolveIdentityFamily({
    subjectId: partyId,
    correlationId: activeIdentity.correlationId
  });
  if (refreshed.ok !== true)
    throw new Error('Combined runtime restricted identity resolution failed.');
  const restrictedIdentity: DataSubjectIdentityResolution = refreshed.value;
  const [restrictedRowsResult] = await pool.query(
    `SELECT b.privacy_state, c.state
       FROM booking_reservation_intakes b
       JOIN crm_parties c ON c.id = ? WHERE b.id = ?`,
    [partyId, prepared.data.id]
  );
  const restrictedRows = restrictedRowsResult as Array<{
    privacy_state: string;
    state: string;
  }>;
  assert.equal(restrictedRows[0]!.privacy_state, 'restricted');
  assert.equal(restrictedRows[0]!.state, 'restricted');

  const bookingHold = await bookingPrivacy.participant.placeLegalHold(
    {
      identityResolution: restrictedIdentity,
      requestId: 'combined-booking-hold'
    },
    audit
  );
  assert.equal(bookingHold.completed, true);
  const holdReviewRequest = {
    identityResolution: restrictedIdentity,
    requestId: 'combined-hold-blocked',
    retainEvidence: true
  } as const;
  const holdCoordinatorRequest = {
    ...subject,
    requestId: holdReviewRequest.requestId,
    retainEvidence: true
  } as const;
  const holdReview = await crmPrivacy.service.prepareAnonymization(
    holdReviewRequest,
    audit
  );
  assert.equal(holdReview.ok, true);
  if (!holdReview.ok)
    throw new Error('Combined hold review preparation failed.');
  const holdCarrier = issueDataSubjectRetentionReviewTokenCarrierV2(
    audit,
    { operation: 'anonymize', requestId: holdReviewRequest.requestId },
    holdReview.data.reviewToken
  );
  const holdBlocked = await coordinator.anonymize(
    holdCoordinatorRequest,
    audit,
    holdCarrier
  );
  assert.equal(holdBlocked.completed, false);
  assert.equal(holdBlocked.outcome, 'unavailable');
  assert.equal(
    holdBlocked.evidence.some((entry) => entry.participantId === 'booking'),
    true
  );
  assert.equal(
    holdBlocked.evidence.some((entry) => entry.participantId === 'crm'),
    false
  );
  assert.deepEqual(holdBlocked.unexecutedParticipantIds, ['crm']);
  const [crmStillRestrictedRowsResult] = await pool.query(
    'SELECT state FROM crm_parties WHERE id = ?',
    [partyId]
  );
  const crmStillRestrictedRows = crmStillRestrictedRowsResult as Array<{
    state: string;
  }>;
  assert.equal(crmStillRestrictedRows[0]!.state, 'restricted');
  const [holdBlockedCrmActionRows] = await pool.query(
    'SELECT request_id FROM crm_party_privacy_actions WHERE request_id = ?',
    [holdReviewRequest.requestId]
  );
  assert.equal((holdBlockedCrmActionRows as unknown[]).length, 0);
  const bookingRelease = await bookingPrivacy.participant.releaseLegalHold(
    {
      identityResolution: restrictedIdentity,
      requestId: 'combined-booking-hold-release'
    },
    audit
  );
  assert.equal(bookingRelease.completed, true);

  const failureRequest = {
    identityResolution: restrictedIdentity,
    requestId: 'combined-finalizer-failure',
    retainEvidence: true
  } as const;
  const failureCoordinatorRequest = {
    ...subject,
    requestId: failureRequest.requestId,
    retainEvidence: true
  } as const;
  const failureReview = await crmPrivacy.service.prepareAnonymization(
    failureRequest,
    audit
  );
  assert.equal(failureReview.ok, true);
  if (!failureReview.ok)
    throw new Error('Combined finalizer review preparation failed.');
  const failureCarrier = issueDataSubjectRetentionReviewTokenCarrierV2(
    audit,
    { operation: 'anonymize', requestId: failureRequest.requestId },
    failureReview.data.reviewToken
  );
  await pool.query(`
    CREATE TRIGGER crm_booking_retention_order
    BEFORE INSERT ON crm_party_privacy_actions
    FOR EACH ROW
    BEGIN
      IF NEW.operation = 'anonymize'
        AND NOT EXISTS (
          SELECT 1 FROM booking_privacy_actions
          WHERE request_id = NEW.request_id AND outcome = 'completed'
        ) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Booking must complete before CRM finalization';
      END IF;
      IF NEW.operation = 'anonymize' AND NEW.request_id = 'combined-finalizer-failure' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected CRM finalizer failure';
      END IF;
    END
  `);
  const finalizerFailure = await coordinator.anonymize(
    failureCoordinatorRequest,
    audit,
    failureCarrier
  );
  assert.equal(finalizerFailure.completed, false);
  assert.equal(
    finalizerFailure.evidence.some(
      (entry) => entry.participantId === 'booking' && entry.completed
    ),
    true
  );
  assert.equal(
    finalizerFailure.evidence.some(
      (entry) =>
        entry.participantId === 'crm' && entry.outcome === 'unavailable'
    ),
    true
  );
  const [failedCrmStateRowsResult] = await pool.query(
    'SELECT state FROM crm_parties WHERE id = ?',
    [partyId]
  );
  const failedCrmStateRows = failedCrmStateRowsResult as Array<{
    state: string;
  }>;
  assert.equal(failedCrmStateRows[0]!.state, 'restricted');
  const [failedCrmActionRows] = await pool.query(
    'SELECT request_id FROM crm_party_privacy_actions WHERE request_id = ?',
    [failureRequest.requestId]
  );
  assert.equal((failedCrmActionRows as unknown[]).length, 0);
  const replayableBooking = await bookingPrivacy.participant.anonymize(
    failureRequest,
    audit
  );
  assert.equal(replayableBooking.completed, true);
  await pool.query('DROP TRIGGER crm_booking_retention_order');
  const retry = await coordinator.anonymize(
    failureCoordinatorRequest,
    audit,
    failureCarrier
  );
  assert.equal(retry.completed, true);
  assert.equal(retry.outcome, 'completed');
  assert.deepEqual(
    retry.evidence.map((entry) => entry.participantId),
    ['booking', 'crm']
  );
  const [completedRowsResult] = await pool.query(
    `SELECT b.privacy_state, c.state,
            (SELECT COUNT(*) FROM booking_privacy_actions WHERE request_id = ?) AS booking_actions,
            (SELECT COUNT(*) FROM crm_party_privacy_actions WHERE request_id = ?) AS crm_actions
       FROM booking_reservation_intakes b
       JOIN crm_parties c ON c.id = ? WHERE b.id = ?`,
    [
      failureRequest.requestId,
      failureRequest.requestId,
      partyId,
      prepared.data.id
    ]
  );
  const completedRows = completedRowsResult as Array<{
    privacy_state: string;
    state: string;
    booking_actions: number | string;
    crm_actions: number | string;
  }>;
  const completed = completedRows[0]!;
  assert.equal(completed.privacy_state, 'anonymized');
  assert.equal(completed.state, 'anonymized');
  assert.equal(Number(completed.booking_actions), 1);
  assert.equal(Number(completed.crm_actions), 1);

  const [adjustmentRows] = await pool.query(
    'SELECT reason, total_minor FROM booking_reservation_adjustments WHERE reservation_id = ?',
    [reservationId]
  );
  assert.deepEqual(adjustmentRows, [
    { reason: null, total_minor: adjusted.data.totalMinor }
  ]);
  const erased = await adjustPrice();
  assert.equal(!erased.ok && erased.reason, 'privacy');

  const finalCommunications = await readCommunications();
  assert.equal(finalCommunications.length, initialCommunications.length);
  for (const initial of initialCommunications) {
    const final = finalCommunications.find((row) => row.id === initial.id);
    if (!final)
      throw new Error(
        `Combined runtime final communication ${initial.id} is missing.`
      );
    assert.equal(final.privacy_state, 'anonymized');
    assert.equal(final.privacy_version, initial.privacy_version + 2);
    assert.equal(final.party_id, null);
    assert.equal(final.recipient, null);
    assert.equal(final.rendered_subject, null);
    assert.equal(final.rendered_text, null);
    assert.equal(final.rendered_hash, null);
    assert.equal(final.provider_message_reference, null);
    assert.notEqual(final.payload_redacted_at, null);
    assert.equal(final.template_id, initial.template_id);
    assert.equal(final.template_version, initial.template_version);
    assert.equal(final.template_hash, initial.template_hash);
    assert.equal(final.message_id, initial.message_id);
    assert.equal(final.deduplication_key, initial.deduplication_key);
    assert.equal(final.correlation_id, initial.correlation_id);
    assert.equal(
      final.retention_expires_at.getTime(),
      initial.retention_expires_at.getTime()
    );
    assert.equal(final.created_at.getTime(), initial.created_at.getTime());
    if (initial.recipient_kind === 'guest') {
      assert.equal(final.dispatch_state, 'accepted');
      assert.notEqual(final.accepted_at, null);
      assert.notEqual(final.crm_recorded_at, null);
      assert.equal(final.accepted_at?.getTime(), acceptedAt.getTime());
      assert.equal(
        final.crm_recorded_at!.getTime() >= acceptedAt.getTime(),
        true
      );
    } else {
      assert.equal(final.dispatch_state, 'suppressed');
      assert.equal(final.accepted_at, null);
      assert.equal(final.crm_recorded_at, null);
    }
    assert.equal(final.outbox_payload, null);
    assert.equal(final.outbox_status, 'completed');
    assert.equal(final.outbox_payload_hash, initial.outbox_payload_hash);
    assert.equal(
      final.outbox_deduplication_key,
      initial.outbox_deduplication_key
    );
    assert.equal(final.outbox_correlation_id, initial.outbox_correlation_id);
    assert.equal(final.outbox_attempts, initial.outbox_attempts + 1);
    assert.equal(final.outbox_max_attempts, initial.outbox_max_attempts);
    assert.equal(final.outbox_payload_redacted_at !== null, true);
    assert.equal(final.outbox_completed_at !== null, true);
    assert.equal(final.outbox_dead_lettered_at, null);
    assert.equal(final.lease_owner, null);
    assert.equal(final.lease_token, null);
    assert.equal(final.lease_expires_at, null);
  }
  const [retainedEvidenceRows] = await pool.query(
    `SELECT intake_id, requirement_code, document_code, version_label, locale,
            content_hash, kind, channel, occurred_at, recorded_at, retained_at
       FROM booking_reservation_retained_legal_evidence
      WHERE intake_id = ?`,
    [prepared.data.id]
  );
  const retainedEvidence = retainedEvidenceRows as Array<
    Record<string, unknown>
  >;
  assert.equal(retainedEvidence.length, 1);
  const retained = retainedEvidence[0]!;
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(retained).filter(
        ([key]) =>
          key !== 'occurred_at' &&
          key !== 'recorded_at' &&
          key !== 'retained_at'
      )
    ),
    {
      intake_id: prepared.data.id,
      requirement_code: 'terms-and-conditions',
      document_code: 'terms-and-conditions',
      version_label: '2026-01',
      locale: 'en',
      content_hash: createHash('sha256')
        .update('combined-retention-terms')
        .digest('hex'),
      kind: 'acknowledged',
      channel: 'system'
    }
  );
  assert.equal((retained.occurred_at as Date).toISOString(), occurredAt);
  assert.equal((retained.recorded_at as Date).toISOString(), occurredAt);
  assert.notEqual(retained.retained_at, null);
  process.stdout.write('CRM + Booking retention runtime verifier passed.\n');
} finally {
  if (owned) await clean();
  await pool.end();
}
