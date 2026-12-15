import assert from 'node:assert/strict';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import {
  actor,
  createScheduledFixture,
  hash,
  ids
} from './scheduled-communication-runtime-fixture-proof';
import {
  confirmedFixture,
  due,
  materialize,
  type ScheduledProofPorts
} from './scheduled-communication-runtime-delivery-proof';

type Row = Record<string, unknown>;

export async function verifyScheduledPrivacyProofs(
  ports: ScheduledProofPorts
): Promise<void> {
  const { rows, dispatches, oneDispatch, workOn, setSharedTime } = ports;
  ports.markStage('privacy-payment');
  const privacy = await createPrivacy(ports.bookingDatabase, ports.clock);
  const unpaid = await createScheduledFixture(
    ports.fixtureContext(),
    'privacy-unpaid'
  );
  const identity = identityFor(unpaid.fixture.partyId, 'privacy-unpaid');
  const audit = {
    surface: 'admin' as const,
    actorId: actor.userId,
    auditCorrelationId: 'scheduled-privacy-audit'
  };
  const inspection = await privacy.inspect({ identityResolution: identity });
  assert.equal(inspection.participantId, 'booking');
  const privateExport = await privacy.export(
    {
      identityResolution: identity,
      requestId: 'scheduled-private-export',
      maxRecords: 500,
      maxBytes: 1_000_000
    },
    audit
  );
  assert.equal(privateExport.completed, true);
  const exportedDispatches = privateExport.records.filter(
    (record) => record.recordType === 'booking.communication-dispatch'
  );
  assert.equal(
    exportedDispatches.length,
    2,
    'privacy discovers both payment notices'
  );
  assert.ok(
    JSON.stringify(privateExport.records).includes('Synthetic transfer only'),
    'bounded private export contains scheduled body'
  );
  const auditPayloads = await rows<{ payload: string | object }>(
    'SELECT payload FROM audit_events'
  );
  assert.equal(
    JSON.stringify(auditPayloads).includes('Synthetic transfer only'),
    false,
    'audit omits private scheduled body'
  );
  const unpaidRows = await dispatches(unpaid.fixture);
  assert.equal(unpaidRows.length, 2);
  // Native claim leaves the job processing, demonstrating the privacy fence.
  const unpaidGuest = oneDispatch(unpaidRows, 'payment-reminder');
  await setSharedTime(due(unpaidGuest));
  const claimed = await ports.claimOn(unpaidGuest, unpaid.payments);
  assert.ok(claimed);
  assert.equal(claimed.id, unpaidGuest.outbox_job_id);
  const pending = await privacy.restrict(
    { identityResolution: identity, requestId: 'scheduled-privacy-processing' },
    audit
  );
  assert.equal(pending.outcome, 'pending', 'processing job fences privacy');
  await setSharedTime(new Date(ports.clock.now().getTime() + 121_000));
  const beforeReclaimedSend = ports.smtpCount();
  assert.equal(
    (await workOn(unpaidGuest, unpaid.payments)).status,
    'completed'
  );
  assert.equal(ports.smtpCount(), beforeReclaimedSend + 1);
  const restricted = await privacy.restrict(
    {
      identityResolution: identity,
      requestId: 'scheduled-privacy-processing'
    },
    audit
  );
  assert.equal(restricted.completed, true);
  assert.equal(
    (await dispatches(unpaid.fixture)).filter(
      (row) => row.privacy_state === 'restricted'
    ).length,
    2
  );
  const anonymizedIdentity = {
    ...identity,
    canonicalState: 'restricted' as const
  };
  const anonymized = await privacy.anonymize(
    {
      identityResolution: anonymizedIdentity,
      requestId: 'scheduled-privacy-anonymize',
      retainEvidence: true
    },
    audit
  );
  assert.equal(anonymized.completed, true);
  for (const row of await dispatches(unpaid.fixture)) {
    assert.equal(row.privacy_state, 'anonymized');
    assert.equal(row.rendered_text, null);
    const [terminalJob] = await ports.rows<Row>(
      'SELECT status, payload, payload_redacted_at FROM durable_outbox_jobs WHERE id = ?',
      [row.outbox_job_id]
    );
    assert.equal(terminalJob?.status, 'completed');
    assert.equal(terminalJob?.payload, null);
    assert.ok(terminalJob?.payload_redacted_at);
  }
  ports.markStage('privacy-suppressed');
  const suppressed = await createScheduledFixture(
    ports.fixtureContext(),
    'privacy-suppressed'
  );
  const suppressedRowsBefore = await dispatches(suppressed.fixture);
  assert.equal(suppressedRowsBefore.length, 2);
  const suppressedGuest = oneDispatch(suppressedRowsBefore, 'payment-reminder');
  const suppressedOwner = oneDispatch(
    suppressedRowsBefore,
    'payment-overdue-internal-notification'
  );
  const beforeSuppressedSmtp = ports.smtpCount();
  ports.policyEnabled.value = false;
  await setSharedTime(due(suppressedGuest));
  assert.equal(
    (await workOn(suppressedGuest, suppressed.payments)).status,
    'completed'
  );
  assert.equal(ports.smtpCount(), beforeSuppressedSmtp);
  const suppressedGuestAfter = oneDispatch(
    await dispatches(suppressed.fixture),
    'payment-reminder'
  );
  assert.equal(suppressedGuestAfter.dispatch_state, 'suppressed');
  assert.equal(suppressedGuestAfter.send_started_at, null);
  assert.equal(suppressedGuestAfter.privacy_state, 'active');
  ports.policyEnabled.value = true;
  const suppressedIdentity = identityFor(
    suppressed.fixture.partyId,
    'privacy-suppressed'
  );
  const suppressedRestricted = await privacy.restrict(
    {
      identityResolution: suppressedIdentity,
      requestId: 'scheduled-suppressed-restrict'
    },
    audit
  );
  assert.equal(suppressedRestricted.completed, true);
  const suppressedAnonymized = await privacy.anonymize(
    {
      identityResolution: {
        ...suppressedIdentity,
        canonicalState: 'restricted'
      },
      requestId: 'scheduled-suppressed-anonymize',
      retainEvidence: true
    },
    audit
  );
  assert.equal(suppressedAnonymized.completed, true);
  const suppressedRows = await dispatches(suppressed.fixture);
  assert.equal(suppressedRows.length, 2);
  for (const row of suppressedRows) {
    assert.equal(row.privacy_state, 'anonymized');
    assert.equal(row.recipient, null);
    assert.equal(row.rendered_subject, null);
    assert.equal(row.rendered_text, null);
  }
  const [suppressedOwnerJob] = await rows<Row>(
    'SELECT status, payload, payload_redacted_at FROM durable_outbox_jobs WHERE id = ?',
    [suppressedOwner.outbox_job_id]
  );
  assert.equal(suppressedOwnerJob?.status, 'completed');
  assert.equal(suppressedOwnerJob?.payload, null);
  assert.ok(suppressedOwnerJob?.payload_redacted_at);
  ports.markStage('privacy-pin');
  const pin = await confirmedFixture(ports, 'privacy-pin', 1);
  assert.equal((await materialize(ports)).created, 1);
  const pinRow = oneDispatch(
    await dispatches(pin.fixture),
    'arrival-instructions'
  );
  assert.ok(
    String(pinRow.rendered_text).includes(ports.arrivalPolicy.keySafePin!)
  );
  const pinIdentity = identityFor(pin.fixture.partyId, 'privacy-pin');
  const pinRestricted = await privacy.restrict(
    { identityResolution: pinIdentity, requestId: 'scheduled-pin-restrict' },
    audit
  );
  assert.equal(pinRestricted.completed, true, 'PIN fixture restriction');
  const pinAnonymized = await privacy.anonymize(
    {
      identityResolution: { ...pinIdentity, canonicalState: 'restricted' },
      requestId: 'scheduled-pin-anonymize',
      retainEvidence: true
    },
    audit
  );
  assert.equal(pinAnonymized.completed, true, 'PIN fixture anonymization');
  const redactedPin = oneDispatch(
    await dispatches(pin.fixture),
    'arrival-instructions'
  );
  assert.equal(redactedPin.rendered_text, null, 'PIN body redacted');
  assert.equal(redactedPin.privacy_state, 'anonymized');
  console.log(
    'scheduled privacy export, processing fence and redaction: passed'
  );
}

function createPrivacy(database: BookingDatabase, clock: { now(): Date }) {
  return import('@carlinacms/module-booking/server/privacy-participant').then(
    ({ createBookingPrivacyParticipant }) =>
      createBookingPrivacyParticipant({
        database,
        legalHoldReasonCode: 'scheduled-retention-review',
        clock,
        idFactory: ids
      })
  );
}
function identityFor(partyId: string, suffix: string) {
  return {
    requestedSubjectId: partyId,
    canonicalSubjectId: partyId,
    memberSubjectIds: [partyId],
    familyCommitment: hash(`scheduled-family:${partyId}`),
    canonicalState: 'active' as const,
    canonicalVersion: 1,
    correlationId: suffix
  };
}
