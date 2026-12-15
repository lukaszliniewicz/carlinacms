import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import type {
  PaymentsBeginCollectionInput,
  PaymentsCancelObligationInput,
  PaymentsCreateObligationInput,
  PaymentsRecordDisputeInput,
  PaymentsRepository,
  PaymentsRequestRefundInput,
  PaymentsObligationRecord
} from './contracts';
import type { createPaymentsService } from './service';

type PaymentsService = ReturnType<typeof createPaymentsService>;
type PaymentsOperationService = Pick<
  PaymentsService,
  'createObligation' | 'beginCollection' | 'requestRefund' | 'recordDispute'
> &
  Partial<Pick<PaymentsService, 'cancelObligation'>>;
type PaymentsOperationRepository = Pick<PaymentsRepository, 'findObligation'>;

export interface PaymentsOperationDependencies {
  readonly service: PaymentsOperationService;
  readonly repository: PaymentsOperationRepository;
}

export interface PaymentsOperationContract {
  'payments.obligation.cancel': {
    input: PaymentsCancelObligationInput;
    result: ReturnType<PaymentsService['cancelObligation']>;
  };
  'payments.obligation.read': {
    input: { readonly obligationId: string };
    result: Promise<PaymentsObligationRecord | null>;
  };
  'payments.obligation.create': {
    input: PaymentsCreateObligationInput;
    result: ReturnType<PaymentsOperationService['createObligation']>;
  };
  'payments.collection-attempt.begin': {
    input: PaymentsBeginCollectionInput;
    result: ReturnType<PaymentsOperationService['beginCollection']>;
  };
  'payments.refund.request': {
    input: PaymentsRequestRefundInput;
    result: ReturnType<PaymentsOperationService['requestRefund']>;
  };
  'payments.dispute.record': {
    input: PaymentsRecordDisputeInput;
    result: ReturnType<PaymentsOperationService['recordDispute']>;
  };
}

function paymentsStaffActor(context: OperationContext) {
  try {
    if (
      !context ||
      typeof context !== 'object' ||
      context.surface !== 'admin' ||
      !context.principal ||
      context.principal.kind !== 'staff' ||
      context.principal.isAdmin !== true ||
      typeof context.principal.userId !== 'string' ||
      context.principal.userId.length === 0 ||
      context.principal.userId.length > 128 ||
      context.principal.userId.trim() !== context.principal.userId
    ) {
      throw new Error();
    }
    return {
      surface: 'admin' as const,
      actorId: context.principal.userId
    };
  } catch {
    throw new Error(
      'Payments administration requires an authenticated administrator on the admin surface.'
    );
  }
}

/**
 * Installations bind Payments service/repository adapters explicitly; no
 * provider ingress, public payment route, or browser return flow is mounted.
 */
export function createPaymentsOperationRegistrations(
  dependencies: PaymentsOperationDependencies
): readonly OperationRegistration[] {
  const { repository, service } = dependencies;
  return [
    {
      id: 'payments.obligation.read',
      handler: async (
        input: PaymentsOperationContract['payments.obligation.read']['input'],
        context: OperationContext
      ) => {
        paymentsStaffActor(context);
        return repository.findObligation(input.obligationId);
      }
    },
    {
      id: 'payments.obligation.create',
      handler: async (
        input: PaymentsCreateObligationInput,
        context: OperationContext
      ) => service.createObligation(input, paymentsStaffActor(context))
    },
    {
      id: 'payments.collection-attempt.begin',
      handler: async (
        input: PaymentsBeginCollectionInput,
        context: OperationContext
      ) => service.beginCollection(input, paymentsStaffActor(context))
    },
    {
      id: 'payments.refund.request',
      handler: async (
        input: PaymentsRequestRefundInput,
        context: OperationContext
      ) => service.requestRefund(input, paymentsStaffActor(context))
    },
    {
      id: 'payments.dispute.record',
      handler: async (
        input: PaymentsRecordDisputeInput,
        context: OperationContext
      ) => service.recordDispute(input, paymentsStaffActor(context))
    },
    {
      id: 'payments.obligation.cancel',
      handler: async (
        input: PaymentsCancelObligationInput,
        context: OperationContext
      ) => {
        const actor = paymentsStaffActor(context);
        if (!service.cancelObligation) {
          return {
            ok: false as const,
            status: 503 as const,
            code: 'unavailable' as const,
            message: 'Payments are temporarily unavailable.'
          };
        }
        return service.cancelObligation(input, actor);
      }
    }
  ] as const satisfies readonly OperationRegistration[];
}
