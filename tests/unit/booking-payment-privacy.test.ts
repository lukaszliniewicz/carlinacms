import { describe, expect, it } from 'vitest';
import {
  canonicalizeBookingPrivacyRequest,
  isSafeBookingPaymentPrivacyExport,
  isSafeBookingPrivacyExportRecord
} from '@carlinacms/module-booking/server/privacy-contracts';
import { createBookingPrivacyRepository } from '@carlinacms/module-booking/server/privacy-repository';
import {
  bookingResources,
  bookingCommunicationDispatches,
  bookingPartyLegalHoldStates,
  bookingPrivacyActionBlockers,
  bookingPrivacyActions,
  bookingPaymentHolds,
  bookingPaymentReconciliationCases,
  bookingPaymentScheduleItems,
  bookingPaymentSchedules,
  bookingPaymentSettlementReceipts,
  bookingReservationGuestSnapshots,
  bookingReservationIntakes,
  bookingReservationLegalReceiptSnapshots,
  bookingReservationSpecialWishes
} from '@carlinacms/module-booking/server/db-schema';
import { durableOutboxJobs } from '@carlinacms/sveltekit/server/db/schema/core';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import { serializeBookingPaymentScheduleSnapshot } from '@carlinacms/module-booking/server/payment-schedule';
import type {
  DataSubjectIdentityResolution,
  DataSubjectRetentionAuditReferenceV2,
  DataSubjectExportRecord
} from '@carlinacms/core/data-subject-retention';

const identity: DataSubjectIdentityResolution = {
  requestedSubjectId: 'party-payment-1',
  canonicalSubjectId: 'party-payment-1',
  memberSubjectIds: ['party-payment-1'],
  familyCommitment: 'a'.repeat(64),
  canonicalState: 'restricted',
  canonicalVersion: 4,
  correlationId: 'booking-payment-privacy-correlation'
};

const audit: DataSubjectRetentionAuditReferenceV2 = {
  surface: 'admin',
  actorId: 'staff-payment-1',
  auditCorrelationId: 'booking-payment-privacy-audit'
};

function expectResourceBeforeIntake(locks: readonly unknown[]): void {
  const resourceLock = locks.indexOf(bookingResources);
  const intakeLock = locks.indexOf(bookingReservationIntakes);
  expect(resourceLock).toBeGreaterThanOrEqual(0);
  expect(intakeLock).toBeGreaterThan(resourceLock);
}

const metadataRecords: readonly DataSubjectExportRecord[] = [
  {
    recordType: 'booking.payment-hold',
    recordId: 'payment-hold-1',
    fields: {
      resourceId: 'resource-1',
      offerHoldId: 'offer-hold-1',
      quoteId: 'quote-1',
      quoteSnapshotHash: 'b'.repeat(64),
      arrival: '2026-09-01',
      departure: '2026-09-03',
      currency: 'PLN',
      state: 'active',
      expiresAt: '2026-08-28T11:00:00.000Z',
      lockVersion: 1,
      createdAt: '2026-08-28T10:30:00.000Z',
      updatedAt: '2026-08-28T10:30:00.000Z'
    }
  },
  {
    recordType: 'booking.payment-schedule',
    recordId: 'schedule-1',
    fields: {
      resourceId: 'resource-1',
      intakeId: 'intake-1',
      paymentHoldId: 'payment-hold-1',
      quoteId: 'quote-1',
      quoteSnapshotVersion: 'booking-quote-snapshot-v2',
      quoteSnapshotHash: 'b'.repeat(64),
      resourceVersion: 2,
      resourceTimezone: 'Europe/Warsaw',
      pricingPlanId: 'plan-1',
      pricingPlanVersion: 3,
      reservationPolicyId: 'policy-1',
      reservationPolicyVersion: 1,
      reservationPolicyHash: 'c'.repeat(64),
      currency: 'PLN',
      arrival: '2026-09-01',
      departure: '2026-09-03',
      scheduleMode: 'deposit',
      totalMinor: 100_000,
      rounding: 'half-up',
      snapshotVersion: 'booking-payment-schedule-v1',
      scheduleEvidenceHash: 'd'.repeat(64),
      state: 'collectable',
      lockVersion: 2,
      createdAt: '2026-08-28T10:30:00.000Z'
    }
  },
  {
    recordType: 'booking.payment-schedule-item',
    recordId: 'item-1',
    fields: {
      scheduleId: 'schedule-1',
      position: 0,
      ownerReference: 'booking:schedule-1:0',
      kind: 'deposit',
      obligationCreateRequestId: 'booking-obligation:schedule-1:0',
      obligationCreateRequestHash: 'e'.repeat(64),
      obligationId: 'obligation-1',
      dueKind: 'after-creation',
      dueOffsetHours: 24,
      amountMinor: 50_000,
      settledAmountMinor: 50_000,
      adjustedMinor: 0,
      requiredToConfirm: true,
      state: 'settled',
      lockVersion: 3,
      createdAt: '2026-08-28T10:30:00.000Z',
      provisioningStartedAt: '2026-08-28T10:30:30.000Z',
      boundAt: '2026-08-28T10:31:00.000Z',
      settledAt: '2026-08-28T10:40:00.000Z'
    }
  },
  {
    recordType: 'booking.payment-settlement-receipt',
    recordId: 'receipt-1',
    fields: {
      scheduleItemId: 'item-1',
      paymentHoldId: 'payment-hold-1',
      settlementId: 'settlement-1',
      obligationId: 'obligation-1',
      idempotencyKey: 'settlement-key-1',
      evidenceHash: 'f'.repeat(64),
      amountMinor: 50_000,
      currency: 'PLN',
      settledAt: '2026-08-28T10:40:00.000Z',
      outcome: 'confirmed',
      createdAt: '2026-08-28T10:40:00.000Z'
    }
  },
  {
    recordType: 'booking.payment-reconciliation-case',
    recordId: 'case-1',
    fields: {
      receiptId: 'receipt-1',
      scheduleId: 'schedule-1',
      paymentHoldId: 'payment-hold-1',
      caseCode: 'confirmation-unavailable',
      state: 'resolved',
      createdAt: '2026-08-28T10:40:00.000Z',
      closedAt: '2026-08-28T10:45:00.000Z'
    }
  }
];

describe('Booking payment privacy projection', () => {
  it.each(['booking-payment-schedule-v1', 'booking-payment-schedule-v2'])(
    'exports linked payment metadata for %s without relaxing its evidence guards',
    (snapshotVersion) => {
      const records = metadataRecords.map((record) =>
        record.recordType === 'booking.payment-schedule'
          ? { ...record, fields: { ...record.fields, snapshotVersion } }
          : record
      );
      expect(isSafeBookingPaymentPrivacyExport(records)).toBe(true);
      const drifted = records.map((record) =>
        record.recordType === 'booking.payment-schedule'
          ? {
              ...record,
              fields: { ...record.fields, quoteSnapshotHash: 'e'.repeat(64) }
            }
          : record
      );
      expect(isSafeBookingPaymentPrivacyExport(drifted)).toBe(false);
    }
  );

  it('rejects unrecognized payment-schedule versions', () => {
    const records = metadataRecords.map((record) =>
      record.recordType === 'booking.payment-schedule'
        ? {
            ...record,
            fields: {
              ...record.fields,
              snapshotVersion: 'booking-payment-schedule-v3'
            }
          }
        : record
    );
    expect(isSafeBookingPaymentPrivacyExport(records)).toBe(false);
  });

  it('exports payment preparation and settlement metadata before anonymization', () => {
    expect(metadataRecords).toHaveLength(5);
    expect(
      metadataRecords.every((record) =>
        isSafeBookingPrivacyExportRecord(record)
      )
    ).toBe(true);
    expect(metadataRecords.map((record) => record.recordType)).toEqual([
      'booking.payment-hold',
      'booking.payment-schedule',
      'booking.payment-schedule-item',
      'booking.payment-settlement-receipt',
      'booking.payment-reconciliation-case'
    ]);
  });

  it('keeps the same bounded payment projection while the intake is restricted', () => {
    const restricted = metadataRecords.map((record) => ({
      ...record,
      fields: { ...record.fields, intakePrivacyState: 'restricted' }
    }));
    // The privacy state is carried by the intake record, not copied into
    // payment evidence. This intentionally rejects an unregistered field.
    expect(
      restricted.some((record) => isSafeBookingPrivacyExportRecord(record))
    ).toBe(false);
    expect(
      metadataRecords.every((record) =>
        isSafeBookingPrivacyExportRecord(record)
      )
    ).toBe(true);
  });

  it('retains opaque financial and legal-reconciliation evidence after anonymization', () => {
    const anonymized = metadataRecords.map((record) => ({
      ...record,
      fields: Object.fromEntries(
        Object.entries(record.fields).filter(([key]) => key !== 'intakeId')
      )
    }));
    expect(
      anonymized.every((record) => isSafeBookingPrivacyExportRecord(record))
    ).toBe(true);
    const receipt = anonymized.find(
      (record) => record.recordType === 'booking.payment-settlement-receipt'
    );
    expect(receipt?.fields).toMatchObject({
      settlementId: 'settlement-1',
      obligationId: 'obligation-1',
      evidenceHash: 'f'.repeat(64),
      amountMinor: 50_000,
      currency: 'PLN',
      outcome: 'confirmed'
    });
    const reconciliation = anonymized.find(
      (record) => record.recordType === 'booking.payment-reconciliation-case'
    );
    expect(reconciliation?.fields).toMatchObject({
      caseCode: 'confirmation-unavailable',
      state: 'resolved'
    });
  });

  it('fails closed when payment evidence drifts across its immutable links', () => {
    const amountDrift = metadataRecords.map((record) =>
      record.recordType === 'booking.payment-schedule-item'
        ? { ...record, fields: { ...record.fields, amountMinor: 100_001 } }
        : record
    );
    expect(isSafeBookingPaymentPrivacyExport(amountDrift)).toBe(false);

    const caseDrift = metadataRecords.map((record) =>
      record.recordType === 'booking.payment-reconciliation-case'
        ? {
            ...record,
            fields: { ...record.fields, paymentHoldId: 'other-payment-hold' }
          }
        : record
    );
    expect(isSafeBookingPaymentPrivacyExport(caseDrift)).toBe(false);
  });

  it('retains reconciled overpayment evidence without invalidating privacy export', () => {
    const reconciledOverpayment: DataSubjectExportRecord = {
      recordType: 'booking.payment-settlement-receipt',
      recordId: 'receipt-reconciled-overpayment',
      fields: {
        scheduleItemId: 'item-1',
        paymentHoldId: 'payment-hold-1',
        settlementId: 'settlement-2',
        obligationId: 'obligation-1',
        idempotencyKey: 'settlement-key-2',
        evidenceHash: '1'.repeat(64),
        amountMinor: 60_000,
        currency: 'PLN',
        settledAt: '2026-08-28T10:41:00.000Z',
        outcome: 'reconciled',
        createdAt: '2026-08-28T10:41:00.000Z'
      }
    };
    expect(
      isSafeBookingPaymentPrivacyExport([
        ...metadataRecords,
        reconciledOverpayment
      ])
    ).toBe(true);
  });

  it('validates the provisioning fence and both expired-unprovisioned origins', () => {
    const item = metadataRecords.find(
      (record) => record.recordType === 'booking.payment-schedule-item'
    );
    if (!item) throw new Error('payment item fixture missing');
    const withItem = (
      changes: Record<string, DataSubjectExportRecord['fields'][string]>,
      remove: readonly string[] = [],
      includeSettlementEvidence = false
    ): DataSubjectExportRecord[] =>
      metadataRecords
        .filter(
          (record) =>
            includeSettlementEvidence ||
            (record.recordType !== 'booking.payment-settlement-receipt' &&
              record.recordType !== 'booking.payment-reconciliation-case')
        )
        .map((record) => {
          if (record !== item) return record;
          const fields: Record<
            string,
            DataSubjectExportRecord['fields'][string]
          > = {
            ...record.fields,
            ...changes
          };
          for (const key of remove) delete fields[key];
          return { ...record, fields };
        });

    expect(
      isSafeBookingPaymentPrivacyExport(
        withItem({ state: 'pending-binding', settledAmountMinor: 0 }, [
          'provisioningStartedAt',
          'obligationId',
          'boundAt',
          'settledAt'
        ])
      )
    ).toBe(true);
    expect(
      isSafeBookingPaymentPrivacyExport(
        withItem(
          {
            state: 'provisioning',
            settledAmountMinor: 0,
            provisioningStartedAt: '2026-08-28T10:30:30.000Z'
          },
          ['obligationId', 'boundAt', 'settledAt']
        )
      )
    ).toBe(true);
    expect(
      isSafeBookingPaymentPrivacyExport(
        withItem({ state: 'expired-unprovisioned', settledAmountMinor: 0 }, [
          'provisioningStartedAt',
          'obligationId',
          'boundAt',
          'settledAt'
        ])
      )
    ).toBe(true);
    expect(
      isSafeBookingPaymentPrivacyExport(
        withItem(
          {
            state: 'expired-unprovisioned',
            settledAmountMinor: 0,
            provisioningStartedAt: '2026-08-28T10:30:30.000Z'
          },
          ['obligationId', 'boundAt', 'settledAt']
        )
      )
    ).toBe(true);

    expect(
      isSafeBookingPaymentPrivacyExport(
        withItem(
          { state: 'bound', settledAmountMinor: 0 },
          ['provisioningStartedAt', 'settledAt'],
          true
        )
      )
    ).toBe(false);
    expect(
      isSafeBookingPaymentPrivacyExport(
        withItem(
          { state: 'pending-binding', settledAmountMinor: 0 },
          ['boundAt', 'settledAt', 'obligationId'],
          false
        )
      )
    ).toBe(false);
    expect(
      isSafeBookingPaymentPrivacyExport(
        withItem(
          { state: 'expired-unprovisioned', settledAmountMinor: 0 },
          ['provisioningStartedAt', 'boundAt', 'settledAt'],
          true
        )
      )
    ).toBe(false);
    expect(
      isSafeBookingPaymentPrivacyExport(
        withItem(
          {
            state: 'provisioning',
            settledAmountMinor: 1,
            provisioningStartedAt: '2026-08-28T10:30:30.000Z'
          },
          ['obligationId', 'boundAt', 'settledAt'],
          false
        )
      )
    ).toBe(false);
  });

  it('rejects PII, provider payloads, and card data in payment projections', () => {
    for (const forbidden of [
      'partyId',
      'email',
      'providerPayload',
      'cardNumber',
      'clientSecret'
    ]) {
      expect(
        isSafeBookingPrivacyExportRecord({
          recordType: 'booking.payment-settlement-receipt',
          recordId: 'receipt-unsafe',
          fields: { [forbidden]: 'must-not-cross-boundary' }
        })
      ).toBe(false);
    }
    expect(
      isSafeBookingPrivacyExportRecord({
        recordType: 'booking.payment-schedule',
        recordId: 'schedule-unsafe',
        fields: { snapshot: { email: 'guest@example.com' } }
      })
    ).toBe(false);
    expect(
      isSafeBookingPrivacyExportRecord({
        recordType: 'booking.payment-schedule',
        recordId: 'schedule-generic-hash',
        fields: { snapshotHash: 'd'.repeat(64) }
      })
    ).toBe(false);
    expect(
      isSafeBookingPrivacyExportRecord({
        recordType: 'booking.payment-schedule',
        recordId: 'schedule-safe-hash',
        fields: { scheduleEvidenceHash: 'd'.repeat(64) }
      })
    ).toBe(true);
  });

  it('domain-separates restriction, legal hold, and reviewed anonymization requests', () => {
    const restrict = canonicalizeBookingPrivacyRequest(
      'restrict',
      { identityResolution: identity, requestId: 'payment-restrict-1' },
      audit
    );
    const hold = canonicalizeBookingPrivacyRequest(
      'place-legal-hold',
      { identityResolution: identity, requestId: 'payment-hold-1' },
      audit,
      'booking-payment-review'
    );
    const anonymize = canonicalizeBookingPrivacyRequest(
      'anonymize',
      {
        identityResolution: identity,
        requestId: 'payment-anonymize-1',
        retainEvidence: true
      },
      audit
    );
    expect(new Set([restrict, hold, anonymize]).size).toBe(3);
    expect(anonymize).toContain('true');
  });

  it.each([
    ['reconciled', 'excess-settlement', true],
    ['reconciled', 'unknown-case', false],
    ['recorded', 'unknown-case', false]
  ] as const)(
    'validates %s/%s through the privacy repository path',
    async (outcome, caseCode, accepted) => {
      const state = paymentPrivacyRepositoryFixture(outcome, caseCode);
      const repository = createBookingPrivacyRepository({
        database: state.database,
        legalHoldReasonCode: 'booking-retention-review',
        clock: { now: () => new Date('2026-08-28T11:00:00.000Z') },
        idFactory: { next: () => 'privacy-action-1' }
      });
      const activeIdentity = { ...identity, canonicalState: 'active' as const };

      const exported = await repository.export(
        {
          identityResolution: activeIdentity,
          requestId: `payment-export-${outcome}`,
          maxRecords: 100,
          maxBytes: 1_000_000
        },
        audit
      );
      expect(exported.completed).toBe(accepted);
      if (accepted) expect(exported.records.length).toBeGreaterThan(0);
      else expect(exported.records).toEqual([]);

      const restricted = await repository.restrict(
        {
          identityResolution: activeIdentity,
          requestId: `payment-restrict-${outcome}`
        },
        audit
      );
      expect(restricted.completed).toBe(accepted);

      const anonymized = await repository.anonymize(
        {
          identityResolution: {
            ...identity,
            canonicalState: 'restricted' as const
          },
          requestId: `payment-anonymize-${outcome}`,
          retainEvidence: true,
          expectedCanonicalVersion: identity.canonicalVersion
        },
        audit
      );
      expect(anonymized.completed).toBe(accepted);
      if (!accepted) {
        expect(exported.records).toEqual([]);
        expect(exported.blockerCodes.length).toBeGreaterThan(0);
        expect(restricted.blockerCodes).toContain('conflict');
        expect(anonymized.blockerCodes).toContain('conflict');
      }
    }
  );

  it('keeps restriction pending behind a payment provisioning fence', async () => {
    const state = paymentPrivacyRepositoryFixture(
      'reconciled',
      'excess-settlement'
    );
    delete state.rows.receipt;
    delete state.rows.reconciliationCase;
    Object.assign(state.rows.item, {
      obligationId: null,
      settledAmountMinor: 0,
      adjustedMinor: 0,
      state: 'provisioning',
      provisioningStartedAt: new Date('2026-08-28T10:30:30.000Z'),
      boundAt: null,
      settledAt: null
    });
    const repository = createBookingPrivacyRepository({
      database: state.database,
      legalHoldReasonCode: 'booking-retention-review',
      clock: { now: () => new Date('2026-08-28T11:00:00.000Z') },
      idFactory: { next: () => 'privacy-action-provisioning' }
    });

    const restricted = await repository.restrict(
      {
        identityResolution: { ...identity, canonicalState: 'active' as const },
        requestId: 'payment-restrict-provisioning'
      },
      audit
    );

    expect(restricted).toMatchObject({
      completed: false,
      outcome: 'pending',
      blockerCodes: ['conflict']
    });
  });

  it('retries the same pending restriction request after provisioning clears', async () => {
    const state = paymentPrivacyRepositoryFixture(
      'reconciled',
      'excess-settlement'
    );
    delete state.rows.receipt;
    delete state.rows.reconciliationCase;
    Object.assign(state.rows.item, {
      obligationId: null,
      settledAmountMinor: 0,
      adjustedMinor: 0,
      state: 'provisioning',
      provisioningStartedAt: new Date('2026-08-28T10:30:30.000Z'),
      boundAt: null,
      settledAt: null
    });
    const repository = createBookingPrivacyRepository({
      database: state.database,
      legalHoldReasonCode: 'booking-retention-review',
      clock: { now: () => new Date('2026-08-28T11:00:00.000Z') },
      idFactory: { next: () => 'privacy-action-restrict-retry' }
    });
    const request = {
      identityResolution: { ...identity, canonicalState: 'active' as const },
      requestId: 'payment-restrict-retry'
    };

    await expect(repository.restrict(request, audit)).resolves.toMatchObject({
      completed: false,
      outcome: 'pending',
      blockerCodes: ['conflict']
    });
    expect(state.actions).toHaveLength(1);
    expect(state.blockers).toHaveLength(1);

    Object.assign(state.rows.item, { state: 'expired-unprovisioned' });
    await expect(repository.restrict(request, audit)).resolves.toMatchObject({
      completed: true,
      outcome: 'completed',
      blockerCodes: []
    });
    expectResourceBeforeIntake(state.locks);
    expect(state.rows.intake.privacyState).toBe('restricted');
    expect(state.actions).toHaveLength(1);
    expect(state.actions[0]?.outcome).toBe('completed');

    await expect(repository.restrict(request, audit)).resolves.toMatchObject({
      completed: true,
      outcome: 'completed',
      blockerCodes: []
    });
    await expect(
      repository.restrict(request, {
        ...audit,
        auditCorrelationId: 'booking-payment-privacy-audit-changed'
      })
    ).resolves.toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    await expect(
      repository.restrict(
        {
          ...request,
          identityResolution: {
            ...request.identityResolution,
            canonicalVersion: request.identityResolution.canonicalVersion + 1
          }
        },
        audit
      )
    ).resolves.toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    expect(state.actions).toHaveLength(1);
  });

  it('retries the same pending anonymization request after provisioning clears', async () => {
    const state = paymentPrivacyRepositoryFixture(
      'reconciled',
      'excess-settlement'
    );
    delete state.rows.receipt;
    delete state.rows.reconciliationCase;
    state.rows.intake.privacyState = 'restricted';
    Object.assign(state.rows.item, {
      obligationId: null,
      settledAmountMinor: 0,
      adjustedMinor: 0,
      state: 'provisioning',
      provisioningStartedAt: new Date('2026-08-28T10:30:30.000Z'),
      boundAt: null,
      settledAt: null
    });
    const repository = createBookingPrivacyRepository({
      database: state.database,
      legalHoldReasonCode: 'booking-retention-review',
      clock: { now: () => new Date('2026-08-28T11:00:00.000Z') },
      idFactory: { next: () => 'privacy-action-anonymize-retry' }
    });
    const request = {
      identityResolution: {
        ...identity,
        canonicalState: 'restricted' as const
      },
      requestId: 'payment-anonymize-retry',
      retainEvidence: true,
      expectedCanonicalVersion: identity.canonicalVersion
    };

    await expect(repository.anonymize(request, audit)).resolves.toMatchObject({
      completed: false,
      outcome: 'pending',
      blockerCodes: ['conflict']
    });
    expect(state.actions).toHaveLength(1);
    expect(state.blockers).toHaveLength(1);

    Object.assign(state.rows.item, { state: 'expired-unprovisioned' });
    await expect(repository.anonymize(request, audit)).resolves.toMatchObject({
      completed: true,
      outcome: 'completed',
      blockerCodes: []
    });
    expectResourceBeforeIntake(state.locks);
    expect(state.rows.intake.privacyState).toBe('anonymized');
    expect(state.actions).toHaveLength(1);
    expect(state.actions[0]?.outcome).toBe('completed');

    await expect(repository.anonymize(request, audit)).resolves.toMatchObject({
      completed: true,
      outcome: 'completed',
      blockerCodes: []
    });
    await expect(
      repository.anonymize(request, {
        ...audit,
        auditCorrelationId: 'booking-payment-privacy-audit-changed'
      })
    ).resolves.toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    await expect(
      repository.anonymize(
        {
          ...request,
          identityResolution: {
            ...request.identityResolution,
            canonicalVersion: request.identityResolution.canonicalVersion + 1
          },
          expectedCanonicalVersion: request.expectedCanonicalVersion + 1
        },
        audit
      )
    ).resolves.toMatchObject({
      completed: false,
      outcome: 'blocked',
      blockerCodes: ['conflict']
    });
    expect(state.actions).toHaveLength(1);
  });

  it('re-evaluates an existing communication-processing restriction pending action', async () => {
    const state = paymentPrivacyRepositoryFixture(
      'reconciled',
      'excess-settlement',
      { communicationState: 'processing' }
    );
    if (!state.rows.communication || !state.rows.durableJob)
      throw new Error('communication fixture missing');
    const repository = createBookingPrivacyRepository({
      database: state.database,
      legalHoldReasonCode: 'booking-retention-review',
      clock: { now: () => new Date('2026-08-28T11:00:00.000Z') },
      idFactory: { next: () => 'privacy-action-communication-retry' }
    });
    const request = {
      identityResolution: { ...identity, canonicalState: 'active' as const },
      requestId: 'payment-restrict-communication-retry'
    };

    await expect(repository.restrict(request, audit)).resolves.toMatchObject({
      completed: false,
      outcome: 'pending',
      blockerCodes: ['conflict']
    });
    state.rows.durableJob.status = 'completed';
    state.rows.durableJob.payload = null;
    state.rows.durableJob.payloadRedactedAt = new Date(
      '2026-08-28T10:50:00.000Z'
    );
    state.rows.durableJob.completedAt = new Date('2026-08-28T10:50:00.000Z');
    await expect(repository.restrict(request, audit)).resolves.toMatchObject({
      completed: true,
      outcome: 'completed',
      blockerCodes: []
    });
    expect(state.rows.intake.privacyState).toBe('restricted');
    expect(state.rows.communication.privacyState).toBe('restricted');
    expect(state.actions).toHaveLength(1);
    expect(state.actions[0]?.outcome).toBe('completed');
  });

  it('does not anonymize through an unexpected provisioning fence', async () => {
    const state = paymentPrivacyRepositoryFixture(
      'reconciled',
      'excess-settlement'
    );
    delete state.rows.receipt;
    delete state.rows.reconciliationCase;
    state.rows.intake.privacyState = 'restricted';
    Object.assign(state.rows.item, {
      obligationId: null,
      settledAmountMinor: 0,
      adjustedMinor: 0,
      state: 'provisioning',
      provisioningStartedAt: new Date('2026-08-28T10:30:30.000Z'),
      boundAt: null,
      settledAt: null
    });
    const repository = createBookingPrivacyRepository({
      database: state.database,
      legalHoldReasonCode: 'booking-retention-review',
      clock: { now: () => new Date('2026-08-28T11:00:00.000Z') },
      idFactory: { next: () => 'privacy-action-anonymize-provisioning' }
    });

    const anonymized = await repository.anonymize(
      {
        identityResolution: {
          ...identity,
          canonicalState: 'restricted' as const
        },
        requestId: 'payment-anonymize-provisioning',
        retainEvidence: true,
        expectedCanonicalVersion: identity.canonicalVersion
      },
      audit
    );

    expect(anonymized).toMatchObject({
      completed: false,
      outcome: 'pending',
      blockerCodes: ['conflict']
    });
  });
});

type PaymentPrivacyOutcome = 'reconciled' | 'recorded';

interface PaymentPrivacyFixtureOptions {
  readonly communicationState?: 'processing' | 'completed';
}

/** Query-shaped harness for the repository's locked export/mutation path. */
function paymentPrivacyRepositoryFixture(
  outcome: PaymentPrivacyOutcome,
  caseCode: string,
  options: PaymentPrivacyFixtureOptions = {}
) {
  const at = new Date('2026-08-28T10:30:00.000Z');
  const resource = { id: 'resource-1' };
  const scheduleId = '22222222-2222-4222-8222-222222222222';
  const paymentHoldId = '33333333-3333-4333-8333-333333333333';
  const itemId = '44444444-4444-4444-8444-444444444444';
  const scheduleSnapshot = {
    snapshotVersion: 'booking-payment-schedule-v1' as const,
    quoteId: 'quote-1',
    quoteSnapshotVersion: 'booking-quote-snapshot-v2' as const,
    quoteSnapshotHash: 'b'.repeat(64),
    resourceId: 'resource-1',
    resourceVersion: 1,
    resourceTimezone: 'Europe/Warsaw',
    pricingPlanId: 'plan-1',
    pricingPlanVersion: 1,
    reservationPolicyId: 'policy-1',
    reservationPolicyVersion: 1,
    reservationPolicyHash: 'c'.repeat(64),
    currency: 'PLN',
    arrival: '2026-09-01',
    departure: '2026-09-03',
    scheduleMode: 'full' as const,
    totalMinor: 50_000,
    rounding: 'half-up' as const,
    createdAt: at.toISOString(),
    items: [
      {
        kind: 'full' as const,
        amountMinor: 50_000,
        requiredToConfirm: true,
        due: { kind: 'immediate' as const }
      }
    ]
  };
  const serialized = serializeBookingPaymentScheduleSnapshot(scheduleSnapshot);
  const hold = {
    id: paymentHoldId,
    resourceId: 'resource-1',
    offerHoldId: 'offer-hold-1',
    quoteId: 'quote-1',
    quoteSnapshotHash: 'b'.repeat(64),
    arrival: '2026-09-01',
    departure: '2026-09-03',
    currency: 'PLN',
    state: 'active',
    expiresAt: new Date('2026-08-28T13:00:00.000Z'),
    releasedAt: null,
    confirmedAt: null,
    lockVersion: 1,
    createdAt: at,
    updatedAt: at
  };
  const schedule = {
    id: scheduleId,
    resourceId: 'resource-1',
    intakeId: 'intake-1',
    paymentHoldId,
    quoteId: 'quote-1',
    quoteSnapshotVersion: 'booking-quote-snapshot-v2',
    quoteSnapshotHash: 'b'.repeat(64),
    resourceVersion: 1,
    resourceTimezone: 'Europe/Warsaw',
    pricingPlanId: 'plan-1',
    pricingPlanVersion: 1,
    reservationPolicyId: 'policy-1',
    reservationPolicyVersion: 1,
    reservationPolicyHash: 'c'.repeat(64),
    currency: 'PLN',
    arrival: '2026-09-01',
    departure: '2026-09-03',
    scheduleMode: 'full',
    totalMinor: 50_000,
    rounding: 'half-up',
    snapshotVersion: 'booking-payment-schedule-v1',
    snapshotHash: serialized.hash,
    snapshot: scheduleSnapshot,
    state: 'collectable',
    lockVersion: 1,
    createdAt: at,
    closedAt: null
  };
  const item = {
    id: itemId,
    scheduleId,
    position: 0,
    ownerReference: `booking:${scheduleId}:0`,
    kind: 'full',
    obligationCreateRequestId: `booking-obligation:${scheduleId}:0`,
    obligationCreateRequestHash: 'a'.repeat(64),
    obligationId: 'obligation-1',
    dueKind: 'immediate',
    dueRule: null,
    dueAt: null,
    dueOffsetHours: null,
    dueTimezone: null,
    dueLocalDate: null,
    dueUtcOffsetSeconds: null,
    amountMinor: 50_000,
    settledAmountMinor: 50_000,
    adjustedMinor: 0,
    requiredToConfirm: true,
    state: 'settled',
    lockVersion: 2,
    createdAt: at,
    provisioningStartedAt: new Date('2026-08-28T10:30:30.000Z'),
    boundAt: new Date('2026-08-28T10:31:00.000Z'),
    settledAt: new Date('2026-08-28T10:40:00.000Z')
  };
  const receipt = {
    id: '55555555-5555-4555-8555-555555555555',
    scheduleItemId: itemId,
    paymentHoldId,
    settlementId: 'settlement-1',
    obligationId: 'obligation-1',
    idempotencyKey: 'settlement-key-1',
    evidenceHash: 'd'.repeat(64),
    amountMinor: 60_000,
    currency: 'PLN',
    settledAt: new Date('2026-08-28T10:40:00.000Z'),
    outcome,
    createdAt: new Date('2026-08-28T10:40:00.000Z')
  };
  const intake = {
    id: 'intake-1',
    resourceId: 'resource-1',
    holdId: 'offer-hold-1',
    paymentHoldId,
    quoteId: 'quote-1',
    quoteSnapshotHash: 'b'.repeat(64),
    arrival: '2026-09-01',
    departure: '2026-09-03',
    state: 'prepared',
    privacyState: 'active',
    partyId: 'party-payment-1',
    partyVersion: 1,
    snapshotVersion: 'booking-reservation-intake-v1',
    snapshotHash: 'e'.repeat(64),
    snapshot: { version: 1 },
    lockVersion: 1,
    createdAt: at,
    updatedAt: at,
    preparedAt: at,
    confirmedAt: null,
    anonymizedAt: null
  };
  const guest = {
    intakeId: 'intake-1',
    preferredLocale: 'pl-PL',
    givenName: 'Alicja',
    familyName: 'Guest',
    email: 'guest@example.com',
    phone: '+48123456789',
    streetAddress: 'ul. Testowa 1',
    postalCode: '00-001',
    locality: 'Warsaw',
    region: null,
    countryCode: 'PL'
  };
  const legal = {
    intakeId: 'intake-1',
    requirementCode: 'terms',
    documentCode: 'terms',
    versionLabel: '2026-08-01',
    locale: 'pl-PL',
    contentHash: 'f'.repeat(64),
    kind: 'acknowledged',
    channel: 'web',
    occurredAt: new Date('2026-08-28T10:20:30.000Z'),
    recordedAt: new Date('2026-08-28T10:20:31.000Z')
  };
  const reconciliationCase = {
    id: '66666666-6666-4666-8666-666666666666',
    receiptId: receipt.id,
    scheduleId,
    paymentHoldId,
    caseCode,
    state: 'resolved',
    createdAt: new Date('2026-08-28T10:40:00.000Z'),
    closedAt: new Date('2026-08-28T10:45:00.000Z')
  };
  const communication =
    options.communicationState === undefined
      ? undefined
      : {
          id: '77777777-7777-4777-8777-777777777777',
          reservationId: 'reservation-1',
          partyId: 'party-payment-1',
          outboxJobId: '88888888-8888-4888-8888-888888888888',
          dispatchState: 'queued',
          privacyState: 'active',
          privacyVersion: 1
        };
  const durableJob = communication
    ? {
        id: communication.outboxJobId,
        status: options.communicationState,
        payload:
          options.communicationState === 'processing'
            ? { recipient: 'guest@example.com' }
            : null,
        payloadRedactedAt:
          options.communicationState === 'processing' ? null : at,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
        deadLetteredAt: null,
        lastErrorCode: null,
        lastErrorDiagnostic: null,
        completedAt: options.communicationState === 'processing' ? null : at,
        inboxReceiptId: null,
        updatedAt: at
      }
    : undefined;
  const rows = {
    resource,
    hold,
    schedule,
    item,
    receipt,
    intake,
    guest,
    legal,
    reconciliationCase,
    communication,
    durableJob
  } as {
    resource: typeof resource;
    hold: typeof hold;
    schedule: typeof schedule;
    item: typeof item;
    receipt?: typeof receipt;
    intake: typeof intake;
    guest: typeof guest;
    legal: typeof legal;
    reconciliationCase?: typeof reconciliationCase;
    communication?: typeof communication;
    durableJob?: typeof durableJob;
  };
  const actions: Array<Record<string, unknown>> = [];
  const blockers: Array<Record<string, unknown>> = [];
  const locks: unknown[] = [];
  const query = (selection?: unknown) => {
    let table: unknown;
    let whereValue: string | undefined;
    const isReferenceProjection = selection !== undefined;
    const chain: Record<string, unknown> = {};
    chain.from = (value: unknown) => {
      table = value;
      return chain;
    };
    chain.innerJoin = () => chain;
    chain.where = (condition: unknown) => {
      const chunks = (
        condition as { queryChunks?: readonly unknown[] } | undefined
      )?.queryChunks;
      const parameter = chunks?.find(
        (chunk) =>
          (chunk as { constructor?: { name?: string } } | undefined)
            ?.constructor?.name === 'Param'
      ) as { value?: unknown } | undefined;
      whereValue =
        typeof parameter?.value === 'string' ? parameter.value : undefined;
      return chain;
    };
    chain.orderBy = () => chain;
    chain.limit = () => chain;
    chain.for = (mode?: string) => {
      if (mode === 'update') locks.push(table);
      return chain;
    };
    chain.then = (
      resolve: (value: unknown[]) => unknown,
      reject?: (reason: unknown) => unknown
    ) => {
      let result: unknown[] = [];
      if (table === bookingResources) result = [rows.resource];
      else if (table === bookingReservationIntakes) result = [rows.intake];
      else if (table === bookingPaymentHolds) result = [rows.hold];
      else if (table === bookingPaymentSchedules) result = [rows.schedule];
      else if (table === bookingPaymentScheduleItems) result = [rows.item];
      else if (table === bookingPaymentSettlementReceipts)
        result = rows.receipt ? [rows.receipt] : [];
      else if (table === bookingReservationGuestSnapshots)
        result = [rows.guest];
      else if (table === bookingReservationLegalReceiptSnapshots)
        result = [rows.legal];
      else if (table === bookingPaymentReconciliationCases)
        result = rows.reconciliationCase ? [rows.reconciliationCase] : [];
      else if (table === bookingCommunicationDispatches) {
        result = rows.communication
          ? isReferenceProjection
            ? [
                {
                  id: rows.communication.id,
                  outboxJobId: rows.communication.outboxJobId
                }
              ]
            : [rows.communication]
          : [];
      } else if (table === durableOutboxJobs)
        result = rows.durableJob ? [rows.durableJob] : [];
      else if (table === bookingPrivacyActions) {
        result = actions.filter((action) => action.requestId === whereValue);
      } else if (table === bookingPrivacyActionBlockers) {
        result = blockers.filter((blocker) => blocker.actionId === whereValue);
      } else if (
        table === bookingPartyLegalHoldStates ||
        table === bookingReservationSpecialWishes
      )
        result = [];
      return Promise.resolve(result).then(resolve, reject);
    };
    return chain;
  };
  const tx = {
    select: query,
    insert: (table: unknown) => ({
      values: (value: unknown) => {
        const inserted = Array.isArray(value) ? value : [value];
        if (table === bookingPrivacyActions)
          actions.push(...(inserted as Array<Record<string, unknown>>));
        if (table === bookingPrivacyActionBlockers)
          blockers.push(...(inserted as Array<Record<string, unknown>>));
        return Promise.resolve({ affectedRows: inserted.length });
      }
    }),
    update: (table: unknown) => {
      const chain: Record<string, unknown> = {};
      chain.set = (value: unknown) => {
        if (
          table === bookingReservationIntakes &&
          typeof value === 'object' &&
          value !== null
        ) {
          Object.assign(rows.intake, value);
        }
        if (
          table === bookingCommunicationDispatches &&
          typeof value === 'object' &&
          value !== null &&
          rows.communication
        ) {
          Object.assign(rows.communication, value);
        }
        if (
          table === durableOutboxJobs &&
          typeof value === 'object' &&
          value !== null &&
          rows.durableJob
        ) {
          Object.assign(rows.durableJob, value);
        }
        if (
          table === bookingPrivacyActions &&
          typeof value === 'object' &&
          value !== null
        ) {
          const pending = actions.find(
            (action) => action.outcome === 'pending'
          );
          if (pending) Object.assign(pending, value);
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
    transaction: async (callback: (value: typeof tx) => unknown) => callback(tx)
  } as unknown as BookingDatabase;
  return { database, rows, actions, blockers, locks };
}
