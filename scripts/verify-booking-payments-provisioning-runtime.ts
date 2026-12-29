import { verifyBookingCancellationPreflight } from './booking-cancellation-preflight-proof';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';

import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule
} from '@carlinacms/core/cms-registry';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import * as bookingSchema from '@carlinacms/module-booking/server/db-schema';
import * as paymentsSchema from '@carlinacms/module-payments/server/db-schema';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import { createBookingLegalReceiptSnapshot } from '@carlinacms/module-booking/server/reservation-intake';
import { isSafeBookingPrivacyExportRecord } from '@carlinacms/module-booking/server/privacy-contracts';
import type {
  DataSubjectIdentityResolution,
  DataSubjectRetentionAuditReferenceV2
} from '@carlinacms/core/data-subject-retention';
import type { DurableJson } from '@carlinacms/sveltekit/server/durable-work';
import type { PaymentsReconciliationDeliveryPayload } from '@carlinacms/module-payments/server/reconciliation-delivery';
import type { PublicProtocolGuardPorts } from '@carlinacms/sveltekit/server/operations';
import type { PublicProtocolDatabase } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import type {
  StripeCheckoutClient,
  StripeWebhookIngressDatabase,
  StripeWebhookVerificationResult
} from '@carlinacms/integration-stripe-checkout/server';
import { finishVerification } from './verifier-cleanup.mjs';

/**
 * Disposable cross-module proof for Booking's durable obligation provisioning.
 * It intentionally controls SQL only to model a process dying between the
 * already-committed fencing transaction and provider I/O, and to advance an
 * otherwise real payment hold over its expiry boundary.
 */
type Row = Record<string, unknown>;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configuredUrl =
  process.env.STRIPE_CHECKOUT_RUNTIME_DATABASE_URL?.trim() ??
  process.env.BOOKING_PAYMENTS_RUNTIME_DATABASE_URL?.trim() ??
  process.env.BOOKING_TEST_DATABASE_URL?.trim() ??
  process.env.MIGRATION_TEST_DATABASE_URL?.trim();
const workerUrl = process.env.DATABASE_URL?.trim() ?? configuredUrl;
if (!configuredUrl || !workerUrl)
  throw new Error(
    'STRIPE_CHECKOUT_RUNTIME_DATABASE_URL (or BOOKING_PAYMENTS_RUNTIME_DATABASE_URL/BOOKING_TEST_DATABASE_URL/MIGRATION_TEST_DATABASE_URL) is required.'
  );
if (!process.env.DATABASE_URL) process.env.DATABASE_URL = configuredUrl;

const {
  createDurableWorkWorker,
  durablePayloadHash,
  mergeDurableWorkHandlerRegistries,
  recordInboundEventInTransaction,
  reconcileDurableWork
} = await import('@carlinacms/sveltekit/server/durable-work');
const { pool: durableWorkPool } =
  await import('@carlinacms/sveltekit/server/db');
const {
  completePublicProtocolRequest,
  createPublicProtocolTransientFailure,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  retryPublicProtocolRequest
} = await import('@carlinacms/sveltekit/server/operations/public-protocol');
const { createServerOperationRegistry } =
  await import('@carlinacms/sveltekit/server/operations/registry');
const {
  createDatabaseBackedPublicProtocolGuardPorts,
  createDatabaseBackedPublicProtocolMaintenance
} =
  await import('@carlinacms/sveltekit/server/operations/public-protocol-infrastructure');
const { createBookingAdminService, createBookingReservationIntakeService } =
  await import('@carlinacms/module-booking/server/service');
const { createBookingPaymentRepository } =
  await import('@carlinacms/module-booking/server/payment-repository');
const { createBookingPrivacyParticipant } =
  await import('@carlinacms/module-booking/server/privacy-participant');
const { createPaymentsRepository } =
  await import('@carlinacms/module-payments/server/repository');
const { createPaymentsService } =
  await import('@carlinacms/module-payments/server/service');
const { createPaymentsObligationProvisioningProvider } =
  await import('@carlinacms/module-payments/server/obligation-provisioning');
const { BOOKING_COMMUNICATION_HANDLER_KEYS } =
  await import('@carlinacms/module-booking/server/communication-delivery');
const { createBookingPaymentSettlementConsumer } =
  await import('@carlinacms/module-booking/server/payment-domain');
const { createBookingPaymentProvisioningHandlerRegistry } =
  await import('@carlinacms/module-booking/server/payment-provisioning-delivery');
const {
  createPaymentsReconciliationDeliveryHandlerRegistry,
  planPaymentsReconciliationDelivery,
  PAYMENTS_RECONCILIATION_DURABLE_KEY,
  PAYMENTS_RECONCILIATION_CONTRACT_VERSION
} = await import('@carlinacms/module-payments/server/reconciliation-delivery');
const {
  STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
  STRIPE_WEBHOOK_DURABLE_PROOF_KIND,
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  createStripeWebhookDurableHandoffVerifier,
  createStripeWebhookOperationRegistrations,
  isStripeWebhookTransientFailure,
  normalizeStripeWebhookSecretRing,
  readStripeWebhookRawBody,
  stripeVerifiedWebhookIdentity,
  verifyStripeWebhookSignature,
  createStripeCheckoutClient,
  createStripeCheckoutSessionClosureTestProvider,
  STRIPE_API_VERSION,
  stripeCheckoutCmsModule,
  createStripeDeferredCheckoutDeliveryHandlerRegistry,
  STRIPE_DEFERRED_CHECKOUT_DURABLE_KEY
} = await import('@carlinacms/integration-stripe-checkout/server');

function parseTestUrl(
  value: string,
  label: string
): { readonly parsed: URL; readonly database: string } {
  const parsed = new URL(value);
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (
    !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
    !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
    !/^[A-Za-z0-9_]+$/u.test(database) ||
    !/(^|[_-])(test|verify)([_-]|$)/iu.test(database)
  ) {
    throw new Error(
      `${label} requires a loopback disposable test/verify database.`
    );
  }
  return { parsed, database };
}

const target = parseTestUrl(
  configuredUrl,
  'Booking/Payments provisioning verification'
);
const workerTarget = parseTestUrl(workerUrl, 'Durable worker verification');
if (
  target.database !== workerTarget.database ||
  target.parsed.hostname !== workerTarget.parsed.hostname ||
  Number(target.parsed.port || 3306) !==
    Number(workerTarget.parsed.port || 3306)
) {
  throw new Error(
    'DATABASE_URL and Booking/Payments runtime URL must target the same host, port, and database.'
  );
}

const pool = createPool({
  host: target.parsed.hostname,
  port: Number(target.parsed.port || 3306),
  user: decodeURIComponent(target.parsed.username),
  password: decodeURIComponent(target.parsed.password),
  database: target.database,
  multipleStatements: true,
  connectionLimit: 8,
  timezone: 'Z'
});
const combined = drizzle(pool, {
  schema: { ...coreSchema, ...bookingSchema, ...paymentsSchema },
  mode: 'default'
});
const bookingDatabase = combined as unknown as BookingDatabase;
const paymentsDatabase = combined as unknown as PaymentsDatabase;
const actor = {
  userId: 'booking-payments-runtime-admin',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
const systemActor = {
  systemActorId: 'booking-payments-runtime-worker',
  surface: 'system' as const
};
let idSequence = 0;
const ids = { next: () => randomUUID() };
const clock = { now: () => new Date() };

async function rows<T extends Row = Row>(
  statement: string,
  values: readonly unknown[] = []
): Promise<T[]> {
  const [result] = await pool.query(statement, values as never[]);
  return (Array.isArray(result) ? result : []) as T[];
}
async function scalar(
  statement: string,
  values: readonly unknown[] = []
): Promise<number> {
  return Number(
    (await rows<{ readonly count: number | string }>(statement, values))[0]
      ?.count ?? 0
  );
}
async function isolateExpiredJobForRecovery(jobId: string): Promise<void> {
  // Durable workers correctly prefer an available queued job over an expired
  // processing lease. Earlier verifier fixtures deliberately leave unrelated
  // provisioning jobs queued. Defer every unrelated queued fixture, including
  // timestamps rounded just into the future by MySQL: they must not become
  // eligible between isolation and recovery of this exact expired job.
  await pool.query(
    "UPDATE durable_outbox_jobs SET available_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ? AND status = 'queued'",
    [jobId]
  );
  await pool.query(
    "UPDATE durable_outbox_jobs SET available_at = UTC_TIMESTAMP(6) + INTERVAL 1 HOUR WHERE id <> ? AND status = 'queued'",
    [jobId]
  );
}
async function assertEmpty(label: string): Promise<void> {
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE()'
    ),
    0,
    `${label}: database must be empty`
  );
}
function hash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
function uuid(): string {
  return randomUUID();
}
function requireOk<T extends { readonly ok: boolean }>(
  value: T,
  label: string
): asserts value is T & {
  readonly ok: true;
  readonly data: NonNullable<T extends { readonly data?: infer D } ? D : never>;
} {
  assert.equal(value.ok, true, `${label}: ${JSON.stringify(value)}`);
}

async function applyMigrations(): Promise<void> {
  await pool.query(
    'CREATE TABLE audit_events (id VARCHAR(36) NOT NULL PRIMARY KEY, actor_id VARCHAR(36), action VARCHAR(120) NOT NULL, entity_type VARCHAR(40), entity_id VARCHAR(36), payload JSON, ip_address VARCHAR(64), created_at DATETIME NOT NULL) ENGINE=InnoDB'
  );
  await pool.query(
    await readFile(
      path.join(
        root,
        'packages/cms-sveltekit/migrations/0004-durable-integration-work.sql'
      ),
      'utf8'
    )
  );
  for (const file of [
    '0005-public-protocol-infrastructure.sql',
    '0006-public-protocol-first-received.sql',
    '0007-public-protocol-retryable-claims.sql'
  ]) {
    await pool.query(
      await readFile(
        path.join(root, 'packages/cms-sveltekit/migrations', file),
        'utf8'
      )
    );
  }
  const bookingManifest = JSON.parse(
    await readFile(
      path.join(root, 'packages/modules/booking/migrations/manifest.json'),
      'utf8'
    )
  ) as { migrations: { file: string }[] };
  for (const migration of bookingManifest.migrations) {
    await pool.query(
      await readFile(
        path.join(root, 'packages/modules/booking', migration.file),
        'utf8'
      )
    );
  }
  for (const file of [
    '0001-payments-foundation.sql',
    '0002-provider-attempt-reference.sql',
    '0003-reconciliation-fingerprint.sql'
  ]) {
    await pool.query(
      await readFile(
        path.join(root, 'packages/modules/payments/migrations', file),
        'utf8'
      )
    );
  }
}

const evidenceProtector = Object.freeze({
  async protect(input: {
    readonly purpose: 'reservation-intake-prepare';
    readonly canonicalEvidence: string;
  }) {
    const key = 'booking-payments-runtime-evidence-key-at-least-32-bytes';
    const digest = createHmac('sha256', key)
      .update(
        `carlinacms.booking.intake-evidence.v1\0${input.purpose}\0${input.canonicalEvidence}`,
        'utf8'
      )
      .digest('hex');
    return Object.freeze({
      currentKey: digest,
      activeKeys: Object.freeze([digest])
    });
  }
});

const admin = createBookingAdminService({
  database: bookingDatabase,
  clock,
  idFactory: ids
});
const intakeService = createBookingReservationIntakeService({
  database: bookingDatabase,
  clock,
  idFactory: ids,
  evidenceProtector
});
const paymentsRepository = createPaymentsRepository({
  database: paymentsDatabase,
  idFactory: ids
});
const paymentsService = createPaymentsService({
  repository: paymentsRepository,
  clock,
  idFactory: ids
});
let providerCalls = 0;
const realProvider = createPaymentsObligationProvisioningProvider({
  service: paymentsService,
  systemActorId: systemActor.systemActorId
});
const countingProvider = Object.freeze({
  async provisionObligation(
    request: Parameters<typeof realProvider.provisionObligation>[0]
  ) {
    providerCalls += 1;
    return realProvider.provisionObligation(request);
  },
  async recoverObligation(
    request: Parameters<NonNullable<typeof realProvider.recoverObligation>>[0]
  ) {
    return realProvider.recoverObligation!(request);
  }
});
const bookingPayments = createBookingPaymentRepository(bookingDatabase, {
  nextId: uuid,
  obligationProvisioning: countingProvider
});
const bookingPaymentSettlementConsumer =
  createBookingPaymentSettlementConsumer(bookingPayments);

const stripeCoreModule = {
  id: 'core',
  label: 'Core',
  version: '1.0.0',
  engineVersion: `^${CMS_ENGINE_VERSION}`
} as const satisfies CmsModule;
const stripePaymentsModule = {
  id: 'payments',
  label: 'Payments',
  version: '1.0.0',
  engineVersion: `^${CMS_ENGINE_VERSION}`,
  dependencies: [{ id: 'core', version: '^1.0.0' }]
} as const satisfies CmsModule;
const stripeCmsRegistry = createCmsRegistry({
  engineVersion: CMS_ENGINE_VERSION,
  modules: [stripeCoreModule, stripePaymentsModule, stripeCheckoutCmsModule]
});
const stripeDurableHandoffVerifier = createStripeWebhookDurableHandoffVerifier(
  combined as unknown as StripeWebhookIngressDatabase
);
const publicProtocolKeyedProtector = Object.freeze({
  digest(value: string, purpose: string): string {
    return createHmac(
      'sha256',
      'booking-payments-runtime-public-protocol-key-at-least-32-bytes'
    )
      .update(`${purpose}\0${value}`, 'utf8')
      .digest('hex');
  }
});
const publicProtocolPorts: PublicProtocolGuardPorts =
  createDatabaseBackedPublicProtocolGuardPorts({
    database: combined as unknown as PublicProtocolDatabase,
    canonicalOrigin: 'http://127.0.0.1',
    allowLoopbackHttpDevelopment: true,
    policies: {
      [STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID]: {
        windowSeconds: 60,
        maxRequests: 120,
        idempotencyTtlSeconds: 7 * 24 * 60 * 60,
        maxRetryAfterSeconds: 60
      }
    },
    keyedProtector: publicProtocolKeyedProtector,
    durableHandoffVerifier: stripeDurableHandoffVerifier,
    now: clock.now
  });
const stripeSecretRing = normalizeStripeWebhookSecretRing({
  mode: 'test',
  currentEndpointSecret: 'whsec_runtime_current',
  previousEndpointSecret: 'whsec_runtime_previous'
});
const stripeSignatureSdk = createStripeCheckoutClient({
  secretKey: 'rk_test_runtime_fixture',
  mode: 'test',
  apiVersion: STRIPE_API_VERSION
});

/**
 * Keep this verifier's worker composition aligned with the installation
 * composition root: every handler is a real module handler except the
 * closed Booking communication keys, which are deliberately inert here so the
 * verifier does not need mail or CRM providers.
 */
const inertCommunicationRegistry = Object.freeze(
  Object.fromEntries(
    BOOKING_COMMUNICATION_HANDLER_KEYS.map((key) => [
      key,
      async () => undefined
    ])
  )
);

function mergedHandlerRegistry() {
  return mergeDurableWorkHandlerRegistries(
    createBookingPaymentProvisioningHandlerRegistry(bookingPayments),
    createPaymentsReconciliationDeliveryHandlerRegistry({
      repository: paymentsRepository,
      service: paymentsService,
      settlementConsumer: bookingPaymentSettlementConsumer,
      clock
    }),
    createStripeDeferredCheckoutDeliveryHandlerRegistry(),
    inertCommunicationRegistry
  );
}

function assertMergedRegistryComposition(): void {
  const merged = mergedHandlerRegistry();
  assert.equal(
    Object.isFrozen(merged),
    true,
    'merged durable registry is frozen'
  );
  assert.equal(
    Object.getPrototypeOf(merged),
    null,
    'merged durable registry has no prototype'
  );
  assert.deepEqual(
    Object.keys(merged).sort(),
    [
      ...BOOKING_COMMUNICATION_HANDLER_KEYS,
      'carlinacms.booking:payment-obligation-provisioning',
      PAYMENTS_RECONCILIATION_DURABLE_KEY,
      STRIPE_DEFERRED_CHECKOUT_DURABLE_KEY
    ].sort(),
    'merged registry includes the real two-module handlers and inert communication keys'
  );

  assert.throws(
    () =>
      mergeDurableWorkHandlerRegistries(merged, {
        [PAYMENTS_RECONCILIATION_DURABLE_KEY]: async () => undefined
      }),
    (error: unknown) =>
      error instanceof TypeError &&
      /Duplicate durable-work handler key/u.test(error.message),
    'merged registry collisions fail closed'
  );
}

let resourceId = '';
async function initializeBooking(): Promise<void> {
  const resource = await admin.createResource(
    {
      code: 'provisioning-villa',
      label: 'Provisioning Villa',
      timezone: 'Europe/Warsaw',
      currency: 'PLN'
    },
    'provisioning-resource',
    actor
  );
  requireOk(resource, 'resource');
  resourceId = resource.data.id;
  const plan = await admin.createPricingPlanDraft(
    { resourceId, label: 'Provisioning pricing', currency: 'PLN' },
    'provisioning-pricing',
    actor
  );
  requireOk(plan, 'pricing draft');
  const rules = await admin.replacePricingPlanRules(
    {
      planId: plan.data.id,
      lockVersion: plan.data.version,
      rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 10_000 }]
    },
    'provisioning-pricing-rules',
    actor
  );
  requireOk(rules, 'pricing rules');
  requireOk(
    await admin.publishPricingPlan(
      { planId: plan.data.id, lockVersion: rules.data.version },
      'provisioning-pricing-publish',
      actor
    ),
    'pricing publish'
  );
  // The verifier settles the required deposit first and keeps the balance as
  // a later business obligation. This proves the consumer can confirm the
  // reservation without pretending that an on-confirmation balance was paid.
  const policy = await admin.createReservationPolicyDraft(
    {
      resourceId,
      label: 'Provisioning policy',
      deposit: { mode: 'fixed-minor', amountMinor: 2_000, dueWithinHours: 24 },
      balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 14 },
      cancellation: { mode: 'non-refundable' }
    },
    'provisioning-policy',
    actor
  );
  requireOk(policy, 'policy');
  requireOk(
    await admin.publishReservationPolicy(
      { policyId: policy.data.id, lockVersion: policy.data.lockVersion },
      'provisioning-policy-publish',
      actor
    ),
    'policy publish'
  );
}

type Fixture = {
  readonly scheduleId: string;
  readonly holdId: string;
  readonly intakeId: string;
  readonly partyId: string;
  readonly itemIds: readonly string[];
};
/** Far enough ahead that no fixture's stay begins while this runs. */
const firstArrival = new Date(
  new Date().setUTCHours(0, 0, 0, 0) + 120 * 24 * 60 * 60 * 1_000
);
async function fixture(
  prefix: string,
  durationSeconds = 86_400,
  fixtureResourceId = resourceId
): Promise<Fixture> {
  const ordinal = ++idSequence;
  // Every fixture owns a disjoint two-night window. Cycling a small month
  // range made later joined Stripe cases collide with still-active payment
  // holds from earlier provisioning/privacy cases, correctly forcing the
  // product into reconciliation while obscuring the path under test.
  const arrivalDate = new Date(firstArrival);
  arrivalDate.setUTCDate(arrivalDate.getUTCDate() + ordinal * 3);
  const departureDate = new Date(
    arrivalDate.getTime() + 2 * 24 * 60 * 60 * 1_000
  );
  const arrival = arrivalDate.toISOString().slice(0, 10);
  const departure = departureDate.toISOString().slice(0, 10);
  const quote = await admin.issueQuote(
    {
      resourceId: fixtureResourceId,
      request: {
        arrival,
        departure,
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      },
      offerExpiresAt: new Date(Date.now() + 3_600_000).toISOString()
    },
    `${prefix}-quote`,
    actor
  );
  requireOk(quote, `${prefix} quote`);
  if (!('id' in quote.data))
    throw new Error(`${prefix} quote did not return an offered quote.`);
  const offerHold = await admin.createHold(
    {
      quoteId: quote.data.id,
      expiresAt: new Date(Date.now() + 1_800_000).toISOString()
    },
    `${prefix}-offer-hold`,
    actor
  );
  requireOk(offerHold, `${prefix} offer hold`);
  const begin = await intakeService.beginReservationIntake(
    { holdId: offerHold.data.id, lockVersion: offerHold.data.version },
    `${prefix}-intake-begin`,
    systemActor
  );
  requireOk(begin, `${prefix} intake begin`);
  const fixtureToken = hash(`booking-payments-runtime-fixture:${prefix}`).slice(
    0,
    20
  );
  const partyId = `party-${fixtureToken}`;
  const occurredAt = '2026-08-29T12:00:00.999Z';
  const legal = createBookingLegalReceiptSnapshot({
    requirementCode: 'terms-and-conditions',
    receipt: {
      receiptId: `receipt-${fixtureToken}`,
      subjectId: begin.data.id,
      partyId,
      documentCode: 'terms-and-conditions',
      versionLabel: '2026-08',
      locale: 'en',
      contentHash: hash(`terms-${prefix}`),
      kind: 'acknowledged',
      channel: 'system',
      requestId: `legal-${fixtureToken}`,
      occurredAt,
      recordedAt: occurredAt,
      correlationId: `legal-${fixtureToken}`
    }
  });
  const prepare = await intakeService.prepareReservationIntake(
    {
      intakeId: begin.data.id,
      lockVersion: begin.data.version,
      partyId,
      partyVersion: 1,
      guestSnapshot: {
        partyId,
        partyVersion: 1,
        preferredLocale: 'en',
        givenName: 'Ada',
        familyName: `Verifier-${prefix}`,
        email: `${prefix}@example.invalid`,
        phone: '+48123456789',
        address: {
          streetAddress: 'Verifier 1',
          postalCode: '00-001',
          locality: 'Warsaw',
          countryCode: 'PL'
        }
      },
      legalReceipts: [legal]
    },
    `${prefix}-intake-prepare`,
    systemActor
  );
  requireOk(prepare, `${prefix} intake prepare`);
  const holdBeforeSchedule = await rows<{
    readonly state: string;
    readonly lock_version: number;
  }>('SELECT state, lock_version FROM booking_holds WHERE id = ?', [
    offerHold.data.id
  ]);
  assert.deepEqual(
    holdBeforeSchedule,
    [{ state: 'active', lock_version: offerHold.data.version }],
    `${prefix} offer-hold precondition`
  );
  const scheduleId = uuid(),
    holdId = uuid(),
    itemIds = [uuid(), uuid()] as const;
  const scheduled = await bookingPayments.preparePaymentSchedule({
    intakeId: begin.data.id,
    expectedIntakeVersion: prepare.data.version,
    durationSeconds,
    ids: { scheduleId, paymentHoldId: holdId, itemIds }
  });
  assert.equal(
    scheduled.kind,
    'created',
    `${prefix} schedule: ${JSON.stringify(scheduled)}`
  );
  const replay = await bookingPayments.preparePaymentSchedule({
    intakeId: begin.data.id,
    expectedIntakeVersion: prepare.data.version,
    durationSeconds,
    ids: { scheduleId, paymentHoldId: holdId, itemIds }
  });
  assert.equal(replay.kind, 'replayed', `${prefix} schedule replay`);
  const jobs = await rows<{
    readonly payload: string | object;
    readonly deduplication_key: string;
  }>(
    'SELECT payload, deduplication_key FROM durable_outbox_jobs WHERE correlation_id = ?',
    [`booking-payment:${scheduleId}`]
  );
  assert.equal(jobs.length, 2, `${prefix} queues one job per schedule item`);
  for (const itemId of itemIds) {
    const job = jobs.find(
      (candidate) =>
        candidate.deduplication_key === `booking:payment-provisioning:${itemId}`
    );
    assert.ok(job, `${prefix} stable provisioning dedupe key`);
    assert.deepEqual(
      typeof job.payload === 'string' ? JSON.parse(job.payload) : job.payload,
      { contractVersion: 'booking-payment-obligation-provisioning-v1', itemId }
    );
  }
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM durable_outbox_jobs WHERE payload LIKE ?',
      [`%${partyId}%`]
    ),
    0,
    `${prefix} PII-free durable payload`
  );
  return { scheduleId, holdId, intakeId: begin.data.id, partyId, itemIds };
}

function worker(prefix: string) {
  return createDurableWorkWorker({
    handlers: mergedHandlerRegistry(),
    workerId: `booking-payments-${prefix}`,
    leaseMs: 120_000,
    now: clock.now,
    backoffBaseMs: 1,
    backoffCapMs: 1
  });
}
async function item(itemId: string): Promise<Row> {
  const [row] = await rows(
    'SELECT * FROM booking_payment_schedule_items WHERE id = ?',
    [itemId]
  );
  assert.ok(row);
  return row!;
}
async function jobFor(itemId: string): Promise<Row> {
  const [row] = await rows(
    'SELECT * FROM durable_outbox_jobs WHERE deduplication_key = ?',
    [`booking:payment-provisioning:${itemId}`]
  );
  assert.ok(row);
  return row!;
}

function rawProviderPayload(prefix: string): DurableJson {
  return {
    provider: 'booking-payments-runtime-provider',
    rawProviderBody: `raw-provider-secret-${prefix}`,
    guestEmail: `${prefix}@example.invalid`
  };
}

type StripeRuntimeCase = {
  readonly fixtureValue: Fixture;
  readonly itemId: string;
  readonly attemptId: string;
  readonly obligationId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly sessionId: string;
  readonly idempotencyKey: string;
  readonly correlationId: string;
  readonly paymentIntentId: string;
  readonly eventId: string;
};

type StripeRuntimeState = {
  eventType:
    | 'checkout.session.completed'
    | 'checkout.session.async_payment_succeeded'
    | 'checkout.session.async_payment_failed'
    | 'checkout.session.expired';
  sessionStatus: 'complete' | 'open' | 'expired';
  paymentStatus: 'paid' | 'unpaid';
  paymentIntentStatus:
    | 'succeeded'
    | 'processing'
    | 'requires_payment_method'
    | 'requires_capture'
    | 'canceled';
  amountMinor: number;
  retrieveSessionCalls: number;
  retrievePaymentIntentCalls: number;
};

function stripeClientReference(
  idempotencyKey: string,
  attemptId: string
): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'stripe-checkout-client-reference-v1',
        idempotencyKey,
        attemptId
      ]),
      'utf8'
    )
    .digest('base64url');
  return `cc_${digest}`.slice(0, 96);
}

function stripeEvent(
  eventId: string,
  eventType: StripeRuntimeState['eventType'],
  sessionId: string,
  created = Math.floor(Date.now() / 1_000)
): Record<string, unknown> {
  return {
    id: eventId,
    object: 'event',
    api_version: STRIPE_API_VERSION,
    type: eventType,
    created,
    livemode: false,
    data: { object: { id: sessionId } }
  };
}

function deterministicStripeRetrieval(
  value: StripeRuntimeCase,
  state: StripeRuntimeState
): StripeCheckoutClient {
  const retrieveSession = (async () => {
    state.retrieveSessionCalls += 1;
    return {
      id: value.sessionId,
      mode: 'payment',
      livemode: false,
      amount_total: state.amountMinor,
      currency: value.currency.toLowerCase(),
      client_reference_id: stripeClientReference(
        value.idempotencyKey,
        value.attemptId
      ),
      metadata: {
        carlinacms_attempt_id: value.attemptId,
        carlinacms_correlation_id: value.correlationId,
        carlinacms_obligation_id: value.obligationId
      },
      status: state.sessionStatus,
      payment_status: state.paymentStatus,
      payment_intent: value.paymentIntentId,
      after_expiration: null,
      recovered_from: null,
      url: `https://checkout.stripe.com/c/pay/${value.sessionId}`
    };
  }) as unknown as StripeCheckoutClient['checkout']['sessions']['retrieve'];
  const retrievePaymentIntent = (async () => {
    state.retrievePaymentIntentCalls += 1;
    return {
      id: value.paymentIntentId,
      livemode: false,
      amount: state.amountMinor,
      amount_received:
        state.paymentIntentStatus === 'succeeded' ? state.amountMinor : 0,
      currency: value.currency.toLowerCase(),
      status: state.paymentIntentStatus,
      metadata: {
        carlinacms_attempt_id: value.attemptId,
        carlinacms_correlation_id: value.correlationId,
        carlinacms_obligation_id: value.obligationId
      }
    };
  }) as unknown as NonNullable<
    StripeCheckoutClient['paymentIntents']
  >['retrieve'];
  return {
    checkout: {
      sessions: {
        create: async () => {
          throw new Error(
            'Stripe Checkout create must not run during webhook verification.'
          );
        },
        retrieve: retrieveSession
      }
    },
    paymentIntents: { retrieve: retrievePaymentIntent }
  };
}

function signedStripeEvent(event: Record<string, unknown>): {
  readonly raw: Uint8Array;
  readonly signature: string;
  readonly verification: Extract<
    StripeWebhookVerificationResult,
    { readonly ok: true }
  >;
} {
  const encoded = new TextEncoder().encode(JSON.stringify(event));
  const signatureSdk = stripeSignatureSdk as unknown as {
    readonly webhooks: {
      readonly generateTestHeaderString: (input: {
        readonly payload: string | Buffer;
        readonly secret: string;
        readonly timestamp: number;
      }) => string;
    };
  };
  const signature = signatureSdk.webhooks.generateTestHeaderString({
    payload: Buffer.from(encoded),
    secret: stripeSecretRing.currentEndpointSecret,
    timestamp: Math.floor(Date.now() / 1_000)
  });
  const verification = verifyStripeWebhookSignature({
    stripe: stripeSignatureSdk,
    payload: encoded,
    signature,
    secretRing: stripeSecretRing,
    maxBodyBytes: STRIPE_WEBHOOK_MAX_BODY_BYTES
  });
  if (!verification.ok)
    throw new Error('Stripe signature fixture did not verify.');
  return { raw: encoded, signature, verification };
}

async function stripeCase(
  prefix: string,
  options: { readonly attachProviderAttemptReference?: boolean } = {}
): Promise<StripeRuntimeCase> {
  const fixtureValue = await fixture(`stripe-${prefix}`);
  for (const scheduleItemId of fixtureValue.itemIds) {
    assert.equal(
      (await bookingPayments.provisionAndBindObligation(scheduleItemId)).kind,
      'bound',
      `${prefix} complete schedule item ${scheduleItemId} must be bound before Stripe collection`
    );
  }
  const itemId = fixtureValue.itemIds[0];
  const bound = await item(itemId);
  const sessionId = `cs_test_${prefix}`;
  const attempt = await createProviderCollectionAttempt(prefix, bound, {
    providerKey: 'stripe',
    providerAttemptReference: sessionId,
    attach: options.attachProviderAttemptReference !== false
  });
  return {
    fixtureValue,
    itemId,
    attemptId: attempt.attemptId,
    obligationId: String(bound.obligation_id),
    amountMinor: Number(bound.amount_minor),
    currency: String(bound.currency ?? 'PLN'),
    sessionId,
    idempotencyKey: `${prefix}-collection`,
    correlationId: `${prefix}-correlation`,
    paymentIntentId: `pi_test_${prefix}`,
    eventId: `evt_test_${prefix}`
  };
}

type StripeIngressResult = {
  readonly raw: Uint8Array;
  readonly verification: Extract<
    StripeWebhookVerificationResult,
    { readonly ok: true }
  >;
  readonly response: Response;
  readonly received?: {
    readonly code: 'webhook_received';
    readonly proof: { readonly id: string; readonly kind: string };
  };
  readonly state: StripeRuntimeState;
  readonly replayed: boolean;
  readonly transient: boolean;
};
type StripeWebhookReceiveResult = {
  readonly code: 'webhook_received';
  readonly proof: { readonly id: string; readonly kind: string };
};

async function invokeSignedStripeWebhook(
  value: StripeRuntimeCase,
  state: StripeRuntimeState,
  eventId = value.eventId,
  eventType = state.eventType,
  created = Math.floor(Date.now() / 1_000),
  dropPublicResponse = false
): Promise<StripeIngressResult> {
  const signed = signedStripeEvent(
    stripeEvent(eventId, eventType, value.sessionId, created)
  );
  const initialRequest = new Request('http://127.0.0.1/api/stripe/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'stripe-signature': signed.signature
    },
    body: signed.raw,
    duplex: 'half'
  } as RequestInit);
  const raw = await readStripeWebhookRawBody(
    initialRequest,
    STRIPE_WEBHOOK_MAX_BODY_BYTES
  );
  assert.equal(raw.ok, true, `${eventId} raw body accepted`);
  const verification = verifyStripeWebhookSignature({
    stripe: stripeSignatureSdk,
    payload: raw.body,
    signature: signed.signature,
    secretRing: stripeSecretRing,
    maxBodyBytes: STRIPE_WEBHOOK_MAX_BODY_BYTES
  });
  assert.equal(verification.ok, true, `${eventId} signature verified`);
  if (!verification.ok)
    throw new Error('Stripe verification fixture unexpectedly failed.');
  const identity = stripeVerifiedWebhookIdentity(verification);
  assert.ok(identity, `${eventId} verified identity`);
  const registry = createServerOperationRegistry(
    stripeCmsRegistry,
    createStripeWebhookOperationRegistrations({
      database: combined as unknown as StripeWebhookIngressDatabase,
      payments: paymentsRepository,
      stripe: deterministicStripeRetrieval(value, state),
      mode: 'test',
      retentionSeconds: 7 * 24 * 60 * 60,
      now: clock.now
    })
  );
  const guardedRequest = new Request('http://127.0.0.1/api/stripe/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'stripe-signature': signed.signature
    },
    body: raw.body,
    duplex: 'half'
  } as RequestInit);
  const guarded = await guardPublicProtocolRequest(
    {
      request: guardedRequest,
      operationId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      registry,
      partition: 'stripe:webhook',
      idempotencyKey: identity.idempotencyKey,
      maxBodyBytes: STRIPE_WEBHOOK_MAX_BODY_BYTES,
      acceptedContentTypes: ['application/json'],
      cookieAuthenticated: false,
      signature: {
        verified: true,
        protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
        keyId: identity.secretVersion
      }
    },
    publicProtocolPorts
  );
  if (!guarded.ok && 'response' in guarded) {
    return {
      raw: raw.body,
      verification,
      response: guarded.response,
      state,
      replayed: guarded.replayed === true,
      transient: false
    };
  }
  try {
    const received =
      await invokeGuardedPublicProtocolOperation<StripeWebhookReceiveResult>(
        guarded,
        { verification }
      );
    if (dropPublicResponse) {
      // The route has durably accepted the event, but the process dies before
      // it can send or persist its public response. The caller intentionally
      // discards this synthetic response and retries from a new request.
      return {
        raw: raw.body,
        verification,
        response: new Response(null, {
          status: 503,
          headers: { 'cache-control': 'no-store' }
        }),
        received,
        state,
        replayed: false,
        transient: false
      };
    }
    const response = await completePublicProtocolRequest(guarded, {
      ok: true,
      response: { status: 200, body: { result: { code: received.code } } },
      durableHandoffProof: received.proof
    });
    return {
      raw: raw.body,
      verification,
      response,
      received,
      state,
      replayed: false,
      transient: false
    };
  } catch (error) {
    if (isStripeWebhookTransientFailure(error)) {
      const response = await retryPublicProtocolRequest(
        guarded,
        createPublicProtocolTransientFailure()
      );
      return {
        raw: raw.body,
        verification,
        response,
        state,
        replayed: false,
        transient: true
      };
    }
    const response = await completePublicProtocolRequest(guarded, {
      ok: false
    });
    return {
      raw: raw.body,
      verification,
      response,
      state,
      replayed: false,
      transient: false
    };
  }
}

async function responseJson(
  response: Response
): Promise<Record<string, unknown>> {
  return JSON.parse(await response.text()) as Record<string, unknown>;
}

async function assertWebhookStorageRedacted(
  rawBody: Uint8Array
): Promise<void> {
  const serialized = JSON.stringify({
    receipts: await rows(
      "SELECT source, external_event_id, event_type, payload, payload_hash FROM durable_inbox_receipts WHERE source = 'stripe'"
    ),
    jobs: await rows(
      "SELECT owner, topic, payload, payload_hash, deduplication_key FROM durable_outbox_jobs WHERE owner IN ('carlinacms.payments', 'carlinacms.stripe-checkout')"
    ),
    claims: await rows(
      'SELECT protocol_id, correlation_id, response FROM public_protocol_idempotency_claims WHERE protocol_id = ?',
      [STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID]
    ),
    audits: await rows(
      'SELECT protocol_id, correlation_id, outcome, facts FROM public_protocol_audit_events WHERE protocol_id = ?',
      [STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID]
    )
  });
  assert.equal(
    serialized.includes('stripe-signature'),
    false,
    'webhook signature is never persisted'
  );
  assert.equal(
    serialized.includes(Buffer.from(rawBody).toString('utf8')),
    false,
    'raw webhook body is never persisted'
  );
  assert.doesNotMatch(
    serialized,
    /customer|address|card|checkout\.stripe\.com|sk_test|whsec_|@example\.invalid/iu,
    'webhook storage contains no PII, SDK object, URL, or secret'
  );
}

async function createProviderCollectionAttempt(
  prefix: string,
  bound: Row,
  options: {
    readonly providerKey?: string;
    readonly providerAttemptReference?: string;
    readonly attach?: boolean;
  } = {}
): Promise<{
  readonly attemptId: string;
  readonly providerKey: string;
  readonly providerAttemptReference: string;
}> {
  const obligationId = String(bound.obligation_id);
  const amountMinor = Number(bound.amount_minor);
  const currency = String(bound.currency ?? 'PLN');
  const providerKey =
    options.providerKey ?? 'booking-payments-runtime-provider';
  const providerAttemptReference =
    options.providerAttemptReference ?? `${prefix}-provider-attempt`;
  const correlationId = `${prefix}-correlation`;
  const begun = await paymentsService.beginCollection(
    {
      obligationId,
      providerKey,
      idempotencyKey: `${prefix}-collection`,
      amountMinor,
      currency,
      requestId: `${prefix}-collection-begin`,
      correlationId
    },
    systemActor
  );
  requireOk(begun, `${prefix} collection begin`);
  const attemptId = begun.data.attempt.id;
  if (options.attach !== false) {
    const attached = await paymentsService.attachProviderAttemptReference(
      {
        attemptId,
        providerKey,
        providerAttemptReference,
        requestId: `${prefix}-provider-attach`,
        correlationId
      },
      systemActor
    );
    requireOk(attached, `${prefix} provider attempt reference`);
  }
  return { attemptId, providerKey, providerAttemptReference };
}

type ReconciliationJobFixture = {
  readonly itemId: string;
  readonly attemptId: string;
  readonly providerKey: string;
  readonly providerAttemptReference: string;
  readonly payload: PaymentsReconciliationDeliveryPayload;
  readonly plan: ReturnType<typeof planPaymentsReconciliationDelivery>;
  readonly jobId: string;
  readonly receiptId: string;
  readonly retentionExpiresAt: Date;
};

async function queueSettlementReconciliation(
  prefix: string,
  itemId: string
): Promise<ReconciliationJobFixture> {
  const bound = await item(itemId);
  assert.equal(
    bound.state,
    'bound',
    `${prefix} item must be bound before collection`
  );
  const attempt = await createProviderCollectionAttempt(prefix, bound);
  const amountMinor = Number(bound.amount_minor);
  const currency = String(bound.currency ?? 'PLN');
  const payload: PaymentsReconciliationDeliveryPayload = {
    contractVersion: PAYMENTS_RECONCILIATION_CONTRACT_VERSION,
    providerKey: attempt.providerKey,
    providerAttemptReference: attempt.providerAttemptReference,
    providerEventReference: `${prefix}-provider-event`,
    eventKind: 'collection.settled',
    payloadHash: hash(`normalized-provider-payload:${prefix}`),
    occurredAt: new Date(Date.now() - 1_000).toISOString(),
    outcome: 'settled',
    amountMinor,
    currency,
    providerSettlementReference: `${prefix}-provider-settlement`
  };
  const retentionExpiresAt = new Date(Date.now() + 86_400_000);
  const plan = planPaymentsReconciliationDelivery({
    payload,
    correlationId: `${prefix}-reconciliation`,
    retentionExpiresAt,
    // Make this verifier-owned event the oldest available row. Earlier
    // provisioning fixtures intentionally leave replayable work behind.
    availableAt: new Date(Date.now() - 86_400_000),
    maxAttempts: 3
  });
  const inbound = await combined.transaction((transaction) =>
    recordInboundEventInTransaction(
      transaction,
      {
        source: 'booking-payments-runtime-provider',
        externalEventId: `${prefix}-external-event`,
        eventType: 'provider.payment.result',
        payload: rawProviderPayload(prefix),
        payloadClassification: 'restricted',
        retentionExpiresAt,
        work: plan
      },
      clock
    )
  );
  assert.equal(
    inbound.duplicate,
    false,
    `${prefix} normalized inbound must be new`
  );
  assert.ok(inbound.job, `${prefix} normalized inbound must queue work`);
  assert.equal(inbound.receipt.status, 'accepted');
  const [reconciliationJob] = await rows<{
    readonly id: string;
    readonly payload: string | object;
    readonly payload_classification: string;
    readonly payload_hash: string;
    readonly deduplication_key: string;
  }>(
    'SELECT id, payload, payload_classification, payload_hash, deduplication_key FROM durable_outbox_jobs WHERE id = ?',
    [inbound.job.id]
  );
  assert.ok(reconciliationJob, `${prefix} reconciliation job must exist`);
  assert.equal(reconciliationJob.id, inbound.job.id);
  assert.equal(reconciliationJob.payload_classification, 'restricted');
  assert.deepEqual(
    typeof reconciliationJob.payload === 'string'
      ? JSON.parse(reconciliationJob.payload)
      : reconciliationJob.payload,
    payload,
    `${prefix} normalized outbox payload`
  );
  assert.equal(
    reconciliationJob.payload_hash,
    durablePayloadHash(payload as unknown as DurableJson)
  );
  assert.equal(reconciliationJob.deduplication_key, plan.deduplicationKey);
  assert.equal(
    JSON.stringify(reconciliationJob.payload).includes(
      `raw-provider-secret-${prefix}`
    ),
    false,
    `${prefix} raw provider payload leaked to outbox`
  );
  assert.equal(
    JSON.stringify(reconciliationJob.payload).includes(
      `${prefix}@example.invalid`
    ),
    false,
    `${prefix} PII leaked to outbox`
  );
  const [inbox] = await rows<{
    readonly payload: string | object;
    readonly payload_classification: string;
  }>(
    'SELECT payload, payload_classification FROM durable_inbox_receipts WHERE id = ?',
    [inbound.receipt.id]
  );
  assert.ok(inbox, `${prefix} inbox receipt must exist`);
  assert.equal(inbox.payload_classification, 'restricted');
  assert.match(
    JSON.stringify(inbox.payload),
    new RegExp(`raw-provider-secret-${prefix}`, 'u'),
    `${prefix} ingress payload evidence`
  );
  assert.match(
    JSON.stringify(inbox.payload),
    new RegExp(`${prefix}@example\\.invalid`, 'u'),
    `${prefix} ingress payload evidence`
  );
  return {
    itemId,
    attemptId: attempt.attemptId,
    providerKey: attempt.providerKey,
    providerAttemptReference: attempt.providerAttemptReference,
    payload,
    plan,
    jobId: inbound.job.id,
    receiptId: inbound.receipt.id,
    retentionExpiresAt
  };
}

async function assertReconciliationSettlement(
  prefix: string,
  fixtureValue: Fixture,
  reconciliation: ReconciliationJobFixture,
  late: boolean
): Promise<void> {
  const [event] = await rows<{
    readonly id: string;
    readonly state: string;
    readonly provider_key: string;
    readonly provider_event_reference: string;
    readonly event_kind: string;
    readonly payload_hash: string;
    readonly rejection_code: string | null;
  }>(
    'SELECT id, state, provider_key, provider_event_reference, event_kind, payload_hash, rejection_code FROM payments_provider_events WHERE provider_event_reference = ?',
    [reconciliation.payload.providerEventReference]
  );
  assert.ok(event, `${prefix} Payments provider event`);
  assert.equal(event.state, 'reconciled');
  assert.equal(event.provider_key, reconciliation.providerKey);
  assert.equal(
    event.provider_event_reference,
    reconciliation.payload.providerEventReference
  );
  assert.equal(event.event_kind, reconciliation.payload.eventKind);
  assert.equal(event.payload_hash, reconciliation.payload.payloadHash);
  assert.equal(event.rejection_code, null);
  const [settlement] = await rows<{
    readonly id: string;
    readonly obligation_id: string;
    readonly attempt_id: string;
    readonly provider_event_id: string;
    readonly provider_key: string;
    readonly provider_settlement_reference: string;
    readonly amount_minor: number | string;
    readonly currency: string;
    readonly settled_at: Date;
  }>(
    'SELECT id, obligation_id, attempt_id, provider_event_id, provider_key, provider_settlement_reference, amount_minor, currency, settled_at FROM payments_settlements WHERE attempt_id = ?',
    [reconciliation.attemptId]
  );
  assert.ok(settlement, `${prefix} Payments settlement`);
  assert.equal(settlement.provider_event_id, event.id);
  assert.equal(
    settlement.obligation_id,
    String((await item(reconciliation.itemId)).obligation_id)
  );
  assert.equal(settlement.provider_key, reconciliation.providerKey);
  assert.equal(
    settlement.provider_settlement_reference,
    reconciliation.payload.providerSettlementReference
  );
  assert.equal(
    Number(settlement.amount_minor),
    reconciliation.payload.amountMinor
  );
  assert.equal(settlement.currency, reconciliation.payload.currency);

  const [attempt] = await rows<{
    readonly state: string;
    readonly provider_attempt_reference: string;
  }>(
    'SELECT state, provider_attempt_reference FROM payments_collection_attempts WHERE id = ?',
    [reconciliation.attemptId]
  );
  assert.deepEqual(
    attempt,
    {
      state: 'settled',
      provider_attempt_reference: reconciliation.providerAttemptReference
    },
    `${prefix} Payments attempt settled`
  );
  const [receipt] = await rows<{
    readonly settlement_id: string;
    readonly obligation_id: string;
    readonly schedule_item_id: string;
    readonly outcome: string;
    readonly idempotency_key: string;
    readonly settled_at: Date;
  }>(
    'SELECT settlement_id, obligation_id, schedule_item_id, outcome, idempotency_key, settled_at FROM booking_payment_settlement_receipts WHERE schedule_item_id = ?',
    [reconciliation.itemId]
  );
  assert.ok(receipt, `${prefix} Booking settlement receipt`);
  assert.equal(receipt.settlement_id, settlement.id);
  assert.equal(receipt.obligation_id, settlement.obligation_id);
  const cases = await rows<{ readonly case_code: string }>(
    'SELECT case_code FROM booking_payment_reconciliation_cases WHERE schedule_id = ?',
    [fixtureValue.scheduleId]
  );
  assert.equal(
    receipt.outcome,
    late ? 'reconciled' : 'confirmed',
    `${prefix} unexpected Booking receipt outcome; cases=${JSON.stringify(cases)}`
  );
  assert.equal(receipt.idempotency_key, `payments-settlement:${settlement.id}`);
  assert.equal(
    receipt.settled_at.getTime(),
    settlement.settled_at.getTime(),
    `${prefix} preserves the exact Payments settlement timestamp in Booking`
  );
  const [schedule] = await rows<{ readonly state: string }>(
    'SELECT state FROM booking_payment_schedules WHERE id = ?',
    [fixtureValue.scheduleId]
  );
  assert.ok(schedule);
  assert.equal(schedule.state, late ? 'expired' : 'confirmed');
  const [bookingItem] = await rows<{
    readonly state: string;
    readonly settled_amount_minor: number | string;
  }>(
    'SELECT state, settled_amount_minor FROM booking_payment_schedule_items WHERE id = ?',
    [reconciliation.itemId]
  );
  assert.ok(bookingItem);
  assert.equal(bookingItem.state, late ? 'bound' : 'settled');
  assert.equal(
    Number(bookingItem.settled_amount_minor),
    late ? 0 : reconciliation.payload.amountMinor
  );
  assert.equal(cases.length, late ? 1 : 0);
  if (!late) {
    const [reservation] = await rows<{ readonly id: string }>(
      'SELECT id FROM booking_reservations WHERE payment_hold_id = ?',
      [fixtureValue.holdId]
    );
    assert.ok(reservation);
    await verifyBookingCancellationPreflight({
      bookingDatabase,
      paymentsDatabase,
      reservationId: reservation.id,
      settledMinor: reconciliation.payload.amountMinor
    });
  }

  if (late) {
    // The clock harness expires the hold through the materializer's session;
    // depending on the verifier wall clock, the immutable deadline can still
    // be ahead, which is classified as an inactive-hold reconciliation.
    assert.ok(
      ['late-settlement', 'inactive-hold'].includes(cases[0]!.case_code),
      `${prefix} late/inactive settlement case`
    );
  }
}
async function afterProvisioningDeadline<T>(
  effect: (repository: typeof bookingPayments) => Promise<T>
): Promise<T> {
  const connection = await pool.getConnection();
  try {
    // MySQL/MariaDB's session `timestamp` controls UTC_TIMESTAMP(6), which is
    // precisely the repository's database clock.  This lets the real expiry
    // materializer observe a later time without mutating immutable hold or
    // provisioning-deadline evidence.
    const later = Math.floor(Date.now() / 1_000) + 3 * 24 * 60 * 60;
    await connection.query(`SET timestamp = ${later}`);
    const database = drizzle(connection, {
      schema: { ...coreSchema, ...bookingSchema, ...paymentsSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    const repository = createBookingPaymentRepository(database, {
      nextId: uuid,
      obligationProvisioning: countingProvider
    });
    return await effect(repository);
  } finally {
    await connection.query('SET timestamp = DEFAULT');
    connection.release();
  }
}
async function expire(_fixture: Fixture): Promise<void> {
  // Controlled database-session clock advance; the production materializer
  // owns every lifecycle transition and `expires_at` stays immutable.
  assert.ok(
    (await afterProvisioningDeadline((repository) =>
      repository.materializeExpiredPaymentHolds(20)
    )) >= 1,
    'payment hold expiry materialization'
  );
}

async function provisioningAndCrashProof(): Promise<void> {
  const normal = await fixture('normal');
  const normalHandler =
    mergedHandlerRegistry()[
      'carlinacms.booking:payment-obligation-provisioning'
    ];
  assert.ok(
    normalHandler,
    'merged registry must expose Booking provisioning handler'
  );
  const normalTargetJob = await jobFor(normal.itemIds[0]);
  await isolateExpiredJobForRecovery(String(normalTargetJob.id));
  const normalWorker = worker('normal');
  const claimed = await normalWorker.claim();
  assert.ok(claimed, 'normal worker claim');
  assert.equal(
    claimed.id,
    normalTargetJob.id,
    'normal worker claims the isolated target'
  );
  const claimedItemId = (claimed.payload as { readonly itemId: string }).itemId;
  const siblingItemId = normal.itemIds.find(
    (candidate) => candidate !== claimedItemId
  );
  assert.ok(siblingItemId, 'normal fixture must retain a pending sibling');
  await normalHandler({
    job: claimed,
    renewLease: () => normalWorker.renewLease(claimed)
  });
  assert.equal((await item(claimedItemId)).state, 'bound');
  assert.equal(providerCalls, 1, 'first provider call');
  // Simulate a lost worker completion acknowledgement after the domain
  // transaction. Reclaiming must replay the binding locally, not create a
  // second Payments obligation or Booking binding.
  await pool.query(
    'UPDATE durable_outbox_jobs SET lease_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [claimed.id]
  );
  await pool.query(
    'UPDATE durable_outbox_jobs SET available_at = UTC_TIMESTAMP(6) + INTERVAL 1 HOUR WHERE id = ?',
    [(await jobFor(siblingItemId)).id]
  );
  assert.equal(await normalWorker.workOnce(), true, 'durable retry');
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_obligations WHERE owner_reference = ?',
      [(await item(claimedItemId)).owner_reference]
    ),
    1,
    'duplicate durable retry has one obligation'
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM booking_payment_schedule_items WHERE id = ? AND obligation_id IS NOT NULL',
      [claimedItemId]
    ),
    1,
    'duplicate durable retry has one binding'
  );
  // A pending sibling is locally completed through its binding receipt only after it is actually handled; it cannot call the provider twice for its own id.
  const before = providerCalls;
  const replay =
    await bookingPayments.provisionAndBindObligation(claimedItemId);
  assert.equal(replay.kind, 'replayed');
  assert.equal(providerCalls, before, 'bound replay must be local');
  await pool.query(
    'UPDATE durable_outbox_jobs SET available_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [(await jobFor(siblingItemId)).id]
  );
  await worker('normal-sibling').workOnce();
  assert.equal((await item(siblingItemId)).state, 'bound');

  const crashed = await fixture('crash-before');
  const original = countingProvider.provisionObligation;
  const fenceOnly = createBookingPaymentRepository(bookingDatabase, {
    obligationProvisioning: {
      ...countingProvider,
      async provisionObligation() {
        throw new Error('simulated crash before provider call');
      }
    }
  });
  const fenced = await fenceOnly.provisionAndBindObligation(crashed.itemIds[0]);
  assert.equal(fenced.kind, 'unavailable');
  assert.equal((await item(crashed.itemIds[0])).state, 'provisioning');
  const recovered = await bookingPayments.provisionAndBindObligation(
    crashed.itemIds[0]
  );
  assert.equal(recovered.kind, 'bound');
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_obligations WHERE owner_reference = ?',
      [`booking:${crashed.scheduleId}:0`]
    ),
    1,
    'recovery creates exactly one obligation'
  );
  void original;

  const afterCreate = await fixture('crash-after');
  // First call creates Payments proof but controlled transaction failure prevents Booking bind.
  await pool.query(
    "CREATE TRIGGER booking_payments_fail_bind BEFORE INSERT ON booking_command_receipts FOR EACH ROW BEGIN IF NEW.operation_id = 'booking.payment.obligation.bind' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated crash after payments create'; END IF; END"
  );
  try {
    await assert.rejects(() =>
      bookingPayments.provisionAndBindObligation(afterCreate.itemIds[0])
    );
  } finally {
    await pool.query('DROP TRIGGER booking_payments_fail_bind');
  }
  assert.equal((await item(afterCreate.itemIds[0])).state, 'provisioning');
  await expire(afterCreate);
  assert.equal(
    (
      await afterProvisioningDeadline((repository) =>
        repository.provisionAndBindObligation(afterCreate.itemIds[0])
      )
    ).kind,
    'bound-expired'
  );
}

async function expiryAndPrivacyProof(): Promise<void> {
  const expired = await fixture('deadline');
  await expire(expired);
  const calls = providerCalls;
  assert.equal(
    (
      await afterProvisioningDeadline((repository) =>
        repository.provisionAndBindObligation(expired.itemIds[1])
      )
    ).kind,
    'replayed',
    'direct expiry is local replay'
  );
  assert.equal(providerCalls, calls, 'direct expiry has zero provider call');
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_obligations WHERE owner_reference = ?',
      [`booking:${expired.scheduleId}:1`]
    ),
    0
  );

  const privateFixture = await fixture('privacy');
  const fence = createBookingPaymentRepository(bookingDatabase, {
    obligationProvisioning: {
      ...countingProvider,
      async provisionObligation() {
        throw new Error('fence');
      }
    }
  });
  assert.equal(
    (await fence.provisionAndBindObligation(privateFixture.itemIds[0])).kind,
    'unavailable'
  );
  const privacy = createBookingPrivacyParticipant({
    database: bookingDatabase,
    legalHoldReasonCode: 'booking-retention-review',
    clock,
    idFactory: ids
  });
  const identity: DataSubjectIdentityResolution = {
    requestedSubjectId: privateFixture.partyId,
    canonicalSubjectId: privateFixture.partyId,
    memberSubjectIds: [privateFixture.partyId],
    familyCommitment: 'a'.repeat(64),
    canonicalState: 'active',
    canonicalVersion: 1,
    correlationId: 'privacy-provisioning'
  };
  const audit: DataSubjectRetentionAuditReferenceV2 = {
    surface: 'admin',
    actorId: 'booking-payments-runtime-admin',
    auditCorrelationId: 'privacy-provisioning-audit'
  };
  const request = {
    identityResolution: identity,
    requestId: 'privacy-while-provisioning'
  } as const;
  const pending = await privacy.restrict(request, audit);
  assert.equal(pending.outcome, 'pending');
  await expire(privateFixture);
  assert.equal(
    (
      await afterProvisioningDeadline((repository) =>
        repository.provisionAndBindObligation(privateFixture.itemIds[0])
      )
    ).kind,
    'expired-unprovisioned'
  );
  const sameRetry = await privacy.restrict(request, audit);
  const newRetry = await privacy.restrict(
    { ...request, requestId: 'privacy-after-terminal' },
    audit
  );
  assert.equal(
    sameRetry.completed,
    true,
    'same privacy request advances after provisioning terminalizes'
  );
  assert.equal(
    newRetry.completed,
    true,
    'new privacy request succeeds after terminal provisioning'
  );
  const callsAfterRestriction = providerCalls;
  assert.equal(
    (
      await bookingPayments.provisionAndBindObligation(
        privateFixture.itemIds[1]
      )
    ).kind,
    'replayed',
    'restriction leaves terminal durable retry local'
  );
  assert.equal(
    providerCalls,
    callsAfterRestriction,
    'restriction permits no new provider provisioning'
  );
  console.log(
    `Privacy same-request retry after terminal provisioning: ${sameRetry.outcome}/${sameRetry.completed ? 'completed' : 'not-completed'}`
  );
  const exportResult = await privacy.export(
    {
      identityResolution: { ...identity, canonicalState: 'restricted' },
      requestId: 'privacy-export',
      maxRecords: 500,
      maxBytes: 1_000_000
    },
    audit
  );
  assert.equal(exportResult.completed, true);
  assert.ok(
    exportResult.records.some(
      (record) => record.recordType === 'booking.payment-schedule-item'
    )
  );
  const paymentRecords = exportResult.records.filter((record) =>
    record.recordType.startsWith('booking.payment-')
  );
  assert.ok(
    paymentRecords.length > 0,
    'privacy export retains payment evidence'
  );
  const serialized = JSON.stringify(paymentRecords);
  assert.equal(
    serialized.includes('@example.invalid'),
    false,
    'privacy export excludes PII'
  );
  assert.equal(
    serialized.includes('providerAttemptReference'),
    false,
    'privacy export excludes provider payload'
  );
  for (const record of exportResult.records)
    assert.equal(isSafeBookingPrivacyExportRecord(record), true);
}

async function lateSettlementProof(): Promise<void> {
  const fixtureValue = await fixture('late-settlement');
  assert.equal(
    (await bookingPayments.provisionAndBindObligation(fixtureValue.itemIds[0]))
      .kind,
    'bound'
  );
  const reconciliation = await queueSettlementReconciliation(
    'late-settlement',
    fixtureValue.itemIds[0]
  );
  await expire(fixtureValue);
  const handlers = mergedHandlerRegistry();
  const reconciliationHandler = handlers[PAYMENTS_RECONCILIATION_DURABLE_KEY];
  assert.ok(
    reconciliationHandler,
    'merged registry must expose Payments reconciliation handler'
  );
  await isolateExpiredJobForRecovery(reconciliation.jobId);
  const reconciliationWorker = worker('late-reconciliation');
  const claimed = await reconciliationWorker.claim();
  assert.ok(claimed, 'late reconciliation job must be claimed');
  assert.equal(claimed.id, reconciliation.jobId);
  let renewalCount = 0;
  await reconciliationHandler({
    job: claimed,
    renewLease: async () => {
      renewalCount += 1;
      await reconciliationWorker.renewLease(claimed);
    }
  });
  assert.ok(
    renewalCount >= 3,
    'Payments reconciliation renews its lease before each durable side effect'
  );
  await assertReconciliationSettlement(
    'late settlement',
    fixtureValue,
    reconciliation,
    true
  );

  // The domain transactions above have committed, but completion is lost. A
  // stale-lease reclaim must replay both Payments and Booking exactly once.
  await pool.query(
    'UPDATE durable_outbox_jobs SET lease_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [reconciliation.jobId]
  );
  await isolateExpiredJobForRecovery(reconciliation.jobId);
  assert.equal(
    await reconciliationWorker.workOnce(),
    true,
    'late reconciliation lost-completion replay'
  );
  const [completedJob] = await rows<{
    readonly status: string;
    readonly attempts: number | string;
    readonly lease_owner: string | null;
    readonly lease_token: string | null;
    readonly lease_expires_at: Date | null;
  }>(
    'SELECT status, attempts, lease_owner, lease_token, lease_expires_at FROM durable_outbox_jobs WHERE id = ?',
    [reconciliation.jobId]
  );
  assert.ok(completedJob, 'late reconciliation durable completion row');
  assert.equal(completedJob.status, 'completed');
  assert.equal(Number(completedJob.attempts), 2);
  assert.equal(completedJob.lease_owner, null);
  assert.equal(completedJob.lease_token, null);
  assert.equal(completedJob.lease_expires_at, null);
  assert.equal(
    (
      await rows(
        'SELECT id FROM payments_provider_events WHERE provider_event_reference = ?',
        [reconciliation.payload.providerEventReference]
      )
    ).length,
    1,
    'late replay has one Payments provider event'
  );
  assert.equal(
    (
      await rows('SELECT id FROM payments_settlements WHERE attempt_id = ?', [
        reconciliation.attemptId
      ])
    ).length,
    1,
    'late replay has one Payments settlement'
  );
  assert.equal(
    (
      await rows(
        'SELECT id FROM booking_payment_settlement_receipts WHERE schedule_item_id = ?',
        [reconciliation.itemId]
      )
    ).length,
    1,
    'late replay has one Booking settlement receipt'
  );

  const duplicate = await combined.transaction((transaction) =>
    recordInboundEventInTransaction(
      transaction,
      {
        source: 'booking-payments-runtime-provider',
        externalEventId: 'late-settlement-external-event',
        eventType: 'provider.payment.result',
        payload: rawProviderPayload('late-settlement'),
        payloadClassification: 'restricted',
        retentionExpiresAt: reconciliation.retentionExpiresAt,
        work: reconciliation.plan
      },
      clock
    )
  );
  assert.equal(
    duplicate.duplicate,
    true,
    'late provider event exact replay is deduplicated'
  );
  assert.equal(duplicate.job, null);
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM durable_outbox_jobs WHERE deduplication_key = ?',
      [reconciliation.plan.deduplicationKey]
    ),
    1,
    'late duplicate has one durable job'
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM booking_payment_reconciliation_cases WHERE schedule_id = ?',
      [fixtureValue.scheduleId]
    ),
    1
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM booking_reservations WHERE payment_hold_id = ?',
      [fixtureValue.holdId]
    ),
    0
  );
}

async function reconciliationLeaseLossProof(): Promise<void> {
  const fixtureValue = await fixture('reconciliation-lease');
  for (const itemId of fixtureValue.itemIds) {
    assert.equal(
      (await bookingPayments.provisionAndBindObligation(itemId)).kind,
      'bound',
      `${itemId} must be bound before lease test`
    );
  }
  const reconciliation = await queueSettlementReconciliation(
    'reconciliation-lease',
    fixtureValue.itemIds[0]
  );
  const reconciliationHandler =
    mergedHandlerRegistry()[PAYMENTS_RECONCILIATION_DURABLE_KEY];
  assert.ok(
    reconciliationHandler,
    'merged registry must expose Payments reconciliation handler for lease test'
  );
  // A near-future sibling models MySQL rounding a newly queued timestamp up.
  // Isolation must defer it too, before it can win the later recovery claim.
  const nearFutureSibling = await jobFor(fixtureValue.itemIds[1]);
  await pool.query(
    'UPDATE durable_outbox_jobs SET available_at = UTC_TIMESTAMP(6) + INTERVAL 1 SECOND WHERE id = ?',
    [nearFutureSibling.id]
  );
  await isolateExpiredJobForRecovery(reconciliation.jobId);
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM durable_outbox_jobs WHERE id = ? AND available_at > UTC_TIMESTAMP(6) + INTERVAL 30 MINUTE',
      [nearFutureSibling.id]
    ),
    1,
    'recovery isolation also defers a near-future queued sibling'
  );
  const reconciliationWorker = worker('reconciliation-lease');
  const claimed = await reconciliationWorker.claim();
  assert.ok(claimed);
  assert.equal(claimed.id, reconciliation.jobId);

  // This is the documented lease-loss harness: expire only the claimed lease
  // before the handler's first renewal. No Payments or Booking state may move.
  await pool.query(
    'UPDATE durable_outbox_jobs SET lease_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [reconciliation.jobId]
  );
  await assert.rejects(
    () =>
      reconciliationHandler({
        job: claimed,
        renewLease: () => reconciliationWorker.renewLease(claimed)
      }),
    (error: unknown) =>
      error instanceof Error && error.name === 'DurableWorkLeaseLostError',
    'expired reconciliation lease fails closed before Payments mutation'
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_provider_events WHERE provider_event_reference = ?',
      [reconciliation.payload.providerEventReference]
    ),
    0
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [reconciliation.attemptId]
    ),
    0
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM booking_payment_settlement_receipts WHERE schedule_item_id = ?',
      [reconciliation.itemId]
    ),
    0
  );
  assert.equal(
    (
      await rows<{ readonly status: string }>(
        'SELECT status FROM durable_outbox_jobs WHERE id = ?',
        [reconciliation.jobId]
      )
    )[0]?.status,
    'processing'
  );
  assert.equal(
    (
      await rows<{ readonly status: string }>(
        'SELECT status FROM durable_inbox_receipts WHERE id = ?',
        [reconciliation.receiptId]
      )
    )[0]?.status,
    'accepted'
  );

  await isolateExpiredJobForRecovery(reconciliation.jobId);
  assert.equal(
    await reconciliationWorker.workOnce(),
    true,
    'lease-loss job is safely reclaimed and drained'
  );
  const recoveredJob = (
    await rows(
      'SELECT status, attempts, last_error_code FROM durable_outbox_jobs WHERE id = ?',
      [reconciliation.jobId]
    )
  )[0];
  assert.deepEqual(
    recoveredJob,
    { status: 'completed', attempts: 2, last_error_code: null },
    'the isolated reconciliation lease-loss target must complete'
  );
  await assertReconciliationSettlement(
    'reconciliation lease',
    fixtureValue,
    reconciliation,
    false
  );
  assert.equal(
    await scalar(
      "SELECT COUNT(*) AS count FROM durable_outbox_jobs WHERE id = ? AND status = 'completed' AND attempts = 2",
      [reconciliation.jobId]
    ),
    1
  );
  assert.equal(
    await scalar(
      "SELECT COUNT(*) AS count FROM durable_inbox_receipts WHERE id = ? AND status = 'processed'",
      [reconciliation.receiptId]
    ),
    1
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM booking_reservations WHERE payment_hold_id = ?',
      [fixtureValue.holdId]
    ),
    1,
    'reclaimed settlement confirms Booking reservation'
  );
}

async function stripeReconciliationForProof(
  value: StripeRuntimeCase,
  proof: { readonly id: string; readonly kind: string }
): Promise<ReconciliationJobFixture> {
  const [receipt] = await rows<{ readonly external_event_id: string }>(
    'SELECT external_event_id FROM durable_inbox_receipts WHERE id = ?',
    [proof.id]
  );
  assert.ok(receipt, 'Stripe webhook receipt exists');
  const [job] = await rows<{
    readonly id: string;
    readonly payload: string | object;
    readonly correlation_id: string;
    readonly retention_expires_at: Date;
  }>(
    'SELECT id, payload, correlation_id, retention_expires_at FROM durable_outbox_jobs WHERE inbox_receipt_id = ?',
    [proof.id]
  );
  assert.ok(job, 'Stripe webhook reconciliation job exists');
  const payload = (
    typeof job.payload === 'string' ? JSON.parse(job.payload) : job.payload
  ) as PaymentsReconciliationDeliveryPayload;
  assert.equal(payload.providerKey, 'stripe');
  assert.equal(payload.providerAttemptReference, value.sessionId);
  assert.equal(payload.providerEventReference, receipt.external_event_id);
  return {
    itemId: value.itemId,
    attemptId: value.attemptId,
    providerKey: payload.providerKey,
    providerAttemptReference: payload.providerAttemptReference,
    payload,
    plan: planPaymentsReconciliationDelivery({
      payload,
      correlationId: job.correlation_id,
      retentionExpiresAt: new Date(Date.now() + 86_400_000)
    }),
    jobId: job.id,
    receiptId: proof.id,
    retentionExpiresAt: new Date(job.retention_expires_at)
  };
}

async function processStripeWebhookJob(
  value: StripeRuntimeCase,
  proof: { readonly id: string; readonly kind: string },
  prefix: string,
  expectedOwner: string = PAYMENTS_RECONCILIATION_DURABLE_KEY
): Promise<{
  readonly reconciliation: ReconciliationJobFixture;
  readonly correlationId: string;
}> {
  const reconciliation = await stripeReconciliationForProof(value, proof);
  await isolateExpiredJobForRecovery(reconciliation.jobId);
  const jobWorker = worker(`stripe-${prefix}`);
  const claimed = await jobWorker.claim();
  assert.ok(claimed, `${prefix} webhook job claim`);
  assert.equal(
    claimed.id,
    reconciliation.jobId,
    `${prefix} claims its webhook job`
  );
  assert.equal(claimed.status, 'processing');
  const correlationId = String(claimed.correlationId);
  assert.equal(
    await stripeDurableHandoffVerifier({
      proof,
      protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      correlationId
    }),
    true,
    `${prefix} processing proof`
  );
  const handler = mergedHandlerRegistry()[expectedOwner];
  assert.ok(handler, `${prefix} handler is registered`);
  await handler({
    job: claimed,
    renewLease: () => jobWorker.renewLease(claimed)
  });
  // The domain transaction is committed, but the worker completion response is
  // lost. A stale-lease reclaim must replay the exact provider and Booking
  // evidence without creating a second settlement.
  await pool.query(
    'UPDATE durable_outbox_jobs SET lease_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [reconciliation.jobId]
  );
  await isolateExpiredJobForRecovery(reconciliation.jobId);
  assert.equal(
    await jobWorker.workOnce(),
    true,
    `${prefix} lost-completion replay`
  );
  assert.equal(
    await stripeDurableHandoffVerifier({
      proof,
      protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      correlationId
    }),
    true,
    `${prefix} completed proof`
  );
  return { reconciliation, correlationId };
}

async function stripeSessionClosureRuntimeProof(): Promise<void> {
  const value = await stripeCase('session-closure-lost-response');
  const state: StripeRuntimeState = {
    eventType: 'checkout.session.expired',
    sessionStatus: 'open',
    paymentStatus: 'unpaid',
    paymentIntentStatus: 'requires_payment_method',
    amountMinor: value.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const stripe = deterministicStripeRetrieval(value, state);
  let expireCalls = 0;
  const expire: NonNullable<
    StripeCheckoutClient['checkout']['sessions']['expire']
  > = async (id, params, options) => {
    assert.equal(id, value.sessionId);
    assert.deepEqual(params, {});
    assert.ok(options.idempotencyKey.length <= 255);
    expireCalls += 1;
    state.sessionStatus = 'expired';
    state.paymentIntentStatus = 'canceled';
    throw new Error('synthetic response lost after provider expiry');
  };
  const client = {
    ...stripe,
    checkout: { sessions: { ...stripe.checkout.sessions, expire } }
  };
  const createClosure = () =>
    createStripeCheckoutSessionClosureTestProvider({
      stripe: client,
      payments: paymentsRepository,
      mode: 'test',
      apiVersion: STRIPE_API_VERSION
    });
  const input = {
    attemptId: value.attemptId,
    obligationId: value.obligationId,
    providerAttemptReference: value.sessionId,
    idempotencyKey: 'session-closure-runtime-request',
    correlationId: value.correlationId
  };
  const beforeObligation = await paymentsRepository.findObligation(
    value.obligationId
  );
  assert.ok(beforeObligation);
  const beforeAttempt = await rows(
    'SELECT * FROM payments_collection_attempts WHERE id = ?',
    [value.attemptId]
  );
  const closed = await createClosure().closeSession(input);
  assert.equal(
    closed.ok,
    true,
    'fresh retrieval recovers a lost expiry response'
  );
  if (closed.ok) assert.equal(closed.outcome, 'closed');
  assert.equal(expireCalls, 1);
  assert.deepEqual(
    await createClosure().closeSession(input),
    closed,
    'a restarted adapter re-observes closure without another mutation'
  );
  assert.equal(expireCalls, 1);
  assert.deepEqual(
    await paymentsRepository.findObligation(value.obligationId),
    beforeObligation
  );
  assert.deepEqual(
    await rows('SELECT * FROM payments_collection_attempts WHERE id = ?', [
      value.attemptId
    ]),
    beforeAttempt
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_provider_events WHERE provider_event_reference = ?',
      [value.eventId]
    ),
    0
  );
  const cancelInput = {
    obligationId: value.obligationId,
    ownerReference: beforeObligation.ownerReference,
    lockVersion: beforeObligation.lockVersion,
    requestId: 'session-closure-runtime-cancel',
    correlationId: value.correlationId
  };
  const premature = await paymentsService.cancelObligation(
    cancelInput,
    systemActor
  );
  assert.equal(
    premature.ok,
    false,
    'provider observation does not authorize ledger cancellation'
  );
  if (!premature.ok) assert.equal(premature.code, 'conflict');
  const ingress = await invokeSignedStripeWebhook(value, state);
  assert.equal(ingress.response.status, 200);
  assert.ok(ingress.received);
  await processStripeWebhookJob(
    value,
    ingress.received.proof,
    'session-closure-runtime'
  );
  const afterReconciliation = await paymentsRepository.findObligation(
    value.obligationId
  );
  assert.ok(afterReconciliation);
  requireOk(
    await paymentsService.cancelObligation(
      { ...cancelInput, lockVersion: afterReconciliation.lockVersion },
      systemActor
    ),
    'verified reconciliation permits obligation cancellation'
  );
  assert.equal(
    (await item(value.itemId)).state,
    'bound',
    'provider closure never releases Booking availability'
  );
}

async function stripeJoinedRuntimeProof(): Promise<void> {
  const expiry = await stripeCase('expiry-cancellation-proof');
  const expiryCreated = Math.floor(Date.now() / 1_000);
  const expiryState: StripeRuntimeState = {
    eventType: 'checkout.session.expired',
    sessionStatus: 'expired',
    paymentStatus: 'unpaid',
    paymentIntentStatus: 'requires_capture',
    amountMinor: expiry.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const beforeObligation = await paymentsRepository.findObligation(
    expiry.obligationId
  );
  assert.ok(beforeObligation, 'expiry fixture obligation exists');
  const beforeAttempt = await rows(
    'SELECT * FROM payments_collection_attempts WHERE id = ?',
    [expiry.attemptId]
  );
  const premature = await invokeSignedStripeWebhook(
    expiry,
    expiryState,
    expiry.eventId,
    expiryState.eventType,
    expiryCreated
  );
  assert.equal(
    premature.response.status,
    503,
    'capturable expiry remains retryable uncertainty'
  );
  assert.equal(premature.transient, true);
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM durable_inbox_receipts WHERE external_event_id = ?',
      [expiry.eventId]
    ),
    0,
    'capturable expiry creates no durable receipt'
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_provider_events WHERE provider_event_reference = ?',
      [expiry.eventId]
    ),
    0,
    'capturable expiry creates no reconciliation event'
  );
  assert.deepEqual(
    await rows('SELECT * FROM payments_collection_attempts WHERE id = ?', [
      expiry.attemptId
    ]),
    beforeAttempt,
    'unresolved evidence does not terminalize attempt'
  );
  assert.deepEqual(
    await paymentsRepository.findObligation(expiry.obligationId),
    beforeObligation,
    'unresolved evidence preserves obligation'
  );
  const cancellationInput = {
    obligationId: expiry.obligationId,
    ownerReference: beforeObligation.ownerReference,
    lockVersion: beforeObligation.lockVersion,
    requestId: 'expiry-proof-obligation-cancel',
    correlationId: expiry.correlationId
  };
  const blocked = await paymentsService.cancelObligation(
    cancellationInput,
    systemActor
  );
  assert.equal(
    blocked.ok,
    false,
    'unresolved attempt still blocks obligation cancellation'
  );
  if (!blocked.ok) assert.equal(blocked.code, 'conflict');
  expiryState.paymentIntentStatus = 'canceled';
  const stopped = await invokeSignedStripeWebhook(
    expiry,
    expiryState,
    expiry.eventId,
    expiryState.eventType,
    expiryCreated
  );
  assert.equal(
    stopped.response.status,
    200,
    'same signed event retries after terminal provider evidence'
  );
  assert.ok(stopped.received, 'terminal provider evidence is durably accepted');
  await processStripeWebhookJob(
    expiry,
    stopped.received.proof,
    'expiry-cancel'
  );
  const [resolvedAttempt] = await rows<{ readonly state: string }>(
    'SELECT state FROM payments_collection_attempts WHERE id = ?',
    [expiry.attemptId]
  );
  assert.equal(resolvedAttempt?.state, 'failed');
  const afterFailure = await paymentsRepository.findObligation(
    expiry.obligationId
  );
  assert.ok(afterFailure);
  const cancelled = await paymentsService.cancelObligation(
    { ...cancellationInput, lockVersion: afterFailure.lockVersion },
    systemActor
  );
  requireOk(
    cancelled,
    'resolved provider failure permits obligation cancellation'
  );
  assert.equal(cancelled.data.obligation.state, 'cancelled');
  const replay = await invokeSignedStripeWebhook(
    expiry,
    expiryState,
    expiry.eventId,
    expiryState.eventType,
    expiryCreated
  );
  assert.equal(
    replay.replayed,
    true,
    'terminal expiry event receives exact replay'
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM durable_inbox_receipts WHERE external_event_id = ?',
      [expiry.eventId]
    ),
    1
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [expiry.attemptId]
    ),
    0
  );
  assert.equal(
    (await item(expiry.itemId)).state,
    'bound',
    'obligation cancellation does not release Booking state'
  );

  const settled = await stripeCase('joined-settled');
  const settledCreated = Math.floor(Date.now() / 1_000);
  const settledState: StripeRuntimeState = {
    eventType: 'checkout.session.completed',
    sessionStatus: 'complete',
    paymentStatus: 'paid',
    paymentIntentStatus: 'succeeded',
    amountMinor: settled.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const settledIngress = await invokeSignedStripeWebhook(
    settled,
    settledState,
    settled.eventId,
    settledState.eventType,
    settledCreated,
    true
  );
  assert.equal(settledIngress.replayed, false);
  assert.equal(settledIngress.transient, false);
  assert.equal(
    settledIngress.response.status,
    503,
    'lost settled webhook response is not acknowledged by the harness'
  );
  assert.equal(
    settledState.retrieveSessionCalls,
    1,
    'settled webhook uses one deterministic session retrieval'
  );
  assert.equal(
    settledState.retrievePaymentIntentCalls,
    1,
    'settled webhook uses one deterministic PaymentIntent retrieval'
  );
  assert.ok(
    settledIngress.received?.proof.kind === STRIPE_WEBHOOK_DURABLE_PROOF_KIND
  );
  const settledProof = settledIngress.received!.proof;
  const settledIdentity = stripeVerifiedWebhookIdentity(
    settledIngress.verification
  );
  assert.ok(settledIdentity, 'settled webhook identity for claim recovery');
  const settledPartitionHash = publicProtocolKeyedProtector.digest(
    'stripe:webhook',
    'public-protocol.partition'
  );
  const settledKeyHash = publicProtocolKeyedProtector.digest(
    settledIdentity.idempotencyKey,
    'public-protocol.idempotency-key'
  );
  const [claimedBeforeReplay] = await rows<{
    readonly id: string;
    readonly status: string;
    readonly received_at: Date;
    readonly correlation_id: string;
    readonly claim_token_hash: string;
  }>(
    'SELECT id, status, received_at, correlation_id, claim_token_hash FROM public_protocol_idempotency_claims WHERE protocol_id = ? AND partition_hash = ? AND key_hash = ?',
    [STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID, settledPartitionHash, settledKeyHash]
  );
  assert.ok(claimedBeforeReplay);
  assert.equal(
    claimedBeforeReplay.status,
    'claimed',
    'lost response leaves a recoverable claimed public request'
  );
  // Age the complete claim window while preserving every catalogue CHECK:
  // received_at <= claimed_at < expires_at, with expiry already in the past.
  // The recovery assertion below then proves that first-received identity is
  // retained instead of silently replacing it with the retry instant.
  await pool.query(
    `UPDATE public_protocol_idempotency_claims
    SET received_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND,
        claimed_at = UTC_TIMESTAMP(6) - INTERVAL 2 SECOND,
        expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND
    WHERE id = ?`,
    [claimedBeforeReplay.id]
  );
  const [agedClaim] = await rows<{ readonly received_at: Date }>(
    'SELECT received_at FROM public_protocol_idempotency_claims WHERE id = ?',
    [claimedBeforeReplay.id]
  );
  assert.ok(
    agedClaim,
    'lost-response claim remains present after valid ageing'
  );
  const settledRecovery = await invokeSignedStripeWebhook(
    settled,
    settledState,
    settled.eventId,
    settledState.eventType,
    settledCreated
  );
  assert.equal(
    settledRecovery.replayed,
    false,
    'expired claimed response is recovered, not treated as a completed replay'
  );
  assert.equal(
    settledRecovery.response.status,
    200,
    'settled webhook response is recovered'
  );
  assert.deepEqual(await responseJson(settledRecovery.response), {
    result: { code: 'webhook_received' }
  });
  const [claimedAfterRecovery] = await rows<{
    readonly status: string;
    readonly received_at: Date;
    readonly correlation_id: string;
    readonly claim_token_hash: string;
  }>(
    'SELECT status, received_at, correlation_id, claim_token_hash FROM public_protocol_idempotency_claims WHERE id = ?',
    [claimedBeforeReplay.id]
  );
  assert.ok(claimedAfterRecovery);
  assert.equal(claimedAfterRecovery.status, 'completed');
  assert.equal(
    new Date(claimedAfterRecovery.received_at).getTime(),
    new Date(agedClaim.received_at).getTime(),
    'lost-response recovery preserves first received time'
  );
  assert.equal(
    claimedAfterRecovery.correlation_id,
    claimedBeforeReplay.correlation_id,
    'lost-response recovery preserves correlation identity'
  );
  assert.notEqual(
    claimedAfterRecovery.claim_token_hash,
    claimedBeforeReplay.claim_token_hash,
    'lost-response recovery rotates the claim token fence'
  );
  const [queued] = await rows<{
    readonly status: string;
    readonly payload_classification: string;
  }>(
    'SELECT status, payload_classification FROM durable_outbox_jobs WHERE inbox_receipt_id = ?',
    [settledProof.id]
  );
  assert.deepEqual(
    queued,
    { status: 'queued', payload_classification: 'restricted' },
    'settled proof starts queued'
  );
  const queuedReconciliation = await stripeReconciliationForProof(
    settled,
    settledProof
  );
  const queuedJob = await stripeDurableHandoffVerifier({
    proof: settledProof,
    protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
    correlationId: String(
      (
        await rows<{ readonly correlation_id: string }>(
          'SELECT correlation_id FROM durable_outbox_jobs WHERE id = ?',
          [queuedReconciliation.jobId]
        )
      )[0]?.correlation_id
    )
  });
  assert.equal(queuedJob, true, 'settled queued handoff proof');
  const processedSettled = await processStripeWebhookJob(
    settled,
    settledProof,
    'joined-settled'
  );
  await assertReconciliationSettlement(
    'signed Stripe settled',
    settled.fixtureValue,
    processedSettled.reconciliation,
    false
  );
  await assertWebhookStorageRedacted(settledIngress.raw);

  // Once the recovered claim is completed, an exact duplicate receives the
  // fixed stored response without re-running Stripe retrieval or durable work.
  const retrievalCallsBeforeCompletedReplay = settledState.retrieveSessionCalls;
  const paymentIntentCallsBeforeCompletedReplay =
    settledState.retrievePaymentIntentCalls;
  const settledReplay = await invokeSignedStripeWebhook(
    settled,
    settledState,
    settled.eventId,
    settledState.eventType,
    settledCreated
  );
  assert.equal(
    settledReplay.replayed,
    true,
    'exact Stripe event is a public-protocol replay'
  );
  assert.equal(settledReplay.response.status, 200);
  assert.deepEqual(await responseJson(settledReplay.response), {
    result: { code: 'webhook_received' }
  });
  assert.equal(
    settledState.retrieveSessionCalls,
    retrievalCallsBeforeCompletedReplay,
    'completed public replay does not retrieve Stripe again'
  );
  assert.equal(
    settledState.retrievePaymentIntentCalls,
    paymentIntentCallsBeforeCompletedReplay,
    'completed public replay does not retrieve the PaymentIntent again'
  );

  const deferred = await stripeCase('completed-processing');
  const deferredState: StripeRuntimeState = {
    eventType: 'checkout.session.completed',
    sessionStatus: 'complete',
    paymentStatus: 'paid',
    paymentIntentStatus: 'processing',
    amountMinor: deferred.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const deferredIngress = await invokeSignedStripeWebhook(
    deferred,
    deferredState
  );
  assert.equal(
    deferredIngress.response.status,
    200,
    'completed+processing webhook is durably deferred'
  );
  assert.ok(
    deferredIngress.received?.proof.kind === STRIPE_WEBHOOK_DURABLE_PROOF_KIND
  );
  const deferredProof = deferredIngress.received!.proof;
  const deferredRow = await stripeReconciliationForProof(
    deferred,
    deferredProof
  ).catch(() => null);
  assert.equal(
    deferredRow,
    null,
    'deferred processing does not queue Payments reconciliation'
  );
  const [deferredJob] = await rows<{
    readonly id: string;
    readonly owner: string;
    readonly topic: string;
    readonly status: string;
    readonly payload: string | object;
  }>(
    'SELECT id, owner, topic, status, payload FROM durable_outbox_jobs WHERE inbox_receipt_id = ?',
    [deferredProof.id]
  );
  assert.ok(deferredJob);
  assert.equal(
    `${deferredJob.owner}:${deferredJob.topic}`,
    STRIPE_DEFERRED_CHECKOUT_DURABLE_KEY
  );
  assert.equal(
    deferredJob.status,
    'queued',
    'deferred processing starts queued'
  );
  const deferredCorrelation = String(
    (
      await rows<{ readonly correlation_id: string }>(
        'SELECT correlation_id FROM durable_outbox_jobs WHERE id = ?',
        [deferredJob.id]
      )
    )[0]?.correlation_id
  );
  assert.equal(
    await stripeDurableHandoffVerifier({
      proof: deferredProof,
      protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      correlationId: deferredCorrelation
    }),
    true,
    'deferred queued proof'
  );
  await isolateExpiredJobForRecovery(deferredJob.id);
  const deferredWorker = worker('stripe-deferred');
  const deferredClaim = await deferredWorker.claim();
  assert.ok(deferredClaim);
  assert.equal(deferredClaim.id, deferredJob.id);
  assert.equal(
    await stripeDurableHandoffVerifier({
      proof: deferredProof,
      protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      correlationId: deferredCorrelation
    }),
    true,
    'deferred processing proof'
  );
  const deferredHandler =
    mergedHandlerRegistry()[STRIPE_DEFERRED_CHECKOUT_DURABLE_KEY];
  assert.ok(deferredHandler);
  await deferredHandler({
    job: deferredClaim,
    renewLease: () => deferredWorker.renewLease(deferredClaim)
  });
  await pool.query(
    'UPDATE durable_outbox_jobs SET lease_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [deferredJob.id]
  );
  await isolateExpiredJobForRecovery(deferredJob.id);
  assert.equal(
    await deferredWorker.workOnce(),
    true,
    'deferred lost-completion replay'
  );
  assert.equal(
    await stripeDurableHandoffVerifier({
      proof: deferredProof,
      protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      correlationId: deferredCorrelation
    }),
    true,
    'deferred completed proof'
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_provider_events WHERE provider_event_reference = ?',
      [deferred.eventId]
    ),
    0,
    'deferred observation does not reconcile early'
  );
  await assertWebhookStorageRedacted(deferredIngress.raw);

  const asyncRetry = await stripeCase('async-success-retry');
  const asyncCreated = Math.floor(Date.now() / 1_000);
  const asyncState: StripeRuntimeState = {
    eventType: 'checkout.session.async_payment_succeeded',
    sessionStatus: 'complete',
    paymentStatus: 'paid',
    paymentIntentStatus: 'processing',
    amountMinor: asyncRetry.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const asyncUnavailable = await invokeSignedStripeWebhook(
    asyncRetry,
    asyncState,
    asyncRetry.eventId,
    asyncState.eventType,
    asyncCreated
  );
  assert.equal(
    asyncUnavailable.transient,
    true,
    'async success while PaymentIntent is processing is retryable'
  );
  assert.equal(asyncUnavailable.response.status, 503);
  assert.deepEqual(await responseJson(asyncUnavailable.response), {
    error: {
      code: 'request_rejected',
      message: 'Request could not be processed.'
    }
  });
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM durable_inbox_receipts WHERE external_event_id = ?',
      [asyncRetry.eventId]
    ),
    0,
    'retryable async ingress does not accept a durable event early'
  );
  asyncState.paymentIntentStatus = 'succeeded';
  const asyncSuccess = await invokeSignedStripeWebhook(
    asyncRetry,
    asyncState,
    asyncRetry.eventId,
    asyncState.eventType,
    asyncCreated
  );
  assert.equal(
    asyncSuccess.response.status,
    200,
    'async success retry is accepted'
  );
  const asyncProcessed = await processStripeWebhookJob(
    asyncRetry,
    asyncSuccess.received!.proof,
    'async-success'
  );
  await assertReconciliationSettlement(
    'signed async success',
    asyncRetry.fixtureValue,
    asyncProcessed.reconciliation,
    false
  );
  const asyncReplay = await invokeSignedStripeWebhook(
    asyncRetry,
    asyncState,
    asyncRetry.eventId,
    asyncState.eventType,
    asyncCreated
  );
  assert.equal(
    asyncReplay.replayed,
    true,
    'async success receives exact completed replay'
  );

  const missingAttach = await stripeCase('missing-local-attach', {
    attachProviderAttemptReference: false
  });
  const missingCreated = Math.floor(Date.now() / 1_000);
  const missingState: StripeRuntimeState = {
    eventType: 'checkout.session.completed',
    sessionStatus: 'complete',
    paymentStatus: 'paid',
    paymentIntentStatus: 'succeeded',
    amountMinor: missingAttach.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const missingFirst = await invokeSignedStripeWebhook(
    missingAttach,
    missingState,
    missingAttach.eventId,
    missingState.eventType,
    missingCreated
  );
  assert.equal(
    missingFirst.transient,
    true,
    'missing local attach is retryable'
  );
  const attached = await paymentsService.attachProviderAttemptReference(
    {
      attemptId: missingAttach.attemptId,
      providerKey: 'stripe',
      providerAttemptReference: missingAttach.sessionId,
      requestId: 'missing-local-attach-provider-attach',
      correlationId: missingAttach.correlationId
    },
    systemActor
  );
  requireOk(attached, 'missing local attach recovery');
  const missingSuccess = await invokeSignedStripeWebhook(
    missingAttach,
    missingState,
    missingAttach.eventId,
    missingState.eventType,
    missingCreated
  );
  assert.equal(
    missingSuccess.response.status,
    200,
    'missing local attach retry succeeds'
  );
  const missingProcessed = await processStripeWebhookJob(
    missingAttach,
    missingSuccess.received!.proof,
    'missing-attach'
  );
  await assertReconciliationSettlement(
    'signed missing attach',
    missingAttach.fixtureValue,
    missingProcessed.reconciliation,
    false
  );

  const mismatch = await stripeCase('provider-evidence-mismatch');
  const mismatchCreated = Math.floor(Date.now() / 1_000);
  const mismatchState: StripeRuntimeState = {
    eventType: 'checkout.session.completed',
    sessionStatus: 'complete',
    paymentStatus: 'paid',
    paymentIntentStatus: 'succeeded',
    amountMinor: mismatch.amountMinor + 1,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const mismatchResult = await invokeSignedStripeWebhook(
    mismatch,
    mismatchState,
    mismatch.eventId,
    mismatchState.eventType,
    mismatchCreated
  );
  assert.equal(
    mismatchResult.response.status,
    400,
    'provider evidence mismatch is terminal'
  );
  assert.deepEqual(await responseJson(mismatchResult.response), {
    error: {
      code: 'request_rejected',
      message: 'Request could not be processed.'
    }
  });
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM durable_inbox_receipts WHERE external_event_id = ?',
      [mismatch.eventId]
    ),
    0,
    'mismatch never enters durable work'
  );
  const mismatchReplay = await invokeSignedStripeWebhook(
    mismatch,
    mismatchState,
    mismatch.eventId,
    mismatchState.eventType,
    mismatchCreated
  );
  assert.equal(
    mismatchReplay.replayed,
    true,
    'terminal mismatch response is replayable'
  );

  const changedCreated = mismatchCreated + 1;
  const changedPayload = await invokeSignedStripeWebhook(
    mismatch,
    mismatchState,
    mismatch.eventId,
    mismatchState.eventType,
    changedCreated
  );
  assert.equal(
    changedPayload.replayed,
    false,
    'changed payload is not an exact replay'
  );
  assert.equal(
    changedPayload.response.status,
    409,
    'changed payload same event conflicts'
  );
  assert.deepEqual(await responseJson(changedPayload.response), {
    error: {
      code: 'request_rejected',
      message: 'Request could not be processed.'
    }
  });

  const outOfOrder = await stripeCase('out-of-order-terminal');
  const outOfOrderState: StripeRuntimeState = {
    eventType: 'checkout.session.async_payment_failed',
    sessionStatus: 'complete',
    paymentStatus: 'unpaid',
    paymentIntentStatus: 'requires_payment_method',
    amountMinor: outOfOrder.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const failedIngress = await invokeSignedStripeWebhook(
    outOfOrder,
    outOfOrderState
  );
  const failedProcessed = await processStripeWebhookJob(
    outOfOrder,
    failedIngress.received!.proof,
    'out-of-order-failed'
  );
  assert.equal(
    (await item(outOfOrder.itemId)).state,
    'bound',
    'failed terminal event leaves Booking payment item bound'
  );
  outOfOrderState.eventType = 'checkout.session.async_payment_succeeded';
  outOfOrderState.paymentStatus = 'paid';
  outOfOrderState.paymentIntentStatus = 'succeeded';
  const succeededAfterFailed = await invokeSignedStripeWebhook(
    outOfOrder,
    outOfOrderState,
    'evt_test_out-of-order-settled'
  );
  const succeededAfterFailedProcessed = await processStripeWebhookJob(
    outOfOrder,
    succeededAfterFailed.received!.proof,
    'out-of-order-settled'
  );
  assert.equal(
    (await item(outOfOrder.itemId)).state,
    'bound',
    'out-of-order success cannot settle a failed attempt'
  );
  const [rejectedEvent] = await rows<{
    readonly state: string;
    readonly rejection_code: string | null;
  }>(
    'SELECT state, rejection_code FROM payments_provider_events WHERE provider_event_reference = ?',
    ['evt_test_out-of-order-settled']
  );
  assert.deepEqual(rejectedEvent, {
    state: 'rejected',
    rejection_code: 'expired-domain-condition'
  });
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [outOfOrder.attemptId]
    ),
    0,
    'out-of-order terminal events create no settlement'
  );
  void failedProcessed;
  void succeededAfterFailedProcessed;

  // The reverse ordering is equally important: once a settled attempt has
  // produced its Payments/Booking evidence, a later provider failure cannot
  // rewind that first terminal outcome.
  const settledFirst = await stripeCase('out-of-order-settled-first');
  const settledFirstState: StripeRuntimeState = {
    eventType: 'checkout.session.completed',
    sessionStatus: 'complete',
    paymentStatus: 'paid',
    paymentIntentStatus: 'succeeded',
    amountMinor: settledFirst.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const settledFirstIngress = await invokeSignedStripeWebhook(
    settledFirst,
    settledFirstState
  );
  const settledFirstProcessed = await processStripeWebhookJob(
    settledFirst,
    settledFirstIngress.received!.proof,
    'out-of-order-settled-first'
  );
  await assertReconciliationSettlement(
    'signed settled-first ordering',
    settledFirst.fixtureValue,
    settledFirstProcessed.reconciliation,
    false
  );
  settledFirstState.eventType = 'checkout.session.async_payment_failed';
  settledFirstState.paymentStatus = 'unpaid';
  settledFirstState.paymentIntentStatus = 'requires_payment_method';
  const failedAfterSettledEventId =
    'evt_test_out-of-order-settled-first-failed';
  const failedAfterSettled = await invokeSignedStripeWebhook(
    settledFirst,
    settledFirstState,
    failedAfterSettledEventId
  );
  assert.equal(
    failedAfterSettled.response.status,
    200,
    'failure after settled is durably accepted for ordering proof'
  );
  const failedAfterSettledProcessed = await processStripeWebhookJob(
    settledFirst,
    failedAfterSettled.received!.proof,
    'out-of-order-failed-after-settled'
  );
  assert.equal(
    (await item(settledFirst.itemId)).state,
    'settled',
    'later failure cannot rewind settled Booking item'
  );
  const [rejectedAfterSettled] = await rows<{
    readonly state: string;
    readonly rejection_code: string | null;
  }>(
    'SELECT state, rejection_code FROM payments_provider_events WHERE provider_event_reference = ?',
    [failedAfterSettledEventId]
  );
  assert.deepEqual(rejectedAfterSettled, {
    state: 'rejected',
    rejection_code: 'expired-domain-condition'
  });
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_settlements WHERE attempt_id = ?',
      [settledFirst.attemptId]
    ),
    1,
    'settled-first ordering keeps one settlement'
  );
  void failedAfterSettledProcessed;

  const late = await stripeCase('signed-late-settlement');
  const lateState: StripeRuntimeState = {
    eventType: 'checkout.session.completed',
    sessionStatus: 'complete',
    paymentStatus: 'paid',
    paymentIntentStatus: 'succeeded',
    amountMinor: late.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const lateIngress = await invokeSignedStripeWebhook(late, lateState);
  await expire(late.fixtureValue);
  const lateProcessed = await processStripeWebhookJob(
    late,
    lateIngress.received!.proof,
    'signed-late-settlement'
  );
  await assertReconciliationSettlement(
    'signed late settlement',
    late.fixtureValue,
    lateProcessed.reconciliation,
    true
  );

  const lease = await stripeCase('signed-lease-fence');
  const leaseState: StripeRuntimeState = {
    eventType: 'checkout.session.completed',
    sessionStatus: 'complete',
    paymentStatus: 'paid',
    paymentIntentStatus: 'succeeded',
    amountMinor: lease.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const leaseIngress = await invokeSignedStripeWebhook(lease, leaseState);
  const leaseProof = leaseIngress.received!.proof;
  const leaseReconciliation = await stripeReconciliationForProof(
    lease,
    leaseProof
  );
  await isolateExpiredJobForRecovery(leaseReconciliation.jobId);
  const leaseWorker = worker('stripe-lease-fence');
  const leaseClaim = await leaseWorker.claim();
  assert.ok(leaseClaim);
  await pool.query(
    'UPDATE durable_outbox_jobs SET lease_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [leaseReconciliation.jobId]
  );
  const leaseHandler =
    mergedHandlerRegistry()[PAYMENTS_RECONCILIATION_DURABLE_KEY];
  assert.ok(leaseHandler);
  await assert.rejects(
    () =>
      leaseHandler({
        job: leaseClaim,
        renewLease: () => leaseWorker.renewLease(leaseClaim)
      }),
    (error: unknown) =>
      error instanceof Error && error.name === 'DurableWorkLeaseLostError',
    'signed Stripe lease loss fails closed before Payments/Booking mutation'
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM payments_provider_events WHERE provider_event_reference = ?',
      [lease.eventId]
    ),
    0
  );
  assert.equal(
    await scalar(
      'SELECT COUNT(*) AS count FROM booking_payment_settlement_receipts WHERE schedule_item_id = ?',
      [lease.itemId]
    ),
    0
  );
  await isolateExpiredJobForRecovery(leaseReconciliation.jobId);
  assert.equal(
    await leaseWorker.workOnce(),
    true,
    'signed Stripe lease is safely reclaimed'
  );
  await assertReconciliationSettlement(
    'signed lease recovery',
    lease.fixtureValue,
    leaseReconciliation,
    false
  );

  const retention = await stripeCase('signed-retention-fence');
  const retentionState: StripeRuntimeState = {
    eventType: 'checkout.session.completed',
    sessionStatus: 'complete',
    paymentStatus: 'paid',
    paymentIntentStatus: 'succeeded',
    amountMinor: retention.amountMinor,
    retrieveSessionCalls: 0,
    retrievePaymentIntentCalls: 0
  };
  const retentionIngress = await invokeSignedStripeWebhook(
    retention,
    retentionState
  );
  const retentionProof = retentionIngress.received!.proof;
  const retentionJob = await stripeReconciliationForProof(
    retention,
    retentionProof
  );
  const beforeRetention = await rows<{
    readonly payload_hash: string;
    readonly deduplication_key: string;
  }>(
    'SELECT payload_hash, deduplication_key FROM durable_outbox_jobs WHERE id = ?',
    [retentionJob.jobId]
  );
  await pool.query(
    'UPDATE durable_outbox_jobs SET retention_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [retentionJob.jobId]
  );
  await pool.query(
    'UPDATE durable_inbox_receipts SET retention_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [retentionProof.id]
  );
  const maintenancePass = await reconcileDurableWork(new Date(), 50);
  assert.equal(
    maintenancePass.redacted.jobs,
    1,
    'retention maintenance redacts one Stripe job'
  );
  assert.equal(
    maintenancePass.redacted.receipts,
    1,
    'retention maintenance redacts one Stripe receipt'
  );
  const [redactedJob] = await rows<{
    readonly status: string;
    readonly payload: unknown;
    readonly payload_redacted_at: Date | null;
    readonly payload_hash: string;
    readonly deduplication_key: string;
    readonly last_error_code: string | null;
  }>(
    'SELECT status, payload, payload_redacted_at, payload_hash, deduplication_key, last_error_code FROM durable_outbox_jobs WHERE id = ?',
    [retentionJob.jobId]
  );
  assert.ok(redactedJob);
  assert.equal(redactedJob.status, 'dead');
  assert.equal(redactedJob.payload, null);
  assert.ok(redactedJob.payload_redacted_at);
  assert.equal(redactedJob.last_error_code, 'retention_expired');
  assert.deepEqual(
    {
      payload_hash: redactedJob.payload_hash,
      deduplication_key: redactedJob.deduplication_key
    },
    beforeRetention[0],
    'retention tombstone preserves hash and dedupe identity'
  );
  assert.equal(
    await stripeDurableHandoffVerifier({
      proof: retentionProof,
      protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      correlationId: retentionJob.plan.correlationId!
    }),
    false,
    'redacted Stripe proof cannot be executed'
  );
  const [redactedReceipt] = await rows<{
    readonly payload: unknown;
    readonly payload_redacted_at: Date | null;
    readonly status: string;
  }>(
    'SELECT payload, payload_redacted_at, status FROM durable_inbox_receipts WHERE id = ?',
    [retentionProof.id]
  );
  assert.ok(redactedReceipt);
  assert.equal(
    redactedReceipt.payload,
    null,
    'retention redacts the linked inbox payload'
  );
  assert.ok(
    redactedReceipt.payload_redacted_at,
    'retention records the linked inbox redaction time'
  );
  assert.equal(
    redactedReceipt.status,
    'rejected',
    'retention leaves the linked inbox tombstone rejected'
  );

  const maintenance = createDatabaseBackedPublicProtocolMaintenance({
    database: combined as unknown as PublicProtocolDatabase,
    verifyReconciliation: async () => true,
    now: clock.now
  });
  const [claimBeforeMaintenance] = await rows<{
    readonly id: string;
    readonly expires_at: Date;
  }>(
    "SELECT id, expires_at FROM public_protocol_idempotency_claims WHERE status = 'completed' ORDER BY created_at DESC LIMIT 1"
  );
  assert.ok(claimBeforeMaintenance);
  await pool.query(
    `UPDATE public_protocol_idempotency_claims
    SET received_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND,
        claimed_at = UTC_TIMESTAMP(6) - INTERVAL 2 SECOND,
        expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND
    WHERE id = ?`,
    [claimBeforeMaintenance.id]
  );
  const maintenanceResult = await maintenance.prune({
    auditBefore: new Date(),
    limit: 500
  });
  assert.ok(
    maintenanceResult.completedIdempotencyDeleted >= 1,
    'public protocol maintenance prunes completed claim tombstones'
  );
  assert.ok(
    maintenanceResult.auditEventsDeleted >= 1,
    'public protocol maintenance prunes redacted audit evidence'
  );
}

async function cleanup(): Promise<void> {
  await pool.query(`SET FOREIGN_KEY_CHECKS = 0;
    DROP TABLE IF EXISTS payments_transition_audits, payments_disputes, payments_refunds, payments_settlements, payments_provider_events, payments_collection_attempts, payments_obligations;
    DROP TABLE IF EXISTS booking_reservation_adjustments, booking_scheduled_mail_dispatches, booking_cancellation_requests; DROP TABLE IF EXISTS booking_payment_reconciliation_cases, booking_payment_settlement_receipts, booking_payment_schedule_items, booking_payment_schedules, booking_reservations, booking_payment_holds;
    DROP TABLE IF EXISTS booking_public_reservation_resume_flows, booking_communication_dispatches, booking_reservation_retained_legal_evidence, booking_party_legal_hold_states, booking_privacy_action_blockers, booking_privacy_actions, booking_public_reservation_completion_proofs, booking_reservation_legal_receipt_snapshots, booking_reservation_special_wishes, booking_reservation_guest_snapshots, booking_reservation_intakes, booking_holds, booking_quotes, booking_reservation_policies, booking_pricing_rules, booking_pricing_plans, booking_command_receipts, booking_availability_blocks, booking_resources;
    DROP TABLE IF EXISTS public_protocol_audit_events, public_protocol_idempotency_claims, public_protocol_rate_limits;
    DROP TABLE IF EXISTS durable_outbox_jobs, durable_inbox_receipts, audit_events; SET FOREIGN_KEY_CHECKS = 1;`);
  await assertEmpty('cleanup');
}

let owned = false;
let failure: { error: unknown } | undefined;
try {
  const [version] = await rows<{
    readonly version: string;
    readonly version_comment: string;
  }>('SELECT @@version AS version, @@version_comment AS version_comment');
  assert.ok(version);
  console.log(
    `Booking/Payments provisioning verifier engine: ${version.version} ${version.version_comment}`
  );
  await assertEmpty('initial database');
  owned = true;
  await applyMigrations();
  await initializeBooking();
  assertMergedRegistryComposition();
  await provisioningAndCrashProof();
  await expiryAndPrivacyProof();
  await lateSettlementProof();
  await reconciliationLeaseLossProof();
  await stripeSessionClosureRuntimeProof();
  await stripeJoinedRuntimeProof();
  const [cancellationReservation] = await rows<{ readonly id: string }>(
    `SELECT r.id FROM booking_reservations r JOIN booking_payment_schedules s ON s.payment_hold_id = r.payment_hold_id JOIN booking_payment_schedule_items i ON i.schedule_id = s.id JOIN payments_obligations o ON o.id = i.obligation_id WHERE r.state = 'confirmed' AND s.state = 'confirmed' AND i.kind = 'balance' AND i.state = 'bound' AND o.state = 'open' ORDER BY r.id LIMIT 1`
  );
  assert.ok(
    cancellationReservation,
    'confirmed fixture with an open balance for cancellation'
  );
  const { verifyBookingCancellationRequests } =
    await import('./booking-cancellation-requests-proof');
  await verifyBookingCancellationRequests({
    bookingDatabase,
    paymentsDatabase,
    reservationId: cancellationReservation.id,
    expectedVersion: 1,
    correlationId: 'runtime-cancellation-request'
  });
  const { verifyPaymentsCollectionResolution } =
    await import('./payments-collection-resolution-proof');
  await verifyPaymentsCollectionResolution({
    paymentsDatabase,
    bookingDatabase
  });
  const { verifyBookingCancellationCompletion } =
    await import('./booking-cancellation-completion-proof');
  await verifyBookingCancellationCompletion({
    bookingDatabase,
    paymentsDatabase,
    admin,
    bookingPayments,
    createFixture: (prefix, fixtureResourceId) =>
      fixture(prefix, 86_400, fixtureResourceId)
  });
  const { verifyBookingCancellationRetention } =
    await import('./booking-cancellation-retention-proof');
  await verifyBookingCancellationRetention({
    bookingDatabase,
    paymentsDatabase,
    admin,
    bookingPayments,
    createFixture: (prefix, fixtureResourceId) =>
      fixture(prefix, 48 * 3_600, fixtureResourceId)
  });
  const { verifyBookingPriceAdjustments } =
    await import('./booking-price-adjustment-proof');
  await verifyBookingPriceAdjustments({
    bookingDatabase,
    paymentsDatabase,
    admin,
    bookingPayments,
    createFixture: (prefix, fixtureResourceId) =>
      fixture(prefix, 48 * 3_600, fixtureResourceId),
    expireHolds: () =>
      afterProvisioningDeadline((repository) =>
        repository.materializeExpiredPaymentHolds(100)
      )
  });
  console.log('Booking/Payments provisioning runtime verifier passed.');
} catch (error) {
  failure = { error };
}

await finishVerification({
  failure,
  cleanup: async () => {
    if (owned)
      try {
        await cleanup();
        console.log(
          'Booking/Payments provisioning verifier cleanup: 0 tables.'
        );
      } catch (error) {
        console.error(
          `Booking/Payments provisioning cleanup failed: ${String(error)}`
        );
        throw error;
      }
  },
  close: [
    ...(durableWorkPool ? [() => durableWorkPool.end()] : []),
    () => pool.end()
  ]
});
