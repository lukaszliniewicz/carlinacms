import { defineCapabilityRequirement } from '@carlinacms/core/capabilities';
import { dataSubjectRetentionParticipantCollection } from '@carlinacms/core/data-subject-retention';
import {
  paymentCancellationCompletionCapability,
  paymentCancellationInspectionCapability,
  paymentCollectionResolutionCapability,
  paymentCollectionStopCapability,
  paymentObligationProvisioningCapability,
  paymentPriceAdjustmentCapability,
  paymentProviderAdapterCollection,
  paymentRefundSettlementCapability,
  paymentSettlementConsumerCapability
} from '@carlinacms/domain-contracts';
import {
  defineContribution,
  entry,
  provide,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import { durableWorkHandlerCollection } from '@carlinacms/sveltekit/server/durable-work';
import { createStorageHealthRuntime } from '@carlinacms/sveltekit/server/storage-health';
import { paymentsCmsModule } from '../definition';
import { createPaymentsCancellationCompletionProvider } from './cancellation-completion';
import { createPaymentsCancellationInspectionProvider } from './cancellation-inspection';
import { createPaymentsCollectionResolutionProvider } from './collection-resolution';
import { createPaymentsCollectionStopProvider } from './collection-stop';
import type { PaymentsRepository } from './contracts';
import type { PaymentsDatabase } from './database';
import {
  paymentsObligations,
  paymentsCollectionAttempts,
  paymentsProviderEvents,
  paymentsSettlements,
  paymentsRefunds,
  paymentsDisputes,
  paymentsTransitionAudits
} from './db-schema';
import { createPaymentsObligationProvisioningProvider } from './obligation-provisioning';
import { createPaymentsOperationRegistrations } from './operations';
import { registerPaymentsMcpOperations, type PaymentsMcpOptions } from './mcp';
import { createPaymentsPriceAdjustmentProvider } from './price-adjustment';
import { createPaymentsPrivacyParticipantRegistration } from './privacy-participant';
import {
  createPaymentsProviderBridge,
  paymentsProviderBridgeCapability,
  type PaymentsService
} from './provider-bridge';
import { createPaymentProviderRouter } from './provider-router';
import { createPaymentsReconciliationDeliveryHandlerRegistry } from './reconciliation-delivery';
import { createPaymentsRefundSettlementProvider } from './refund-settlement';
import { createPaymentsRepository } from './repository';
import { createPaymentsService } from './service';

export interface PaymentsContributionOptions {
  /** Defaults to 'booking-payment-provisioning-worker'. */
  readonly provisioningSystemActorId?: string;
  /** Defaults to 'booking-cancellation'. */
  readonly cancellationSystemActorId?: string;
  /** Defaults to 'booking-price-adjustment'. */
  readonly priceAdjustmentSystemActorId?: string;
  /**
   * Options for the module's MCP tools, such as an installation's
   * `beforeInvoke` constraint, which its other administrative adapters apply
   * too.
   */
  readonly mcp?: PaymentsMcpOptions;
}

export interface PaymentsServices {
  readonly repository: PaymentsRepository;
  readonly service: PaymentsService;
}

/**
 * The provider-neutral Payments module: the ledger service and repository, the
 * obligation, collection-stop, resolution, cancellation and inspection ports,
 * the provider bridge, and the retention and durable-work entries the platform
 * coordinators collect. Payment provider integrations register their adapters
 * into the collection this contribution reads.
 */
export function paymentsContribution(
  options?: PaymentsContributionOptions
): SiteContribution<undefined, PaymentsServices> {
  const cancellationSystemActorId =
    options?.cancellationSystemActorId ?? 'booking-cancellation';
  const priceAdjustmentSystemActorId =
    options?.priceAdjustmentSystemActorId ?? 'booking-price-adjustment';
  return defineContribution<undefined, PaymentsServices>({
    id: '@carlinacms/module-payments',
    moduleId: paymentsCmsModule.id,
    provides: [
      paymentObligationProvisioningCapability,
      paymentCollectionStopCapability,
      paymentCollectionResolutionCapability,
      paymentCancellationCompletionCapability,
      paymentCancellationInspectionCapability,
      paymentPriceAdjustmentCapability,
      paymentRefundSettlementCapability,
      paymentsProviderBridgeCapability
    ],
    adds: [
      dataSubjectRetentionParticipantCollection,
      durableWorkHandlerCollection
    ],
    requires: [
      defineCapabilityRequirement(paymentSettlementConsumerCapability)
    ],
    collects: [paymentProviderAdapterCollection],
    bind: (context) => {
      const database = context.database<PaymentsDatabase>();
      const repository = createPaymentsRepository({ database });
      const service = createPaymentsService({ repository });
      const settlementConsumer = context.port(
        paymentSettlementConsumerCapability
      );
      const provisioning = createPaymentsObligationProvisioningProvider({
        service,
        systemActorId:
          options?.provisioningSystemActorId ??
          'booking-payment-provisioning-worker'
      });
      const collectionStop = createPaymentsCollectionStopProvider({
        database,
        systemActorId: cancellationSystemActorId
      });
      const router = createPaymentProviderRouter({
        database,
        adapters: context.collect(paymentProviderAdapterCollection)
      });
      const collectionResolution = createPaymentsCollectionResolutionProvider({
        database,
        systemActorId: cancellationSystemActorId,
        collectionStop,
        settlementConsumer,
        attemptResolution: router.attemptResolution
      });
      const cancellationCompletion =
        createPaymentsCancellationCompletionProvider({
          database,
          systemActorId: cancellationSystemActorId,
          collectionResolution,
          refundExecution: router.refundExecution
        });
      const cancellationInspection =
        createPaymentsCancellationInspectionProvider({ database });
      const priceAdjustment = createPaymentsPriceAdjustmentProvider({
        database,
        systemActorId: priceAdjustmentSystemActorId,
        refundExecution: router.refundExecution
      });
      const refundSettlement = createPaymentsRefundSettlementProvider({
        database,
        refundExecution: router.refundExecution
      });
      const bridge = createPaymentsProviderBridge({ repository, service });
      return {
        services: Object.freeze({ repository, service }),
        ports: [
          provide(paymentObligationProvisioningCapability, provisioning),
          provide(paymentCollectionStopCapability, collectionStop),
          provide(paymentCollectionResolutionCapability, collectionResolution),
          provide(
            paymentCancellationCompletionCapability,
            cancellationCompletion
          ),
          provide(
            paymentCancellationInspectionCapability,
            cancellationInspection
          ),
          provide(paymentPriceAdjustmentCapability, priceAdjustment),
          provide(paymentRefundSettlementCapability, refundSettlement),
          provide(paymentsProviderBridgeCapability, bridge)
        ],
        entries: [
          entry(
            dataSubjectRetentionParticipantCollection,
            createPaymentsPrivacyParticipantRegistration()
          ),
          entry(
            durableWorkHandlerCollection,
            createPaymentsReconciliationDeliveryHandlerRegistry({
              repository,
              service,
              settlementConsumer
            })
          )
        ]
      };
    },
    // Every action the admin screens offer is reachable through MCP for the
    // same role; each tool still needs its operation's own scopes.
    mcpOperations: () => (server, credential, site, registry) =>
      registerPaymentsMcpOperations(
        server,
        credential,
        site,
        registry,
        options?.mcp
      ),
    operations: (lazy) =>
      createPaymentsOperationRegistrations({
        service: lazy.services.service,
        repository: lazy.services.repository
      }),
    runtimes: (lazy) => [
      createStorageHealthRuntime({
        moduleId: 'payments-storage',
        id: 'payments.health.storage',
        label: 'Payments',
        database: () => lazy.database<PaymentsDatabase>(),
        tables: [
          paymentsObligations,
          paymentsCollectionAttempts,
          paymentsProviderEvents,
          paymentsSettlements,
          paymentsRefunds,
          paymentsDisputes,
          paymentsTransitionAudits
        ]
      })
    ]
  });
}
