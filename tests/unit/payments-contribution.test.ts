import { describe, expect, it, vi } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';

import { dataSubjectRetentionParticipantCollection } from '@carlinacms/core/data-subject-retention';
import {
  paymentCollectionResolutionCapability,
  paymentCollectionStopCapability,
  paymentCancellationCompletionCapability,
  paymentCancellationInspectionCapability,
  paymentObligationProvisioningCapability,
  paymentPriceAdjustmentCapability,
  paymentRefundSettlementCapability,
  paymentProviderAdapterCollection,
  paymentSettlementConsumerCapability,
  type PaymentAttemptResolutionContract,
  type PaymentProviderAdapter,
  type PaymentRefundExecutionContract,
  type PaymentSettlementConsumerContract
} from '@carlinacms/domain-contracts';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  composeSite,
  defineContribution,
  entry,
  provide,
  type SiteComposition,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import { durableWorkHandlerCollection } from '@carlinacms/sveltekit/server/durable-work';
import { paymentsContribution } from '../../packages/modules/payments/src/server/contribution';
import type { PaymentsDatabase } from '../../packages/modules/payments/src/server/database';
import {
  createPaymentsProviderBridge,
  paymentsProviderBridgeCapability,
  type PaymentsService
} from '../../packages/modules/payments/src/server/provider-bridge';
import type { PaymentsRepository } from '../../packages/modules/payments/src/server/contracts';
import {
  PAYMENTS_RECONCILIATION_DURABLE_KEY,
  PAYMENTS_RECONCILIATION_DURABLE_OWNER,
  PAYMENTS_RECONCILIATION_DURABLE_TOPIC
} from '../../packages/modules/payments/src/server/reconciliation-delivery';

/** What the contribution constructor actually received, captured by the mocks. */
const captured = vi.hoisted(() => ({
  routers: [] as {
    attemptResolution: PaymentAttemptResolutionContract;
    refundExecution: PaymentRefundExecutionContract;
  }[],
  resolution: [] as {
    attemptResolution: PaymentAttemptResolutionContract;
  }[],
  completion: [] as {
    refundExecution?: PaymentRefundExecutionContract;
  }[],
  priceAdjustment: [] as {
    systemActorId: string;
    refundExecution?: PaymentRefundExecutionContract;
  }[]
}));

vi.mock(
  '../../packages/modules/payments/src/server/provider-router',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../packages/modules/payments/src/server/provider-router')
      >();
    return {
      ...actual,
      createPaymentProviderRouter: (
        options: Parameters<typeof actual.createPaymentProviderRouter>[0]
      ) => {
        const router = actual.createPaymentProviderRouter(options);
        captured.routers.push(router);
        return router;
      }
    };
  }
);

vi.mock(
  '../../packages/modules/payments/src/server/collection-resolution',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../packages/modules/payments/src/server/collection-resolution')
      >();
    return {
      ...actual,
      createPaymentsCollectionResolutionProvider: (
        options: Parameters<
          typeof actual.createPaymentsCollectionResolutionProvider
        >[0]
      ) => {
        captured.resolution.push(options);
        return actual.createPaymentsCollectionResolutionProvider(options);
      }
    };
  }
);

vi.mock(
  '../../packages/modules/payments/src/server/cancellation-completion',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../packages/modules/payments/src/server/cancellation-completion')
      >();
    return {
      ...actual,
      createPaymentsCancellationCompletionProvider: (
        options: Parameters<
          typeof actual.createPaymentsCancellationCompletionProvider
        >[0]
      ) => {
        captured.completion.push(options);
        return actual.createPaymentsCancellationCompletionProvider(options);
      }
    };
  }
);

vi.mock(
  '../../packages/modules/payments/src/server/price-adjustment',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../packages/modules/payments/src/server/price-adjustment')
      >();
    return {
      ...actual,
      createPaymentsPriceAdjustmentProvider: (
        options: Parameters<
          typeof actual.createPaymentsPriceAdjustmentProvider
        >[0]
      ) => {
        captured.priceAdjustment.push(options);
        return actual.createPaymentsPriceAdjustmentProvider(options);
      }
    };
  }
);

// The composition engine reads no site field here, so a bare stub is faithful.
const site = {} as unknown as SiteDefinition;

const settlementConsumer: PaymentSettlementConsumerContract = Object.freeze({
  async consumeSettlement() {
    return Object.freeze({
      ok: false as const,
      error: Object.freeze({
        code: 'unavailable' as const,
        retryable: true,
        correlationId: 'test.settlement-consumer'
      })
    });
  }
});

const settlementContribution = defineContribution({
  id: 'test.settlement-consumer',
  provides: [paymentSettlementConsumerCapability],
  bind: () => ({
    ports: [provide(paymentSettlementConsumerCapability, settlementConsumer)]
  })
});

const request = Object.freeze({
  attemptId: '541f448e-e096-4338-8b3f-7c05a183b902',
  obligationId: '61bbc9c9-9ff6-4f9c-80e8-e56867c4fc31',
  providerKey: 'fake-provider',
  providerAttemptReference: 'fake-attempt-reference',
  amountMinor: 1_200,
  currency: 'PLN',
  idempotencyKey: 'fake-idempotency-key',
  correlationId: 'fake-correlation'
});

const refund = Object.freeze({
  refundId: '8d5b4a0e-2f6c-4f5b-9a41-6f5e2c7b1d33',
  settlementId: 'b1f0c9f3-6a2d-4a94-8a53-6d1f2e3c4b55',
  correlationId: 'fake-refund-correlation'
});

function fakeDatabase() {
  const transaction = vi.fn();
  // The router's refund lookup and the repository evidence lookup both read it.
  const rows: { settlementId: string; providerKey: string }[] = [];
  const limit = vi.fn(async () => rows);
  const where = vi.fn(() => ({ limit }));
  const from = vi.fn(() => ({ where }));
  const select = vi.fn(() => ({ from }));
  return {
    database: { transaction, select } as unknown as PaymentsDatabase,
    transaction,
    select,
    rows
  };
}

function providerContribution(adapter: PaymentProviderAdapter) {
  return defineContribution({
    id: 'test.payment-provider',
    adds: [paymentProviderAdapterCollection],
    bind: () => ({
      entries: [entry(paymentProviderAdapterCollection, adapter)]
    })
  });
}

function compose(
  contributions: readonly SiteContribution<unknown, unknown>[],
  database: () => unknown
): SiteComposition {
  return composeSite({
    site,
    registry: { hasModule: () => true },
    database,
    contributions
  });
}

/** The seven ledger probes, rendered by the dialect MySQL would use. */
const paymentsStorageProbes = [
  'select 1 from `payments_obligations` limit 1',
  'select 1 from `payments_collection_attempts` limit 1',
  'select 1 from `payments_provider_events` limit 1',
  'select 1 from `payments_settlements` limit 1',
  'select 1 from `payments_refunds` limit 1',
  'select 1 from `payments_disputes` limit 1',
  'select 1 from `payments_transition_audits` limit 1'
];

function probeSql(query: SQL): string {
  return new MySqlDialect().sqlToQuery(query).sql;
}

async function storageHealth(composition: SiteComposition, moduleId: string) {
  const runtime = composition.runtimes.find(
    (candidate) => candidate.moduleId === moduleId
  );
  const health = runtime?.health;
  if (!health) throw new Error(`The composition has no ${moduleId} runtime.`);
  return health();
}

describe('Payments contribution', () => {
  it('declares the neutral Payments capabilities, collections and requirement', () => {
    const contribution = paymentsContribution();
    expect(contribution.id).toBe('@carlinacms/module-payments');
    expect(contribution.moduleId).toBe('payments');
    expect(contribution.provides).toEqual([
      paymentObligationProvisioningCapability,
      paymentCollectionStopCapability,
      paymentCollectionResolutionCapability,
      paymentCancellationCompletionCapability,
      paymentCancellationInspectionCapability,
      paymentPriceAdjustmentCapability,
      paymentRefundSettlementCapability,
      paymentsProviderBridgeCapability
    ]);
    expect(contribution.adds).toEqual([
      dataSubjectRetentionParticipantCollection,
      durableWorkHandlerCollection
    ]);
    expect(contribution.collects).toEqual([paymentProviderAdapterCollection]);
    expect(
      contribution.requires?.map((requirement) => [
        requirement.capability.id,
        requirement.required
      ])
    ).toEqual([['payments.settlement-consumer', true]]);
  });

  it('binds nothing while composing, yet registers its operations', () => {
    const fake = fakeDatabase();
    const database = vi.fn(() => fake.database);
    const routersBefore = captured.routers.length;
    const composition = compose(
      [paymentsContribution(), settlementContribution],
      database
    );

    expect(database).not.toHaveBeenCalled();
    expect(fake.transaction).not.toHaveBeenCalled();
    expect(captured.routers).toHaveLength(routersBefore);
    expect(
      composition.operations
        .map((operation) => operation.id)
        .filter((id) => id.startsWith('payments.'))
    ).toEqual([
      'payments.obligation.read',
      'payments.obligation.create',
      'payments.collection-attempt.begin',
      'payments.refund.request',
      'payments.dispute.record',
      'payments.obligation.cancel'
    ]);
  });

  it('hands the one provider router to resolution and completion', async () => {
    const fake = fakeDatabase();
    const resolveAttempt = vi.fn<
      PaymentAttemptResolutionContract['resolveAttempt']
    >(async () =>
      Object.freeze({ ok: false as const, code: 'conflict' as const })
    );
    const executeRefund = vi.fn<
      PaymentRefundExecutionContract['executeRefund']
    >(async () => Object.freeze({ ok: true as const }));
    const contribution = paymentsContribution();
    const routersBefore = captured.routers.length;
    const composition = compose(
      [
        contribution,
        settlementContribution,
        providerContribution({
          providerKey: 'fake-provider',
          attemptResolution: { resolveAttempt },
          refundExecution: { executeRefund }
        })
      ],
      () => fake.database
    );

    const services = composition.services(contribution);
    expect(services.repository).toBeDefined();
    expect(services.service).toBeDefined();
    expect(captured.routers).toHaveLength(routersBefore + 1);
    const router = captured.routers[captured.routers.length - 1];
    expect(
      captured.resolution[captured.resolution.length - 1].attemptResolution
    ).toBe(router.attemptResolution);
    expect(
      captured.completion[captured.completion.length - 1].refundExecution
    ).toBe(router.refundExecution);
    expect(
      captured.priceAdjustment[captured.priceAdjustment.length - 1]
    ).toMatchObject({
      systemActorId: 'booking-price-adjustment',
      refundExecution: router.refundExecution
    });

    await expect(
      router.attemptResolution.resolveAttempt(request)
    ).resolves.toEqual({ ok: false, code: 'conflict' });
    expect(resolveAttempt).toHaveBeenCalledTimes(1);
    expect(resolveAttempt).toHaveBeenCalledWith(request);

    fake.rows.push({
      settlementId: refund.settlementId,
      providerKey: 'fake-provider'
    });
    await expect(router.refundExecution.executeRefund(refund)).resolves.toEqual(
      {
        ok: true
      }
    );
    expect(executeRefund).toHaveBeenCalledTimes(1);
    expect(executeRefund).toHaveBeenCalledWith(refund);
  });

  it('provides the bridge over the composed repository and service', async () => {
    const fake = fakeDatabase();
    const contribution = paymentsContribution();
    const composition = compose(
      [contribution, settlementContribution],
      () => fake.database
    );
    composition.services(contribution);
    const bridge = composition.container.resolve(
      paymentsProviderBridgeCapability
    );
    expect(typeof bridge.beginCollection).toBe('function');
    await expect(
      bridge.findCollectionAttemptProviderEvidence('stripe', 'missing')
    ).resolves.toBeNull();
    expect(fake.select).toHaveBeenCalled();
  });

  it('publishes the retention participant and the reconciliation handlers', () => {
    const fake = fakeDatabase();
    const contribution = paymentsContribution();
    const composition = compose(
      [contribution, settlementContribution],
      () => fake.database
    );
    expect(
      composition.collect(dataSubjectRetentionParticipantCollection)
    ).toHaveLength(1);
    const handlers = composition.collect(durableWorkHandlerCollection);
    expect(handlers).toHaveLength(1);
    expect(Object.keys(handlers[0])).toEqual([
      PAYMENTS_RECONCILIATION_DURABLE_KEY
    ]);
    expect(PAYMENTS_RECONCILIATION_DURABLE_KEY).toBe(
      `${PAYMENTS_RECONCILIATION_DURABLE_OWNER}:${PAYMENTS_RECONCILIATION_DURABLE_TOPIC}`
    );
    expect(typeof handlers[0][PAYMENTS_RECONCILIATION_DURABLE_KEY]).toBe(
      'function'
    );
  });

  it('probes the seven ledger tables through its storage runtime', async () => {
    const execute = vi.fn<(query: SQL) => Promise<unknown>>(
      async () => undefined
    );
    const composition = compose(
      [paymentsContribution(), settlementContribution],
      () => ({ execute })
    );

    await expect(
      storageHealth(composition, 'payments-storage')
    ).resolves.toEqual([
      {
        id: 'payments.health.storage',
        status: 'ok',
        summary: 'Payments storage is available.'
      }
    ]);
    expect(execute.mock.calls.map(([query]) => probeSql(query))).toEqual(
      paymentsStorageProbes
    );
  });

  it('reports unavailable Payments storage when the probe rejects', async () => {
    const execute = vi.fn<(query: SQL) => Promise<unknown>>(async () => {
      throw new Error('payments_obligations is missing');
    });
    const composition = compose(
      [paymentsContribution(), settlementContribution],
      () => ({ execute })
    );

    const contributions = await storageHealth(composition, 'payments-storage');
    expect(contributions).toEqual([
      {
        id: 'payments.health.storage',
        status: 'error',
        summary: 'Payments storage is unavailable.'
      }
    ]);
    expect(JSON.stringify(contributions)).not.toContain('payments_obligations');
  });
});

describe('Payments provider bridge', () => {
  const methods = [
    'findCollectionAttemptByIdempotency',
    'authorizeCollectionDispatch',
    'findCollectionAttemptProviderEvidence',
    'claimRefundDispatch',
    'completeRefund',
    'failRefund',
    'suspendRefund',
    'reopenRefund'
  ] as const;

  function receiverRepository(receivers: unknown[]): PaymentsRepository {
    const repository: Record<string, unknown> = {};
    for (const name of methods) {
      repository[name] = function (this: unknown): Promise<null> {
        receivers.push(this);
        return Promise.resolve(null);
      };
    }
    // Only the eight bridged methods exist; the bridge reads nothing else.
    return repository as unknown as PaymentsRepository;
  }

  it('calls every repository method with the repository as its receiver', async () => {
    const receivers: unknown[] = [];
    const repository = receiverRepository(receivers);
    // The service is not reached by the repository members.
    const bridge = createPaymentsProviderBridge({
      repository,
      service: {} as PaymentsService
    });

    for (const name of methods) {
      // Arguments are irrelevant to the receiver; the stubs ignore them.
      await (bridge[name] as (...args: unknown[]) => Promise<unknown>)();
    }

    expect(receivers).toHaveLength(methods.length);
    expect(receivers.every((receiver) => receiver === repository)).toBe(true);
  });

  it('refuses a repository without a bridged method when it is built', () => {
    const receivers: unknown[] = [];
    const repository = {
      ...(receiverRepository(receivers) as unknown as Record<string, unknown>),
      suspendRefund: undefined
    } as unknown as PaymentsRepository;

    expect(() =>
      createPaymentsProviderBridge({
        repository,
        service: {} as PaymentsService
      })
    ).toThrow('The Payments repository has no "suspendRefund" method.');
  });
});
