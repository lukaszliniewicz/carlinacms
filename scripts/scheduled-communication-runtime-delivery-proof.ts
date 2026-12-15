import assert from 'node:assert/strict';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type {
  FixtureContext,
  ScheduledFixture
} from './scheduled-communication-runtime-fixture-proof';
import {
  actor,
  createScheduledFixture,
  hash,
  uuid
} from './scheduled-communication-runtime-fixture-proof';

type Row = Record<string, unknown>;
type PaymentRepository = ReturnType<
  (typeof import('@carlinacms/module-booking/server/payment-repository'))['createBookingPaymentRepository']
>;
export interface ScheduledProofPorts {
  readonly bookingDatabase: BookingDatabase;
  readonly fixtureContext: () => FixtureContext;
  readonly clock: { now(): Date };
  readonly communication: FixtureContext['communication'];
  readonly arrivalPolicy: {
    readonly policyVersion: number;
    readonly policyHash: string;
    readonly leadDays: number;
    readonly sendLocalTime: string;
    readonly checkInTime: string;
    readonly checkOutTime: string;
    readonly location: Readonly<Record<'pl' | 'en' | 'de', string>>;
    readonly contactPhone: string;
    readonly instructions: Readonly<Record<'pl' | 'en' | 'de', string>>;
    readonly keySafePin: string | null;
  };
  readonly currentArrivalPolicy: { version: number; hash: string };
  readonly policyEnabled: { value: boolean };
  readonly callbackState: { throws: boolean };
  readonly crmState: { fails: boolean };
  readonly setSharedTime: (value: Date) => Promise<void>;
  readonly rows: <T extends Row = Row>(
    statement: string,
    values?: readonly unknown[]
  ) => Promise<T[]>;
  readonly dispatches: (fixture: ScheduledFixture) => Promise<Row[]>;
  readonly oneDispatch: (rows: Row[], topic: string) => Row;
  readonly workOn: (
    dispatch: Row,
    repository: PaymentRepository
  ) => Promise<Row>;
  readonly replayOn: (
    dispatch: Row,
    repository: PaymentRepository
  ) => Promise<Row>;
  readonly claimOn: (
    dispatch: Row,
    repository: PaymentRepository
  ) => Promise<{ id: string } | null>;
  readonly settlement: (
    fixture: ScheduledFixture,
    amountMinor: number,
    repository: PaymentRepository
  ) => Promise<void>;
  readonly smtpCount: () => number;
  readonly crmCount: () => number;
  readonly markStage: (stage: string) => void;
}

export async function confirmedFixture(
  ports: ScheduledProofPorts,
  prefix: string,
  arrivalDaysFromNow: number,
  timezone = 'Europe/Warsaw'
) {
  const value = await createScheduledFixture(ports.fixtureContext(), prefix, {
    arrivalDaysFromNow,
    timezone
  });
  await ports.settlement(value.fixture, 2_000, value.payments);
  const [reservation] = await ports.rows<{ id: string; lock_version: number }>(
    'SELECT id, lock_version FROM booking_reservations WHERE intake_id = ?',
    [value.fixture.intakeId]
  );
  assert.ok(reservation, `${prefix}: confirmed reservation`);
  return { ...value, reservation };
}

export async function materialize(
  ports: ScheduledProofPorts,
  limit = 100,
  cursor?: { arrival: string; reservationId: string }
) {
  const { createBookingScheduledCommunicationRepository } =
    await import('@carlinacms/module-booking/server/scheduled-communication-repository');
  return createBookingScheduledCommunicationRepository(
    ports.bookingDatabase
  ).materializeArrivalNotices({
    policy: ports.arrivalPolicy,
    communication: ports.communication,
    limit,
    ...(cursor ? { cursor } : {})
  });
}

export function due(row: Row, seconds = 1): Date {
  return new Date(
    Math.ceil((row.available_at as Date).getTime() / 1_000) * 1_000 +
      seconds * 1_000
  );
}

export async function verifyAdditionalScheduledProofs(
  ports: ScheduledProofPorts
): Promise<void> {
  const { rows, dispatches, oneDispatch, workOn, setSharedTime } = ports;
  ports.markStage('payment-late-reconciliation');
  // A late authenticated settlement enters Booking through the real consumer.
  const late = await createScheduledFixture(
    ports.fixtureContext(),
    'late-reconciliation'
  );
  const lateOwner = oneDispatch(
    await dispatches(late.fixture),
    'payment-overdue-internal-notification'
  );
  await setSharedTime(due(lateOwner));
  assert.ok(
    (await late.payments.materializeExpiredPaymentHolds(100)) >= 1,
    'late hold materialized'
  );
  await ports.settlement(late.fixture, 2_000, late.payments);
  await workOn(lateOwner, late.payments);
  assert.equal(
    (await dispatches(late.fixture)).find((row) => row.id === lateOwner.id)
      ?.dispatch_state,
    'suppressed',
    'late reconciliation blocks owner'
  );
  console.log('scheduled late reconciliation suppression: passed');

  ports.markStage('arrival-materialization');
  // Set a civil clock before preparing near-arrival reservations. The real
  // materializer uses its own database UTC_TIMESTAMP and quote timezone.
  const day = new Date(ports.clock.now().getTime() + 86_400_000)
    .toISOString()
    .slice(0, 10);
  await setSharedTime(new Date(`${day}T08:00:00.000Z`));
  const arrival = await confirmedFixture(ports, 'arrival-due', 1);
  const beforeTarget = await confirmedFixture(
    ports,
    'arrival-before-target',
    5
  );
  const beforeMaterialize = await materialize(ports);
  assert.ok(beforeMaterialize.created >= 1, 'due arrival materialized');
  const arrivalRow = oneDispatch(
    await dispatches(arrival.fixture),
    'arrival-instructions'
  );
  assert.equal(Number(arrivalRow.template_version), 1);
  assert.equal(arrivalRow.basis, 'arrival');
  assert.match(String(arrivalRow.rendered_text), /14:00/u);
  assert.match(String(arrivalRow.rendered_text), /11:00/u);
  assert.ok(
    String(arrivalRow.rendered_text).includes(ports.arrivalPolicy.keySafePin!),
    'synthetic PIN snapshot'
  );
  assert.equal(
    (await dispatches(beforeTarget.fixture)).some(
      (row) => row.topic === 'arrival-instructions'
    ),
    false,
    'before-target not queued'
  );
  assert.equal(
    (await materialize(ports)).created,
    0,
    'arrival replay adds none'
  );
  ports.markStage('arrival-delivery');
  const arrivalSmtpBefore = ports.smtpCount();
  const arrivalCrmBefore = ports.crmCount();
  const arrivalJob = await workOn(arrivalRow, arrival.payments);
  assert.equal(arrivalJob.status, 'completed', 'arrival native job completed');
  const deliveredArrival = oneDispatch(
    await dispatches(arrival.fixture),
    'arrival-instructions'
  );
  assert.equal(
    deliveredArrival.dispatch_state,
    'accepted',
    'arrival dispatch accepted'
  );
  assert.ok(deliveredArrival.crm_recorded_at, 'arrival CRM recorded');
  assert.equal(
    ports.smtpCount(),
    arrivalSmtpBefore + 1,
    'arrival SMTP accepted once'
  );
  assert.equal(
    ports.crmCount(),
    arrivalCrmBefore + 1,
    'arrival CRM accepted once'
  );
  assert.equal(
    (await ports.replayOn(arrivalRow, arrival.payments)).status,
    'completed',
    'arrival replay poll sees completed job'
  );
  assert.equal(
    ports.smtpCount(),
    arrivalSmtpBefore + 1,
    'arrival replay does not resend'
  );
  ports.markStage('arrival-boundaries');
  // This reservation existed before check-in but the scheduler is first called
  // after its check-in boundary, with no timestamp rewrite.
  const afterCheckin = await confirmedFixture(
    ports,
    'arrival-after-checkin',
    1
  );
  const afterDate = afterCheckin.fixture.arrival;
  await setSharedTime(new Date(`${afterDate}T22:00:00.000Z`));
  assert.equal(
    (await materialize(ports)).created,
    0,
    'after-checkin not queued'
  );
  assert.equal(
    (await dispatches(afterCheckin.fixture)).some(
      (row) => row.topic === 'arrival-instructions'
    ),
    false,
    'after-checkin candidate is not queued'
  );
  console.log('scheduled arrival snapshot and replay: passed');

  ports.markStage('arrival-cursor');
  // Keyset pagination must advance past an earlier civil arrival whose
  // timezone target is later in UTC than the next candidate's target.
  const cursorBase = new Date(ports.clock.now().getTime() + 40 * 86_400_000);
  await setSharedTime(
    new Date(`${cursorBase.toISOString().slice(0, 10)}T20:30:00.000Z`)
  );
  const earlyCivil = await confirmedFixture(
    ports,
    'cursor-early',
    2,
    'Pacific/Pago_Pago'
  );
  const lateCivil = await confirmedFixture(
    ports,
    'cursor-late',
    3,
    'Pacific/Kiritimati'
  );
  const firstPage = await materialize(ports, 1);
  assert.equal(firstPage.examined, 1);
  assert.equal(firstPage.created, 0, 'earlier civil candidate not due');
  assert.ok(firstPage.nextCursor, 'first page yields cursor');
  const secondPage = await materialize(ports, 1, firstPage.nextCursor);
  assert.equal(secondPage.created, 1, 'later timezone candidate is due');
  assert.equal(
    (await dispatches(earlyCivil.fixture)).some(
      (row) => row.topic === 'arrival-instructions'
    ),
    false
  );
  assert.equal(
    (await dispatches(lateCivil.fixture)).filter(
      (row) => row.topic === 'arrival-instructions'
    ).length,
    1
  );
  console.log('scheduled arrival keyset cursor: passed');

  ports.markStage('arrival-policy-fence');
  // Current policy fencing is checked before a send intent. A throwing
  // lookup is retryable, whereas a changed version/hash or disable suppresses.
  const policyFixture = await confirmedFixture(ports, 'policy-fence', 1);
  assert.equal((await materialize(ports)).created, 1);
  const policyRow = oneDispatch(
    await dispatches(policyFixture.fixture),
    'arrival-instructions'
  );
  ports.callbackState.throws = true;
  const beforePolicySmtp = ports.smtpCount();
  assert.equal(
    (await workOn(policyRow, policyFixture.payments)).status,
    'queued',
    'policy lookup throw retries'
  );
  assert.equal(ports.smtpCount(), beforePolicySmtp);
  assert.equal(
    (await dispatches(policyFixture.fixture)).find(
      (row) => row.id === policyRow.id
    )?.send_started_at,
    null
  );
  ports.callbackState.throws = false;
  ports.currentArrivalPolicy.version += 1;
  ports.currentArrivalPolicy.hash = hash('changed-arrival-policy');
  const [retryJob] = await rows<{ available_at: Date }>(
    'SELECT available_at FROM durable_outbox_jobs WHERE id = ?',
    [policyRow.outbox_job_id]
  );
  assert.ok(retryJob);
  await setSharedTime(due(retryJob));
  await workOn(policyRow, policyFixture.payments);
  assert.equal(
    (await dispatches(policyFixture.fixture)).find(
      (row) => row.id === policyRow.id
    )?.dispatch_state,
    'suppressed'
  );
  ports.currentArrivalPolicy.version = ports.arrivalPolicy.policyVersion;
  ports.currentArrivalPolicy.hash = ports.arrivalPolicy.policyHash;
  const disableFixture = await confirmedFixture(ports, 'policy-disable', 1);
  assert.equal((await materialize(ports)).created, 1);
  const disableRow = oneDispatch(
    await dispatches(disableFixture.fixture),
    'arrival-instructions'
  );
  ports.policyEnabled.value = false;
  await workOn(disableRow, disableFixture.payments);
  assert.equal(
    (await dispatches(disableFixture.fixture)).find(
      (row) => row.id === disableRow.id
    )?.dispatch_state,
    'suppressed'
  );
  ports.policyEnabled.value = true;
  console.log('scheduled policy fence, retry and disable: passed');

  ports.markStage('arrival-cancellation');
  const { createBookingCancellationService } =
    await import('@carlinacms/module-booking/server/cancellation-requests');
  const cancellation = createBookingCancellationService({
    database: ports.bookingDatabase,
    collectionStop: {
      async stopCollection() {
        throw new Error('synthetic stop is never run by request creation');
      }
    }
  });
  const cancelledBefore = await confirmedFixture(
    ports,
    'cancel-before-scan',
    1
  );
  const requestBefore = await cancellation.requestCancellation(
    {
      reservationId: cancelledBefore.reservation.id,
      expectedVersion: cancelledBefore.reservation.lock_version,
      requestId: uuid(),
      correlationId: 'scheduled-cancel-before'
    },
    actor
  );
  assert.equal(requestBefore.ok, true, 'real cancellation request before scan');
  assert.equal(
    (await materialize(ports)).created,
    0,
    'cancellation prevents arrival production'
  );
  assert.equal(
    (await dispatches(cancelledBefore.fixture)).some(
      (row) => row.topic === 'arrival-instructions'
    ),
    false
  );
  const cancelledQueued = await confirmedFixture(
    ports,
    'cancel-after-queue',
    1
  );
  assert.equal((await materialize(ports)).created, 1);
  const cancelledRow = oneDispatch(
    await dispatches(cancelledQueued.fixture),
    'arrival-instructions'
  );
  const requestQueued = await cancellation.requestCancellation(
    {
      reservationId: cancelledQueued.reservation.id,
      expectedVersion: cancelledQueued.reservation.lock_version,
      requestId: uuid(),
      correlationId: 'scheduled-cancel-queued'
    },
    actor
  );
  assert.equal(requestQueued.ok, true, 'real cancellation request after queue');
  const beforeCancelSmtp = ports.smtpCount();
  await workOn(cancelledRow, cancelledQueued.payments);
  assert.equal(ports.smtpCount(), beforeCancelSmtp);
  assert.equal(
    (await dispatches(cancelledQueued.fixture)).find(
      (row) => row.id === cancelledRow.id
    )?.dispatch_state,
    'suppressed'
  );
  console.log('scheduled cancellation production and queued send: passed');

  ports.markStage('payment-source-fence');
  // Source linkage/hash corruption is confined to one synthetic dispatch and
  // restored exactly. No body or recipient is logged.
  const corrupt = await createScheduledFixture(
    ports.fixtureContext(),
    'corrupt-source'
  );
  const corruptGuest = oneDispatch(
    await dispatches(corrupt.fixture),
    'payment-reminder'
  );
  const originalHash = String(corruptGuest.source_hash);
  await rows(
    'UPDATE booking_scheduled_mail_dispatches SET source_hash = ? WHERE id = ?',
    [hash('synthetic-source-corruption'), corruptGuest.id]
  );
  try {
    await setSharedTime(due(corruptGuest));
    const before = ports.smtpCount();
    await workOn(corruptGuest, corrupt.payments);
    assert.equal(ports.smtpCount(), before, 'corrupt source never sends');
  } finally {
    await rows(
      'UPDATE booking_scheduled_mail_dispatches SET source_hash = ? WHERE id = ?',
      [originalHash, corruptGuest.id]
    );
  }

  ports.markStage('payment-crm-repair');
  const repair = await createScheduledFixture(
    ports.fixtureContext(),
    'crm-repair'
  );
  const repairGuest = oneDispatch(
    await dispatches(repair.fixture),
    'payment-reminder'
  );
  await setSharedTime(due(repairGuest));
  const repairSmtp = ports.smtpCount();
  ports.crmState.fails = true;
  const failedRepairJob = await workOn(repairGuest, repair.payments);
  assert.equal(failedRepairJob.status, 'queued');
  assert.equal(
    ports.smtpCount(),
    repairSmtp + 1,
    'SMTP accepted before CRM failure'
  );
  assert.equal(
    (await dispatches(repair.fixture)).find((row) => row.id === repairGuest.id)
      ?.dispatch_state,
    'accepted'
  );
  ports.crmState.fails = false;
  ports.policyEnabled.value = false;
  await setSharedTime(due({ available_at: failedRepairJob.available_at }));
  await workOn(repairGuest, repair.payments);
  assert.equal(
    ports.smtpCount(),
    repairSmtp + 1,
    'CRM repair does not resend SMTP'
  );
  assert.ok(
    (await dispatches(repair.fixture)).find((row) => row.id === repairGuest.id)
      ?.crm_recorded_at
  );
  ports.policyEnabled.value = true;
  console.log('scheduled source fence and accepted CRM repair: passed');
}
