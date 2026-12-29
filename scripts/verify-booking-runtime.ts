import { verifyBookingMcpRuntime } from './verification/booking-mcp-runtime';
import { selectBookingLifecycleTimezones } from './verification/booking-lifecycle-timezones';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { closeDisposableDatabase } from './verification/disposable-database.mjs';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import {
  createPool,
  type FieldPacket,
  type Pool,
  type RowDataPacket
} from 'mysql2/promise';
import * as coreSchema from '@carlinacms/sveltekit/server/db/schema/core';
import * as bookingSchema from '@carlinacms/module-booking/server/db-schema';
import {
  createBookingAdminService,
  createBookingPublicReservationPreparationService,
  createBookingPublicReservationResumeService,
  createBookingReservationIntakeService
} from '@carlinacms/module-booking/server/service';
import {
  createBookingAvailabilityConstraintProvider,
  createBookingAvailabilityPublicationProvider
} from '@carlinacms/module-booking/server/calendar-availability';
import {
  createBookingLegalReceiptSnapshot,
  type BookingGuestIntakeInput,
  type BookingLegalReceiptSnapshot
} from '@carlinacms/module-booking/server/reservation-intake';
import { createBookingPrivacyParticipant } from '@carlinacms/module-booking/server/privacy-participant';
import {
  BOOKING_QUOTE_SNAPSHOT_VERSION,
  serializeBookingQuoteSnapshot
} from '@carlinacms/module-booking/server/quote-snapshot';
import {
  BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
  BOOKING_PUBLIC_RESERVATION_OPERATION_ID
} from '@carlinacms/module-booking/public';
import { isSafeBookingPrivacyExportRecord } from '@carlinacms/module-booking/server/privacy-contracts';
import { getBookingCommunicationTemplate } from '@carlinacms/module-booking/server/communication-catalogue';
import { renderBookingCommunication } from '@carlinacms/module-booking/server/communication-renderer';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type {
  BookingReservationIntakeDetail,
  BookingPublicReservationPreparationInput,
  BookingSystemActor
} from '@carlinacms/module-booking/server/contracts';
import type {
  DataSubjectIdentityResolution,
  DataSubjectRetentionAuditReferenceV2
} from '@carlinacms/core/data-subject-retention';

type VerificationPool = Omit<Pool, 'query'> & {
  query(
    sql: string,
    values?: unknown[]
  ): Promise<[RowDataPacket[], FieldPacket[]]>;
};

type BookingQuoteIssueData =
  import('@carlinacms/module-booking/server/contracts').BookingQuoteIssueData;
type BookingQuoteDetail = Extract<
  BookingQuoteIssueData,
  { readonly snapshot: unknown }
>;
type BookingQuoteSuccess = {
  readonly ok: true;
  readonly status: 200 | 201;
  readonly data: BookingQuoteDetail;
  readonly replayed: boolean;
};

function requireQuote(
  result: import('@carlinacms/module-booking/server/contracts').BookingResult<BookingQuoteIssueData>,
  label: string
): BookingQuoteSuccess {
  if (!result.ok || !('snapshot' in result.data)) {
    throw new Error(
      `${label}: expected a quote detail, got ${JSON.stringify(result)}`
    );
  }
  return result as BookingQuoteSuccess;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url =
  process.env.BOOKING_TEST_DATABASE_URL?.trim() ||
  process.env.MIGRATION_TEST_DATABASE_URL?.trim();
if (!url)
  throw new Error(
    'BOOKING_TEST_DATABASE_URL or MIGRATION_TEST_DATABASE_URL is required.'
  );
const parsed = new URL(url);
const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
if (
  !['mysql:', 'mariadb:'].includes(parsed.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
  !/^[A-Za-z0-9_]+$/u.test(databaseName) ||
  !/(^|[_-])(test|verify)([_-]|$)/iu.test(databaseName)
)
  throw new Error(
    'Booking runtime verification requires a loopback disposable test/verify database.'
  );
const rawPool = createPool({
  host: parsed.hostname,
  port: Number(parsed.port || 3306),
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
  database: databaseName,
  multipleStatements: true,
  connectionLimit: 4,
  timezone: 'Z'
});
const pool = rawPool as unknown as VerificationPool;
const database = drizzle(rawPool, {
  schema: { ...coreSchema, ...bookingSchema },
  mode: 'default'
}) as unknown as BookingDatabase;
const actor = {
  userId: 'booking-runtime-staff',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
const systemActor: BookingSystemActor = {
  systemActorId: 'booking-runtime-system',
  surface: 'system'
};
const evidenceKeys = Object.freeze([
  'booking-runtime-current-evidence-key-at-least-32-bytes',
  'booking-runtime-legacy-evidence-key-at-least-32-bytes'
]);
const evidenceProtector = (keys: readonly string[]) =>
  Object.freeze({
    async protect(input: {
      readonly purpose: 'reservation-intake-prepare';
      readonly canonicalEvidence: string;
    }) {
      const digests = keys.map((key) =>
        createHmac('sha256', key)
          .update(
            `carlinacms.booking.intake-evidence.v1\0${input.purpose}\0${input.canonicalEvidence}`,
            'utf8'
          )
          .digest('hex')
      );
      return Object.freeze({
        currentKey: digests[0],
        activeKeys: Object.freeze(digests)
      });
    }
  });
let sequence = 0;
const clock = { now: () => new Date() };
const ids = {
  next: () => `booking-runtime-${String(++sequence).padStart(4, '0')}`
};
const resourceInput = {
  code: 'seaside-villa',
  label: 'Seaside Villa',
  timezone: 'Europe/Warsaw',
  currency: 'PLN'
};
let owned = false;
let primaryFailure = false;
let primaryError: unknown;
const legacyPublicFingerprint = (
  operation: string,
  value: Record<string, unknown>
) =>
  createHash('sha256')
    .update(
      `carlinacms.booking.command.v1\0${operation}\0${JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))))}`,
      'utf8'
    )
    .digest('hex');
try {
  const [tables] = await pool.query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  if (!Array.isArray(tables) || tables.length)
    throw new Error(
      `Refusing to use non-empty Booking runtime database "${databaseName}".`
    );
  owned = true;
  await pool.query(
    'CREATE TABLE audit_events (id VARCHAR(36) NOT NULL PRIMARY KEY, actor_id VARCHAR(36), action VARCHAR(120) NOT NULL, entity_type VARCHAR(40), entity_id VARCHAR(36), payload JSON, ip_address VARCHAR(64), created_at DATETIME(6) NOT NULL) ENGINE=InnoDB'
  );
  const bookingMigrationsDirectory = path.join(
    root,
    'packages/modules/booking'
  );
  const bookingManifest = JSON.parse(
    await readFile(
      path.join(bookingMigrationsDirectory, 'migrations/manifest.json'),
      'utf8'
    )
  ) as {
    readonly owner: string;
    readonly schemaVersion: number;
    readonly migrations: readonly {
      readonly id: string;
      readonly file: string;
    }[];
  };
  if (
    bookingManifest.owner !== '@carlinacms/module-booking' ||
    !Number.isSafeInteger(bookingManifest.schemaVersion) ||
    bookingManifest.schemaVersion !== bookingManifest.migrations.length
  ) {
    throw new Error('Booking runtime migration manifest is invalid.');
  }
  let expectedMigrationSequence = 1;
  for (const migration of bookingManifest.migrations) {
    const match = /^@carlinacms\/module-booking:(\d{4})$/u.exec(migration.id);
    const migrationPath = path.resolve(
      bookingMigrationsDirectory,
      migration.file
    );
    if (
      !match ||
      Number(match[1]) !== expectedMigrationSequence ||
      !migration.file.endsWith('.sql') ||
      !migrationPath.startsWith(`${bookingMigrationsDirectory}${path.sep}`)
    ) {
      throw new Error(
        'Booking runtime migration manifest sequence is invalid.'
      );
    }
    await pool.query(await readFile(migrationPath, 'utf8'));
    if (migration.id === '@carlinacms/module-booking:0008') {
      await pool.query(
        await readFile(
          path.join(
            root,
            'packages/cms-sveltekit/migrations/0004-durable-integration-work.sql'
          ),
          'utf8'
        )
      );
    }
    expectedMigrationSequence += 1;
  }
  if (expectedMigrationSequence - 1 !== bookingManifest.schemaVersion) {
    throw new Error('Booking runtime did not apply every declared migration.');
  }
  const service = createBookingAdminService({
    database,
    clock,
    idFactory: ids
  });
  const intakeService = createBookingReservationIntakeService({
    database,
    clock,
    idFactory: ids,
    evidenceProtector: evidenceProtector(evidenceKeys)
  });
  const publicPreparationService =
    createBookingPublicReservationPreparationService({
      database,
      clock,
      idFactory: ids,
      systemActor,
      pricingPaymentMode: 'full',
      publicHoldDurationSeconds: 120
    });
  const publicResumeService = createBookingPublicReservationResumeService({
    database,
    clock,
    idFactory: { next: randomUUID },
    systemActor,
    pricingPaymentMode: 'full',
    publicHoldDurationSeconds: 120
  });
  const communicationConfiguration = Object.freeze({
    internalRecipient: 'booking-runtime@example.invalid',
    internalLocale: 'en' as const,
    messageIdDomain: 'booking-runtime.example.invalid',
    retentionDays: 30
  });
  const publicConfirmationService = (
    targetDatabase: BookingDatabase,
    prefix: string,
    communication = false
  ) => {
    let calls = 0;
    return createBookingReservationIntakeService({
      database: targetDatabase,
      clock,
      ...(communication ? { communication: communicationConfiguration } : {}),
      idFactory: {
        next: () => {
          calls += 1;
          // Communication dispatch UUIDs belong to their dedicated runtime
          // capability and do not alter this general Booking ID sequence.
          return calls % 3 === 2
            ? randomUUID()
            : `booking-public-${prefix}-${String(calls).padStart(4, '0')}`;
        }
      },
      evidenceProtector: evidenceProtector(evidenceKeys)
    });
  };
  const preparedIntake = async (
    hold: { readonly id: string; readonly version: number },
    key: string,
    options: {
      readonly specialWishes?: string;
      readonly assertReplay?: boolean;
    } = {}
  ): Promise<{
    readonly begin: BookingReservationIntakeDetail;
    readonly prepared: BookingReservationIntakeDetail;
    readonly guest: BookingGuestIntakeInput;
    readonly legal: BookingLegalReceiptSnapshot;
    readonly wishes?: string;
  }> => {
    const begin = await intakeService.beginReservationIntake(
      { holdId: hold.id, lockVersion: hold.version },
      `intake-begin-${key}`,
      systemActor
    );
    assert.equal(begin.ok, true);
    if (!begin.ok)
      throw new Error(`reservation intake begin failed for ${key}`);
    const beginReplay = await intakeService.beginReservationIntake(
      { holdId: hold.id, lockVersion: hold.version },
      `intake-begin-${key}`,
      systemActor
    );
    assert.deepEqual(beginReplay, {
      ok: true,
      status: 200,
      data: begin.data,
      replayed: true
    });
    const changedBeginReplay = await intakeService.beginReservationIntake(
      { holdId: hold.id, lockVersion: hold.version + 1 },
      `intake-begin-${key}`,
      systemActor
    );
    assert.deepEqual(changedBeginReplay, {
      ok: false,
      status: 409,
      code: 'conflict',
      message: 'Booking request conflicts with current state.'
    });
    const partyId = `booking-party-${key}`;
    const guest: BookingGuestIntakeInput = {
      partyId,
      partyVersion: 1,
      preferredLocale: 'pl',
      givenName: 'Jan',
      familyName: `Test-${key}`,
      email: `jan.${key}@example.invalid`,
      phone: '+48123456789',
      address: {
        streetAddress: 'Testowa 1',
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
        receiptId: `receipt-${key}`,
        subjectId: begin.data.id,
        partyId,
        documentCode: 'terms-and-conditions',
        versionLabel: '2026-01',
        locale: 'pl',
        contentHash: createHash('sha256')
          .update('terms-and-conditions-2026-01', 'utf8')
          .digest('hex'),
        kind: 'acknowledged',
        channel: 'system',
        requestId: `legal-request-${key}`,
        occurredAt,
        recordedAt: occurredAt,
        correlationId: `booking-correlation-${key}`
      }
    });
    const prepareInput = {
      intakeId: begin.data.id,
      lockVersion: begin.data.version,
      partyId,
      partyVersion: 1,
      guestSnapshot: guest,
      legalReceipts: [legal],
      ...(options.specialWishes === undefined
        ? {}
        : { specialWishes: options.specialWishes })
    };
    const prepared = await intakeService.prepareReservationIntake(
      prepareInput,
      `intake-prepare-${key}`,
      systemActor
    );
    assert.equal(prepared.ok, true);
    if (!prepared.ok)
      throw new Error(`reservation intake preparation failed for ${key}`);
    if (options.assertReplay) {
      const replay = await intakeService.prepareReservationIntake(
        prepareInput,
        `intake-prepare-${key}`,
        systemActor
      );
      assert.deepEqual(replay, {
        ok: true,
        status: 200,
        data: prepared.data,
        replayed: true
      });
      const rotatedService = createBookingReservationIntakeService({
        database,
        clock,
        idFactory: ids,
        evidenceProtector: evidenceProtector([...evidenceKeys].reverse())
      });
      const rotatedReplay = await rotatedService.prepareReservationIntake(
        prepareInput,
        `intake-prepare-${key}`,
        systemActor
      );
      assert.deepEqual(rotatedReplay, {
        ok: true,
        status: 200,
        data: prepared.data,
        replayed: true
      });
      const changedReplay = await intakeService.prepareReservationIntake(
        {
          ...prepareInput,
          ...(options.specialWishes === undefined
            ? { specialWishes: 'changed replay' }
            : { specialWishes: `${options.specialWishes} changed` })
        },
        `intake-prepare-${key}`,
        systemActor
      );
      assert.deepEqual(changedReplay, {
        ok: false,
        status: 409,
        code: 'conflict',
        message: 'Booking request conflicts with current state.'
      });
    }
    return {
      begin: begin.data,
      prepared: prepared.data,
      guest,
      legal,
      ...(options.specialWishes === undefined
        ? {}
        : { wishes: options.specialWishes })
    };
  };
  const preparePublicPreparationIntake = async (
    preparation: {
      readonly intake: BookingReservationIntakeDetail;
      readonly hold: { readonly id: string; readonly version: number };
    },
    key: string
  ): Promise<{
    readonly prepared: BookingReservationIntakeDetail;
    readonly guest: BookingGuestIntakeInput;
    readonly legal: BookingLegalReceiptSnapshot;
  }> => {
    const partyId = `booking-public-party-${key}`;
    const guest: BookingGuestIntakeInput = {
      partyId,
      partyVersion: 1,
      preferredLocale: 'pl',
      givenName: 'Jan',
      familyName: `Public-${key}`,
      email: `public.${key}@example.invalid`,
      phone: '+48123456789',
      address: {
        streetAddress: 'Publiczna 1',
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
        receiptId: `public-receipt-${key}`,
        subjectId: preparation.intake.id,
        partyId,
        documentCode: 'terms-and-conditions',
        versionLabel: '2026-01',
        locale: 'pl',
        contentHash: createHash('sha256')
          .update('terms-and-conditions-2026-01', 'utf8')
          .digest('hex'),
        kind: 'acknowledged',
        channel: 'system',
        requestId: `public-legal-request-${key}`,
        occurredAt,
        recordedAt: occurredAt,
        correlationId: `public-legal-correlation-${key}`
      }
    });
    const prepared = await intakeService.prepareReservationIntake(
      {
        intakeId: preparation.intake.id,
        lockVersion: preparation.intake.version,
        partyId,
        partyVersion: 1,
        guestSnapshot: guest,
        legalReceipts: [legal]
      },
      `public-intake-prepare-${key}`,
      systemActor
    );
    assert.equal(prepared.ok, true);
    if (!prepared.ok)
      throw new Error(`public preparation intake failed for ${key}`);
    return { prepared: prepared.data, guest, legal };
  };
  const created = await service.createResource(
    resourceInput,
    'resource-request-1',
    actor
  );
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error('resource create failed');
  assert.equal(created.data.id, 'booking-runtime-0001');
  const replay = await service.createResource(
    resourceInput,
    'resource-request-1',
    actor
  );
  assert.deepEqual(replay, { ...created, status: 200, replayed: true });
  const changedReplay = await service.createResource(
    { ...resourceInput, label: 'Changed' },
    'resource-request-1',
    actor
  );
  assert.deepEqual(changedReplay, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  const resourceId = created.data.id;
  const externalAdminBlock = await service.createBlock(
    {
      resourceId,
      origin: 'external',
      sourceCode: 'calendar',
      sourceKey: 'must-use-capability',
      startDate: '2035-04-01',
      endDate: '2035-04-02'
    },
    'external-admin-block',
    actor
  );
  assert.deepEqual(externalAdminBlock, {
    ok: false,
    status: 400,
    code: 'invalid-input',
    message: 'Booking request is invalid.'
  });
  const block = await service.createBlock(
    {
      resourceId,
      origin: 'manual',
      sourceCode: 'manual',
      sourceKey: 'block-1',
      startDate: '2026-08-25',
      endDate: '2026-08-28'
    },
    'block-request-1',
    actor
  );
  assert.equal(block.ok, true);
  if (!block.ok) throw new Error('block create failed');
  assert.equal(block.data.id, 'booking-runtime-0003');
  assert.deepEqual(
    { sourceCode: block.data.sourceCode, sourceKey: block.data.sourceKey },
    { sourceCode: 'manual', sourceKey: 'block-1' }
  );
  const overlap = await service.createBlock(
    {
      resourceId,
      origin: 'manual',
      sourceCode: 'manual',
      sourceKey: 'block-2',
      startDate: '2026-08-26',
      endDate: '2026-08-29'
    },
    'block-request-2',
    actor
  );
  assert.equal(overlap.ok, true);
  const sourceConflict = await service.createBlock(
    {
      resourceId,
      origin: 'manual',
      sourceCode: 'manual',
      sourceKey: 'block-1',
      startDate: '2026-08-30',
      endDate: '2026-09-01'
    },
    'block-request-3',
    actor
  );
  assert.equal(sourceConflict.ok, false);
  if (!sourceConflict.ok) assert.equal(sourceConflict.code, 'conflict');
  const archiveBlocked = await service.archiveResource(
    resourceId,
    1,
    'archive-request-1',
    actor
  );
  assert.equal(archiveBlocked.ok, false);
  if (!archiveBlocked.ok) assert.equal(archiveBlocked.code, 'conflict');
  const released = await service.releaseBlock(
    resourceId,
    block.data.id,
    block.data.version,
    'release-request-1',
    actor
  );
  assert.equal(released.ok, true);
  const updated = await service.updateResource(
    resourceId,
    { ...resourceInput, label: 'Seaside Villa updated' },
    1,
    'resource-update-1',
    actor
  );
  assert.equal(updated.ok, true);
  if (!updated.ok) throw new Error('resource update failed');
  const currentStateReplay = await service.createResource(
    resourceInput,
    'resource-request-1',
    actor
  );
  assert.deepEqual(currentStateReplay, {
    ok: true,
    status: 200,
    data: updated.data,
    replayed: true
  });
  const calendarIds = [
    'calendar-v13-block',
    'calendar-v13-receipt-1',
    'calendar-v13-receipt-2',
    'calendar-v13-receipt-3',
    'calendar-v13-receipt-4'
  ];
  const calendarIdFactory = {
    next: () => {
      const value = calendarIds.shift();
      if (!value)
        throw new Error('Booking Calendar runtime ID fixture exhausted.');
      return value;
    }
  };
  const calendarClock = { now: () => new Date('2026-08-30T10:00:00.000Z') };
  const constraintProvider = createBookingAvailabilityConstraintProvider({
    database,
    clock: calendarClock,
    idFactory: calendarIdFactory,
    systemActorId: 'booking-runtime-system'
  }).value;
  const publicationProvider = createBookingAvailabilityPublicationProvider({
    database,
    clock: calendarClock,
    idFactory: calendarIdFactory,
    systemActorId: 'booking-runtime-system'
  }).value;
  const externalObservation = Object.freeze({
    resourceReference: resourceId,
    sourceCode: 'google-calendar',
    sourceKey: 'calendar-event-key-1',
    sourceRevision: 1,
    state: 'active' as const,
    startDate: '2035-04-01',
    endDate: '2035-04-04',
    observedAt: '2026-08-30T08:00:00.000Z',
    evidenceHash: 'a'.repeat(64),
    idempotencyKey: 'calendar-observation-1',
    correlationId: 'calendar-runtime-1'
  });
  const externalApplied =
    await constraintProvider.applyConstraint(externalObservation);
  assert.equal(externalApplied.ok, true);
  if (!externalApplied.ok)
    throw new Error('Booking external availability application failed.');
  assert.equal(externalApplied.outcome, 'applied');
  assert.equal(externalApplied.proof.consumerVersion, 1);
  const externalReplay =
    await constraintProvider.applyConstraint(externalObservation);
  assert.equal(externalReplay.ok, true);
  if (externalReplay.ok) assert.equal(externalReplay.outcome, 'replayed');
  const changedIdempotencyReplay = await constraintProvider.applyConstraint({
    ...externalObservation,
    endDate: '2035-04-05'
  });
  assert.deepEqual(changedIdempotencyReplay, {
    ok: false,
    error: {
      code: 'conflict',
      retryable: false,
      correlationId: 'calendar-runtime-1'
    }
  });
  const externalCancelled = await constraintProvider.applyConstraint({
    ...externalObservation,
    sourceRevision: 2,
    state: 'cancelled',
    observedAt: '2026-08-30T08:05:00.000Z',
    evidenceHash: 'b'.repeat(64),
    idempotencyKey: 'calendar-observation-2',
    correlationId: 'calendar-runtime-2'
  });
  assert.equal(externalCancelled.ok, true);
  if (!externalCancelled.ok)
    throw new Error('Booking external availability cancellation failed.');
  assert.equal(externalCancelled.outcome, 'applied');
  assert.equal(externalCancelled.proof.consumerVersion, 2);
  const staleExternal = await constraintProvider.applyConstraint({
    ...externalObservation,
    idempotencyKey: 'calendar-observation-stale',
    correlationId: 'calendar-runtime-stale'
  });
  assert.equal(staleExternal.ok, true);
  if (!staleExternal.ok)
    throw new Error('Booking stale availability observation failed.');
  assert.equal(staleExternal.outcome, 'ignored-stale');
  assert.equal(staleExternal.proof.consumerVersion, 2);
  const sameRevisionDrift = await constraintProvider.applyConstraint({
    ...externalObservation,
    sourceRevision: 2,
    state: 'cancelled',
    endDate: '2035-04-05',
    observedAt: '2026-08-30T08:05:00.000Z',
    evidenceHash: 'b'.repeat(64),
    idempotencyKey: 'calendar-observation-drift',
    correlationId: 'calendar-runtime-drift'
  });
  assert.deepEqual(sameRevisionDrift, {
    ok: false,
    error: {
      code: 'conflict',
      retryable: false,
      correlationId: 'calendar-runtime-drift'
    }
  });
  const externalReactivated = await constraintProvider.applyConstraint({
    ...externalObservation,
    sourceRevision: 3,
    observedAt: '2026-08-30T08:10:00.000Z',
    evidenceHash: 'c'.repeat(64),
    idempotencyKey: 'calendar-observation-3',
    correlationId: 'calendar-runtime-3'
  });
  assert.equal(externalReactivated.ok, true);
  if (!externalReactivated.ok)
    throw new Error('Booking external availability reactivation failed.');
  assert.equal(externalReactivated.proof.consumerVersion, 3);
  const availabilityPublication = await publicationProvider.readAvailability({
    resourceReference: resourceId,
    rangeStartDate: '2026-01-01',
    rangeEndDate: '2036-01-01',
    correlationId: 'calendar-publication-runtime'
  });
  assert.equal(availabilityPublication.ok, true);
  if (!availabilityPublication.ok)
    throw new Error('Booking availability publication failed.');
  assert.equal(availabilityPublication.value.entries.length, 2);
  assert.deepEqual(
    availabilityPublication.value.entries.map((entry) => entry.origin).sort(),
    ['external', 'manual']
  );
  const publishedExternal = availabilityPublication.value.entries.find(
    (entry) => entry.origin === 'external'
  );
  assert.equal(publishedExternal?.provenanceSource, 'google-calendar');
  assert.equal(publishedExternal?.revision, 3);
  assert.equal(
    JSON.stringify(availabilityPublication).includes('calendar-event-key-1'),
    false
  );
  assert.equal(
    JSON.stringify(availabilityPublication).includes(
      externalApplied.proof.constraintReference
    ),
    false
  );
  const [externalBlockRows] = await pool.query(
    'SELECT source_revision, source_evidence_hash, source_observed_at, state, lock_version FROM booking_availability_blocks WHERE id = ?',
    [externalApplied.proof.constraintReference]
  );
  assert.equal(
    Number(
      (externalBlockRows[0] as { source_revision: number | string })
        .source_revision
    ),
    3
  );
  assert.equal(
    (externalBlockRows[0] as { source_evidence_hash: string })
      .source_evidence_hash,
    'c'.repeat(64)
  );
  assert.equal((externalBlockRows[0] as { state: string }).state, 'active');
  assert.equal(
    Number(
      (externalBlockRows[0] as { lock_version: number | string }).lock_version
    ),
    3
  );
  const invalidDate = await service.createBlock(
    {
      resourceId,
      origin: 'manual',
      sourceCode: 'manual',
      sourceKey: 'bad',
      startDate: '2026-02-30',
      endDate: '2026-03-01'
    },
    'bad-date',
    actor
  );
  assert.equal(invalidDate.ok, false);
  const invalidTimezone = await service.createResource(
    { ...resourceInput, code: 'other', timezone: 'Not/AZone' },
    'bad-zone',
    actor
  );
  assert.equal(invalidTimezone.ok, false);
  const invalidCurrency = await service.createResource(
    { ...resourceInput, code: 'other-three', currency: 'pln' },
    'bad-currency',
    actor
  );
  assert.equal(invalidCurrency.ok, false);
  const draft = await service.createPricingPlanDraft(
    { resourceId, label: 'Initial pricing', currency: 'PLN' },
    'pricing-draft-1',
    actor
  );
  assert.equal(draft.ok, true);
  if (!draft.ok) throw new Error('pricing draft failed');
  const draftReplay = await service.createPricingPlanDraft(
    { resourceId, label: 'Initial pricing', currency: 'PLN' },
    'pricing-draft-1',
    actor
  );
  assert.equal(draftReplay.ok, true);
  if (draftReplay.ok) assert.equal(draftReplay.replayed, true);
  const draftConflict = await service.createPricingPlanDraft(
    { resourceId, label: 'Changed pricing', currency: 'PLN' },
    'pricing-draft-1',
    actor
  );
  assert.equal(draftConflict.ok, false);
  if (!draftConflict.ok) assert.equal(draftConflict.code, 'conflict');
  const replaced = await service.replacePricingPlanRules(
    {
      planId: draft.data.id,
      lockVersion: draft.data.version,
      rules: [
        { kind: 'nightly-base', priority: 0, rateMinor: 100 },
        {
          kind: 'cleaning-fee',
          priority: 0,
          basis: 'per-stay',
          amountMinor: 200
        },
        {
          kind: 'minimum-stay',
          priority: 0,
          minimumNights: 4,
          startDate: '2040-12-31',
          endDate: '2041-01-01',
          dateMatch: 'any-night'
        }
      ]
    },
    'pricing-rules-1',
    actor
  );
  assert.equal(replaced.ok, true);
  if (!replaced.ok) throw new Error('pricing rule replacement failed');
  const listedPlans = await service.listPricingPlans({ resourceId }, actor);
  assert.equal(listedPlans.ok, true);
  if (listedPlans.ok) assert.equal(listedPlans.data.length, 1);
  const readPlan = await service.readPricingPlan(
    { planId: draft.data.id },
    actor
  );
  assert.equal(readPlan.ok, true);
  if (readPlan.ok) {
    assert.equal(readPlan.data.rules.length, 3);
    assert.equal(
      readPlan.data.rules.find((rule) => rule.kind === 'minimum-stay')
        ?.dateMatch,
      'any-night'
    );
  }
  const replacementConflict = await service.replacePricingPlanRules(
    {
      planId: draft.data.id,
      lockVersion: draft.data.version,
      rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 101 }]
    },
    'pricing-rules-2',
    actor
  );
  assert.equal(replacementConflict.ok, false);
  if (!replacementConflict.ok)
    assert.equal(replacementConflict.code, 'booking.changed_elsewhere');
  const preview = await service.previewPricingPlan(
    {
      planId: draft.data.id,
      request: {
        arrival: '2026-09-01',
        departure: '2026-09-03',
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      }
    },
    actor
  );
  assert.equal(preview.ok, true);
  if (preview.ok) assert.equal(preview.data.ok, true);
  for (const [arrival, departure, expected] of [
    ['2040-12-29', '2041-01-01', false],
    ['2040-12-28', '2041-01-01', true],
    ['2040-12-31', '2041-01-03', false],
    ['2040-12-28', '2040-12-31', true],
    ['2041-01-01', '2041-01-04', true]
  ] as const) {
    const matchingPreview = await service.previewPricingPlan(
      {
        planId: draft.data.id,
        request: {
          arrival,
          departure,
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      actor
    );
    assert.equal(matchingPreview.ok, true);
    if (matchingPreview.ok) {
      assert.equal(matchingPreview.data.ok, expected);
      if (!matchingPreview.data.ok)
        assert.equal(matchingPreview.data.code, 'minimum-stay');
    }
  }
  const published = await service.publishPricingPlan(
    {
      planId: draft.data.id,
      lockVersion: replaced.ok ? replaced.data.version : 2
    },
    'pricing-publish-1',
    actor
  );
  assert.equal(published.ok, true);
  if (!published.ok) throw new Error('pricing publish failed');
  const policyDraft = await service.createReservationPolicyDraft(
    {
      resourceId,
      label: 'Default reservation policy',
      deposit: { mode: 'basis-points', basisPoints: 300, dueWithinHours: 24 },
      balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 7 },
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [
          { minimumDaysBeforeArrival: 30, refundBasisPoints: 10000 },
          { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
        ]
      }
    },
    'reservation-policy-draft-1',
    actor
  );
  assert.equal(policyDraft.ok, true);
  if (!policyDraft.ok) throw new Error('reservation policy draft failed');
  assert.equal(policyDraft.data.version, 1);
  assert.equal(policyDraft.data.lockVersion, 1);
  const replacedPolicy = await service.replaceReservationPolicy(
    {
      policyId: policyDraft.data.id,
      lockVersion: policyDraft.data.lockVersion,
      label: 'Default reservation policy revised',
      deposit: { mode: 'basis-points', basisPoints: 300, dueWithinHours: 24 },
      balanceDue: { mode: 'days-before-arrival', daysBeforeArrival: 7 },
      cancellation: {
        mode: 'tiered',
        refundBasis: 'amount-paid',
        tiers: [
          { minimumDaysBeforeArrival: 30, refundBasisPoints: 10000 },
          { minimumDaysBeforeArrival: 0, refundBasisPoints: 0 }
        ]
      }
    },
    'reservation-policy-replace-1',
    actor
  );
  assert.equal(replacedPolicy.ok, true);
  if (!replacedPolicy.ok)
    throw new Error('reservation policy replacement failed');
  assert.equal(replacedPolicy.data.version, 2);
  assert.equal(replacedPolicy.data.lockVersion, 2);
  const replacedPolicyHash = replacedPolicy.data.snapshotHash;
  const stalePolicyReplace = await service.replaceReservationPolicy(
    {
      policyId: policyDraft.data.id,
      lockVersion: policyDraft.data.lockVersion,
      label: 'stale',
      deposit: { mode: 'none' },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    },
    'reservation-policy-replace-stale',
    actor
  );
  assert.equal(stalePolicyReplace.ok, false);
  if (!stalePolicyReplace.ok)
    assert.equal(stalePolicyReplace.code, 'booking.changed_elsewhere');
  const publishedPolicy = await service.publishReservationPolicy(
    {
      policyId: policyDraft.data.id,
      lockVersion: replacedPolicy.data.lockVersion
    },
    'reservation-policy-publish-1',
    actor
  );
  assert.equal(publishedPolicy.ok, true);
  if (!publishedPolicy.ok) throw new Error('reservation policy publish failed');
  assert.equal(publishedPolicy.data.version, 2);
  assert.equal(publishedPolicy.data.lockVersion, 3);
  assert.equal(publishedPolicy.data.snapshotHash, replacedPolicyHash);
  const [utcBaselineRows] = await pool.query(
    'SELECT UTC_TIMESTAMP(6) AS utc_now'
  );
  const utcBaselineValue = (
    utcBaselineRows as Array<{ utc_now: Date | string }>
  )[0]?.utc_now;
  const utcBaseline =
    utcBaselineValue instanceof Date
      ? utcBaselineValue
      : new Date(`${String(utcBaselineValue).replace(' ', 'T')}Z`);
  assert.ok(Number.isFinite(utcBaseline.getTime()));
  const utcExpiry = (minutesFromBaseline: number): string =>
    new Date(
      utcBaseline.getTime() + minutesFromBaseline * 60_000
    ).toISOString();
  const readDatabaseUtcNow = async (): Promise<Date> => {
    const [rows] = await pool.query('SELECT UTC_TIMESTAMP(6) AS utc_now');
    const value = (rows as Array<{ utc_now: Date | string }>)[0]?.utc_now;
    const parsedValue =
      value instanceof Date
        ? new Date(value.getTime())
        : new Date(`${String(value).replace(' ', 'T')}Z`);
    if (!Number.isFinite(parsedValue.getTime()))
      throw new Error('Booking runtime database UTC clock is invalid.');
    return parsedValue;
  };
  const localCivilDateAt = (instant: Date, timeZone: string): string => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      calendar: 'iso8601',
      numberingSystem: 'latn',
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(instant);
    const dateParts = Object.fromEntries(
      parts.map((part) => [part.type, part.value])
    );
    const year = dateParts.year;
    const month = dateParts.month;
    const day = dateParts.day;
    if (!year || !month || !day)
      throw new Error('Booking runtime could not calculate a civil date.');
    return `${year.padStart(4, '0')}-${month}-${day}`;
  };
  const addCivilDays = (value: string, days: number): string => {
    const [year, month, day] = value.split('-').map(Number);
    if (!year || !month || !day)
      throw new Error('Booking runtime civil date is invalid.');
    const shifted = new Date(Date.UTC(year, month - 1, day + days));
    return `${String(shifted.getUTCFullYear()).padStart(4, '0')}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
  };
  const confirmedStay = async (
    arrival: string,
    departure: string,
    key: string,
    targetResourceId: string = resourceId
  ) => {
    const quote = requireQuote(
      await service.issueQuote(
        {
          resourceId: targetResourceId,
          request: {
            arrival,
            departure,
            adults: 2,
            children: 0,
            pets: 0,
            payment: 'deposit'
          }
        },
        `stay-quote-${key}`,
        actor
      ),
      `stay quote ${key}`
    );
    const hold = await service.createHold(
      {
        quoteId: quote.data.id,
        expiresAt: utcExpiry(24 * 60)
      },
      `stay-hold-${key}`,
      actor
    );
    assert.equal(hold.ok, true);
    if (!hold.ok) throw new Error(`stay hold ${key} failed`);
    const intake = await preparedIntake(hold.data, `stay-${key}`);
    const confirmation = await intakeService.confirmReservation(
      {
        intakeId: intake.prepared.id,
        lockVersion: intake.prepared.version
      },
      `stay-confirm-${key}`,
      systemActor
    );
    assert.equal(confirmation.ok, true);
    if (!confirmation.ok) throw new Error(`stay confirmation ${key} failed`);
    return Object.freeze({
      quote: quote.data,
      hold: hold.data,
      intake,
      reservation: confirmation.data
    });
  };
  const nonUtcPool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: databaseName,
    connectionLimit: 1,
    timezone: 'Z'
  });
  try {
    await nonUtcPool.query("SET SESSION time_zone = '+05:30'");
    const [sessionRows] = await nonUtcPool.query(
      'SELECT @@session.time_zone AS session_timezone, UTC_TIMESTAMP(6) AS utc_now'
    );
    const session = (
      sessionRows as Array<{ session_timezone: string; utc_now: Date }>
    )[0];
    assert.equal(session?.session_timezone, '+05:30');
    assert.ok(session?.utc_now instanceof Date);
    const nonUtcDatabase = drizzle(nonUtcPool, {
      schema: { ...coreSchema, ...bookingSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    let nonUtcSequence = 0;
    const nonUtcService = createBookingAdminService({
      database: nonUtcDatabase,
      clock,
      idFactory: {
        next: () =>
          `booking-nonutc-${String(++nonUtcSequence).padStart(4, '0')}`
      }
    });
    const nonUtcExpiry = new Date(
      session.utc_now.getTime() + 30 * 60_000
    ).toISOString();
    const nonUtcQuote = requireQuote(
      await nonUtcService.issueQuote(
        {
          resourceId,
          request: {
            arrival: '2026-10-01',
            departure: '2026-10-03',
            adults: 2,
            children: 0,
            pets: 0,
            payment: 'deposit'
          },
          offerExpiresAt: nonUtcExpiry
        },
        'quote-nonutc-session',
        actor
      ),
      'non-UTC quote'
    );
    assert.equal(nonUtcQuote.ok, true);
    if (!nonUtcQuote.ok) throw new Error('non-UTC session quote issue failed');
    assert.equal(nonUtcQuote.data.status, 'offered');
    const nonUtcHoldExpiry = new Date(
      session.utc_now.getTime() + 20 * 60_000
    ).toISOString();
    const nonUtcHold = await nonUtcService.createHold(
      { quoteId: nonUtcQuote.data.id, expiresAt: nonUtcHoldExpiry },
      'hold-nonutc-session',
      actor
    );
    if (!nonUtcHold.ok)
      throw new Error(
        `non-UTC session hold create failed: ${JSON.stringify(nonUtcHold)}`
      );
    assert.equal(nonUtcHold.data.state, 'active');
    const nonUtcRelease = await nonUtcService.releaseHold(
      { holdId: nonUtcHold.data.id, lockVersion: nonUtcHold.data.version },
      'hold-nonutc-release',
      actor
    );
    assert.equal(nonUtcRelease.ok, true);
    const nonUtcRead = await nonUtcService.readQuote(
      { quoteId: nonUtcQuote.data.id },
      actor
    );
    assert.equal(nonUtcRead.ok, true);
    if (nonUtcRead.ok) assert.equal(nonUtcRead.data.status, 'offered');
  } finally {
    await nonUtcPool.end();
  }
  const issuedQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2026-09-01',
          departure: '2026-09-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        },
        offerExpiresAt: utcExpiry(7 * 24 * 60)
      },
      'quote-issue-1',
      actor
    ),
    'quote issue'
  );
  assert.equal(issuedQuote.ok, true);
  assert.equal(issuedQuote.status, 201);
  assert.equal(issuedQuote.data.snapshot.evaluation.grandTotalMinor, 400);
  assert.equal(
    issuedQuote.data.snapshot.pricingPlan.rules.find(
      (rule) => rule.kind === 'minimum-stay'
    )?.dateMatch,
    'any-night'
  );
  const matchingQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2040-12-28',
          departure: '2041-01-01',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'minimum-match-quote',
      actor
    ),
    'minimum matching quote'
  );
  assert.equal(
    matchingQuote.data.snapshot.pricingPlan.rules.find(
      (rule) => rule.kind === 'minimum-stay'
    )?.dateMatch,
    'any-night'
  );
  const matchingQuoteReload = await service.readQuote(
    { quoteId: matchingQuote.data.id },
    actor
  );
  assert.equal(matchingQuoteReload.ok, true);
  if (matchingQuoteReload.ok)
    assert.deepEqual(
      matchingQuoteReload.data.snapshot,
      matchingQuote.data.snapshot
    );
  const [quotesBeforeMinimumFailure] = await pool.query(
    'SELECT COUNT(*) AS total FROM booking_quotes'
  );
  const matchingQuoteRejected = await service.issueQuote(
    {
      resourceId,
      request: {
        arrival: '2040-12-29',
        departure: '2041-01-01',
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      }
    },
    'minimum-match-rejected',
    actor
  );
  // The transport succeeds while the quote operation returns a pricing failure.
  assert.equal(matchingQuoteRejected.ok, true);
  if (!matchingQuoteRejected.ok)
    throw new Error('minimum matching quote evaluation failed');
  assert.equal(matchingQuoteRejected.status, 200);
  assert.equal('snapshot' in matchingQuoteRejected.data, false);
  assert.equal(
    'code' in matchingQuoteRejected.data && matchingQuoteRejected.data.code,
    'minimum-stay'
  );
  const [quotesAfterMinimumFailure] = await pool.query(
    'SELECT COUNT(*) AS total FROM booking_quotes'
  );
  assert.deepEqual(quotesAfterMinimumFailure, quotesBeforeMinimumFailure);
  const hold = await service.createHold(
    { quoteId: issuedQuote.data.id, expiresAt: utcExpiry(60) },
    'hold-create-1',
    actor
  );
  assert.equal(hold.ok, true);
  if (!hold.ok) throw new Error('hold create failed');
  assert.equal(hold.status, 201);
  assert.equal(hold.data.state, 'active');
  assert.equal(hold.data.version, 1);
  const holdReplay = await service.createHold(
    { quoteId: issuedQuote.data.id, expiresAt: utcExpiry(60) },
    'hold-create-1',
    actor
  );
  assert.equal(holdReplay.ok, true);
  if (holdReplay.ok) assert.equal(holdReplay.replayed, true);
  const holdReplayConflict = await service.createHold(
    { quoteId: issuedQuote.data.id, expiresAt: utcExpiry(120) },
    'hold-create-1',
    actor
  );
  assert.equal(holdReplayConflict.ok, false);
  if (!holdReplayConflict.ok) assert.equal(holdReplayConflict.code, 'conflict');
  const duplicateQuoteHold = await service.createHold(
    { quoteId: issuedQuote.data.id, expiresAt: utcExpiry(120) },
    'hold-create-duplicate',
    actor
  );
  assert.equal(duplicateQuoteHold.ok, false);
  if (!duplicateQuoteHold.ok) assert.equal(duplicateQuoteHold.code, 'conflict');
  const holdExtended = await service.extendHold(
    {
      holdId: hold.data.id,
      lockVersion: hold.data.version,
      expiresAt: utcExpiry(120)
    },
    'hold-extend-1',
    actor
  );
  assert.equal(holdExtended.ok, true);
  if (!holdExtended.ok) throw new Error('hold extension failed');
  assert.equal(holdExtended.data.version, 2);
  const staleHoldExtension = await service.extendHold(
    {
      holdId: hold.data.id,
      lockVersion: hold.data.version,
      expiresAt: utcExpiry(180)
    },
    'hold-extend-stale',
    actor
  );
  assert.equal(staleHoldExtension.ok, false);
  if (!staleHoldExtension.ok)
    assert.equal(staleHoldExtension.code, 'booking.changed_elsewhere');
  const holdRead = await service.readHold({ holdId: hold.data.id }, actor);
  assert.equal(holdRead.ok, true);
  if (holdRead.ok) {
    assert.equal(holdRead.data.state, 'active');
    assert.equal(holdRead.data.expiresAt, utcExpiry(120));
  }
  const [holdAuditCountBeforeRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'booking.hold.create'"
  );
  const auditHoldQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-01-01',
          departure: '2027-01-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'quote-hold-audit',
      actor
    ),
    'hold audit quote'
  );
  assert.equal(auditHoldQuote.ok, true);
  await pool.query(
    "CREATE TRIGGER booking_runtime_fail_hold_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected hold audit failure'"
  );
  const holdAuditFailure = await service.createHold(
    { quoteId: auditHoldQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'hold-audit-failure',
    actor
  );
  assert.deepEqual(holdAuditFailure, {
    ok: false,
    status: 503,
    code: 'unavailable',
    message: 'Booking storage is unavailable.'
  });
  const [holdAuditRows] = await pool.query(
    'SELECT id FROM booking_holds WHERE quote_id = ?',
    [auditHoldQuote.data.id]
  );
  assert.equal((holdAuditRows as unknown[]).length, 0);
  const [holdAuditCountAfterRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'booking.hold.create'"
  );
  assert.equal(
    Number((holdAuditCountAfterRows[0] as { count: number | string }).count),
    Number((holdAuditCountBeforeRows[0] as { count: number | string }).count)
  );
  await pool.query('DROP TRIGGER booking_runtime_fail_hold_audit');
  const raceQuoteA = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2026-11-01',
          departure: '2026-11-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'hold-race-quote-a',
      actor
    ),
    'hold race quote A'
  );
  assert.equal(raceQuoteA.ok, true);
  const raceQuoteB = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2026-11-01',
          departure: '2026-11-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'hold-race-quote-b',
      actor
    ),
    'hold race quote B'
  );
  assert.equal(raceQuoteB.ok, true);
  const holdRacePool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: databaseName,
    connectionLimit: 2,
    timezone: 'Z'
  });
  try {
    const holdRaceDatabase = drizzle(holdRacePool, {
      schema: { ...coreSchema, ...bookingSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    const holdRaceService = createBookingAdminService({
      database: holdRaceDatabase,
      clock,
      idFactory: {
        next: () => `booking-hold-race-${String(++sequence).padStart(4, '0')}`
      }
    });
    const holdRace = await Promise.all([
      service.createHold(
        { quoteId: raceQuoteA.data.id, expiresAt: utcExpiry(24 * 60) },
        'hold-race-a',
        actor
      ),
      holdRaceService.createHold(
        { quoteId: raceQuoteB.data.id, expiresAt: utcExpiry(24 * 60) },
        'hold-race-b',
        actor
      )
    ]);
    assert.equal(holdRace.filter((item) => item.ok).length, 1);
    assert.equal(
      holdRace.filter((item) => !item.ok && item.code === 'conflict').length,
      1
    );
  } finally {
    await holdRacePool.end();
  }
  const quoteReplay = await service.issueQuote(
    {
      resourceId,
      request: {
        arrival: '2026-09-01',
        departure: '2026-09-03',
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      },
      offerExpiresAt: utcExpiry(7 * 24 * 60)
    },
    'quote-issue-1',
    actor
  );
  assert.equal(quoteReplay.ok, true);
  if (quoteReplay.ok) assert.equal(quoteReplay.replayed, true);
  const quoteInputConflict = await service.issueQuote(
    {
      resourceId,
      request: {
        arrival: '2026-09-01',
        departure: '2026-09-03',
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      },
      planId: 'caller-controlled'
    } as never,
    'quote-issue-invalid',
    actor
  );
  assert.equal(quoteInputConflict.ok, false);
  if (!quoteInputConflict.ok)
    assert.equal(quoteInputConflict.code, 'invalid-input');
  const blockedQuote = await service.issueQuote(
    {
      resourceId,
      request: {
        arrival: '2026-08-27',
        departure: '2026-08-28',
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      }
    },
    'quote-blocked',
    actor
  );
  assert.equal(blockedQuote.ok, false);
  if (!blockedQuote.ok) assert.equal(blockedQuote.code, 'conflict');
  const [quoteCountBeforeAuditFailureRows] = await pool.query(
    'SELECT COUNT(*) AS count FROM booking_quotes'
  );
  const quoteCountBeforeAuditFailure = Number(
    (quoteCountBeforeAuditFailureRows[0] as { count: number | string }).count
  );
  const [quoteAuditCountBeforeRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'booking.quote.issue'"
  );
  const quoteAuditCountBefore = Number(
    (quoteAuditCountBeforeRows[0] as { count: number | string }).count
  );
  await pool.query(
    "CREATE TRIGGER booking_runtime_fail_quote_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected quote audit failure'"
  );
  const quoteAuditFailure = await service.issueQuote(
    {
      resourceId,
      request: {
        arrival: '2026-09-04',
        departure: '2026-09-06',
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      }
    },
    'quote-audit-failure',
    actor
  );
  assert.deepEqual(quoteAuditFailure, {
    ok: false,
    status: 503,
    code: 'unavailable',
    message: 'Booking storage is unavailable.'
  });
  const [quoteCountAfterAuditFailureRows] = await pool.query(
    'SELECT COUNT(*) AS count FROM booking_quotes'
  );
  assert.equal(
    Number(
      (quoteCountAfterAuditFailureRows[0] as { count: number | string }).count
    ),
    quoteCountBeforeAuditFailure
  );
  const [quoteAuditReceiptRows] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE request_id = 'quote-audit-failure'"
  );
  assert.equal((quoteAuditReceiptRows as unknown[]).length, 0);
  const [quoteAuditCountAfterRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'booking.quote.issue'"
  );
  assert.equal(
    Number((quoteAuditCountAfterRows[0] as { count: number | string }).count),
    quoteAuditCountBefore
  );
  await pool.query('DROP TRIGGER booking_runtime_fail_quote_audit');

  const expiredQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-02-01',
          departure: '2027-02-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'expired-quote',
      actor
    ),
    'expired-hold quote'
  );
  assert.equal(expiredQuote.ok, true);
  const expiredAt = new Date(utcBaseline.getTime() - 60_000);
  const expiredCreatedAt = new Date(expiredAt.getTime() - 60_000);
  await pool.query(
    "INSERT INTO booking_holds (id, resource_id, quote_id, quote_snapshot_hash, arrival, departure, state, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)",
    [
      'expired-hold',
      resourceId,
      expiredQuote.data.id,
      expiredQuote.data.snapshotHash,
      '2027-02-01',
      '2027-02-03',
      expiredAt,
      expiredCreatedAt,
      expiredCreatedAt
    ]
  );
  const expiredRead = await service.readHold({ holdId: 'expired-hold' }, actor);
  assert.equal(expiredRead.ok, true);
  if (expiredRead.ok) assert.equal(expiredRead.data.state, 'expired');
  const replacementQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-02-01',
          departure: '2027-02-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'expired-replacement-quote',
      actor
    ),
    'expired-hold replacement quote'
  );
  assert.equal(replacementQuote.ok, true);
  const replacementHold = await service.createHold(
    { quoteId: replacementQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'expired-replacement-hold',
    actor
  );
  assert.equal(replacementHold.ok, true);
  if (!replacementHold.ok)
    throw new Error('expired-hold replacement hold failed');
  const replacementRelease = await service.releaseHold(
    {
      holdId: replacementHold.data.id,
      lockVersion: replacementHold.data.version
    },
    'expired-replacement-release',
    actor
  );
  assert.equal(replacementRelease.ok, true);

  const blockedHoldQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-03-01',
          departure: '2027-03-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'blocked-hold-quote',
      actor
    ),
    'blocked-hold quote'
  );
  assert.equal(blockedHoldQuote.ok, true);
  const blockedHold = await service.createHold(
    { quoteId: blockedHoldQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'blocked-hold-create',
    actor
  );
  assert.equal(blockedHold.ok, true);
  if (!blockedHold.ok) throw new Error('blocked-hold create failed');
  const blockedIntake = await preparedIntake(blockedHold.data, 'blocked-hold', {
    specialWishes: 'Late arrival'
  });
  const activeHoldOverlapQuote = await service.issueQuote(
    {
      resourceId,
      request: {
        arrival: '2027-03-01',
        departure: '2027-03-03',
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      }
    },
    'active-hold-overlap-quote',
    actor
  );
  assert.equal(activeHoldOverlapQuote.ok, false);
  if (!activeHoldOverlapQuote.ok)
    assert.equal(activeHoldOverlapQuote.code, 'conflict');
  const laterBlock = await service.createBlock(
    {
      resourceId,
      origin: 'manual',
      sourceCode: 'manual',
      sourceKey: 'later-block',
      startDate: '2027-03-02',
      endDate: '2027-03-04'
    },
    'later-block-create',
    actor
  );
  assert.equal(laterBlock.ok, true);
  const blockedExtension = await service.extendHold(
    {
      holdId: blockedHold.data.id,
      lockVersion: blockedHold.data.version,
      expiresAt: utcExpiry(36 * 60)
    },
    'later-block-extend',
    actor
  );
  assert.equal(blockedExtension.ok, false);
  if (!blockedExtension.ok) assert.equal(blockedExtension.code, 'conflict');
  const blockedConfirmation = await intakeService.confirmReservation(
    {
      intakeId: blockedIntake.prepared.id,
      lockVersion: blockedIntake.prepared.version
    },
    'later-block-confirm',
    systemActor
  );
  assert.equal(blockedConfirmation.ok, false);
  if (!blockedConfirmation.ok)
    assert.equal(blockedConfirmation.code, 'conflict');
  const blockedRelease = await service.releaseHold(
    { holdId: blockedHold.data.id, lockVersion: blockedHold.data.version },
    'later-block-release',
    actor
  );
  assert.equal(blockedRelease.ok, true);

  const confirmationRaceQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-04-01',
          departure: '2027-04-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'confirmation-race-quote',
      actor
    ),
    'confirmation race quote'
  );
  assert.equal(confirmationRaceQuote.ok, true);
  const confirmationRaceHold = await service.createHold(
    { quoteId: confirmationRaceQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'confirmation-race-hold',
    actor
  );
  assert.equal(confirmationRaceHold.ok, true);
  if (!confirmationRaceHold.ok)
    throw new Error('confirmation race hold failed');
  const confirmationRaceIntake = await preparedIntake(
    confirmationRaceHold.data,
    'confirmation-race',
    { specialWishes: 'No stairs', assertReplay: true }
  );
  const staleIntakeConfirmation = await service.confirmReservation(
    {
      intakeId: confirmationRaceIntake.prepared.id,
      lockVersion: confirmationRaceIntake.begin.version
    },
    'confirmation-race-stale-intake',
    actor
  );
  assert.deepEqual(staleIntakeConfirmation, {
    ok: false,
    status: 409,
    code: 'booking.changed_elsewhere',
    message:
      'Booking record changed after it was read. Read it again before retrying.'
  });
  const allowedHoldExtension = await service.extendHold(
    {
      holdId: confirmationRaceHold.data.id,
      lockVersion: confirmationRaceHold.data.version,
      expiresAt: utcExpiry(36 * 60)
    },
    'confirmation-race-extend',
    actor
  );
  assert.equal(allowedHoldExtension.ok, true);
  if (!allowedHoldExtension.ok)
    throw new Error('prepared-intake hold extension failed');
  const preparedAfterHoldExtension = await intakeService.confirmReservation(
    {
      intakeId: confirmationRaceIntake.prepared.id,
      lockVersion: confirmationRaceIntake.prepared.version
    },
    'confirmation-race-confirm',
    systemActor
  );
  assert.equal(preparedAfterHoldExtension.ok, true);
  if (!preparedAfterHoldExtension.ok)
    throw new Error(
      'prepared-intake confirmation failed after allowed hold extension'
    );
  const [systemAuditRows] = await pool.query(
    'SELECT actor_id, ip_address, action, payload FROM audit_events WHERE entity_id = ? ORDER BY created_at, id',
    [confirmationRaceIntake.prepared.id]
  );
  const expectedSystemAuditKeys: Record<string, readonly string[]> = {
    'booking.reservation-intake.begin': [
      'holdId',
      'quoteId',
      'surface',
      'outcome',
      'version'
    ],
    'booking.reservation-intake.prepare': [
      'holdId',
      'quoteId',
      'legalReceiptCount',
      'specialWishes',
      'surface',
      'outcome',
      'version'
    ],
    'booking.reservation-intake.confirm': [
      'holdId',
      'quoteId',
      'legalReceiptCount',
      'reservationId',
      'surface',
      'outcome',
      'version'
    ]
  };
  const systemAuditEntries = systemAuditRows as Array<{
    actor_id: string;
    ip_address: string | null;
    action: string;
    payload: unknown;
  }>;
  assert.equal(systemAuditEntries.length, 3);
  for (const entry of systemAuditEntries) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(
        expectedSystemAuditKeys,
        entry.action
      ),
      true
    );
    assert.equal(entry.actor_id, systemActor.systemActorId);
    assert.equal(entry.ip_address, null);
    const payload =
      typeof entry.payload === 'string'
        ? (JSON.parse(entry.payload) as Record<string, unknown>)
        : (entry.payload as Record<string, unknown>);
    assert.deepEqual(
      Object.keys(payload).sort(),
      [...(expectedSystemAuditKeys[entry.action] ?? [])].sort()
    );
    assert.equal(payload.surface, 'system');
    assert.equal(typeof payload.outcome, 'string');
    assert.equal(typeof payload.version, 'number');
  }
  const piiMarkers = [
    confirmationRaceIntake.guest.givenName,
    confirmationRaceIntake.guest.familyName,
    confirmationRaceIntake.guest.email,
    confirmationRaceIntake.guest.phone,
    confirmationRaceIntake.guest.address.streetAddress,
    confirmationRaceIntake.guest.address.postalCode,
    confirmationRaceIntake.guest.address.locality,
    ...(confirmationRaceIntake.wishes === undefined
      ? []
      : [confirmationRaceIntake.wishes])
  ];
  const [systemCommandRows] = await pool.query(
    'SELECT operation_id, request_id, request_hash, entity_type, entity_id, outcome FROM booking_command_receipts WHERE entity_id IN (?, ?)',
    [confirmationRaceIntake.prepared.id, preparedAfterHoldExtension.data.id]
  );
  const serializedSystemCommands = JSON.stringify(systemCommandRows);
  const [systemAuditEvidenceRows] = await pool.query(
    "SELECT action, payload FROM audit_events WHERE entity_id IN (?, ?, ?) OR (action = 'booking.reservation-intake.confirm' AND entity_id = ?)",
    [
      confirmationRaceIntake.prepared.id,
      preparedAfterHoldExtension.data.id,
      confirmationRaceHold.data.id,
      confirmationRaceIntake.prepared.id
    ]
  );
  const serializedSystemAudit = JSON.stringify(systemAuditEvidenceRows);
  for (const marker of piiMarkers) {
    assert.equal(serializedSystemCommands.includes(marker), false);
    assert.equal(serializedSystemAudit.includes(marker), false);
  }
  const [guestEvidenceRows] = await pool.query(
    'SELECT snapshot_id FROM booking_reservation_guest_snapshots WHERE intake_id = ?',
    [confirmationRaceIntake.prepared.id]
  );
  assert.equal((guestEvidenceRows as unknown[]).length, 1);
  const deletedGuestSnapshotId = (
    guestEvidenceRows[0] as { snapshot_id: string }
  ).snapshot_id;
  assert.match(deletedGuestSnapshotId, /^[A-Za-z0-9_-]{32}$/u);
  const [intakeEvidenceRows] = await pool.query(
    'SELECT snapshot FROM booking_reservation_intakes WHERE id = ?',
    [confirmationRaceIntake.prepared.id]
  );
  const intakeSnapshotValue = (intakeEvidenceRows[0] as { snapshot: unknown })
    .snapshot;
  const intakeSnapshot = (
    typeof intakeSnapshotValue === 'string'
      ? JSON.parse(intakeSnapshotValue)
      : intakeSnapshotValue
  ) as {
    guestSnapshotHash: string;
    legalReceiptReferences: readonly { snapshotHash: string }[];
    partyId: string;
    partyVersion: number;
  };
  const [prepareReceiptRows] = await pool.query(
    "SELECT request_hash FROM booking_command_receipts WHERE operation_id = 'booking.reservation-intake.prepare' AND request_id = ?",
    ['intake-prepare-confirmation-race']
  );
  assert.equal((prepareReceiptRows as unknown[]).length, 1);
  const durablePrepareRequestHash = (
    prepareReceiptRows[0] as { request_hash: string }
  ).request_hash;
  const erasedWishes = confirmationRaceIntake.wishes;
  if (typeof erasedWishes !== 'string')
    throw new Error('expected erasure-test wishes');
  const guessedWishesHash = createHash('sha256')
    .update('carlinacms.booking.special-wishes.v1\0', 'utf8')
    .update(JSON.stringify(erasedWishes), 'utf8')
    .digest('hex');
  const guessedEvidenceFingerprint = legacyPublicFingerprint(
    'booking.reservation-intake.prepare.evidence',
    {
      intakeId: confirmationRaceIntake.prepared.id,
      lockVersion: confirmationRaceIntake.begin.version,
      partyId: intakeSnapshot.partyId,
      partyVersion: intakeSnapshot.partyVersion,
      guestSnapshotHash: intakeSnapshot.guestSnapshotHash,
      legalReceiptHashes: intakeSnapshot.legalReceiptReferences.map(
        (reference) => reference.snapshotHash
      ),
      specialWishesHash: guessedWishesHash
    }
  );
  const guessedPrepareRequestHash = legacyPublicFingerprint(
    'booking.reservation-intake.prepare',
    {
      intakeId: confirmationRaceIntake.prepared.id,
      lockVersion: confirmationRaceIntake.begin.version,
      partyId: intakeSnapshot.partyId,
      partyVersion: intakeSnapshot.partyVersion,
      evidenceFingerprint: guessedEvidenceFingerprint
    }
  );
  assert.notEqual(guessedPrepareRequestHash, durablePrepareRequestHash);
  await pool.query(
    'DELETE FROM booking_reservation_special_wishes WHERE intake_id = ?',
    [confirmationRaceIntake.prepared.id]
  );
  await pool.query(
    'DELETE FROM booking_reservation_guest_snapshots WHERE intake_id = ?',
    [confirmationRaceIntake.prepared.id]
  );
  const [survivingEvidenceRows] = await pool.query(
    `SELECT i.snapshot, r.intake_snapshot_hash, c.request_hash, a.payload
       FROM booking_reservation_intakes i
       JOIN booking_reservations r ON r.intake_id = i.id
       LEFT JOIN booking_command_receipts c ON c.entity_id IN (i.id, r.id)
       LEFT JOIN audit_events a ON a.entity_id IN (i.id, r.id)
      WHERE i.id = ?`,
    [confirmationRaceIntake.prepared.id]
  );
  const serializedSurvivingEvidence = JSON.stringify(survivingEvidenceRows);
  for (const marker of [...piiMarkers, deletedGuestSnapshotId]) {
    assert.equal(serializedSurvivingEvidence.includes(marker), false);
  }

  const reservationQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-05-01',
          departure: '2027-05-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'reservation-race-quote',
      actor
    ),
    'reservation race quote'
  );
  assert.equal(reservationQuote.ok, true);
  const reservationHold = await service.createHold(
    { quoteId: reservationQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'reservation-race-hold',
    actor
  );
  assert.equal(reservationHold.ok, true);
  if (!reservationHold.ok) throw new Error('reservation race hold failed');
  const reservationIntake = await preparedIntake(
    reservationHold.data,
    'reservation-race'
  );
  const sameConfirmPool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: databaseName,
    connectionLimit: 2,
    timezone: 'Z'
  });
  try {
    const sameConfirmDatabase = drizzle(sameConfirmPool, {
      schema: { ...coreSchema, ...bookingSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    const sameConfirmService = createBookingAdminService({
      database: sameConfirmDatabase,
      clock,
      idFactory: {
        next: () =>
          `booking-same-confirm-${String(++sequence).padStart(4, '0')}`
      }
    });
    const sameConfirm = await Promise.all([
      intakeService.confirmReservation(
        {
          intakeId: reservationIntake.prepared.id,
          lockVersion: reservationIntake.prepared.version
        },
        'reservation-confirm-a',
        systemActor
      ),
      sameConfirmService.confirmReservation(
        {
          intakeId: reservationIntake.prepared.id,
          lockVersion: reservationIntake.prepared.version
        },
        'reservation-confirm-b',
        actor
      )
    ]);
    assert.equal(sameConfirm.filter((item) => item.ok).length, 1);
    assert.equal(
      sameConfirm.filter((item) => !item.ok && item.code === 'conflict').length,
      1
    );
    const [sameConfirmRows] = await pool.query(
      'SELECT id, state, intake_id, intake_snapshot_hash FROM booking_reservations WHERE hold_id = ?',
      [reservationHold.data.id]
    );
    assert.equal((sameConfirmRows as unknown[]).length, 1);
    assert.equal((sameConfirmRows[0] as { state: string }).state, 'confirmed');
    assert.equal(
      (sameConfirmRows[0] as { intake_id: string }).intake_id,
      reservationIntake.prepared.id
    );
    assert.equal(
      typeof (sameConfirmRows[0] as { intake_snapshot_hash: string })
        .intake_snapshot_hash,
      'string'
    );
    const winningReservationId = (sameConfirmRows[0] as { id: string }).id;
    const winningReservation = await service.readReservation(
      { reservationId: winningReservationId },
      actor
    );
    assert.equal(winningReservation.ok, true);
    if (winningReservation.ok) {
      assert.equal(
        winningReservation.data.intakeId,
        reservationIntake.prepared.id
      );
      assert.equal(
        winningReservation.data.intakeSnapshotHash,
        (sameConfirmRows[0] as { intake_snapshot_hash: string })
          .intake_snapshot_hash
      );
    }
  } finally {
    await sameConfirmPool.end();
  }
  const confirmedReservationOverlapQuote = await service.issueQuote(
    {
      resourceId,
      request: {
        arrival: '2027-05-01',
        departure: '2027-05-03',
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      }
    },
    'confirmed-reservation-overlap-quote',
    actor
  );
  assert.equal(confirmedReservationOverlapQuote.ok, false);
  if (!confirmedReservationOverlapQuote.ok)
    assert.equal(confirmedReservationOverlapQuote.code, 'conflict');

  // These reservations were confirmed through the real intake path above.
  // Give the two owned fixtures distinct microseconds in the same public
  // millisecond so the cursor must resolve its exact stored timestamp by ID.
  const [reservationPaginationFixtureRows] = await pool.query(
    'SELECT id FROM booking_reservations WHERE intake_id IN (?, ?)',
    [confirmationRaceIntake.prepared.id, reservationIntake.prepared.id]
  );
  const reservationPaginationFixtureIds = (
    reservationPaginationFixtureRows as Array<{ id: string }>
  ).map((row) => row.id);
  assert.equal(reservationPaginationFixtureIds.length, 2);
  const reservationPaginationTimestamps = [
    '2035-04-05 06:07:08.009900',
    '2035-04-05 06:07:08.009100'
  ];
  for (const [index, id] of reservationPaginationFixtureIds.entries()) {
    const timestamp = reservationPaginationTimestamps[index];
    if (!timestamp)
      throw new Error('reservation pagination timestamp fixture is missing');
    await pool.query(
      'UPDATE booking_reservations SET confirmed_at = ?, created_at = ?, updated_at = ? WHERE id = ?',
      [timestamp, timestamp, timestamp, id]
    );
  }
  const [orderedReservationPaginationFixtureRows] = await pool.query(
    "SELECT id, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS raw_created_at FROM booking_reservations WHERE id IN (?, ?) ORDER BY created_at DESC, id DESC",
    reservationPaginationFixtureIds
  );
  const orderedReservationPaginationFixtures =
    orderedReservationPaginationFixtureRows as Array<{
      id: string;
      raw_created_at: string;
    }>;
  const expectedReservationPaginationIds =
    orderedReservationPaginationFixtures.map((row) => row.id);
  assert.deepEqual(
    orderedReservationPaginationFixtures.map((row) => row.raw_created_at),
    [reservationPaginationTimestamps[0], reservationPaginationTimestamps[1]]
  );
  const firstReservationPage = await service.listReservations(
    { resourceId, limit: 1 },
    actor
  );
  assert.equal(firstReservationPage.ok, true);
  if (!firstReservationPage.ok)
    throw new Error('first reservation pagination page failed');
  assert.equal(firstReservationPage.data.length, 1);
  assert.equal(
    firstReservationPage.data[0].id,
    expectedReservationPaginationIds[0]
  );
  assert.equal(
    firstReservationPage.data[0].createdAt,
    '2035-04-05T06:07:08.009Z'
  );
  const secondReservationPage = await service.listReservations(
    {
      resourceId,
      limit: 1,
      before: {
        createdAt: firstReservationPage.data[0].createdAt,
        id: firstReservationPage.data[0].id
      }
    },
    actor
  );
  assert.equal(secondReservationPage.ok, true);
  if (!secondReservationPage.ok)
    throw new Error('second reservation pagination page failed');
  assert.equal(secondReservationPage.data.length, 1);
  assert.equal(
    secondReservationPage.data[0].id,
    expectedReservationPaginationIds[1]
  );
  assert.equal(
    secondReservationPage.data[0].createdAt,
    '2035-04-05T06:07:08.009Z'
  );
  assert.notEqual(
    secondReservationPage.data[0].id,
    firstReservationPage.data[0].id
  );
  const mismatchedReservationCursor = await service.listReservations(
    {
      resourceId,
      limit: 1,
      before: {
        createdAt: '2035-04-05T06:07:08.008Z',
        id: firstReservationPage.data[0].id
      }
    },
    actor
  );
  assert.equal(mismatchedReservationCursor.ok, false);
  if (!mismatchedReservationCursor.ok)
    assert.equal(mismatchedReservationCursor.code, 'not-found');
  await pool.query(
    'UPDATE booking_reservations SET confirmed_at = ?, created_at = ?, updated_at = ? WHERE id IN (?, ?)',
    [
      reservationPaginationTimestamps[0],
      reservationPaginationTimestamps[0],
      reservationPaginationTimestamps[0],
      ...reservationPaginationFixtureIds
    ]
  );
  const [tiedRows] = await pool.query(
    'SELECT id FROM booking_reservations WHERE id IN (?, ?) ORDER BY created_at DESC, id DESC',
    reservationPaginationFixtureIds
  );
  const tiedIds = (tiedRows as Array<{ id: string }>).map((row) => row.id);
  const tiedFirst = await service.listReservations(
    { resourceId, limit: 1 },
    actor
  );
  assert.equal(tiedFirst.ok, true);
  if (!tiedFirst.ok) throw new Error('tied reservation page failed');
  assert.equal(tiedFirst.data[0]?.id, tiedIds[0]);
  const tiedSecond = await service.listReservations(
    {
      resourceId,
      limit: 1,
      before: {
        createdAt: tiedFirst.data[0].createdAt,
        id: tiedFirst.data[0].id
      }
    },
    actor
  );
  assert.equal(tiedSecond.ok, true);
  if (!tiedSecond.ok) throw new Error('tied reservation cursor failed');
  assert.equal(tiedSecond.data[0]?.id, tiedIds[1]);

  const reservationAuditQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-06-01',
          departure: '2027-06-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'reservation-audit-quote',
      actor
    ),
    'reservation audit quote'
  );
  assert.equal(reservationAuditQuote.ok, true);
  const reservationAuditHold = await service.createHold(
    { quoteId: reservationAuditQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'reservation-audit-hold',
    actor
  );
  assert.equal(reservationAuditHold.ok, true);
  if (!reservationAuditHold.ok)
    throw new Error('reservation audit hold failed');
  const reservationAuditIntake = await preparedIntake(
    reservationAuditHold.data,
    'reservation-audit'
  );
  const reservationAuditIntakeBefore =
    await intakeService.readReservationIntake(
      { intakeId: reservationAuditIntake.prepared.id },
      systemActor
    );
  assert.equal(reservationAuditIntakeBefore.ok, true);
  if (!reservationAuditIntakeBefore.ok)
    throw new Error('reservation audit intake read failed');
  const [reservationAuditCountBeforeRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM audit_events WHERE action IN ('booking.reservation-intake.confirm', 'booking.hold.confirm', 'booking.reservation.confirm')"
  );
  const reservationAuditCountBefore = Number(
    (reservationAuditCountBeforeRows[0] as { count: number | string }).count
  );
  const [reservationAuditReceiptBeforeRows] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE request_id = 'reservation-audit-failure'"
  );
  const reservationAuditHoldBefore = await service.readHold(
    { holdId: reservationAuditHold.data.id },
    actor
  );
  assert.equal(reservationAuditHoldBefore.ok, true);
  if (!reservationAuditHoldBefore.ok)
    throw new Error('reservation audit hold read failed');
  await pool.query(
    "CREATE TRIGGER booking_runtime_fail_reservation_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected reservation audit failure'"
  );
  try {
    const reservationAuditFailure = await intakeService.confirmReservation(
      {
        intakeId: reservationAuditIntake.prepared.id,
        lockVersion: reservationAuditIntake.prepared.version
      },
      'reservation-audit-failure',
      systemActor
    );
    assert.deepEqual(reservationAuditFailure, {
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Booking storage is unavailable.'
    });
  } finally {
    await pool.query('DROP TRIGGER booking_runtime_fail_reservation_audit');
  }
  const [reservationAuditRows] = await pool.query(
    'SELECT id FROM booking_reservations WHERE hold_id = ?',
    [reservationAuditHold.data.id]
  );
  assert.equal((reservationAuditRows as unknown[]).length, 0);
  const reservationAuditHoldAfter = await service.readHold(
    { holdId: reservationAuditHold.data.id },
    actor
  );
  assert.deepEqual(reservationAuditHoldAfter, reservationAuditHoldBefore);
  const reservationAuditIntakeAfter = await intakeService.readReservationIntake(
    { intakeId: reservationAuditIntake.prepared.id },
    systemActor
  );
  assert.deepEqual(reservationAuditIntakeAfter, reservationAuditIntakeBefore);
  const [reservationAuditReceiptAfterRows] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE request_id = 'reservation-audit-failure'"
  );
  assert.equal(
    (reservationAuditReceiptAfterRows as unknown[]).length,
    (reservationAuditReceiptBeforeRows as unknown[]).length
  );
  const [reservationAuditCountAfterRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM audit_events WHERE action IN ('booking.reservation-intake.confirm', 'booking.hold.confirm', 'booking.reservation.confirm')"
  );
  assert.equal(
    Number(
      (reservationAuditCountAfterRows[0] as { count: number | string }).count
    ),
    reservationAuditCountBefore
  );

  const corruptionQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-07-01',
          departure: '2027-07-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'corruption-intake-quote',
      actor
    ),
    'corruption intake quote'
  );
  assert.equal(corruptionQuote.ok, true);
  const corruptionHold = await service.createHold(
    { quoteId: corruptionQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'corruption-intake-hold',
    actor
  );
  assert.equal(corruptionHold.ok, true);
  if (!corruptionHold.ok) throw new Error('corruption intake hold failed');
  const corruptionIntake = await preparedIntake(
    corruptionHold.data,
    'corruption-intake',
    { specialWishes: 'Quiet room' }
  );
  const corruptionHoldBefore = await service.readHold(
    { holdId: corruptionHold.data.id },
    actor
  );
  assert.equal(corruptionHoldBefore.ok, true);
  if (!corruptionHoldBefore.ok)
    throw new Error('corruption intake hold read failed');
  const corruptionIntakeBefore = await intakeService.readReservationIntake(
    { intakeId: corruptionIntake.prepared.id },
    systemActor
  );
  assert.equal(corruptionIntakeBefore.ok, true);
  if (!corruptionIntakeBefore.ok)
    throw new Error('corruption intake read failed');

  if (parsed.protocol === 'mariadb:') {
    const corruptionConnection = await pool.getConnection();
    try {
      // MariaDB exposes a session-local switch that lets the verifier inject
      // otherwise-impossible corrupt rows. MySQL has no equivalent switch;
      // its normal runtime coverage continues below.
      await corruptionConnection.query(
        'SET SESSION check_constraint_checks = OFF'
      );
      await corruptionConnection.query(
        "UPDATE booking_quotes SET payment = 'cash' WHERE id = ?",
        [issuedQuote.data.id]
      );
      const corruptPaymentRead = await service.readQuote(
        { quoteId: issuedQuote.data.id },
        actor
      );
      assert.deepEqual(corruptPaymentRead, {
        ok: false,
        status: 503,
        code: 'unavailable',
        message: 'Booking storage is unavailable.'
      });
      await corruptionConnection.query(
        "UPDATE booking_quotes SET payment = 'deposit' WHERE id = ?",
        [issuedQuote.data.id]
      );
      await corruptionConnection.query(
        "UPDATE booking_quotes SET snapshot = JSON_OBJECT('blob', REPEAT('x', 8388609)) WHERE id = ?",
        [issuedQuote.data.id]
      );
      const oversizedSnapshotRead = await service.readQuote(
        { quoteId: issuedQuote.data.id },
        actor
      );
      assert.deepEqual(oversizedSnapshotRead, {
        ok: false,
        status: 503,
        code: 'unavailable',
        message: 'Booking storage is unavailable.'
      });
      const oversizedSnapshotList = await service.listQuotes(
        { limit: 100 },
        actor
      );
      assert.deepEqual(oversizedSnapshotList, {
        ok: false,
        status: 503,
        code: 'unavailable',
        message: 'Booking storage is unavailable.'
      });
      await corruptionConnection.query(
        'UPDATE booking_quotes SET snapshot = ? WHERE id = ?',
        [JSON.stringify(issuedQuote.data.snapshot), issuedQuote.data.id]
      );

      const originalEmail = corruptionIntake.guest.email;
      const originalDocumentCode = corruptionIntake.legal.receipt.documentCode;
      try {
        await corruptionConnection.query(
          'UPDATE booking_reservation_guest_snapshots SET email = ? WHERE intake_id = ?',
          ['corrupted@example.invalid', corruptionIntake.prepared.id]
        );
        const corruptGuestConfirmation = await intakeService.confirmReservation(
          {
            intakeId: corruptionIntake.prepared.id,
            lockVersion: corruptionIntake.prepared.version
          },
          'corruption-intake-guest-confirm',
          systemActor
        );
        assert.deepEqual(corruptGuestConfirmation, {
          ok: false,
          status: 503,
          code: 'unavailable',
          message: 'Booking storage is unavailable.'
        });
        const [corruptGuestReservations] = await pool.query(
          'SELECT id FROM booking_reservations WHERE intake_id = ?',
          [corruptionIntake.prepared.id]
        );
        assert.equal((corruptGuestReservations as unknown[]).length, 0);
        const corruptGuestHoldAfter = await service.readHold(
          { holdId: corruptionHold.data.id },
          actor
        );
        assert.deepEqual(corruptGuestHoldAfter, corruptionHoldBefore);
        const corruptGuestIntakeAfter =
          await intakeService.readReservationIntake(
            { intakeId: corruptionIntake.prepared.id },
            systemActor
          );
        assert.deepEqual(corruptGuestIntakeAfter, corruptionIntakeBefore);
        await corruptionConnection.query(
          'UPDATE booking_reservation_guest_snapshots SET email = ? WHERE intake_id = ?',
          [originalEmail, corruptionIntake.prepared.id]
        );

        await corruptionConnection.query(
          'UPDATE booking_reservation_legal_receipt_snapshots SET document_code = ? WHERE intake_id = ?',
          ['corrupted-terms', corruptionIntake.prepared.id]
        );
        const corruptLegalConfirmation = await intakeService.confirmReservation(
          {
            intakeId: corruptionIntake.prepared.id,
            lockVersion: corruptionIntake.prepared.version
          },
          'corruption-intake-legal-confirm',
          systemActor
        );
        assert.deepEqual(corruptLegalConfirmation, {
          ok: false,
          status: 503,
          code: 'unavailable',
          message: 'Booking storage is unavailable.'
        });
        const [corruptLegalReservations] = await pool.query(
          'SELECT id FROM booking_reservations WHERE intake_id = ?',
          [corruptionIntake.prepared.id]
        );
        assert.equal((corruptLegalReservations as unknown[]).length, 0);
        const corruptLegalHoldAfter = await service.readHold(
          { holdId: corruptionHold.data.id },
          actor
        );
        assert.deepEqual(corruptLegalHoldAfter, corruptionHoldBefore);
        const corruptLegalIntakeAfter =
          await intakeService.readReservationIntake(
            { intakeId: corruptionIntake.prepared.id },
            systemActor
          );
        assert.deepEqual(corruptLegalIntakeAfter, corruptionIntakeBefore);
      } finally {
        await corruptionConnection.query(
          'UPDATE booking_reservation_guest_snapshots SET email = ? WHERE intake_id = ?',
          [originalEmail, corruptionIntake.prepared.id]
        );
        await corruptionConnection.query(
          'UPDATE booking_reservation_legal_receipt_snapshots SET document_code = ? WHERE intake_id = ?',
          [originalDocumentCode, corruptionIntake.prepared.id]
        );
      }
    } finally {
      await corruptionConnection.query(
        'SET SESSION check_constraint_checks = ON'
      );
      corruptionConnection.release();
    }
  }
  const restoredQuote = await service.readQuote(
    { quoteId: issuedQuote.data.id },
    actor
  );
  assert.equal(restoredQuote.ok, true);
  const activeCurrencyConflict = await service.updateResource(
    resourceId,
    { ...resourceInput, label: 'Currency change', currency: 'EUR' },
    updated.ok ? updated.data.version : 2,
    'pricing-currency-update',
    actor
  );
  assert.equal(activeCurrencyConflict.ok, false);
  if (!activeCurrencyConflict.ok)
    assert.equal(activeCurrencyConflict.code, 'conflict');
  const activeArchiveConflict = await service.archiveResource(
    resourceId,
    published.ok ? published.data.version : 3,
    'pricing-archive',
    actor
  );
  assert.equal(activeArchiveConflict.ok, false);
  if (!activeArchiveConflict.ok)
    assert.equal(activeArchiveConflict.code, 'conflict');
  const secondDraft = await service.createPricingPlanDraft(
    { resourceId, label: 'Replacement pricing', currency: 'PLN' },
    'pricing-draft-2',
    actor
  );
  assert.equal(secondDraft.ok, true);
  if (!secondDraft.ok) throw new Error('second pricing draft failed');
  const secondRules = await service.replacePricingPlanRules(
    {
      planId: secondDraft.data.id,
      lockVersion: secondDraft.data.version,
      rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 120 }]
    },
    'pricing-rules-3',
    actor
  );
  assert.equal(secondRules.ok, true);
  if (!secondRules.ok) throw new Error('second pricing rules failed');
  const secondPublished = await service.publishPricingPlan(
    { planId: secondDraft.data.id, lockVersion: secondRules.data.version },
    'pricing-publish-2',
    actor
  );
  assert.equal(secondPublished.ok, true);
  if (!secondPublished.ok) throw new Error('second pricing publish failed');
  const quoteAfterPlanChange = await service.readQuote(
    { quoteId: issuedQuote.ok ? issuedQuote.data.id : 'missing' },
    actor
  );
  assert.equal(quoteAfterPlanChange.ok, true);
  if (quoteAfterPlanChange.ok) {
    assert.equal(
      quoteAfterPlanChange.data.snapshot.pricingPlan.id,
      published.data.id
    );
    assert.equal(
      quoteAfterPlanChange.data.snapshot.evaluation.grandTotalMinor,
      issuedQuote.ok
        ? issuedQuote.data.snapshot.evaluation.grandTotalMinor
        : 400
    );
  }
  const [activePlans] = await pool.query(
    "SELECT id FROM booking_pricing_plans WHERE resource_id = ? AND state = 'active'",
    [resourceId]
  );
  assert.equal((activePlans as unknown[]).length, 1);
  const retired = await service.retirePricingPlan(
    { planId: secondDraft.data.id, lockVersion: secondPublished.data.version },
    'pricing-retire-1',
    actor
  );
  assert.equal(retired.ok, true);
  if (!retired.ok) throw new Error('pricing retire failed');
  const archivedDraftResource = await service.createResource(
    {
      ...resourceInput,
      code: 'archived-draft',
      label: 'Archived draft resource'
    },
    'archived-draft-resource',
    actor
  );
  assert.equal(archivedDraftResource.ok, true);
  if (!archivedDraftResource.ok)
    throw new Error('archived draft resource create failed');
  const archivedDraft = await service.createPricingPlanDraft(
    {
      resourceId: archivedDraftResource.data.id,
      label: 'Never publishable',
      currency: 'PLN'
    },
    'archived-draft-plan',
    actor
  );
  assert.equal(archivedDraft.ok, true);
  if (!archivedDraft.ok) throw new Error('archived draft plan create failed');
  const archived = await service.archiveResource(
    archivedDraftResource.data.id,
    archivedDraftResource.data.version,
    'archived-draft-archive',
    actor
  );
  assert.equal(archived.ok, true);
  if (!archived.ok) throw new Error('archived draft resource archive failed');
  const archivedDraftReplacement = await service.replacePricingPlanRules(
    {
      planId: archivedDraft.data.id,
      lockVersion: archivedDraft.data.version,
      rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 100 }]
    },
    'archived-draft-replace',
    actor
  );
  assert.equal(archivedDraftReplacement.ok, false);
  if (!archivedDraftReplacement.ok)
    assert.equal(archivedDraftReplacement.code, 'conflict');
  const secondPool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: databaseName,
    connectionLimit: 2,
    timezone: 'Z'
  });
  try {
    const secondDatabase = drizzle(secondPool, {
      schema: { ...coreSchema, ...bookingSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    const concurrent = createBookingAdminService({
      database: secondDatabase,
      clock,
      idFactory: {
        next: () => `booking-concurrent-${String(++sequence).padStart(4, '0')}`
      }
    });
    const quoteRaceBaseDraft = await service.createPricingPlanDraft(
      { resourceId, label: 'Quote race base', currency: 'PLN' },
      'quote-race-base-draft',
      actor
    );
    assert.equal(quoteRaceBaseDraft.ok, true);
    if (!quoteRaceBaseDraft.ok) throw new Error('quote race base draft failed');
    const quoteRaceBaseRules = await service.replacePricingPlanRules(
      {
        planId: quoteRaceBaseDraft.data.id,
        lockVersion: quoteRaceBaseDraft.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 210 }]
      },
      'quote-race-base-rules',
      actor
    );
    assert.equal(quoteRaceBaseRules.ok, true);
    if (!quoteRaceBaseRules.ok) throw new Error('quote race base rules failed');
    const quoteRaceBasePublished = await service.publishPricingPlan(
      {
        planId: quoteRaceBaseDraft.data.id,
        lockVersion: quoteRaceBaseRules.data.version
      },
      'quote-race-base-publish',
      actor
    );
    assert.equal(quoteRaceBasePublished.ok, true);
    if (!quoteRaceBasePublished.ok)
      throw new Error('quote race base publish failed');
    const quoteRaceReplacementDraft = await service.createPricingPlanDraft(
      { resourceId, label: 'Quote race replacement', currency: 'PLN' },
      'quote-race-replacement-draft',
      actor
    );
    assert.equal(quoteRaceReplacementDraft.ok, true);
    if (!quoteRaceReplacementDraft.ok)
      throw new Error('quote race replacement draft failed');
    const quoteRaceReplacementRules = await service.replacePricingPlanRules(
      {
        planId: quoteRaceReplacementDraft.data.id,
        lockVersion: quoteRaceReplacementDraft.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 220 }]
      },
      'quote-race-replacement-rules',
      actor
    );
    assert.equal(quoteRaceReplacementRules.ok, true);
    if (!quoteRaceReplacementRules.ok)
      throw new Error('quote race replacement rules failed');
    const quotePublishRace = await Promise.all([
      service.publishPricingPlan(
        {
          planId: quoteRaceReplacementDraft.data.id,
          lockVersion: quoteRaceReplacementRules.data.version
        },
        'quote-race-replacement-publish',
        actor
      ),
      concurrent.issueQuote(
        {
          resourceId,
          request: {
            arrival: '2027-01-10',
            departure: '2027-01-12',
            adults: 2,
            children: 0,
            pets: 0,
            payment: 'deposit'
          }
        },
        'quote-race-publish-issue',
        actor
      )
    ]);
    assert.equal(
      quotePublishRace.every((item) => item.ok),
      true
    );
    const quotePublishRaceResult = quotePublishRace[1];
    if (
      !quotePublishRaceResult.ok ||
      !('snapshot' in quotePublishRaceResult.data)
    )
      throw new Error('quote/publish race did not issue a quote');
    assert.equal(
      [quoteRaceBaseDraft.data.id, quoteRaceReplacementDraft.data.id].includes(
        quotePublishRaceResult.data.snapshot.pricingPlan.id
      ),
      true
    );
    assert.equal(
      quotePublishRaceResult.data.snapshot.evaluation.grandTotalMinor,
      quotePublishRaceResult.data.snapshot.pricingPlan.id ===
        quoteRaceBaseDraft.data.id
        ? 420
        : 440
    );

    const quoteBlockRace = await Promise.all([
      service.createBlock(
        {
          resourceId,
          origin: 'manual',
          sourceCode: 'manual',
          sourceKey: 'quote-block-race',
          startDate: '2027-02-01',
          endDate: '2027-02-03'
        },
        'quote-block-race-create',
        actor
      ),
      concurrent.issueQuote(
        {
          resourceId,
          request: {
            arrival: '2027-02-01',
            departure: '2027-02-03',
            adults: 2,
            children: 0,
            pets: 0,
            payment: 'deposit'
          }
        },
        'quote-block-race-issue',
        actor
      )
    ]);
    assert.equal(quoteBlockRace[0].ok, true);
    assert.equal(
      quoteBlockRace[1].ok ||
        (!quoteBlockRace[1].ok && quoteBlockRace[1].code === 'conflict'),
      true
    );
    const replaceDraft = await service.createPricingPlanDraft(
      { resourceId, label: 'Concurrent replacement', currency: 'PLN' },
      'pricing-concurrent-draft',
      actor
    );
    assert.equal(replaceDraft.ok, true);
    if (!replaceDraft.ok)
      throw new Error('concurrent replacement draft failed');
    const replaceRace = await Promise.all([
      service.replacePricingPlanRules(
        {
          planId: replaceDraft.data.id,
          lockVersion: replaceDraft.data.version,
          rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 130 }]
        },
        'pricing-concurrent-rules-a',
        actor
      ),
      concurrent.replacePricingPlanRules(
        {
          planId: replaceDraft.data.id,
          lockVersion: replaceDraft.data.version,
          rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 140 }]
        },
        'pricing-concurrent-rules-b',
        actor
      )
    ]);
    assert.equal(replaceRace.filter((item) => item.ok).length, 1);
    assert.equal(
      replaceRace.filter(
        (item) => !item.ok && item.code === 'booking.changed_elsewhere'
      ).length,
      1
    );

    const publishDraftA = await service.createPricingPlanDraft(
      { resourceId, label: 'Concurrent publish A', currency: 'PLN' },
      'pricing-concurrent-publish-draft-a',
      actor
    );
    assert.equal(publishDraftA.ok, true);
    if (!publishDraftA.ok) throw new Error('concurrent publish A draft failed');
    const publishRulesA = await service.replacePricingPlanRules(
      {
        planId: publishDraftA.data.id,
        lockVersion: publishDraftA.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 150 }]
      },
      'pricing-concurrent-publish-rules-a',
      actor
    );
    assert.equal(publishRulesA.ok, true);
    if (!publishRulesA.ok) throw new Error('concurrent publish A rules failed');
    const publishDraftB = await service.createPricingPlanDraft(
      { resourceId, label: 'Concurrent publish B', currency: 'PLN' },
      'pricing-concurrent-publish-draft-b',
      actor
    );
    assert.equal(publishDraftB.ok, true);
    if (!publishDraftB.ok) throw new Error('concurrent publish B draft failed');
    const publishRulesB = await service.replacePricingPlanRules(
      {
        planId: publishDraftB.data.id,
        lockVersion: publishDraftB.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 160 }]
      },
      'pricing-concurrent-publish-rules-b',
      actor
    );
    assert.equal(publishRulesB.ok, true);
    if (!publishRulesB.ok) throw new Error('concurrent publish B rules failed');
    // Both commands may legitimately succeed after serializing on the resource: the second retires the first.
    const publishRace = await Promise.all([
      service.publishPricingPlan(
        {
          planId: publishDraftA.data.id,
          lockVersion: publishRulesA.data.version
        },
        'pricing-concurrent-publish-a',
        actor
      ),
      concurrent.publishPricingPlan(
        {
          planId: publishDraftB.data.id,
          lockVersion: publishRulesB.data.version
        },
        'pricing-concurrent-publish-b',
        actor
      )
    ]);
    assert.equal(publishRace.filter((item) => item.ok).length, 2);
    assert.equal(publishRace.filter((item) => !item.ok).length, 0);
    const [serializedActivePlans] = await pool.query(
      "SELECT id FROM booking_pricing_plans WHERE resource_id = ? AND state = 'active'",
      [resourceId]
    );
    assert.equal((serializedActivePlans as unknown[]).length, 1);
    const [activeBeforeCurrencyRace] = await pool.query(
      "SELECT id, lock_version FROM booking_pricing_plans WHERE resource_id = ? AND state = 'active' LIMIT 1",
      [resourceId]
    );
    if (
      Array.isArray(activeBeforeCurrencyRace) &&
      activeBeforeCurrencyRace[0]
    ) {
      const activeRow = activeBeforeCurrencyRace[0] as {
        id: string;
        lock_version: number;
      };
      const retireActive = await service.retirePricingPlan(
        { planId: activeRow.id, lockVersion: activeRow.lock_version },
        'pricing-concurrent-retire-active',
        actor
      );
      assert.equal(retireActive.ok, true);
    }
    const currencyRaceDraft = await service.createPricingPlanDraft(
      { resourceId, label: 'Currency race', currency: 'PLN' },
      'pricing-currency-race-draft',
      actor
    );
    assert.equal(currencyRaceDraft.ok, true);
    if (!currencyRaceDraft.ok) throw new Error('currency race draft failed');
    const currencyRaceRules = await service.replacePricingPlanRules(
      {
        planId: currencyRaceDraft.data.id,
        lockVersion: currencyRaceDraft.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 170 }]
      },
      'pricing-currency-race-rules',
      actor
    );
    assert.equal(currencyRaceRules.ok, true);
    if (!currencyRaceRules.ok) throw new Error('currency race rules failed');
    const resourceBeforeCurrencyRace = await service.readResource(
      { resourceId },
      actor
    );
    assert.equal(resourceBeforeCurrencyRace.ok, true);
    if (!resourceBeforeCurrencyRace.ok)
      throw new Error('currency race resource read failed');
    const currencyRace = await Promise.all([
      service.publishPricingPlan(
        {
          planId: currencyRaceDraft.data.id,
          lockVersion: currencyRaceRules.data.version
        },
        'pricing-currency-race-publish',
        actor
      ),
      concurrent.updateResource(
        resourceId,
        { ...resourceInput, label: 'Currency race update', currency: 'EUR' },
        resourceBeforeCurrencyRace.data.version,
        'pricing-currency-race-update',
        actor
      )
    ]);
    assert.equal(currencyRace.filter((item) => item.ok).length, 1);
    assert.equal(
      currencyRace.filter((item) => !item.ok && item.code === 'conflict')
        .length,
      1
    );
    const [currencyResourceRows] = await pool.query(
      'SELECT default_currency FROM booking_resources WHERE id = ?',
      [resourceId]
    );
    const [currencyActiveRows] = await pool.query(
      "SELECT currency FROM booking_pricing_plans WHERE resource_id = ? AND state = 'active'",
      [resourceId]
    );
    if (Array.isArray(currencyActiveRows) && currencyActiveRows[0])
      assert.equal(
        (currencyActiveRows[0] as { currency: string }).currency,
        (currencyResourceRows[0] as { default_currency: string })
          .default_currency
      );

    const auditPricingCurrency = (
      currencyResourceRows[0] as { default_currency: string }
    ).default_currency;
    const auditPricingDraft = await service.createPricingPlanDraft(
      {
        resourceId,
        label: 'Pricing audit rollback',
        currency: auditPricingCurrency
      },
      'pricing-audit-draft',
      actor
    );
    assert.equal(auditPricingDraft.ok, true);
    if (!auditPricingDraft.ok) throw new Error('pricing audit draft failed');
    await pool.query(
      "CREATE TRIGGER booking_runtime_fail_pricing_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected pricing audit failure'"
    );
    const pricingAuditFailure = await service.replacePricingPlanRules(
      {
        planId: auditPricingDraft.data.id,
        lockVersion: auditPricingDraft.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 180 }]
      },
      'pricing-audit-rules',
      actor
    );
    assert.deepEqual(pricingAuditFailure, {
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Booking storage is unavailable.'
    });
    const [auditPricingPlanRows] = await pool.query(
      'SELECT lock_version FROM booking_pricing_plans WHERE id = ?',
      [auditPricingDraft.data.id]
    );
    assert.equal(
      (auditPricingPlanRows[0] as { lock_version: number }).lock_version,
      auditPricingDraft.data.version
    );
    const [auditPricingRuleRows] = await pool.query(
      'SELECT id FROM booking_pricing_rules WHERE plan_id = ?',
      [auditPricingDraft.data.id]
    );
    assert.equal((auditPricingRuleRows as unknown[]).length, 0);
    const [auditPricingReceiptRows] = await pool.query(
      "SELECT id FROM booking_command_receipts WHERE request_id = 'pricing-audit-rules'"
    );
    assert.equal((auditPricingReceiptRows as unknown[]).length, 0);
    await pool.query('DROP TRIGGER booking_runtime_fail_pricing_audit');

    const auditPricingRules = await service.replacePricingPlanRules(
      {
        planId: auditPricingDraft.data.id,
        lockVersion: auditPricingDraft.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 180 }]
      },
      'pricing-audit-rules-success',
      actor
    );
    assert.equal(auditPricingRules.ok, true);
    if (!auditPricingRules.ok)
      throw new Error('pricing audit baseline rules failed');
    const auditPricingPublished = await service.publishPricingPlan(
      {
        planId: auditPricingDraft.data.id,
        lockVersion: auditPricingRules.data.version
      },
      'pricing-audit-publish-baseline',
      actor
    );
    assert.equal(auditPricingPublished.ok, true);
    if (!auditPricingPublished.ok)
      throw new Error('pricing audit baseline publish failed');
    const auditReplacementDraft = await service.createPricingPlanDraft(
      {
        resourceId,
        label: 'Audited replacement',
        currency: auditPricingCurrency
      },
      'pricing-audit-replacement-draft',
      actor
    );
    assert.equal(auditReplacementDraft.ok, true);
    if (!auditReplacementDraft.ok)
      throw new Error('pricing audit replacement draft failed');
    const auditReplacementRules = await service.replacePricingPlanRules(
      {
        planId: auditReplacementDraft.data.id,
        lockVersion: auditReplacementDraft.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 190 }]
      },
      'pricing-audit-replacement-rules',
      actor
    );
    assert.equal(auditReplacementRules.ok, true);
    if (!auditReplacementRules.ok)
      throw new Error('pricing audit replacement rules failed');
    const auditReplacementPublished = await service.publishPricingPlan(
      {
        planId: auditReplacementDraft.data.id,
        lockVersion: auditReplacementRules.data.version
      },
      'pricing-audit-replacement-publish',
      actor
    );
    assert.equal(auditReplacementPublished.ok, true);
    if (!auditReplacementPublished.ok)
      throw new Error('pricing audit replacement publish failed');
    const [replacementAuditRows] = await pool.query(
      "SELECT action, entity_id, payload FROM audit_events WHERE (entity_id = ? AND action = 'booking.pricing-plan.retire') OR (entity_id = ? AND action = 'booking.pricing-plan.publish')",
      [auditPricingDraft.data.id, auditReplacementDraft.data.id]
    );
    const replacementAudits = replacementAuditRows as Array<{
      action: string;
      entity_id: string;
      payload: unknown;
    }>;
    const priorRetirementAudit = replacementAudits.find(
      (row) =>
        row.entity_id === auditPricingDraft.data.id &&
        row.action === 'booking.pricing-plan.retire'
    );
    const replacementPublishAudit = replacementAudits.find(
      (row) =>
        row.entity_id === auditReplacementDraft.data.id &&
        row.action === 'booking.pricing-plan.publish'
    );
    assert.ok(priorRetirementAudit);
    assert.ok(replacementPublishAudit);
    assert.equal(
      JSON.stringify(priorRetirementAudit.payload).includes(
        auditReplacementDraft.data.id
      ),
      true
    );
    assert.equal(
      JSON.stringify(replacementPublishAudit.payload).includes(
        auditPricingDraft.data.id
      ),
      true
    );

    const rollbackPublishDraft = await service.createPricingPlanDraft(
      {
        resourceId,
        label: 'Publish audit rollback',
        currency: auditPricingCurrency
      },
      'pricing-publish-audit-rollback-draft',
      actor
    );
    assert.equal(rollbackPublishDraft.ok, true);
    if (!rollbackPublishDraft.ok)
      throw new Error('publish audit rollback draft failed');
    const rollbackPublishRules = await service.replacePricingPlanRules(
      {
        planId: rollbackPublishDraft.data.id,
        lockVersion: rollbackPublishDraft.data.version,
        rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 200 }]
      },
      'pricing-publish-audit-rollback-rules',
      actor
    );
    assert.equal(rollbackPublishRules.ok, true);
    if (!rollbackPublishRules.ok)
      throw new Error('publish audit rollback rules failed');
    const [auditCountBeforePublishFailureRows] = await pool.query(
      'SELECT COUNT(*) AS count FROM audit_events WHERE entity_id IN (?, ?)',
      [auditReplacementDraft.data.id, rollbackPublishDraft.data.id]
    );
    const auditCountBeforePublishFailure = Number(
      (auditCountBeforePublishFailureRows[0] as { count: number | string })
        .count
    );
    await pool.query(
      "CREATE TRIGGER booking_runtime_fail_publish_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected publish audit failure'"
    );
    const publishAuditFailure = await service.publishPricingPlan(
      {
        planId: rollbackPublishDraft.data.id,
        lockVersion: rollbackPublishRules.data.version
      },
      'pricing-publish-audit-rollback',
      actor
    );
    assert.deepEqual(publishAuditFailure, {
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Booking storage is unavailable.'
    });
    const [publishRollbackPlanRows] = await pool.query(
      'SELECT id, state, lock_version FROM booking_pricing_plans WHERE id IN (?, ?) ORDER BY id',
      [auditReplacementDraft.data.id, rollbackPublishDraft.data.id]
    );
    const publishRollbackPlans = publishRollbackPlanRows as Array<{
      id: string;
      state: string;
      lock_version: number;
    }>;
    const activeAfterPublishFailure = publishRollbackPlans.find(
      (row) => row.id === auditReplacementDraft.data.id
    );
    const draftAfterPublishFailure = publishRollbackPlans.find(
      (row) => row.id === rollbackPublishDraft.data.id
    );
    assert.equal(activeAfterPublishFailure?.state, 'active');
    assert.equal(
      activeAfterPublishFailure?.lock_version,
      auditReplacementPublished.data.version
    );
    assert.equal(draftAfterPublishFailure?.state, 'draft');
    assert.equal(
      draftAfterPublishFailure?.lock_version,
      rollbackPublishRules.data.version
    );
    const [publishRollbackReceiptRows] = await pool.query(
      "SELECT id FROM booking_command_receipts WHERE request_id = 'pricing-publish-audit-rollback'"
    );
    assert.equal((publishRollbackReceiptRows as unknown[]).length, 0);
    const [auditCountAfterPublishFailureRows] = await pool.query(
      'SELECT COUNT(*) AS count FROM audit_events WHERE entity_id IN (?, ?)',
      [auditReplacementDraft.data.id, rollbackPublishDraft.data.id]
    );
    assert.equal(
      Number(
        (auditCountAfterPublishFailureRows[0] as { count: number | string })
          .count
      ),
      auditCountBeforePublishFailure
    );
    await pool.query('DROP TRIGGER booking_runtime_fail_publish_audit');

    const results = await Promise.all([
      service.createBlock(
        {
          resourceId,
          origin: 'manual',
          sourceCode: 'manual-sync',
          sourceKey: 'same-key',
          startDate: '2026-09-01',
          endDate: '2026-09-02'
        },
        'concurrent-request-a',
        actor
      ),
      concurrent.createBlock(
        {
          resourceId,
          origin: 'manual',
          sourceCode: 'manual-sync',
          sourceKey: 'same-key',
          startDate: '2026-09-01',
          endDate: '2026-09-02'
        },
        'concurrent-request-b',
        actor
      )
    ]);
    assert.equal(results.filter((item) => item.ok).length, 1);
    assert.equal(results.filter((item) => !item.ok).length, 1);
    const commandRaceInput = {
      ...resourceInput,
      code: 'same-command-race',
      label: 'Same command race'
    };
    const commandRace = await Promise.all([
      service.createResource(commandRaceInput, 'same-command-request', actor),
      concurrent.createResource(commandRaceInput, 'same-command-request', actor)
    ]);
    assert.equal(
      commandRace.filter(
        (item) => item.ok && item.status === 201 && !item.replayed
      ).length,
      1
    );
    assert.equal(
      commandRace.filter(
        (item) => item.ok && item.status === 200 && item.replayed
      ).length,
      1
    );
  } finally {
    await secondPool.end();
  }
  const invalidIdService = createBookingAdminService({
    database,
    clock,
    idFactory: { next: () => '' }
  });
  const invalidId = await invalidIdService.createResource(
    { ...resourceInput, code: 'invalid-id-factory' },
    'invalid-id-request',
    actor
  );
  assert.deepEqual(invalidId, {
    ok: false,
    status: 503,
    code: 'unavailable',
    message: 'Booking storage is unavailable.'
  });
  const [invalidIdRows] = await pool.query(
    "SELECT id FROM booking_resources WHERE code = 'invalid-id-factory'"
  );
  assert.equal((invalidIdRows as unknown[]).length, 0);
  await pool.query(
    "CREATE TRIGGER booking_runtime_fail_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected audit failure'"
  );
  const beforeAuditFailure = await service.readResource({ resourceId }, actor);
  assert.equal(beforeAuditFailure.ok, true);
  if (!beforeAuditFailure.ok) throw new Error('resource read failed');
  const auditFailure = await service.updateResource(
    resourceId,
    {
      code: beforeAuditFailure.data.code,
      label: 'Must roll back',
      timezone: beforeAuditFailure.data.timezone,
      currency: beforeAuditFailure.data.currency
    },
    beforeAuditFailure.data.version,
    'audit-failure-request',
    actor
  );
  assert.deepEqual(auditFailure, {
    ok: false,
    status: 503,
    code: 'unavailable',
    message: 'Booking storage is unavailable.'
  });
  const afterAuditFailure = await service.readResource({ resourceId }, actor);
  assert.deepEqual(afterAuditFailure, beforeAuditFailure);
  const [rolledBackReceipts] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE request_id = 'audit-failure-request'"
  );
  assert.equal((rolledBackReceipts as unknown[]).length, 0);
  await pool.query('DROP TRIGGER booking_runtime_fail_audit');

  // Prepare payment-required public candidates while the basis-point policy
  // is still active. Public completion must refuse these immutable v2 quotes,
  // while the private confirmation path remains available and proof-free.
  const paymentRequiredPublicQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-08-01',
          departure: '2027-08-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      },
      'public-required-basis-quote',
      actor
    ),
    'public required basis quote'
  );
  assert.equal(paymentRequiredPublicQuote.ok, true);
  const paymentRequiredPublicHold = await service.createHold(
    {
      quoteId: paymentRequiredPublicQuote.data.id,
      expiresAt: utcExpiry(24 * 60)
    },
    'public-required-basis-hold',
    actor
  );
  assert.equal(paymentRequiredPublicHold.ok, true);
  if (!paymentRequiredPublicHold.ok)
    throw new Error('public required basis hold failed');
  const paymentRequiredPublicIntake = await preparedIntake(
    paymentRequiredPublicHold.data,
    'public-required-basis'
  );
  const privatePaymentRequiredQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-08-04',
          departure: '2027-08-06',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'private-required-quote',
      actor
    ),
    'private required quote'
  );
  assert.equal(privatePaymentRequiredQuote.ok, true);
  const privatePaymentRequiredHold = await service.createHold(
    {
      quoteId: privatePaymentRequiredQuote.data.id,
      expiresAt: utcExpiry(24 * 60)
    },
    'private-required-hold',
    actor
  );
  assert.equal(privatePaymentRequiredHold.ok, true);
  if (!privatePaymentRequiredHold.ok)
    throw new Error('private required hold failed');
  const privatePaymentRequiredIntake = await preparedIntake(
    privatePaymentRequiredHold.data,
    'private-required'
  );

  const activePolicyRead = await service.readReservationPolicy(
    { policyId: policyDraft.data.id },
    actor
  );
  assert.equal(activePolicyRead.ok, true);
  if (!activePolicyRead.ok)
    throw new Error('active reservation policy read failed');
  assert.equal(activePolicyRead.data.version, 2);
  assert.equal(activePolicyRead.data.lockVersion, 3);
  assert.equal(activePolicyRead.data.snapshotHash, replacedPolicyHash);
  const retiredPolicy = await service.retireReservationPolicy(
    {
      policyId: policyDraft.data.id,
      lockVersion: activePolicyRead.data.lockVersion
    },
    'reservation-policy-retire-1',
    actor
  );
  assert.equal(retiredPolicy.ok, true);
  if (!retiredPolicy.ok)
    throw new Error('reservation policy retirement failed');
  assert.equal(retiredPolicy.data.version, 2);
  assert.equal(retiredPolicy.data.lockVersion, 4);
  assert.equal(retiredPolicy.data.snapshotHash, replacedPolicyHash);
  const retiredPolicyRead = await service.readReservationPolicy(
    { policyId: policyDraft.data.id },
    actor
  );
  assert.equal(retiredPolicyRead.ok, true);
  if (!retiredPolicyRead.ok)
    throw new Error('retired reservation policy read failed');
  assert.equal(retiredPolicyRead.data.version, 2);
  assert.equal(retiredPolicyRead.data.lockVersion, 4);
  assert.equal(retiredPolicyRead.data.snapshotHash, replacedPolicyHash);

  const paymentRequiredPreparation =
    await publicPreparationService.preparePublicReservation({
      resourceId,
      correlationId: 'public-preparation-runtime-payment-required',
      arrival: '2027-09-10',
      departure: '2027-09-12',
      adults: 2,
      children: 0,
      pets: 0
    });
  assert.deepEqual(paymentRequiredPreparation, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  for (const table of [
    'booking_quotes',
    'booking_holds',
    'booking_reservation_intakes'
  ]) {
    const [rows] = await pool.query(
      `SELECT COUNT(*) AS count FROM ${table} WHERE resource_id = ? AND arrival = ? AND departure = ?`,
      [resourceId, '2027-09-10', '2027-09-12']
    );
    assert.equal(
      Number((rows[0] as { count: number | string }).count),
      0,
      `${table} payment-required policy refusal`
    );
  }

  // Switch the resource to a no-deposit policy for the public protocol. The
  // old payment-required quote above stays immutable and is intentionally
  // still rejected by the public completion guard.
  const noPaymentPolicyDraft = await service.createReservationPolicyDraft(
    {
      resourceId,
      label: 'Public no-payment policy',
      deposit: { mode: 'none' },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    },
    'public-no-payment-policy-draft',
    actor
  );
  assert.equal(noPaymentPolicyDraft.ok, true);
  if (!noPaymentPolicyDraft.ok)
    throw new Error('public no-payment policy draft failed');
  const noPaymentPolicy = await service.publishReservationPolicy(
    {
      policyId: noPaymentPolicyDraft.data.id,
      lockVersion: noPaymentPolicyDraft.data.lockVersion
    },
    'public-no-payment-policy-publish',
    actor
  );
  assert.equal(noPaymentPolicy.ok, true);
  if (!noPaymentPolicy.ok)
    throw new Error('public no-payment policy publish failed');

  // Phase 5C: the resume capability is deliberately exercised through the
  // server-only Booking service. The browser-facing boundary would derive
  // this purpose-separated hash from its opaque bearer token; this verifier
  // passes only the resulting keyed material to Booking and retains the raw
  // token solely as a negative-test marker.
  const resumeKeyId = 'booking-runtime-resume-2026';
  const resumeKey = 'booking-runtime-resume-secret-at-least-32-bytes';
  const resumeTokenMaterial = (rawToken: string) =>
    Object.freeze({
      keyId: resumeKeyId,
      hash: createHmac('sha256', resumeKey)
        .update(
          `carlinacms.booking.public-reservation.resume.v1\0${rawToken}`,
          'utf8'
        )
        .digest('hex')
    });
  const resumeRawToken = 'runtime-resume-bearer-never-persisted';
  const resumeToken = resumeTokenMaterial(resumeRawToken);
  const resumeInput = {
    resourceId,
    correlationId: 'public-reservation-resume-runtime-active',
    arrival: '2028-01-10',
    departure: '2028-01-13',
    adults: 2,
    children: 1,
    pets: 1,
    resumeToken,
    resumeLocale: 'pl'
  } as const;
  const resumePreparation =
    await publicResumeService.preparePublicReservationResume(resumeInput);
  assert.equal(resumePreparation.ok, true, JSON.stringify(resumePreparation));
  if (!resumePreparation.ok)
    throw new Error('Booking resume preparation failed');
  assert.equal(resumePreparation.status, 201);
  if (resumePreparation.data.state !== 'draft')
    throw new Error('Booking resume preparation did not return a draft.');
  const resumeDraft = resumePreparation.data;
  assert.equal(resumeDraft.intake.state, 'draft');
  assert.equal(resumeDraft.hold.version, 1);
  const [resumeRows] = await pool.query(
    `SELECT id, resume_key_id, resume_token_hash, resource_id, quote_id,
            quote_snapshot_hash, hold_id, payment_hold_id, intake_id, locale,
            public_protocol_correlation_id, payment_public_protocol_correlation_id,
            details_public_protocol_correlation_id, state, stage, expires_at, completed_at,
            revoked_at, lock_version, created_at, updated_at
       FROM booking_public_reservation_resume_flows WHERE intake_id = ?`,
    [resumeDraft.intake.id]
  );
  assert.equal((resumeRows as unknown[]).length, 1);
  const resumeRowList = resumeRows as Array<Record<string, unknown>>;
  const resumeRow = resumeRowList[0];
  assert.equal(resumeRow.resume_key_id, resumeKeyId);
  assert.equal(resumeRow.resume_token_hash, resumeToken.hash);
  assert.equal(resumeRow.state, 'active');
  assert.equal(resumeRow.stage, 'offer-review');
  assert.equal(resumeRow.payment_hold_id, null);
  assert.equal(resumeRow.payment_public_protocol_correlation_id, null);
  assert.equal(resumeRow.details_public_protocol_correlation_id, null);
  assert.equal(resumeRow.completed_at, null);
  assert.equal(resumeRow.revoked_at, null);
  assert.equal(resumeRow.lock_version, 1);
  assert.notEqual(resumeRow.resume_token_hash, resumeRawToken);
  const serializedResumeRow = JSON.stringify(resumeRows);
  assert.equal(serializedResumeRow.includes(resumeRawToken), false);
  assert.equal(
    serializedResumeRow.includes('runtime-resume-private@example.invalid'),
    false
  );
  const [resumeColumns] = await pool.query(
    `SELECT column_name AS carlinacms_column_name FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows'
      ORDER BY ordinal_position`
  );
  assert.deepEqual(
    (resumeColumns as Array<{ carlinacms_column_name: string }>).map((row) =>
      row.carlinacms_column_name.toLowerCase()
    ),
    [
      'id',
      'resume_key_id',
      'resume_token_hash',
      'resource_id',
      'quote_id',
      'quote_snapshot_hash',
      'hold_id',
      'payment_hold_id',
      'intake_id',
      'locale',
      'public_protocol_correlation_id',
      'payment_public_protocol_correlation_id',
      'details_public_protocol_correlation_id',
      'state',
      'stage',
      'expires_at',
      'completed_at',
      'revoked_at',
      'lock_version',
      'created_at',
      'updated_at'
    ]
  );
  const [resumeAuditRows] = await pool.query(
    "SELECT payload FROM audit_events WHERE action = 'booking.public-reservation.prepare' AND entity_id = ?",
    [resumeDraft.intake.id]
  );
  const serializedResumeAudit = JSON.stringify(resumeAuditRows);
  assert.equal(serializedResumeAudit.includes(resumeRawToken), false);
  assert.equal(serializedResumeAudit.includes(resumeToken.hash), false);
  const resumePreparationReplay =
    await publicResumeService.preparePublicReservationResume(resumeInput);
  assert.equal(
    resumePreparationReplay.ok,
    true,
    JSON.stringify(resumePreparationReplay)
  );
  if (!resumePreparationReplay.ok)
    throw new Error('Booking resume preparation replay failed');
  assert.equal(resumePreparationReplay.status, 200);
  assert.equal(resumePreparationReplay.replayed, true);
  if (resumePreparationReplay.data.state !== 'draft')
    throw new Error(
      'Booking resume preparation replay did not return a draft.'
    );
  assert.deepEqual(resumePreparationReplay.data, resumeDraft);

  // Review uses database time and returns only a safe projection plus a
  // server-branded carrier. A deliberately skewed application clock must not
  // make an otherwise active flow appear expired.
  const skewedResumeService = createBookingPublicReservationResumeService({
    database,
    clock: { now: () => new Date('2000-01-01T00:00:00.000Z') },
    idFactory: { next: randomUUID },
    systemActor,
    pricingPaymentMode: 'full',
    publicHoldDurationSeconds: 120
  });
  const resumeReview = await skewedResumeService.resolvePublicReservationResume(
    resumeToken,
    'pl'
  );
  assert.equal(resumeReview.ok, true, JSON.stringify(resumeReview));
  if (!resumeReview.ok) throw new Error('Booking resume review failed');
  assert.equal(resumeReview.status, 200);
  assert.equal(resumeReview.data.review.state, 'active');
  assert.equal(resumeReview.data.review.locale, 'pl');
  assert.equal(resumeReview.data.review.nextAction, 'confirm');
  assert.deepEqual(resumeReview.data.review.stay, {
    arrival: '2028-01-10',
    departure: '2028-01-13',
    adults: 2,
    children: 1,
    pets: 1
  });
  const [resumeResourceRows] = await pool.query(
    'SELECT default_currency FROM booking_resources WHERE id = ?',
    [resourceId]
  );
  assert.equal(
    (resumeResourceRows as Array<{ default_currency: string }>)[0]
      ?.default_currency,
    resumeReview.data.review.quote.currency
  );
  assert.equal(
    Object.keys(resumeReview.data.review).sort().join(','),
    'commercialTerms,expiresAt,locale,nextAction,quote,state,stay'
  );
  assert.equal(
    JSON.stringify(resumeReview.data.review).includes(resumeRawToken),
    false
  );

  // Terminal resume rows are pruned by trusted database time in bounded,
  // deterministic batches. Active rows and terminal rows inside the retention
  // window remain, while their authoritative quote/hold/intake aggregates do
  // not depend on the short-lived resume row's lifetime.
  assert.equal(
    await publicResumeService.pruneTerminalPublicReservationResumes(3_600, 10),
    0
  );
  const [activeAfterNoopPruneRows] = await pool.query(
    'SELECT state FROM booking_public_reservation_resume_flows WHERE id = ?',
    [resumeReview.data.carrier.flowId]
  );
  assert.deepEqual(activeAfterNoopPruneRows, [{ state: 'active' }]);
  const preparePrunableResume = async (
    rawToken: string,
    correlationId: string,
    arrival: string,
    departure: string
  ) => {
    const token = resumeTokenMaterial(rawToken);
    const preparation =
      await publicResumeService.preparePublicReservationResume({
        ...resumeInput,
        correlationId,
        arrival,
        departure,
        resumeToken: token
      });
    assert.equal(preparation.ok, true, JSON.stringify(preparation));
    if (!preparation.ok || preparation.data.state !== 'draft')
      throw new Error('Prunable Booking resume preparation failed.');
    const review = await publicResumeService.resolvePublicReservationResume(
      token,
      'pl'
    );
    assert.equal(review.ok, true, JSON.stringify(review));
    if (!review.ok) throw new Error('Prunable Booking resume review failed.');
    return Object.freeze({
      token,
      draft: preparation.data,
      carrier: review.data.carrier
    });
  };
  const tooYoungTerminal = await preparePrunableResume(
    'runtime-too-young-terminal-bearer-never-persisted',
    'public-reservation-resume-runtime-too-young-terminal',
    '2028-04-10',
    '2028-04-13'
  );
  const tooYoungRevoked =
    await publicResumeService.revokePublicReservationResume(
      tooYoungTerminal.carrier,
      'resume-too-young-terminal-revoke'
    );
  assert.deepEqual(tooYoungRevoked, {
    ok: true,
    status: 200,
    data: { state: 'revoked' },
    replayed: false
  });
  const oldTerminalA = await preparePrunableResume(
    'runtime-old-terminal-a-bearer-never-persisted',
    'public-reservation-resume-runtime-old-terminal-a',
    '2028-05-10',
    '2028-05-13'
  );
  const oldRevokedA = await publicResumeService.revokePublicReservationResume(
    oldTerminalA.carrier,
    'resume-old-terminal-a-revoke'
  );
  assert.deepEqual(oldRevokedA, {
    ok: true,
    status: 200,
    data: { state: 'revoked' },
    replayed: false
  });
  const oldTerminalB = await preparePrunableResume(
    'runtime-old-terminal-b-bearer-never-persisted',
    'public-reservation-resume-runtime-old-terminal-b',
    '2028-06-10',
    '2028-06-13'
  );
  const oldRevokedB = await publicResumeService.revokePublicReservationResume(
    oldTerminalB.carrier,
    'resume-old-terminal-b-revoke'
  );
  assert.deepEqual(oldRevokedB, {
    ok: true,
    status: 200,
    data: { state: 'revoked' },
    replayed: false
  });
  await pool.query(
    `UPDATE booking_public_reservation_resume_flows
        SET created_at = UTC_TIMESTAMP(6) - INTERVAL 2 DAY,
            updated_at = UTC_TIMESTAMP(6) - INTERVAL 2 DAY,
            revoked_at = UTC_TIMESTAMP(6) - INTERVAL 2 DAY
      WHERE id IN (?, ?)`,
    [oldTerminalA.carrier.flowId, oldTerminalB.carrier.flowId]
  );
  const [oldTerminalOrderRows] = await pool.query(
    `SELECT id FROM booking_public_reservation_resume_flows
      WHERE id IN (?, ?) ORDER BY updated_at, id`,
    [oldTerminalA.carrier.flowId, oldTerminalB.carrier.flowId]
  );
  const oldTerminalOrder = (oldTerminalOrderRows as Array<{ id: string }>).map(
    (row) => row.id
  );
  assert.equal(oldTerminalOrder.length, 2);
  const [resumeRowsBeforePrune] = await pool.query(
    `SELECT id, state, resume_token_hash, completed_at, revoked_at
       FROM booking_public_reservation_resume_flows
      WHERE id IN (?, ?, ?, ?)
      ORDER BY id`,
    [
      resumeReview.data.carrier.flowId,
      tooYoungTerminal.carrier.flowId,
      oldTerminalA.carrier.flowId,
      oldTerminalB.carrier.flowId
    ]
  );
  const serializedResumeRowsBeforePrune = JSON.stringify(resumeRowsBeforePrune);
  for (const rawToken of [
    resumeRawToken,
    'runtime-too-young-terminal-bearer-never-persisted',
    'runtime-old-terminal-a-bearer-never-persisted',
    'runtime-old-terminal-b-bearer-never-persisted'
  ]) {
    assert.equal(serializedResumeRowsBeforePrune.includes(rawToken), false);
  }
  assert.equal(
    serializedResumeRowsBeforePrune.includes('private@example'),
    false
  );
  assert.deepEqual(
    (resumeRowsBeforePrune as Array<Record<string, unknown>>)
      .map((row) => row.state)
      .sort(),
    ['active', 'revoked', 'revoked', 'revoked']
  );
  const assertAuthoritativeArtifactsRemain = async (
    flow: typeof oldTerminalA
  ) => {
    const [artifactRows] = await pool.query(
      `SELECT
         (SELECT COUNT(*) FROM booking_quotes WHERE id = ?) AS quotes,
         (SELECT COUNT(*) FROM booking_holds WHERE id = ?) AS holds,
         (SELECT COUNT(*) FROM booking_reservation_intakes WHERE id = ?) AS intakes`,
      [flow.draft.intake.quoteId, flow.draft.hold.id, flow.draft.intake.id]
    );
    assert.deepEqual(artifactRows, [{ quotes: 1, holds: 1, intakes: 1 }]);
  };
  await assertAuthoritativeArtifactsRemain(oldTerminalA);
  await assertAuthoritativeArtifactsRemain(oldTerminalB);
  assert.equal(
    await publicResumeService.pruneTerminalPublicReservationResumes(3_600, 1),
    1
  );
  const [afterFirstPruneRows] = await pool.query(
    'SELECT id FROM booking_public_reservation_resume_flows WHERE id IN (?, ?) ORDER BY updated_at, id',
    [oldTerminalA.carrier.flowId, oldTerminalB.carrier.flowId]
  );
  assert.deepEqual(afterFirstPruneRows, [{ id: oldTerminalOrder[1] }]);
  await assertAuthoritativeArtifactsRemain(oldTerminalA);
  await assertAuthoritativeArtifactsRemain(oldTerminalB);
  assert.equal(
    await publicResumeService.pruneTerminalPublicReservationResumes(3_600, 1),
    1
  );
  assert.equal(
    await publicResumeService.pruneTerminalPublicReservationResumes(3_600, 1),
    0
  );
  const [afterAllPruneRows] = await pool.query(
    'SELECT id FROM booking_public_reservation_resume_flows WHERE id IN (?, ?)',
    [oldTerminalA.carrier.flowId, oldTerminalB.carrier.flowId]
  );
  assert.deepEqual(afterAllPruneRows, []);
  await assertAuthoritativeArtifactsRemain(oldTerminalA);
  await assertAuthoritativeArtifactsRemain(oldTerminalB);
  const [retainedResumeRows] = await pool.query(
    `SELECT id, state FROM booking_public_reservation_resume_flows
      WHERE id IN (?, ?) ORDER BY id`,
    [resumeReview.data.carrier.flowId, tooYoungTerminal.carrier.flowId]
  );
  assert.deepEqual(
    (retainedResumeRows as Array<Record<string, unknown>>)
      .map((row) => row.state)
      .sort(),
    ['active', 'revoked']
  );
  const [resumeColumnNames] = await pool.query(
    `SELECT column_name AS carlinacms_column_name FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'booking_public_reservation_resume_flows'`
  );
  assert.equal(
    (resumeColumnNames as Array<{ carlinacms_column_name: string }>).some(
      (row) =>
        /token|email|phone|address|party/i.test(row.carlinacms_column_name) &&
        row.carlinacms_column_name !== 'resume_token_hash'
    ),
    false
  );

  const crossLocaleReview =
    await publicResumeService.resolvePublicReservationResume(resumeToken, 'en');
  assert.deepEqual(crossLocaleReview, {
    ok: false,
    status: 404,
    code: 'not-found',
    message: 'Booking record was not found.'
  });
  const malformedToken =
    await publicResumeService.resolvePublicReservationResume(
      { keyId: resumeKeyId, hash: 'not-a-sha256-hash' },
      'pl'
    );
  assert.deepEqual(malformedToken, {
    ok: false,
    status: 400,
    code: 'invalid-input',
    message: 'Booking request is invalid.'
  });
  const malformedLocale =
    await publicResumeService.resolvePublicReservationResume(
      resumeToken,
      'pl '
    );
  assert.deepEqual(malformedLocale, {
    ok: false,
    status: 400,
    code: 'invalid-input',
    message: 'Booking request is invalid.'
  });
  const forgedCarrier = await publicResumeService.revokePublicReservationResume(
    { ...resumeReview.data.carrier },
    'resume-forged-carrier'
  );
  assert.deepEqual(forgedCarrier, {
    ok: false,
    status: 400,
    code: 'invalid-input',
    message: 'Booking request is invalid.'
  });

  // Revocation releases the still-active hold and is idempotent by request
  // identity. The terminal flow remains hash-only and cannot be reviewed.
  const revoked = await publicResumeService.revokePublicReservationResume(
    resumeReview.data.carrier,
    'resume-revoke-runtime'
  );
  assert.deepEqual(revoked, {
    ok: true,
    status: 200,
    data: { state: 'revoked' },
    replayed: false
  });
  const revokedReplay = await publicResumeService.revokePublicReservationResume(
    resumeReview.data.carrier,
    'resume-revoke-runtime'
  );
  assert.deepEqual(revokedReplay, {
    ok: true,
    status: 200,
    data: { state: 'revoked' },
    replayed: true
  });
  const [revokedFlowRows] = await pool.query(
    `SELECT state, completed_at, revoked_at, lock_version
       FROM booking_public_reservation_resume_flows WHERE id = ?`,
    [resumeReview.data.carrier.flowId]
  );
  const revokedFlowRowList = revokedFlowRows as Array<Record<string, unknown>>;
  assert.equal(revokedFlowRowList.length, 1);
  assert.equal(revokedFlowRowList[0]?.state, 'revoked');
  assert.equal(revokedFlowRowList[0]?.completed_at, null);
  assert.equal(revokedFlowRowList[0]?.lock_version, 2);
  assert.ok(revokedFlowRowList[0]?.revoked_at);
  const [revokedHoldRows] = await pool.query(
    'SELECT state, released_at FROM booking_holds WHERE id = ?',
    [resumeReview.data.carrier.holdId]
  );
  const revokedHoldRowList = revokedHoldRows as Array<Record<string, unknown>>;
  assert.equal(revokedHoldRowList[0]?.state, 'released');
  assert.ok(revokedHoldRowList[0]?.released_at);
  const revokedReview =
    await publicResumeService.resolvePublicReservationResume(resumeToken, 'pl');
  assert.deepEqual(revokedReview, {
    ok: false,
    status: 404,
    code: 'not-found',
    message: 'Booking record was not found.'
  });

  // Expiry materialisation is also DB-clock based and releases the matching
  // expired hold. Calling the resolver afterward is a terminal denial.
  const expiredRawToken = 'runtime-expired-bearer-never-persisted';
  const expiredToken = resumeTokenMaterial(expiredRawToken);
  const resumeExpiredPreparation =
    await publicResumeService.preparePublicReservationResume({
      ...resumeInput,
      correlationId: 'public-reservation-resume-runtime-expired',
      arrival: '2028-02-10',
      departure: '2028-02-13',
      resumeToken: expiredToken
    });
  assert.equal(
    resumeExpiredPreparation.ok,
    true,
    JSON.stringify(resumeExpiredPreparation)
  );
  if (!resumeExpiredPreparation.ok)
    throw new Error('Expired Booking resume preparation failed');
  if (resumeExpiredPreparation.data.state !== 'draft')
    throw new Error(
      'Expired Booking resume preparation did not return a draft.'
    );
  const resumeExpiredDraft = resumeExpiredPreparation.data;
  await pool.query(
    'UPDATE booking_quotes SET issued_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, created_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, offer_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [resumeExpiredDraft.intake.quoteId]
  );
  await pool.query(
    'UPDATE booking_holds SET created_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, updated_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [resumeExpiredDraft.hold.id]
  );
  await pool.query(
    'UPDATE booking_public_reservation_resume_flows SET created_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, updated_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE intake_id = ?',
    [resumeExpiredDraft.intake.id]
  );
  // Resolver access is intentionally read-only. It denies an expired flow
  // from trusted DB time but leaves terminal materialisation to the cleanup
  // command, which owns the hold-release transition.
  const expiredReadOnlyReview =
    await publicResumeService.resolvePublicReservationResume(
      expiredToken,
      'pl'
    );
  assert.deepEqual(expiredReadOnlyReview, {
    ok: false,
    status: 404,
    code: 'not-found',
    message: 'Booking record was not found.'
  });
  const [expiredBeforeMaterializeRows] = await pool.query(
    'SELECT state FROM booking_public_reservation_resume_flows WHERE intake_id = ?',
    [resumeExpiredDraft.intake.id]
  );
  const [expiredHoldBeforeMaterializeRows] = await pool.query(
    'SELECT state FROM booking_holds WHERE id = ?',
    [resumeExpiredDraft.hold.id]
  );
  assert.equal(
    (expiredBeforeMaterializeRows as Array<Record<string, unknown>>)[0]?.state,
    'active'
  );
  assert.equal(
    (expiredHoldBeforeMaterializeRows as Array<Record<string, unknown>>)[0]
      ?.state,
    'active'
  );
  assert.equal(
    await publicResumeService.materializeExpiredPublicReservationResumes(10),
    1
  );
  const [expiredFlowRows] = await pool.query(
    'SELECT state, completed_at, revoked_at FROM booking_public_reservation_resume_flows WHERE intake_id = ?',
    [resumeExpiredDraft.intake.id]
  );
  const expiredFlowRowList = expiredFlowRows as Array<Record<string, unknown>>;
  assert.deepEqual(expiredFlowRowList, [
    { state: 'expired', completed_at: null, revoked_at: null }
  ]);
  const [expiredHoldRows] = await pool.query(
    'SELECT state, released_at FROM booking_holds WHERE id = ?',
    [resumeExpiredDraft.hold.id]
  );
  const expiredHoldRowList = expiredHoldRows as Array<Record<string, unknown>>;
  assert.equal(expiredHoldRowList[0]?.state, 'released');
  assert.ok(expiredHoldRowList[0]?.released_at);
  const expiredReview =
    await publicResumeService.resolvePublicReservationResume(
      expiredToken,
      'pl'
    );
  assert.deepEqual(expiredReview, {
    ok: false,
    status: 404,
    code: 'not-found',
    message: 'Booking record was not found.'
  });
  const expiredSerialized = JSON.stringify(expiredFlowRows);
  assert.equal(expiredSerialized.includes(expiredRawToken), false);

  // Confirmation through the existing public one-shot intake path must mark
  // the resume row completed in the same transaction. This also proves that
  // adding v10 did not regress the established one-shot public flow.
  const confirmedRawToken = 'runtime-confirmed-bearer-never-persisted';
  const confirmedToken = resumeTokenMaterial(confirmedRawToken);
  const confirmedPreparation =
    await publicResumeService.preparePublicReservationResume({
      ...resumeInput,
      correlationId: 'public-reservation-resume-runtime-confirmed',
      arrival: '2028-03-10',
      departure: '2028-03-13',
      resumeToken: confirmedToken
    });
  assert.equal(
    confirmedPreparation.ok,
    true,
    JSON.stringify(confirmedPreparation)
  );
  if (!confirmedPreparation.ok)
    throw new Error('Confirmed Booking resume preparation failed');
  if (confirmedPreparation.data.state !== 'draft')
    throw new Error(
      'Confirmed Booking resume preparation did not return a draft.'
    );
  const confirmedDraft = confirmedPreparation.data;
  const confirmedReview =
    await publicResumeService.resolvePublicReservationResume(
      confirmedToken,
      'pl'
    );
  assert.equal(confirmedReview.ok, true, JSON.stringify(confirmedReview));
  if (!confirmedReview.ok)
    throw new Error('Confirmed Booking resume review failed');
  const confirmedIntake = await preparePublicPreparationIntake(
    confirmedDraft,
    'resume-confirmed'
  );
  const confirmedReservation = await publicConfirmationService(
    database,
    'resume-confirmed'
  ).confirmPublicReservation(
    {
      intakeId: confirmedIntake.prepared.id,
      lockVersion: confirmedIntake.prepared.version,
      correlationId: 'public-reservation-resume-runtime-confirmed'
    },
    'public-reservation-resume-runtime-confirm',
    systemActor
  );
  assert.equal(
    confirmedReservation.ok,
    true,
    JSON.stringify(confirmedReservation)
  );
  if (!confirmedReservation.ok)
    throw new Error('Confirmed Booking resume reservation failed');
  const [confirmedFlowRows] = await pool.query(
    'SELECT state, completed_at, revoked_at, lock_version FROM booking_public_reservation_resume_flows WHERE id = ?',
    [confirmedReview.data.carrier.flowId]
  );
  const confirmedFlowRowList = confirmedFlowRows as Array<
    Record<string, unknown>
  >;
  assert.equal(confirmedFlowRowList[0]?.state, 'completed');
  assert.ok(confirmedFlowRowList[0]?.completed_at);
  assert.equal(confirmedFlowRowList[0]?.revoked_at, null);
  assert.equal(confirmedFlowRowList[0]?.lock_version, 2);
  const completedReview =
    await publicResumeService.resolvePublicReservationResume(
      confirmedToken,
      'pl'
    );
  assert.deepEqual(completedReview, {
    ok: false,
    status: 404,
    code: 'not-found',
    message: 'Booking record was not found.'
  });
  const completedRevoke =
    await publicResumeService.revokePublicReservationResume(
      confirmedReview.data.carrier,
      'resume-after-confirm'
    );
  assert.deepEqual(completedRevoke, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });

  const deterministicIdFactory = (values: readonly string[]) => {
    let index = 0;
    return {
      next: () => {
        const value = values[index++];
        if (!value)
          throw new Error('deterministic Booking id factory exhausted');
        return value;
      }
    };
  };
  const preparationArtifactCounts = async (
    arrival: string,
    departure: string
  ) => {
    const [rows] = await pool.query(
      "SELECT (SELECT COUNT(*) FROM booking_quotes WHERE resource_id = ? AND arrival = ? AND departure = ?) AS quotes, (SELECT COUNT(*) FROM booking_holds WHERE resource_id = ? AND arrival = ? AND departure = ?) AS holds, (SELECT COUNT(*) FROM booking_reservation_intakes WHERE resource_id = ? AND arrival = ? AND departure = ?) AS intakes, (SELECT COUNT(*) FROM booking_command_receipts WHERE operation_id = 'booking.public-reservation.prepare') AS receipts, (SELECT COUNT(*) FROM audit_events WHERE action = 'booking.public-reservation.prepare') AS audits",
      [
        resourceId,
        arrival,
        departure,
        resourceId,
        arrival,
        departure,
        resourceId,
        arrival,
        departure
      ]
    );
    const row = rows[0] as {
      quotes: number | string;
      holds: number | string;
      intakes: number | string;
      receipts: number | string;
      audits: number | string;
    };
    return Object.freeze({
      quotes: Number(row.quotes),
      holds: Number(row.holds),
      intakes: Number(row.intakes),
      receipts: Number(row.receipts),
      audits: Number(row.audits)
    });
  };
  const assertPreparationIdConflictHasNoWrites = async (
    input: BookingPublicReservationPreparationInput,
    generatedIds: readonly string[]
  ) => {
    const before = await preparationArtifactCounts(
      String(input.arrival),
      String(input.departure)
    );
    const candidate = createBookingPublicReservationPreparationService({
      database,
      clock,
      idFactory: deterministicIdFactory(generatedIds),
      systemActor,
      pricingPaymentMode: 'full',
      publicHoldDurationSeconds: 120
    });
    const result = await candidate.preparePublicReservation(input);
    assert.deepEqual(result, {
      ok: false,
      status: 409,
      code: 'conflict',
      message: 'Booking request conflicts with current state.'
    });
    const after = await preparationArtifactCounts(
      String(input.arrival),
      String(input.departure)
    );
    assert.deepEqual(after, before);
  };

  // Deliberately exercise every generated-ID collision boundary against real
  // MariaDB/MySQL state. All probes happen before the first aggregate insert.
  const seededQuoteId = 'booking-seeded-quote-collision';
  const seededQuote = requireQuote(
    await createBookingAdminService({
      database,
      clock,
      idFactory: deterministicIdFactory([
        seededQuoteId,
        'booking-seeded-quote-receipt'
      ])
    }).issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-12-01',
          departure: '2027-12-03',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'seed-public-preparation-quote',
      actor
    ),
    'seed public preparation quote'
  );
  assert.equal(seededQuote.ok, true);
  await assertPreparationIdConflictHasNoWrites(
    {
      resourceId,
      correlationId: 'public-preparation-id-quote-collision',
      arrival: '2027-12-10',
      departure: '2027-12-12',
      adults: 2,
      children: 0,
      pets: 0
    },
    [seededQuoteId, 'booking-prep-qc-hold', 'booking-prep-qc-intake']
  );

  const seededHoldQuoteId = 'booking-seeded-hold-quote';
  const seededHoldId = 'booking-seeded-hold-collision';
  const seededHoldService = createBookingAdminService({
    database,
    clock,
    idFactory: deterministicIdFactory([
      seededHoldQuoteId,
      'booking-seeded-hold-quote-receipt',
      seededHoldId,
      'booking-seeded-hold-receipt'
    ])
  });
  const seededHoldQuote = requireQuote(
    await seededHoldService.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-12-04',
          departure: '2027-12-06',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'seed-public-preparation-hold-quote',
      actor
    ),
    'seeded hold quote'
  );
  assert.equal(seededHoldQuote.ok, true);
  const seededHold = await seededHoldService.createHold(
    { quoteId: seededHoldQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'seed-public-preparation-hold',
    actor
  );
  assert.equal(seededHold.ok, true);
  await assertPreparationIdConflictHasNoWrites(
    {
      resourceId,
      correlationId: 'public-preparation-id-hold-collision',
      arrival: '2027-12-13',
      departure: '2027-12-15',
      adults: 2,
      children: 0,
      pets: 0
    },
    ['booking-prep-hc-quote', seededHoldId, 'booking-prep-hc-intake']
  );

  const seededIntakeQuoteId = 'booking-seeded-intake-quote';
  const seededIntakeHoldId = 'booking-seeded-intake-hold';
  const seededIntakeId = 'booking-seeded-intake-collision';
  const seededIntakeService = createBookingAdminService({
    database,
    clock,
    idFactory: deterministicIdFactory([
      seededIntakeQuoteId,
      'booking-seeded-intake-quote-receipt',
      seededIntakeHoldId,
      'booking-seeded-intake-hold-receipt'
    ])
  });
  const seededIntakeQuote = requireQuote(
    await seededIntakeService.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-12-16',
          departure: '2027-12-18',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'seed-public-preparation-intake-quote',
      actor
    ),
    'seeded intake quote'
  );
  assert.equal(seededIntakeQuote.ok, true);
  const seededIntakeHold = await seededIntakeService.createHold(
    { quoteId: seededIntakeQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'seed-public-preparation-intake-hold',
    actor
  );
  assert.equal(seededIntakeHold.ok, true);
  if (!seededIntakeHold.ok) throw new Error('seeded intake hold failed');
  const seededIntakeCoordinator = createBookingReservationIntakeService({
    database,
    clock,
    idFactory: deterministicIdFactory([
      seededIntakeId,
      'booking-seeded-intake-receipt'
    ]),
    evidenceProtector: evidenceProtector(evidenceKeys)
  });
  const seededIntake = await seededIntakeCoordinator.beginReservationIntake(
    {
      holdId: seededIntakeHold.data.id,
      lockVersion: seededIntakeHold.data.version
    },
    'seed-public-preparation-intake',
    systemActor
  );
  assert.equal(seededIntake.ok, true);

  await assertPreparationIdConflictHasNoWrites(
    {
      resourceId,
      correlationId: 'public-preparation-id-equal-hold-quote',
      arrival: '2027-12-19',
      departure: '2027-12-21',
      adults: 2,
      children: 0,
      pets: 0
    },
    [
      'booking-prep-equal-hq',
      'booking-prep-equal-hq',
      'booking-prep-equal-hq-intake'
    ]
  );
  await assertPreparationIdConflictHasNoWrites(
    {
      resourceId,
      correlationId: 'public-preparation-id-equal-intake-quote',
      arrival: '2027-12-22',
      departure: '2027-12-24',
      adults: 2,
      children: 0,
      pets: 0
    },
    ['booking-prep-equal-iq', 'booking-prep-iq-hold', 'booking-prep-equal-iq']
  );
  await assertPreparationIdConflictHasNoWrites(
    {
      resourceId,
      correlationId: 'public-preparation-id-equal-intake-hold',
      arrival: '2027-12-25',
      departure: '2027-12-27',
      adults: 2,
      children: 0,
      pets: 0
    },
    ['booking-prep-ih-quote', 'booking-prep-equal-ih', 'booking-prep-equal-ih']
  );
  await assertPreparationIdConflictHasNoWrites(
    {
      resourceId,
      correlationId: 'public-preparation-id-intake-collision',
      arrival: '2027-12-28',
      departure: '2027-12-30',
      adults: 2,
      children: 0,
      pets: 0
    },
    ['booking-prep-ic-quote', 'booking-prep-ic-hold', seededIntakeId]
  );

  // The server-only public preparation primitive must create the v2 quote,
  // active hold, and draft intake in one command transaction. It exposes only
  // the redacted intake detail and opaque hold; the receipt binds the full
  // normalized request without including generated IDs.
  const publicPreparationInput = {
    resourceId,
    correlationId: 'public-preparation-runtime-correlation',
    arrival: '2027-10-01',
    departure: '2027-10-04',
    adults: 2,
    children: 1,
    pets: 0
  } as const;
  const publicPreparation =
    await publicPreparationService.preparePublicReservation(
      publicPreparationInput
    );
  assert.equal(publicPreparation.ok, true);
  if (!publicPreparation.ok)
    throw new Error('public reservation preparation failed');
  assert.equal(publicPreparation.status, 201);
  assert.equal(publicPreparation.data.state, 'draft');
  assert.equal(publicPreparation.data.intake.state, 'draft');
  assert.equal(publicPreparation.data.intake.privacyState, 'active');
  assert.equal(publicPreparation.data.hold.version, 1);
  assert.notEqual(
    publicPreparation.data.intake.id,
    publicPreparation.data.hold.id
  );
  assert.ok(
    new Date(publicPreparation.data.hold.expiresAt).getTime() > Date.now()
  );
  const [preparedQuoteRows] = await pool.query(
    'SELECT snapshot_version, payment, offer_expires_at FROM booking_quotes WHERE id = ?',
    [publicPreparation.data.intake.quoteId]
  );
  assert.equal((preparedQuoteRows as unknown[]).length, 1);
  const preparedQuote = preparedQuoteRows[0] as {
    snapshot_version: string;
    payment: string;
    offer_expires_at: Date | string | null;
  };
  assert.equal(preparedQuote.snapshot_version, 'booking-quote-snapshot-v2');
  assert.equal(preparedQuote.payment, 'full');
  assert.ok(preparedQuote.offer_expires_at);
  assert.equal(
    new Date(preparedQuote.offer_expires_at).toISOString(),
    publicPreparation.data.hold.expiresAt
  );
  const [preparationReceiptRows] = await pool.query(
    "SELECT request_hash, entity_type, entity_id FROM booking_command_receipts WHERE operation_id = 'booking.public-reservation.prepare' AND entity_id = ?",
    [publicPreparation.data.intake.id]
  );
  assert.equal((preparationReceiptRows as unknown[]).length, 1);
  assert.equal(
    (preparationReceiptRows[0] as { entity_type: string }).entity_type,
    'booking_reservation_intake'
  );
  assert.equal(
    (preparationReceiptRows[0] as { entity_id: string }).entity_id,
    publicPreparation.data.intake.id
  );
  const preparationRequestHash = (
    preparationReceiptRows[0] as { request_hash: string }
  ).request_hash;
  assert.match(preparationRequestHash, /^[0-9a-f]{64}$/u);

  const publicPreparationReplay =
    await publicPreparationService.preparePublicReservation(
      publicPreparationInput
    );
  assert.deepEqual(publicPreparationReplay, {
    ok: true,
    status: 200,
    data: publicPreparation.data,
    replayed: true
  });
  const [preparationReplayReceiptRows] = await pool.query(
    "SELECT request_hash FROM booking_command_receipts WHERE operation_id = 'booking.public-reservation.prepare' AND entity_id = ?",
    [publicPreparation.data.intake.id]
  );
  assert.equal((preparationReplayReceiptRows as unknown[]).length, 1);
  assert.equal(
    (preparationReplayReceiptRows[0] as { request_hash: string }).request_hash,
    preparationRequestHash
  );
  const [preparationCountBeforeConflictRows] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM booking_quotes WHERE id = ?) AS quotes, (SELECT COUNT(*) FROM booking_holds WHERE id = ?) AS holds, (SELECT COUNT(*) FROM booking_reservation_intakes WHERE id = ?) AS intakes',
    [
      publicPreparation.data.intake.quoteId,
      publicPreparation.data.hold.id,
      publicPreparation.data.intake.id
    ]
  );
  assert.equal(
    Number(
      (preparationCountBeforeConflictRows[0] as { quotes: number | string })
        .quotes
    ),
    1
  );
  assert.equal(
    Number(
      (preparationCountBeforeConflictRows[0] as { holds: number | string })
        .holds
    ),
    1
  );
  assert.equal(
    Number(
      (preparationCountBeforeConflictRows[0] as { intakes: number | string })
        .intakes
    ),
    1
  );
  const changedPreparation =
    await publicPreparationService.preparePublicReservation({
      ...publicPreparationInput,
      adults: 3
    });
  assert.deepEqual(changedPreparation, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  const overlapPreparation =
    await publicPreparationService.preparePublicReservation({
      ...publicPreparationInput,
      correlationId: 'public-preparation-runtime-overlap'
    });
  assert.deepEqual(overlapPreparation, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  const [preparationCountAfterConflictRows] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM booking_quotes WHERE id = ?) AS quotes, (SELECT COUNT(*) FROM booking_holds WHERE id = ?) AS holds, (SELECT COUNT(*) FROM booking_reservation_intakes WHERE id = ?) AS intakes',
    [
      publicPreparation.data.intake.quoteId,
      publicPreparation.data.hold.id,
      publicPreparation.data.intake.id
    ]
  );
  assert.equal(
    Number(
      (preparationCountAfterConflictRows[0] as { quotes: number | string })
        .quotes
    ),
    1
  );
  assert.equal(
    Number(
      (preparationCountAfterConflictRows[0] as { holds: number | string }).holds
    ),
    1
  );
  assert.equal(
    Number(
      (preparationCountAfterConflictRows[0] as { intakes: number | string })
        .intakes
    ),
    1
  );

  // A response can be lost after the Booking intake commit. Replaying the
  // preparation command must return the exact prepared intake and hold rather
  // than minting a second aggregate.
  const preparedPublicIntake = await preparePublicPreparationIntake(
    publicPreparation.data,
    'replay-prepared'
  );
  const preparedPreparationReplay =
    await publicPreparationService.preparePublicReservation(
      publicPreparationInput
    );
  assert.equal(preparedPreparationReplay.ok, true);
  if (!preparedPreparationReplay.ok)
    throw new Error('prepared public reservation replay failed');
  assert.equal(preparedPreparationReplay.status, 200);
  assert.equal(preparedPreparationReplay.replayed, true);
  assert.equal(preparedPreparationReplay.data.state, 'prepared');
  assert.deepEqual(
    preparedPreparationReplay.data.intake,
    preparedPublicIntake.prepared
  );
  assert.deepEqual(
    preparedPreparationReplay.data.hold,
    publicPreparation.data.hold
  );

  // The next coordinator commit can also complete before its response/guard
  // path is reclaimed. A preparation replay then proves the durable public
  // confirmation graph, with the same reservation and handoff proof.
  const preparationCompletionService = publicConfirmationService(
    database,
    'prep-replay'
  );
  const preparedPublicConfirmation =
    await preparationCompletionService.confirmPublicReservation(
      {
        intakeId: preparedPublicIntake.prepared.id,
        lockVersion: preparedPublicIntake.prepared.version,
        correlationId: publicPreparationInput.correlationId
      },
      'public-preparation-replay-confirm',
      systemActor
    );
  assert.equal(
    preparedPublicConfirmation.ok,
    true,
    JSON.stringify(preparedPublicConfirmation)
  );
  if (!preparedPublicConfirmation.ok)
    throw new Error('prepared public reservation confirmation failed');
  const confirmedPreparationReplay =
    await publicPreparationService.preparePublicReservation(
      publicPreparationInput
    );
  assert.equal(confirmedPreparationReplay.ok, true);
  if (!confirmedPreparationReplay.ok)
    throw new Error('confirmed public reservation replay failed');
  assert.deepEqual(confirmedPreparationReplay, {
    ok: true,
    status: 200,
    data: { state: 'confirmed', confirmation: preparedPublicConfirmation.data },
    replayed: true
  });
  assert.equal(
    confirmedPreparationReplay.data.confirmation.reservation.id,
    preparedPublicConfirmation.data.reservation.id
  );
  assert.equal(
    confirmedPreparationReplay.data.confirmation.durableHandoffProof.id,
    preparedPublicConfirmation.data.durableHandoffProof.id
  );
  const [confirmedPreparationGraphRows] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM booking_quotes WHERE id = ?) AS quotes, (SELECT COUNT(*) FROM booking_holds WHERE id = ?) AS holds, (SELECT COUNT(*) FROM booking_reservation_intakes WHERE id = ?) AS intakes, (SELECT COUNT(*) FROM booking_reservations WHERE id = ?) AS reservations, (SELECT COUNT(*) FROM booking_public_reservation_completion_proofs WHERE handoff_proof_id = ?) AS proofs',
    [
      publicPreparation.data.intake.quoteId,
      publicPreparation.data.hold.id,
      publicPreparation.data.intake.id,
      preparedPublicConfirmation.data.reservation.id,
      preparedPublicConfirmation.data.durableHandoffProof.id
    ]
  );
  assert.deepEqual(confirmedPreparationGraphRows[0], {
    quotes: 1,
    holds: 1,
    intakes: 1,
    reservations: 1,
    proofs: 1
  });
  const [confirmedPreparationReceiptRows] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE operation_id = 'booking.public-reservation.prepare' AND entity_id = ?",
    [publicPreparation.data.intake.id]
  );
  assert.equal((confirmedPreparationReceiptRows as unknown[]).length, 1);
  const [confirmedPreparationProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
    [publicPreparationInput.correlationId]
  );
  assert.deepEqual(confirmedPreparationProofRows, [
    { handoff_proof_id: preparedPublicConfirmation.data.durableHandoffProof.id }
  ]);

  // Private confirmation deliberately has no public proof. A reclaimed
  // public preparation command must therefore refuse to report confirmed.
  const privatePreparationInput = {
    ...publicPreparationInput,
    correlationId: 'public-preparation-runtime-private',
    arrival: '2027-11-10',
    departure: '2027-11-12'
  } as const;
  const privatePreparation =
    await publicPreparationService.preparePublicReservation(
      privatePreparationInput
    );
  assert.equal(privatePreparation.ok, true);
  if (!privatePreparation.ok)
    throw new Error('private replay preparation failed');
  if (privatePreparation.data.state === 'confirmed')
    throw new Error(
      'private replay preparation unexpectedly confirmed before intake preparation'
    );
  const privatePreparedIntake = await preparePublicPreparationIntake(
    privatePreparation.data,
    'replay-private'
  );
  const privatePreparationConfirmation = await intakeService.confirmReservation(
    {
      intakeId: privatePreparedIntake.prepared.id,
      lockVersion: privatePreparedIntake.prepared.version
    },
    'public-preparation-private-confirm',
    systemActor
  );
  assert.equal(privatePreparationConfirmation.ok, true);
  const privatePreparationReplay =
    await publicPreparationService.preparePublicReservation(
      privatePreparationInput
    );
  assert.deepEqual(privatePreparationReplay, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  const [privatePreparationProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
    [privatePreparationInput.correlationId]
  );
  assert.equal((privatePreparationProofRows as unknown[]).length, 0);

  // Expiry is evaluated using the same DB clock as creation. A replay after
  // the downstream intake has reached prepared must conflict and never mint a
  // replacement artifact.
  const expiredPreparationInput = {
    ...publicPreparationInput,
    correlationId: 'public-preparation-runtime-expired-prepared',
    arrival: '2027-11-14',
    departure: '2027-11-17'
  } as const;
  const expiredPreparation =
    await publicPreparationService.preparePublicReservation(
      expiredPreparationInput
    );
  assert.equal(expiredPreparation.ok, true);
  if (!expiredPreparation.ok)
    throw new Error('expired replay preparation failed');
  if (expiredPreparation.data.state === 'confirmed')
    throw new Error(
      'expired replay preparation unexpectedly confirmed before intake preparation'
    );
  await preparePublicPreparationIntake(
    expiredPreparation.data,
    'replay-expired'
  );
  await pool.query(
    'UPDATE booking_quotes SET issued_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, created_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, offer_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [expiredPreparation.data.intake.quoteId]
  );
  await pool.query(
    'UPDATE booking_holds SET created_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, updated_at = UTC_TIMESTAMP(6) - INTERVAL 3 SECOND, expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE id = ?',
    [expiredPreparation.data.hold.id]
  );
  const expiredPreparationReplay =
    await publicPreparationService.preparePublicReservation(
      expiredPreparationInput
    );
  assert.deepEqual(expiredPreparationReplay, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  const [expiredPreparationCountRows] = await pool.query(
    "SELECT (SELECT COUNT(*) FROM booking_quotes WHERE id = ?) AS quotes, (SELECT COUNT(*) FROM booking_holds WHERE id = ?) AS holds, (SELECT COUNT(*) FROM booking_reservation_intakes WHERE id = ?) AS intakes, (SELECT COUNT(*) FROM booking_command_receipts WHERE operation_id = 'booking.public-reservation.prepare' AND entity_id = ?) AS receipts",
    [
      expiredPreparation.data.intake.quoteId,
      expiredPreparation.data.hold.id,
      expiredPreparation.data.intake.id,
      expiredPreparation.data.intake.id
    ]
  );
  assert.deepEqual(expiredPreparationCountRows[0], {
    quotes: 1,
    holds: 1,
    intakes: 1,
    receipts: 1
  });

  const concurrentPreparationInput = {
    resourceId,
    arrival: '2027-10-10',
    departure: '2027-10-13',
    adults: 2,
    children: 0,
    pets: 0
  } as const;
  const [concurrentPreparationA, concurrentPreparationB] = await Promise.all([
    publicPreparationService.preparePublicReservation({
      ...concurrentPreparationInput,
      correlationId: 'public-preparation-runtime-race-a'
    }),
    publicPreparationService.preparePublicReservation({
      ...concurrentPreparationInput,
      correlationId: 'public-preparation-runtime-race-b'
    })
  ]);
  assert.equal(
    [concurrentPreparationA, concurrentPreparationB].filter(
      (item) => item.ok && item.status === 201
    ).length,
    1
  );
  assert.equal(
    [concurrentPreparationA, concurrentPreparationB].filter(
      (item) => !item.ok && item.code === 'conflict'
    ).length,
    1
  );
  const [concurrentQuoteRows] = await pool.query(
    'SELECT COUNT(*) AS count FROM booking_quotes WHERE resource_id = ? AND arrival = ? AND departure = ?',
    [
      resourceId,
      concurrentPreparationInput.arrival,
      concurrentPreparationInput.departure
    ]
  );
  const [concurrentHoldRows] = await pool.query(
    'SELECT COUNT(*) AS count FROM booking_holds WHERE resource_id = ? AND arrival = ? AND departure = ?',
    [
      resourceId,
      concurrentPreparationInput.arrival,
      concurrentPreparationInput.departure
    ]
  );
  const [concurrentIntakeRows] = await pool.query(
    'SELECT COUNT(*) AS count FROM booking_reservation_intakes WHERE resource_id = ? AND arrival = ? AND departure = ?',
    [
      resourceId,
      concurrentPreparationInput.arrival,
      concurrentPreparationInput.departure
    ]
  );
  assert.equal(
    Number((concurrentQuoteRows[0] as { count: number | string }).count),
    1
  );
  assert.equal(
    Number((concurrentHoldRows[0] as { count: number | string }).count),
    1
  );
  assert.equal(
    Number((concurrentIntakeRows[0] as { count: number | string }).count),
    1
  );
  const [concurrentReceiptRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM booking_command_receipts WHERE operation_id = 'booking.public-reservation.prepare' AND entity_id IN (SELECT id FROM booking_reservation_intakes WHERE resource_id = ? AND arrival = ? AND departure = ?)",
    [
      resourceId,
      concurrentPreparationInput.arrival,
      concurrentPreparationInput.departure
    ]
  );
  assert.equal(
    Number((concurrentReceiptRows[0] as { count: number | string }).count),
    1
  );

  const rollbackPreparationInput = {
    ...publicPreparationInput,
    correlationId: 'public-preparation-runtime-rollback',
    arrival: '2027-10-06',
    departure: '2027-10-08'
  } as const;
  await pool.query(
    "CREATE TRIGGER booking_runtime_fail_public_preparation_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected public preparation audit failure'"
  );
  try {
    const rollbackPreparation =
      await publicPreparationService.preparePublicReservation(
        rollbackPreparationInput
      );
    assert.deepEqual(rollbackPreparation, {
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Booking storage is unavailable.'
    });
  } finally {
    await pool.query(
      'DROP TRIGGER booking_runtime_fail_public_preparation_audit'
    );
  }
  for (const table of [
    'booking_quotes',
    'booking_holds',
    'booking_reservation_intakes'
  ]) {
    const [rows] = await pool.query(
      `SELECT COUNT(*) AS count FROM ${table} WHERE resource_id = ? AND arrival = ? AND departure = ?`,
      [
        resourceId,
        rollbackPreparationInput.arrival,
        rollbackPreparationInput.departure
      ]
    );
    assert.equal(
      Number((rows[0] as { count: number | string }).count),
      0,
      `${table} rollback`
    );
  }
  const [rollbackPreparationReceiptRows] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE operation_id = 'booking.public-reservation.prepare' AND entity_id IN (SELECT id FROM booking_reservation_intakes WHERE arrival = ? AND departure = ?)",
    [rollbackPreparationInput.arrival, rollbackPreparationInput.departure]
  );
  assert.equal((rollbackPreparationReceiptRows as unknown[]).length, 0);

  const publicQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-08-10',
          departure: '2027-08-12',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'public-success-quote',
      actor
    ),
    'public success quote'
  );
  assert.equal(publicQuote.ok, true);
  if (publicQuote.data.snapshot.snapshotVersion !== 'booking-quote-snapshot-v2')
    throw new Error('public success quote was not v2');
  assert.equal(
    publicQuote.data.snapshot.reservationPolicy.deposit.mode,
    'none'
  );
  const publicHold = await service.createHold(
    { quoteId: publicQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'public-success-hold',
    actor
  );
  assert.equal(publicHold.ok, true);
  if (!publicHold.ok) throw new Error('public success hold failed');
  const publicIntake = await preparedIntake(publicHold.data, 'public-success');
  const [proofCountBeforeFailuresRows] = await pool.query(
    'SELECT COUNT(*) AS count FROM booking_public_reservation_completion_proofs'
  );
  const proofCountBeforeFailures = Number(
    (proofCountBeforeFailuresRows[0] as { count: number | string }).count
  );

  const paymentRequiredPublicBefore = await intakeService.readReservationIntake(
    { intakeId: paymentRequiredPublicIntake.prepared.id },
    systemActor
  );
  assert.equal(paymentRequiredPublicBefore.ok, true);
  const paymentRequiredPublicHoldBefore = await service.readHold(
    { holdId: paymentRequiredPublicHold.data.id },
    actor
  );
  assert.equal(paymentRequiredPublicHoldBefore.ok, true);
  const paymentRequiredFailure = await intakeService.confirmPublicReservation(
    {
      intakeId: paymentRequiredPublicIntake.prepared.id,
      lockVersion: paymentRequiredPublicIntake.prepared.version,
      correlationId: 'public-required-basis-correlation'
    },
    'public-required-basis-confirm',
    systemActor
  );
  assert.deepEqual(paymentRequiredFailure, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  const paymentRequiredPublicAfter = await intakeService.readReservationIntake(
    { intakeId: paymentRequiredPublicIntake.prepared.id },
    systemActor
  );
  assert.deepEqual(paymentRequiredPublicAfter, paymentRequiredPublicBefore);
  const paymentRequiredPublicHoldAfter = await service.readHold(
    { holdId: paymentRequiredPublicHold.data.id },
    actor
  );
  assert.deepEqual(
    paymentRequiredPublicHoldAfter,
    paymentRequiredPublicHoldBefore
  );
  const [paymentRequiredProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
    ['public-required-basis-correlation']
  );
  assert.equal((paymentRequiredProofRows as unknown[]).length, 0);
  const [proofCountAfterPaymentFailureRows] = await pool.query(
    'SELECT COUNT(*) AS count FROM booking_public_reservation_completion_proofs'
  );
  assert.equal(
    Number(
      (proofCountAfterPaymentFailureRows[0] as { count: number | string }).count
    ),
    proofCountBeforeFailures
  );

  const privateConfirmation = await intakeService.confirmReservation(
    {
      intakeId: privatePaymentRequiredIntake.prepared.id,
      lockVersion: privatePaymentRequiredIntake.prepared.version
    },
    'private-required-confirm',
    systemActor
  );
  assert.equal(privateConfirmation.ok, true);
  const [proofCountAfterPrivateRows] = await pool.query(
    'SELECT COUNT(*) AS count FROM booking_public_reservation_completion_proofs'
  );
  assert.equal(
    Number((proofCountAfterPrivateRows[0] as { count: number | string }).count),
    proofCountBeforeFailures
  );
  const [privateProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE reservation_id = ?',
    [privateConfirmation.ok ? privateConfirmation.data.id : 'missing']
  );
  assert.equal((privateProofRows as unknown[]).length, 0);

  // Exercise the v2 fixed-minor guard with a real immutable policy snapshot,
  // then the legacy v1 guard with an otherwise valid quote. Only the legacy
  // row is deliberately rewritten as a verifier fixture; production
  // issueQuote always emits the immutable v2 shape.
  const fixedPolicyDraft = await service.createReservationPolicyDraft(
    {
      resourceId,
      label: 'Public fixed-deposit policy',
      deposit: { mode: 'fixed-minor', amountMinor: 100, dueWithinHours: 24 },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    },
    'public-fixed-policy-draft',
    actor
  );
  assert.equal(fixedPolicyDraft.ok, true);
  if (!fixedPolicyDraft.ok) throw new Error('public fixed policy draft failed');
  const fixedPolicy = await service.publishReservationPolicy(
    {
      policyId: fixedPolicyDraft.data.id,
      lockVersion: fixedPolicyDraft.data.lockVersion
    },
    'public-fixed-policy-publish',
    actor
  );
  assert.equal(fixedPolicy.ok, true);
  if (!fixedPolicy.ok) throw new Error('public fixed policy publish failed');
  const fixedQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-08-14',
          departure: '2027-08-16',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'public-fixed-quote',
      actor
    ),
    'public fixed quote'
  );
  assert.equal(fixedQuote.ok, true);
  if (fixedQuote.data.snapshot.snapshotVersion !== 'booking-quote-snapshot-v2')
    throw new Error('public fixed fixture was not v2');
  assert.equal(
    fixedQuote.data.snapshot.reservationPolicy.deposit.mode,
    'fixed-minor'
  );
  const fixedHold = await service.createHold(
    { quoteId: fixedQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'public-fixed-hold',
    actor
  );
  assert.equal(fixedHold.ok, true);
  if (!fixedHold.ok) throw new Error('public fixed hold failed');
  const fixedIntake = await preparedIntake(fixedHold.data, 'public-fixed');
  const fixedFailure = await intakeService.confirmPublicReservation(
    {
      intakeId: fixedIntake.prepared.id,
      lockVersion: fixedIntake.prepared.version,
      correlationId: 'public-fixed-correlation'
    },
    'public-fixed-confirm',
    systemActor
  );
  assert.deepEqual(fixedFailure, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  const [fixedReservationRows] = await pool.query(
    'SELECT id FROM booking_reservations WHERE hold_id = ?',
    [fixedHold.data.id]
  );
  assert.equal((fixedReservationRows as unknown[]).length, 0);
  const [fixedProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
    ['public-fixed-correlation']
  );
  assert.equal((fixedProofRows as unknown[]).length, 0);

  const v1Quote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-08-18',
          departure: '2027-08-20',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'public-v1-quote',
      actor
    ),
    'public v1 quote'
  );
  assert.equal(v1Quote.ok, true);
  if (v1Quote.data.snapshot.snapshotVersion !== 'booking-quote-snapshot-v2')
    throw new Error('public v1 fixture was not v2');
  const v1Snapshot = {
    snapshotVersion: BOOKING_QUOTE_SNAPSHOT_VERSION,
    resource: v1Quote.data.snapshot.resource,
    pricingPlan: v1Quote.data.snapshot.pricingPlan,
    evaluation: v1Quote.data.snapshot.evaluation
  } as const;
  const v1Serialized = serializeBookingQuoteSnapshot(v1Snapshot);
  await pool.query(
    'UPDATE booking_quotes SET snapshot_version = ?, snapshot_hash = ?, snapshot = ?, reservation_policy_id = NULL, reservation_policy_version = NULL, reservation_policy_hash = NULL WHERE id = ?',
    [
      BOOKING_QUOTE_SNAPSHOT_VERSION,
      v1Serialized.hash,
      v1Serialized.json,
      v1Quote.data.id
    ]
  );
  const v1Hold = await service.createHold(
    { quoteId: v1Quote.data.id, expiresAt: utcExpiry(24 * 60) },
    'public-v1-hold',
    actor
  );
  assert.equal(v1Hold.ok, true);
  if (!v1Hold.ok) throw new Error('public v1 hold failed');
  const v1Intake = await preparedIntake(v1Hold.data, 'public-v1');
  const v1Failure = await intakeService.confirmPublicReservation(
    {
      intakeId: v1Intake.prepared.id,
      lockVersion: v1Intake.prepared.version,
      correlationId: 'public-v1-correlation'
    },
    'public-v1-confirm',
    systemActor
  );
  assert.deepEqual(v1Failure, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  const [v1ReservationRows] = await pool.query(
    'SELECT id FROM booking_reservations WHERE hold_id = ?',
    [v1Hold.data.id]
  );
  assert.equal((v1ReservationRows as unknown[]).length, 0);
  const [v1ProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
    ['public-v1-correlation']
  );
  assert.equal((v1ProofRows as unknown[]).length, 0);

  const publicCompletionService = publicConfirmationService(
    database,
    'success',
    true
  );
  const publicConfirmation =
    await publicCompletionService.confirmPublicReservation(
      {
        intakeId: publicIntake.prepared.id,
        lockVersion: publicIntake.prepared.version,
        correlationId: 'public-success-correlation'
      },
      'public-success-confirm',
      systemActor
    );
  assert.equal(publicConfirmation.ok, true);
  if (!publicConfirmation.ok) throw new Error('public confirmation failed');
  assert.match(
    publicConfirmation.data.durableHandoffProof.id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
  );
  assert.equal(
    publicConfirmation.data.durableHandoffProof.kind,
    BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND
  );
  const [publicProofRows] = await pool.query(
    'SELECT handoff_proof_id, reservation_id, public_protocol_id, correlation_id, created_at, completed_at FROM booking_public_reservation_completion_proofs WHERE reservation_id = ?',
    [publicConfirmation.data.reservation.id]
  );
  assert.equal((publicProofRows as unknown[]).length, 1);
  const publicProofRow = publicProofRows[0] as {
    handoff_proof_id: string;
    reservation_id: string;
    public_protocol_id: string;
    correlation_id: string;
    created_at: Date | string;
    completed_at: Date | string;
  };
  assert.deepEqual(
    {
      handoffProofId: publicProofRow.handoff_proof_id,
      reservationId: publicProofRow.reservation_id,
      protocolId: publicProofRow.public_protocol_id,
      correlationId: publicProofRow.correlation_id
    },
    {
      handoffProofId: publicConfirmation.data.durableHandoffProof.id,
      reservationId: publicConfirmation.data.reservation.id,
      protocolId: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
      correlationId: 'public-success-correlation'
    }
  );
  assert.ok(publicProofRow.created_at);
  assert.ok(publicProofRow.completed_at);
  // Communications are opt-in and are committed with this successful public
  // reservation. Verify rendered snapshots, their one-to-one durable jobs,
  // and the deliberately minimal outbox payload.
  const [communicationRows] = await pool.query(
    `SELECT d.id, d.reservation_id, d.party_id, d.topic, d.recipient_kind, d.recipient,
            d.locale, d.template_id, d.template_version, d.template_hash,
            d.rendered_subject, d.rendered_text, d.rendered_hash, d.message_id,
            d.deduplication_key, d.correlation_id, d.outbox_job_id, d.dispatch_state,
            d.accepted_at, d.provider_message_reference, d.crm_recorded_at,
            d.privacy_state, d.privacy_version, d.retention_expires_at,
            d.payload_redacted_at, d.created_at,
            o.id AS job_id, o.owner, o.topic AS job_topic, o.payload,
            o.payload_classification, o.status AS job_status, o.deduplication_key AS job_deduplication_key,
            o.correlation_id AS job_correlation_id, o.retention_expires_at AS job_retention_expires_at
       FROM booking_communication_dispatches d
       JOIN durable_outbox_jobs o ON o.id = d.outbox_job_id
      WHERE d.reservation_id = ?
      ORDER BY d.topic`,
    [publicConfirmation.data.reservation.id]
  );
  assert.equal((communicationRows as unknown[]).length, 2);
  const communication = communicationRows as Array<{
    id: string;
    reservation_id: string;
    party_id: string;
    topic: string;
    recipient_kind: string;
    recipient: string;
    locale: string;
    template_id: string;
    template_version: number;
    template_hash: string;
    rendered_subject: string;
    rendered_text: string;
    rendered_hash: string;
    message_id: string;
    deduplication_key: string;
    correlation_id: string;
    outbox_job_id: string;
    dispatch_state: string;
    accepted_at: Date | string | null;
    provider_message_reference: string | null;
    crm_recorded_at: Date | string | null;
    privacy_state: string;
    privacy_version: number;
    retention_expires_at: Date | string;
    payload_redacted_at: Date | string | null;
    created_at: Date | string;
    job_id: string;
    owner: string;
    job_topic: string;
    payload: unknown;
    payload_classification: string;
    job_status: string;
    job_deduplication_key: string;
    job_correlation_id: string | null;
    job_retention_expires_at: Date | string;
  }>;
  const guestCommunication = communication.find(
    (row) => row.topic === 'reservation-confirmation'
  );
  const internalCommunication = communication.find(
    (row) => row.topic === 'reservation-internal-notification'
  );
  assert.ok(guestCommunication);
  assert.ok(internalCommunication);
  if (!guestCommunication || !internalCommunication)
    throw new Error('communication dispatch rows missing');
  const guestName = `${publicIntake.guest.givenName} ${publicIntake.guest.familyName}`;
  const guestRendered = renderBookingCommunication(
    getBookingCommunicationTemplate('reservation-confirmation', 'pl', 'guest'),
    {
      arrivalDate: publicIntake.prepared.arrival,
      departureDate: publicIntake.prepared.departure,
      guestCount: String(publicQuote.data.snapshot.evaluation.request.guests),
      guestName,
      reservationReference: publicConfirmation.data.reservation.id,
      resourceName: publicQuote.data.snapshot.resource.label
    }
  );
  const internalRendered = renderBookingCommunication(
    getBookingCommunicationTemplate(
      'reservation-internal-notification',
      'en',
      'internal'
    ),
    {
      arrivalDate: publicIntake.prepared.arrival,
      departureDate: publicIntake.prepared.departure,
      guestCount: String(publicQuote.data.snapshot.evaluation.request.guests),
      guestEmail: publicIntake.guest.email,
      guestName,
      reservationReference: publicConfirmation.data.reservation.id,
      resourceName: publicQuote.data.snapshot.resource.label
    }
  );
  const dispatchIds = new Set<string>();
  const jobIds = new Set<string>();
  const communicationPiiMarkers = [
    publicIntake.guest.givenName,
    publicIntake.guest.familyName,
    publicIntake.guest.email,
    publicIntake.guest.phone,
    publicIntake.guest.address.streetAddress,
    publicIntake.guest.address.postalCode,
    publicIntake.guest.address.locality
  ];
  for (const row of communication) {
    assert.match(
      row.id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
    );
    assert.equal(dispatchIds.has(row.id), false);
    dispatchIds.add(row.id);
    assert.equal(jobIds.has(row.job_id), false);
    jobIds.add(row.job_id);
    assert.equal(row.reservation_id, publicConfirmation.data.reservation.id);
    assert.equal(row.party_id, publicIntake.guest.partyId);
    assert.equal(row.dispatch_state, 'queued');
    assert.equal(row.accepted_at, null);
    assert.equal(row.provider_message_reference, null);
    assert.equal(row.crm_recorded_at, null);
    assert.equal(row.privacy_state, 'active');
    assert.equal(row.privacy_version, 1);
    assert.match(
      row.message_id,
      /^<booking\.[0-9a-f-]+@booking-runtime\.example\.invalid>$/u
    );
    assert.equal(row.owner, 'carlinacms.booking');
    assert.equal(row.job_topic, row.topic);
    assert.equal(row.job_status, 'queued');
    assert.equal(row.payload_classification, 'personal');
    assert.equal(row.job_id, row.outbox_job_id);
    assert.equal(row.job_deduplication_key, row.deduplication_key);
    assert.equal(row.job_correlation_id, row.correlation_id);
    // The shared durable-work migration intentionally uses DATETIME (second
    // precision), while the Booking snapshot keeps DATETIME(6). The retained
    // deadline must therefore agree within the one-second substrate loss.
    assert.ok(
      Math.abs(
        new Date(row.job_retention_expires_at).getTime() -
          new Date(row.retention_expires_at).getTime()
      ) < 1000
    );
    assert.ok(
      Math.abs(
        new Date(row.retention_expires_at).getTime() -
          new Date(row.created_at).getTime() -
          30 * 24 * 60 * 60 * 1000
      ) < 1000
    );
    const payload = (
      typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload
    ) as Record<string, unknown>;
    assert.deepEqual(Object.keys(payload).sort(), [
      'contractVersion',
      'dispatchId'
    ]);
    assert.equal(payload.contractVersion, 'booking-communication-dispatch-v1');
    assert.equal(payload.dispatchId, row.id);
    const serializedPayload = JSON.stringify(payload);
    for (const marker of [
      ...communicationPiiMarkers,
      row.rendered_subject,
      row.rendered_text
    ])
      assert.equal(serializedPayload.includes(marker), false);
  }
  assert.equal(guestCommunication.recipient_kind, 'guest');
  assert.equal(guestCommunication.recipient, publicIntake.guest.email);
  assert.equal(guestCommunication.locale, 'pl');
  assert.equal(
    guestCommunication.template_id,
    guestRendered.metadata.templateId
  );
  assert.equal(
    guestCommunication.template_version,
    guestRendered.metadata.templateVersion
  );
  assert.equal(
    guestCommunication.template_hash,
    guestRendered.metadata.templateHash
  );
  assert.equal(guestCommunication.rendered_subject, guestRendered.subject);
  assert.equal(guestCommunication.rendered_text, guestRendered.text);
  assert.equal(guestCommunication.rendered_hash, guestRendered.renderedHash);
  assert.equal(
    guestCommunication.deduplication_key,
    `booking:${publicConfirmation.data.reservation.id}:reservation-confirmation`
  );
  assert.equal(
    guestCommunication.correlation_id,
    `booking:${publicConfirmation.data.reservation.id}`
  );
  assert.equal(internalCommunication.recipient_kind, 'internal');
  assert.equal(
    internalCommunication.recipient,
    communicationConfiguration.internalRecipient
  );
  assert.equal(internalCommunication.locale, 'en');
  assert.equal(
    internalCommunication.template_id,
    internalRendered.metadata.templateId
  );
  assert.equal(
    internalCommunication.template_version,
    internalRendered.metadata.templateVersion
  );
  assert.equal(
    internalCommunication.template_hash,
    internalRendered.metadata.templateHash
  );
  assert.equal(
    internalCommunication.rendered_subject,
    internalRendered.subject
  );
  assert.equal(internalCommunication.rendered_text, internalRendered.text);
  assert.equal(
    internalCommunication.rendered_hash,
    internalRendered.renderedHash
  );
  assert.equal(
    internalCommunication.deduplication_key,
    `booking:${publicConfirmation.data.reservation.id}:reservation-internal-notification`
  );
  assert.equal(
    internalCommunication.correlation_id,
    `booking:${publicConfirmation.data.reservation.id}`
  );
  const [communicationCountBeforeRows] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM booking_reservations WHERE id = ?) AS reservations, (SELECT COUNT(*) FROM booking_communication_dispatches WHERE reservation_id = ?) AS dispatches, (SELECT COUNT(*) FROM durable_outbox_jobs WHERE owner = ? AND correlation_id = ?) AS jobs',
    [
      publicConfirmation.data.reservation.id,
      publicConfirmation.data.reservation.id,
      'carlinacms.booking',
      `booking:${publicConfirmation.data.reservation.id}`
    ]
  );
  const communicationCountBefore = communicationCountBeforeRows[0] as {
    reservations: number | string;
    dispatches: number | string;
    jobs: number | string;
  };
  assert.deepEqual(
    {
      reservations: Number(communicationCountBefore.reservations),
      dispatches: Number(communicationCountBefore.dispatches),
      jobs: Number(communicationCountBefore.jobs)
    },
    { reservations: 1, dispatches: 2, jobs: 2 }
  );
  const publicReplay = await publicCompletionService.confirmPublicReservation(
    {
      intakeId: publicIntake.prepared.id,
      lockVersion: publicIntake.prepared.version,
      correlationId: 'public-success-correlation'
    },
    'public-success-confirm',
    systemActor
  );
  assert.deepEqual(publicReplay, {
    ok: true,
    status: 200,
    data: publicConfirmation.data,
    replayed: true
  });
  const [communicationCountAfterRows] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM booking_reservations WHERE id = ?) AS reservations, (SELECT COUNT(*) FROM booking_communication_dispatches WHERE reservation_id = ?) AS dispatches, (SELECT COUNT(*) FROM durable_outbox_jobs WHERE owner = ? AND correlation_id = ?) AS jobs',
    [
      publicConfirmation.data.reservation.id,
      publicConfirmation.data.reservation.id,
      'carlinacms.booking',
      `booking:${publicConfirmation.data.reservation.id}`
    ]
  );
  assert.deepEqual(communicationCountAfterRows[0], communicationCountBefore);
  const [publicReceiptRows] = await pool.query(
    "SELECT request_hash FROM booking_command_receipts WHERE request_id = 'public-success-confirm'"
  );
  assert.equal((publicReceiptRows as unknown[]).length, 1);
  assert.equal(
    (publicReceiptRows[0] as { request_hash: string }).request_hash.includes(
      publicConfirmation.data.durableHandoffProof.id
    ),
    false
  );

  const verifyInput = {
    proofId: publicConfirmation.data.durableHandoffProof.id,
    proofKind: BOOKING_PUBLIC_RESERVATION_HANDOFF_PROOF_KIND,
    protocolId: BOOKING_PUBLIC_RESERVATION_OPERATION_ID,
    correlationId: 'public-success-correlation'
  } as const;
  assert.equal(
    await intakeService.verifyPublicReservationHandoff(
      verifyInput,
      systemActor
    ),
    true
  );
  for (const changed of [
    { ...verifyInput, proofId: '21111111-1111-4111-8111-111111111111' },
    { ...verifyInput, proofKind: 'wrong-proof-kind' },
    { ...verifyInput, protocolId: 'wrong.protocol' },
    { ...verifyInput, correlationId: 'wrong-correlation' },
    { ...verifyInput, proofId: 'malformed' }
  ])
    assert.equal(
      await intakeService.verifyPublicReservationHandoff(changed, systemActor),
      false
    );

  const collisionQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-08-22',
          departure: '2027-08-24',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'public-collision-quote',
      actor
    ),
    'public collision quote'
  );
  assert.equal(collisionQuote.ok, true);
  const collisionHold = await service.createHold(
    { quoteId: collisionQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'public-collision-hold',
    actor
  );
  assert.equal(collisionHold.ok, true);
  if (!collisionHold.ok) throw new Error('public collision hold failed');
  const collisionIntake = await preparedIntake(
    collisionHold.data,
    'public-collision'
  );
  const collisionFailure = await intakeService.confirmPublicReservation(
    {
      intakeId: collisionIntake.prepared.id,
      lockVersion: collisionIntake.prepared.version,
      correlationId: 'public-success-correlation'
    },
    'public-collision-confirm',
    systemActor
  );
  assert.deepEqual(collisionFailure, {
    ok: false,
    status: 409,
    code: 'conflict',
    message: 'Booking request conflicts with current state.'
  });
  const [collisionReservationRows] = await pool.query(
    'SELECT id FROM booking_reservations WHERE hold_id = ?',
    [collisionHold.data.id]
  );
  assert.equal((collisionReservationRows as unknown[]).length, 0);
  const [collisionProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
    ['public-success-correlation']
  );
  assert.equal((collisionProofRows as unknown[]).length, 1);

  const resumedNoPaymentPolicyDraft =
    await service.createReservationPolicyDraft(
      {
        resourceId,
        label: 'Public no-payment policy after refusal fixtures',
        deposit: { mode: 'none' },
        balanceDue: { mode: 'on-arrival' },
        cancellation: { mode: 'non-refundable' }
      },
      'public-no-payment-policy-resume-draft',
      actor
    );
  assert.equal(resumedNoPaymentPolicyDraft.ok, true);
  if (!resumedNoPaymentPolicyDraft.ok)
    throw new Error('public resumed no-payment policy draft failed');
  const resumedNoPaymentPolicy = await service.publishReservationPolicy(
    {
      policyId: resumedNoPaymentPolicyDraft.data.id,
      lockVersion: resumedNoPaymentPolicyDraft.data.lockVersion
    },
    'public-no-payment-policy-resume-publish',
    actor
  );
  assert.equal(resumedNoPaymentPolicy.ok, true);
  if (!resumedNoPaymentPolicy.ok)
    throw new Error('public resumed no-payment policy publish failed');

  const publicRaceQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-08-26',
          departure: '2027-08-28',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'public-race-quote',
      actor
    ),
    'public race quote'
  );
  assert.equal(publicRaceQuote.ok, true);
  const publicRaceHold = await service.createHold(
    { quoteId: publicRaceQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'public-race-hold',
    actor
  );
  assert.equal(publicRaceHold.ok, true);
  if (!publicRaceHold.ok) throw new Error('public race hold failed');
  const publicRaceIntake = await preparedIntake(
    publicRaceHold.data,
    'public-race'
  );
  const publicRacePool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: databaseName,
    connectionLimit: 2,
    timezone: 'Z'
  });
  try {
    const publicRaceDatabase = drizzle(publicRacePool, {
      schema: { ...coreSchema, ...bookingSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    const publicRaceService = publicConfirmationService(
      publicRaceDatabase,
      'race-b'
    );
    const publicRacePrimaryService = publicConfirmationService(
      database,
      'race-a'
    );
    const publicRaceResults = await Promise.all([
      publicRacePrimaryService.confirmPublicReservation(
        {
          intakeId: publicRaceIntake.prepared.id,
          lockVersion: publicRaceIntake.prepared.version,
          correlationId: 'public-race-correlation'
        },
        'public-race-a',
        systemActor
      ),
      publicRaceService.confirmPublicReservation(
        {
          intakeId: publicRaceIntake.prepared.id,
          lockVersion: publicRaceIntake.prepared.version,
          correlationId: 'public-race-correlation'
        },
        'public-race-b',
        systemActor
      )
    ]);
    assert.equal(
      publicRaceResults.filter((item) => item.ok && item.status === 201).length,
      1,
      JSON.stringify(publicRaceResults)
    );
    assert.equal(
      publicRaceResults.filter((item) => !item.ok && item.code === 'conflict')
        .length,
      1
    );
    const [publicRaceProofRows] = await pool.query(
      'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
      ['public-race-correlation']
    );
    assert.equal((publicRaceProofRows as unknown[]).length, 1);
  } finally {
    await publicRacePool.end();
  }

  const proofRollbackQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-08-30',
          departure: '2027-09-01',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'public-proof-rollback-quote',
      actor
    ),
    'public proof rollback quote'
  );
  assert.equal(proofRollbackQuote.ok, true);
  const proofRollbackHold = await service.createHold(
    { quoteId: proofRollbackQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'public-proof-rollback-hold',
    actor
  );
  assert.equal(proofRollbackHold.ok, true);
  if (!proofRollbackHold.ok)
    throw new Error('public proof rollback hold failed');
  const proofRollbackIntake = await preparedIntake(
    proofRollbackHold.data,
    'public-proof-rollback'
  );
  const proofRollbackIntakeBefore = await intakeService.readReservationIntake(
    { intakeId: proofRollbackIntake.prepared.id },
    systemActor
  );
  assert.equal(proofRollbackIntakeBefore.ok, true);
  const proofRollbackHoldBefore = await service.readHold(
    { holdId: proofRollbackHold.data.id },
    actor
  );
  assert.equal(proofRollbackHoldBefore.ok, true);
  const proofRollbackService = publicConfirmationService(
    database,
    'proof-rollback'
  );
  await pool.query(
    "CREATE TRIGGER booking_runtime_fail_public_proof BEFORE INSERT ON booking_public_reservation_completion_proofs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected public proof failure'"
  );
  try {
    const proofRollbackResult =
      await proofRollbackService.confirmPublicReservation(
        {
          intakeId: proofRollbackIntake.prepared.id,
          lockVersion: proofRollbackIntake.prepared.version,
          correlationId: 'public-proof-rollback-correlation'
        },
        'public-proof-rollback-confirm',
        systemActor
      );
    assert.deepEqual(proofRollbackResult, {
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Booking storage is unavailable.'
    });
  } finally {
    await pool.query('DROP TRIGGER booking_runtime_fail_public_proof');
  }
  const proofRollbackIntakeAfter = await intakeService.readReservationIntake(
    { intakeId: proofRollbackIntake.prepared.id },
    systemActor
  );
  assert.deepEqual(proofRollbackIntakeAfter, proofRollbackIntakeBefore);
  const proofRollbackHoldAfter = await service.readHold(
    { holdId: proofRollbackHold.data.id },
    actor
  );
  assert.deepEqual(proofRollbackHoldAfter, proofRollbackHoldBefore);
  const [proofRollbackReservationRows] = await pool.query(
    'SELECT id FROM booking_reservations WHERE hold_id = ?',
    [proofRollbackHold.data.id]
  );
  assert.equal((proofRollbackReservationRows as unknown[]).length, 0);
  const [proofRollbackProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
    ['public-proof-rollback-correlation']
  );
  assert.equal((proofRollbackProofRows as unknown[]).length, 0);
  const [proofRollbackReceiptRows] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE request_id = 'public-proof-rollback-confirm'"
  );
  assert.equal((proofRollbackReceiptRows as unknown[]).length, 0);
  const invalidProofService = createBookingReservationIntakeService({
    database,
    clock,
    idFactory: { next: () => 'invalid-proof-id' },
    evidenceProtector: evidenceProtector(evidenceKeys)
  });
  const invalidProofResult = await invalidProofService.confirmPublicReservation(
    {
      intakeId: proofRollbackIntake.prepared.id,
      lockVersion: proofRollbackIntake.prepared.version,
      correlationId: 'public-invalid-proof-correlation'
    },
    'public-invalid-proof-confirm',
    systemActor
  );
  assert.deepEqual(invalidProofResult, {
    ok: false,
    status: 503,
    code: 'unavailable',
    message: 'Booking storage is unavailable.'
  });
  const [invalidProofReservationRows] = await pool.query(
    'SELECT id FROM booking_reservations WHERE hold_id = ?',
    [proofRollbackHold.data.id]
  );
  assert.equal((invalidProofReservationRows as unknown[]).length, 0);
  const [invalidProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
    ['public-invalid-proof-correlation']
  );
  assert.equal((invalidProofRows as unknown[]).length, 0);
  const [invalidProofReceiptRows] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE request_id = 'public-invalid-proof-confirm'"
  );
  assert.equal((invalidProofReceiptRows as unknown[]).length, 0);

  const auditRollbackQuote = requireQuote(
    await service.issueQuote(
      {
        resourceId,
        request: {
          arrival: '2027-09-03',
          departure: '2027-09-05',
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      'public-audit-rollback-quote',
      actor
    ),
    'public audit rollback quote'
  );
  assert.equal(auditRollbackQuote.ok, true);
  const auditRollbackHold = await service.createHold(
    { quoteId: auditRollbackQuote.data.id, expiresAt: utcExpiry(24 * 60) },
    'public-audit-rollback-hold',
    actor
  );
  assert.equal(auditRollbackHold.ok, true);
  if (!auditRollbackHold.ok)
    throw new Error('public audit rollback hold failed');
  const auditRollbackIntake = await preparedIntake(
    auditRollbackHold.data,
    'public-audit-rollback'
  );
  const auditRollbackIntakeBefore = await intakeService.readReservationIntake(
    { intakeId: auditRollbackIntake.prepared.id },
    systemActor
  );
  assert.equal(auditRollbackIntakeBefore.ok, true);
  const auditRollbackHoldBefore = await service.readHold(
    { holdId: auditRollbackHold.data.id },
    actor
  );
  assert.equal(auditRollbackHoldBefore.ok, true);
  const auditRollbackService = publicConfirmationService(
    database,
    'audit-rollback'
  );
  await pool.query(
    "CREATE TRIGGER booking_runtime_fail_public_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected public audit failure'"
  );
  try {
    const auditRollbackResult =
      await auditRollbackService.confirmPublicReservation(
        {
          intakeId: auditRollbackIntake.prepared.id,
          lockVersion: auditRollbackIntake.prepared.version,
          correlationId: 'public-audit-rollback-correlation'
        },
        'public-audit-rollback-confirm',
        systemActor
      );
    assert.deepEqual(auditRollbackResult, {
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Booking storage is unavailable.'
    });
  } finally {
    await pool.query('DROP TRIGGER booking_runtime_fail_public_audit');
  }
  const auditRollbackIntakeAfter = await intakeService.readReservationIntake(
    { intakeId: auditRollbackIntake.prepared.id },
    systemActor
  );
  assert.deepEqual(auditRollbackIntakeAfter, auditRollbackIntakeBefore);
  const auditRollbackHoldAfter = await service.readHold(
    { holdId: auditRollbackHold.data.id },
    actor
  );
  assert.deepEqual(auditRollbackHoldAfter, auditRollbackHoldBefore);
  const [auditRollbackReservationRows] = await pool.query(
    'SELECT id FROM booking_reservations WHERE hold_id = ?',
    [auditRollbackHold.data.id]
  );
  assert.equal((auditRollbackReservationRows as unknown[]).length, 0);
  const [auditRollbackProofRows] = await pool.query(
    'SELECT handoff_proof_id FROM booking_public_reservation_completion_proofs WHERE correlation_id = ?',
    ['public-audit-rollback-correlation']
  );
  assert.equal((auditRollbackProofRows as unknown[]).length, 0);
  const [auditRollbackReceiptRows] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE request_id = 'public-audit-rollback-confirm'"
  );
  assert.equal((auditRollbackReceiptRows as unknown[]).length, 0);

  // Booking 0007 is a dependent privacy participant. Exercise the actual
  // repository against the prepared intake created above, including bounded
  // projection, idempotent action evidence, hold blocking, erasure of child
  // PII, retained legal evidence, and transaction rollback.
  const privacyAudit: DataSubjectRetentionAuditReferenceV2 = {
    surface: 'admin',
    actorId: 'booking-privacy-runtime-admin',
    auditCorrelationId: 'booking-privacy-runtime-audit'
  };
  const privacyIdentityActive: DataSubjectIdentityResolution = {
    requestedSubjectId: corruptionIntake.guest.partyId,
    canonicalSubjectId: corruptionIntake.guest.partyId,
    memberSubjectIds: [corruptionIntake.guest.partyId],
    familyCommitment: 'a'.repeat(64),
    canonicalState: 'active',
    canonicalVersion: 1,
    correlationId: 'booking-privacy-runtime-correlation'
  };
  const privacyIdentityRestricted: DataSubjectIdentityResolution = {
    ...privacyIdentityActive,
    canonicalState: 'restricted'
  };
  const privacyParticipant = createBookingPrivacyParticipant({
    database,
    legalHoldReasonCode: 'booking-retention-review',
    clock,
    idFactory: {
      next: () =>
        `booking-privacy-action-${String(++sequence).padStart(4, '0')}`
    }
  });
  const [privacyRootBeforeRows] = await pool.query(
    'SELECT snapshot_hash FROM booking_reservation_intakes WHERE id = ?',
    [corruptionIntake.prepared.id]
  );
  const privacySnapshotHash = (
    privacyRootBeforeRows[0] as { snapshot_hash: string }
  ).snapshot_hash;
  const privacyExportRequest = {
    identityResolution: privacyIdentityActive,
    requestId: 'booking-privacy-runtime-export',
    maxRecords: 5_000,
    maxBytes: 10_000_000
  } as const;
  const privacyExport = await privacyParticipant.export(
    privacyExportRequest,
    privacyAudit
  );
  assert.equal(privacyExport.completed, true);
  assert.equal(privacyExport.outcome, 'completed');
  assert.equal(privacyExport.records.length >= 4, true);
  for (const record of privacyExport.records)
    assert.equal(isSafeBookingPrivacyExportRecord(record), true);
  const serializedPrivacyExport = JSON.stringify(privacyExport.records);
  assert.equal(serializedPrivacyExport.includes(privacySnapshotHash), false);
  assert.equal(serializedPrivacyExport.includes('snapshotHash'), false);
  assert.equal(serializedPrivacyExport.includes('snapshot_hash'), false);
  const privacyExportReplay = await privacyParticipant.export(
    privacyExportRequest,
    privacyAudit
  );
  assert.equal(privacyExportReplay.completed, true);
  assert.equal(privacyExportReplay.outcome, 'completed');

  // Two independent connections must converge on the unique request ledger
  // instead of translating the losing insert race to participant-unavailable.
  const privacyRacePool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: databaseName,
    connectionLimit: 2,
    timezone: 'Z'
  });
  try {
    const privacyRaceDatabase = drizzle(privacyRacePool, {
      schema: { ...coreSchema, ...bookingSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    const privacyRaceParticipant = createBookingPrivacyParticipant({
      database: privacyRaceDatabase,
      legalHoldReasonCode: 'booking-retention-review',
      clock,
      idFactory: {
        next: () =>
          `booking-privacy-race-${String(++sequence).padStart(4, '0')}`
      }
    });
    const raceRequest = {
      identityResolution: privacyIdentityActive,
      requestId: 'booking-privacy-runtime-concurrent-restrict'
    } as const;
    const raceResults = await Promise.all([
      privacyParticipant.restrict(raceRequest, privacyAudit),
      privacyRaceParticipant.restrict(raceRequest, privacyAudit)
    ]);
    assert.equal(
      raceResults.every(
        (result) => result.completed && result.outcome === 'completed'
      ),
      true
    );
    const [raceActionRows] = await pool.query(
      'SELECT request_id FROM booking_privacy_actions WHERE request_id = ?',
      [raceRequest.requestId]
    );
    assert.equal((raceActionRows as unknown[]).length, 1);
  } finally {
    await privacyRacePool.end();
  }

  const privacyRestrictRequest = {
    identityResolution: privacyIdentityActive,
    requestId: 'booking-privacy-runtime-restrict'
  } as const;
  const privacyRestricted = await privacyParticipant.restrict(
    privacyRestrictRequest,
    privacyAudit
  );
  assert.deepEqual(privacyRestricted, {
    participantId: 'booking',
    requestId: privacyRestrictRequest.requestId,
    operation: 'restrict',
    canonicalSubjectId: privacyIdentityActive.canonicalSubjectId,
    canonicalVersion: privacyIdentityActive.canonicalVersion,
    familyCommitment: privacyIdentityActive.familyCommitment,
    correlationId: privacyIdentityActive.correlationId,
    completed: true,
    outcome: 'completed',
    subjectVersion: privacyIdentityActive.canonicalVersion,
    blockerCodes: []
  });
  const privacyRestrictedReplay = await privacyParticipant.restrict(
    privacyRestrictRequest,
    privacyAudit
  );
  assert.equal(privacyRestrictedReplay.completed, true);
  const privacyRestrictConflict = await privacyParticipant.restrict(
    privacyRestrictRequest,
    {
      ...privacyAudit,
      auditCorrelationId: 'booking-privacy-runtime-conflict-audit'
    }
  );
  assert.deepEqual(privacyRestrictConflict, {
    ...privacyRestricted,
    completed: false,
    outcome: 'blocked',
    blockerCodes: ['conflict']
  });
  const [privacyStateAfterRestrictRows] = await pool.query(
    'SELECT privacy_state FROM booking_reservation_intakes WHERE id = ?',
    [corruptionIntake.prepared.id]
  );
  assert.equal(
    (privacyStateAfterRestrictRows[0] as { privacy_state: string })
      .privacy_state,
    'restricted'
  );

  const privacyHoldRequest = {
    identityResolution: privacyIdentityRestricted,
    requestId: 'booking-privacy-runtime-hold'
  } as const;
  const privacyHeld = await privacyParticipant.placeLegalHold(
    privacyHoldRequest,
    privacyAudit
  );
  assert.equal(privacyHeld.completed, true);
  const [privacyHoldRows] = await pool.query(
    'SELECT active, reason_code FROM booking_party_legal_hold_states WHERE party_id = ?',
    [corruptionIntake.guest.partyId]
  );
  assert.equal(Number((privacyHoldRows[0] as { active: number }).active), 1);
  assert.equal(
    (privacyHoldRows[0] as { reason_code: string }).reason_code,
    'booking-retention-review'
  );
  const privacyBlockedAnonymizeRequest = {
    identityResolution: privacyIdentityRestricted,
    requestId: 'booking-privacy-runtime-hold-block',
    retainEvidence: true
  } as const;
  const privacyBlockedAnonymize = await privacyParticipant.anonymize(
    privacyBlockedAnonymizeRequest,
    privacyAudit
  );
  assert.equal(privacyBlockedAnonymize.completed, false);
  assert.equal(privacyBlockedAnonymize.outcome, 'blocked');
  assert.deepEqual(privacyBlockedAnonymize.blockerCodes, ['legal-hold-active']);
  const privacyBlockedReplay = await privacyParticipant.anonymize(
    privacyBlockedAnonymizeRequest,
    privacyAudit
  );
  assert.deepEqual(privacyBlockedReplay, privacyBlockedAnonymize);
  const privacyReleased = await privacyParticipant.releaseLegalHold(
    {
      identityResolution: privacyIdentityRestricted,
      requestId: 'booking-privacy-runtime-hold-release'
    },
    privacyAudit
  );
  assert.equal(privacyReleased.completed, true);
  const [privacyHoldReleasedRows] = await pool.query(
    'SELECT active, released_action_id FROM booking_party_legal_hold_states WHERE party_id = ?',
    [corruptionIntake.guest.partyId]
  );
  assert.equal(
    Number((privacyHoldReleasedRows[0] as { active: number }).active),
    0
  );
  assert.equal(
    typeof (privacyHoldReleasedRows[0] as { released_action_id: string })
      .released_action_id,
    'string'
  );

  const privacyAnonymizeRequest = {
    identityResolution: privacyIdentityRestricted,
    requestId: 'booking-privacy-runtime-anonymize',
    retainEvidence: true
  } as const;
  const privacyAnonymized = await privacyParticipant.anonymize(
    privacyAnonymizeRequest,
    privacyAudit
  );
  assert.equal(privacyAnonymized.completed, true);
  assert.equal(privacyAnonymized.outcome, 'completed');
  assert.deepEqual(privacyAnonymized.blockerCodes, []);
  const privacyAnonymizedReplay = await privacyParticipant.anonymize(
    privacyAnonymizeRequest,
    privacyAudit
  );
  assert.deepEqual(privacyAnonymizedReplay, privacyAnonymized);
  const privacyAnonymizeConflict = await privacyParticipant.anonymize(
    { ...privacyAnonymizeRequest, retainEvidence: false },
    privacyAudit
  );
  assert.equal(privacyAnonymizeConflict.completed, false);
  assert.deepEqual(privacyAnonymizeConflict.blockerCodes, ['validation']);
  const [privacyAnonymizedRootRows] = await pool.query(
    `SELECT state, privacy_state, party_id, party_version, snapshot_version,
            snapshot_hash, snapshot, anonymized_at
       FROM booking_reservation_intakes WHERE id = ?`,
    [corruptionIntake.prepared.id]
  );
  const privacyAnonymizedRoot = privacyAnonymizedRootRows[0] as {
    state: string;
    privacy_state: string;
    party_id: string | null;
    party_version: number | null;
    snapshot_version: string | null;
    snapshot_hash: string;
    snapshot: unknown;
    anonymized_at: Date | string | null;
  };
  assert.equal(privacyAnonymizedRoot.state, 'prepared');
  assert.equal(privacyAnonymizedRoot.privacy_state, 'anonymized');
  assert.equal(privacyAnonymizedRoot.party_id, null);
  assert.equal(privacyAnonymizedRoot.party_version, null);
  assert.equal(privacyAnonymizedRoot.snapshot_version, null);
  assert.equal(privacyAnonymizedRoot.snapshot_hash, privacySnapshotHash);
  assert.equal(privacyAnonymizedRoot.snapshot, null);
  assert.ok(privacyAnonymizedRoot.anonymized_at);
  const [privacyGuestAfterRows] = await pool.query(
    'SELECT intake_id FROM booking_reservation_guest_snapshots WHERE intake_id = ?',
    [corruptionIntake.prepared.id]
  );
  const [privacyWishesAfterRows] = await pool.query(
    'SELECT intake_id FROM booking_reservation_special_wishes WHERE intake_id = ?',
    [corruptionIntake.prepared.id]
  );
  const [privacyLegalAfterRows] = await pool.query(
    'SELECT intake_id FROM booking_reservation_legal_receipt_snapshots WHERE intake_id = ?',
    [corruptionIntake.prepared.id]
  );
  assert.equal((privacyGuestAfterRows as unknown[]).length, 0);
  assert.equal((privacyWishesAfterRows as unknown[]).length, 0);
  assert.equal((privacyLegalAfterRows as unknown[]).length, 0);
  const [privacyRetainedEvidenceRows] = await pool.query(
    `SELECT intake_id, requirement_code, document_code, version_label, locale,
            content_hash, kind, channel, occurred_at, recorded_at, retained_at
       FROM booking_reservation_retained_legal_evidence WHERE intake_id = ?`,
    [corruptionIntake.prepared.id]
  );
  assert.equal((privacyRetainedEvidenceRows as unknown[]).length, 1);
  const retainedEvidence = privacyRetainedEvidenceRows[0] as Record<
    string,
    unknown
  >;
  assert.deepEqual(Object.keys(retainedEvidence).sort(), [
    'channel',
    'content_hash',
    'document_code',
    'intake_id',
    'kind',
    'locale',
    'occurred_at',
    'recorded_at',
    'requirement_code',
    'retained_at',
    'version_label'
  ]);
  const serializedPrivacyActions = JSON.stringify(
    await pool.query(
      `SELECT request_id, request_hash, operation, outcome, family_commitment,
            canonical_version, actor_id, audit_correlation_id, retain_evidence
       FROM booking_privacy_actions WHERE request_id IN (?, ?, ?, ?, ?)`,
      [
        privacyExportRequest.requestId,
        privacyRestrictRequest.requestId,
        privacyHoldRequest.requestId,
        privacyBlockedAnonymizeRequest.requestId,
        privacyAnonymizeRequest.requestId
      ]
    )
  );
  assert.equal(serializedPrivacyActions.includes(privacySnapshotHash), false);
  assert.equal(
    serializedPrivacyActions.includes(corruptionIntake.guest.email),
    false
  );
  assert.equal(
    serializedPrivacyActions.includes(corruptionIntake.wishes ?? ''),
    false
  );
  const privacyIdentityAnonymized: DataSubjectIdentityResolution = {
    ...privacyIdentityRestricted,
    canonicalState: 'anonymized',
    canonicalVersion: 2
  };
  const privacyAfterAnonymizeHold = await privacyParticipant.placeLegalHold(
    {
      identityResolution: privacyIdentityAnonymized,
      requestId: 'booking-privacy-runtime-terminal-hold'
    },
    privacyAudit
  );
  assert.equal(privacyAfterAnonymizeHold.completed, false);
  assert.deepEqual(privacyAfterAnonymizeHold.blockerCodes, ['conflict']);

  // Force the action ledger insert to fail after the intake update. The
  // participant must return unavailable and roll the privacy state back.
  const rollbackIdentity: DataSubjectIdentityResolution = {
    requestedSubjectId: reservationAuditIntake.guest.partyId,
    canonicalSubjectId: reservationAuditIntake.guest.partyId,
    memberSubjectIds: [reservationAuditIntake.guest.partyId],
    familyCommitment: 'b'.repeat(64),
    canonicalState: 'active',
    canonicalVersion: 1,
    correlationId: 'booking-privacy-runtime-rollback-correlation'
  };
  const rollbackRequest = {
    identityResolution: rollbackIdentity,
    requestId: 'booking-privacy-runtime-rollback'
  } as const;
  await pool.query(
    "CREATE TRIGGER booking_runtime_fail_privacy_action BEFORE INSERT ON booking_privacy_actions FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected privacy action failure'"
  );
  try {
    const rollbackResult = await privacyParticipant.restrict(
      rollbackRequest,
      privacyAudit
    );
    assert.equal(rollbackResult.completed, false);
    assert.equal(rollbackResult.outcome, 'unavailable');
    assert.deepEqual(rollbackResult.blockerCodes, ['participant-unavailable']);
  } finally {
    await pool.query('DROP TRIGGER booking_runtime_fail_privacy_action');
  }
  const [rollbackStateRows] = await pool.query(
    'SELECT privacy_state FROM booking_reservation_intakes WHERE id = ?',
    [reservationAuditIntake.prepared.id]
  );
  assert.equal(
    (rollbackStateRows[0] as { privacy_state: string }).privacy_state,
    'active'
  );
  const [rollbackActionRows] = await pool.query(
    'SELECT request_id FROM booking_privacy_actions WHERE request_id = ?',
    [rollbackRequest.requestId]
  );
  assert.equal((rollbackActionRows as unknown[]).length, 0);

  // A separate empty resource keeps archive blocking attributable to this one
  // reservation while the earlier runtime fixtures remain intact.
  const lifecycleNow = await readDatabaseUtcNow();
  const { bookedTimezone, alternateTimezone } = selectBookingLifecycleTimezones(
    lifecycleNow,
    localCivilDateAt
  );
  const stayResourceResult = await service.createResource(
    {
      code: 'stay-lifecycle-runtime',
      label: 'Stay lifecycle runtime fixture',
      timezone: bookedTimezone,
      currency: 'PLN'
    },
    'stay-lifecycle-resource-create',
    actor
  );
  assert.equal(stayResourceResult.ok, true);
  if (!stayResourceResult.ok)
    throw new Error('stay lifecycle resource creation failed');
  const stayResourceId = stayResourceResult.data.id;
  const stayPolicyDraft = await service.createReservationPolicyDraft(
    {
      resourceId: stayResourceId,
      label: 'Stay lifecycle policy',
      deposit: { mode: 'none' },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    },
    'stay-lifecycle-policy-create',
    actor
  );
  assert.equal(stayPolicyDraft.ok, true);
  if (!stayPolicyDraft.ok)
    throw new Error('stay lifecycle policy creation failed');
  const stayPolicyPublished = await service.publishReservationPolicy(
    {
      policyId: stayPolicyDraft.data.id,
      lockVersion: stayPolicyDraft.data.lockVersion
    },
    'stay-lifecycle-policy-publish',
    actor
  );
  assert.equal(stayPolicyPublished.ok, true);
  if (!stayPolicyPublished.ok)
    throw new Error('stay lifecycle policy publication failed');

  const publishStayPricingPlan = async (key: string): Promise<string> => {
    const draft = await service.createPricingPlanDraft(
      {
        resourceId: stayResourceId,
        label: `Stay lifecycle ${key}`,
        currency: 'PLN'
      },
      `stay-lifecycle-${key}-pricing-create`,
      actor
    );
    assert.equal(draft.ok, true);
    if (!draft.ok)
      throw new Error(`stay lifecycle pricing ${key} creation failed`);
    const rules = await service.replacePricingPlanRules(
      {
        planId: draft.data.id,
        lockVersion: draft.data.version,
        rules: [
          { kind: 'nightly-base', priority: 0, rateMinor: 100 },
          {
            kind: 'cleaning-fee',
            priority: 0,
            basis: 'per-stay',
            amountMinor: 200
          }
        ]
      },
      `stay-lifecycle-${key}-pricing-rules`,
      actor
    );
    assert.equal(rules.ok, true);
    if (!rules.ok)
      throw new Error(`stay lifecycle pricing ${key} rules failed`);
    const published = await service.publishPricingPlan(
      {
        planId: draft.data.id,
        lockVersion: rules.data.version
      },
      `stay-lifecycle-${key}-pricing-publish`,
      actor
    );
    assert.equal(published.ok, true);
    if (!published.ok)
      throw new Error(`stay lifecycle pricing ${key} publication failed`);
    return published.data.id;
  };
  const retireStayPricingPlan = async (
    planId: string,
    key: string
  ): Promise<void> => {
    const [rows] = await pool.query(
      'SELECT lock_version FROM booking_pricing_plans WHERE id = ?',
      [planId]
    );
    const row = (rows as Array<{ lock_version: number | string }>)[0];
    if (!row) throw new Error(`stay lifecycle pricing ${key} disappeared`);
    const result = await service.retirePricingPlan(
      { planId, lockVersion: Number(row.lock_version) },
      `stay-lifecycle-${key}-pricing-retire`,
      actor
    );
    assert.equal(result.ok, true);
    if (!result.ok)
      throw new Error(`stay lifecycle pricing ${key} retirement failed`);
  };

  const pastStay = await confirmedStay(
    '2000-01-02',
    '2000-01-03',
    'past-checkin'
  );
  const pastCheckIn = await service.checkInReservation(
    { reservationId: pastStay.reservation.id, expectedVersion: 1 },
    'stay-past-checkin',
    actor
  );
  assert.equal(pastCheckIn.ok, false);
  if (!pastCheckIn.ok) assert.equal(pastCheckIn.code, 'conflict');
  const futureStay = await confirmedStay(
    '2098-01-02',
    '2098-01-03',
    'future-checkin'
  );
  const futureCheckIn = await service.checkInReservation(
    { reservationId: futureStay.reservation.id, expectedVersion: 1 },
    'stay-future-checkin',
    actor
  );
  assert.equal(futureCheckIn.ok, false);
  if (!futureCheckIn.ok) assert.equal(futureCheckIn.code, 'conflict');
  assert.equal(pastStay.reservation.state, 'confirmed');
  assert.equal(futureStay.reservation.state, 'confirmed');

  const lifecyclePlanA = await publishStayPricingPlan('plan-a');
  const lifecycleArrival = localCivilDateAt(lifecycleNow, bookedTimezone);
  const lifecycleDeparture = addCivilDays(lifecycleArrival, 1);
  const lifecycleInput = {
    resourceId: stayResourceId,
    correlationId: 'stay-lifecycle-public-preparation',
    arrival: lifecycleArrival,
    departure: lifecycleDeparture,
    adults: 2,
    children: 0,
    pets: 0
  } as const;
  const lifecycleDraft =
    await publicPreparationService.preparePublicReservation(lifecycleInput);
  assert.equal(lifecycleDraft.ok, true, JSON.stringify(lifecycleDraft));
  if (!lifecycleDraft.ok)
    throw new Error('stay lifecycle public preparation failed');
  if (lifecycleDraft.data.state !== 'draft')
    throw new Error(
      'stay lifecycle preparation unexpectedly replayed a confirmation'
    );
  const lifecycleIntake = await preparePublicPreparationIntake(
    lifecycleDraft.data,
    'stay-lifecycle'
  );
  const lifecyclePublicService = publicConfirmationService(
    database,
    'stay-lifecycle'
  );
  const lifecycleConfirmation =
    await lifecyclePublicService.confirmPublicReservation(
      {
        intakeId: lifecycleIntake.prepared.id,
        lockVersion: lifecycleIntake.prepared.version,
        correlationId: lifecycleInput.correlationId
      },
      'stay-lifecycle-public-confirm',
      systemActor
    );
  assert.equal(
    lifecycleConfirmation.ok,
    true,
    JSON.stringify(lifecycleConfirmation)
  );
  if (!lifecycleConfirmation.ok)
    throw new Error('stay lifecycle public confirmation failed');
  const lifecycleReservation = lifecycleConfirmation.data.reservation;
  assert.equal(lifecycleReservation.state, 'confirmed');
  assert.equal(lifecycleReservation.version, 1);
  const expectOnlyLifecycleArchiveBlocker = async (
    state: 'confirmed' | 'checked-in' | 'completed'
  ): Promise<void> => {
    const [blockerCounts] = await pool.query(
      `SELECT
         (SELECT COUNT(*) FROM booking_availability_blocks WHERE resource_id = ? AND state = 'active') AS blocks,
         (SELECT COUNT(*) FROM booking_holds WHERE resource_id = ? AND state = 'active' AND expires_at > UTC_TIMESTAMP(6)) AS holds,
         (SELECT COUNT(*) FROM booking_pricing_plans WHERE resource_id = ? AND state = 'active') AS pricing_plans`,
      [stayResourceId, stayResourceId, stayResourceId]
    );
    const counts = blockerCounts[0] as {
      blocks: number | string;
      holds: number | string;
      pricing_plans: number | string;
    };
    assert.deepEqual(
      {
        blocks: Number(counts.blocks),
        holds: Number(counts.holds),
        pricingPlans: Number(counts.pricing_plans)
      },
      { blocks: 0, holds: 0, pricingPlans: 0 }
    );
    const [rows] = await pool.query(
      `SELECT id, state FROM booking_reservations
        WHERE resource_id = ? AND state IN ('confirmed', 'checked-in', 'completed')`,
      [stayResourceId]
    );
    assert.deepEqual(rows, [{ id: lifecycleReservation.id, state }]);
  };
  const lifecycleQuote = await service.readQuote(
    { quoteId: lifecycleReservation.quoteId },
    actor
  );
  assert.equal(lifecycleQuote.ok, true);
  if (!lifecycleQuote.ok) throw new Error('stay lifecycle quote read failed');
  assert.equal(lifecycleQuote.data.resourceTimezone, bookedTimezone);
  assert.equal(lifecycleQuote.data.snapshot.resource.timezone, bookedTimezone);
  assert.equal(lifecycleQuote.data.id, lifecycleReservation.quoteId);
  assert.equal(
    lifecycleQuote.data.snapshotHash,
    lifecycleReservation.quoteSnapshotHash
  );
  assert.equal(lifecycleQuote.data.arrival, lifecycleReservation.arrival);
  assert.equal(lifecycleQuote.data.departure, lifecycleReservation.departure);

  const expectStayOverlapBlocked = async (key: string): Promise<void> => {
    const result = await service.issueQuote(
      {
        resourceId: stayResourceId,
        request: {
          arrival: lifecycleArrival,
          departure: lifecycleDeparture,
          adults: 2,
          children: 0,
          pets: 0,
          payment: 'full'
        }
      },
      `stay-lifecycle-overlap-${key}`,
      actor
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, 'conflict');
  };
  const expectStayCalendarBlock = async (
    revision: number,
    key: string
  ): Promise<void> => {
    const result = await publicationProvider.readAvailability({
      resourceReference: stayResourceId,
      rangeStartDate: lifecycleArrival,
      rangeEndDate: lifecycleDeparture,
      correlationId: `stay-lifecycle-calendar-${key}`
    });
    assert.equal(result.ok, true);
    if (!result.ok)
      throw new Error(`stay lifecycle calendar ${key} publication failed`);
    assert.equal(result.value.entries.length, 1);
    assert.deepEqual(
      {
        startDate: result.value.entries[0]?.startDate,
        endDate: result.value.entries[0]?.endDate,
        revision: result.value.entries[0]?.revision,
        origin: result.value.entries[0]?.origin
      },
      {
        startDate: lifecycleArrival,
        endDate: lifecycleDeparture,
        revision,
        origin: 'internal'
      }
    );
  };
  await expectStayOverlapBlocked('confirmed');
  await expectStayCalendarBlock(1, 'confirmed');
  const confirmedPublicReplay =
    await publicPreparationService.preparePublicReservation(lifecycleInput);
  assert.equal(confirmedPublicReplay.ok, true);
  if (!confirmedPublicReplay.ok)
    throw new Error('confirmed lifecycle public replay failed');
  if (confirmedPublicReplay.data.state !== 'confirmed')
    throw new Error('confirmed lifecycle replay returned a draft');
  assert.equal(confirmedPublicReplay.data.state, 'confirmed');
  assert.equal(
    confirmedPublicReplay.data.confirmation.reservation.state,
    'confirmed'
  );

  const alternateDate = localCivilDateAt(lifecycleNow, alternateTimezone);
  assert.equal(alternateTimezone === bookedTimezone, false);
  assert.equal(
    alternateDate < lifecycleArrival || alternateDate >= lifecycleDeparture,
    true
  );
  const [stayResourceRows] = await pool.query(
    'SELECT code, label, timezone, default_currency, lock_version FROM booking_resources WHERE id = ?',
    [stayResourceId]
  );
  const stayResource = (
    stayResourceRows as Array<{
      code: string;
      label: string;
      timezone: string;
      default_currency: string;
      lock_version: number | string;
    }>
  )[0];
  if (!stayResource) throw new Error('stay lifecycle resource disappeared');
  const timezoneChange = await service.updateResource(
    stayResourceId,
    {
      code: stayResource.code,
      label: stayResource.label,
      timezone: alternateTimezone,
      currency: stayResource.default_currency
    },
    Number(stayResource.lock_version),
    'stay-lifecycle-timezone-change',
    actor
  );
  assert.equal(timezoneChange.ok, true);
  if (!timezoneChange.ok)
    throw new Error('stay lifecycle timezone change failed');
  const immutableQuote = await service.readQuote(
    { quoteId: lifecycleReservation.quoteId },
    actor
  );
  assert.equal(immutableQuote.ok, true);
  if (!immutableQuote.ok)
    throw new Error('stay lifecycle immutable quote read failed');
  assert.equal(immutableQuote.data.resourceTimezone, bookedTimezone);
  assert.equal(immutableQuote.data.snapshot.resource.timezone, bookedTimezone);
  assert.notEqual(
    timezoneChange.data.timezone,
    immutableQuote.data.resourceTimezone
  );
  const checkInNow = await readDatabaseUtcNow();
  assert.equal(localCivilDateAt(checkInNow, bookedTimezone), lifecycleArrival);
  const checkInAlternateDate = localCivilDateAt(checkInNow, alternateTimezone);
  assert.equal(
    checkInAlternateDate < lifecycleArrival ||
      checkInAlternateDate >= lifecycleDeparture,
    true
  );

  const invalidEarlyCompletion = await service.completeReservation(
    {
      reservationId: lifecycleReservation.id,
      expectedVersion: lifecycleReservation.version
    },
    'stay-lifecycle-complete-before-checkin',
    actor
  );
  assert.equal(invalidEarlyCompletion.ok, false);
  if (!invalidEarlyCompletion.ok)
    assert.equal(invalidEarlyCompletion.code, 'conflict');

  const [beforeFailureRows] = await pool.query(
    `SELECT state, lock_version, DATE_FORMAT(confirmed_at, '%Y-%m-%d %H:%i:%s.%f') AS confirmed_at,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') AS updated_at,
            checked_in_at, completed_at, arrival, departure, quote_id, quote_snapshot_hash,
            intake_id, intake_snapshot_hash, hold_id, payment_hold_id
       FROM booking_reservations WHERE id = ?`,
    [lifecycleReservation.id]
  );
  const [failureReceiptsBefore] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE operation_id = 'booking.reservation.check-in' AND request_id = 'stay-lifecycle-audit-failure'"
  );
  await pool.query(
    "CREATE TRIGGER booking_runtime_fail_stay_lifecycle_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected stay lifecycle audit failure'"
  );
  try {
    const failedCheckIn = await service.checkInReservation(
      {
        reservationId: lifecycleReservation.id,
        expectedVersion: lifecycleReservation.version
      },
      'stay-lifecycle-audit-failure',
      actor
    );
    assert.deepEqual(failedCheckIn, {
      ok: false,
      status: 503,
      code: 'unavailable',
      message: 'Booking storage is unavailable.'
    });
  } finally {
    await pool.query('DROP TRIGGER booking_runtime_fail_stay_lifecycle_audit');
  }
  const [afterFailureRows] = await pool.query(
    `SELECT state, lock_version, DATE_FORMAT(confirmed_at, '%Y-%m-%d %H:%i:%s.%f') AS confirmed_at,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') AS updated_at,
            checked_in_at, completed_at, arrival, departure, quote_id, quote_snapshot_hash,
            intake_id, intake_snapshot_hash, hold_id, payment_hold_id
       FROM booking_reservations WHERE id = ?`,
    [lifecycleReservation.id]
  );
  assert.deepEqual(afterFailureRows, beforeFailureRows);
  const [failureReceiptsAfter] = await pool.query(
    "SELECT id FROM booking_command_receipts WHERE operation_id = 'booking.reservation.check-in' AND request_id = 'stay-lifecycle-audit-failure'"
  );
  assert.deepEqual(failureReceiptsAfter, failureReceiptsBefore);
  const [failureAudits] = await pool.query(
    "SELECT id FROM audit_events WHERE entity_type = 'booking_reservation' AND entity_id = ? AND action = 'booking.reservation.check-in'",
    [lifecycleReservation.id]
  );
  assert.equal((failureAudits as unknown[]).length, 0);

  const [paymentStateBefore] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM booking_payment_schedules WHERE intake_id = ?) AS schedules,
       (SELECT COUNT(*) FROM booking_payment_holds WHERE id = (SELECT payment_hold_id FROM booking_reservations WHERE id = ?)) AS payment_holds,
       (SELECT COUNT(*) FROM booking_communication_dispatches WHERE reservation_id = ?) AS dispatches`,
    [
      lifecycleIntake.prepared.id,
      lifecycleReservation.id,
      lifecycleReservation.id
    ]
  );
  assert.deepEqual(paymentStateBefore[0], {
    schedules: 0,
    payment_holds: 0,
    dispatches: 0
  });

  await retireStayPricingPlan(lifecyclePlanA, 'plan-a');
  const [confirmedArchiveBlockers] = await pool.query(
    `SELECT id, state FROM booking_reservations
      WHERE resource_id = ? AND state IN ('confirmed', 'checked-in', 'completed')`,
    [stayResourceId]
  );
  assert.deepEqual(confirmedArchiveBlockers, [
    { id: lifecycleReservation.id, state: 'confirmed' }
  ]);
  await expectOnlyLifecycleArchiveBlocker('confirmed');
  const confirmedArchive = await service.archiveResource(
    stayResourceId,
    timezoneChange.data.version,
    'stay-lifecycle-archive-confirmed',
    actor
  );
  assert.equal(confirmedArchive.ok, false);
  if (!confirmedArchive.ok) assert.equal(confirmedArchive.code, 'conflict');

  const lifecyclePlanB = await publishStayPricingPlan('plan-b');
  const transitionPool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: databaseName,
    connectionLimit: 2,
    timezone: 'Z'
  });
  let checkInWinnerRequestId = '';
  let checkedInReservation: typeof lifecycleReservation | undefined;
  try {
    const transitionDatabase = drizzle(transitionPool, {
      schema: { ...coreSchema, ...bookingSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    const concurrentService = createBookingAdminService({
      database: transitionDatabase,
      clock,
      idFactory: {
        next: () => `stay-transition-${String(++sequence).padStart(4, '0')}`
      }
    });
    const races = await Promise.all([
      service.checkInReservation(
        { reservationId: lifecycleReservation.id, expectedVersion: 1 },
        'stay-lifecycle-checkin-race-a',
        actor
      ),
      concurrentService.checkInReservation(
        { reservationId: lifecycleReservation.id, expectedVersion: 1 },
        'stay-lifecycle-checkin-race-b',
        actor
      )
    ]);
    assert.equal(races.filter((result) => result.ok).length, 1);
    assert.equal(
      races.filter((result) => !result.ok && result.code === 'conflict').length,
      1
    );
    checkInWinnerRequestId = races[0]?.ok
      ? 'stay-lifecycle-checkin-race-a'
      : 'stay-lifecycle-checkin-race-b';
    const winner = races.find((result) => result.ok);
    assert.ok(winner?.ok);
    if (!winner?.ok)
      throw new Error('stay lifecycle check-in race had no winner');
    checkedInReservation = winner.data;
    assert.equal(checkedInReservation.state, 'checked-in');
    assert.equal(checkedInReservation.version, 2);
    assert.equal(
      checkedInReservation.confirmedAt,
      lifecycleReservation.confirmedAt
    );
    assert.equal(
      checkedInReservation.createdAt,
      lifecycleReservation.createdAt
    );
    assert.equal(
      checkedInReservation.checkedInAt,
      checkedInReservation.updatedAt
    );
    assert.equal(checkedInReservation.completedAt, undefined);
  } finally {
    await transitionPool.end();
  }
  if (!checkedInReservation)
    throw new Error('stay lifecycle check-in race had no result');
  const checkInReplay = await service.checkInReservation(
    { reservationId: lifecycleReservation.id, expectedVersion: 1 },
    checkInWinnerRequestId,
    actor
  );
  assert.equal(checkInReplay.ok, true);
  if (!checkInReplay.ok)
    throw new Error('stay lifecycle check-in replay failed');
  assert.equal(checkInReplay.replayed, true);
  assert.equal(checkInReplay.data.state, 'checked-in');
  const changedCheckInReplay = await service.checkInReservation(
    { reservationId: lifecycleReservation.id, expectedVersion: 2 },
    checkInWinnerRequestId,
    actor
  );
  assert.equal(changedCheckInReplay.ok, false);
  if (!changedCheckInReplay.ok)
    assert.equal(changedCheckInReplay.code, 'conflict');
  const staleCheckIn = await service.checkInReservation(
    { reservationId: lifecycleReservation.id, expectedVersion: 1 },
    'stay-lifecycle-stale-checkin',
    actor
  );
  assert.equal(staleCheckIn.ok, false);
  if (!staleCheckIn.ok) assert.equal(staleCheckIn.code, 'conflict');
  const checkedInPublicReplay =
    await publicPreparationService.preparePublicReservation(lifecycleInput);
  assert.equal(checkedInPublicReplay.ok, true);
  if (!checkedInPublicReplay.ok)
    throw new Error('checked-in public reservation replay failed');
  if (checkedInPublicReplay.data.state !== 'confirmed')
    throw new Error('checked-in public reservation replay returned a draft');
  assert.equal(
    checkedInPublicReplay.data.confirmation.reservation.state,
    'checked-in'
  );
  await expectStayOverlapBlocked('checked-in');
  await expectStayCalendarBlock(2, 'checked-in');

  const [checkInEvidenceRows] = await pool.query(
    `SELECT c.operation_id, c.request_hash, c.entity_type, c.entity_id, c.outcome,
            DATE_FORMAT(c.created_at, '%Y-%m-%d %H:%i:%s.%f') AS receipt_at,
            DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s.%f') AS audit_at,
            DATE_FORMAT(r.updated_at, '%Y-%m-%d %H:%i:%s.%f') AS reservation_at,
            a.entity_type AS audit_entity_type, a.entity_id AS audit_entity_id, a.payload
       FROM booking_command_receipts c
       JOIN audit_events a ON a.entity_id = c.entity_id
       JOIN booking_reservations r ON r.id = c.entity_id
      WHERE c.operation_id = 'booking.reservation.check-in' AND c.request_id = ?
        AND a.action = 'booking.reservation.check-in'`,
    [checkInWinnerRequestId]
  );
  assert.equal((checkInEvidenceRows as unknown[]).length, 1);
  const checkInEvidence = (
    checkInEvidenceRows as Array<Record<string, unknown>>
  )[0];
  assert.deepEqual(
    {
      operationId: checkInEvidence?.operation_id,
      entityType: checkInEvidence?.entity_type,
      entityId: checkInEvidence?.entity_id,
      outcome: checkInEvidence?.outcome,
      auditEntityType: checkInEvidence?.audit_entity_type,
      auditEntityId: checkInEvidence?.audit_entity_id,
      receiptAt: checkInEvidence?.receipt_at,
      auditAt: checkInEvidence?.audit_at,
      reservationAt: checkInEvidence?.reservation_at
    },
    {
      operationId: 'booking.reservation.check-in',
      entityType: 'booking_reservation',
      entityId: lifecycleReservation.id,
      outcome: 'updated',
      auditEntityType: 'booking_reservation',
      auditEntityId: lifecycleReservation.id,
      receiptAt: checkInEvidence?.receipt_at,
      auditAt: checkInEvidence?.receipt_at,
      reservationAt: checkInEvidence?.receipt_at
    }
  );
  assert.match(String(checkInEvidence?.request_hash), /^[0-9a-f]{64}$/u);
  const checkInPayload =
    typeof checkInEvidence?.payload === 'string'
      ? checkInEvidence.payload
      : JSON.stringify(checkInEvidence?.payload);
  assert.equal(checkInPayload.includes(lifecycleIntake.guest.email), false);
  assert.equal(
    checkInPayload.includes(lifecycleIntake.guest.familyName),
    false
  );

  const timezoneRestore = await service.updateResource(
    stayResourceId,
    {
      code: stayResource.code,
      label: stayResource.label,
      timezone: bookedTimezone,
      currency: stayResource.default_currency
    },
    timezoneChange.data.version,
    'stay-lifecycle-timezone-restore',
    actor
  );
  assert.equal(timezoneRestore.ok, true);
  if (!timezoneRestore.ok)
    throw new Error('stay lifecycle timezone restore failed');
  await retireStayPricingPlan(lifecyclePlanB, 'plan-b');
  const [checkedInArchiveBlockers] = await pool.query(
    `SELECT id, state FROM booking_reservations
      WHERE resource_id = ? AND state IN ('confirmed', 'checked-in', 'completed')`,
    [stayResourceId]
  );
  assert.deepEqual(checkedInArchiveBlockers, [
    { id: lifecycleReservation.id, state: 'checked-in' }
  ]);
  await expectOnlyLifecycleArchiveBlocker('checked-in');
  const checkedInArchive = await service.archiveResource(
    stayResourceId,
    timezoneRestore.data.version,
    'stay-lifecycle-archive-checked-in',
    actor
  );
  assert.equal(checkedInArchive.ok, false);
  if (!checkedInArchive.ok) assert.equal(checkedInArchive.code, 'conflict');

  const lifecyclePlanC = await publishStayPricingPlan('plan-c');
  const earlyCheckoutDate = localCivilDateAt(
    await readDatabaseUtcNow(),
    bookedTimezone
  );
  assert.equal(earlyCheckoutDate < lifecycleReservation.departure, true);
  const completionPool = createPool({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: databaseName,
    connectionLimit: 2,
    timezone: 'Z'
  });
  let completionResults: Awaited<
    ReturnType<typeof service.completeReservation>
  >[] = [];
  try {
    const completionDatabase = drizzle(completionPool, {
      schema: { ...coreSchema, ...bookingSchema },
      mode: 'default'
    }) as unknown as BookingDatabase;
    const concurrentCompletionService = createBookingAdminService({
      database: completionDatabase,
      clock,
      idFactory: {
        next: () => `stay-complete-${String(++sequence).padStart(4, '0')}`
      }
    });
    const commandInput = {
      reservationId: lifecycleReservation.id,
      expectedVersion: 2
    } as const;
    completionResults = await Promise.all([
      service.completeReservation(
        commandInput,
        'stay-lifecycle-complete-early',
        actor
      ),
      concurrentCompletionService.completeReservation(
        commandInput,
        'stay-lifecycle-complete-early',
        actor
      )
    ]);
  } finally {
    await completionPool.end();
  }
  const completionFirst = completionResults[0];
  const completionSecond = completionResults[1];
  assert.ok(completionFirst?.ok && completionSecond?.ok);
  if (!completionFirst?.ok || !completionSecond?.ok)
    throw new Error('stay lifecycle concurrent completion failed');
  assert.notEqual(completionFirst.replayed, completionSecond.replayed);
  assert.equal(completionFirst.replayed || completionSecond.replayed, true);
  assert.deepEqual(completionFirst.data, completionSecond.data);
  const completion = completionFirst.replayed
    ? completionSecond
    : completionFirst;
  assert.equal(completion.data.state, 'completed');
  assert.equal(completion.data.version, 3);
  assert.equal(completion.data.confirmedAt, lifecycleReservation.confirmedAt);
  assert.equal(completion.data.createdAt, lifecycleReservation.createdAt);
  assert.equal(completion.data.arrival, lifecycleReservation.arrival);
  assert.equal(completion.data.departure, lifecycleReservation.departure);
  assert.equal(completion.data.quoteId, lifecycleReservation.quoteId);
  assert.equal(
    completion.data.quoteSnapshotHash,
    lifecycleReservation.quoteSnapshotHash
  );
  assert.equal(completion.data.intakeId, lifecycleReservation.intakeId);
  assert.equal(
    completion.data.intakeSnapshotHash,
    lifecycleReservation.intakeSnapshotHash
  );
  assert.equal(completion.data.holdId, lifecycleReservation.holdId);
  assert.equal(completion.data.checkedInAt, checkedInReservation.checkedInAt);
  assert.equal(completion.data.completedAt, completion.data.updatedAt);
  assert.equal(
    localCivilDateAt(new Date(completion.data.completedAt!), bookedTimezone) <
      completion.data.departure,
    true
  );
  const completionReplay = await service.completeReservation(
    { reservationId: lifecycleReservation.id, expectedVersion: 2 },
    'stay-lifecycle-complete-early',
    actor
  );
  assert.equal(completionReplay.ok, true);
  if (!completionReplay.ok)
    throw new Error('stay lifecycle completion replay failed');
  assert.equal(completionReplay.replayed, true);
  assert.equal(completionReplay.data.state, 'completed');
  const checkInReplayAfterCompletion = await service.checkInReservation(
    { reservationId: lifecycleReservation.id, expectedVersion: 1 },
    checkInWinnerRequestId,
    actor
  );
  assert.equal(checkInReplayAfterCompletion.ok, true);
  if (!checkInReplayAfterCompletion.ok)
    throw new Error('stay lifecycle current-state replay failed');
  assert.equal(checkInReplayAfterCompletion.data.state, 'completed');
  assert.equal(checkInReplayAfterCompletion.data.version, 3);
  const reopenAttempt = await service.checkInReservation(
    {
      reservationId: lifecycleReservation.id,
      expectedVersion: completion.data.version
    },
    'stay-lifecycle-reopen-after-completion',
    actor
  );
  assert.equal(reopenAttempt.ok, false);
  if (!reopenAttempt.ok) assert.equal(reopenAttempt.code, 'conflict');
  const completedPublicReplay =
    await publicPreparationService.preparePublicReservation(lifecycleInput);
  assert.equal(completedPublicReplay.ok, true);
  if (!completedPublicReplay.ok)
    throw new Error('completed public reservation replay failed');
  if (completedPublicReplay.data.state !== 'confirmed')
    throw new Error('completed public reservation replay returned a draft');
  assert.equal(completedPublicReplay.data.state, 'confirmed');
  assert.equal(
    completedPublicReplay.data.confirmation.reservation.state,
    'completed'
  );
  await expectStayOverlapBlocked('completed');
  await expectStayCalendarBlock(3, 'completed');

  const databaseDate = (value: string): string =>
    `${value.slice(0, 23).replace('T', ' ').replace('Z', '')}000`;
  const [completedReservationRows] = await pool.query(
    `SELECT state, lock_version,
            DATE_FORMAT(confirmed_at, '%Y-%m-%d %H:%i:%s.%f') AS confirmed_at,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at,
            DATE_FORMAT(checked_in_at, '%Y-%m-%d %H:%i:%s.%f') AS checked_in_at,
            DATE_FORMAT(completed_at, '%Y-%m-%d %H:%i:%s.%f') AS completed_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') AS updated_at,
            DATE_FORMAT(arrival, '%Y-%m-%d') AS arrival,
            DATE_FORMAT(departure, '%Y-%m-%d') AS departure,
            quote_id, quote_snapshot_hash, intake_id,
            intake_snapshot_hash, hold_id, payment_hold_id
       FROM booking_reservations WHERE id = ?`,
    [lifecycleReservation.id]
  );
  const completedReservationRow = (
    completedReservationRows as Array<Record<string, unknown>>
  )[0];
  assert.deepEqual(
    {
      state: completedReservationRow?.state,
      version: Number(completedReservationRow?.lock_version),
      confirmedAt: completedReservationRow?.confirmed_at,
      createdAt: completedReservationRow?.created_at,
      checkedInAt: completedReservationRow?.checked_in_at,
      completedAt: completedReservationRow?.completed_at,
      updatedAt: completedReservationRow?.updated_at,
      arrival: completedReservationRow?.arrival,
      departure: completedReservationRow?.departure,
      quoteId: completedReservationRow?.quote_id,
      quoteHash: completedReservationRow?.quote_snapshot_hash,
      intakeId: completedReservationRow?.intake_id,
      intakeHash: completedReservationRow?.intake_snapshot_hash,
      holdId: completedReservationRow?.hold_id,
      paymentHoldId: completedReservationRow?.payment_hold_id
    },
    {
      state: 'completed',
      version: 3,
      confirmedAt: databaseDate(lifecycleReservation.confirmedAt),
      createdAt: databaseDate(lifecycleReservation.createdAt),
      checkedInAt: databaseDate(checkedInReservation.checkedInAt!),
      completedAt: databaseDate(completion.data.completedAt!),
      updatedAt: databaseDate(completion.data.updatedAt),
      arrival: lifecycleReservation.arrival,
      departure: lifecycleReservation.departure,
      quoteId: lifecycleReservation.quoteId,
      quoteHash: lifecycleReservation.quoteSnapshotHash,
      intakeId: lifecycleReservation.intakeId,
      intakeHash: lifecycleReservation.intakeSnapshotHash,
      holdId: lifecycleReservation.holdId,
      paymentHoldId: null
    }
  );

  const [completionEvidenceRows] = await pool.query(
    `SELECT c.operation_id, c.request_hash, c.entity_type, c.entity_id, c.outcome,
            DATE_FORMAT(c.created_at, '%Y-%m-%d %H:%i:%s.%f') AS receipt_at,
            DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s.%f') AS audit_at,
            DATE_FORMAT(r.updated_at, '%Y-%m-%d %H:%i:%s.%f') AS reservation_at,
            a.entity_type AS audit_entity_type, a.entity_id AS audit_entity_id, a.payload
       FROM booking_command_receipts c
       JOIN audit_events a ON a.entity_id = c.entity_id
       JOIN booking_reservations r ON r.id = c.entity_id
      WHERE c.operation_id = 'booking.reservation.complete' AND c.request_id = 'stay-lifecycle-complete-early'
        AND a.action = 'booking.reservation.complete'`,
    []
  );
  assert.equal((completionEvidenceRows as unknown[]).length, 1);
  const completionEvidence = (
    completionEvidenceRows as Array<Record<string, unknown>>
  )[0];
  assert.equal(completionEvidence?.entity_type, 'booking_reservation');
  assert.equal(completionEvidence?.entity_id, lifecycleReservation.id);
  assert.equal(completionEvidence?.outcome, 'updated');
  assert.equal(completionEvidence?.audit_entity_type, 'booking_reservation');
  assert.equal(completionEvidence?.audit_entity_id, lifecycleReservation.id);
  assert.equal(completionEvidence?.receipt_at, completionEvidence?.audit_at);
  assert.equal(
    completionEvidence?.receipt_at,
    completionEvidence?.reservation_at
  );
  assert.match(String(completionEvidence?.request_hash), /^[0-9a-f]{64}$/u);
  const completionPayload =
    typeof completionEvidence?.payload === 'string'
      ? completionEvidence.payload
      : JSON.stringify(completionEvidence?.payload);
  assert.equal(completionPayload.includes(lifecycleIntake.guest.email), false);
  assert.equal(
    completionPayload.includes(lifecycleIntake.guest.familyName),
    false
  );

  const [paymentStateAfter] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM booking_payment_schedules WHERE intake_id = ?) AS schedules,
       (SELECT COUNT(*) FROM booking_payment_holds WHERE id = (SELECT payment_hold_id FROM booking_reservations WHERE id = ?)) AS payment_holds,
       (SELECT COUNT(*) FROM booking_communication_dispatches WHERE reservation_id = ?) AS dispatches`,
    [
      lifecycleIntake.prepared.id,
      lifecycleReservation.id,
      lifecycleReservation.id
    ]
  );
  assert.deepEqual(paymentStateAfter[0], paymentStateBefore[0]);

  const lifecyclePrivacyIdentity: DataSubjectIdentityResolution = {
    requestedSubjectId: lifecycleIntake.guest.partyId,
    canonicalSubjectId: lifecycleIntake.guest.partyId,
    memberSubjectIds: [lifecycleIntake.guest.partyId],
    familyCommitment: 'c'.repeat(64),
    canonicalState: 'active',
    canonicalVersion: 1,
    correlationId: 'stay-lifecycle-privacy-correlation'
  };
  const lifecyclePrivacyExport = await privacyParticipant.export(
    {
      identityResolution: lifecyclePrivacyIdentity,
      requestId: 'stay-lifecycle-privacy-export',
      maxRecords: 5000,
      maxBytes: 10_000_000
    },
    privacyAudit
  );
  assert.equal(lifecyclePrivacyExport.completed, true);
  assert.equal(lifecyclePrivacyExport.outcome, 'completed');
  for (const record of lifecyclePrivacyExport.records)
    assert.equal(isSafeBookingPrivacyExportRecord(record), true);
  const lifecycleExportJson = JSON.stringify(lifecyclePrivacyExport.records);
  assert.equal(lifecycleExportJson.includes(lifecycleReservation.id), true);
  assert.equal(
    lifecycleExportJson.includes(completion.data.checkedInAt!),
    true
  );
  assert.equal(
    lifecycleExportJson.includes(completion.data.completedAt!),
    true
  );

  const [activeBlockRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM booking_availability_blocks WHERE resource_id = ? AND state = 'active'",
    [stayResourceId]
  );
  assert.equal(
    Number((activeBlockRows[0] as { count: number | string }).count),
    0
  );
  const [activeHoldRows] = await pool.query(
    "SELECT COUNT(*) AS count FROM booking_holds WHERE resource_id = ? AND state = 'active' AND expires_at > UTC_TIMESTAMP(6)",
    [stayResourceId]
  );
  assert.equal(
    Number((activeHoldRows[0] as { count: number | string }).count),
    0
  );
  await retireStayPricingPlan(lifecyclePlanC, 'plan-c');
  await expectOnlyLifecycleArchiveBlocker('completed');
  const completedArchive = await service.archiveResource(
    stayResourceId,
    timezoneRestore.data.version,
    'stay-lifecycle-archive-completed',
    actor
  );
  assert.equal(completedArchive.ok, false);
  if (!completedArchive.ok) assert.equal(completedArchive.code, 'conflict');

  const [globalReservationExplainRows] = await pool.query(
    'EXPLAIN SELECT * FROM booking_reservations ORDER BY created_at DESC, id DESC LIMIT 50'
  );
  const [resourceReservationExplainRows] = await pool.query(
    'EXPLAIN SELECT * FROM booking_reservations WHERE resource_id = ? ORDER BY created_at DESC, id DESC LIMIT 50',
    [stayResourceId]
  );
  const explainSummary = (rows: unknown) => {
    const row = (rows as Array<Record<string, unknown>>)[0];
    return row
      ? { key: row.key ?? null, extra: row.Extra ?? row.extra ?? null }
      : { key: null, extra: null };
  };
  process.stdout.write(
    `Booking reservation pagination EXPLAIN ${JSON.stringify({
      global: explainSummary(globalReservationExplainRows),
      resourceFiltered: explainSummary(resourceReservationExplainRows)
    })}\n`
  );

  await verifyBookingMcpRuntime(service, database);

  const [auditRows] = await pool.query(
    "SELECT action, payload FROM audit_events WHERE action LIKE 'booking.%'"
  );
  assert.equal((auditRows as unknown[]).length >= 4, true);
} catch (error) {
  primaryFailure = true;
  primaryError = error;
} finally {
  await closeDisposableDatabase(
    {
      cleanup: async () => {
        if (owned)
          await pool.query(
            'SET FOREIGN_KEY_CHECKS = 0; DROP TABLE IF EXISTS booking_reservation_adjustments, booking_cancellation_requests; DROP TABLE IF EXISTS booking_payment_reconciliation_cases; DROP TABLE IF EXISTS booking_payment_settlement_receipts; DROP TABLE IF EXISTS booking_payment_schedule_items; DROP TABLE IF EXISTS booking_payment_schedules; DROP TABLE IF EXISTS booking_payment_holds; DROP TABLE IF EXISTS booking_public_reservation_resume_flows; DROP TABLE IF EXISTS booking_communication_dispatches; DROP TABLE IF EXISTS booking_reservation_retained_legal_evidence; DROP TABLE IF EXISTS booking_party_legal_hold_states; DROP TABLE IF EXISTS booking_privacy_action_blockers; DROP TABLE IF EXISTS booking_privacy_actions; DROP TABLE IF EXISTS booking_public_reservation_completion_proofs; DROP TABLE IF EXISTS booking_reservations; DROP TABLE IF EXISTS booking_reservation_legal_receipt_snapshots; DROP TABLE IF EXISTS booking_reservation_special_wishes; DROP TABLE IF EXISTS booking_reservation_guest_snapshots; DROP TABLE IF EXISTS booking_reservation_intakes; DROP TABLE IF EXISTS booking_holds; DROP TABLE IF EXISTS booking_quotes; DROP TABLE IF EXISTS booking_reservation_policies; DROP TABLE IF EXISTS booking_pricing_rules; DROP TABLE IF EXISTS booking_pricing_plans; DROP TABLE IF EXISTS booking_command_receipts; DROP TABLE IF EXISTS booking_availability_blocks; DROP TABLE IF EXISTS booking_resources; DROP TABLE IF EXISTS durable_outbox_jobs; DROP TABLE IF EXISTS durable_inbox_receipts; DROP TABLE IF EXISTS audit_events; SET FOREIGN_KEY_CHECKS = 1;'
          );
      },
      close: () => pool.end()
    },
    { failed: primaryFailure, error: primaryError }
  );
}
process.stdout.write('Booking runtime verifier passed.\n');
