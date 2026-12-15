import { describe, expect, it } from 'vitest';
import {
  bookingCommunicationDispatches,
  bookingPrivacyActionBlockers,
  bookingPrivacyActions,
  bookingResources,
  bookingReservationGuestSnapshots,
  bookingReservationIntakes,
  bookingReservationLegalReceiptSnapshots,
  bookingReservations,
  bookingScheduledMailDispatches
} from '@carlinacms/module-booking/server/db-schema';
import { createBookingPrivacyRepository } from '@carlinacms/module-booking/server/privacy-repository';
import { isSafeBookingPrivacyExportRecord } from '@carlinacms/module-booking/server/privacy-contracts';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type {
  DataSubjectIdentityResolution,
  DataSubjectRetentionAuditReferenceV2
} from '@carlinacms/core/private-domain-capabilities';

type FixtureRow = Record<string, unknown>;

const at = new Date('2026-10-09T10:00:00.000Z');
const activeIdentity: DataSubjectIdentityResolution = {
  requestedSubjectId: 'party-scheduled-1',
  canonicalSubjectId: 'party-scheduled-1',
  memberSubjectIds: ['party-scheduled-1'],
  familyCommitment: 'a'.repeat(64),
  canonicalState: 'active',
  canonicalVersion: 2,
  correlationId: 'booking-scheduled-privacy-correlation'
};
const restrictedIdentity: DataSubjectIdentityResolution = {
  ...activeIdentity,
  canonicalState: 'restricted'
};
const audit: DataSubjectRetentionAuditReferenceV2 = {
  surface: 'admin',
  actorId: 'staff-scheduled-1',
  auditCorrelationId: 'booking-scheduled-privacy-audit'
};

function intake(
  values: Partial<FixtureRow> & {
    readonly id?: string;
    readonly partyId?: string | null;
    readonly resourceId?: string;
  } = {}
): FixtureRow {
  return {
    id: 'intake-scheduled-1',
    resourceId: 'resource-scheduled-1',
    holdId: 'hold-scheduled-1',
    paymentHoldId: null,
    quoteId: 'quote-scheduled-1',
    quoteSnapshotHash: 'b'.repeat(64),
    arrival: '2026-10-20',
    departure: '2026-10-22',
    state: 'prepared',
    privacyState: 'active',
    partyId: 'party-scheduled-1',
    partyVersion: 1,
    snapshotVersion: 'booking-reservation-intake-v1',
    snapshotHash: 'c'.repeat(64),
    snapshot: { version: 1 },
    lockVersion: 1,
    createdAt: at,
    updatedAt: at,
    preparedAt: at,
    confirmedAt: null,
    anonymizedAt: null,
    ...values
  };
}

function scheduledDispatch(
  intakeRow: FixtureRow,
  values: Partial<FixtureRow> = {}
): FixtureRow {
  const resourceId = intakeRow.resourceId;
  const intakeId = intakeRow.id;
  const partyId = intakeRow.partyId;
  return {
    id: '11111111-1111-4111-8111-111111111111',
    partyId,
    topic: 'payment-reminder',
    recipientKind: 'guest',
    recipient: 'guest@example.invalid',
    locale: 'en-GB',
    templateId: 'booking.payment-reminder',
    templateVersion: 3,
    templateHash: 'd'.repeat(64),
    renderedSubject: 'Payment reminder',
    renderedText: 'Please complete the transfer.',
    renderedHash: 'e'.repeat(64),
    messageId: 'scheduled-1@example.invalid',
    deduplicationKey: 'booking-scheduled-deduplication-1',
    correlationId: 'booking-scheduled-correlation-1',
    outboxJobId: '22222222-2222-4222-8222-222222222222',
    dispatchState: 'queued',
    sendStartedAt: null,
    sendAttemptId: null,
    failureCode: null,
    acceptedAt: null,
    providerMessageReference: null,
    crmRecordedAt: null,
    privacyState: 'active',
    privacyVersion: 1,
    retentionExpiresAt: new Date('2027-10-09T10:00:00.000Z'),
    payloadRedactedAt: null,
    createdAt: at,
    basis: 'payment',
    resourceId,
    intakeId,
    reservationId: null,
    paymentScheduleId: '33333333-3333-4333-8333-333333333333',
    paymentScheduleItemId: '44444444-4444-4444-8444-444444444444',
    paymentHoldId: '55555555-5555-4555-8555-555555555555',
    sourceHash: 'f'.repeat(64),
    policyVersion: 1,
    policyHash: '1'.repeat(64),
    availableAt: at,
    eligibleUntil: new Date('2026-10-21T10:00:00.000Z'),
    ...values
  };
}

function reservation(intakeRow: FixtureRow): FixtureRow {
  return {
    id: '66666666-6666-4666-8666-666666666666',
    intakeId: intakeRow.id,
    resourceId: intakeRow.resourceId,
    holdId: intakeRow.holdId,
    quoteId: intakeRow.quoteId,
    arrival: intakeRow.arrival,
    departure: intakeRow.departure,
    state: 'confirmed',
    confirmedAt: at,
    checkedInAt: null,
    completedAt: null,
    cancelledAt: null
  };
}

function durableJob(
  id: string,
  status: 'queued' | 'processing' | 'completed' = 'queued'
): FixtureRow {
  const terminal = status === 'completed';
  const processing = status === 'processing';
  return {
    id,
    status,
    payload: terminal ? null : { recipient: 'guest@example.invalid' },
    payloadHash: '2'.repeat(64),
    attempts: processing ? 1 : 0,
    maxAttempts: 5,
    availableAt: at,
    retentionExpiresAt: new Date('2027-10-09T10:00:00.000Z'),
    payloadRedactedAt: terminal ? at : null,
    leaseOwner: processing ? 'worker-1' : null,
    leaseToken: processing ? 'lease-1' : null,
    leaseExpiresAt: processing ? new Date('2026-10-09T10:01:00.000Z') : null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    completedAt: terminal ? at : null,
    inboxReceiptId: null,
    updatedAt: at
  };
}

interface FixtureOptions {
  readonly intakes?: readonly FixtureRow[];
  readonly referenceIntakes?: readonly FixtureRow[];
  readonly lockedIntakes?: readonly FixtureRow[];
  readonly resources?: readonly FixtureRow[];
  readonly reservations?: readonly FixtureRow[];
  readonly reservationDispatches?: readonly FixtureRow[];
  readonly scheduledDispatches?: readonly FixtureRow[];
  readonly jobs?: readonly FixtureRow[];
  readonly guests?: readonly FixtureRow[];
  readonly legal?: readonly FixtureRow[];
}

function sqlParameters(value: unknown, result: unknown[] = []): unknown[] {
  if (Array.isArray(value)) {
    for (const entry of value) sqlParameters(entry, result);
    return result;
  }
  if (!value || typeof value !== 'object') return result;
  const candidate = value as {
    readonly constructor?: { readonly name?: string };
    readonly value?: unknown;
    readonly queryChunks?: readonly unknown[];
  };
  if (candidate.constructor?.name === 'Param') {
    result.push(candidate.value);
  } else if (candidate.queryChunks) {
    for (const entry of candidate.queryChunks) sqlParameters(entry, result);
  }
  return result;
}

function fixture(options: FixtureOptions = {}) {
  const initialIntakes = [...(options.intakes ?? [intake()])];
  const resources = [
    ...(options.resources ??
      [...new Set(initialIntakes.map((row) => row.resourceId))].map((id) => ({
        id
      })))
  ];
  const state = {
    intakes: initialIntakes,
    referenceIntakes: [...(options.referenceIntakes ?? initialIntakes)],
    lockedIntakes: [...(options.lockedIntakes ?? initialIntakes)],
    resources,
    reservations: [...(options.reservations ?? [])],
    reservationDispatches: [...(options.reservationDispatches ?? [])],
    scheduledDispatches: [...(options.scheduledDispatches ?? [])],
    jobs: [...(options.jobs ?? [])],
    guests: [...(options.guests ?? [])],
    legal: [...(options.legal ?? [])],
    actions: [] as FixtureRow[],
    blockers: [] as FixtureRow[],
    updates: [] as unknown[],
    lockedTables: [] as unknown[],
    resourceLockIdRequests: [] as unknown[][]
  };

  const query = (selection?: unknown) => {
    let table: unknown;
    let forUpdate = false;
    const chain: Record<string, unknown> = {};
    chain.from = (value: unknown) => {
      table = value;
      return chain;
    };
    chain.innerJoin = () => chain;
    chain.where = (condition: unknown) => {
      if (table === bookingResources) {
        state.resourceLockIdRequests.push(sqlParameters(condition));
      }
      return chain;
    };
    chain.orderBy = () => chain;
    chain.limit = () => chain;
    chain.for = (mode?: string) => {
      if (mode === 'update') {
        forUpdate = true;
        state.lockedTables.push(table);
      }
      return chain;
    };
    chain.then = (
      resolve: (rows: unknown[]) => unknown,
      reject?: (reason: unknown) => unknown
    ) => {
      let rows: unknown[] = [];
      if (table === bookingResources) {
        rows = [...state.resources].sort((left, right) =>
          String(left.id).localeCompare(String(right.id))
        );
      } else if (table === bookingReservationIntakes) {
        const intakeRows = forUpdate
          ? state.lockedIntakes
          : state.referenceIntakes;
        rows = [...intakeRows].sort((left, right) =>
          String(left.id).localeCompare(String(right.id))
        );
      } else if (table === bookingReservations) {
        rows = state.reservations;
      } else if (table === bookingReservationGuestSnapshots) {
        rows = state.guests;
      } else if (table === bookingReservationLegalReceiptSnapshots) {
        rows = state.legal;
      } else if (table === bookingScheduledMailDispatches) {
        rows =
          selection === undefined
            ? state.scheduledDispatches
            : state.scheduledDispatches.map(({ id, outboxJobId }) => ({
                id,
                outboxJobId
              }));
      } else if (table === bookingCommunicationDispatches) {
        rows =
          selection === undefined
            ? state.reservationDispatches
            : state.reservationDispatches.map(({ id, outboxJobId }) => ({
                id,
                outboxJobId
              }));
      } else if (table === durableOutboxJobs) {
        rows = state.jobs;
      } else if (table === bookingPrivacyActions) {
        rows = state.actions;
      } else if (table === bookingPrivacyActionBlockers) {
        rows = state.blockers;
      }
      return Promise.resolve(rows).then(resolve, reject);
    };
    return chain;
  };

  const transaction = {
    select: query,
    insert: (table: unknown) => ({
      values: (value: unknown) => {
        const inserted = Array.isArray(value) ? value : [value];
        if (table === bookingPrivacyActions) {
          state.actions.push(...(inserted as FixtureRow[]));
        }
        if (table === bookingPrivacyActionBlockers) {
          state.blockers.push(...(inserted as FixtureRow[]));
        }
        return Promise.resolve({ affectedRows: inserted.length });
      }
    }),
    update: (table: unknown) => {
      const chain: Record<string, unknown> = {};
      chain.set = (value: unknown) => {
        if (typeof value === 'object' && value !== null) {
          state.updates.push(table);
          if (table === bookingReservationIntakes) {
            for (const row of state.intakes) Object.assign(row, value);
          } else if (table === bookingCommunicationDispatches) {
            for (const row of state.reservationDispatches)
              Object.assign(row, value);
          } else if (table === bookingScheduledMailDispatches) {
            for (const row of state.scheduledDispatches)
              Object.assign(row, value);
          } else if (table === durableOutboxJobs) {
            for (const row of state.jobs) Object.assign(row, value);
          }
        }
        return chain;
      };
      chain.where = () => Promise.resolve({ affectedRows: 1, rowsAffected: 1 });
      return chain;
    },
    delete: () => ({
      where: () => Promise.resolve({ affectedRows: 1, rowsAffected: 1 })
    })
  };
  const database = {
    transaction: async (callback: (tx: typeof transaction) => unknown) =>
      callback(transaction)
  } as unknown as BookingDatabase;

  return { state, database };
}

function repository(database: BookingDatabase) {
  return createBookingPrivacyRepository({
    database,
    legalHoldReasonCode: 'booking-retention-review',
    clock: { now: () => at },
    idFactory: { next: () => '77777777-7777-4777-8777-777777777777' }
  });
}

function expectResourceThenIntakeLocks(locks: readonly unknown[]): void {
  const resourceLock = locks.indexOf(bookingResources);
  const intakeLock = locks.indexOf(bookingReservationIntakes);
  expect(resourceLock).toBeGreaterThanOrEqual(0);
  expect(intakeLock).toBeGreaterThan(resourceLock);
}

describe('scheduled Booking communication privacy', () => {
  it('finds and restricts a payment dispatch through its intake before reservation confirmation', async () => {
    const intakeRow = intake();
    const dispatch = scheduledDispatch(intakeRow);
    const job = durableJob(String(dispatch.outboxJobId));
    const { state, database } = fixture({
      intakes: [intakeRow],
      scheduledDispatches: [dispatch],
      jobs: [job]
    });

    const result = await repository(database).restrict(
      { identityResolution: activeIdentity, requestId: 'scheduled-restrict-1' },
      audit
    );

    expect(result).toMatchObject({ completed: true, outcome: 'completed' });
    expect(state.intakes[0]).toMatchObject({ privacyState: 'restricted' });
    expect(state.scheduledDispatches[0]).toMatchObject({
      privacyState: 'restricted',
      dispatchState: 'suppressed',
      failureCode: null,
      privacyVersion: 2
    });
    expect(job).toMatchObject({ status: 'completed', payload: null });
    expectResourceThenIntakeLocks(state.lockedTables);
    expect(state.updates.slice(0, 3)).toEqual([
      durableOutboxJobs,
      bookingReservationIntakes,
      bookingScheduledMailDispatches
    ]);
    expect(JSON.stringify(state.actions)).not.toContain(
      'guest@example.invalid'
    );
    expect(JSON.stringify(state.actions)).not.toContain('Please complete');
  });

  it('restricts an already suppressed active notice without inventing a send attempt', async () => {
    const intakeRow = intake();
    const dispatch = scheduledDispatch(intakeRow, {
      dispatchState: 'suppressed'
    });
    const job = durableJob(String(dispatch.outboxJobId), 'completed');
    const { state, database } = fixture({
      intakes: [intakeRow],
      scheduledDispatches: [dispatch],
      jobs: [job]
    });
    const result = await repository(database).restrict(
      {
        identityResolution: activeIdentity,
        requestId: 'scheduled-restrict-suppressed'
      },
      audit
    );
    expect(result).toMatchObject({ completed: true, outcome: 'completed' });
    expect(dispatch).toMatchObject({
      privacyState: 'restricted',
      dispatchState: 'suppressed',
      sendStartedAt: null,
      sendAttemptId: null,
      failureCode: null
    });
    expectResourceThenIntakeLocks(state.lockedTables);
  });

  it.each([
    {
      dispatchState: 'queued',
      jobStatus: 'queued',
      expectedState: 'suppressed',
      expectedFailure: null
    },
    {
      dispatchState: 'sending',
      jobStatus: 'completed',
      expectedState: 'uncertain',
      expectedFailure: 'uncertain'
    }
  ] as const)(
    'keeps the common restriction transition for $dispatchState scheduled sends',
    async ({ dispatchState, jobStatus, expectedState, expectedFailure }) => {
      const intakeRow = intake();
      const dispatch = scheduledDispatch(intakeRow, {
        dispatchState,
        sendStartedAt: at,
        sendAttemptId: '88888888-8888-4888-8888-888888888888'
      });
      const job = durableJob(String(dispatch.outboxJobId), jobStatus);
      const { state, database } = fixture({
        intakes: [intakeRow],
        scheduledDispatches: [dispatch],
        jobs: [job]
      });

      const result = await repository(database).restrict(
        {
          identityResolution: activeIdentity,
          requestId: `scheduled-restrict-${dispatchState}`
        },
        audit
      );

      expect(result).toMatchObject({ completed: true, outcome: 'completed' });
      expect(dispatch).toMatchObject({
        privacyState: 'restricted',
        dispatchState: expectedState,
        failureCode: expectedFailure,
        sendStartedAt: at,
        sendAttemptId: '88888888-8888-4888-8888-888888888888'
      });
      expectResourceThenIntakeLocks(state.lockedTables);
    }
  );

  it('leaves scheduled mail unchanged while its durable job is processing', async () => {
    const intakeRow = intake();
    const dispatch = scheduledDispatch(intakeRow, {
      dispatchState: 'sending',
      sendStartedAt: at,
      sendAttemptId: '88888888-8888-4888-8888-888888888888'
    });
    const job = durableJob(String(dispatch.outboxJobId), 'processing');
    const { state, database } = fixture({
      intakes: [intakeRow],
      scheduledDispatches: [dispatch],
      jobs: [job]
    });

    const result = await repository(database).restrict(
      {
        identityResolution: activeIdentity,
        requestId: 'scheduled-restrict-processing'
      },
      audit
    );

    expect(result).toMatchObject({
      completed: false,
      outcome: 'pending',
      blockerCodes: ['conflict']
    });
    expect(dispatch).toMatchObject({
      privacyState: 'active',
      dispatchState: 'sending',
      sendAttemptId: '88888888-8888-4888-8888-888888888888'
    });
    expect(job.status).toBe('processing');
    expect(state.updates).toEqual([]);
  });

  it('exports an arrival PIN only as bounded rendered-text chunks', async () => {
    const intakeRow = intake({ state: 'confirmed', confirmedAt: at });
    const dispatch = scheduledDispatch(intakeRow, {
      topic: 'arrival-instructions',
      basis: 'arrival',
      reservationId: '66666666-6666-4666-8666-666666666666',
      paymentScheduleId: null,
      paymentScheduleItemId: null,
      paymentHoldId: null,
      renderedText: 'Check-in instructions. Key-safe PIN: 7391.'
    });
    const job = durableJob(String(dispatch.outboxJobId));
    const { state, database } = fixture({
      intakes: [intakeRow],
      reservations: [reservation(intakeRow)],
      scheduledDispatches: [dispatch],
      jobs: [job]
    });

    const result = await repository(database).export(
      {
        identityResolution: activeIdentity,
        requestId: 'scheduled-export-arrival',
        maxRecords: 100,
        maxBytes: 1_000_000
      },
      audit
    );

    expect(result).toMatchObject({ completed: true, outcome: 'completed' });
    expect(
      result.records.every((record) => isSafeBookingPrivacyExportRecord(record))
    ).toBe(true);
    const dispatchRecord = result.records.find(
      (record) => record.recordType === 'booking.communication-dispatch'
    );
    expect(dispatchRecord?.fields).toMatchObject({
      basis: 'arrival',
      resourceId: intakeRow.resourceId,
      intakeId: intakeRow.id,
      reservationId: dispatch.reservationId,
      sourceHash: dispatch.sourceHash,
      policyHash: dispatch.policyHash
    });
    expect(dispatchRecord?.fields).not.toHaveProperty('keySafePin');
    const renderedText = result.records
      .filter(
        (record) =>
          record.recordType === 'booking.communication-dispatch-field-chunk' &&
          record.fields.field === 'renderedText'
      )
      .map((record) => record.fields.content)
      .join('');
    expect(renderedText).toContain('Key-safe PIN: 7391');
    expect(JSON.stringify(state.actions)).not.toContain('7391');
    expect(JSON.stringify(state.actions)).not.toContain(
      'guest@example.invalid'
    );
  });

  it('applies the export record bound across reservation and scheduled ledgers', async () => {
    const intakeRow = intake();
    const legacy = {
      ...scheduledDispatch(intakeRow, {
        id: '99999999-9999-4999-8999-999999999999',
        topic: 'reservation-confirmation',
        outboxJobId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        reservationId: '66666666-6666-4666-8666-666666666666'
      })
    };
    const scheduled = scheduledDispatch(intakeRow);
    const jobs = [
      durableJob(String(legacy.outboxJobId)),
      durableJob(String(scheduled.outboxJobId))
    ];
    const { database } = fixture({
      intakes: [intakeRow],
      reservationDispatches: [legacy],
      scheduledDispatches: [scheduled],
      jobs
    });

    const result = await repository(database).export(
      {
        identityResolution: activeIdentity,
        requestId: 'scheduled-export-shared-bound',
        maxRecords: 1,
        maxBytes: 100_000
      },
      audit
    );

    expect(result).toMatchObject({
      completed: false,
      outcome: 'pending',
      truncated: true,
      records: []
    });
  });

  it('redacts scheduled PII after durable-work terminalization and preserves delivery references', async () => {
    const intakeRow = intake({ privacyState: 'restricted' });
    const dispatch = scheduledDispatch(intakeRow, {
      dispatchState: 'failed',
      failureCode: 'permanent',
      privacyState: 'restricted',
      privacyVersion: 2,
      sendStartedAt: at,
      sendAttemptId: '88888888-8888-4888-8888-888888888888',
      providerMessageReference: 'provider-reference-1',
      renderedText: 'Transfer details retained before anonymization.'
    });
    const job = durableJob(String(dispatch.outboxJobId));
    const guest = { intakeId: intakeRow.id };
    const legal = {
      intakeId: intakeRow.id,
      requirementCode: 'terms',
      documentCode: 'terms',
      versionLabel: '2026-10',
      locale: 'en-GB',
      contentHash: '3'.repeat(64),
      kind: 'acknowledged',
      channel: 'web',
      occurredAt: at,
      recordedAt: at
    };
    const { state, database } = fixture({
      intakes: [intakeRow],
      scheduledDispatches: [dispatch],
      jobs: [job],
      guests: [guest],
      legal: [legal]
    });

    const result = await repository(database).anonymize(
      {
        identityResolution: restrictedIdentity,
        requestId: 'scheduled-anonymize-1',
        retainEvidence: true,
        expectedCanonicalVersion: restrictedIdentity.canonicalVersion
      },
      audit
    );

    expect(result).toMatchObject({ completed: true, outcome: 'completed' });
    expect(dispatch).toMatchObject({
      dispatchState: 'failed',
      failureCode: 'permanent',
      privacyState: 'anonymized',
      privacyVersion: 3,
      partyId: null,
      recipient: null,
      renderedSubject: null,
      renderedText: null,
      renderedHash: null,
      providerMessageReference: null,
      payloadRedactedAt: at,
      sendStartedAt: at,
      sendAttemptId: '88888888-8888-4888-8888-888888888888',
      resourceId: intakeRow.resourceId,
      intakeId: intakeRow.id,
      paymentScheduleId: '33333333-3333-4333-8333-333333333333',
      paymentScheduleItemId: '44444444-4444-4444-8444-444444444444',
      paymentHoldId: '55555555-5555-4555-8555-555555555555',
      sourceHash: 'f'.repeat(64),
      policyHash: '1'.repeat(64)
    });
    expect(state.intakes[0]).toMatchObject({
      privacyState: 'anonymized',
      partyId: null,
      snapshot: null
    });
    expect(job).toMatchObject({ status: 'completed', payload: null });
    expect(state.updates.slice(0, 3)).toEqual([
      durableOutboxJobs,
      bookingScheduledMailDispatches,
      bookingReservationIntakes
    ]);
    expect(state.actions).toHaveLength(1);
    expect(JSON.stringify(state.actions)).not.toContain(
      'guest@example.invalid'
    );
    expect(JSON.stringify(state.actions)).not.toContain('Transfer details');
  });

  it('locks resources in sorted order before intakes and rejects a changed family after locking', async () => {
    const first = intake({
      id: 'intake-a',
      partyId: 'party-a',
      resourceId: 'resource-z'
    });
    const second = intake({
      id: 'intake-z',
      partyId: 'party-z',
      resourceId: 'resource-a'
    });
    const identity: DataSubjectIdentityResolution = {
      ...activeIdentity,
      requestedSubjectId: 'party-a',
      canonicalSubjectId: 'party-a',
      memberSubjectIds: ['party-a', 'party-z']
    };
    const family = fixture({
      intakes: [second, first],
      resources: [{ id: 'resource-z' }, { id: 'resource-a' }]
    });

    await expect(
      repository(family.database).inspect(identity)
    ).resolves.toMatchObject({
      available: true,
      restricted: false
    });
    expectResourceThenIntakeLocks(family.state.lockedTables);
    expect(family.state.resourceLockIdRequests).toEqual([
      ['resource-a', 'resource-z']
    ]);

    const beforeLock = intake();
    const changedFamily = fixture({
      referenceIntakes: [beforeLock],
      lockedIntakes: [],
      resources: [{ id: String(beforeLock.resourceId) }]
    });
    await expect(
      repository(changedFamily.database).inspect(activeIdentity)
    ).resolves.toMatchObject({
      available: false,
      blockerCodes: ['participant-unavailable']
    });
  });
});
