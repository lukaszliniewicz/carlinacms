import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BOOKING_QUOTE_SNAPSHOT_VERSION,
  BOOKING_QUOTE_SNAPSHOT_V2_VERSION,
  canonicalizeBookingQuoteSnapshot,
  createBookingQuoteSnapshot,
  createBookingQuoteSnapshotV2,
  rehydrateBookingQuoteSnapshot,
  rehydrateBookingQuoteSnapshotV2,
  serializeBookingQuoteSnapshot,
  serializeBookingQuoteSnapshotV2
} from '@carlinacms/module-booking/server/quote-snapshot';
import {
  createBookingReservationPolicySnapshot,
  bookingReservationPolicySnapshotHash
} from '@carlinacms/module-booking/server/reservation-policy';
import {
  evaluatorPlan,
  pricingDetail
} from '../../packages/modules/booking/src/server/repository-internals/catalog-projections';
import { evaluateBookingPricing } from '@carlinacms/module-booking/pricing';

function fixture(dateMatch?: 'arrival' | 'any-night') {
  const resource = {
    id: 'resource-1',
    version: 4,
    code: 'seaside-villa',
    label: 'Seaside Villa',
    timezone: 'Europe/Warsaw',
    currency: 'PLN'
  } as const;
  const plan = {
    id: 'plan-1',
    resourceId: resource.id,
    version: 7,
    currency: resource.currency,
    rules: [
      {
        id: 'rule-1',
        version: 2,
        priority: 0,
        kind: 'nightly-base',
        rateMinor: 1000
      },
      ...(dateMatch === undefined
        ? []
        : [
            {
              id: 'minimum',
              version: 1,
              priority: 0,
              kind: 'minimum-stay' as const,
              minimumNights: 1,
              dateMatch
            }
          ])
    ]
  } as const;
  const result = evaluateBookingPricing(plan, {
    resourceId: resource.id,
    timezone: resource.timezone,
    currency: resource.currency,
    arrival: '2026-09-01',
    departure: '2026-09-03',
    adults: 2,
    children: 0,
    pets: 0,
    payment: 'deposit'
  });
  if (!result.ok) throw new Error(result.message);
  const snapshot = createBookingQuoteSnapshot(
    resource,
    plan,
    'Summer plan',
    result.value
  );
  const serialized = serializeBookingQuoteSnapshot(snapshot);
  return { resource, plan, snapshot, serialized };
}

describe('booking quote snapshot contract', () => {
  it('canonicalizes recursively, preserves array order, hashes, and freezes', () => {
    expect(
      canonicalizeBookingQuoteSnapshot({ z: 1, a: { y: 2, x: [3, 2] } })
    ).toBe('{"a":{"x":[3,2],"y":2},"z":1}');
    const { snapshot, serialized } = fixture();
    expect(snapshot.snapshotVersion).toBe(BOOKING_QUOTE_SNAPSHOT_VERSION);
    expect(serialized.hash).toMatch(/^[0-9a-f]{64}$/u);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.resource)).toBe(true);
    expect(Object.isFrozen(snapshot.pricingPlan.rules[0])).toBe(true);
    expect(Object.isFrozen(snapshot.evaluation.request)).toBe(true);
  });

  it('rehydrates only when hash and every queryable header copy agree', () => {
    const { snapshot, serialized } = fixture();
    const header = {
      resourceId: snapshot.resource.id,
      resourceVersion: snapshot.resource.version,
      resourceCode: snapshot.resource.code,
      resourceLabel: snapshot.resource.label,
      resourceTimezone: snapshot.resource.timezone,
      resourceCurrency: snapshot.resource.currency,
      pricingPlanId: snapshot.pricingPlan.id,
      pricingPlanVersion: snapshot.pricingPlan.version,
      evaluatorVersion: snapshot.evaluation.evaluatorVersion,
      snapshotVersion: snapshot.snapshotVersion,
      snapshotHash: serialized.hash,
      arrival: snapshot.evaluation.request.arrival,
      departure: snapshot.evaluation.request.departure,
      adults: snapshot.evaluation.request.adults,
      children: snapshot.evaluation.request.children,
      pets: snapshot.evaluation.request.pets,
      payment: snapshot.evaluation.request.payment,
      accommodationTotalMinor: snapshot.evaluation.accommodationTotalMinor,
      mandatoryFeesTotalMinor: snapshot.evaluation.mandatoryFeesTotalMinor,
      discountTotalMinor: snapshot.evaluation.discountTotalMinor,
      grandTotalMinor: snapshot.evaluation.grandTotalMinor
    } as const;
    expect(
      rehydrateBookingQuoteSnapshot(JSON.parse(serialized.json), header)
    ).toBeTruthy();
    expect(() =>
      rehydrateBookingQuoteSnapshot(JSON.parse(serialized.json), {
        ...header,
        snapshotHash: '0'.repeat(64)
      })
    ).toThrow();
    expect(() =>
      rehydrateBookingQuoteSnapshot(
        { ...JSON.parse(serialized.json), snapshotVersion: 'other' },
        header
      )
    ).toThrow();
    expect(() =>
      rehydrateBookingQuoteSnapshot(JSON.parse(serialized.json), {
        ...header,
        grandTotalMinor: 1
      })
    ).toThrow();
  });

  it('rejects unsupported canonical values and malformed typed snapshots', () => {
    expect(() => canonicalizeBookingQuoteSnapshot(undefined)).toThrow();
    expect(() => canonicalizeBookingQuoteSnapshot(BigInt(1))).toThrow();
    expect(() =>
      canonicalizeBookingQuoteSnapshot({ value: Number.NaN })
    ).toThrow();
    const { snapshot } = fixture();
    expect(() =>
      serializeBookingQuoteSnapshot({
        ...snapshot,
        pricingPlan: { ...snapshot.pricingPlan, currency: 'EUR' }
      } as never)
    ).toThrow();
    expect(() =>
      serializeBookingQuoteSnapshot({
        ...snapshot,
        evaluation: { ...snapshot.evaluation, grandTotalMinor: 1 }
      } as never)
    ).toThrow();
    expect(() =>
      serializeBookingQuoteSnapshot({
        ...snapshot,
        evaluation: {
          ...snapshot.evaluation,
          request: {
            ...snapshot.evaluation.request,
            adults: 1_001,
            guests: 1_001
          }
        }
      } as never)
    ).toThrow();
  });

  it('binds v2 quotes to a complete reservation policy while preserving v1 history', () => {
    const {
      resource,
      plan,
      snapshot: v1,
      serialized: v1Serialized
    } = fixture();
    const reservationPolicy = createBookingReservationPolicySnapshot({
      id: 'policy-1',
      resourceId: resource.id,
      version: 3,
      label: 'Policy',
      deposit: { mode: 'none' },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    });
    const v2 = createBookingQuoteSnapshotV2(
      resource,
      plan,
      'Summer plan',
      v1.evaluation,
      reservationPolicy
    );
    const serialized = serializeBookingQuoteSnapshotV2(v2);
    expect(v1.snapshotVersion).toBe(BOOKING_QUOTE_SNAPSHOT_VERSION);
    expect(v1Serialized.hash).toMatch(/^[0-9a-f]{64}$/u);
    // This is the v1 compatibility fixture: introducing v2 policy evidence
    // must never rewrite the historical quote bytes or their hash.
    expect(v1Serialized.hash).toBe(
      'b396ca634c8c1fa2a40a24080e82b2fd6fcb65046a997435ec4bb68168dc40fe'
    );
    expect(v1Serialized.json).toBe(
      '{"evaluation":{"accommodationTotalMinor":2000,"currency":"PLN","discountTotalMinor":0,"evaluatorVersion":"booking-pricing-v1","grandTotalMinor":2000,"lineItems":[{"amountMinor":1000,"category":"accommodation","code":"nightly-accommodation","date":"2026-09-01","quantity":1,"ruleId":"rule-1","ruleVersion":2,"unitMinor":1000},{"amountMinor":1000,"category":"accommodation","code":"nightly-accommodation","date":"2026-09-02","quantity":1,"ruleId":"rule-1","ruleVersion":2,"unitMinor":1000}],"mandatoryFeesTotalMinor":0,"planId":"plan-1","planVersion":7,"request":{"adults":2,"arrival":"2026-09-01","children":0,"currency":"PLN","departure":"2026-09-03","guests":2,"nights":2,"payment":"deposit","pets":0,"resourceId":"resource-1","timezone":"Europe/Warsaw"},"rounding":"half-up","traces":[{"category":"accommodation","date":"2026-09-01","facts":{"date":"2026-09-01","layer":"default-base","quantity":1,"rateMinor":1000},"ruleId":"rule-1","ruleVersion":2},{"category":"accommodation","date":"2026-09-02","facts":{"date":"2026-09-02","layer":"default-base","quantity":1,"rateMinor":1000},"ruleId":"rule-1","ruleVersion":2}]},"pricingPlan":{"currency":"PLN","id":"plan-1","label":"Summer plan","resourceId":"resource-1","rules":[{"id":"rule-1","kind":"nightly-base","priority":0,"rateMinor":1000,"version":2}],"version":7},"resource":{"code":"seaside-villa","currency":"PLN","id":"resource-1","label":"Seaside Villa","timezone":"Europe/Warsaw","version":4},"snapshotVersion":"booking-quote-snapshot-v1"}'
    );
    expect(v2.snapshotVersion).toBe(BOOKING_QUOTE_SNAPSHOT_V2_VERSION);
    expect(serialized.hash).not.toBe(v1Serialized.hash);
    const header = {
      resourceId: resource.id,
      resourceVersion: resource.version,
      resourceCode: resource.code,
      resourceLabel: resource.label,
      resourceTimezone: resource.timezone,
      resourceCurrency: resource.currency,
      pricingPlanId: plan.id,
      pricingPlanVersion: plan.version,
      evaluatorVersion: v2.evaluation.evaluatorVersion,
      snapshotVersion: v2.snapshotVersion,
      snapshotHash: serialized.hash,
      arrival: v2.evaluation.request.arrival,
      departure: v2.evaluation.request.departure,
      adults: v2.evaluation.request.adults,
      children: v2.evaluation.request.children,
      pets: v2.evaluation.request.pets,
      payment: v2.evaluation.request.payment,
      accommodationTotalMinor: v2.evaluation.accommodationTotalMinor,
      mandatoryFeesTotalMinor: v2.evaluation.mandatoryFeesTotalMinor,
      discountTotalMinor: v2.evaluation.discountTotalMinor,
      grandTotalMinor: v2.evaluation.grandTotalMinor,
      reservationPolicyId: reservationPolicy.id,
      reservationPolicyVersion: reservationPolicy.version,
      reservationPolicyHash:
        bookingReservationPolicySnapshotHash(reservationPolicy)
    } as const;
    expect(
      rehydrateBookingQuoteSnapshotV2(JSON.parse(serialized.json), header)
    ).toBeTruthy();
    expect(() =>
      rehydrateBookingQuoteSnapshotV2(JSON.parse(serialized.json), {
        ...header,
        reservationPolicyVersion: reservationPolicy.version + 1
      })
    ).toThrow();
    expect(() =>
      rehydrateBookingQuoteSnapshotV2(JSON.parse(serialized.json), {
        ...header,
        reservationPolicyHash: '0'.repeat(64)
      })
    ).toThrow();
    expect(() =>
      rehydrateBookingQuoteSnapshotV2(
        {
          ...JSON.parse(serialized.json),
          reservationPolicy: {
            ...reservationPolicy,
            version: reservationPolicy.version + 1
          }
        },
        header
      )
    ).toThrow();
  });

  it('accepts v2 security policy inside the existing quote v2 without changing stay money', () => {
    const { resource, plan, snapshot: base } = fixture();
    const legacyPolicy = createBookingReservationPolicySnapshot({
      id: 'policy-1',
      resourceId: resource.id,
      version: 1,
      label: 'Policy',
      deposit: { mode: 'fixed-minor', amountMinor: 20_000, dueWithinHours: 24 },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' }
    });
    const securityPolicy = createBookingReservationPolicySnapshot({
      id: 'policy-1',
      resourceId: resource.id,
      version: 1,
      label: 'Policy',
      deposit: { mode: 'fixed-minor', amountMinor: 20_000, dueWithinHours: 24 },
      balanceDue: { mode: 'on-arrival' },
      cancellation: { mode: 'non-refundable' },
      securityDeposit: {
        mode: 'fixed-minor',
        amountMinor: 50_000,
        collection: 'manual-on-arrival',
        returnWithinDays: 7
      }
    });
    const oldQuote = createBookingQuoteSnapshotV2(
      resource,
      plan,
      'Summer plan',
      base.evaluation,
      legacyPolicy
    );
    const newQuote = createBookingQuoteSnapshotV2(
      resource,
      plan,
      'Summer plan',
      base.evaluation,
      securityPolicy
    );
    const oldSerialized = serializeBookingQuoteSnapshotV2(oldQuote);
    const newSerialized = serializeBookingQuoteSnapshotV2(newQuote);
    expect(oldSerialized.hash).toBe(
      'd423efc0db5ed96db75e1c5039e510fc995b39bc9937ddbc856ce21e0f617c0f'
    );
    expect(newQuote.snapshotVersion).toBe(BOOKING_QUOTE_SNAPSHOT_V2_VERSION);
    expect(newQuote.evaluation).toEqual(oldQuote.evaluation);
    expect(newQuote.evaluation.grandTotalMinor).toBe(2_000);
    expect(newSerialized.hash).not.toBe(oldSerialized.hash);
    const header = {
      resourceId: resource.id,
      resourceVersion: resource.version,
      resourceCode: resource.code,
      resourceLabel: resource.label,
      resourceTimezone: resource.timezone,
      resourceCurrency: resource.currency,
      pricingPlanId: plan.id,
      pricingPlanVersion: plan.version,
      evaluatorVersion: newQuote.evaluation.evaluatorVersion,
      snapshotVersion: newQuote.snapshotVersion,
      snapshotHash: newSerialized.hash,
      arrival: newQuote.evaluation.request.arrival,
      departure: newQuote.evaluation.request.departure,
      adults: newQuote.evaluation.request.adults,
      children: newQuote.evaluation.request.children,
      pets: newQuote.evaluation.request.pets,
      payment: newQuote.evaluation.request.payment,
      accommodationTotalMinor: newQuote.evaluation.accommodationTotalMinor,
      mandatoryFeesTotalMinor: newQuote.evaluation.mandatoryFeesTotalMinor,
      discountTotalMinor: newQuote.evaluation.discountTotalMinor,
      grandTotalMinor: newQuote.evaluation.grandTotalMinor,
      reservationPolicyId: securityPolicy.id,
      reservationPolicyVersion: securityPolicy.version,
      reservationPolicyHash:
        bookingReservationPolicySnapshotHash(securityPolicy)
    } as const;
    expect(
      rehydrateBookingQuoteSnapshotV2(JSON.parse(newSerialized.json), header)
    ).toEqual(newQuote);
    expect(() =>
      rehydrateBookingQuoteSnapshotV2(JSON.parse(newSerialized.json), {
        ...header,
        reservationPolicyHash:
          bookingReservationPolicySnapshotHash(legacyPolicy)
      })
    ).toThrow();
  });
});

describe('minimum-stay dateMatch immutable quotes', () => {
  it.each(['arrival', 'any-night'] as const)(
    'retains and rehydrates %s',
    (dateMatch) => {
      const { snapshot, serialized } = fixture(dateMatch);
      const header = {
        resourceId: snapshot.resource.id,
        resourceVersion: snapshot.resource.version,
        resourceCode: snapshot.resource.code,
        resourceLabel: snapshot.resource.label,
        resourceTimezone: snapshot.resource.timezone,
        resourceCurrency: snapshot.resource.currency,
        pricingPlanId: snapshot.pricingPlan.id,
        pricingPlanVersion: snapshot.pricingPlan.version,
        evaluatorVersion: snapshot.evaluation.evaluatorVersion,
        snapshotVersion: snapshot.snapshotVersion,
        snapshotHash: serialized.hash,
        arrival: snapshot.evaluation.request.arrival,
        departure: snapshot.evaluation.request.departure,
        adults: snapshot.evaluation.request.adults,
        children: snapshot.evaluation.request.children,
        pets: snapshot.evaluation.request.pets,
        payment: snapshot.evaluation.request.payment,
        accommodationTotalMinor: snapshot.evaluation.accommodationTotalMinor,
        mandatoryFeesTotalMinor: snapshot.evaluation.mandatoryFeesTotalMinor,
        discountTotalMinor: snapshot.evaluation.discountTotalMinor,
        grandTotalMinor: snapshot.evaluation.grandTotalMinor
      } as const;
      expect(snapshot.pricingPlan.rules[1]).toMatchObject({ dateMatch });
      const rehydrated = rehydrateBookingQuoteSnapshot(
        JSON.parse(serialized.json),
        header
      );
      expect(rehydrated.pricingPlan.rules[1]).toMatchObject({ dateMatch });
      for (const invalid of ['other', null, 1]) {
        const changed = JSON.parse(serialized.json);
        changed.pricingPlan.rules[1].dateMatch = invalid;
        expect(() => serializeBookingQuoteSnapshot(changed)).toThrow();
        const tampered = {
          hash: createHash('sha256')
            .update(canonicalizeBookingQuoteSnapshot(changed))
            .digest('hex')
        };
        expect(() =>
          rehydrateBookingQuoteSnapshot(changed, {
            ...header,
            snapshotHash: tampered.hash
          })
        ).toThrow();
      }
    }
  );
  it('leaves legacy snapshots field-absent and stable', () => {
    const first = fixture();
    const second = fixture();
    expect(first.serialized).toEqual(second.serialized);
    expect(first.serialized.json).not.toContain('dateMatch');
  });
});

describe('minimum-stay record to engine to quote projection', () => {
  it.each([null, 'arrival', 'any-night'] as const)(
    'preserves nullable mode %s',
    (dateMatch) => {
      const { resource } = fixture();
      const now = new Date('2026-01-01T00:00:00Z');
      const detail = pricingDetail(
        {
          id: 'plan-1',
          resourceId: resource.id,
          label: 'Plan',
          currency: 'PLN',
          state: 'draft',
          activeResourceId: null,
          lockVersion: 1,
          createdAt: now,
          updatedAt: now,
          publishedAt: null,
          retiredAt: null
        },
        [
          {
            id: 'minimum',
            planId: 'plan-1',
            kind: 'minimum-stay',
            priority: 0,
            minimumNights: 4,
            dateMatch,
            rateMinor: null,
            startDate: '2026-12-31',
            endDate: '2027-01-01',
            overrideDate: null,
            weekdayMask: null,
            basis: null,
            amountMinor: null,
            minGuests: null,
            maxGuests: null,
            includedGuests: null,
            discountMode: null,
            basisPoints: null,
            lockVersion: 1,
            createdAt: now,
            updatedAt: now
          },
          {
            id: 'base',
            planId: 'plan-1',
            kind: 'nightly-base',
            priority: 0,
            rateMinor: 1000,
            minimumNights: null,
            dateMatch: null,
            startDate: null,
            endDate: null,
            overrideDate: null,
            weekdayMask: null,
            basis: null,
            amountMinor: null,
            minGuests: null,
            maxGuests: null,
            includedGuests: null,
            discountMode: null,
            basisPoints: null,
            lockVersion: 1,
            createdAt: now,
            updatedAt: now
          }
        ]
      );
      const engine = evaluatorPlan(detail);
      expect(engine.rules[0]).toMatchObject({ kind: 'minimum-stay' });
      expect(Object.hasOwn(detail.rules[0], 'dateMatch')).toBe(
        dateMatch !== null
      );
      expect(Object.hasOwn(engine.rules[0], 'dateMatch')).toBe(
        dateMatch !== null
      );
      if (dateMatch !== null)
        expect(engine.rules[0]).toMatchObject({ dateMatch });
      const result = evaluateBookingPricing(engine, {
        resourceId: resource.id,
        timezone: resource.timezone,
        currency: 'PLN',
        arrival: '2026-12-28',
        departure: '2027-01-01',
        adults: 2,
        children: 0,
        pets: 0,
        payment: 'deposit'
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.message);
      const quote = createBookingQuoteSnapshot(
        resource,
        engine,
        'Plan',
        result.value
      );
      expect(quote.pricingPlan.rules[0]).toEqual(engine.rules[0]);
      expect(
        serializeBookingQuoteSnapshot(quote).json.includes('dateMatch')
      ).toBe(dateMatch !== null);
    }
  );
});
