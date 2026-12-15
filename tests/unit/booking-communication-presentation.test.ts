import { describe, expect, it, vi } from 'vitest';
import {
  createBookingCommunicationTemplate,
  getBookingCommunicationTemplate,
  normalizeBookingCommunicationDispatchConfiguration,
  planBookingCommunicationDispatches,
  planBookingCancellationCommunicationDispatches,
  renderBookingCommunication,
  resolveBookingCommunicationPresentationTemplate,
  createDeliveryRepository,
  createBookingCommunicationDeliveryHandler,
  type BookingCommunicationPresentationFactory,
  type PlanBookingCommunicationDispatchesInput,
  type BookingCommunicationTemplate,
  type BookingCommunicationDeliveryAdapter
} from '@carlinacms/module-booking/server/communication';
import { bookingCommunicationDispatches } from '@carlinacms/module-booking/server/db-schema';
import type { BookingDatabase } from '@carlinacms/module-booking/server/database';
import {
  durablePayloadHash,
  type DurableOutboxJob
} from '@carlinacms/sveltekit/server/durable-work';

const NOW = new Date('2026-10-13T12:00:00.000Z');
const input: PlanBookingCommunicationDispatchesInput = {
  reservationId: 'machine-reservation',
  partyId: 'machine-party',
  guest: {
    snapshotVersion: 'booking-guest-snapshot-v1',
    snapshotId: 'machine-guest',
    partyId: 'machine-party',
    partyVersion: 1,
    preferredLocale: 'en',
    givenName: 'machine-given',
    familyName: 'machine-family',
    email: 'machine@example.com',
    phone: '+48123456789',
    address: {
      streetAddress: 'machine-street',
      postalCode: 'machine-postcode',
      locality: 'machine-locality',
      countryCode: 'PL'
    }
  },
  arrival: '2026-11-01',
  departure: '2026-11-02',
  resourceName: 'machine-resource',
  guestCount: 1,
  now: NOW,
  dispatchIds: [
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222'
  ],
  configuration: normalizeBookingCommunicationDispatchConfiguration({
    internalRecipient: 'internal@example.com',
    internalLocale: 'en',
    messageIdDomain: 'machine.example.com',
    retentionDays: 30
  })!
};
const guestVariables = {
  arrivalDate: input.arrival,
  departureDate: input.departure,
  guestCount: '1',
  guestName: 'machine-given machine-family',
  reservationReference: input.reservationId,
  resourceName: input.resourceName
};

function template(overrides: Partial<BookingCommunicationTemplate> = {}) {
  return createBookingCommunicationTemplate({
    templateId: 'machine.confirmation',
    templateVersion: 2,
    topic: 'reservation-confirmation',
    recipientKind: 'guest',
    locale: 'en',
    variables: [...Object.keys(guestVariables), 'machineAmount'],
    subjectTemplate: 'machine {{machineAmount}}',
    textTemplate:
      Object.keys(guestVariables)
        .map((key) => `{{${key}}}`)
        .join(' ') + ' {{machineAmount}}',
    ...overrides
  });
}
function presentation(
  source = template()
): BookingCommunicationPresentationFactory {
  return ({ recipientKind }) =>
    recipientKind === 'guest'
      ? { template: source, additionalVariables: { machineAmount: '200' } }
      : undefined;
}
function metadata(source: BookingCommunicationTemplate) {
  return {
    templateId: source.templateId,
    templateVersion: source.templateVersion,
    topic: source.topic,
    recipientKind: source.recipientKind,
    locale: source.locale,
    templateHash: source.templateHash
  };
}

function deliveryFixture(source = template()) {
  const plan = planBookingCommunicationDispatches({
    ...input,
    presentation: presentation(source)
  })[0];
  const job = {
    id: 'machine-job',
    owner: 'carlinacms.booking',
    topic: plan.topic,
    payload: plan.payload,
    payloadClassification: 'personal',
    payloadHash: durablePayloadHash(plan.payload),
    deduplicationKey: plan.deduplicationKey,
    correlationId: plan.correlationId,
    status: 'processing',
    attempts: 1,
    maxAttempts: 8,
    availableAt: NOW,
    retentionExpiresAt: plan.retentionExpiresAt,
    payloadRedactedAt: null,
    leaseOwner: 'machine-worker',
    leaseToken: '33333333-3333-4333-8333-333333333333',
    leaseExpiresAt: new Date(NOW.getTime() + 600_000),
    completedAt: null,
    deadLetteredAt: null,
    lastErrorCode: null,
    lastErrorDiagnostic: null,
    inboxReceiptId: null,
    createdAt: NOW,
    updatedAt: NOW
  } satisfies DurableOutboxJob;
  const row = {
    ...plan,
    outboxJobId: job.id,
    dispatchState: 'queued',
    privacyState: 'active',
    privacyVersion: 1,
    sendStartedAt: null,
    sendAttemptId: null,
    acceptedAt: null,
    crmRecordedAt: null,
    payloadRedactedAt: null,
    createdAt: NOW,
    failureCode: null
  };
  const writes: unknown[] = [];
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({ limit: () => ({ for: async () => reads.shift() }) })
      })
    }),
    update: () => ({
      set: (values: unknown) => ({
        where: async () => {
          writes.push(values);
          return { affectedRows: 1 };
        }
      })
    })
  };
  const reads = [[job], [row]];
  const database = {
    transaction: async (callback: (transaction: typeof tx) => unknown) =>
      callback(tx)
  } as unknown as BookingDatabase;
  const adapter: BookingCommunicationDeliveryAdapter = {
    owner: job.owner,
    contractVersion: plan.payload.contractVersion,
    topics: [plan.topic],
    table: bookingCommunicationDispatches,
    recipientKind: () => 'guest',
    validateRow: () => true
  };
  return { plan, job, row, writes, database, adapter };
}

describe('trusted communication presentation hooks', () => {
  it('preserves default snapshots and hashes with an absent or undefined override', () => {
    const plans = planBookingCommunicationDispatches(input);
    expect(
      planBookingCommunicationDispatches({
        ...input,
        presentation: () => undefined
      })
    ).toEqual(plans);
    const rendered = renderBookingCommunication(
      getBookingCommunicationTemplate(
        'reservation-confirmation',
        'en',
        'guest'
      ),
      guestVariables
    );
    expect(plans[0]).toMatchObject({
      renderedSubject: rendered.subject,
      renderedText: rendered.text,
      renderedHash: rendered.renderedHash,
      templateHash: rendered.metadata.templateHash
    });
    const factory = vi.fn(() => {
      throw new Error('outside packet');
    });
    expect(
      planBookingCancellationCommunicationDispatches({
        ...input,
        presentation: factory
      })
    ).toEqual(planBookingCancellationCommunicationDispatches(input));
    expect(factory).not.toHaveBeenCalled();
  });
  it('renders declared machine variables and never serializes hook inputs into the outbox payload', () => {
    const plans = planBookingCommunicationDispatches({
      ...input,
      presentation: presentation()
    });
    expect(plans[0]).toMatchObject({
      templateId: 'machine.confirmation',
      templateVersion: 2,
      renderedSubject: 'machine 200'
    });
    expect(plans[0].payload).toEqual({
      contractVersion: 'booking-communication-dispatch-v1',
      dispatchId: plans[0].id
    });
    expect(plans[1]).toEqual(planBookingCommunicationDispatches(input)[1]);
  });
  it('rejects every base-variable overwrite and missing base declarations', () => {
    for (const key of Object.keys(guestVariables))
      expect(() =>
        planBookingCommunicationDispatches({
          ...input,
          presentation: ({ recipientKind }) =>
            recipientKind === 'guest'
              ? {
                  template: template(),
                  additionalVariables: {
                    machineAmount: '200',
                    [key]: 'replacement'
                  }
                }
              : undefined
        })
      ).toThrow(/base variables/u);
    const missingBase = createBookingCommunicationTemplate({
      templateId: 'machine.incomplete',
      templateVersion: 1,
      topic: 'reservation-confirmation',
      recipientKind: 'guest',
      locale: 'en',
      variables: ['machineAmount'],
      subjectTemplate: '{{machineAmount}}',
      textTemplate: '{{machineAmount}}'
    });
    expect(() =>
      planBookingCommunicationDispatches({
        ...input,
        presentation: presentation(missingBase)
      })
    ).toThrow();
  });
  it.each([
    { topic: 'payment-reminder' },
    { locale: 'pl' },
    { recipientKind: 'internal', topic: 'reservation-internal-notification' }
  ] as const)('rejects wrong requested metadata %j', (override) => {
    expect(() =>
      planBookingCommunicationDispatches({
        ...input,
        presentation: presentation(template(override))
      })
    ).toThrow(/metadata mismatch/u);
  });
  it('restores only the exact custom identity and does not substitute a default after a mismatched override', () => {
    const source = template();
    const fallback = vi.fn(() =>
      getBookingCommunicationTemplate('reservation-confirmation', 'en', 'guest')
    );
    const resolver = vi.fn((_metadata: ReturnType<typeof metadata>) => source);
    expect(
      resolveBookingCommunicationPresentationTemplate(
        metadata(source),
        resolver,
        fallback
      )
    ).toEqual(source);
    expect(resolver).toHaveBeenCalledWith(metadata(source));
    expect(Object.isFrozen(resolver.mock.calls[0]?.[0])).toBe(true);
    expect(fallback).not.toHaveBeenCalled();
    for (const changed of [
      template({ templateId: 'machine.changed' }),
      template({ templateVersion: 3 }),
      template({ textTemplate: source.textTemplate + ' machine' }),
      { ...source, templateHash: '0'.repeat(64) }
    ]) {
      expect(() =>
        resolveBookingCommunicationPresentationTemplate(
          metadata(source),
          () => changed,
          fallback
        )
      ).toThrow();
    }
    expect(fallback).not.toHaveBeenCalled();
    expect(() =>
      resolveBookingCommunicationPresentationTemplate(
        metadata(source),
        () => undefined,
        fallback
      )
    ).toThrow();
  });
  it('restores a persisted custom dispatch before creating send intent', async () => {
    const source = template();
    const fixture = deliveryFixture(source);
    const resolver = vi.fn((_metadata: ReturnType<typeof metadata>) => source);
    const repository = createDeliveryRepository(
      { database: fixture.database, templateResolver: resolver },
      fixture.adapter
    );
    const result = await repository.prepare(fixture.job, NOW);
    expect(result.kind).toBe('send');
    expect(resolver).toHaveBeenCalledWith(metadata(source));
    expect(fixture.writes).toEqual([
      {
        dispatchState: 'sending',
        sendStartedAt: NOW,
        sendAttemptId: fixture.job.leaseToken,
        failureCode: null
      }
    ]);
  });
  it.each(['missing', 'altered', 'id', 'version', 'hash'] as const)(
    'fails %s custom restoration before provider or send intent',
    async (mode) => {
      const source = template();
      const fixture = deliveryFixture(source);
      const changed =
        mode === 'missing'
          ? undefined
          : mode === 'altered'
            ? template({ textTemplate: source.textTemplate + ' machine' })
            : mode === 'id'
              ? template({ templateId: 'machine.changed' })
              : mode === 'version'
                ? template({ templateVersion: 3 })
                : { ...source, templateHash: '0'.repeat(64) };
      const repository = createDeliveryRepository(
        { database: fixture.database, templateResolver: () => changed },
        fixture.adapter
      );
      const sendTransactional = vi.fn();
      const handler = createBookingCommunicationDeliveryHandler({
        database: fixture.database,
        repository,
        clock: { now: () => NOW },
        mailDelivery: { send: vi.fn(), sendTransactional },
        crmTimeline: { recordAccepted: vi.fn() }
      });
      await expect(
        handler({ job: fixture.job, renewLease: vi.fn(async () => undefined) })
      ).rejects.toThrow();
      expect(fixture.writes).toEqual([]);
      expect(sendTransactional).not.toHaveBeenCalled();
    }
  );
});
