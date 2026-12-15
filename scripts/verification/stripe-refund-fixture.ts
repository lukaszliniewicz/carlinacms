import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import type {
  PaymentsRepository,
  PaymentsResult,
  PaymentsSystemActor,
  PaymentsCompleteRefundInput
} from '@carlinacms/module-payments/server/contracts';
import { createPaymentsService } from '@carlinacms/module-payments/server/service';
import {
  createStripeCheckoutRefundExecutionTestProvider,
  STRIPE_API_VERSION,
  type StripeCheckoutClient
} from '@carlinacms/integration-stripe-checkout/server';

export function accepted<T extends PaymentsResult<unknown>>(
  result: T
): Extract<T, { ok: true }>['data'] {
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) throw new Error('Expected successful ledger result');
  return result.data as Extract<T, { ok: true }>['data'];
}

export function createStripeRefundRuntimeFixture(options: {
  repository: PaymentsRepository;
  service: ReturnType<typeof createPaymentsService>;
  actor: PaymentsSystemActor;
}) {
  const { repository, service, actor } = options;
  return async (key: string) => {
    const meta = (suffix: string) => ({
      requestId: `stripe-refund:${key}:${suffix}`,
      correlationId: `stripe-refund:${key}`
    });
    const obligation = accepted(
      await service.createObligation(
        {
          ownerReference: `stripe-refund:${key}`,
          kind: 'deposit',
          amountMinor: 1000,
          currency: 'PLN',
          ...meta('obligation')
        },
        actor
      )
    ).obligation;
    const attempt = accepted(
      await service.beginCollection(
        {
          obligationId: obligation.id,
          providerKey: 'stripe',
          amountMinor: 1000,
          currency: 'PLN',
          idempotencyKey: `stripe-refund:${key}:collection`,
          ...meta('attempt')
        },
        actor
      )
    ).attempt;
    const sessionId = `cs_test_refund_${key}`,
      paymentIntentId = `pi_test_refund_${key}`;
    accepted(
      await service.attachProviderAttemptReference(
        {
          attemptId: attempt.id,
          providerKey: 'stripe',
          providerAttemptReference: sessionId,
          ...meta('attach')
        },
        actor
      )
    );
    const event = accepted(
      await service.recordProviderEvent(
        {
          providerKey: 'stripe',
          providerAttemptReference: sessionId,
          providerEventReference: `evt_test_refund_${key}`,
          eventKind: 'payment.result',
          payloadHash: 'a'.repeat(64),
          occurredAt: new Date('2026-09-20T12:00:00Z'),
          outcome: 'settled',
          amountMinor: 1000,
          currency: 'PLN',
          ...meta('event')
        },
        actor
      )
    ).event;
    const settled = accepted(
      await service.reconcileCollection(
        {
          attemptId: attempt.id,
          providerEventId: event.id,
          outcome: 'settled',
          providerSettlementReference: paymentIntentId,
          amountMinor: 1000,
          currency: 'PLN',
          ...meta('settle')
        },
        actor
      )
    );
    assert.ok('settlement' in settled && settled.settlement);
    const settlement = settled.settlement;
    const refund = accepted(
      await service.requestRefund(
        {
          settlementId: settlement.id,
          amountMinor: 200,
          currency: 'PLN',
          ...meta('refund')
        },
        actor
      )
    ).refund;
    const request = {
      refundId: refund.id,
      settlementId: settlement.id,
      correlationId: `stripe-refund:${key}:execution`
    };
    const remote: Stripe.Refund[] = [];
    let createCalls = 0,
      status = 'succeeded',
      loseResponse = false;
    const stripe: StripeCheckoutClient = {
      checkout: {
        sessions: {
          create: async () => {
            throw new Error('Unexpected Checkout creation');
          },
          retrieve: async () => {
            throw new Error('Unexpected Session retrieval');
          }
        }
      },
      paymentIntents: {
        retrieve: async (id) => {
          assert.equal(id, paymentIntentId);
          return {
            id,
            object: 'payment_intent',
            livemode: false,
            amount: 1000,
            amount_received: 1000,
            currency: 'pln',
            status: 'succeeded',
            metadata: {
              carlinacms_attempt_id: attempt.id,
              carlinacms_obligation_id: obligation.id,
              carlinacms_correlation_id: meta('attempt').correlationId
            }
          } as unknown as Stripe.PaymentIntent;
        }
      },
      refunds: {
        list: async (params) => {
          assert.equal(params.payment_intent, paymentIntentId);
          return {
            object: 'list',
            data: remote.map((value) => ({ ...value })),
            has_more: false
          };
        },
        create: async (params, requestOptions) => {
          createCalls++;
          assert.equal(params.payment_intent, paymentIntentId);
          assert.equal(params.amount, 200);
          assert.equal(requestOptions.maxNetworkRetries, 0);
          assert.ok(requestOptions.idempotencyKey.length <= 255);
          const value = {
            id: `re_test_${key}`,
            object: 'refund',
            amount: 200,
            currency: 'pln',
            payment_intent: paymentIntentId,
            metadata: params.metadata,
            status
          } as Stripe.Refund;
          remote.push(value);
          if (loseResponse)
            throw new Error(
              'Synthetic response lost after Stripe accepted refund'
            );
          return value;
        },
        retrieve: async (id) => {
          const value = remote.find((value) => value.id === id);
          assert.ok(value);
          return { ...value, status };
        }
      }
    };
    let completionInput: PaymentsCompleteRefundInput | undefined;
    const executor = () =>
      createStripeCheckoutRefundExecutionTestProvider({
        stripe,
        mode: 'test',
        apiVersion: STRIPE_API_VERSION,
        repository: {
          ...repository,
          completeRefund: async (input, audit) => {
            completionInput = {
              ...input,
              requestId: audit.requestId,
              correlationId: audit.correlationId
            };
            assert.ok(repository.completeRefund);
            return repository.completeRefund(input, audit);
          }
        },
        systemActorId: actor.systemActorId
      });
    const totals = () => repository.findObligation(obligation.id);
    const dispatchInput = {
      ...request,
      providerKey: 'stripe',
      executionScope: 'stripe-test-v1',
      requestId: `stripe-refund-dispatch:${refund.id}`
    };
    return {
      request,
      dispatchInput,
      refund,
      refundRequest: {
        settlementId: settlement.id,
        amountMinor: 200,
        currency: 'PLN',
        ...meta('refund')
      },
      providerRefundReference: `re_test_${key}`,
      obligation,
      executor,
      completionInput: () => completionInput,
      totals,
      createCalls: () => createCalls,
      setStatus: (value: string) => {
        status = value;
      },
      loseResponse: () => {
        loseResponse = true;
      }
    };
  };
}
