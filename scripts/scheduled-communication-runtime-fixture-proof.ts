import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import type { PaymentsDatabase } from '@carlinacms/module-payments/server/database';
import {
  createBookingGuestSnapshot,
  createBookingLegalReceiptSnapshot
} from '@carlinacms/module-booking/server/reservation-intake';
import { issueBookingPaymentCollectionSelection } from '@carlinacms/module-booking/server/payment-collection';
import type { BookingPaymentCommunicationPolicy } from '@carlinacms/module-booking/server/scheduled-communication-contracts';

export const hash = (value: string): string =>
  createHash('sha256').update(value, 'utf8').digest('hex');
export const uuid = (): string => randomUUID();
export const actor = {
  userId: 'scheduled-runtime-admin',
  ipAddress: '127.0.0.1',
  surface: 'admin' as const
};
export const systemActor = {
  systemActorId: 'scheduled-runtime-system',
  surface: 'system' as const
};
export const ids = { next: uuid };
export const evidenceProtector = Object.freeze({
  async protect(input: {
    readonly purpose: 'reservation-intake-prepare';
    readonly canonicalEvidence: string;
  }) {
    const digest = createHmac(
      'sha256',
      'scheduled-runtime-fixture-key-at-least-32-bytes'
    )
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

export function requireOk<T extends { readonly ok: boolean }>(
  value: T,
  label: string
): asserts value is T & {
  readonly ok: true;
  readonly data: NonNullable<T extends { readonly data?: infer D } ? D : never>;
} {
  // Service failures may contain private details. The label is intentionally fixed.
  assert.equal(value.ok, true, label);
}

export interface FixtureContext {
  readonly bookingDatabase: BookingDatabase;
  readonly paymentsDatabase: PaymentsDatabase;
  readonly clock: { now(): Date };
  readonly communication: {
    readonly internalRecipient: string;
    readonly internalLocale: 'en';
    readonly messageIdDomain: string;
    readonly retentionDays: number;
  };
  readonly paymentPolicy: BookingPaymentCommunicationPolicy;
  readonly policyEnabled: { value: boolean };
}

export interface ScheduledFixture {
  readonly prefix: string;
  readonly resourceId: string;
  readonly intakeId: string;
  readonly partyId: string;
  readonly scheduleId: string;
  readonly paymentHoldId: string;
  readonly itemIds: readonly string[];
  readonly arrival: string;
}

/** Every case gets a separate resource so overlapping civil dates never collide. */
export async function createScheduledFixture(
  context: FixtureContext,
  prefix: string,
  options: {
    readonly method?: 'bank-transfer' | 'hosted-online';
    readonly arrivalDaysFromNow?: number;
    readonly timezone?: string;
    readonly bind?: boolean;
    readonly paymentHoldDurationSeconds?: number;
  } = {}
): Promise<{
  fixture: ScheduledFixture;
  payments: ReturnType<
    (typeof import('@carlinacms/module-booking/server/payment-repository'))['createBookingPaymentRepository']
  >;
}> {
  const {
    createBookingAdminService,
    createBookingPublicReservationResumeService
  } = await import('@carlinacms/module-booking/server/service');
  const { createBookingPaymentRepository } =
    await import('@carlinacms/module-booking/server/payment-repository');
  const { createPaymentsRepository } =
    await import('@carlinacms/module-payments/server/repository');
  const { createPaymentsService } =
    await import('@carlinacms/module-payments/server/service');
  const { createPaymentsObligationProvisioningProvider } =
    await import('@carlinacms/module-payments/server/obligation-provisioning');
  const admin = createBookingAdminService({
    database: context.bookingDatabase,
    clock: context.clock,
    idFactory: ids
  });
  const resource = await admin.createResource(
    {
      code: `scheduled-${prefix}`,
      label: `Scheduled ${prefix}`,
      timezone: options.timezone ?? 'Europe/Warsaw',
      currency: 'PLN'
    },
    `${prefix}-resource`,
    actor
  );
  requireOk(resource, `${prefix}: resource`);
  const resourceId = resource.data.id;
  const plan = await admin.createPricingPlanDraft(
    { resourceId, label: 'Scheduled pricing', currency: 'PLN' },
    `${prefix}-pricing`,
    actor
  );
  requireOk(plan, `${prefix}: pricing`);
  const rules = await admin.replacePricingPlanRules(
    {
      planId: plan.data.id,
      lockVersion: plan.data.version,
      rules: [{ kind: 'nightly-base', priority: 0, rateMinor: 10_000 }]
    },
    `${prefix}-pricing-rules`,
    actor
  );
  requireOk(rules, `${prefix}: pricing rules`);
  requireOk(
    await admin.publishPricingPlan(
      { planId: plan.data.id, lockVersion: rules.data.version },
      `${prefix}-pricing-publish`,
      actor
    ),
    `${prefix}: pricing publish`
  );
  const policy = await admin.createReservationPolicyDraft(
    {
      resourceId,
      label: 'Scheduled policy',
      deposit: { mode: 'fixed-minor', amountMinor: 2_000, dueWithinHours: 24 },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    },
    `${prefix}-policy`,
    actor
  );
  requireOk(policy, `${prefix}: policy`);
  requireOk(
    await admin.publishReservationPolicy(
      { policyId: policy.data.id, lockVersion: policy.data.lockVersion },
      `${prefix}-policy-publish`,
      actor
    ),
    `${prefix}: policy publish`
  );

  const date = new Date(
    context.clock.now().getTime() +
      (options.arrivalDaysFromNow ?? 3) * 86_400_000
  );
  const arrival = date.toISOString().slice(0, 10);
  const departure = new Date(date.getTime() + 2 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const token = { keyId: 'scheduled-runtime', hash: hash(`resume:${prefix}`) };
  const resume = createBookingPublicReservationResumeService({
    database: context.bookingDatabase,
    clock: context.clock,
    idFactory: ids,
    systemActor,
    pricingPaymentMode: 'deposit',
    publicHoldDurationSeconds: 900
  });
  const prepared = await resume.preparePublicReservationResume({
    resourceId,
    correlationId: `${prefix}-offer`,
    arrival,
    departure,
    adults: 2,
    children: 0,
    pets: 0,
    resumeToken: token,
    resumeLocale: 'en'
  });
  requireOk(prepared, `${prefix}: offer preparation`);
  const resolved = await resume.resolvePublicReservationResume(token, 'en');
  requireOk(resolved, `${prefix}: branded resume`);
  const carrier = resolved.data.carrier;
  const partyId = `party-${hash(prefix).slice(0, 20)}`;
  const occurredAt = context.clock.now().toISOString();
  const legal = createBookingLegalReceiptSnapshot({
    requirementCode: 'terms-and-conditions',
    receipt: {
      receiptId: `receipt-${hash(prefix).slice(0, 20)}`,
      subjectId: carrier.intakeId,
      partyId,
      documentCode: 'terms-and-conditions',
      versionLabel: '2026-10',
      locale: 'en',
      contentHash: hash(`terms:${prefix}`),
      kind: 'acknowledged',
      channel: 'system',
      requestId: `legal-${prefix}`,
      occurredAt,
      recordedAt: occurredAt,
      correlationId: `legal-${prefix}`
    }
  });
  const paymentsRepository = createPaymentsRepository({
    database: context.paymentsDatabase,
    idFactory: ids
  });
  const paymentsService = createPaymentsService({
    repository: paymentsRepository,
    clock: context.clock,
    idFactory: ids
  });
  const obligationProvisioning = createPaymentsObligationProvisioningProvider({
    service: paymentsService,
    systemActorId: systemActor.systemActorId
  });
  const payments = createBookingPaymentRepository(context.bookingDatabase, {
    nextId: uuid,
    obligationProvisioning,
    paymentCommunication: {
      communication: context.communication,
      resolvePolicy: async ({ collection }) => {
        assert.equal(
          collection.method,
          options.method ?? 'bank-transfer',
          `${prefix}: historical collection echo`
        );
        return context.policyEnabled.value ? context.paymentPolicy : null;
      }
    }
  });
  const details = await payments.preparePublicPaymentDetails({
    carrier,
    detailsCorrelationId: `${prefix}-details`,
    partyId,
    partyVersion: 1,
    guestSnapshot: createBookingGuestSnapshot({
      snapshotId: uuid(),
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
    }),
    legalReceipts: [legal]
  });
  assert.equal(details.kind, 'created', `${prefix}: public details`);
  const refreshed = await resume.resolvePublicReservationResume(token, 'en');
  requireOk(refreshed, `${prefix}: refreshed branded resume`);
  const selection = issueBookingPaymentCollectionSelection({
    method: options.method ?? 'bank-transfer',
    policyId: 'scheduled-runtime-collection',
    policyVersion: 1,
    policyHash: hash('scheduled-runtime-collection-v1'),
    paymentHoldDurationSeconds: options.paymentHoldDurationSeconds ?? 7 * 86_400
  });
  const schedule = await payments.preparePublicPaymentResume({
    carrier: refreshed.data.carrier,
    paymentCorrelationId: `${prefix}-payment`,
    collection: selection
  });
  assert.equal(schedule.kind, 'created', `${prefix}: schedule`);
  if (schedule.kind !== 'created')
    throw new Error(`${prefix}: schedule unavailable`);
  const fixture: ScheduledFixture = {
    prefix,
    resourceId,
    intakeId: carrier.intakeId,
    partyId,
    scheduleId: schedule.value.scheduleId,
    paymentHoldId: schedule.value.paymentHoldId,
    itemIds: schedule.value.items.map((item) => item.itemId),
    arrival
  };
  if (options.bind !== false) {
    for (const itemId of fixture.itemIds) {
      const outcome = await payments.provisionAndBindObligation(itemId);
      assert.equal(outcome.kind, 'bound', `${prefix}: bind`);
    }
  }
  return { fixture, payments };
}

export interface ScheduledPaymentProofPorts {
  readonly fixtureContext: () => FixtureContext;
  readonly dispatches: (
    fixture: ScheduledFixture
  ) => Promise<Record<string, unknown>[]>;
  readonly oneDispatch: (
    rows: Record<string, unknown>[],
    topic: string
  ) => Record<string, unknown>;
  readonly jobState: (
    dispatch: Record<string, unknown>
  ) => Promise<Record<string, unknown>>;
  readonly setSharedTime: (value: Date) => Promise<void>;
  readonly workOn: (
    dispatch: Record<string, unknown>,
    repository: ReturnType<
      (typeof import('@carlinacms/module-booking/server/payment-repository'))['createBookingPaymentRepository']
    >,
    claimNow?: () => Date
  ) => Promise<Record<string, unknown>>;
  readonly settlement: (
    fixture: ScheduledFixture,
    amountMinor: number,
    repository: ReturnType<
      (typeof import('@carlinacms/module-booking/server/payment-repository'))['createBookingPaymentRepository']
    >
  ) => Promise<void>;
  readonly rows: <T extends Record<string, unknown> = Record<string, unknown>>(
    statement: string,
    values?: readonly unknown[]
  ) => Promise<T[]>;
  readonly policyEnabled: { value: boolean };
  readonly smtpCount: () => number;
  readonly smtpHtmlCount: () => number;
  readonly crmCount: () => number;
  readonly markStage: (stage: string) => void;
}

export async function verifyScheduledPaymentProofs(
  ports: ScheduledPaymentProofPorts
): Promise<void> {
  ports.markStage('payment-first-bind');
  const firstBind = await createScheduledFixture(
    ports.fixtureContext(),
    'first-bind',
    {
      paymentHoldDurationSeconds: 2 * 86_400,
      bind: false
    }
  );
  assert.equal(
    (
      await firstBind.payments.provisionAndBindObligation(
        firstBind.fixture.itemIds[0]!
      )
    ).kind,
    'bound',
    'first-bind: required bind'
  );
  const firstGuest = ports.oneDispatch(
    await ports.dispatches(firstBind.fixture),
    'payment-reminder'
  );
  assert.equal(
    (await ports.dispatches(firstBind.fixture)).length,
    2,
    'first required bind creates exactly two notices'
  );
  const firstInitialDue = (firstGuest.available_at as Date).getTime();
  const firstAttempt = await ports.workOn(firstGuest, firstBind.payments);
  assert.equal(
    firstAttempt.status,
    'queued',
    'first bind must retry while balance is still pending'
  );
  assert.equal(
    (await ports.dispatches(firstBind.fixture)).find(
      (row) => row.id === firstGuest.id
    )?.send_started_at,
    null,
    'first bind writes no send intent'
  );
  assert.equal(
    (
      await firstBind.payments.provisionAndBindObligation(
        firstBind.fixture.itemIds[1]!
      )
    ).kind,
    'bound',
    'first-bind: balance bind'
  );
  assert.equal(
    (await ports.dispatches(firstBind.fixture)).length,
    2,
    'balance bind adds no notice'
  );
  for (const itemId of firstBind.fixture.itemIds)
    assert.equal(
      (await firstBind.payments.provisionAndBindObligation(itemId)).kind,
      'replayed',
      'binding replay'
    );
  assert.equal(
    (await ports.dispatches(firstBind.fixture)).length,
    2,
    'binding replay adds no notice'
  );
  await ports.setSharedTime(
    new Date(
      Math.ceil((firstAttempt.available_at as Date).getTime() / 1_000) * 1_000 +
        1_000
    )
  );
  assert.equal(
    (await ports.workOn(firstGuest, firstBind.payments)).status,
    'completed',
    'first bind retry sends after balance bind'
  );
  assert.equal(
    (await ports.dispatches(firstBind.fixture)).find(
      (row) => row.id === firstGuest.id
    )?.available_at instanceof Date,
    true
  );
  assert.equal(
    (
      ports.oneDispatch(
        await ports.dispatches(firstBind.fixture),
        'payment-reminder'
      ).available_at as Date
    ).getTime(),
    firstInitialDue,
    'first bind retains initial dispatch due'
  );
  ports.markStage('payment-binding');
  const normal = await createScheduledFixture(ports.fixtureContext(), 'normal');
  const paymentRows = await ports.dispatches(normal.fixture);
  assert.equal(paymentRows.length, 2, 'first bind creates two notices');
  assert.deepEqual(
    paymentRows.map((row) => row.topic),
    ['payment-overdue-internal-notification', 'payment-reminder']
  );
  for (const row of paymentRows) {
    assert.equal(Number(row.template_version), 3);
    assert.equal(row.basis, 'payment');
    assert.equal(
      row.source_hash,
      (
        await ports.rows<{ snapshot_hash: string }>(
          'SELECT snapshot_hash FROM booking_payment_schedules WHERE id = ?',
          [normal.fixture.scheduleId]
        )
      )[0]?.snapshot_hash
    );
  }
  assert.equal(
    (
      await normal.payments.provisionAndBindObligation(
        normal.fixture.itemIds[0]!
      )
    ).kind,
    'replayed'
  );
  assert.equal(
    (await ports.dispatches(normal.fixture)).length,
    2,
    'binding replay adds none'
  );
  ports.markStage('payment-disabled-hosted');
  ports.policyEnabled.value = false;
  const disabled = await createScheduledFixture(
    ports.fixtureContext(),
    'disabled'
  );
  assert.equal(
    (await ports.dispatches(disabled.fixture)).length,
    0,
    'disabled policy adds none'
  );
  ports.policyEnabled.value = true;
  const hosted = await createScheduledFixture(
    ports.fixtureContext(),
    'hosted',
    {
      method: 'hosted-online'
    }
  );
  assert.equal(
    (await ports.dispatches(hosted.fixture)).length,
    0,
    'hosted collection adds none'
  );
  ports.markStage('payment-guest-delivery');
  const guest = ports.oneDispatch(paymentRows, 'payment-reminder');
  const guestDue = new Date((guest.available_at as Date).getTime() + 1_000);
  await ports.setSharedTime(guestDue);
  const beforeSmtp = ports.smtpCount(),
    beforeCrm = ports.crmCount();
  assert.equal(
    (await ports.workOn(guest, normal.payments)).status,
    'completed'
  );
  assert.equal(ports.smtpCount(), beforeSmtp + 1, 'guest SMTP once');
  assert.equal(ports.smtpHtmlCount(), ports.smtpCount(), 'guest text and HTML');
  assert.equal(ports.crmCount(), beforeCrm + 1, 'guest CRM once');
  assert.equal((await ports.jobState(guest)).status, 'completed');
  assert.equal(ports.smtpCount(), beforeSmtp + 1, 'guest replay does not send');
  // A process-ahead worker can claim while database time remains before due.
  ports.markStage('payment-owner-skew');
  const ownerEarly = await createScheduledFixture(
    ports.fixtureContext(),
    'owner-early'
  );
  const earlyRow = ports.oneDispatch(
    await ports.dispatches(ownerEarly.fixture),
    'payment-overdue-internal-notification'
  );
  const skewedTime = new Date(
    (earlyRow.available_at as Date).getTime() + 1_000
  );
  const skewedJob = await ports.workOn(
    earlyRow,
    ownerEarly.payments,
    () => skewedTime
  );
  assert.equal(skewedJob.status, 'queued', 'early owner remains retryable');
  assert.equal(
    (await ports.dispatches(ownerEarly.fixture)).find(
      (row) => row.id === earlyRow.id
    )?.send_started_at,
    null
  );
  await ports.setSharedTime(
    new Date((earlyRow.available_at as Date).getTime() + 2_000)
  );
  assert.ok(
    ((await ports.jobState(earlyRow)).available_at as Date).getTime() >
      (earlyRow.available_at as Date).getTime(),
    'retry due later than initial dispatch due'
  );
  assert.equal(
    (await ports.workOn(earlyRow, ownerEarly.payments)).status,
    'completed',
    'owner succeeds after database due'
  );
  console.log(
    'scheduled payment binding, disabled/hosted, guest delivery, owner skew: passed'
  );

  ports.markStage('payment-expiry');
  const expire = await createScheduledFixture(ports.fixtureContext(), 'expire');
  await ports.setSharedTime(
    new Date(
      (
        ports.oneDispatch(
          await ports.dispatches(expire.fixture),
          'payment-overdue-internal-notification'
        ).available_at as Date
      ).getTime() + 1_000
    )
  );
  assert.ok(
    (await expire.payments.materializeExpiredPaymentHolds(100)) >= 1,
    'real expiry materializer'
  );
  const expiredRows = await ports.dispatches(expire.fixture);
  assert.equal(
    (
      await ports.workOn(
        ports.oneDispatch(expiredRows, 'payment-reminder'),
        expire.payments
      )
    ).status,
    'completed'
  );
  assert.equal(
    (await ports.dispatches(expire.fixture)).find(
      (row) => row.topic === 'payment-reminder'
    )?.dispatch_state,
    'suppressed'
  );
  assert.equal(
    (
      await ports.workOn(
        ports.oneDispatch(expiredRows, 'payment-overdue-internal-notification'),
        expire.payments
      )
    ).status,
    'completed'
  );
  ports.markStage('payment-partial');
  const partial = await createScheduledFixture(
    ports.fixtureContext(),
    'partial'
  );
  await ports.settlement(partial.fixture, 1_000, partial.payments);
  const partialGuest = ports.oneDispatch(
    await ports.dispatches(partial.fixture),
    'payment-reminder'
  );
  await ports.setSharedTime(
    new Date((partialGuest.available_at as Date).getTime() + 1_000)
  );
  await ports.workOn(partialGuest, partial.payments);
  assert.equal(
    (await ports.dispatches(partial.fixture)).find(
      (row) => row.id === partialGuest.id
    )?.dispatch_state,
    'suppressed'
  );
  ports.markStage('payment-confirmed');
  const confirmed = await createScheduledFixture(
    ports.fixtureContext(),
    'confirmed'
  );
  await ports.settlement(confirmed.fixture, 2_000, confirmed.payments);
  const confirmedRows = (await ports.dispatches(confirmed.fixture)).sort(
    (left, right) =>
      (left.available_at as Date).getTime() -
      (right.available_at as Date).getTime()
  );
  for (const row of confirmedRows) {
    await ports.setSharedTime(
      new Date((row.available_at as Date).getTime() + 1_000)
    );
    await ports.workOn(row, confirmed.payments);
  }
  assert.equal(
    (await ports.dispatches(confirmed.fixture)).filter(
      (row) => row.dispatch_state === 'suppressed'
    ).length,
    2
  );
  console.log('scheduled expiry, partial and confirmation suppression: passed');
}
