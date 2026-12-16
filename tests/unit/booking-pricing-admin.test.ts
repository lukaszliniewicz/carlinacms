import { describe, expect, it, vi } from 'vitest';
import { bookingCmsModule } from '@carlinacms/module-booking/definition';
import { evaluateBookingPricing } from '@carlinacms/module-booking/pricing';
import { validateBookingPricingPublication } from '@carlinacms/module-booking/server/pricing-validation';
import { createBookingAdminService } from '@carlinacms/module-booking/server/service';
import type {
  BookingAdminActor,
  BookingNormalizedPricingRule,
  BookingRepository
} from '@carlinacms/module-booking/server/contracts';

const actor: BookingAdminActor = {
  userId: 'admin-1',
  ipAddress: '127.0.0.1',
  surface: 'admin'
};
const now = new Date('2026-08-25T12:00:00.000Z');

function fakeRepository() {
  return {
    createPricingPlanDraft: vi.fn(async (input, command) => ({
      kind: 'ok' as const,
      value: {
        id: 'plan-1',
        resourceId: input.resourceId,
        label: input.label,
        currency: input.currency,
        state: 'draft' as const,
        version: 1,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      },
      created: true,
      replayed: false,
      command
    })),
    replacePricingPlanRules: vi.fn(
      async (_planId, rules: readonly BookingNormalizedPricingRule[]) => ({
        kind: 'ok' as const,
        value: {
          id: 'plan-1',
          resourceId: 'resource-1',
          label: 'Plan',
          currency: 'PLN',
          state: 'draft' as const,
          version: 2,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
          rules: rules.map((rule, index) => ({
            ...rule,
            id: `rule-${index}`,
            version: 1
          }))
        },
        created: false,
        replayed: false
      })
    ),
    previewPricingPlan: vi.fn(async () => ({
      kind: 'ok' as const,
      value: evaluateBookingPricing(
        {
          id: 'plan-1',
          resourceId: 'resource-1',
          version: 1,
          currency: 'PLN',
          rules: [
            {
              id: 'fallback',
              version: 1,
              priority: 0,
              kind: 'nightly-base',
              rateMinor: 100
            }
          ]
        },
        {
          resourceId: 'resource-1',
          timezone: 'UTC',
          currency: 'PLN',
          arrival: '2026-08-25',
          departure: '2026-08-26',
          adults: 1,
          children: 0,
          pets: 0,
          payment: 'deposit'
        }
      )
    })),
    issueQuote: vi.fn(async () => ({ kind: 'conflict' as const }))
  } as unknown as BookingRepository;
}

describe('Booking pricing administration', () => {
  it('registers immutable quotes as administrator-only Booking operations', () => {
    const operations = bookingCmsModule.operations.filter((operation) =>
      operation.id.startsWith('booking.quote.')
    );
    expect(operations.map((operation) => operation.id)).toEqual([
      'booking.quote.list',
      'booking.quote.read',
      'booking.quote.issue'
    ]);
    expect(
      operations.every((operation) => {
        const policy = operation.policy;
        const adapters =
          'adapters' in operation ? (operation.adapters ?? {}) : {};
        if (!policy || !('role' in policy)) return false;
        return (
          policy.audiences.length === 2 &&
          policy.audiences[0] === 'staff' &&
          policy.audiences[1] === 'api' &&
          policy.role === 'admin' &&
          policy.scopes.length === 1 &&
          policy.scopes[0] ===
            (operation.kind === 'command'
              ? policy.attestation === 'operator'
                ? 'booking:attest'
                : 'booking:write'
              : 'booking:read') &&
          policy.automation ===
            (operation.kind === 'command' ? 'human-confirmed' : 'automatic') &&
          policy.dataClassification === 'restricted' &&
          !('rest' in adapters) &&
          adapters.mcp?.name === operation.id.replace(/[.-]/gu, '_')
        );
      })
    ).toBe(true);
    expect(
      operations.find((operation) => operation.id === 'booking.quote.issue')
        ?.policy
    ).toMatchObject({
      idempotency: 'required',
      audit: { action: 'booking.quote.issue', entityType: 'booking_quote' }
    });
  });

  it('rejects caller-controlled quote data and invalid SQL-domain timestamps before persistence', async () => {
    const repository = fakeRepository();
    const service = createBookingAdminService({
      database: {} as never,
      repository,
      clock: { now: () => now },
      idFactory: { next: () => 'server-id' }
    });
    const facts = {
      arrival: '2026-08-25',
      departure: '2026-08-26',
      adults: 1,
      children: 0,
      pets: 0,
      payment: 'deposit'
    };
    expect(
      await service.issueQuote(
        {
          resourceId: 'resource-1',
          request: facts,
          planId: 'caller-plan'
        } as never,
        'quote-invalid-1',
        actor
      )
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    expect(
      await service.issueQuote(
        {
          resourceId: 'resource-1',
          request: facts,
          offerExpiresAt: '+010000-01-01T00:00:00.000Z'
        },
        'quote-invalid-2',
        actor
      )
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    expect(
      await service.issueQuote(
        {
          resourceId: 'resource-1',
          request: facts,
          offerExpiresAt: '2026-08-25T11:59:59.000Z'
        },
        'quote-db-time-conflict',
        actor
      )
    ).toMatchObject({ ok: false, status: 409, code: 'conflict' });
  });

  it('registers the complete private pricing operation surface with command policy metadata', () => {
    const operations = bookingCmsModule.operations.filter((operation) =>
      operation.id.startsWith('booking.pricing-plan.')
    );
    expect(operations.map((operation) => operation.id)).toEqual([
      'booking.pricing-plan.list',
      'booking.pricing-plan.read',
      'booking.pricing-plan.create-draft',
      'booking.pricing-plan.replace-rules',
      'booking.pricing-plan.preview',
      'booking.pricing-plan.publish',
      'booking.pricing-plan.retire'
    ]);
    expect(
      operations
        .filter((operation) => operation.kind === 'query')
        .every(
          (operation) =>
            operation.policy?.idempotency === 'none' &&
            operation.policy.optimisticLock === false &&
            !operation.policy.audit
        )
    ).toBe(true);
    expect(
      operations
        .filter((operation) => operation.kind === 'command')
        .every(
          (operation) =>
            operation.policy?.idempotency === 'required' &&
            operation.policy.optimisticLock ===
              (operation.id !== 'booking.pricing-plan.create-draft') &&
            operation.policy.audit?.entityType === 'booking_pricing_plan'
        )
    ).toBe(true);
  });

  it('normalizes closed pricing writes, rejects caller IDs, and preserves the command operation identity', async () => {
    const repository = fakeRepository();
    const service = createBookingAdminService({
      database: {} as never,
      repository,
      clock: { now: () => now },
      idFactory: { next: () => 'server-id' }
    });
    const created = await service.createPricingPlanDraft(
      { resourceId: 'resource-1', label: 'Summer', currency: 'PLN' },
      'request-1',
      actor
    );
    expect(created).toMatchObject({ ok: true, status: 201 });
    expect(repository.createPricingPlanDraft).toHaveBeenCalledWith(
      { resourceId: 'resource-1', label: 'Summer', currency: 'PLN' },
      expect.objectContaining({
        operationId: 'booking.pricing-plan.create-draft',
        requestId: 'request-1'
      })
    );
    const replaced = await service.replacePricingPlanRules(
      {
        planId: 'plan-1',
        lockVersion: 1,
        rules: [
          { kind: 'nightly-base', priority: 0, rateMinor: 100 },
          {
            kind: 'cleaning-fee',
            priority: 0,
            basis: 'per-stay',
            amountMinor: 200,
            occupancyBand: { minGuests: 1, maxGuests: 4 }
          }
        ]
      },
      'request-2',
      actor
    );
    expect(replaced).toMatchObject({ ok: true, status: 200 });
    expect(
      await service.replacePricingPlanRules(
        {
          planId: 'plan-1',
          lockVersion: 1,
          rules: [
            {
              id: 'client-id',
              kind: 'nightly-base',
              priority: 0,
              rateMinor: 100
            }
          ]
        },
        'request-3',
        actor
      )
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    expect(
      await service.replacePricingPlanRules(
        {
          planId: 'plan-1',
          lockVersion: 1,
          rules: [
            {
              kind: 'nightly-season',
              priority: 0,
              startDate: '2026-03-01',
              endDate: '2026-02-01',
              rateMinor: 100
            }
          ]
        },
        'request-4',
        actor
      )
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    expect(
      await service.replacePricingPlanRules(
        {
          planId: 'plan-1',
          lockVersion: 1,
          rules: [
            {
              kind: 'nightly-date-override',
              priority: 0,
              overrideDate: '2026-08-25',
              rateMinor: 100
            }
          ]
        },
        'request-5',
        actor
      )
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    expect(
      await service.replacePricingPlanRules(
        {
          planId: 'plan-1',
          lockVersion: 1,
          rules: [
            {
              kind: 'full-payment-discount',
              priority: 0,
              discountMode: 'basis-points',
              basisPoints: 100
            }
          ]
        },
        'request-6',
        actor
      )
    ).toMatchObject({ ok: false, status: 400, code: 'invalid-input' });
    expect(
      await service.previewPricingPlan(
        {
          planId: 'plan-1',
          request: {
            arrival: '2026-08-25',
            departure: '2026-08-26',
            adults: 1,
            children: 0,
            pets: 0,
            payment: 'deposit'
          }
        },
        actor
      )
    ).toMatchObject({ ok: true, data: { ok: true } });
  });

  it('rejects publication ambiguity while allowing layered precedence and maximum-combined minimum stays', () => {
    const valid = validateBookingPricingPublication({
      rules: [
        {
          id: 'base',
          version: 1,
          priority: 0,
          kind: 'nightly-base',
          rateMinor: 100
        },
        {
          id: 'weekend',
          version: 1,
          priority: 0,
          kind: 'nightly-base',
          rateMinor: 150,
          weekdays: [6, 7]
        },
        {
          id: 'season',
          version: 1,
          priority: 0,
          kind: 'nightly-season',
          startDate: '2026-06-01',
          endDate: '2026-09-01',
          rateMinor: 150
        },
        {
          id: 'season-weekend',
          version: 1,
          priority: 0,
          kind: 'nightly-season',
          startDate: '2026-06-01',
          endDate: '2026-09-01',
          rateMinor: 175,
          weekdays: [6, 7]
        },
        {
          id: 'min-a',
          version: 1,
          priority: 0,
          kind: 'minimum-stay',
          minimumNights: 2
        },
        {
          id: 'min-b',
          version: 1,
          priority: 0,
          kind: 'minimum-stay',
          minimumNights: 3
        }
      ]
    });
    expect(valid).toEqual({ ok: true });
    const ambiguous = validateBookingPricingPublication({
      rules: [
        {
          id: 'base-a',
          version: 1,
          priority: 0,
          kind: 'nightly-base',
          rateMinor: 100
        },
        {
          id: 'base-b',
          version: 1,
          priority: 0,
          kind: 'nightly-base',
          rateMinor: 110
        }
      ]
    });
    expect(ambiguous).toMatchObject({
      ok: false,
      ruleIds: ['base-a', 'base-b']
    });
    expect(
      validateBookingPricingPublication({
        rules: [
          {
            id: 'base',
            version: 1,
            priority: 0,
            kind: 'nightly-base',
            rateMinor: 100
          },
          {
            id: 'friday-a',
            version: 1,
            priority: 0,
            kind: 'nightly-base',
            rateMinor: 150,
            weekdays: [5]
          },
          {
            id: 'friday-b',
            version: 1,
            priority: 0,
            kind: 'nightly-base',
            rateMinor: 175,
            weekdays: [5, 6]
          }
        ]
      })
    ).toMatchObject({ ok: false, ruleIds: ['friday-a', 'friday-b'] });
    expect(
      validateBookingPricingPublication({
        rules: [
          {
            id: 'base',
            version: 1,
            priority: 0,
            kind: 'nightly-base',
            rateMinor: 100
          },
          {
            id: 'season-a',
            version: 1,
            priority: 0,
            kind: 'nightly-season',
            startDate: '2026-06-01',
            endDate: '2026-09-01',
            rateMinor: 150
          },
          {
            id: 'season-b',
            version: 1,
            priority: 0,
            kind: 'nightly-season',
            startDate: '2026-08-01',
            endDate: '2026-10-01',
            rateMinor: 175
          }
        ]
      })
    ).toMatchObject({ ok: false, ruleIds: ['season-a', 'season-b'] });
  });
});

describe('minimum-stay dateMatch administration', () => {
  it.each([undefined, 'arrival', 'any-night'] as const)(
    'retains optional mode %s through normalization',
    async (dateMatch) => {
      const repository = fakeRepository();
      const service = createBookingAdminService({
        database: {} as never,
        repository,
        clock: { now: () => now },
        idFactory: { next: () => 'server-id' }
      });
      const result = await service.replacePricingPlanRules(
        {
          planId: 'plan-1',
          lockVersion: 1,
          rules: [
            {
              kind: 'minimum-stay',
              priority: 0,
              minimumNights: 4,
              ...(dateMatch === undefined ? {} : { dateMatch })
            }
          ]
        },
        'date-match-normalize',
        actor
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.rules[0].dateMatch).toBe(dateMatch);
        expect(Object.hasOwn(result.data.rules[0], 'dateMatch')).toBe(
          dateMatch !== undefined
        );
      }
    }
  );
  it.each([
    {
      kind: 'minimum-stay',
      priority: 0,
      minimumNights: 4,
      dateMatch: 'unknown'
    },
    { kind: 'minimum-stay', priority: 0, minimumNights: 4, dateMatch: null },
    { kind: 'nightly-base', priority: 0, rateMinor: 100, dateMatch: 'arrival' }
  ])(
    'rejects unsupported mode or foreign field before persistence',
    async (rule) => {
      const repository = fakeRepository();
      const service = createBookingAdminService({
        database: {} as never,
        repository,
        clock: { now: () => now },
        idFactory: { next: () => 'server-id' }
      });
      expect(
        await service.replacePricingPlanRules(
          { planId: 'plan-1', lockVersion: 1, rules: [rule] },
          'bad-date-match',
          actor
        )
      ).toMatchObject({ ok: false, code: 'invalid-input' });
      expect(repository.replacePricingPlanRules).not.toHaveBeenCalled();
    }
  );
});
