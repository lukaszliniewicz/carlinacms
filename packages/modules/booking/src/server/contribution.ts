import { defineCapabilityRequirement } from '@carlinacms/core/capabilities';
import {
  availabilityConstraintConsumerCapability,
  availabilityPublicationSourceCapability,
  legalReceiptCapability,
  outboundCommunicationTimelineCapability,
  partyDirectoryCapability,
  paymentCancellationCompletionCapability,
  paymentCancellationInspectionCapability,
  paymentPriceAdjustmentCapability,
  paymentRefundSettlementCapability,
  paymentCollectionCapabilityV2,
  paymentCollectionPolicyCapability,
  paymentCollectionResolutionCapability,
  paymentCollectionStopCapability,
  paymentObligationProvisioningCapability,
  paymentSettlementConsumerCapability
} from '@carlinacms/domain-contracts';
import { dataSubjectRetentionParticipantCollection } from '@carlinacms/core/data-subject-retention';
import type { AdminContributedScreen } from '@carlinacms/sveltekit/server/admin/router';
import {
  defineContribution,
  entry,
  provide,
  type CollectionEntry,
  type SiteContribution
} from '@carlinacms/sveltekit/server/composition';
import { durableWorkHandlerCollection } from '@carlinacms/sveltekit/server/durable-work';
import {
  publicProtocolAbuseProofCapability,
  publicProtocolAbuseProofProtocolCollection
} from '@carlinacms/sveltekit/server/operations/abuse-proof';
import { createSmtpMailDelivery } from '@carlinacms/sveltekit/server/mail';
import { requireAdmin } from '@carlinacms/sveltekit/server/permissions';
import { createStorageHealthRuntime } from '@carlinacms/sveltekit/server/storage-health';
import type { PublicProtocolDatabase } from '@carlinacms/sveltekit/server/operations/public-protocol-infrastructure';
import { BOOKING_PUBLIC_RESERVATION_FORM_FIELDS } from '../public/contracts';
import { bookingCmsModule } from '../definition';
import { createAdminBookingCancellationActions } from './admin-cancellation';
import { createAdminBookingPriceActions } from './admin-price-adjustments';
import { createAdminBookingRefundActions } from './admin-refund-settlement';
import { loadAdminBookingCommunication } from './admin-communication';
import {
  createAdminBookingReservationActions,
  loadAdminBookingReservations
} from './admin-reservations';
import {
  createBookingAvailabilityConstraintProvider,
  createBookingAvailabilityPublicationProvider
} from './calendar-availability';
import { createBookingCancellationHandlerRegistry } from './cancellation-delivery';
import { createBookingCancellationPreflight } from './cancellation-preflight';
import type { BookingStaffCancellationBinding } from './cancellation-operations';
import { createBookingCancellationService } from './cancellation-requests';
import { createBookingRefundReviewHandlerRegistry } from './cancellation-refund-review';
import { createBookingCancellationStatusReader } from './cancellation-status';
import {
  createBookingPriceAdjustmentHandlerRegistry,
  enqueueBookingPriceRefundNotice
} from './price-adjustment-delivery';
import {
  createBookingPriceAdjustmentService,
  type BookingPriceAdjustmentService
} from './price-adjustments';
import {
  createBookingRefundSettlementService,
  type BookingRefundSettlementService
} from './refund-settlement';
import type { BookingCommunicationPresentationFactory } from './communication-presentation';
import type { BookingCommunicationTemplateResolver } from './communication-presentation';
import { createBookingCommunicationDeliveryHandlerRegistry } from './communication-delivery';
import type { NormalizedBookingCommunicationDispatchConfiguration } from './communication-dispatch';
import { listBookingCommunicationDeliveryStatus } from './communication-status';
import {
  readBookingConfiguration,
  type BookingConfiguration
} from './configuration';
import type {
  BookingAdminService,
  BookingPublicReservationResumeResolution,
  BookingPublicReservationResumeService,
  BookingReservationIntakeService,
  BookingRepository,
  BookingResult
} from './contracts';
import type { BookingDatabase } from './database';
import {
  bookingResources,
  bookingAvailabilityBlocks,
  bookingPricingPlans,
  bookingPricingRules,
  bookingCommandReceipts,
  bookingQuotes,
  bookingHolds,
  bookingReservationAdjustments,
  bookingReservations,
  bookingReservationPolicies,
  bookingReservationIntakes,
  bookingReservationGuestSnapshots,
  bookingReservationSpecialWishes,
  bookingReservationLegalReceiptSnapshots,
  bookingPrivacyActions,
  bookingPrivacyActionBlockers,
  bookingPartyLegalHoldStates,
  bookingReservationRetainedLegalEvidence,
  bookingPublicReservationCompletionProofs,
  bookingPublicReservationResumeFlows,
  bookingPaymentHolds,
  bookingPaymentSchedules,
  bookingPaymentScheduleItems,
  bookingPaymentSettlementReceipts,
  bookingPaymentReconciliationCases,
  bookingCancellationRequests,
  bookingCommunicationDispatches
} from './db-schema';
import { createBookingOperationRegistrations } from './operations';
import { registerBookingMcpOperations, type BookingMcpOptions } from './mcp';
import {
  issueBookingPaymentCollectionSelectionForPolicy,
  type BookingPaymentCollectionSelection
} from './payment-collection';
import { createBookingPaymentSettlementConsumer } from './payment-domain';
import { createBookingPaymentProvisioningHandlerRegistry } from './payment-provisioning-delivery';
import { createBookingPaymentRepository } from './payment-repository';
import { createBookingPrivacyParticipantComposition } from './privacy-participant';
import {
  createBookingPublicPaymentCoordinator,
  isBookingPublicPaymentTransientFailure,
  type BookingPublicPaymentCoordinator
} from './public-payment-coordinator';
import {
  readBookingPublicReservationConfiguration,
  type BookingPublicReservationConfiguration
} from './public-reservation-configuration';
import {
  createBookingPublicReservationConfirmCoordinator,
  createBookingPublicReservationCoordinator,
  createBookingPublicReservationOfferCoordinator,
  createBookingPublicReservationPreparePaymentDetailsCoordinator,
  isBookingPublicReservationTransientFailure
} from './public-reservation-coordinator';
import type {
  BookingPublicReservationConfirmOperationBinding,
  BookingPublicReservationOfferOperationBinding,
  BookingPublicReservationOperationBinding,
  BookingPublicReservationPaymentOperationBinding,
  BookingPublicReservationPreparePaymentDetailsOperationBinding
} from './public-operation';
import { createBookingRepository } from './repository';
import { bookingApplicationRuntime } from './runtime';
import {
  BOOKING_ABUSE_PROTOCOL_IDS,
  createBookingAbuseProtection,
  type BookingAbuseProtection
} from './public-abuse-protection';
import type { BookingPaymentCommunicationPolicyResolver } from './scheduled-communication-contracts';
import {
  createBookingScheduledCommunicationDeliveryHandlerRegistry,
  type BookingScheduledCommunicationDeliveryHandlerOptions
} from './scheduled-communication-delivery';
import {
  createBookingAdminService,
  createBookingPublicReservationPreparationService,
  createBookingPublicReservationResumeService,
  createBookingReservationIntakeService
} from './service';

/** The payment schedule repository one Booking installation composes. */
type BookingPaymentRepository = ReturnType<
  typeof createBookingPaymentRepository
>;

/** The durable cancellation service one Booking installation composes. */
type BookingCancellationService = ReturnType<
  typeof createBookingCancellationService
>;

/** The refusal the service already gives a flow with no safe continuation. */
const bookingRecordNotFound = Object.freeze({
  ok: false as const,
  status: 404 as const,
  code: 'not-found' as const,
  message: 'Booking record was not found.'
});

export interface BookingContributionOptions {
  /**
   * Offer the guest reservation flow. It reads the BOOKING_PUBLIC_*
   * variables and needs CRM's party directory and Consent's legal receipts.
   */
  readonly publicReservation?: boolean;
  /**
   * Take payments through the Payments module: Booking provides the
   * settlement consumer and uses Payments' provisioning, stop and inspection
   * ports. With hosted payment collection composed, cancellations also
   * resolve collections and complete refunds, and the guest flow gains its
   * payment steps.
   */
  readonly payments?: boolean;
  /** Wraps the Booking repository, for an installation's own stay rules. */
  readonly decorateRepository?: (
    repository: BookingRepository
  ) => BookingRepository;
  /** Presents guest communications, for example per-locale templates. */
  readonly communicationPresentation?: BookingCommunicationPresentationFactory;
  /** Resolves communication templates in the worker. */
  readonly communicationTemplateResolver?: BookingCommunicationTemplateResolver;
  /** Decides scheduled payment communications. */
  readonly paymentCommunicationPolicy?: BookingPaymentCommunicationPolicyResolver;
  /** Adds the scheduled communication worker topic. */
  readonly scheduledCommunication?: {
    readonly isPolicyEnabled: NonNullable<
      BookingScheduledCommunicationDeliveryHandlerOptions['isPolicyEnabled']
    >;
  };
  /**
   * Options for the module's MCP tools, such as an installation's
   * `beforeInvoke` constraint, which its other administrative adapters apply
   * too.
   */
  readonly mcp?: BookingMcpOptions;
}

export interface BookingContributionConfiguration {
  readonly booking: BookingConfiguration;
  readonly publicReservation: BookingPublicReservationConfiguration | undefined;
  /** BOOKING_STAFF_CANCELLATION_ENABLED is exactly 'true' (payments only). */
  readonly staffCancellationEnabled: boolean;
}

/** One locale's public reservation runtime; the base one has no locale. */
export interface BookingPublicReservationRuntime {
  readonly configuration: BookingPublicReservationConfiguration;
  readonly resume: BookingPublicReservationResumeService;
  readonly binding: BookingPublicReservationOperationBinding;
  readonly offerBinding: BookingPublicReservationOfferOperationBinding;
  readonly confirmBinding: BookingPublicReservationConfirmOperationBinding;
  /** Present with payments and hosted payment collection. */
  readonly payment:
    | {
        readonly detailsBinding: BookingPublicReservationPreparePaymentDetailsOperationBinding;
        readonly binding: BookingPublicReservationPaymentOperationBinding;
        readonly coordinator: BookingPublicPaymentCoordinator;
        /** Undefined while the provider has hosted payment switched off. */
        readonly collectionSelection:
          BookingPaymentCollectionSelection | undefined;
      }
    | undefined;
}

export interface BookingServices {
  readonly repository: BookingRepository;
  readonly admin: BookingAdminService;
  readonly intake: BookingReservationIntakeService;
  /** Changes a reservation's price or party after booking. */
  readonly priceAdjustments: BookingPriceAdjustmentService;
  /** The communication dispatch settings Booking read, for an installation's own scheduled communications. */
  readonly communication: NormalizedBookingCommunicationDispatchConfiguration;
  readonly payments:
    | {
        readonly repository: BookingPaymentRepository;
        readonly settlementConsumer: ReturnType<
          typeof createBookingPaymentSettlementConsumer
        >;
        readonly cancellation: BookingCancellationService;
        readonly staffCancellation: BookingStaffCancellationBinding | undefined;
        /** Settles refunds that the payment provider never confirmed. */
        readonly refundSettlement: BookingRefundSettlementService;
      }
    | undefined;
  readonly publicReservation:
    | {
        readonly configuration: BookingPublicReservationConfiguration;
        readonly abuse: BookingAbuseProtection;
        runtime(locale?: string): BookingPublicReservationRuntime;
      }
    | undefined;
}

/**
 * The guest flow's runtime for a locale, or for the base policy without one.
 * A route that serves the flow calls this; it throws when Booking is listed
 * without `publicReservation`, which is a composition error.
 */
export function bookingPublicReservationRuntime(
  services: BookingServices,
  locale?: string
): BookingPublicReservationRuntime {
  if (!services.publicReservation) {
    throw new Error('Booking is listed without its public reservation flow.');
  }
  return services.publicReservation.runtime(locale);
}

/**
 * Booking's payment repository. A route that serves the payment steps calls
 * this; it throws when Booking is listed without `payments`, which is a
 * composition error.
 */
export function bookingPaymentRepository(
  services: BookingServices
): BookingPaymentRepository {
  if (!services.payments) {
    throw new Error('Booking is listed without payments.');
  }
  return services.payments.repository;
}

/**
 * Booking's abuse protection for the public guest flow. A route that serves
 * the flow calls this; it throws when Booking is listed without
 * `publicReservation`, which is a composition error.
 */
export function bookingAbuseProtection(
  services: BookingServices
): BookingAbuseProtection {
  if (!services.publicReservation) {
    throw new Error('Booking is listed without its public reservation flow.');
  }
  return services.publicReservation.abuse;
}

/** The operation form domain names; only the locale field selects a runtime. */
function guestLocale(
  entries: readonly { readonly name: string; readonly value: string }[]
): string {
  const matches = entries.filter(
    (entry) => entry.name === BOOKING_PUBLIC_RESERVATION_FORM_FIELDS.locale
  );
  if (matches.length !== 1)
    throw new Error('Booking public reservation locale is invalid.');
  return matches[0]!.value;
}

/** The one refusal a payment continuation becomes without payment steps. */
function withoutPaymentContinuation<
  TResolution extends BookingPublicReservationResumeResolution
>(result: BookingResult<TResolution>): BookingResult<TResolution> {
  if (!result.ok) return result;
  const review = result.data.review;
  return review.nextAction === 'confirm' ? result : bookingRecordNotFound;
}

/**
 * Resolve one public binding for an operation. The module treats a thrown
 * resolver as inert, so an installation without the runtime refuses instead.
 */
function resolvedBinding<TBinding>(binding: TBinding | undefined): TBinding {
  if (binding === undefined)
    throw new Error('The public Booking operation is not composed.');
  return binding;
}

/**
 * Without payment steps, a review that continues to payment has no safe
 * continuation, as the no-payment starter has always treated it.
 */
function confirmOnlyResume(
  resume: BookingPublicReservationResumeService
): BookingPublicReservationResumeService {
  const service: BookingPublicReservationResumeService = {
    preparePublicReservationResume: (input) =>
      resume.preparePublicReservationResume(input),
    resolvePublicReservationResume: async (token, locale) =>
      withoutPaymentContinuation(
        await resume.resolvePublicReservationResume(token, locale)
      ),
    resolvePublicReservationResumeCarrier: async (carrier, locale) =>
      withoutPaymentContinuation(
        await resume.resolvePublicReservationResumeCarrier(carrier, locale)
      ),
    recoverPublicReservationResumeCompletion: (token, locale, correlationId) =>
      resume.recoverPublicReservationResumeCompletion(
        token,
        locale,
        correlationId
      ),
    verifyPublicReservationResumeHandoff: (input, actor) =>
      resume.verifyPublicReservationResumeHandoff(input, actor),
    revokePublicReservationResume: (carrier, requestId) =>
      resume.revokePublicReservationResume(carrier, requestId),
    materializeExpiredPublicReservationResumes: (limit) =>
      resume.materializeExpiredPublicReservationResumes(limit),
    pruneTerminalPublicReservationResumes: (retentionSeconds, limit) =>
      resume.pruneTerminalPublicReservationResumes(retentionSeconds, limit)
  };
  return Object.freeze(service);
}

/**
 * The private Booking module: the resource, pricing, quote, hold, reservation
 * and intake repositories and services, the optional guest reservation flow,
 * and the optional payments path through the Payments module.
 */
export function bookingContribution(
  options?: BookingContributionOptions
): SiteContribution<BookingContributionConfiguration, BookingServices> {
  const payments = options?.payments === true;
  return defineContribution<BookingContributionConfiguration, BookingServices>({
    id: '@carlinacms/module-booking',
    moduleId: bookingCmsModule.id,
    provides: [
      availabilityConstraintConsumerCapability,
      availabilityPublicationSourceCapability,
      ...(payments ? [paymentSettlementConsumerCapability] : [])
    ],
    adds: [
      dataSubjectRetentionParticipantCollection,
      durableWorkHandlerCollection,
      ...(options?.publicReservation
        ? [publicProtocolAbuseProofProtocolCollection]
        : [])
    ],
    requires: [
      defineCapabilityRequirement(outboundCommunicationTimelineCapability),
      ...(options?.publicReservation
        ? [
            defineCapabilityRequirement(partyDirectoryCapability),
            defineCapabilityRequirement(legalReceiptCapability),
            defineCapabilityRequirement(publicProtocolAbuseProofCapability)
          ]
        : []),
      ...(payments
        ? [
            defineCapabilityRequirement(
              paymentObligationProvisioningCapability
            ),
            defineCapabilityRequirement(paymentCollectionStopCapability),
            defineCapabilityRequirement(
              paymentCancellationInspectionCapability
            ),
            defineCapabilityRequirement(paymentPriceAdjustmentCapability),
            defineCapabilityRequirement(paymentRefundSettlementCapability),
            defineCapabilityRequirement(paymentCollectionCapabilityV2, false),
            defineCapabilityRequirement(
              paymentCollectionResolutionCapability,
              false
            ),
            defineCapabilityRequirement(
              paymentCancellationCompletionCapability,
              false
            ),
            defineCapabilityRequirement(
              paymentCollectionPolicyCapability,
              false
            )
          ]
        : [])
    ],
    configure: (context) => {
      const booking = readBookingConfiguration(
        context.environment,
        context.claimKeys
      );
      const publicReservation = options?.publicReservation
        ? readBookingPublicReservationConfiguration(
            context.environment,
            context.claimKeys,
            {
              resumeCookieSameSite:
                payments && context.provided(paymentCollectionCapabilityV2)
                  ? 'lax'
                  : 'strict'
            }
          )
        : undefined;
      return Object.freeze({
        booking,
        publicReservation,
        staffCancellationEnabled:
          payments &&
          context.environment.BOOKING_STAFF_CANCELLATION_ENABLED === 'true'
      });
    },
    bind: (context) => {
      const configuration = context.configuration;
      const database = context.database<BookingDatabase>();
      const communication = configuration.booking.communication;
      const hosted =
        payments &&
        context.optionalPort(paymentCollectionCapabilityV2) !== undefined;
      const repositoryBase = createBookingRepository(database, {
        communication,
        ...(options?.communicationPresentation
          ? { communicationPresentation: options.communicationPresentation }
          : {})
      });
      // One repository serves every service, exactly as an installation
      // composes it.
      const repository = options?.decorateRepository
        ? options.decorateRepository(repositoryBase)
        : repositoryBase;
      const admin = createBookingAdminService({ database, repository });
      const intake = createBookingReservationIntakeService({
        database,
        evidenceProtector: configuration.booking.intakeEvidenceProtector,
        repository
      });
      const privacy = createBookingPrivacyParticipantComposition({
        database,
        legalHoldReasonCode: configuration.booking.legalHoldReasonCode
      });

      const mailDelivery = createSmtpMailDelivery(
        context.site.mail.defaultFrom
      );
      const crmTimeline = context.port(outboundCommunicationTimelineCapability);
      const entries: CollectionEntry[] = [
        entry(dataSubjectRetentionParticipantCollection, privacy.registration)
      ];
      entries.push(
        entry(
          durableWorkHandlerCollection,
          createBookingCommunicationDeliveryHandlerRegistry({
            database,
            crmTimeline,
            mailDelivery,
            ...(options?.communicationTemplateResolver
              ? { templateResolver: options.communicationTemplateResolver }
              : {})
          })
        )
      );
      const scheduledCommunication = options?.scheduledCommunication;
      if (scheduledCommunication) {
        entries.push(
          entry(
            durableWorkHandlerCollection,
            createBookingScheduledCommunicationDeliveryHandlerRegistry({
              database,
              crmTimeline,
              mailDelivery,
              isPolicyEnabled: scheduledCommunication.isPolicyEnabled
            })
          )
        );
      }

      const priceAdjustments = createBookingPriceAdjustmentService({
        database,
        ...(payments
          ? {
              payments: context.port(paymentPriceAdjustmentCapability),
              onRefundFailed: (tx, row, now, occurrence) =>
                enqueueBookingPriceRefundNotice(
                  tx,
                  row,
                  now,
                  'failure',
                  occurrence
                ),
              onRefundFound: (tx, row, now, { amountMinor, occurrence }) =>
                enqueueBookingPriceRefundNotice(
                  tx,
                  row,
                  now,
                  'found',
                  occurrence,
                  amountMinor
                )
            }
          : {})
      });
      let paymentServices: BookingServices['payments'];
      let paymentRepository: BookingPaymentRepository | undefined;
      if (payments) {
        paymentRepository = createBookingPaymentRepository(database, {
          communication,
          ...(options?.communicationPresentation
            ? { communicationPresentation: options.communicationPresentation }
            : {}),
          ...(options?.paymentCommunicationPolicy
            ? {
                paymentCommunication: {
                  communication,
                  resolvePolicy: options.paymentCommunicationPolicy
                }
              }
            : {}),
          obligationProvisioning: context.port(
            paymentObligationProvisioningCapability
          )
        });
        const settlementConsumer =
          createBookingPaymentSettlementConsumer(paymentRepository);
        const cancellation = createBookingCancellationService({
          database,
          communication,
          priceAdjustments,
          collectionStop: context.port(paymentCollectionStopCapability),
          ...(hosted
            ? {
                collectionResolution: context.port(
                  paymentCollectionResolutionCapability
                ),
                cancellationCompletion: context.port(
                  paymentCancellationCompletionCapability
                ),
                refundReview: true
              }
            : {})
        });
        const staffCancellation = configuration.staffCancellationEnabled
          ? Object.freeze({
              preview: createBookingCancellationPreflight({
                database,
                payments: context.port(paymentCancellationInspectionCapability)
              }),
              request: cancellation.requestCancellation,
              read: createBookingCancellationStatusReader({ database })
            })
          : undefined;
        paymentServices = Object.freeze({
          repository: paymentRepository,
          settlementConsumer,
          cancellation,
          staffCancellation,
          refundSettlement: createBookingRefundSettlementService({
            database,
            payments: context.port(paymentRefundSettlementCapability)
          })
        });
        entries.push(
          entry(
            durableWorkHandlerCollection,
            createBookingCancellationHandlerRegistry(cancellation)
          ),
          entry(
            durableWorkHandlerCollection,
            createBookingPriceAdjustmentHandlerRegistry({
              database,
              service: priceAdjustments,
              communication,
              mailDelivery
            })
          ),
          ...(hosted
            ? [
                entry(
                  durableWorkHandlerCollection,
                  createBookingRefundReviewHandlerRegistry({
                    database,
                    communication,
                    mailDelivery,
                    cancellationCompletion: context.port(
                      paymentCancellationCompletionCapability
                    )
                  })
                )
              ]
            : []),
          entry(
            durableWorkHandlerCollection,
            createBookingPaymentProvisioningHandlerRegistry(paymentRepository)
          )
        );
      }

      const publicReservationConfiguration = configuration.publicReservation;
      let publicReservation: BookingServices['publicReservation'];
      if (publicReservationConfiguration) {
        const partyDirectory = context.port(partyDirectoryCapability);
        const legalReceipts = context.port(legalReceiptCapability);
        const abuse = createBookingAbuseProtection({
          configuration: publicReservationConfiguration,
          database: context.database<PublicProtocolDatabase>(),
          provider: context.port(publicProtocolAbuseProofCapability)
        });
        entries.push(
          ...BOOKING_ABUSE_PROTOCOL_IDS.map((protocolId) =>
            entry(
              publicProtocolAbuseProofProtocolCollection,
              Object.freeze({ protocolId })
            )
          )
        );
        const paymentSteps = payments && hosted;
        const paymentPolicySource = paymentSteps
          ? context.port(paymentCollectionPolicyCapability)
          : undefined;
        const runtimes = new Map<
          string | undefined,
          BookingPublicReservationRuntime
        >();
        const runtime = (locale?: string): BookingPublicReservationRuntime => {
          const policy =
            locale === undefined
              ? publicReservationConfiguration.policy
              : publicReservationConfiguration.policyForLocale(locale);
          if (!policy)
            throw new Error(
              'Booking public reservation locale is not configured.'
            );
          // The locale comes from the guest's form. Every locale the base
          // policy serves shares the base runtime, so only the configured
          // locales (at most twelve) get runtimes of their own and arbitrary
          // strings cannot grow the cache.
          const key =
            policy === publicReservationConfiguration.policy
              ? undefined
              : locale;
          const cached = runtimes.get(key);
          if (cached) return cached;
          const runtimeConfiguration = Object.freeze({
            ...publicReservationConfiguration,
            policy
          });
          const baseResume = createBookingPublicReservationResumeService({
            database,
            repository,
            systemActor: runtimeConfiguration.systemActor,
            pricingPaymentMode: runtimeConfiguration.pricingPaymentMode,
            publicHoldDurationSeconds:
              runtimeConfiguration.publicHoldDurationSeconds
          });
          // Without payment steps a payment continuation has no destination.
          const resume = paymentSteps
            ? baseResume
            : confirmOnlyResume(baseResume);
          const preparation = createBookingPublicReservationPreparationService({
            database,
            repository,
            systemActor: runtimeConfiguration.systemActor,
            pricingPaymentMode: runtimeConfiguration.pricingPaymentMode,
            publicHoldDurationSeconds:
              runtimeConfiguration.publicHoldDurationSeconds
          });
          const submitter = createBookingPublicReservationCoordinator({
            policy,
            resourceResolver: runtimeConfiguration.resourceResolver,
            partyDirectory,
            legalReceipts,
            preparation,
            intake,
            systemActor: runtimeConfiguration.systemActor
          });
          const offerSubmitter = createBookingPublicReservationOfferCoordinator(
            {
              resourceResolver: runtimeConfiguration.resourceResolver,
              resume,
              resumeTokenIssuer: runtimeConfiguration.publicResume
            }
          );
          const confirmSubmitter =
            createBookingPublicReservationConfirmCoordinator({
              policy,
              resourceResolver: runtimeConfiguration.resourceResolver,
              partyDirectory,
              legalReceipts,
              resume,
              intake,
              systemActor: runtimeConfiguration.systemActor
            });
          let payment: BookingPublicReservationRuntime['payment'];
          if (paymentSteps && paymentRepository && paymentPolicySource) {
            const detailsSubmitter =
              createBookingPublicReservationPreparePaymentDetailsCoordinator({
                policy,
                resourceResolver: runtimeConfiguration.resourceResolver,
                partyDirectory,
                legalReceipts,
                resume,
                paymentRepository
              });
            const coordinator = createBookingPublicPaymentCoordinator({
              repository: paymentRepository,
              checkoutOrigins: paymentPolicySource.readCheckoutOrigins()
            });
            const collectionPolicy = paymentPolicySource.readCollectionPolicy();
            payment = Object.freeze({
              detailsBinding: Object.freeze({
                policy,
                submitter: detailsSubmitter,
                isTransientFailure: isBookingPublicReservationTransientFailure
              }),
              binding: Object.freeze({
                submitter: coordinator.submitter,
                isTransientFailure: isBookingPublicPaymentTransientFailure
              }),
              coordinator,
              collectionSelection:
                collectionPolicy === undefined
                  ? undefined
                  : issueBookingPaymentCollectionSelectionForPolicy(
                      collectionPolicy
                    )
            });
          }
          const built: BookingPublicReservationRuntime = Object.freeze({
            configuration: runtimeConfiguration,
            resume,
            binding: Object.freeze({
              policy,
              submitter,
              isTransientFailure: isBookingPublicReservationTransientFailure
            }),
            offerBinding: Object.freeze({
              submitter: offerSubmitter,
              isTransientFailure: isBookingPublicReservationTransientFailure
            }),
            confirmBinding: Object.freeze({
              policy,
              submitter: confirmSubmitter,
              isTransientFailure: isBookingPublicReservationTransientFailure
            }),
            payment
          });
          runtimes.set(key, built);
          return built;
        };
        publicReservation = Object.freeze({
          configuration: publicReservationConfiguration,
          abuse,
          runtime
        });
      }

      const services: BookingServices = Object.freeze({
        priceAdjustments,
        repository,
        admin,
        intake,
        communication,
        payments: paymentServices,
        publicReservation
      });

      return {
        services,
        ports: [
          provide(
            availabilityConstraintConsumerCapability,
            createBookingAvailabilityConstraintProvider({ database }).value
          ),
          provide(
            availabilityPublicationSourceCapability,
            createBookingAvailabilityPublicationProvider({ database }).value
          ),
          ...(paymentServices
            ? [
                provide(
                  paymentSettlementConsumerCapability,
                  paymentServices.settlementConsumer
                )
              ]
            : [])
        ],
        entries
      };
    },
    operations: (lazy) =>
      createBookingOperationRegistrations(lazy.services.admin, {
        priceAdjustments: () => lazy.resolve().priceAdjustments,
        refundSettlement: () => lazy.resolve().payments?.refundSettlement,
        communicationStatus: (input) =>
          listBookingCommunicationDeliveryStatus(
            lazy.database<BookingDatabase>(),
            input
          ),
        staffCancellation: {
          resolveBinding: () => lazy.resolve().payments?.staffCancellation
        },
        publicReservation: {
          resolveBinding: (input) =>
            resolvedBinding(
              lazy
                .resolve()
                .publicReservation?.runtime(guestLocale(input.entries)).binding
            )
        },
        publicReservationOffer: {
          resolveBinding: (input) =>
            resolvedBinding(
              lazy
                .resolve()
                .publicReservation?.runtime(guestLocale(input.entries))
                .offerBinding
            )
        },
        publicReservationConfirm: {
          resolveBinding: (input) =>
            resolvedBinding(
              lazy
                .resolve()
                .publicReservation?.runtime(guestLocale(input.entries))
                .confirmBinding
            )
        },
        publicReservationPreparePaymentDetails: {
          resolveBinding: (input) =>
            resolvedBinding(
              lazy
                .resolve()
                .publicReservation?.runtime(guestLocale(input.entries)).payment
                ?.detailsBinding
            )
        },
        publicReservationPayment: {
          resolveBinding: () =>
            resolvedBinding(
              lazy.resolve().publicReservation?.runtime().payment?.binding
            )
        }
      }),
    runtimes: (lazy) => [
      bookingApplicationRuntime,
      createStorageHealthRuntime({
        moduleId: 'booking-storage',
        id: 'booking.health.storage',
        label: 'Booking',
        database: () => lazy.database<BookingDatabase>(),
        tables: [
          bookingResources,
          bookingAvailabilityBlocks,
          bookingPricingPlans,
          bookingPricingRules,
          bookingCommandReceipts,
          bookingQuotes,
          bookingHolds,
          bookingReservations,
          bookingReservationAdjustments,
          bookingReservationPolicies,
          bookingReservationIntakes,
          bookingReservationGuestSnapshots,
          bookingReservationSpecialWishes,
          bookingReservationLegalReceiptSnapshots,
          bookingPrivacyActions,
          bookingPrivacyActionBlockers,
          bookingPartyLegalHoldStates,
          bookingReservationRetainedLegalEvidence,
          bookingPublicReservationCompletionProofs,
          bookingPublicReservationResumeFlows,
          bookingPaymentHolds,
          bookingPaymentSchedules,
          bookingPaymentScheduleItems,
          bookingPaymentSettlementReceipts,
          bookingPaymentReconciliationCases,
          bookingCancellationRequests,
          bookingCommunicationDispatches
        ]
      })
    ],
    // Every action the admin screens offer is reachable through MCP for the
    // same role; each tool still needs its operation's own scopes.
    mcpOperations: () => (server, credential, site, registry) =>
      registerBookingMcpOperations(
        server,
        credential,
        site,
        registry,
        options?.mcp
      ),
    adminScreens: (lazy): readonly AdminContributedScreen[] => [
      {
        contribution: 'booking.admin.reservations.screen',
        load: async (event) => {
          requireAdmin(event.locals);
          const [reservations, communicationDelivery] = await Promise.all([
            loadAdminBookingReservations(event, lazy.operationRegistry, {
              ...(payments ? { cancellation: true, refunds: true } : {})
            }),
            loadAdminBookingCommunication(event, lazy.operationRegistry)
          ]);
          return { ...reservations, communicationDelivery };
        },
        actions: {
          ...createAdminBookingReservationActions(lazy.operationRegistry),
          ...createAdminBookingPriceActions(lazy.operationRegistry),
          ...(payments
            ? {
                ...createAdminBookingCancellationActions(
                  lazy.operationRegistry
                ),
                ...createAdminBookingRefundActions(lazy.operationRegistry)
              }
            : {})
        }
      }
    ]
  });
}

export type {
  BookingAbuseChallengeIssueResult,
  BookingAbuseProtocolId,
  BookingAbuseProtection
} from './public-abuse-protection';

export type { NormalizedBookingCommunicationDispatchConfiguration } from './communication-dispatch';
