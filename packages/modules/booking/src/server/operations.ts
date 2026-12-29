import type { listBookingCommunicationDeliveryStatus } from './communication-delivery';
import {
  createBookingStaffCancellationRegistrations,
  type BookingStaffCancellationOptions
} from './cancellation-operations';
import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import { adminOperationActor } from '@carlinacms/sveltekit/server/operations/admin-actor';
import {
  createBookingPublicReservationConfirmOperationRegistration,
  createBookingPublicReservationOfferOperationRegistration,
  createBookingPublicReservationPreparePaymentDetailsOperationRegistration,
  createBookingPublicReservationOperationRegistration,
  createBookingPublicReservationPaymentOperationRegistration,
  type BookingPublicReservationConfirmOperationOptions,
  type BookingPublicReservationOfferOperationOptions,
  type BookingPublicReservationPreparePaymentDetailsOperationOptions,
  type BookingPublicReservationOperationOptions,
  type BookingPublicReservationPaymentOperationOptions
} from './public-operation';
import type {
  BookingPriceAdjustmentInput,
  BookingPriceAdjustmentPreviewInput
} from './price-adjustment-model';
import type { BookingPriceTarget } from '../price-adjustment-types';
import type { BookingPriceAdjustmentService } from './price-adjustments';
import type { BookingRefundSettlementInput } from '../refund-settlement-types';
import type { BookingRefundSettlementService } from './refund-settlement';
import type {
  BookingAdminService,
  BookingAdminActor,
  BookingBlockCreateInput,
  BookingHoldCreateInput,
  BookingHoldExtendInput,
  BookingHoldListInput,
  BookingHoldMutationInput,
  BookingHoldReadInput,
  BookingPricingPlanCreateInput,
  BookingPricingPlanListInput,
  BookingPricingPlanMutationInput,
  BookingPricingPlanPreviewInput,
  BookingPricingPlanReadInput,
  BookingPricingPlanReplaceRulesInput,
  BookingQuoteIssueInput,
  BookingReservationPolicyCreateInput,
  BookingReservationPolicyMutationInput,
  BookingReservationPolicyReplaceInput,
  BookingReservationListInput,
  BookingReservationReadInput,
  BookingReservationMutationInput,
  BookingReservationIntakeConfirmInput,
  BookingResourceCreateInput,
  BookingResourceUpdateInput
} from './contracts';

function actor(context: OperationContext): BookingAdminActor {
  const { userId, ipAddress, surface } = adminOperationActor(context, {
    message: 'Booking administration requires an authenticated administrator.'
  });
  return { userId, ipAddress, surface };
}

/** Canonical server operation input/result contract for the private foundation. */
export interface BookingOperationContract {
  'booking.communication.status.list': {
    input: { readonly limit?: number };
    result: {
      readonly ok: true;
      readonly available: boolean;
      readonly value: Awaited<
        ReturnType<typeof listBookingCommunicationDeliveryStatus>
      >;
    };
  };
  'booking.reservation.awaiting.list': {
    input: { readonly limit?: number };
    result: Awaited<ReturnType<BookingPriceAdjustmentService['awaiting']>>;
  };
  'booking.reservation.price.read': {
    input: BookingPriceTarget;
    result: Awaited<ReturnType<BookingPriceAdjustmentService['read']>>;
  };
  'booking.reservation.price.preview': {
    input: BookingPriceAdjustmentPreviewInput;
    result: Awaited<ReturnType<BookingPriceAdjustmentService['preview']>>;
  };
  'booking.reservation.price.adjust': {
    input: BookingPriceAdjustmentInput;
    result: Awaited<ReturnType<BookingPriceAdjustmentService['adjust']>>;
  };
  'booking.reservation.refund.unconfirmed.list': {
    input: { readonly limit?: number };
    result: Awaited<ReturnType<BookingRefundSettlementService['unconfirmed']>>;
  };
  'booking.reservation.refund.check': {
    input: BookingRefundSettlementInput;
    result: Awaited<ReturnType<BookingRefundSettlementService['check']>>;
  };
  'booking.reservation.refund.settle': {
    input: BookingRefundSettlementInput;
    result: Awaited<ReturnType<BookingRefundSettlementService['settle']>>;
  };
  'booking.resource.list': {
    input: { readonly limit?: unknown };
    result: Awaited<ReturnType<BookingAdminService['listResources']>>;
  };
  'booking.resource.read': {
    input: { readonly resourceId?: unknown };
    result: Awaited<ReturnType<BookingAdminService['readResource']>>;
  };
  'booking.resource.create': {
    input: {
      readonly input: BookingResourceCreateInput;
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['createResource']>>;
  };
  'booking.resource.update': {
    input: {
      readonly resourceId: unknown;
      readonly input: BookingResourceUpdateInput;
      readonly lockVersion: unknown;
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['updateResource']>>;
  };
  'booking.resource.archive': {
    input: {
      readonly resourceId: unknown;
      readonly lockVersion: unknown;
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['archiveResource']>>;
  };
  'booking.availability-block.list': {
    input: { readonly resourceId?: unknown; readonly limit?: unknown };
    result: Awaited<ReturnType<BookingAdminService['listBlocks']>>;
  };
  'booking.availability-block.create': {
    input: {
      readonly input: BookingBlockCreateInput;
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['createBlock']>>;
  };
  'booking.availability-block.release': {
    input: {
      readonly resourceId: unknown;
      readonly blockId: unknown;
      readonly lockVersion: unknown;
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['releaseBlock']>>;
  };
  'booking.pricing-plan.list': {
    input: BookingPricingPlanListInput;
    result: Awaited<ReturnType<BookingAdminService['listPricingPlans']>>;
  };
  'booking.pricing-plan.read': {
    input: BookingPricingPlanReadInput;
    result: Awaited<ReturnType<BookingAdminService['readPricingPlan']>>;
  };
  'booking.pricing-plan.create-draft': {
    input: {
      readonly input: BookingPricingPlanCreateInput;
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['createPricingPlanDraft']>>;
  };
  'booking.pricing-plan.replace-rules': {
    input: BookingPricingPlanReplaceRulesInput & {
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['replacePricingPlanRules']>>;
  };
  'booking.pricing-plan.preview': {
    input: BookingPricingPlanPreviewInput;
    result: Awaited<ReturnType<BookingAdminService['previewPricingPlan']>>;
  };
  'booking.pricing-plan.publish': {
    input: BookingPricingPlanMutationInput & { readonly requestId: unknown };
    result: Awaited<ReturnType<BookingAdminService['publishPricingPlan']>>;
  };
  'booking.pricing-plan.retire': {
    input: BookingPricingPlanMutationInput & { readonly requestId: unknown };
    result: Awaited<ReturnType<BookingAdminService['retirePricingPlan']>>;
  };
  'booking.reservation-policy.list': {
    input: { readonly resourceId?: unknown; readonly limit?: unknown };
    result: Awaited<ReturnType<BookingAdminService['listReservationPolicies']>>;
  };
  'booking.reservation-policy.read': {
    input: { readonly policyId?: unknown };
    result: Awaited<ReturnType<BookingAdminService['readReservationPolicy']>>;
  };
  'booking.reservation-policy.create-draft': {
    input: {
      readonly input: BookingReservationPolicyCreateInput;
      readonly requestId: unknown;
    };
    result: Awaited<
      ReturnType<BookingAdminService['createReservationPolicyDraft']>
    >;
  };
  'booking.reservation-policy.replace': {
    input: BookingReservationPolicyReplaceInput & {
      readonly requestId: unknown;
    };
    result: Awaited<
      ReturnType<BookingAdminService['replaceReservationPolicy']>
    >;
  };
  'booking.reservation-policy.publish': {
    input: BookingReservationPolicyMutationInput & {
      readonly requestId: unknown;
    };
    result: Awaited<
      ReturnType<BookingAdminService['publishReservationPolicy']>
    >;
  };
  'booking.reservation-policy.retire': {
    input: BookingReservationPolicyMutationInput & {
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['retireReservationPolicy']>>;
  };
  'booking.quote.list': {
    input: { readonly limit?: unknown };
    result: Awaited<ReturnType<BookingAdminService['listQuotes']>>;
  };
  'booking.quote.read': {
    input: { readonly quoteId?: unknown };
    result: Awaited<ReturnType<BookingAdminService['readQuote']>>;
  };
  'booking.quote.issue': {
    input: BookingQuoteIssueInput & { readonly requestId: unknown };
    result: Awaited<ReturnType<BookingAdminService['issueQuote']>>;
  };
  'booking.hold.list': {
    input: BookingHoldListInput;
    result: Awaited<ReturnType<BookingAdminService['listHolds']>>;
  };
  'booking.hold.read': {
    input: BookingHoldReadInput;
    result: Awaited<ReturnType<BookingAdminService['readHold']>>;
  };
  'booking.hold.create': {
    input: BookingHoldCreateInput & { readonly requestId: unknown };
    result: Awaited<ReturnType<BookingAdminService['createHold']>>;
  };
  'booking.hold.extend': {
    input: BookingHoldExtendInput & { readonly requestId: unknown };
    result: Awaited<ReturnType<BookingAdminService['extendHold']>>;
  };
  'booking.hold.release': {
    input: BookingHoldMutationInput & { readonly requestId: unknown };
    result: Awaited<ReturnType<BookingAdminService['releaseHold']>>;
  };
  'booking.reservation.list': {
    input: BookingReservationListInput;
    result: Awaited<ReturnType<BookingAdminService['listReservations']>>;
  };
  'booking.reservation.read': {
    input: BookingReservationReadInput;
    result: Awaited<ReturnType<BookingAdminService['readReservation']>>;
  };
  'booking.reservation.confirm': {
    input: BookingReservationIntakeConfirmInput & {
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['confirmReservation']>>;
  };
  'booking.reservation.check-in': {
    input: Omit<BookingReservationMutationInput, 'expectedVersion'> & {
      readonly lockVersion: unknown;
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['checkInReservation']>>;
  };
  'booking.reservation.complete': {
    input: Omit<BookingReservationMutationInput, 'expectedVersion'> & {
      readonly lockVersion: unknown;
      readonly requestId: unknown;
    };
    result: Awaited<ReturnType<BookingAdminService['completeReservation']>>;
  };
}

type BookingOperationRegistration<K extends keyof BookingOperationContract> =
  OperationRegistration<
    BookingOperationContract[K]['input'],
    BookingOperationContract[K]['result']
  > & { readonly id: K };

function registration<K extends keyof BookingOperationContract>(
  id: K,
  handler: BookingOperationRegistration<K>['handler']
): BookingOperationRegistration<K> {
  return { id, handler };
}

const priceUnavailable = () =>
  Promise.resolve({
    ok: false as const,
    status: 503 as const,
    code: 'unavailable' as const,
    message: 'Price adjustments are not set up here.'
  });
const unavailablePriceAdjustments: Pick<
  BookingPriceAdjustmentService,
  'awaiting' | 'read' | 'preview' | 'adjust'
> = {
  awaiting: priceUnavailable,
  read: priceUnavailable,
  preview: priceUnavailable,
  adjust: priceUnavailable
};

const refundsUnavailable = () =>
  Promise.resolve({
    ok: false as const,
    status: 503 as const,
    code: 'unavailable' as const,
    message: 'Payments through the site are not set up here.'
  });
const unavailableRefundSettlement: BookingRefundSettlementService = {
  unconfirmed: refundsUnavailable,
  check: refundsUnavailable,
  settle: refundsUnavailable
};

export function createBookingOperationRegistrations(
  service: BookingAdminService,
  options: {
    /** Without it, prices after booking can neither be read nor changed. */
    readonly priceAdjustments?: () => BookingPriceAdjustmentService;
    /** Without it, nobody can settle a refund whose outcome was lost. */
    readonly refundSettlement?: () =>
      BookingRefundSettlementService | undefined;
    readonly staffCancellation?: BookingStaffCancellationOptions;
    readonly communicationStatus?: (input: {
      readonly limit?: number;
    }) => ReturnType<typeof listBookingCommunicationDeliveryStatus>;
    /** Installation-owned callback; absent means public booking stays inert. */
    readonly publicReservation?: BookingPublicReservationOperationOptions;
    /** Installation-owned Phase 5C stay-offer callback. */
    readonly publicReservationOffer?: BookingPublicReservationOfferOperationOptions;
    /** Installation-owned Phase 5C details/consent confirmation callback. */
    readonly publicReservationConfirm?: BookingPublicReservationConfirmOperationOptions;
    /** Installation-owned provider-neutral payment-start callback. */
    readonly publicReservationPayment?: BookingPublicReservationPaymentOperationOptions;
    /** Installation-owned payment-required details preparation callback. */
    readonly publicReservationPreparePaymentDetails?: BookingPublicReservationPreparePaymentDetailsOperationOptions;
  } = {}
): readonly OperationRegistration[] {
  const priceAdjustments = () =>
    options.priceAdjustments?.() ?? unavailablePriceAdjustments;
  const refundSettlement = () =>
    options.refundSettlement?.() ?? unavailableRefundSettlement;
  return [
    registration(
      'booking.communication.status.list',
      async (input, context) => {
        actor(context);
        if (
          !input ||
          typeof input !== 'object' ||
          Array.isArray(input) ||
          Object.getPrototypeOf(input) !== Object.prototype ||
          Reflect.ownKeys(input).some((key) => key !== 'limit') ||
          (input.limit !== undefined &&
            (!Number.isInteger(input.limit) ||
              input.limit < 1 ||
              input.limit > 100))
        ) {
          throw new TypeError('Booking communication status input is invalid.');
        }
        return {
          ok: true,
          available: options.communicationStatus !== undefined,
          value: options.communicationStatus
            ? await options.communicationStatus(input)
            : []
        };
      }
    ),
    ...createBookingStaffCancellationRegistrations(options.staffCancellation),
    registration('booking.reservation.awaiting.list', (input, context) => {
      actor(context);
      return priceAdjustments().awaiting(input);
    }),
    registration('booking.reservation.price.read', (input, context) => {
      actor(context);
      return priceAdjustments().read(input);
    }),
    registration('booking.reservation.price.preview', (input, context) => {
      actor(context);
      return priceAdjustments().preview(input);
    }),
    registration('booking.reservation.price.adjust', (input, context) =>
      priceAdjustments().adjust(input, actor(context))
    ),
    registration(
      'booking.reservation.refund.unconfirmed.list',
      (input, context) => {
        actor(context);
        return refundSettlement().unconfirmed(input);
      }
    ),
    registration('booking.reservation.refund.check', (input, context) =>
      refundSettlement().check(input, actor(context))
    ),
    registration('booking.reservation.refund.settle', (input, context) =>
      refundSettlement().settle(input, actor(context))
    ),
    registration('booking.resource.list', (input, context) =>
      service.listResources(input, actor(context))
    ),
    registration('booking.resource.read', (input, context) =>
      service.readResource(input, actor(context))
    ),
    registration('booking.resource.create', (input, context) =>
      service.createResource(input.input, input.requestId, actor(context))
    ),
    registration('booking.resource.update', (input, context) =>
      service.updateResource(
        input.resourceId,
        input.input,
        input.lockVersion,
        input.requestId,
        actor(context)
      )
    ),
    registration('booking.resource.archive', (input, context) =>
      service.archiveResource(
        input.resourceId,
        input.lockVersion,
        input.requestId,
        actor(context)
      )
    ),
    registration('booking.availability-block.list', (input, context) =>
      service.listBlocks(input, actor(context))
    ),
    registration('booking.availability-block.create', (input, context) =>
      service.createBlock(input.input, input.requestId, actor(context))
    ),
    registration('booking.availability-block.release', (input, context) =>
      service.releaseBlock(
        input.resourceId,
        input.blockId,
        input.lockVersion,
        input.requestId,
        actor(context)
      )
    ),
    registration('booking.pricing-plan.list', (input, context) =>
      service.listPricingPlans(input, actor(context))
    ),
    registration('booking.pricing-plan.read', (input, context) =>
      service.readPricingPlan(input, actor(context))
    ),
    registration('booking.pricing-plan.create-draft', (input, context) =>
      service.createPricingPlanDraft(
        input.input,
        input.requestId,
        actor(context)
      )
    ),
    registration('booking.pricing-plan.replace-rules', (input, context) =>
      service.replacePricingPlanRules(input, input.requestId, actor(context))
    ),
    registration('booking.pricing-plan.preview', (input, context) =>
      service.previewPricingPlan(input, actor(context))
    ),
    registration('booking.pricing-plan.publish', (input, context) =>
      service.publishPricingPlan(input, input.requestId, actor(context))
    ),
    registration('booking.pricing-plan.retire', (input, context) =>
      service.retirePricingPlan(input, input.requestId, actor(context))
    ),
    registration('booking.reservation-policy.list', (input, context) =>
      service.listReservationPolicies(input, actor(context))
    ),
    registration('booking.reservation-policy.read', (input, context) =>
      service.readReservationPolicy(input, actor(context))
    ),
    registration('booking.reservation-policy.create-draft', (input, context) =>
      service.createReservationPolicyDraft(
        input.input,
        input.requestId,
        actor(context)
      )
    ),
    registration('booking.reservation-policy.replace', (input, context) => {
      const { requestId, ...policy } = input;
      return service.replaceReservationPolicy(
        policy,
        requestId,
        actor(context)
      );
    }),
    registration('booking.reservation-policy.publish', (input, context) =>
      service.publishReservationPolicy(input, input.requestId, actor(context))
    ),
    registration('booking.reservation-policy.retire', (input, context) =>
      service.retireReservationPolicy(input, input.requestId, actor(context))
    ),
    registration('booking.quote.list', (input, context) =>
      service.listQuotes(input, actor(context))
    ),
    registration('booking.quote.read', (input, context) =>
      service.readQuote(input, actor(context))
    ),
    registration('booking.quote.issue', (input, context) =>
      service.issueQuote(
        {
          resourceId: input.resourceId,
          request: input.request,
          ...(input.offerExpiresAt !== undefined
            ? { offerExpiresAt: input.offerExpiresAt }
            : {})
        },
        input.requestId,
        actor(context)
      )
    ),
    registration('booking.hold.list', (input, context) =>
      service.listHolds(input, actor(context))
    ),
    registration('booking.hold.read', (input, context) =>
      service.readHold(input, actor(context))
    ),
    registration('booking.hold.create', (input, context) => {
      const { requestId, ...value } = input;
      return service.createHold(value, requestId, actor(context));
    }),
    registration('booking.hold.extend', (input, context) => {
      const { requestId, ...value } = input;
      return service.extendHold(value, requestId, actor(context));
    }),
    registration('booking.hold.release', (input, context) => {
      const { requestId, ...value } = input;
      return service.releaseHold(value, requestId, actor(context));
    }),
    registration('booking.reservation.list', (input, context) =>
      service.listReservations(input, actor(context))
    ),
    registration('booking.reservation.read', (input, context) =>
      service.readReservation(input, actor(context))
    ),
    registration('booking.reservation.confirm', (input, context) => {
      const { requestId, ...value } = input;
      return service.confirmReservation(value, requestId, actor(context));
    }),
    registration('booking.reservation.check-in', (input, context) => {
      const { requestId, lockVersion, ...value } = input;
      return service.checkInReservation(
        { ...value, expectedVersion: lockVersion },
        requestId,
        actor(context)
      );
    }),
    registration('booking.reservation.complete', (input, context) => {
      const { requestId, lockVersion, ...value } = input;
      return service.completeReservation(
        { ...value, expectedVersion: lockVersion },
        requestId,
        actor(context)
      );
    }),
    createBookingPublicReservationOperationRegistration(
      options.publicReservation
    ),
    createBookingPublicReservationOfferOperationRegistration(
      options.publicReservationOffer
    ),
    createBookingPublicReservationConfirmOperationRegistration(
      options.publicReservationConfirm
    ),
    createBookingPublicReservationPreparePaymentDetailsOperationRegistration(
      options.publicReservationPreparePaymentDetails
    ),
    createBookingPublicReservationPaymentOperationRegistration(
      options.publicReservationPayment
    )
  ];
}
