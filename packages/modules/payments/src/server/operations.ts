import type { OperationContext } from '@carlinacms/sveltekit/server/operation-context';
import type { OperationRegistration } from '@carlinacms/sveltekit/server/operations/registry';
import { adminOperationActor } from '@carlinacms/sveltekit/server/operations/admin-actor';
import type {
  PaymentsBeginCollectionInput,
  PaymentsCancelObligationInput,
  PaymentsCreateObligationInput,
  PaymentsRecordDisputeInput,
  PaymentsRepository,
  PaymentsRequestRefundInput,
  PaymentsObligationRecord,
  PaymentsResult,
  PaymentsStaffActor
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
    result: Promise<PaymentsResult<PaymentsObligationRecord>>;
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

function validActorId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value
  );
}

function paymentsActor(context: OperationContext): PaymentsStaffActor {
  const { surface, userId, credentialId, operatorAttested } =
    adminOperationActor(context, {
      message:
        'Payments administration requires an authenticated administrator.',
      validUserId: validActorId,
      validCredentialId: validActorId
    });
  return {
    surface,
    actorId: userId,
    ...(credentialId ? { credentialId } : {}),
    ...(operatorAttested ? { operatorAttested } : {})
  };
}

/**
 * MCP transports dates as ISO strings; the service contract takes Date
 * values. Server-side admin callers already pass Dates and are untouched.
 */
function withPaymentsDates(
  input: PaymentsCreateObligationInput
): PaymentsCreateObligationInput {
  const { dueAt, expiresAt, provisioningDeadlineAt } = input;
  const converted = {
    ...(typeof dueAt === 'string' ? { dueAt: new Date(dueAt) } : {}),
    ...(typeof expiresAt === 'string'
      ? { expiresAt: new Date(expiresAt) }
      : {}),
    ...(typeof provisioningDeadlineAt === 'string'
      ? { provisioningDeadlineAt: new Date(provisioningDeadlineAt) }
      : {})
  };
  return Object.keys(converted).length > 0 ? { ...input, ...converted } : input;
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
        paymentsActor(context);
        const obligation = await repository.findObligation(input.obligationId);
        // Same envelope as the service commands, so MCP maps the read like
        // every other Payments result instead of reporting it unavailable.
        return obligation
          ? {
              ok: true as const,
              status: 200 as const,
              data: obligation,
              replayed: false as const
            }
          : {
              ok: false as const,
              status: 404 as const,
              code: 'not-found' as const,
              message: 'Payment record was not found.'
            };
      }
    },
    {
      id: 'payments.obligation.create',
      handler: async (
        input: PaymentsCreateObligationInput,
        context: OperationContext
      ) =>
        service.createObligation(
          withPaymentsDates(input),
          paymentsActor(context)
        )
    },
    {
      id: 'payments.collection-attempt.begin',
      handler: async (
        input: PaymentsBeginCollectionInput,
        context: OperationContext
      ) => service.beginCollection(input, paymentsActor(context))
    },
    {
      id: 'payments.refund.request',
      handler: async (
        input: PaymentsRequestRefundInput,
        context: OperationContext
      ) => service.requestRefund(input, paymentsActor(context))
    },
    {
      id: 'payments.dispute.record',
      handler: async (
        input: PaymentsRecordDisputeInput,
        context: OperationContext
      ) => service.recordDispute(input, paymentsActor(context))
    },
    {
      id: 'payments.obligation.cancel',
      handler: async (
        input: PaymentsCancelObligationInput,
        context: OperationContext
      ) => {
        const actor = paymentsActor(context);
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
