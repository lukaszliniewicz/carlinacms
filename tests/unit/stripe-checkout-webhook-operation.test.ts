import { createHash } from 'node:crypto';

import type Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CMS_ENGINE_VERSION,
  createCmsRegistry,
  type CmsModule
} from '@carlinacms/core/cms-registry';
import {
  createServerOperationRegistry,
  guardPublicProtocolRequest,
  invokeGuardedPublicProtocolOperation,
  type PublicProtocolGuardPorts
} from '@carlinacms/sveltekit/server/operations';
import {
  DurableWorkCollisionError,
  durablePayloadHash,
  type DrizzleTransactionLike,
  type DurableJson
} from '@carlinacms/sveltekit/server/durable-work';
import {
  durableInboxReceipts,
  durableOutboxJobs
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  STRIPE_API_VERSION,
  STRIPE_PROVIDER_KEY,
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  isVerifiedStripeWebhookResult,
  normalizeStripeCheckoutEvent,
  normalizeStripeWebhookSecretRing,
  stripeVerifiedWebhookIdentity,
  verifyStripeWebhookSignature,
  type StripeCheckoutClient,
  type StripeWebhookVerificationResult
} from '../../packages/integration-stripe-checkout/src/index';
import {
  STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
  stripeCheckoutCmsModule
} from '../../packages/integration-stripe-checkout/src/definition';
import {
  STRIPE_WEBHOOK_DURABLE_PROOF_KIND,
  StripeWebhookTransientFailure,
  createStripeWebhookDurableHandoffVerifier,
  createStripeWebhookOperationRegistrations,
  isStripeWebhookTransientFailure,
  readStripeWebhookRawBody,
  type StripeWebhookIngressDatabase,
  type StripeWebhookIngressPaymentsRepository
} from '../../packages/integration-stripe-checkout/src/webhook-ingress';
import type { PaymentsCollectionAttemptProviderEvidence } from '../../packages/modules/payments/src/server/contracts';

const NOW = new Date('2026-08-29T10:00:00.000Z');
const SESSION_ID = 'cs_test_123';
const ATTEMPT_ID = 'attempt-1';
const OBLIGATION_ID = 'obligation-1';
const PAYMENT_INTENT_ID = 'pi_test_123';
const SECRET = 'whsec_current';
const SIGNATURE = 'stripe-test-signature';
const CORRELATION_ID = 'payments-correlation-1';
const EVENT_TYPES = {
  settled: 'checkout.session.completed',
  failed: 'checkout.session.async_payment_failed',
  deferred: 'checkout.session.completed'
} as const;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const coreDependencyModule = {
  id: 'core',
  label: 'Core',
  version: '1.0.0',
  engineVersion: `^${CMS_ENGINE_VERSION}`
} as const satisfies CmsModule;

const paymentsDependencyModule = {
  id: 'payments',
  label: 'Payments',
  version: '1.0.0',
  engineVersion: `^${CMS_ENGINE_VERSION}`,
  dependencies: [{ id: 'core', version: '^1.0.0' }]
} as const satisfies CmsModule;

type EventType =
  (typeof EVENT_TYPES)[keyof typeof EVENT_TYPES] | 'checkout.session.expired';

function clientReferenceId(): string {
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'stripe-checkout-client-reference-v1',
        'payment-1',
        ATTEMPT_ID
      ]),
      'utf8'
    )
    .digest('base64url');
  return `cc_${digest}`.slice(0, 96);
}

function localEvidence(
  providerAttemptReference = SESSION_ID,
  correlationId = CORRELATION_ID
): PaymentsCollectionAttemptProviderEvidence {
  return {
    attempt: {
      id: ATTEMPT_ID,
      obligationId: OBLIGATION_ID,
      providerKey: STRIPE_PROVIDER_KEY,
      idempotencyKey: 'payment-1',
      amountMinor: 12_345,
      currency: 'PLN',
      providerAttemptReference,
      state: 'processing',
      lockVersion: 1
    },
    correlationId
  };
}

function webhookEvent(
  type: EventType,
  eventId: string,
  created = Math.floor(NOW.getTime() / 1000)
): Record<string, unknown> {
  return {
    id: eventId,
    object: 'event',
    api_version: STRIPE_API_VERSION,
    type,
    created,
    livemode: false,
    data: { object: { id: SESSION_ID } }
  };
}

function signedVerification(event: Record<string, unknown>): {
  raw: Uint8Array;
  verification: Extract<StripeWebhookVerificationResult, { readonly ok: true }>;
} {
  const raw = new TextEncoder().encode(JSON.stringify(event));
  const verification = verifyStripeWebhookSignature({
    stripe: {
      webhooks: {
        constructEvent: (payload, signature, secret, tolerance) => {
          if (
            signature !== SIGNATURE ||
            secret !== SECRET ||
            tolerance !== 300
          ) {
            throw new Error('provider verification detail must not escape');
          }
          const text =
            typeof payload === 'string'
              ? payload
              : Buffer.from(payload).toString('utf8');
          return JSON.parse(text) as Stripe.Event;
        }
      }
    },
    payload: raw,
    signature: SIGNATURE,
    secretRing: normalizeStripeWebhookSecretRing({
      mode: 'test',
      currentEndpointSecret: SECRET,
      previousEndpointSecret: 'whsec_previous'
    })
  });
  if (!verification.ok)
    throw new Error(`Expected a verified fixture: ${verification.error.code}`);
  return { raw, verification };
}

function stripeFixture(
  kind: 'settled' | 'failed' | 'deferred',
  overrides: Record<string, unknown> = {},
  failure?: Error,
  intentOverrides: Record<string, unknown> = {}
): StripeCheckoutClient {
  const session = {
    id: SESSION_ID,
    mode: 'payment',
    livemode: false,
    amount_total: 12_345,
    currency: 'pln',
    client_reference_id: clientReferenceId(),
    metadata: {
      carlinacms_attempt_id: ATTEMPT_ID,
      carlinacms_correlation_id: CORRELATION_ID,
      carlinacms_obligation_id: OBLIGATION_ID
    },
    status: 'complete',
    payment_status: kind === 'failed' ? 'unpaid' : 'paid',
    payment_intent: PAYMENT_INTENT_ID,
    url: 'https://checkout.stripe.com/c/pay/cs_test_123',
    ...overrides
  };
  const retrieveSession = vi.fn(async () => {
    if (failure) throw failure;
    return session;
  });
  const retrievePaymentIntent = vi.fn(async () => ({
    id: PAYMENT_INTENT_ID,
    livemode: false,
    amount: 12_345,
    amount_received: kind === 'settled' ? 12_345 : 0,
    currency: 'pln',
    status:
      kind === 'settled'
        ? 'succeeded'
        : kind === 'deferred'
          ? 'processing'
          : 'requires_payment_method',
    ...intentOverrides
  }));
  return {
    checkout: {
      sessions: {
        create: vi.fn(),
        retrieve: retrieveSession
      }
    },
    paymentIntents: { retrieve: retrievePaymentIntent }
  } as unknown as StripeCheckoutClient;
}

function parameterValues(value: unknown, seen = new Set<object>()): unknown[] {
  if (!value || typeof value !== 'object' || seen.has(value)) return [];
  seen.add(value);
  const candidate = value as {
    readonly constructor?: { readonly name?: string };
    readonly value?: unknown;
    readonly queryChunks?: unknown;
  };
  if (candidate.constructor?.name === 'Param') return [candidate.value];
  return Array.isArray(candidate.queryChunks)
    ? candidate.queryChunks.flatMap((chunk) => parameterValues(chunk, seen))
    : [];
}

type HarnessRow = Record<string, unknown>;

interface DurableHarness {
  readonly database: StripeWebhookIngressDatabase;
  readonly receipts: HarnessRow[];
  readonly jobs: HarnessRow[];
  readonly transactionCount: () => number;
}

function createDurableHarness(transactionFailure?: Error): DurableHarness {
  const receipts: HarnessRow[] = [];
  const jobs: HarnessRow[] = [];
  let transactionCount = 0;

  const rowsFor = (table: unknown): HarnessRow[] => {
    if (table === durableInboxReceipts) return receipts;
    if (table === durableOutboxJobs) return jobs;
    return [];
  };
  const matches = (row: HarnessRow, values: readonly unknown[]) =>
    values.every((value) =>
      Object.values(row).some((candidate) => candidate === value)
    );

  const query = () => {
    let table: unknown;
    let values: unknown[] = [];
    let limit = Number.POSITIVE_INFINITY;
    const chain: Record<string, unknown> = {};
    chain.from = (input: unknown) => {
      table = input;
      return chain;
    };
    chain.where = (condition: unknown) => {
      values = parameterValues(condition);
      return chain;
    };
    chain.limit = (input: number) => {
      limit = input;
      return chain;
    };
    chain.for = () => chain;
    chain.then = (
      resolve: (value: HarnessRow[]) => unknown,
      reject?: (reason: unknown) => unknown
    ) =>
      Promise.resolve(
        rowsFor(table)
          .filter((row) => matches(row, values))
          .slice(0, limit)
      ).then(resolve, reject);
    return chain;
  };

  const insert = (table: unknown) => ({
    values(value: unknown) {
      const source = value as HarnessRow;
      return {
        onDuplicateKeyUpdate() {
          if (
            table === durableInboxReceipts &&
            !receipts.some(
              (row) =>
                row.source === source.source &&
                row.externalEventId === source.externalEventId
            )
          ) {
            receipts.push({
              ...source,
              status: 'accepted',
              acceptedAt: new Date(NOW),
              processedAt: null,
              rejectedAt: null,
              payloadRedactedAt: null,
              lastErrorCode: null,
              lastErrorDiagnostic: null,
              createdAt: new Date(NOW),
              updatedAt: new Date(NOW)
            });
          }
          if (
            table === durableOutboxJobs &&
            !jobs.some(
              (row) =>
                row.owner === source.owner &&
                row.deduplicationKey === source.deduplicationKey
            )
          ) {
            const payload = source.payload as DurableJson;
            jobs.push({
              ...source,
              payloadHash: durablePayloadHash(payload),
              status: 'queued',
              attempts: 0,
              maxAttempts: source.maxAttempts ?? 8,
              availableAt: source.availableAt ?? new Date(NOW),
              payloadRedactedAt: null,
              leaseOwner: null,
              leaseToken: null,
              leaseExpiresAt: null,
              completedAt: null,
              deadLetteredAt: null,
              lastErrorCode: null,
              lastErrorDiagnostic: null,
              createdAt: new Date(NOW),
              updatedAt: new Date(NOW)
            });
          }
          return Promise.resolve();
        }
      };
    }
  });

  const tx: DrizzleTransactionLike = {
    select: (..._args: never[]) => query(),
    insert: (...args: never[]) => insert(args[0]),
    update: (..._args: never[]) => {
      throw new Error('The webhook test harness does not need updates.');
    }
  };
  const database: StripeWebhookIngressDatabase = {
    select: (..._args: never[]) => query(),
    transaction: async (callback) => {
      transactionCount += 1;
      if (transactionFailure) throw transactionFailure;
      const receiptSnapshot = receipts.map((row) => ({ ...row }));
      const jobSnapshot = jobs.map((row) => ({ ...row }));
      try {
        return await callback(tx);
      } catch (error) {
        receipts.splice(0, receipts.length, ...receiptSnapshot);
        jobs.splice(0, jobs.length, ...jobSnapshot);
        throw error;
      }
    }
  };
  return { database, receipts, jobs, transactionCount: () => transactionCount };
}

async function invokeIngress(
  harness: DurableHarness,
  kind: 'settled' | 'failed' | 'deferred',
  eventId: string,
  options: {
    readonly stripe?: StripeCheckoutClient;
    readonly payments?: StripeWebhookIngressPaymentsRepository;
    readonly eventCreated?: number;
    readonly eventType?: EventType;
    readonly input?: unknown;
  } = {}
) {
  const event = webhookEvent(
    options.eventType ?? EVENT_TYPES[kind],
    eventId,
    options.eventCreated
  );
  const signed = signedVerification(event);
  const payments = options.payments ?? {
    findCollectionAttemptProviderEvidence: vi.fn(async () => localEvidence())
  };
  const dependencies = {
    database: harness.database,
    payments,
    stripe: options.stripe ?? stripeFixture(kind),
    mode: 'test' as const,
    retentionSeconds: 24 * 60 * 60,
    now: () => new Date(NOW)
  };
  const cmsRegistry = createCmsRegistry({
    engineVersion: CMS_ENGINE_VERSION,
    modules: [
      coreDependencyModule,
      paymentsDependencyModule,
      stripeCheckoutCmsModule
    ]
  });
  const registry = createServerOperationRegistry(
    cmsRegistry,
    createStripeWebhookOperationRegistrations(dependencies)
  );
  const ports: PublicProtocolGuardPorts = {
    canonicalOrigin: { isSameOrigin: () => true },
    abuseLimiter: { check: async () => ({ allowed: true }) },
    idempotency: {
      claim: async () => ({
        kind: 'claimed' as const,
        claimToken: `claim-${eventId}`,
        correlationId: `stripe-correlation-${eventId}`
      }),
      complete: async () => undefined
    },
    audit: { write: async () => undefined },
    durableHandoff: { verify: async () => true }
  };
  const guarded = await guardPublicProtocolRequest(
    {
      request: new Request('https://example.test/api/stripe/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: signed.raw,
        duplex: 'half'
      } as RequestInit),
      operationId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      registry,
      partition: 'stripe:webhook',
      idempotencyKey: stripeVerifiedWebhookIdentity(signed.verification)!
        .idempotencyKey,
      maxBodyBytes: STRIPE_WEBHOOK_MAX_BODY_BYTES,
      acceptedContentTypes: ['application/json'],
      cookieAuthenticated: false,
      signature: {
        verified: true,
        protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
        keyId: signed.verification.secretVersion
      }
    },
    ports
  );
  if (!guarded.ok)
    throw new Error(`Expected guarded request: ${guarded.response.status}`);
  return invokeGuardedPublicProtocolOperation(
    guarded,
    options.input ?? { verification: signed.verification }
  );
}

async function expectTransient(operation: Promise<unknown>): Promise<void> {
  try {
    await operation;
    throw new Error('Expected a branded transient failure.');
  } catch (error) {
    expect(isStripeWebhookTransientFailure(error)).toBe(true);
    expect(error).toBeInstanceOf(StripeWebhookTransientFailure);
    expect((error as Error).message).toBe(
      'Stripe webhook ingress is temporarily unavailable.'
    );
  }
}

function streamingRequest(
  chunks: readonly Uint8Array[],
  headers: HeadersInit = {}
): Request {
  let index = 0;
  return new Request('https://example.test/api/stripe/webhook', {
    method: 'POST',
    headers,
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = chunks[index++];
        if (chunk) controller.enqueue(chunk);
        else controller.close();
      }
    }),
    duplex: 'half'
  } as RequestInit);
}

describe('Stripe webhook raw body bounds', () => {
  it('handles an absent body, zero bytes, the exact limit, false Content-Length, and over-limit chunks', async () => {
    const absent = await readStripeWebhookRawBody(
      new Request('https://example.test/webhook', { method: 'POST' })
    );
    expect(absent).toEqual({ ok: false, code: 'invalid-body' });

    const zero = await readStripeWebhookRawBody(
      streamingRequest([new Uint8Array(0)]),
      1
    );
    expect(zero).toEqual({ ok: true, body: new Uint8Array() });

    const exact = await readStripeWebhookRawBody(
      streamingRequest(
        [new Uint8Array([1]), new Uint8Array([2]), new Uint8Array([3])],
        { 'content-length': '1' }
      ),
      3
    );
    expect(exact).toEqual({ ok: true, body: new Uint8Array([1, 2, 3]) });

    const overLimit = await readStripeWebhookRawBody(
      streamingRequest([new Uint8Array([1, 2]), new Uint8Array([3, 4])], {
        'content-length': '1'
      }),
      3
    );
    expect(overLimit).toEqual({ ok: false, code: 'oversized' });
  });

  it('collapses a failing request stream to invalid-body without exposing stream errors', async () => {
    const request = new Request('https://example.test/webhook', {
      method: 'POST',
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.error(new Error('raw provider body detail'));
        }
      }),
      duplex: 'half'
    } as RequestInit);
    await expect(readStripeWebhookRawBody(request)).resolves.toEqual({
      ok: false,
      code: 'invalid-body'
    });
  });
});

describe('Stripe webhook operation ingress', () => {
  it('accepts only the genuine verification brand and a context issued by the public guard', async () => {
    const signed = signedVerification(
      webhookEvent(EVENT_TYPES.settled, 'evt_brand')
    );
    expect(isVerifiedStripeWebhookResult(signed.verification)).toBe(true);
    expect(isVerifiedStripeWebhookResult({ ...signed.verification })).toBe(
      false
    );
    expect(stripeVerifiedWebhookIdentity(signed.verification)).toMatchObject({
      eventId: 'evt_brand',
      eventType: EVENT_TYPES.settled,
      secretVersion: 'current'
    });

    const harness = createDurableHarness();
    await expect(
      invokeIngress(harness, 'settled', 'evt_brand-lookalike', {
        input: { verification: { ...signed.verification } }
      })
    ).rejects.toThrow(
      'A verified Stripe webhook operation context is required.'
    );
    expect(harness.receipts).toHaveLength(0);
    expect(harness.jobs).toHaveLength(0);
  });

  it.each([
    ['settled', 'evt_settled', 'collection.settled'],
    ['failed', 'evt_failed', 'collection.failed'],
    ['deferred', 'evt_deferred', undefined]
  ] as const)(
    'records one restricted inbox/outbox handoff for %s evidence',
    async (kind, eventId, eventKind) => {
      const harness = createDurableHarness();
      const result = await invokeIngress(harness, kind, eventId);

      expect(result).toMatchObject({
        code: 'webhook_received',
        proof: { kind: STRIPE_WEBHOOK_DURABLE_PROOF_KIND }
      });
      expect(harness.transactionCount()).toBe(1);
      expect(harness.receipts).toHaveLength(1);
      expect(harness.jobs).toHaveLength(1);
      const receipt = harness.receipts[0];
      const job = harness.jobs[0];
      expect(receipt).toMatchObject({
        source: 'stripe',
        externalEventId: eventId,
        eventType: EVENT_TYPES[kind],
        payloadClassification: 'restricted',
        status: 'accepted'
      });
      expect(job).toMatchObject({
        payloadClassification: 'restricted',
        status: 'queued',
        inboxReceiptId: receipt.id,
        correlationId: `stripe-correlation-${eventId}`
      });
      if (eventKind) {
        expect((receipt.payload as Record<string, unknown>).eventKind).toBe(
          eventKind
        );
      } else {
        expect(
          (receipt.payload as Record<string, unknown>).contractVersion
        ).toBe('stripe-checkout-processing-observation-v1');
        expect(receipt.payload).not.toHaveProperty('providerKey');
      }
      expect(JSON.stringify({ receipt, job })).not.toMatch(
        /raw|signature|checkout\.stripe\.com|customer|address|card|provider-sdk|secret/iu
      );
    }
  );

  it('treats missing local evidence, provider retrieval, and database failures as branded transient errors', async () => {
    const missingHarness = createDurableHarness();
    await expectTransient(
      invokeIngress(missingHarness, 'settled', 'evt_missing', {
        payments: {
          findCollectionAttemptProviderEvidence: vi.fn(async () => null)
        }
      })
    );
    expect(missingHarness.receipts).toHaveLength(0);

    const providerHarness = createDurableHarness();
    await expectTransient(
      invokeIngress(providerHarness, 'settled', 'evt_provider-failure', {
        stripe: stripeFixture(
          'settled',
          {},
          new Error('provider secret and customer detail')
        )
      })
    );
    expect(providerHarness.receipts).toHaveLength(0);

    const databaseHarness = createDurableHarness(
      new Error('database password and raw body')
    );
    await expectTransient(
      invokeIngress(databaseHarness, 'settled', 'evt_database-failure')
    );
    expect(databaseHarness.receipts).toHaveLength(0);
  });

  it('rejects deterministic provider/local evidence mismatch as terminal and keeps the provider detail private', async () => {
    const harness = createDurableHarness();
    await expect(
      invokeIngress(harness, 'settled', 'evt_mismatch', {
        stripe: stripeFixture('settled', { amount_total: 99_999 })
      })
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof Error &&
        error.message ===
          'Stripe webhook evidence conflicts with local payment evidence.' &&
        !error.message.includes('99_999')
    );
    expect(harness.receipts).toHaveLength(0);
    expect(harness.jobs).toHaveLength(0);
  });

  it('deduplicates an exact replay and turns changed normalized evidence into a terminal collision', async () => {
    const harness = createDurableHarness();
    const first = await invokeIngress(harness, 'settled', 'evt_replay');
    const second = await invokeIngress(harness, 'settled', 'evt_replay');
    expect(second).toEqual(first);
    expect(second).toMatchObject({ code: 'webhook_received' });
    expect(harness.receipts).toHaveLength(1);
    expect(harness.jobs).toHaveLength(1);

    await expect(
      invokeIngress(harness, 'settled', 'evt_replay', {
        eventCreated: Math.floor(NOW.getTime() / 1000) + 1
      })
    ).rejects.toThrow(
      'Stripe webhook evidence conflicts with prior ingress evidence.'
    );
    expect(harness.receipts).toHaveLength(1);
    expect(harness.jobs).toHaveLength(1);

    const privateCollision = new DurableWorkCollisionError(
      'private durable collision detail'
    );
    const collisionHarness = createDurableHarness(privateCollision);
    const failure = await invokeIngress(
      collisionHarness,
      'settled',
      'evt_wrapped-collision'
    ).catch((cause: unknown) => cause);
    if (!(failure instanceof Error)) {
      throw new Error('Expected ingress collision to fail with an Error.');
    }
    expect(failure.constructor).toBe(Error);
    expect(failure.name).toBe('Error');
    expect(failure.message).toBe(
      'Stripe webhook evidence conflicts with prior ingress evidence.'
    );
    expect(failure.message).not.toContain('private durable collision detail');
    expect(failure.cause).toBe(privateCollision);
    expect(collisionHarness.receipts).toHaveLength(0);
    expect(collisionHarness.jobs).toHaveLength(0);
  });

  it('keeps unresolved or contradictory Stripe evidence out of durable reconciliation', async () => {
    const cases = [
      {
        name: 'capturable-expiry',
        eventType: 'checkout.session.expired',
        session: { status: 'expired' },
        intent: { status: 'requires_capture' },
        transient: true
      },
      {
        name: 'processing-expiry',
        eventType: 'checkout.session.expired',
        session: { status: 'expired' },
        intent: { status: 'processing' },
        transient: true
      },
      {
        name: 'open-failure',
        eventType: 'checkout.session.async_payment_failed',
        session: { status: 'open' },
        intent: {},
        transient: true
      },
      {
        name: 'wrong-intent',
        eventType: 'checkout.session.async_payment_failed',
        session: {},
        intent: { id: 'pi_unrelated' },
        transient: false
      },
      {
        name: 'malformed-intent',
        eventType: 'checkout.session.expired',
        session: { status: 'expired', payment_intent: {} },
        intent: {},
        transient: false
      },
      {
        name: 'received-money',
        eventType: 'checkout.session.async_payment_failed',
        session: {},
        intent: { amount_received: 1 },
        transient: false
      }
    ] as const;
    for (const scenario of cases) {
      const harness = createDurableHarness();
      const operation = invokeIngress(
        harness,
        'failed',
        `evt_${scenario.name}`,
        {
          eventType: scenario.eventType,
          stripe: stripeFixture(
            'failed',
            scenario.session,
            undefined,
            scenario.intent
          )
        }
      );
      if (scenario.transient) await expectTransient(operation);
      else
        await expect(operation).rejects.toThrow(
          'Stripe webhook evidence conflicts with local payment evidence.'
        );
      expect(harness.receipts, scenario.name).toHaveLength(0);
      expect(harness.jobs, scenario.name).toHaveLength(0);
      expect(harness.transactionCount(), scenario.name).toBe(0);
    }
  });

  it('queues failed reconciliation only after expired-session cancellation is confirmed', async () => {
    const harness = createDurableHarness();
    await invokeIngress(harness, 'failed', 'evt_expired-canceled', {
      eventType: 'checkout.session.expired',
      stripe: stripeFixture('failed', { status: 'expired' }, undefined, {
        status: 'canceled'
      })
    });
    expect(harness.receipts).toHaveLength(1);
    expect(harness.jobs).toHaveLength(1);
    expect(harness.jobs[0]?.payload).toMatchObject({ outcome: 'failed' });
  });
});

describe('Stripe webhook durable handoff verifier', () => {
  it('accepts queued, processing, and completed fast-worker states, including deferred work', async () => {
    const harness = createDurableHarness();
    const received = (await invokeIngress(
      harness,
      'settled',
      'evt_verifier-states'
    )) as {
      readonly proof: { readonly id: string; readonly kind: string };
    };
    const receipt = harness.receipts[0];
    const job = harness.jobs[0];
    const verify = createStripeWebhookDurableHandoffVerifier(harness.database);
    const input = {
      proof: received.proof,
      protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      correlationId: `stripe-correlation-evt_verifier-states`
    };

    for (const status of ['queued', 'processing', 'completed'] as const) {
      job.status = status;
      receipt.status = status === 'completed' ? 'processed' : 'accepted';
      await expect(verify(input)).resolves.toBe(true);
    }

    const deferredHarness = createDurableHarness();
    const deferred = (await invokeIngress(
      deferredHarness,
      'deferred',
      'evt_verifier-deferred'
    )) as {
      readonly proof: { readonly id: string; readonly kind: string };
    };
    await expect(
      createStripeWebhookDurableHandoffVerifier(deferredHarness.database)({
        proof: deferred.proof,
        protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
        correlationId: 'stripe-correlation-evt_verifier-deferred'
      })
    ).resolves.toBe(true);
  });

  it('rejects wrong proof, protocol, correlation, source, event, hashes, classification, linkage, owner, topic, status, and duplicate rows', async () => {
    const harness = createDurableHarness();
    const received = (await invokeIngress(
      harness,
      'settled',
      'evt_verifier-rejections'
    )) as {
      readonly proof: { readonly id: string; readonly kind: string };
    };
    const receipt = harness.receipts[0];
    const job = harness.jobs[0];
    const verify = createStripeWebhookDurableHandoffVerifier(harness.database);
    const base = {
      proof: received.proof,
      protocolId: STRIPE_CHECKOUT_WEBHOOK_OPERATION_ID,
      correlationId: 'stripe-correlation-evt_verifier-rejections'
    };
    const valid = () => verify(base);
    await expect(valid()).resolves.toBe(true);

    const proofKind = {
      ...base,
      proof: { ...base.proof, kind: 'wrong-proof-kind' }
    };
    await expect(verify(proofKind)).resolves.toBe(false);
    await expect(
      verify({ ...base, protocolId: 'wrong.protocol' })
    ).resolves.toBe(false);
    await expect(
      verify({ ...base, correlationId: 'wrong-correlation' })
    ).resolves.toBe(false);

    const receiptSnapshot = { ...receipt };
    const jobSnapshot = { ...job };
    const receiptCases: Array<[string, (row: HarnessRow) => void]> = [
      [
        'source',
        (row) => {
          row.source = 'paypal';
        }
      ],
      [
        'event',
        (row) => {
          row.eventType = 'unsupported.event';
        }
      ],
      [
        'payload hash',
        (row) => {
          row.payloadHash = 'b'.repeat(64);
        }
      ],
      [
        'classification',
        (row) => {
          row.payloadClassification = 'personal';
        }
      ],
      [
        'status',
        (row) => {
          row.status = 'rejected';
        }
      ]
    ];
    for (const [_label, mutate] of receiptCases) {
      Object.assign(receipt, receiptSnapshot);
      Object.assign(job, jobSnapshot);
      mutate(receipt);
      await expect(valid()).resolves.toBe(false);
    }

    const jobCases: Array<[string, (row: HarnessRow) => void]> = [
      [
        'owner',
        (row) => {
          row.owner = 'wrong.owner';
        }
      ],
      [
        'topic',
        (row) => {
          row.topic = 'wrong-topic';
        }
      ],
      [
        'linkage',
        (row) => {
          row.inboxReceiptId = '11111111-1111-4111-8111-111111111111';
        }
      ],
      [
        'hash',
        (row) => {
          row.payloadHash = 'c'.repeat(64);
        }
      ],
      [
        'classification',
        (row) => {
          row.payloadClassification = 'personal';
        }
      ],
      [
        'status',
        (row) => {
          row.status = 'dead';
        }
      ]
    ];
    for (const [_label, mutate] of jobCases) {
      Object.assign(receipt, receiptSnapshot);
      Object.assign(job, jobSnapshot);
      mutate(job);
      await expect(valid()).resolves.toBe(false);
    }

    Object.assign(receipt, receiptSnapshot);
    Object.assign(job, jobSnapshot);
    harness.jobs.push({ ...jobSnapshot });
    await expect(valid()).resolves.toBe(false);
  });
});

describe('Stripe webhook normalization seam', () => {
  it('uses exact fake Stripe retrieval evidence for the processing deferred branch', async () => {
    const event = webhookEvent(EVENT_TYPES.deferred, 'evt_normalize-deferred');
    const signed = signedVerification(event);
    const normalized = await normalizeStripeCheckoutEvent(event, {
      stripe: stripeFixture('deferred'),
      mode: 'test',
      payloadHash: signed.verification.payloadHash,
      expected: {
        amountMinor: 12_345,
        currency: 'PLN',
        clientReferenceId: clientReferenceId(),
        metadata: {
          carlinacms_attempt_id: ATTEMPT_ID,
          carlinacms_correlation_id: CORRELATION_ID,
          carlinacms_obligation_id: OBLIGATION_ID
        }
      }
    });
    expect(normalized).toMatchObject({
      ok: true,
      outcome: 'deferred',
      value: { reason: 'processing' }
    });
  });
});
