import assert from 'node:assert/strict';
import { TransactionalMailDeliveryError } from '@carlinacms/core/mail-delivery';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type { DurableOutboxJob } from '@carlinacms/sveltekit/server/durable-work';
import type { OutboundCommunicationTimelineContract } from '@carlinacms/core/private-domain-capabilities';
import type { TransactionalMailDeliveryAdapter } from '@carlinacms/core/mail-delivery';
import {
  actor,
  ids,
  uuid,
  type ScheduledFixture
} from './scheduled-communication-runtime-fixture-proof';
import { confirmedFixture } from './scheduled-communication-runtime-delivery-proof';
import {
  instrumentTransaction,
  settle,
  transactionGate,
  waitForGate,
  waitForLockWait,
  type CompetitionWitness,
  type Settled,
  type TransactionTrace
} from './confirmation-communication-runtime-lock-proof';

type Row = Record<string, unknown>;
type Dispatch = Row & {
  id: string;
  reservation_id: string;
  topic: string;
  outbox_job_id: string;
  dispatch_state: string;
  send_started_at: Date | null;
  send_attempt_id: string | null;
  accepted_at: Date | null;
  crm_recorded_at: Date | null;
  failure_code: string | null;
};
type MailAdapter = TransactionalMailDeliveryAdapter;
type CrmAdapter = OutboundCommunicationTimelineContract;
type FixtureValue = Awaited<ReturnType<typeof confirmedFixture>>;
export interface ConfirmationProofPorts {
  readonly engine: 'mysql' | 'mariadb';
  readonly bookingDatabase: BookingDatabase;
  readonly parallelBookingDatabase: BookingDatabase;
  readonly fixtureContext: Parameters<
    typeof confirmedFixture
  >[0]['fixtureContext'];
  readonly clock: { now(): Date };
  readonly communication: Parameters<
    typeof confirmedFixture
  >[0]['communication'];
  readonly setSharedTime: (value: Date) => Promise<void>;
  readonly lockRows: <T extends Row = Row>(
    statement: string,
    values?: readonly unknown[]
  ) => Promise<T[]>;
  readonly rows: <T extends Row = Row>(
    statement: string,
    values?: readonly unknown[]
  ) => Promise<T[]>;
  readonly settlement: Parameters<typeof confirmedFixture>[0]['settlement'];
  readonly claimJob: (dispatch: Dispatch) => Promise<DurableOutboxJob>;
  readonly workCommunicationJob: (
    dispatch: Dispatch,
    mailDelivery?: MailAdapter,
    crmTimeline?: CrmAdapter
  ) => Promise<boolean>;
  readonly mailDelivery: MailAdapter;
  readonly crmTimeline: CrmAdapter;
  readonly crmState: { fails: boolean };
  readonly smtpCount: () => number;
  readonly crmCount: () => number;
  readonly markStage: (value: string) => void;
}

const GUEST_TOPIC = 'reservation-confirmation';
const INTERNAL_TOPIC = 'reservation-internal-notification';
const CONFIRMATION_TOPICS = [GUEST_TOPIC, INTERNAL_TOPIC] as const;

async function requestCancellation(
  ports: ConfirmationProofPorts,
  value: FixtureValue,
  database: BookingDatabase = ports.bookingDatabase
) {
  const { createBookingCancellationService } =
    await import('@carlinacms/module-booking/server/cancellation-requests');
  let stopCalls = 0;
  const service = createBookingCancellationService({
    database,
    collectionStop: {
      async stopCollection() {
        stopCalls += 1;
        throw new Error(
          'request-only confirmation fixture must not stop collection'
        );
      }
    }
  });
  const result = await service.requestCancellation(
    {
      reservationId: value.reservation.id,
      expectedVersion: Number(value.reservation.lock_version),
      requestId: uuid(),
      correlationId: `confirmation-cancel-${uuid().slice(0, 8)}`
    },
    actor
  );
  assert.equal(result.ok, true, 'real requestCancellation succeeds');
  assert.equal(stopCalls, 0, 'request creation does not invoke collectionStop');
  return result;
}

async function confirmationDispatches(
  ports: ConfirmationProofPorts,
  value: FixtureValue
): Promise<Dispatch[]> {
  const found = await ports.rows<Dispatch>(
    `SELECT id, reservation_id, topic, outbox_job_id, dispatch_state,
            send_started_at, send_attempt_id, accepted_at, crm_recorded_at,
            failure_code, provider_message_reference
       FROM booking_communication_dispatches
      WHERE reservation_id = ? AND topic IN (?, ?)
      ORDER BY topic`,
    [value.reservation.id, ...CONFIRMATION_TOPICS]
  );
  assert.equal(found.length, 2, 'confirmation creates guest and internal rows');
  assert.deepEqual(
    found.map((row) => row.topic).sort(),
    [...CONFIRMATION_TOPICS].sort(),
    'exact confirmation topic pair'
  );
  return found;
}

async function dispatchByTopic(
  ports: ConfirmationProofPorts,
  value: FixtureValue,
  topic: (typeof CONFIRMATION_TOPICS)[number] = GUEST_TOPIC
): Promise<Dispatch> {
  return confirmationDispatches(ports, value).then((found) => {
    const row = found.find((candidate) => candidate.topic === topic);
    assert.ok(row, `confirmation row ${topic}`);
    return row;
  });
}

async function refreshedDispatch(
  ports: ConfirmationProofPorts,
  id: string
): Promise<Dispatch> {
  const [row] = await ports.rows<Dispatch>(
    `SELECT id, reservation_id, topic, outbox_job_id, dispatch_state,
            send_started_at, send_attempt_id, accepted_at, crm_recorded_at,
            failure_code, provider_message_reference
       FROM booking_communication_dispatches WHERE id = ?`,
    [id]
  );
  assert.ok(row, 'confirmation dispatch remains present');
  return row;
}

async function countSendIntents(
  ports: ConfirmationProofPorts,
  dispatchId: string
): Promise<number> {
  const [row] = await ports.rows<{ count: number | string }>(
    'SELECT COUNT(*) AS count FROM booking_communication_dispatches WHERE id = ? AND send_started_at IS NOT NULL AND send_attempt_id IS NOT NULL',
    [dispatchId]
  );
  return Number(row?.count ?? 0);
}

async function repo(
  ports: ConfirmationProofPorts,
  database = ports.parallelBookingDatabase
) {
  const { createBookingCommunicationDeliveryRepository } =
    await import('@carlinacms/module-booking/server/communication-delivery');
  return createBookingCommunicationDeliveryRepository({
    database,
    clock: ports.clock
  });
}

async function prepare(
  ports: ConfirmationProofPorts,
  dispatch: Dispatch,
  database?: BookingDatabase
) {
  const job = await ports.claimJob(dispatch);
  const repository = await repo(ports, database);
  const result = await repository.prepare(job, ports.clock.now());
  return { job, repository, result };
}

async function makeConfirmed(
  ports: ConfirmationProofPorts,
  prefix: string
): Promise<FixtureValue> {
  const { createBookingPaymentRepository } =
    await import('@carlinacms/module-booking/server/payment-repository');
  // confirmedFixture calls only these four ports; its shared interface also
  // carries scheduler-specific capabilities that this proof does not use.
  const fixturePorts = {
    ...ports,
    settlement: async (fixture: ScheduledFixture, amountMinor: number) => {
      const paymentRepository = createBookingPaymentRepository(
        ports.fixtureContext().bookingDatabase,
        {
          nextId: uuid,
          communication: ports.communication
        }
      );
      await ports.settlement(fixture, amountMinor, paymentRepository);
    }
  } as unknown as Parameters<typeof confirmedFixture>[0];
  return confirmedFixture(fixturePorts, prefix, 2);
}

async function proveSuppressionAndReplay(
  ports: ConfirmationProofPorts
): Promise<void> {
  ports.markStage('confirmation-request-suppression');
  const value = await makeConfirmed(ports, 'confirmation-cancel-queued');
  ports.markStage('confirmation-pair-created');
  const dispatches = await confirmationDispatches(ports, value);
  assert.ok(dispatches.every((row) => row.dispatch_state === 'queued'));
  await requestCancellation(ports, value);
  ports.markStage('confirmation-request-created');
  const smtpBefore = ports.smtpCount();
  const repository = await repo(ports);
  for (const dispatch of dispatches) {
    ports.markStage(
      dispatch.topic === GUEST_TOPIC
        ? 'confirmation-guest-prepare'
        : 'confirmation-internal-prepare'
    );
    const job = await ports.claimJob(dispatch);
    const initial = await repository.prepare(job, ports.clock.now());
    assert.deepEqual(
      initial,
      { kind: 'complete' },
      `${dispatch.topic}: cancellation suppresses queued notice`
    );
    const replay = await repository.prepare(job, ports.clock.now());
    assert.deepEqual(
      replay,
      { kind: 'complete' },
      `${dispatch.topic}: valid-lease suppressed replay completes`
    );
    const current = await refreshedDispatch(ports, dispatch.id);
    assert.equal(current.dispatch_state, 'suppressed');
    assert.equal(current.send_started_at, null);
    assert.equal(current.send_attempt_id, null);
    assert.equal(current.accepted_at, null);
    assert.equal(current.crm_recorded_at, null);
    assert.equal(await countSendIntents(ports, dispatch.id), 0);
  }
  assert.equal(
    ports.smtpCount(),
    smtpBefore,
    'suppression and replay never call SMTP'
  );
  console.log(
    'confirmation request suppression + valid-lease replay: passed (guest and internal; 0 intents; SMTP unchanged)'
  );
}

async function transitionLifecycle(
  ports: ConfirmationProofPorts,
  value: FixtureValue,
  target: 'checked-in' | 'completed'
): Promise<void> {
  const { createBookingAdminService } =
    await import('@carlinacms/module-booking/server/service');
  const admin = createBookingAdminService({
    database: ports.parallelBookingDatabase,
    clock: ports.clock,
    idFactory: ids
  });
  const [observed] = await ports.rows<{ lock_version: number | string }>(
    'SELECT lock_version FROM booking_reservations WHERE id = ?',
    [value.reservation.id]
  );
  assert.ok(observed);
  const expectedVersion = Number(observed.lock_version);
  const result =
    target === 'checked-in'
      ? await admin.checkInReservation(
          { reservationId: value.reservation.id, expectedVersion },
          `confirmation-lifecycle-${uuid()}`,
          actor
        )
      : await admin.completeReservation(
          { reservationId: value.reservation.id, expectedVersion },
          `confirmation-lifecycle-${uuid()}`,
          actor
        );
  assert.equal(result.ok, true, `real ${target} transition`);
}

async function proveEligibleLifecycleStates(
  ports: ConfirmationProofPorts
): Promise<void> {
  ports.markStage('confirmation-eligible-states');
  const smtpBefore = ports.smtpCount();
  const confirmed = await makeConfirmed(ports, 'confirmation-state-confirmed');
  const confirmedDispatch = await dispatchByTopic(ports, confirmed);
  const confirmedPrepared = await prepare(ports, confirmedDispatch);
  assert.equal(
    confirmedPrepared.result.kind,
    'send',
    'confirmed state prepares a send'
  );
  assert.equal(
    confirmedPrepared.result.kind === 'send'
      ? confirmedPrepared.result.dispatch.sendAttemptId
      : null,
    confirmedPrepared.job.leaseToken
  );
  assert.equal(
    (await refreshedDispatch(ports, confirmedDispatch.id)).dispatch_state,
    'sending'
  );

  const checkedIn = await makeConfirmed(ports, 'confirmation-state-checkin');
  await ports.setSharedTime(
    new Date(`${checkedIn.fixture.arrival}T18:00:00.000Z`)
  );
  await transitionLifecycle(ports, checkedIn, 'checked-in');
  const checkedInDispatch = await dispatchByTopic(ports, checkedIn);
  const checkedInPrepared = await prepare(ports, checkedInDispatch);
  assert.equal(
    checkedInPrepared.result.kind,
    'send',
    'checked-in state prepares a send'
  );

  const completed = await makeConfirmed(ports, 'confirmation-state-completed');
  await ports.setSharedTime(
    new Date(`${completed.fixture.arrival}T18:00:00.000Z`)
  );
  await transitionLifecycle(ports, completed, 'checked-in');
  await ports.setSharedTime(new Date(ports.clock.now().getTime() + 1_000));
  await transitionLifecycle(ports, completed, 'completed');
  const completedDispatch = await dispatchByTopic(ports, completed);
  const completedPrepared = await prepare(ports, completedDispatch);
  assert.equal(
    completedPrepared.result.kind,
    'send',
    'completed state prepares a send'
  );

  for (const dispatch of [
    confirmedDispatch,
    checkedInDispatch,
    completedDispatch
  ]) {
    const current = await refreshedDispatch(ports, dispatch.id);
    assert.equal(current.dispatch_state, 'sending');
    assert.equal(current.send_started_at instanceof Date, true);
    assert.equal(await countSendIntents(ports, dispatch.id), 1);
    const requestCount = await ports.rows<{ count: number | string }>(
      'SELECT COUNT(*) AS count FROM booking_cancellation_requests WHERE reservation_id = ?',
      [dispatch.reservation_id]
    );
    assert.equal(
      Number(requestCount[0]?.count ?? 0),
      0,
      'lifecycle eligibility has no cancellation request'
    );
  }
  assert.equal(
    ports.smtpCount(),
    smtpBefore,
    'repository preparation does not invoke SMTP'
  );
  console.log(
    'confirmation preparation eligibility: passed (confirmed, checked-in, completed; 1 intent each; no cancellation requests)'
  );
}

async function proveCancelledStateFixture(
  ports: ConfirmationProofPorts
): Promise<void> {
  ports.markStage('confirmation-cancelled-state-fixture');
  const value = await makeConfirmed(ports, 'confirmation-cancelled-state');
  const dispatch = await dispatchByTopic(ports, value);
  await ports.rows(
    `UPDATE booking_reservations
        SET state = 'cancelled', checked_in_at = NULL, completed_at = NULL,
            cancelled_at = confirmed_at, lock_version = 2, updated_at = confirmed_at
      WHERE id = ? AND state = 'confirmed' AND lock_version = 1`,
    [value.reservation.id]
  );
  const [state] = await ports.rows<{
    state: string;
    lock_version: number | string;
  }>('SELECT state, lock_version FROM booking_reservations WHERE id = ?', [
    value.reservation.id
  ]);
  assert.equal(state?.state, 'cancelled');
  assert.equal(Number(state?.lock_version), 2);
  const prepared = await prepare(ports, dispatch);
  assert.equal(
    prepared.result.kind,
    'complete',
    'cancelled-state fixture suppresses'
  );
  const current = await refreshedDispatch(ports, dispatch.id);
  assert.equal(current.dispatch_state, 'suppressed');
  assert.equal(await countSendIntents(ports, dispatch.id), 0);
  const requests = await ports.rows<{ count: number | string }>(
    'SELECT COUNT(*) AS count FROM booking_cancellation_requests WHERE reservation_id = ?',
    [value.reservation.id]
  );
  assert.equal(Number(requests[0]?.count ?? 0), 0);
  console.log(
    'cancelled reservation state fixture: passed (schema-valid direct state transition; no request or financial-finalization claim)'
  );
}

async function proveRetryableThenCancellation(
  ports: ConfirmationProofPorts
): Promise<void> {
  ports.markStage('confirmation-retryable-then-cancel');
  const value = await makeConfirmed(ports, 'confirmation-retryable-cancel');
  const dispatch = await dispatchByTopic(ports, value);
  let rejectedCalls = 0;
  const retryableMail: MailAdapter = {
    async send(request) {
      return ports.mailDelivery.send(request);
    },
    async sendTransactional() {
      rejectedCalls += 1;
      throw new TransactionalMailDeliveryError('retryable');
    }
  };
  assert.equal(await ports.workCommunicationJob(dispatch, retryableMail), true);
  assert.equal(
    rejectedCalls,
    1,
    'fake SMTP gives an explicit retryable rejection'
  );
  const afterReject = await refreshedDispatch(ports, dispatch.id);
  assert.equal(afterReject.dispatch_state, 'queued');
  assert.equal(afterReject.failure_code, 'retryable');
  assert.equal(afterReject.send_started_at, null);
  assert.equal(afterReject.send_attempt_id, null);
  await requestCancellation(ports, value);
  await ports.setSharedTime(new Date(ports.clock.now().getTime() + 2_000));
  const smtpBeforeRetry = ports.smtpCount();
  assert.equal(await ports.workCommunicationJob(dispatch), true);
  const afterCancellation = await refreshedDispatch(ports, dispatch.id);
  assert.equal(afterCancellation.dispatch_state, 'suppressed');
  assert.equal(afterCancellation.send_started_at, null);
  assert.equal(afterCancellation.send_attempt_id, null);
  assert.equal(await countSendIntents(ports, dispatch.id), 0);
  assert.equal(
    ports.smtpCount(),
    smtpBeforeRetry,
    'next retry after cancellation never calls SMTP'
  );
  console.log(
    'retryable rejection then cancellation: passed (1 explicit retryable result; next work suppressed; 0 send intents after rejection; SMTP unchanged on retry)'
  );
}

async function proveAcceptedCrmRepairAfterCancellation(
  ports: ConfirmationProofPorts
): Promise<void> {
  ports.markStage('confirmation-crm-repair-after-cancel');
  const value = await makeConfirmed(ports, 'confirmation-crm-repair');
  const dispatch = await dispatchByTopic(ports, value);
  ports.crmState.fails = true;
  const smtpBefore = ports.smtpCount();
  try {
    assert.equal(await ports.workCommunicationJob(dispatch), true);
    assert.equal(
      ports.smtpCount(),
      smtpBefore + 1,
      'initial provider acceptance calls fake SMTP once'
    );
    const accepted = await refreshedDispatch(ports, dispatch.id);
    assert.equal(accepted.dispatch_state, 'accepted');
    assert.ok(accepted.accepted_at instanceof Date);
    assert.equal(accepted.crm_recorded_at, null);
    await requestCancellation(ports, value);
    ports.crmState.fails = false;
    await ports.setSharedTime(new Date(ports.clock.now().getTime() + 2_000));
    const smtpAfterAcceptance = ports.smtpCount();
    assert.equal(await ports.workCommunicationJob(dispatch), true);
    const repaired = await refreshedDispatch(ports, dispatch.id);
    assert.equal(repaired.dispatch_state, 'accepted');
    assert.ok(repaired.crm_recorded_at instanceof Date);
    assert.equal(
      ports.smtpCount(),
      smtpAfterAcceptance,
      'accepted-but-unrecorded CRM repair never calls SMTP'
    );
  } finally {
    ports.crmState.fails = false;
  }
  console.log(
    'accepted SMTP / missing CRM repair after cancellation: passed (SMTP called once total; CRM repaired; no resend)'
  );
}

async function proveRecoveredSendingIsUncertain(
  ports: ConfirmationProofPorts
): Promise<void> {
  ports.markStage('confirmation-recovered-sending');
  const value = await makeConfirmed(ports, 'confirmation-recovered-sending');
  ports.markStage('confirmation-recovered-pair');
  const dispatch = await dispatchByTopic(ports, value);
  const job = await ports.claimJob(dispatch);
  const repository = await repo(ports);
  const initial = await repository.prepare(job, ports.clock.now());
  ports.markStage('confirmation-send-intent');
  assert.equal(initial.kind, 'send', 'first prepare writes the send intent');
  const sendAttemptId =
    initial.kind === 'send' ? initial.dispatch.sendAttemptId : null;
  assert.ok(sendAttemptId);
  await ports.rows(
    `UPDATE durable_outbox_jobs
        SET lease_expires_at = ?
      WHERE id = ? AND status = 'processing' AND lease_token = ?`,
    [new Date(ports.clock.now().getTime() - 1_000), job.id, job.leaseToken]
  );
  ports.markStage('confirmation-expired-lease');
  const recovered = await ports.claimJob(dispatch);
  ports.markStage('confirmation-reclaimed-job');
  assert.notEqual(
    recovered.leaseToken,
    job.leaseToken,
    'recovery receives a fresh lease token'
  );
  const terminal = await repository.prepare(recovered, ports.clock.now());
  ports.markStage('confirmation-uncertain-terminal');
  assert.deepEqual(
    terminal,
    { kind: 'terminal' },
    'recovered sending work remains terminal'
  );
  const current = await refreshedDispatch(ports, dispatch.id);
  assert.equal(current.dispatch_state, 'uncertain');
  assert.equal(current.failure_code, 'uncertain');
  assert.equal(current.send_attempt_id, sendAttemptId);
  assert.equal(await countSendIntents(ports, dispatch.id), 1);
  console.log(
    'recovered sending remains uncertain: passed (fresh lease; 1 original intent retained; no automatic resend)'
  );
}

async function proveCancellationWinsRace(
  ports: ConfirmationProofPorts
): Promise<void> {
  ports.markStage('confirmation-race-cancellation-first');
  const value = await makeConfirmed(ports, 'confirmation-race-cancel-first');
  const dispatch = await dispatchByTopic(ports, value);
  const job = await ports.claimJob(dispatch);
  const gate = transactionGate();
  const smtpBefore = ports.smtpCount();
  const preparationTrace: TransactionTrace = { attempts: 0, checkread1020: 0 };
  const gatedDatabase = instrumentTransaction(
    ports.parallelBookingDatabase,
    gate
  );
  const cancellationPromise = settle(
    requestCancellation(ports, value, gatedDatabase)
  );
  let preparationPromise:
    | Promise<
        Settled<
          Awaited<ReturnType<Awaited<ReturnType<typeof repo>>['prepare']>>
        >
      >
    | undefined;
  let preparationSettled = false;
  let evidence: CompetitionWitness | undefined;
  let waitFailure: unknown;
  try {
    await waitForGate(gate, 'cancellation transaction');
    const repository = await repo(
      ports,
      instrumentTransaction(
        ports.parallelBookingDatabase,
        undefined,
        preparationTrace
      )
    );
    preparationPromise = settle(repository.prepare(job, ports.clock.now()));
    void preparationPromise.then(() => {
      preparationSettled = true;
    });
    evidence = await waitForLockWait(
      ports,
      'request inserted before cancellation commit',
      value.fixture.resourceId
    );
    assert.equal(
      preparationSettled,
      false,
      'preparation cannot return while cancellation holds the resource'
    );
    assert.equal(
      await countSendIntents(ports, dispatch.id),
      0,
      'no committed send intent before cancellation gate release'
    );
  } catch (error) {
    waitFailure = error;
  } finally {
    gate.release();
  }
  const cancellationOutcome = await cancellationPromise;
  const preparationOutcome = preparationPromise
    ? await preparationPromise
    : undefined;
  if (preparationOutcome?.status === 'rejected')
    throw preparationOutcome.reason;
  if (cancellationOutcome.status === 'rejected')
    throw cancellationOutcome.reason;
  if (waitFailure !== undefined) throw waitFailure;
  assert.ok(evidence);
  assert.ok(preparationOutcome);
  const cancellation = cancellationOutcome.value;
  const prepared = preparationOutcome.value;
  assert.equal(cancellation.ok, true);
  assert.deepEqual(
    prepared,
    { kind: 'complete' },
    'post-request prepare suppresses after cancellation commits'
  );
  const current = await refreshedDispatch(ports, dispatch.id);
  assert.equal(current.dispatch_state, 'suppressed');
  assert.equal(await countSendIntents(ports, dispatch.id), 0);
  assert.equal(ports.smtpCount(), smtpBefore, 'race does not reach SMTP');
  if (evidence.kind === 'processlist') {
    assert.equal(
      preparationTrace.checkread1020,
      1,
      'pending query raises ER_CHECKREAD 1020 once after release'
    );
    assert.ok(
      preparationTrace.attempts >= 2 && preparationTrace.attempts <= 3,
      'bounded whole-transaction retry'
    );
  }
  console.log(
    `race cancellation-before-commit: passed (witness=${evidence.kind} table=${evidence.table} binding=${evidence.resourceBinding} ${evidence.kind === 'catalog' ? `index=${evidence.index} requested=${evidence.requestedMode} blocking=${evidence.blockingMode}` : `query_class=${evidence.queryClass} writer_rows_locked=${evidence.writerRowsLocked} writer_rows_modified=${evidence.writerRowsModified}`}; attempts=${preparationTrace.attempts}; checkread1020=${preparationTrace.checkread1020}; prepare suppressed; 0 intents; SMTP unchanged)`
  );
}

async function provePreparationWinsRace(
  ports: ConfirmationProofPorts
): Promise<void> {
  ports.markStage('confirmation-race-prepare-first');
  const value = await makeConfirmed(ports, 'confirmation-race-prepare-first');
  const dispatch = await dispatchByTopic(ports, value);
  const job = await ports.claimJob(dispatch);
  const gate = transactionGate();
  const gatedDatabase = instrumentTransaction(
    ports.parallelBookingDatabase,
    gate
  );
  const repository = await repo(ports, gatedDatabase);
  const preparationPromise = settle(repository.prepare(job, ports.clock.now()));
  let cancellationPromise:
    | Promise<Settled<Awaited<ReturnType<typeof requestCancellation>>>>
    | undefined;
  let cancellationSettled = false;
  let evidence: CompetitionWitness | undefined;
  let waitFailure: unknown;
  try {
    await waitForGate(gate, 'prepare transaction');
    cancellationPromise = settle(
      requestCancellation(
        ports,
        value,
        instrumentTransaction(ports.parallelBookingDatabase)
      )
    );
    void cancellationPromise.then(() => {
      cancellationSettled = true;
    });
    evidence = await waitForLockWait(
      ports,
      'send intent written before prepare commit',
      value.fixture.resourceId
    );
    assert.equal(
      cancellationSettled,
      false,
      'cancellation cannot return while preparation holds the resource'
    );
    assert.equal(
      await countSendIntents(ports, dispatch.id),
      0,
      'send intent cannot commit before preparation gate release'
    );
  } catch (error) {
    waitFailure = error;
  } finally {
    gate.release();
  }
  const preparationOutcome = await preparationPromise;
  const cancellationOutcome = cancellationPromise
    ? await cancellationPromise
    : undefined;
  if (preparationOutcome.status === 'rejected') throw preparationOutcome.reason;
  if (cancellationOutcome?.status === 'rejected')
    throw cancellationOutcome.reason;
  if (waitFailure !== undefined) throw waitFailure;
  assert.ok(evidence);
  assert.ok(cancellationOutcome);
  const prepared = preparationOutcome.value;
  const cancellation = cancellationOutcome.value;
  assert.equal(
    prepared.kind,
    'send',
    'prepare holding the lock creates one valid intent'
  );
  assert.equal(cancellation.ok, true, 'cancellation commits after preparation');
  const firstIntent =
    prepared.kind === 'send' ? prepared.dispatch.sendAttemptId : null;
  assert.equal(firstIntent, job.leaseToken);
  const afterFirst = await refreshedDispatch(ports, dispatch.id);
  assert.equal(afterFirst.dispatch_state, 'sending');
  assert.equal(await countSendIntents(ports, dispatch.id), 1);
  const replay = await repository.prepare(job, ports.clock.now());
  assert.deepEqual(
    replay,
    { kind: 'terminal' },
    'replay cannot create another intent'
  );
  const afterReplay = await refreshedDispatch(ports, dispatch.id);
  assert.equal(afterReplay.dispatch_state, 'uncertain');
  assert.equal(afterReplay.send_attempt_id, firstIntent);
  assert.equal(await countSendIntents(ports, dispatch.id), 1);
  console.log(
    `race prepare-before-cancellation-commit: passed (witness=${evidence.kind} table=${evidence.table} binding=${evidence.resourceBinding} ${evidence.kind === 'catalog' ? `index=${evidence.index} requested=${evidence.requestedMode} blocking=${evidence.blockingMode}` : `query_class=${evidence.queryClass} writer_rows_locked=${evidence.writerRowsLocked} writer_rows_modified=${evidence.writerRowsModified}`}; prepare committed one valid intent; cancellation committed afterward; replay issued no second intent)`
  );
}

export async function verifyConfirmationCancellationProofs(
  ports: ConfirmationProofPorts
): Promise<void> {
  assert.ok(ports.bookingDatabase && ports.parallelBookingDatabase);
  assert.equal(
    ports.communication.internalRecipient.endsWith('@example.invalid'),
    true
  );
  await proveSuppressionAndReplay(ports);
  await proveEligibleLifecycleStates(ports);
  await proveCancelledStateFixture(ports);
  await proveRetryableThenCancellation(ports);
  await proveAcceptedCrmRepairAfterCancellation(ports);
  await proveRecoveredSendingIsUncertain(ports);
  await proveCancellationWinsRace(ports);
  await provePreparationWinsRace(ports);
  console.log(
    `confirmation cancellation native proof: passed (engine=${ports.engine})`
  );
}
