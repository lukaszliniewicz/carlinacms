import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { issueBookingPublicReservationResumeCarrier } from '@carlinacms/module-booking/server/public-reservation-resume';
import {
  isBookingPaymentCollectionSelection,
  issueBookingPaymentCollectionSelectionForPolicy,
  type BookingPaymentCollectionPolicy
} from '@carlinacms/module-booking/server/payment-collection';
import { createBookingPublicPaymentCoordinator } from '@carlinacms/module-booking/server/public-payment-coordinator';

const checkoutOrigins = ['https://checkout.stripe.com'] as const;

function carrier() {
  return issueBookingPublicReservationResumeCarrier({
    flowId: '11111111-1111-4111-8111-111111111111',
    resourceId: 'resource-1',
    quoteId: 'quote-1',
    quoteSnapshotHash: 'a'.repeat(64),
    holdId: 'hold-1',
    intakeId: 'intake-1',
    correlationId: 'offer-correlation',
    locale: 'en',
    lockVersion: 2
  });
}

function repository(resolution: unknown) {
  return {
    preparePublicPaymentResume: vi.fn(),
    provisionAndBindObligation: vi.fn(),
    resolvePublicPaymentResume: vi.fn(async () => resolution)
  };
}

function collectable() {
  return {
    obligationId: '22222222-2222-4222-8222-222222222222',
    amountMinor: 1000,
    currency: 'PLN',
    idempotencyKey: 'collection-key',
    correlationId: 'collection-correlation',
    deadlineAt: '2026-10-01T12:00:00.000Z'
  };
}

describe('Booking public payment coordinator', () => {
  it.each([
    [
      'https://checkout.stripe.com/c/pay/cs_test_fixture#opaque-checkout-state',
      true
    ],
    ['http://checkout.stripe.com/c/pay/cs_test_fixture#opaque', false],
    ['https://checkout.stripe.com.attacker.invalid/c/pay#opaque', false],
    ['https://user:password@checkout.stripe.com/c/pay#opaque', false]
  ])('validates the final hosted handoff URL %s', async (url, accepted) => {
    const coordinator = createBookingPublicPaymentCoordinator({
      repository: repository({
        status: { state: 'awaiting-payment' },
        collection: null,
        collectable: collectable()
      }) as never,
      checkoutOrigins
    });
    const initiateCollection = vi.fn(async () => ({
      ok: true,
      value: { hostedAction: { kind: 'redirect', url } }
    }));
    await expect(
      coordinator.collect(carrier(), { initiateCollection } as never)
    ).resolves.toEqual(
      accepted ? { kind: 'redirect', url } : { kind: 'rejected' }
    );
    expect(initiateCollection).toHaveBeenCalledOnce();
  });

  it('does not turn terminal token-recovered payment states into replay retries', async () => {
    const initiateCollection = vi.fn();
    for (const state of ['needs-assistance', 'confirmed', 'expired'] as const) {
      const coordinator = createBookingPublicPaymentCoordinator({
        repository: repository({
          status: { state },
          collection: null,
          collectable: null
        }) as never,
        checkoutOrigins
      });
      await expect(
        coordinator.collect(carrier(), { initiateCollection } as never)
      ).resolves.toEqual({ kind: 'rejected' });
    }
    expect(initiateCollection).not.toHaveBeenCalled();
  });

  it.each([
    [
      'nine entries',
      [
        'https://one.example.test',
        'https://two.example.test',
        'https://three.example.test',
        'https://four.example.test',
        'https://five.example.test',
        'https://six.example.test',
        'https://seven.example.test',
        'https://eight.example.test',
        'https://nine.example.test'
      ]
    ],
    ['plain HTTP', ['http://checkout.stripe.com']],
    ['a path', ['https://checkout.stripe.com/c/pay']],
    ['a non-string', ['https://checkout.stripe.com', 42]]
  ])('rejects %s checkout origins', (_label, origins) => {
    expect(() =>
      createBookingPublicPaymentCoordinator({
        repository: repository(null) as never,
        checkoutOrigins: origins
      } as never)
    ).toThrow('Booking public payment coordinator configuration is invalid.');
  });

  it('accepts an empty origin list and then rejects every redirect', async () => {
    const coordinator = createBookingPublicPaymentCoordinator({
      repository: repository({
        status: { state: 'awaiting-payment' },
        collection: null,
        collectable: collectable()
      }) as never,
      checkoutOrigins: []
    });
    const initiateCollection = vi.fn(async () => ({
      ok: true,
      value: {
        hostedAction: {
          kind: 'redirect',
          url: 'https://checkout.stripe.com/c/pay#opaque'
        }
      }
    }));
    await expect(
      coordinator.collect(carrier(), { initiateCollection } as never)
    ).resolves.toEqual({ kind: 'rejected' });
    expect(initiateCollection).toHaveBeenCalledOnce();
  });

  it('rejects a redirect to an origin outside the configured list', async () => {
    const coordinator = createBookingPublicPaymentCoordinator({
      repository: repository({
        status: { state: 'awaiting-payment' },
        collection: null,
        collectable: collectable()
      }) as never,
      checkoutOrigins: ['https://pay.example.test']
    });
    const initiateCollection = vi.fn(async () => ({
      ok: true,
      value: {
        hostedAction: {
          kind: 'redirect',
          url: 'https://checkout.stripe.com/c/pay#opaque'
        }
      }
    }));
    await expect(
      coordinator.collect(carrier(), { initiateCollection } as never)
    ).resolves.toEqual({ kind: 'rejected' });
  });

  it('returns a collectable bank-transfer resolution to the caller', async () => {
    const coordinator = createBookingPublicPaymentCoordinator({
      repository: repository({
        status: { state: 'awaiting-payment' },
        collection: { method: 'bank-transfer' },
        collectable: collectable()
      }) as never,
      checkoutOrigins
    });
    const initiateCollection = vi.fn();
    await expect(
      coordinator.collect(carrier(), { initiateCollection } as never)
    ).resolves.toEqual({ kind: 'bank-transfer' });
    expect(initiateCollection).not.toHaveBeenCalled();
  });

  it.each([
    ['processing', 'retry'],
    ['awaiting-payment', 'retry'],
    ['confirmed', 'rejected'],
    ['expired', 'rejected']
  ])(
    'resolves a non-collectable bank transfer in %s as %s',
    async (state, kind) => {
      const coordinator = createBookingPublicPaymentCoordinator({
        repository: repository({
          status: { state },
          collection: { method: 'bank-transfer' },
          collectable: null
        }) as never,
        checkoutOrigins
      });
      await expect(
        coordinator.collect(carrier(), { initiateCollection: vi.fn() } as never)
      ).resolves.toEqual({ kind });
    }
  );
});

describe('Booking payment collection selection for a policy', () => {
  const policy: BookingPaymentCollectionPolicy = {
    method: 'hosted-online',
    policyId: 'stripe-checkout-hosted-online',
    policyVersion: 1,
    paymentHoldDurationSeconds: 1800
  };

  it('issues the starter hash over the four policy fields', () => {
    const expected = createHash('sha256')
      .update('carlinacms.booking.collection-policy.v1\u0000', 'utf8')
      .update(JSON.stringify(policy), 'utf8')
      .digest('hex');
    const selection = issueBookingPaymentCollectionSelectionForPolicy(policy);
    expect(selection.policyHash).toBe(expected);
    expect(isBookingPaymentCollectionSelection(selection)).toBe(true);
    expect(selection).toEqual({
      method: 'hosted-online',
      policyId: 'stripe-checkout-hosted-online',
      policyVersion: 1,
      paymentHoldDurationSeconds: 1800,
      policyHash: expected
    });
  });

  it('ignores the input key order', () => {
    const reordered: BookingPaymentCollectionPolicy = {
      paymentHoldDurationSeconds: 1800,
      policyVersion: 1,
      policyId: 'stripe-checkout-hosted-online',
      method: 'hosted-online'
    };
    expect(
      issueBookingPaymentCollectionSelectionForPolicy(reordered).policyHash
    ).toBe(issueBookingPaymentCollectionSelectionForPolicy(policy).policyHash);
  });
});
